/**
 * F18 · apply, login, lockout, recovery, approval, panel password: the container side with an in-memory seller module.
 */
import { makeFakeContainer, makeFakeSellerService } from "./helpers/affiliate-fake";

jest.mock("../src/lib/audit", () => ({ recordAudit: jest.fn(async () => undefined) }));
jest.mock("../src/lib/staff-code", () => ({ takenCodes: jest.fn() }));
jest.mock("../src/lib/store-settings", () => ({ resolveStoreSettings: jest.fn(async () => ({ admin_notification_emails: ["owner@rubilens.com"] })) }));
jest.mock("@medusajs/medusa/core-flows", () => ({
  createPromotionsWorkflow: jest.fn(),
  updatePromotionsWorkflow: jest.fn(),
  updateCartPromotionsWorkflow: jest.fn(),
}));

import { recordAudit } from "../src/lib/audit";
import { takenCodes } from "../src/lib/staff-code";
import {
  applyAffiliate,
  approveAffiliate,
  getAffiliateSettings,
  loginAffiliate,
  parseSettingsPatch,
  rejectAffiliate,
  requestPasswordReset,
  resetPassword,
  resetUnknownFailures,
  saveAffiliateSettings,
  setPromoterPassword,
} from "../src/lib/affiliates";
import { hashPassword, hashResetToken, verifyPassword } from "../src/lib/affiliate-core";
import { verifySellerToken } from "../src/lib/sellers";

process.env.SELLER_LINK_SECRET = "test-secret";
delete process.env.RESEND_API_KEY;

const GOOD = { name: "Flor de Cuba", email: "Flor@Example.com", phone: "+1 305 555 0100", password: "una-clave-larga-123" };

let svc: ReturnType<typeof makeFakeSellerService>;
let env: ReturnType<typeof makeFakeContainer>;
beforeEach(() => {
  jest.clearAllMocks();
  resetUnknownFailures();
  svc = makeFakeSellerService();
  env = makeFakeContainer(svc);
  (takenCodes as jest.Mock).mockImplementation(async () => new Set(svc.rows.map((r) => String(r["code"]))));
});

const promoters = () => svc.rows.filter((r) => r["kind"] === "promoter");

