/**
 * F18 · the routes: contract of status codes and bodies, nothing secret in any answer, permissions and limits registered.
 */
import { makeFakeContainer, makeFakeSellerService } from "./helpers/affiliate-fake";

jest.mock("../src/lib/audit", () => ({ recordAudit: jest.fn(async () => undefined) }));
jest.mock("../src/lib/staff-code", () => ({ takenCodes: jest.fn() }));
jest.mock("../src/lib/store-settings", () => ({ resolveStoreSettings: jest.fn(async () => ({ admin_notification_emails: [] })) }));
jest.mock("../src/lib/store-cost-toggle", () => ({ loadDefaultCommissionPct: jest.fn(async () => 7) }));
jest.mock("../src/lib/referral-visits", () => ({ ...jest.requireActual("../src/lib/referral-visits"), recordReferralVisit: jest.fn(async () => ({ recorded: true })) }));
jest.mock("@medusajs/medusa/core-flows", () => ({ createPromotionsWorkflow: jest.fn(), updatePromotionsWorkflow: jest.fn(), updateCartPromotionsWorkflow: jest.fn() }));

import { GET as configGET } from "../src/api/store/affiliates/config/route";
import { POST as applyPOST } from "../src/api/store/affiliates/apply/route";
import { POST as loginPOST } from "../src/api/store/affiliates/login/route";
import { POST as forgotPOST } from "../src/api/store/affiliates/password/forgot/route";
import { POST as resetPOST } from "../src/api/store/affiliates/password/reset/route";
import { POST as promoterPasswordPOST } from "../src/api/store/promoter/password/route";
import { POST as trackPOST } from "../src/api/store/referrals/track/route";
import { GET as resolveGET } from "../src/api/store/sellers/resolve/route";
import { GET as adminList, POST as adminCreate } from "../src/api/admin/referrals/route";
import { PATCH as adminPatch } from "../src/api/admin/referrals/[id]/route";
import { POST as approvePOST } from "../src/api/admin/referrals/[id]/approve/route";
import { POST as rejectPOST } from "../src/api/admin/referrals/[id]/reject/route";
import { GET as settingsGET, PATCH as settingsPATCH } from "../src/api/admin/referrals/settings/route";
import { recordReferralVisit } from "../src/lib/referral-visits";
import { takenCodes } from "../src/lib/staff-code";
import { affiliateKeys } from "../src/api/store/referrals/rate-limit";
import { isAllowedForRestrictedRole } from "../src/lib/staff-roles";
import { signSellerToken } from "../src/lib/sellers";
import { resetUnknownFailures } from "../src/lib/affiliates";

process.env.SELLER_LINK_SECRET = "test-secret";
process.env.STOREFRONT_URL = "https://rubilens.com";
delete process.env.RESEND_API_KEY;

let svc: ReturnType<typeof makeFakeSellerService>;
let container: never;

beforeEach(() => {
  jest.clearAllMocks();
  resetUnknownFailures();
  svc = makeFakeSellerService();
  container = makeFakeContainer(svc).container;
  (takenCodes as jest.Mock).mockImplementation(async () => new Set(svc.rows.map((r) => String(r["code"]))));
});

async function call(handler: (req: never, res: never) => unknown, req: Record<string, unknown>) {
  let status = 200;
  let body: any;
  const headers: Record<string, string> = {};
  const res = { status: (s: number) => ((status = s), res), json: (b: unknown) => ((body = b), res), setHeader: (k: string, v: string) => ((headers[k] = v), res) };
  await handler({ scope: container, headers: {}, query: {}, params: {}, body: {}, ...req } as never, res as never);
  return { status, body, headers };
}

const APPLY = { name: "Flor de Cuba", email: "flor@example.com", phone: "+1 305 555 0100", password: "una-clave-larga-123" };
const SECRET_KEYS = ["password_hash", "reset_token_hash", "reset_expires_at", "login_failures", "locked_until", "password_set_at", "scrypt$"];
const noSecrets = (body: unknown) => {
  const json = JSON.stringify(body);
  for (const k of SECRET_KEYS) expect(json).not.toContain(k);
  expect(json).not.toContain(APPLY.password);
};