describe("apply", () => {
  it("creates a pending, inactive promoter with a hashed password, a code from the name and the default commission", async () => {
    const out = await applyAffiliate(env.container, { ...GOOD, signup_note: "Reels en TikTok" });
    expect(out).toEqual({ ok: true, status: "received" });
    expect(promoters()).toHaveLength(1);
    const row = promoters()[0];
    expect(row).toMatchObject({ kind: "promoter", status: "pending", active: false, code: "FLOR", commission_pct: 10, email: "flor@example.com", signup_note: "Reels en TikTok", customer_discount_pct: 0 });
    expect(row["applied_at"]).toBeInstanceOf(Date);
    expect(row["approved_at"]).toBeNull();
    expect(String(row["password_hash"]).startsWith("scrypt$")).toBe(true);
    expect(verifyPassword(GOOD.password, row["password_hash"])).toBe(true);
    expect(JSON.stringify(row)).not.toContain(GOOD.password);
  });

  it("a second FLOR gets FLORC", async () => {
    await applyAffiliate(env.container, GOOD);
    await applyAffiliate(env.container, { ...GOOD, email: "otra@example.com" });
    expect(promoters().map((r) => r["code"]).sort()).toEqual(["FLOR", "FLORC"]);
  });

  it("an email that already has an account creates nothing and answers exactly like a success", async () => {
    const first = await applyAffiliate(env.container, GOOD);
    const again = await applyAffiliate(env.container, { ...GOOD, name: "Otra Persona", email: "FLOR@example.com" });
    expect(again).toEqual(first);
    expect(promoters()).toHaveLength(1);
    expect(promoters()[0]["name"]).toBe("Flor de Cuba");
  });

  it("an email the owner already registered (no password yet) is also 'an existing account'", async () => {
    await svc.createSellers({ kind: "promoter", name: "Flor", email: "flor@example.com", code: "FLOR", commission_pct: 10 });
    expect(await applyAffiliate(env.container, GOOD)).toEqual({ ok: true, status: "received" });
    expect(promoters()).toHaveLength(1);
    expect(promoters()[0]["password_hash"]).toBeNull();
  });

  it("the honeypot `website` filled: 200, nothing created, nothing validated", async () => {
    const out = await applyAffiliate(env.container, { ...GOOD, email: "not-an-email", website: "http://spam.example" });
    expect(out).toEqual({ ok: true, status: "received" });
    expect(promoters()).toHaveLength(0);
  });

  it("validations", async () => {
    const reason = async (over: Record<string, unknown>) => {
      const out = await applyAffiliate(env.container, { ...GOOD, ...over });
      return out.ok ? "ok" : out.reason;
    };
    expect(await reason({ name: "A" })).toBe("name_invalid");
    expect(await reason({ name: "<b>x</b>" })).toBe("name_invalid");
    expect(await reason({ email: "nope" })).toBe("email_invalid");
    expect(await reason({ phone: "abc" })).toBe("phone_invalid");
    expect(await reason({ phone: "" })).toBe("phone_invalid");
    expect(await reason({ password: "corta" })).toBe("password_too_short");
    expect(await reason({ password: "x".repeat(129) })).toBe("password_too_long");
    expect(await reason({ password: "flor@example.com" })).toBe("password_same_as_email");
    expect(await reason({ password: "Flor de Cuba" })).toBe("password_same_as_name");
    expect(await reason({ signup_note: 5 })).toBe("signup_note_invalid");
    expect(await reason({ payout_account: { method: "debit_card", holder_name: "Flor" } })).toBe("payout_method_invalid");
    expect(promoters()).toHaveLength(0);
  });

  it("a bad application is a 400, a closed program a 403", async () => {
    const bad = await applyAffiliate(env.container, { ...GOOD, email: "nope" });
    expect(bad).toEqual({ ok: false, reason: "email_invalid", status: 400 });
    await saveAffiliateSettings(env.container, { signup_enabled: false }, "u1");
    expect(await applyAffiliate(env.container, GOOD)).toEqual({ ok: false, reason: "signup_closed", status: 403 });
    expect(promoters()).toHaveLength(0);
  });

  it("with auto-approve: approved + active + the default commission and discount", async () => {
    await saveAffiliateSettings(env.container, { auto_approve: true, default_commission_pct: 12, default_discount_pct: 5 }, "u1");
    await applyAffiliate(env.container, GOOD);
    expect(promoters()[0]).toMatchObject({ status: "approved", active: true, commission_pct: 12, customer_discount_pct: 5 });
    expect(promoters()[0]["approved_at"]).toBeInstanceOf(Date);
  });

  it("an optional payout account is stored encrypted (never the plain account number) and no card number is accepted as a method", async () => {
    process.env.PAYOUT_ENCRYPTION_KEY = "k".repeat(32);
    const out = await applyAffiliate(env.container, { ...GOOD, payout_account: { method: "zelle", holder_name: "Flor de Cuba", payout_email: "flor@example.com" } });
    expect(out.ok).toBe(true);
    expect(promoters()[0]["payout_account"]).toMatchObject({ method: "zelle" });
    const bank = await applyAffiliate(env.container, { ...GOOD, email: "b@example.com", payout_account: { method: "bank_transfer", holder_name: "B", bank_name: "Chase", account_number: "123456789012" } });
    expect(bank.ok).toBe(true);
    const stored = JSON.stringify(promoters()[1]["payout_account"]);
    expect(stored).not.toContain("123456789012");
  });

  it("audit has the application without payment data or password; the admins are notified", async () => {
    await applyAffiliate(env.container, { ...GOOD, payout_account: { method: "zelle", holder_name: "Flor", payout_email: "flor@example.com" } });
    const call = (recordAudit as jest.Mock).mock.calls.find((c) => c[1].action === "affiliate.apply");
    expect(call).toBeTruthy();
    const blob = JSON.stringify(call[1]);
    expect(blob).not.toContain(GOOD.password);
    expect(blob).not.toContain("payout");
    expect(env.notifications).toHaveLength(1);
    expect(env.notifications[0]).toMatchObject({ to: "owner@rubilens.com", trigger_type: "affiliate.apply" });
    expect(JSON.stringify(env.notifications[0])).not.toContain(GOOD.password);
  });

  it("a failing admin email does not fail the application", async () => {
    (env.container as unknown as { resolve: (k: string) => unknown }).resolve("notification");
    const e2 = makeFakeContainer(svc, { notification: { createNotifications: async () => { throw new Error("smtp down"); } } });
    expect((await applyAffiliate(e2.container, GOOD)).ok).toBe(true);
    expect(promoters()).toHaveLength(1);
  });
});