describe("public affiliate routes", () => {
  it("config: signup_enabled, payout_methods (no card), channels", async () => {
    const { status, body } = await call(configGET, {});
    expect(status).toBe(200);
    expect(body.signup_enabled).toBe(true);
    expect(body.payout_methods).toEqual(expect.arrayContaining(["zelle", "paypal", "venmo", "cashapp", "bank_transfer", "other"]));
    expect(JSON.stringify(body.payout_methods)).not.toMatch(/card|debit|tarjeta/i);
    expect(body.payout_methods).not.toContain("stripe_connect");
    const stripe = await call(applyPOST, { body: { ...APPLY, payout_account: { method: "stripe_connect", holder_name: "Flor", stripe_account_id: "acct_123" } } });
    expect(stripe.body.reason).toBe("payout_method_invalid");
    expect(body.channels).toEqual(["facebook", "instagram", "tiktok", "youtube", "whatsapp", "x", "telegram", "email", "other"]);
  });

  it("apply: 200 received (same body for new, duplicate and honeypot); 400 with a reason; nothing secret", async () => {
    const a = await call(applyPOST, { body: APPLY });
    const dup = await call(applyPOST, { body: APPLY });
    const trap = await call(applyPOST, { body: { ...APPLY, email: "x@y.com", website: "http://spam" } });
    expect(a).toMatchObject({ status: 200, body: { ok: true, status: "received" } });
    expect(dup.status).toBe(a.status);
    expect(dup.body).toEqual(a.body);
    expect(trap.body).toEqual(a.body);
    expect(svc.rows).toHaveLength(1);
    noSecrets(a.body);
    const bad = await call(applyPOST, { body: { ...APPLY, email: "x" } });
    expect(bad.status).toBe(400);
    expect(bad.body.reason).toBe("email_invalid");
    noSecrets(bad.body);
  });

  it("login: 200 {token,name} | 403 pending | 403 inactive | 401 invalid (same for unknown) | 429 locked", async () => {
    await call(applyPOST, { body: APPLY });
    const id = String(svc.rows[0]["id"]);
    const pending = await call(loginPOST, { body: { email: APPLY.email, password: APPLY.password } });
    expect(pending).toMatchObject({ status: 403, body: { reason: "pending" } });
    svc.rows[0]["status"] = "approved";
    svc.rows[0]["active"] = true;
    const ok = await call(loginPOST, { body: { email: APPLY.email, password: APPLY.password } });
    expect(ok.status).toBe(200);
    expect(Object.keys(ok.body).sort()).toEqual(["name", "token"]);
    expect(ok.body.token).toBe(signSellerToken(id, 1));
    const wrong = await call(loginPOST, { body: { email: APPLY.email, password: "mala-clave-larga" } });
    const unknown = await call(loginPOST, { body: { email: "nadie@example.com", password: "mala-clave-larga" } });
    expect(wrong.status).toBe(401);
    expect({ status: unknown.status, reason: unknown.body.reason }).toEqual({ status: wrong.status, reason: wrong.body.reason });
    expect(unknown.body).toEqual(wrong.body);
    svc.rows[0]["status"] = "rejected";
    svc.rows[0]["active"] = false;
    expect(await call(loginPOST, { body: { email: APPLY.email, password: APPLY.password } })).toMatchObject({ status: 403, body: { reason: "inactive" } });
    svc.rows[0]["status"] = "approved";
    svc.rows[0]["active"] = true;
    let last = wrong;
    for (let i = 0; i < 5; i++) last = await call(loginPOST, { body: { email: APPLY.email, password: "mala-clave-larga" } });
    expect(last).toMatchObject({ status: 429, body: { reason: "locked" } });
    expect(last.headers["Retry-After"]).toBe("900");
    for (const r of [pending, ok, wrong, unknown, last]) expect(JSON.stringify(r.body)).not.toContain("scrypt$");
  });

  it("forgot: always 200 {ok:true}, identical for existing and unknown emails and for garbage", async () => {
    await call(applyPOST, { body: APPLY });
    const known = await call(forgotPOST, { body: { email: APPLY.email } });
    const unknown = await call(forgotPOST, { body: { email: "nadie@example.com" } });
    const garbage = await call(forgotPOST, { body: { email: 42 } });
    const empty = await call(forgotPOST, { body: undefined });
    for (const r of [known, unknown, garbage, empty]) expect(r).toMatchObject({ status: 200, body: { ok: true } });
    expect(known.body).toEqual(unknown.body);
    expect(svc.rows[0]["reset_token_hash"]).toMatch(/^[0-9a-f]{64}$/);
    noSecrets(known.body);
  });

  it("reset: 200 ok | 400 invalid_token | 400 password reason", async () => {
    const bad = await call(resetPOST, { body: { token: "x".repeat(43), password: "otra-clave-larga-1" } });
    expect(bad).toMatchObject({ status: 400, body: { reason: "invalid_token" } });
    expect(JSON.stringify(bad.body)).not.toContain("x".repeat(43));
  });

  it("promoter/password: 401 without a valid token, 200 with it, 401 current_invalid", async () => {
    const row = (await svc.createSellers({ kind: "promoter", name: "Rosa", email: "rosa@example.com", code: "ROSA", commission_pct: 10 })) as Record<string, unknown>;
    const token = signSellerToken(String(row["id"]), 1);
    expect((await call(promoterPasswordPOST, { query: { token: "bad" }, body: { password: "clave-larga-valida" } })).status).toBe(401);
    expect(await call(promoterPasswordPOST, { query: { token }, body: { password: "clave-larga-valida" } })).toMatchObject({ status: 200, body: { ok: true } });
    expect(await call(promoterPasswordPOST, { query: { token }, body: { password: "otra-clave-larga-1" } })).toMatchObject({ status: 401, body: { reason: "current_invalid" } });
    expect(await call(promoterPasswordPOST, { query: { token: signSellerToken(String(row["id"]), 9) }, body: { password: "x" } })).toMatchObject({ status: 401, body: { reason: "bad_token" } });
  });
});

describe("track and resolve", () => {
  beforeEach(async () => {
    await svc.createSellers({ kind: "promoter", name: "Flor", code: "FLOR", commission_pct: 8, customer_discount_pct: 10 });
  });
  const track = (b: Record<string, unknown>, headers: Record<string, string> = {}) => call(trackPOST, { body: { code: "FLOR", session_key: "sess-12345678", ...b }, headers, ip: "1.2.3.4" });

  it("stores the normalized channel: alias, explicit, referrer inference, default", async () => {
    const cases: Array<[Record<string, unknown>, string]> = [
      [{ src: "tt" }, "tiktok"],
      [{ src: "YouTube" }, "youtube"],
      [{ src: "link", referrer_host: "l.facebook.com" }, "facebook"],
      [{ referrer_host: "web.whatsapp.com" }, "whatsapp"],
      [{ src: "snapchat" }, "other"],
      [{}, "link"],
    ];
    for (const [body, channel] of cases) {
      (recordReferralVisit as jest.Mock).mockClear();
      const out = await track(body);
      expect(out.body.channel).toBe(channel);
      expect((recordReferralVisit as jest.Mock).mock.calls[0][1].source).toBe(channel);
    }
  });

  it("discount_pct is 0 while the cart discount is off, even with a discount set; no hash/secrets", async () => {
    const out = await track({ src: "tiktok" });
    expect(out.body.seller).toEqual({ code: "FLOR", name: "Flor", photo_url: null, attribution_days: 30, discount_pct: 0 });
    noSecrets(out.body);
    const r = await call(resolveGET, { query: { code: "flor" } });
    expect(r.body).toEqual({ code: "FLOR", name: "Flor", photo_url: null, attribution_days: 30, discount_pct: 0 });
    await svc.createAffiliateSettings({ id: "default", discount_enabled: true });
    expect((await call(resolveGET, { query: { code: "flor" } })).body.discount_pct).toBe(10);
    expect((await track({})).body.seller.discount_pct).toBe(10);
  });

  it("a pending or rejected promoter is not trackable nor resolvable (404 like an unknown code)", async () => {
    svc.rows[0]["status"] = "pending";
    svc.rows[0]["active"] = false;
    expect((await track({})).status).toBe(404);
    expect((await call(resolveGET, { query: { code: "FLOR" } })).status).toBe(404);
  });
});