describe("login", () => {
  const approve = async () => {
    await applyAffiliate(env.container, GOOD);
    const id = String(promoters()[0]["id"]);
    await approveAffiliate(env.container, id, {});
    return id;
  };

  it("approved + active + right password → the dashboard token", async () => {
    const id = await approve();
    const out = await loginAffiliate(env.container, "FLOR@example.com ", GOOD.password);
    expect(out.kind).toBe("ok");
    if (out.kind === "ok") {
      expect(out.name).toBe("Flor de Cuba");
      expect(verifySellerToken(out.token)).toEqual({ sid: id, v: 1, p: "seller" });
    }
  });

  it("pending and rejected get their reason only with the right password; a wrong one is plain invalid", async () => {
    await applyAffiliate(env.container, GOOD);
    expect((await loginAffiliate(env.container, GOOD.email, GOOD.password)).kind).toBe("pending");
    expect((await loginAffiliate(env.container, GOOD.email, "mala-clave-larga")).kind).toBe("invalid");
    const id = String(promoters()[0]["id"]);
    await rejectAffiliate(env.container, id);
    expect((await loginAffiliate(env.container, GOOD.email, GOOD.password)).kind).toBe("inactive");
    expect((await loginAffiliate(env.container, GOOD.email, "mala-clave-larga")).kind).toBe("invalid");
  });

  it("an unknown email and a wrong password are indistinguishable", async () => {
    await approve();
    const unknown = await loginAffiliate(env.container, "nadie@example.com", "mala-clave-larga");
    const wrong = await loginAffiliate(env.container, GOOD.email, "mala-clave-larga");
    expect(unknown).toEqual({ kind: "invalid" });
    expect(wrong).toEqual(unknown);
    expect(await loginAffiliate(env.container, "", "")).toEqual({ kind: "invalid" });
    expect(await loginAffiliate(env.container, undefined, undefined)).toEqual({ kind: "invalid" });
  });

  it("takes about the same time for an unknown email as for a wrong password (both run scrypt)", async () => {
    await approve();
    await loginAffiliate(env.container, "warm@example.com", "x"); // warm the dummy hash
    const time = async (email: string) => {
      const t = process.hrtime.bigint();
      await loginAffiliate(env.container, email, "mala-clave-larga");
      return Number(process.hrtime.bigint() - t) / 1e6;
    };
    const a = await time("nadie1@example.com");
    const b = await time(GOOD.email);
    expect(a).toBeGreaterThan(20); // a hash was computed, not skipped
    expect(b).toBeGreaterThan(20);
    expect(Math.abs(a - b)).toBeLessThan(Math.max(a, b) * 0.9 + 50);
  });

  it("5 failures in a row lock 15 minutes — even the right password — and success before that resets the count", async () => {
    await approve();
    const t0 = new Date("2026-12-07T12:00:00Z");
    for (let i = 0; i < 3; i++) expect((await loginAffiliate(env.container, GOOD.email, "mala-clave-larga", t0)).kind).toBe("invalid");
    expect((await loginAffiliate(env.container, GOOD.email, GOOD.password, t0)).kind).toBe("ok");
    expect(promoters()[0]["login_failures"]).toBe(0);
    for (let i = 0; i < 4; i++) expect((await loginAffiliate(env.container, GOOD.email, "mala-clave-larga", t0)).kind).toBe("invalid");
    expect((await loginAffiliate(env.container, GOOD.email, "mala-clave-larga", t0)).kind).toBe("locked");
    expect((await loginAffiliate(env.container, GOOD.email, GOOD.password, t0)).kind).toBe("locked");
    expect((await loginAffiliate(env.container, GOOD.email, GOOD.password, new Date(t0.getTime() + 14 * 60_000))).kind).toBe("locked");
    expect((await loginAffiliate(env.container, GOOD.email, GOOD.password, new Date(t0.getTime() + 16 * 60_000))).kind).toBe("ok");
  });

  it("an unknown email locks the same way, so 'locked' does not reveal which emails exist", async () => {
    const t0 = new Date("2026-12-07T12:00:00Z");
    const seen: string[] = [];
    for (let i = 0; i < 6; i++) seen.push((await loginAffiliate(env.container, "fantasma@example.com", "mala-clave-larga", t0)).kind);
    expect(seen).toEqual(["invalid", "invalid", "invalid", "invalid", "locked", "locked"]);
  });
});