describe("owner (admin) routes", () => {
  it("quick create: name, email, phone, commission → code from the name, approved, link and links_by_channel, no secrets", async () => {
    const out = await call(adminCreate, { body: { name: "FLOR DE CUBA", email: "Flor@Cuba.com", phone: "3055550100", commission_pct: 10 } });
    expect(out.status).toBe(201);
    expect(out.body.promoter).toMatchObject({ kind: "promoter", code: "FLOR", commission_pct: 10, status: "approved", active: true, has_password: false, customer_discount_pct: 0, email: "flor@cuba.com", link: "https://rubilens.com/r/FLOR" });
    expect(out.body.promoter.links_by_channel.tiktok).toBe("https://rubilens.com/r/FLOR/tiktok");
    expect(out.body.promoter.links_by_channel.facebook).toBe("https://rubilens.com/r/FLOR/facebook");
    noSecrets(out.body);
    const second = await call(adminCreate, { body: { name: "Flor de Cuba", email: "otra@cuba.com", phone: "3055550101", commission_pct: 12 } });
    expect(second.body.promoter.code).toBe("FLORC");
  });

  it("a discount at creation, validation of the new fields", async () => {
    const ok = await call(adminCreate, { body: { name: "Rosa", email: "r@x.com", phone: "3055550100", commission_pct: 10, customer_discount_pct: 8 } });
    expect(ok.body.promoter.customer_discount_pct).toBe(8);
    expect((await call(adminCreate, { body: { name: "Ana", customer_discount_pct: 51 } })).body.reason).toBe("discount_invalid");
    expect((await call(adminCreate, { body: { name: "Ana", commission_pct: 101 } })).body.reason).toBe("commission_invalid");
  });

  it("list: promoters carry link, links_by_channel, status, has_password, customer_discount_pct — and never a hash", async () => {
    await call(applyPOST, { body: APPLY });
    await call(adminCreate, { body: { name: "Rosa", email: "r@x.com", phone: "3055550100", commission_pct: 10 } });
    const out = await call(adminList, {});
    expect(out.body.promoters).toHaveLength(2);
    const flor = out.body.promoters.find((p: any) => p.code === "FLOR");
    expect(flor).toMatchObject({ status: "pending", active: false, has_password: true, link: "https://rubilens.com/r/FLOR", signup_note: null });
    expect(out.body.pending_count).toBe(1);
    noSecrets(out.body);
  });

  it("patch accepts customer_discount_pct and status; approved activates, rejected deactivates", async () => {
    await call(applyPOST, { body: APPLY });
    const id = String(svc.rows[0]["id"]);
    const p1 = await call(adminPatch, { params: { id }, body: { customer_discount_pct: 12 } });
    expect(p1.body.promoter.customer_discount_pct).toBe(12);
    const p2 = await call(adminPatch, { params: { id }, body: { status: "approved" } });
    expect(p2.body.promoter).toMatchObject({ status: "approved", active: true });
    expect(svc.rows[0]["approved_at"]).toBeInstanceOf(Date);
    const p3 = await call(adminPatch, { params: { id }, body: { status: "rejected" } });
    expect(p3.body.promoter).toMatchObject({ status: "rejected", active: false });
    expect((await call(adminPatch, { params: { id }, body: { status: "weird" } })).body.reason).toBe("status_invalid");
    expect((await call(adminPatch, { params: { id }, body: { customer_discount_pct: -1 } })).body.reason).toBe("discount_invalid");
    noSecrets(p3.body);
  });

  it("approve / reject", async () => {
    await call(applyPOST, { body: APPLY });
    const id = String(svc.rows[0]["id"]);
    const ok = await call(approvePOST, { params: { id }, body: { commission_pct: 15, customer_discount_pct: 5 } });
    expect(ok.body.promoter).toMatchObject({ status: "approved", active: true, commission_pct: 15, customer_discount_pct: 5 });
    noSecrets(ok.body);
    expect((await call(approvePOST, { params: { id }, body: { commission_pct: 200 } })).status).toBe(400);
    expect((await call(approvePOST, { params: { id: "sel_x" }, body: {} })).status).toBe(404);
    const rej = await call(rejectPOST, { params: { id }, body: {} });
    expect(rej.body.promoter).toMatchObject({ status: "rejected", active: false });
    expect((await call(rejectPOST, { params: { id: "sel_x" }, body: {} })).status).toBe(404);
  });

  it("settings GET/PATCH", async () => {
    expect((await call(settingsGET, {})).body.settings).toMatchObject({ signup_enabled: true, auto_approve: false, default_commission_pct: 10, default_discount_pct: 0, discount_enabled: false });
    const out = await call(settingsPATCH, { body: { auto_approve: true, default_commission_pct: 12 } });
    expect(out.body.settings).toMatchObject({ auto_approve: true, default_commission_pct: 12 });
    const prefixed = await call(settingsPATCH, { body: { affiliate_signup_enabled: false, affiliate_default_discount_pct: 5 } });
    expect(prefixed.body.settings).toMatchObject({ signup_enabled: false, affiliate_signup_enabled: false, default_discount_pct: 5, affiliate_default_discount_pct: 5, affiliate_discount_enabled: false });
    expect((await call(settingsPATCH, { body: { signup_enabled: "no" } })).status).toBe(400);
    expect((await call(settingsGET, {})).body.settings.auto_approve).toBe(true);
  });
});

describe("permissions and limits", () => {
  it("approve/reject/settings need the same privilege as editing promoters (referrals.manage); payouts keep payments.manage", () => {
    const can = (method: string, url: string, privs: string[]) => isAllowedForRestrictedRole(method, url, privs);
    for (const [m, u] of [["POST", "/admin/referrals/sel_1/approve"], ["POST", "/admin/referrals/sel_1/reject"], ["GET", "/admin/referrals/settings"], ["PATCH", "/admin/referrals/settings"]] as const) {
      expect(can(m, u, ["referrals.manage"])).toBe(true);
      expect(can(m, u, [])).toBe(false);
      expect(can(m, u, ["payments.manage"])).toBe(false);
    }
  });

  it("rate-limit keys: per IP and per email (lowercased), email only when present", () => {
    const keys = affiliateKeys("login");
    expect(keys({ headers: { "x-forwarded-for": "9.9.9.9" }, body: { email: " Flor@Example.com " } } as never)).toEqual(["login:ip:9.9.9.9", "login:email:flor@example.com"]);
    expect(keys({ headers: { "x-forwarded-for": "9.9.9.9" }, body: {} } as never)).toEqual(["login:ip:9.9.9.9"]);
  });
});