describe("password recovery", () => {
  const setup = async () => {
    await applyAffiliate(env.container, GOOD);
    const id = String(promoters()[0]["id"]);
    await approveAffiliate(env.container, id, {});
    return id;
  };
  const tokenOf = async () => {
    // The token only exists in the email: capture it from the notification content.
    process.env.RESEND_API_KEY = "re_test";
    const { deliver } = await requestPasswordReset(env.container, GOOD.email, { origin: null, now: new Date("2026-12-07T12:00:00Z") });
    await deliver;
    delete process.env.RESEND_API_KEY;
    const sent = env.notifications.filter((n) => n["template"] === "affiliate-password-reset").pop() as { content: { text: string } } | undefined;
    return sent?.content.text.match(/clave\?t=([A-Za-z0-9_-]+)/)?.[1] ?? "";
  };

  it("stores only the SHA-256, valid for one hour; the link is in the email content and nowhere else", async () => {
    await setup();
    const token = await tokenOf();
    expect(token).toHaveLength(43);
    const row = promoters()[0];
    expect(row["reset_token_hash"]).toBe(hashResetToken(token));
    expect(JSON.stringify(row)).not.toContain(token);
    expect((row["reset_expires_at"] as Date).getTime()).toBe(new Date("2026-12-07T13:00:00Z").getTime());
    const sent = env.notifications.find((n) => n["template"] === "affiliate-password-reset")!;
    expect(sent["to"]).toBe("flor@example.com");
    expect(sent["data"]).toBeUndefined(); // the local fallback provider logs `data`
    expect(env.logs.join("\n")).not.toContain(token);
  });

  it("without an email provider it logs a warning WITHOUT the token and does not fail", async () => {
    await setup();
    delete process.env.RESEND_API_KEY;
    const { deliver } = await requestPasswordReset(env.container, GOOD.email);
    await deliver;
    const stored = String(promoters()[0]["reset_token_hash"]);
    expect(stored).toHaveLength(64);
    expect(env.logs.some((l) => l.includes("no email provider"))).toBe(true);
    expect(env.logs.join("\n")).not.toMatch(/[A-Za-z0-9_-]{43}/);
    expect(env.notifications.filter((n) => n["template"] === "affiliate-password-reset")).toHaveLength(0);
  });

  it("an unknown or invalid email does nothing and returns nothing to tell", async () => {
    await setup();
    expect((await requestPasswordReset(env.container, "nadie@example.com")).deliver).toBeNull();
    expect((await requestPasswordReset(env.container, "nope")).deliver).toBeNull();
    expect((await requestPasswordReset(env.container, undefined)).deliver).toBeNull();
    expect(promoters()[0]["reset_token_hash"]).toBeNull();
  });

  it("a rejected promoter gets no recovery", async () => {
    const id = await setup();
    await rejectAffiliate(env.container, id);
    expect((await requestPasswordReset(env.container, GOOD.email)).deliver).toBeNull();
  });

  it("reset: changes the password, burns the token (one use), bumps token_version, lifts the lock", async () => {
    const id = await setup();
    const token = await tokenOf();
    const t = new Date("2026-12-07T12:30:00Z");
    await svc.updateSellers([{ id, login_failures: 3, locked_until: new Date("2026-12-07T12:40:00Z") }]);
    expect(await resetPassword(env.container, token, "otra-clave-nueva-99", t)).toEqual({ ok: true });
    const row = promoters()[0];
    expect(verifyPassword("otra-clave-nueva-99", row["password_hash"])).toBe(true);
    expect(verifyPassword(GOOD.password, row["password_hash"])).toBe(false);
    expect(row).toMatchObject({ reset_token_hash: null, reset_expires_at: null, token_version: 2, login_failures: 0, locked_until: null });
    expect(await resetPassword(env.container, token, "y-otra-mas-larga-1", t)).toEqual({ ok: false, reason: "invalid_token" });
    expect((await loginAffiliate(env.container, GOOD.email, "otra-clave-nueva-99", new Date("2026-12-07T12:31:00Z"))).kind).toBe("ok");
  });

  it("an old dashboard token stops working after the reset (token_version)", async () => {
    const id = await setup();
    const before = await loginAffiliate(env.container, GOOD.email, GOOD.password);
    const token = await tokenOf();
    await resetPassword(env.container, token, "otra-clave-nueva-99", new Date("2026-12-07T12:10:00Z"));
    const payload = before.kind === "ok" ? verifySellerToken(before.token) : null;
    expect(payload?.sid).toBe(id);
    expect(payload?.v).toBe(1);
    expect(promoters()[0]["token_version"]).toBe(2); // the dashboard route compares and refuses v1
  });

  it("expired token is refused", async () => {
    await setup();
    const token = await tokenOf();
    expect(await resetPassword(env.container, token, "otra-clave-nueva-99", new Date("2026-12-07T13:00:01Z"))).toEqual({ ok: false, reason: "invalid_token" });
    expect(verifyPassword(GOOD.password, promoters()[0]["password_hash"])).toBe(true);
  });

  it("a refused password does not burn the token; garbage tokens are invalid", async () => {
    await setup();
    const token = await tokenOf();
    expect(await resetPassword(env.container, token, "corta", new Date("2026-12-07T12:10:00Z"))).toEqual({ ok: false, reason: "password_too_short" });
    expect(await resetPassword(env.container, token, "flor@example.com", new Date("2026-12-07T12:10:00Z"))).toEqual({ ok: false, reason: "password_same_as_email" });
    expect(promoters()[0]["reset_token_hash"]).not.toBeNull();
    expect((await resetPassword(env.container, token, "otra-clave-nueva-99", new Date("2026-12-07T12:10:00Z"))).ok).toBe(true);
    for (const bad of [undefined, null, "", "short", "x".repeat(300), 12345]) expect(await resetPassword(env.container, bad, "otra-clave-nueva-99")).toEqual({ ok: false, reason: "invalid_token" });
  });

  it("an owner-registered promoter (no password yet) can set one through recovery", async () => {
    await svc.createSellers({ kind: "promoter", name: "Rosa", email: "rosa@example.com", code: "ROSA", commission_pct: 10 });
    process.env.RESEND_API_KEY = "re_test";
    const { deliver } = await requestPasswordReset(env.container, "rosa@example.com");
    await deliver;
    delete process.env.RESEND_API_KEY;
    const token = String((env.notifications.pop() as { content: { text: string } }).content.text.match(/clave\?t=([A-Za-z0-9_-]+)/)?.[1]);
    expect((await resetPassword(env.container, token, "clave-de-rosa-2026")).ok).toBe(true);
    expect((await loginAffiliate(env.container, "rosa@example.com", "clave-de-rosa-2026")).kind).toBe("ok");
  });
});

describe("panel password (setPromoterPassword)", () => {
  it("first time needs no current password; afterwards it does, and wrong guesses lock", async () => {
    const row = (await svc.createSellers({ kind: "promoter", name: "Rosa", email: "rosa@example.com", code: "ROSA", commission_pct: 10 })) as Record<string, unknown>;
    const id = String(row["id"]);
    expect(await setPromoterPassword(env.container, id, { password: "corta" })).toMatchObject({ ok: false, status: 400, reason: "password_too_short" });
    expect(await setPromoterPassword(env.container, id, { password: "clave-de-rosa-2026" })).toEqual({ ok: true });
    expect(verifyPassword("clave-de-rosa-2026", svc.rows[0]["password_hash"])).toBe(true);
    expect(await setPromoterPassword(env.container, id, { password: "otra-clave-larga-1" })).toMatchObject({ ok: false, status: 401, reason: "current_invalid" });
    expect(await setPromoterPassword(env.container, id, { current: "clave-de-rosa-2026", password: "otra-clave-larga-1" })).toEqual({ ok: true });
    expect(verifyPassword("otra-clave-larga-1", svc.rows[0]["password_hash"])).toBe(true);
    const t = new Date("2026-12-07T12:00:00Z");
    let last: unknown;
    for (let i = 0; i < 5; i++) last = await setPromoterPassword(env.container, id, { current: "nope-nope-nope", password: "tercera-clave-123" }, t);
    expect(last).toMatchObject({ ok: false, status: 429, reason: "locked" });
    expect(await setPromoterPassword(env.container, id, { current: "otra-clave-larga-1", password: "tercera-clave-123" }, t)).toMatchObject({ status: 429 });
  });

  it("needs an email on file (it is the username) and refuses the email as password", async () => {
    const noEmail = (await svc.createSellers({ kind: "promoter", name: "Sin Correo", email: null, code: "SINC", commission_pct: 10 })) as Record<string, unknown>;
    expect(await setPromoterPassword(env.container, String(noEmail["id"]), { password: "clave-larga-valida" })).toMatchObject({ status: 422, reason: "email_required" });
    const r = (await svc.createSellers({ kind: "promoter", name: "Rosa", email: "rosa@example.com", code: "ROSA", commission_pct: 10 })) as Record<string, unknown>;
    expect(await setPromoterPassword(env.container, String(r["id"]), { password: "rosa@example.com" })).toMatchObject({ status: 400, reason: "password_same_as_email" });
  });

  it("two accounts cannot log in with one email (409)", async () => {
    await svc.createSellers({ kind: "promoter", name: "A", email: "dup@example.com", code: "AAAA", commission_pct: 10, password_hash: hashPassword("clave-larga-valida") });
    const b = (await svc.createSellers({ kind: "promoter", name: "B", email: "dup@example.com", code: "BBBB", commission_pct: 10 })) as Record<string, unknown>;
    expect(await setPromoterPassword(env.container, String(b["id"]), { password: "otra-clave-larga-1" })).toMatchObject({ ok: false, status: 409, reason: "email_in_use" });
  });
});

describe("approve / reject", () => {
  it("approve activates, stamps the date and fixes commission and discount; reject deactivates", async () => {
    await applyAffiliate(env.container, GOOD);
    const id = String(promoters()[0]["id"]);
    const out = await approveAffiliate(env.container, id, { commission_pct: 15, customer_discount_pct: 8 });
    expect("row" in out && out.row).toMatchObject({ status: "approved", active: true, commission_pct: 15, customer_discount_pct: 8 });
    expect(promoters()[0]["approved_at"]).toBeInstanceOf(Date);
    const rej = await rejectAffiliate(env.container, id);
    expect("row" in rej && rej.row).toMatchObject({ status: "rejected", active: false });
  });

  it("refuses bad numbers and unknown ids; a non-promoter is not found", async () => {
    await applyAffiliate(env.container, GOOD);
    const id = String(promoters()[0]["id"]);
    expect(await approveAffiliate(env.container, id, { commission_pct: 101 })).toEqual({ reason: "commission_invalid", status: 400 });
    expect(await approveAffiliate(env.container, id, { customer_discount_pct: 51 })).toEqual({ reason: "discount_invalid", status: 400 });
    expect(promoters()[0]["status"]).toBe("pending");
    expect(await approveAffiliate(env.container, "sel_nope", {})).toEqual({ reason: "not_found", status: 404 });
    const counter = (await svc.createSellers({ kind: "counter", name: "Caja", code: "CAJA" })) as Record<string, unknown>;
    expect(await rejectAffiliate(env.container, String(counter["id"]))).toEqual({ reason: "not_found", status: 404 });
  });
});

describe("settings", () => {
  it("defaults, patch validation and persistence", async () => {
    expect(await getAffiliateSettings(env.container)).toEqual({ signup_enabled: true, auto_approve: false, default_commission_pct: 10, default_discount_pct: 0, discount_enabled: false, updated_by: null, auto_payouts_enabled: false, payout_hold_days: 30, payout_min_cents: 2500, max_per_payout_cents: 50000, max_per_day_cents: 200000, payout_notify_emails: [] });
    expect(parseSettingsPatch({ auto_approve: "yes" })).toEqual({ reason: "auto_approve_invalid" });
    expect(parseSettingsPatch({ default_commission_pct: 101 })).toEqual({ reason: "commission_invalid" });
    expect(parseSettingsPatch({ default_discount_pct: 51 })).toEqual({ reason: "discount_invalid" });
    expect(parseSettingsPatch(null)).toEqual({ reason: "bad_body" });
    expect(parseSettingsPatch({ nonsense: 1, signup_enabled: false })).toEqual({ patch: { signup_enabled: false } });
    await saveAffiliateSettings(env.container, { default_commission_pct: 12.5, auto_approve: true }, "u1");
    await saveAffiliateSettings(env.container, { default_discount_pct: 5 }, "u2");
    expect(await getAffiliateSettings(env.container)).toMatchObject({ signup_enabled: true, auto_approve: true, default_commission_pct: 12.5, default_discount_pct: 5, discount_enabled: false, updated_by: "u2" });
    expect(svc.settings).toHaveLength(1);
  });
});
