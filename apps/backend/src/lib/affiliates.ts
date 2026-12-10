import type { INotificationModuleService, Logger, MedusaContainer } from "@medusajs/framework/types";
import { ContainerRegistrationKeys, Modules, PromotionActions } from "@medusajs/framework/utils";
import { createPromotionsWorkflow, updateCartPromotionsWorkflow, updatePromotionsWorkflow } from "@medusajs/medusa/core-flows";
import { countServer } from "./site-telemetry-data";
import { AFFILIATE_CHANNELS, deriveAffiliateCode, hashPassword, hashResetToken, isLocked, nextFailureState, newResetToken, normalizeEmail, parseCustomerDiscountPct, passwordProblem, resetTokenValid, RESET_TTL_MS, burnPasswordTime, verifyPassword, type PasswordProblem } from "./affiliate-core";
import { recordAudit } from "./audit";
import { resolveEmailLocale } from "./email/copy";
import { esc, shell } from "./email/order-confirmation";
import { isValidEmail, isValidName, isValidPhone } from "./field-rules";
import { normalizePayoutAccount, type PayoutValidationReason } from "./payout-account";
import { parsePayoutPref, type PayoutPref, type PrefReason } from "./affiliate-payout-run";
import { normalizeSellerCodeLoose } from "./order-board";
import {
  findRawSellerById,
  normalizeSocial,
  parseCommissionPct,
  resolveReferralOrigin,
  sellerService,
  signSellerToken,
} from "./sellers";
import { takenCodes } from "./staff-code";
import { resolveStoreSettings } from "./store-settings";
import { PAYOUT_METHODS } from "./payout-account";

/** What an applicant may pick: everything but Stripe Connect (that one needs an account id the owner sets up). No card numbers exist as a method. */
export const PUBLIC_PAYOUT_METHODS = PAYOUT_METHODS.filter((m) => m !== "stripe_connect");

/**
 * F18 · Affiliates (container side): the owner's program settings, public
 * application, login with lockout, password recovery, approval, and the
 * customer discount through Medusa promotions. The pure parts (hashing,
 * channels, codes) are in affiliate-core.ts.
 *
 * Nothing here returns or logs a password, a hash or a recovery token.
 */

// ── Settings ─────────────────────────────────────────────────────────────────

export interface AffiliateSettings {
  signup_enabled: boolean;
  auto_approve: boolean;
  default_commission_pct: number;
  default_discount_pct: number;
  /** Whether the customer discount is applied to carts (S5). Off by default. */
  discount_enabled: boolean;
  /** F19: nothing is paid on its own until the owner turns this on. */
  auto_payouts_enabled: boolean;
  /** Days a purchase must be older than before its commission can be paid (the return-guarantee window). */
  payout_hold_days: number;
  /** Smallest payout, in cents. */
  payout_min_cents: number;
  /** Largest single payout, in cents: a bigger one is not made and is reported. */
  max_per_payout_cents: number;
  /** Most the engine sends in one local day, in cents. */
  max_per_day_cents: number;
  /** Addresses that get the «a payout failed» email; empty = the store's administrator notification emails. */
  payout_notify_emails: string[];
  updated_by: string | null;
}

export const AFFILIATE_SETTINGS_DEFAULTS: AffiliateSettings = {
  signup_enabled: true,
  auto_approve: false,
  default_commission_pct: 10,
  default_discount_pct: 0,
  discount_enabled: false,
  auto_payouts_enabled: false,
  payout_hold_days: 30,
  payout_min_cents: 2500,
  max_per_payout_cents: 50000,
  max_per_day_cents: 200000,
  payout_notify_emails: [],
  updated_by: null,
};
/** Hard ceilings the owner cannot raise past (a typo of an extra zero must not become a payout). */
export const PAYOUT_LIMITS = { hold_days_max: 180, min_cents_min: 100, per_payout_max: 5_000_000, per_day_max: 20_000_000 } as const;
const SETTING_ID = "default";

export function normalizeAffiliateSettings(row: Record<string, unknown> | null | undefined): AffiliateSettings {
  const d = AFFILIATE_SETTINGS_DEFAULTS;
  if (!row) return { ...d };
  const pct = (v: unknown, fallback: number, parse: (x: unknown) => number | null) => {
    const n = v === undefined || v === null ? null : parse(v);
    return n === null ? fallback : n;
  };
  return {
    signup_enabled: row["signup_enabled"] === undefined || row["signup_enabled"] === null ? d.signup_enabled : row["signup_enabled"] !== false,
    auto_approve: row["auto_approve"] === true,
    default_commission_pct: pct(row["default_commission_pct"], d.default_commission_pct, parseCommissionPct),
    default_discount_pct: pct(row["default_discount_pct"], d.default_discount_pct, parseCustomerDiscountPct),
    discount_enabled: row["discount_enabled"] === true,
    auto_payouts_enabled: row["auto_payouts_enabled"] === true,
    payout_hold_days: intOr(row["payout_hold_days"], d.payout_hold_days, 0, PAYOUT_LIMITS.hold_days_max),
    payout_min_cents: intOr(row["payout_min_cents"], d.payout_min_cents, PAYOUT_LIMITS.min_cents_min, PAYOUT_LIMITS.per_payout_max),
    max_per_payout_cents: intOr(row["max_per_payout_cents"], d.max_per_payout_cents, PAYOUT_LIMITS.min_cents_min, PAYOUT_LIMITS.per_payout_max),
    max_per_day_cents: intOr(row["max_per_day_cents"], d.max_per_day_cents, PAYOUT_LIMITS.min_cents_min, PAYOUT_LIMITS.per_day_max),
    payout_notify_emails: splitEmails(row["payout_notify_emails"]),
    updated_by: (row["updated_by"] as string | null) ?? null,
  };
}

/** An integer inside [min, max], else the fallback. */
function intOr(v: unknown, fallback: number, min: number, max: number): number {
  const n = typeof v === "number" ? v : typeof v === "string" && v.trim() !== "" ? Number(v) : NaN;
  return Number.isInteger(n) && n >= min && n <= max ? n : fallback;
}

/** `a@x.com, b@y.com` (or an array) → the valid addresses, lowercase, no repeats, at most 5. */
export function splitEmails(v: unknown): string[] {
  const list = Array.isArray(v) ? v : typeof v === "string" ? v.split(/[,;\s]+/) : [];
  const out: string[] = [];
  for (const x of list) {
    const e = String(x ?? "").trim().toLowerCase();
    if (e && isValidEmail(e) && !out.includes(e)) out.push(e);
  }
  return out.slice(0, 5);
}

export async function getAffiliateSettings(container: MedusaContainer): Promise<AffiliateSettings> {
  try {
    const rows = (await sellerService(container).listAffiliateSettings({ id: SETTING_ID }, { take: 1 })) as unknown as Record<string, unknown>[];
    return normalizeAffiliateSettings(rows.find((r) => !r["deleted_at"]));
  } catch {
    // An un-migrated table must never take the public form down.
    return { ...AFFILIATE_SETTINGS_DEFAULTS };
  }
}

export type SettingsPatch = Partial<
  Pick<
    AffiliateSettings,
    | "signup_enabled"
    | "auto_approve"
    | "default_commission_pct"
    | "default_discount_pct"
    | "discount_enabled"
    | "auto_payouts_enabled"
    | "payout_hold_days"
    | "payout_min_cents"
    | "max_per_payout_cents"
    | "max_per_day_cents"
    | "payout_notify_emails"
  >
>;

/** Validates the owner's edit: unknown keys ignored, wrong types refused with a reason. Pure. */
export function parseSettingsPatch(body: unknown): { patch: SettingsPatch } | { reason: string } {
  if (!body || typeof body !== "object" || Array.isArray(body)) return { reason: "bad_body" };
  // The spec names the settings `affiliate_*`; both spellings are accepted (the prefixed one wins when both come).
  const b: Record<string, unknown> = { ...(body as Record<string, unknown>) };
  for (const k of ["signup_enabled", "auto_approve", "default_commission_pct", "default_discount_pct"]) {
    if (b[`affiliate_${k}`] !== undefined) b[k] = b[`affiliate_${k}`];
  }
  if (b["affiliate_discount_enabled"] !== undefined) b["discount_enabled"] = b["affiliate_discount_enabled"];
  const patch: SettingsPatch = {};
  for (const key of ["signup_enabled", "auto_approve", "discount_enabled", "auto_payouts_enabled"] as const) {
    if (b[key] === undefined) continue;
    if (typeof b[key] !== "boolean") return { reason: `${key}_invalid` };
    patch[key] = b[key] as boolean;
  }
  if (b["default_commission_pct"] !== undefined) {
    const n = parseCommissionPct(b["default_commission_pct"]);
    if (n === null) return { reason: "commission_invalid" };
    patch.default_commission_pct = n;
  }
  if (b["default_discount_pct"] !== undefined) {
    const n = parseCustomerDiscountPct(b["default_discount_pct"]);
    if (n === null) return { reason: "discount_invalid" };
    patch.default_discount_pct = n;
  }
  // F19 · payouts: whole cents / days inside hard ceilings.
  const whole = (key: "payout_hold_days" | "payout_min_cents" | "max_per_payout_cents" | "max_per_day_cents", min: number, max: number, reason: string): string | null => {
    if (b[key] === undefined) return null;
    const v = b[key];
    const n = typeof v === "number" ? v : typeof v === "string" && /^\d{1,9}$/.test(v.trim()) ? Number(v) : NaN;
    if (!Number.isInteger(n) || n < min || n > max) return reason;
    patch[key] = n;
    return null;
  };
  const bad =
    whole("payout_hold_days", 0, PAYOUT_LIMITS.hold_days_max, "hold_days_invalid") ??
    whole("payout_min_cents", PAYOUT_LIMITS.min_cents_min, PAYOUT_LIMITS.per_payout_max, "min_invalid") ??
    whole("max_per_payout_cents", PAYOUT_LIMITS.min_cents_min, PAYOUT_LIMITS.per_payout_max, "max_per_payout_invalid") ??
    whole("max_per_day_cents", PAYOUT_LIMITS.min_cents_min, PAYOUT_LIMITS.per_day_max, "max_per_day_invalid");
  if (bad) return { reason: bad };
  if (b["payout_notify_emails"] !== undefined) {
    const raw = b["payout_notify_emails"];
    const items = Array.isArray(raw) ? raw : typeof raw === "string" ? raw.split(/[,;\s]+/).filter(Boolean) : null;
    if (!items || items.length > 5 || items.some((x) => typeof x !== "string" || !isValidEmail(x.trim().toLowerCase()))) return { reason: "notify_emails_invalid" };
    patch.payout_notify_emails = splitEmails(items);
  }
  return { patch };
}

/** The limits must nest: minimum ≤ per payout ≤ per day. Checked on the MERGED values (a patch of one field is judged against the others). Pure. */
export function payoutLimitsProblem(s: Pick<AffiliateSettings, "payout_min_cents" | "max_per_payout_cents" | "max_per_day_cents">): "limits_inconsistent" | null {
  return s.payout_min_cents <= s.max_per_payout_cents && s.max_per_payout_cents <= s.max_per_day_cents ? null : "limits_inconsistent";
}

/** The settings as the admin API returns them: the short names and the spec's `affiliate_*` names, same values. */
export function settingsView(s: AffiliateSettings) {
  return {
    ...s,
    affiliate_signup_enabled: s.signup_enabled,
    affiliate_auto_approve: s.auto_approve,
    affiliate_default_commission_pct: s.default_commission_pct,
    affiliate_default_discount_pct: s.default_discount_pct,
    affiliate_discount_enabled: s.discount_enabled,
    payout_notify_emails: s.payout_notify_emails,
  };
}

export async function saveAffiliateSettings(container: MedusaContainer, patch: SettingsPatch, actorId: string | null): Promise<{ before: AffiliateSettings; after: AffiliateSettings }> {
  const before = await getAffiliateSettings(container);
  const after: AffiliateSettings = { ...before, ...patch, updated_by: actorId };
  const svc = sellerService(container);
  const [row] = (await svc.listAffiliateSettings({ id: SETTING_ID }, { take: 1 })) as unknown as Record<string, unknown>[];
  const data = {
    signup_enabled: after.signup_enabled,
    auto_approve: after.auto_approve,
    default_commission_pct: after.default_commission_pct,
    default_discount_pct: after.default_discount_pct,
    discount_enabled: after.discount_enabled,
    auto_payouts_enabled: after.auto_payouts_enabled,
    payout_hold_days: after.payout_hold_days,
    payout_min_cents: after.payout_min_cents,
    max_per_payout_cents: after.max_per_payout_cents,
    max_per_day_cents: after.max_per_day_cents,
    payout_notify_emails: after.payout_notify_emails.length ? after.payout_notify_emails.join(",") : null,
    updated_by: actorId,
  };
  if (row) await svc.updateAffiliateSettings({ id: SETTING_ID, ...data });
  else await svc.createAffiliateSettings({ id: SETTING_ID, ...data });
  return { before, after };
}

// ── Lookups ──────────────────────────────────────────────────────────────────

/** Live promoter rows with this email (emails are stored lowercase). */
export async function promoterRowsByEmail(container: MedusaContainer, email: string): Promise<Record<string, unknown>[]> {
  if (!email) return [];
  const rows = (await sellerService(container).listSellers({ kind: "promoter", email }, { take: 20 })) as unknown as Record<string, unknown>[];
  return rows.filter((r) => !r["deleted_at"] && r["kind"] === "promoter" && normalizeEmail(r["email"]) === email);
}

const isUniqueViolation = (e: unknown) => /duplicate key|unique constraint|already exists/i.test(String((e as Error)?.message ?? ""));

// ── Public application ───────────────────────────────────────────────────────

export type ApplyBody = {
  name?: unknown;
  email?: unknown;
  phone?: unknown;
  password?: unknown;
  signup_note?: unknown;
  social?: unknown;
  payout_account?: unknown;
  /** F19: how she wants to be paid ({ schedule, day?, weekday?, threshold_cents? }); optional. */
  payout_pref?: unknown;
  website?: unknown;
};

export type ApplyReason = "name_invalid" | "email_invalid" | "phone_invalid" | "signup_note_invalid" | "signup_closed" | PasswordProblem | PayoutValidationReason | PrefReason;

export type ApplyResult =
  | { ok: true; status: "received" }
  | { ok: false; reason: ApplyReason; status: 400 | 403 };

const text = (v: unknown, max: number): string => (typeof v === "string" ? v.trim().slice(0, max) : "");

/**
 * Pure: validates an application body. Returns the clean values or the first
 * reason. The password is checked against the email and the name.
 */
export function validateApplication(body: ApplyBody): { ok: true; value: { name: string; email: string; phone: string; password: string; note: string | null } } | { ok: false; reason: ApplyReason } {
  const name = text(body.name, 80);
  if (name.length < 2 || !isValidName(name)) return { ok: false, reason: "name_invalid" };
  const email = normalizeEmail(body.email);
  if (!email || !isValidEmail(email)) return { ok: false, reason: "email_invalid" };
  const phone = text(body.phone, 20);
  if (!phone || !isValidPhone(phone)) return { ok: false, reason: "phone_invalid" };
  const problem = passwordProblem(body.password, { email, name });
  if (problem) return { ok: false, reason: problem };
  if (body.signup_note !== undefined && body.signup_note !== null && typeof body.signup_note !== "string") return { ok: false, reason: "signup_note_invalid" };
  const note = text(body.signup_note, 1000) || null;
  return { ok: true, value: { name, email, phone, password: body.password as string, note } };
}

/**
 * POST /store/affiliates/apply. An email that already has an account creates
 * nothing and gets exactly the success answer; a filled honeypot (`website`)
 * likewise. The password is hashed BEFORE the lookup so both paths cost the same.
 */
export async function applyAffiliate(container: MedusaContainer, body: ApplyBody): Promise<ApplyResult> {
  const received: ApplyResult = { ok: true, status: "received" };
  if (typeof body.website === "string" && body.website.trim() !== "") {
    countServer(container, "affiliate_honeypot");
    return received;
  }
  const logger = container.resolve<Logger>(ContainerRegistrationKeys.LOGGER);

  const settings = await getAffiliateSettings(container);
  if (!settings.signup_enabled) return { ok: false, reason: "signup_closed", status: 403 };

  const checked = validateApplication(body);
  if (!checked.ok) return { ok: false, reason: checked.reason, status: 400 };
  const { name, email, phone, password, note } = checked.value;

  let payout: Record<string, unknown> | null = null;
  if (body.payout_account !== undefined && body.payout_account !== null) {
    const method = String((body.payout_account as Record<string, unknown>)?.["method"] ?? "").toLowerCase();
    if (method === "stripe_connect") return { ok: false, reason: "payout_method_invalid", status: 400 };
    const res = normalizePayoutAccount(body.payout_account, null);
    if (!res.ok) return { ok: false, reason: res.reason, status: 400 };
    payout = (res.account as unknown as Record<string, unknown> | null) ?? null;
  }

  // F19: how she wants to be paid, judged against the owner's current minimum and ceiling. Optional (none = monthly, day 1).
  let payoutPref: PayoutPref | null = null;
  if (body.payout_pref !== undefined && body.payout_pref !== null) {
    const parsed = parsePayoutPref(body.payout_pref, { min_cents: settings.payout_min_cents, max_per_payout_cents: settings.max_per_payout_cents });
    if (!parsed.ok) return { ok: false, reason: parsed.reason, status: 400 };
    payoutPref = parsed.pref;
  }

  const password_hash = hashPassword(password);
  const existing = await promoterRowsByEmail(container, email);
  if (existing.length) return received;

  const taken = await takenCodes(container);
  const code = deriveAffiliateCode(name, taken);
  const now = new Date();
  const approved = settings.auto_approve;
  let created: Record<string, unknown>;
  try {
    created = (await sellerService(container).createSellers({
      kind: "promoter",
      name,
      email,
      phone,
      code,
      commission_pct: settings.default_commission_pct,
      customer_discount_pct: approved ? settings.default_discount_pct : 0,
      status: approved ? "approved" : "pending",
      active: approved,
      password_hash,
      password_set_at: now,
      applied_at: now,
      approved_at: approved ? now : null,
      signup_note: note,
      social: normalizeSocial(body.social) as unknown as Record<string, unknown> | null,
      payout_account: payout,
      payout_pref: payoutPref as unknown as Record<string, unknown> | null,
      attribution_days: 30,
      allow_self_edit: true,
      address: null,
      address_separate: false,
      establishment_id: null,
      terminal_id: null,
      user_id: null,
      notes: null,
      token_version: 1,
    })) as unknown as Record<string, unknown>;
  } catch (error) {
    if (isUniqueViolation(error)) return received; // two applications at once: one account
    throw error;
  }

  await recordAudit(container, {
    actorId: null,
    action: "affiliate.apply",
    entity: "seller",
    entityId: String(created["id"]),
    after: { code, status: approved ? "approved" : "pending" },
  });
  await notifyAdminsApplication(container, { id: String(created["id"]), name, email, phone, code, note, approved }).catch((e) =>
    logger.warn(`[affiliates] admin notification failed: ${(e as Error).message}`)
  );
  if (approved) await syncAffiliatePromotion(container, created).catch(() => undefined);
  return received;
}

/** Best-effort email to the store's administrators: someone applied. */
export async function notifyAdminsApplication(
  container: MedusaContainer,
  a: { id: string; name: string; email: string; phone: string; code: string; note: string | null; approved: boolean }
): Promise<void> {
  const settings = await resolveStoreSettings(container);
  const recipients = settings.admin_notification_emails;
  if (!recipients.length) return;
  const locale = resolveEmailLocale(process.env.STORE_NOTIFICATION_LOCALE);
  const es = locale !== "en";
  const subject = es ? `Nueva solicitud de afiliada: ${a.name}` : `New affiliate application: ${a.name}`;
  const body = es
    ? a.approved ? "Se aprobó automáticamente con la comisión por defecto." : "Está pendiente de tu aprobación en Referidos → Solicitudes."
    : a.approved ? "Auto-approved with the default commission." : "Waiting for your approval in Referrals → Applications.";
  const rows: Array<[string, string]> = [
    [es ? "Nombre" : "Name", a.name],
    ["Email", a.email],
    [es ? "Celular" : "Phone", a.phone],
    [es ? "Código" : "Code", a.code],
  ];
  if (a.note) rows.push([es ? "Cómo promocionará" : "How she will promote", a.note.slice(0, 300)]);
  const table = rows.map(([k, v]) => `<tr><td style="padding:6px 0;color:#64748b;font-size:13px">${esc(k)}</td><td style="padding:6px 0;text-align:right;font-size:13px">${esc(v)}</td></tr>`).join("");
  const html = shell(subject, body, `<p style="margin:0 0 12px;font-size:14px">${esc(body)}</p><table role="presentation" style="width:100%;border-collapse:collapse">${table}</table>`, locale);
  const text = `${subject}\n\n${body}\n${rows.map(([k, v]) => `${k}: ${v}`).join("\n")}`;
  const notif = container.resolve<INotificationModuleService>(Modules.NOTIFICATION);
  for (const to of recipients) {
    await notif.createNotifications({
      to,
      channel: "email",
      template: "affiliate-application-admin",
      trigger_type: "affiliate.apply",
      resource_id: a.id,
      resource_type: "seller",
      content: { subject, html, text },
    });
  }
}

// ── Login ────────────────────────────────────────────────────────────────────

export type LoginResult =
  | { kind: "ok"; token: string; name: string }
  | { kind: "pending" }
  | { kind: "inactive" }
  | { kind: "invalid" }
  | { kind: "locked" };

/**
 * Failures for emails that have NO account, kept in memory with the same
 * 5-strikes / 15-minutes rule, so "locked" does not reveal which emails exist.
 */
const unknownFailures = new Map<string, { failures: number; until: Date | null }>();
const UNKNOWN_CAP = 5000;
export function resetUnknownFailures(): void {
  unknownFailures.clear();
}
function unknownState(key: string, now: Date) {
  const s = unknownFailures.get(key);
  if (s?.until && s.until.getTime() <= now.getTime()) unknownFailures.delete(key);
  return unknownFailures.get(key) ?? { failures: 0, until: null as Date | null };
}

/**
 * Email + password. The answer for an unknown email and for a wrong password
 * is the same (`invalid`) and costs the same (a scrypt run either way); the
 * state answers (`pending`, `inactive`) are given only to a correct password.
 */
export async function loginAffiliate(container: MedusaContainer, emailRaw: unknown, password: unknown, now = new Date()): Promise<LoginResult> {
  const email = normalizeEmail(emailRaw);
  const pass = typeof password === "string" ? password.slice(0, 1024) : "";
  const rows = email && isValidEmail(email) ? await promoterRowsByEmail(container, email) : [];
  const row = rows.find((r) => typeof r["password_hash"] === "string" && r["password_hash"]) ?? null;

  if (!row) {
    const key = email || "-";
    const state = unknownState(key, now);
    if (state.until) {
      burnPasswordTime(pass);
      countServer(container, "affiliate_locked");
      return { kind: "locked" };
    }
    burnPasswordTime(pass);
    countServer(container, "affiliate_login_fail");
    const next = nextFailureState(state.failures, now);
    if (unknownFailures.size >= UNKNOWN_CAP) unknownFailures.delete(unknownFailures.keys().next().value as string);
    unknownFailures.set(key, { failures: next.login_failures, until: next.locked_until });
    return next.locked_until ? { kind: "locked" } : { kind: "invalid" };
  }

  if (isLocked(row["locked_until"], now)) {
    countServer(container, "affiliate_locked");
    return { kind: "locked" };
  }

  const svc = sellerService(container);
  if (!verifyPassword(pass, row["password_hash"])) {
    const next = nextFailureState(Number(row["login_failures"] ?? 0), now);
    await svc.updateSellers([{ id: String(row["id"]), login_failures: next.login_failures, locked_until: next.locked_until }]);
    countServer(container, "affiliate_login_fail");
    return next.locked_until ? { kind: "locked" } : { kind: "invalid" };
  }

  if (Number(row["login_failures"] ?? 0) !== 0 || row["locked_until"]) {
    await svc.updateSellers([{ id: String(row["id"]), login_failures: 0, locked_until: null }]);
  }
  const status = String(row["status"] ?? "approved");
  if (status === "pending") return { kind: "pending" };
  if (status !== "approved" || row["active"] === false) return { kind: "inactive" };
  return { kind: "ok", token: signSellerToken(String(row["id"]), Number(row["token_version"] ?? 1) || 1), name: String(row["name"] ?? "") };
}

// ── Password recovery ────────────────────────────────────────────────────────

/** Which of the rows sharing an email gets the recovery: one with a password first, then an approved one. */
function pickForRecovery(rows: Record<string, unknown>[]): Record<string, unknown> | null {
  const usable = rows.filter((r) => String(r["status"] ?? "approved") !== "rejected");
  const rank = (r: Record<string, unknown>) => (r["password_hash"] ? 0 : 1) + (String(r["status"] ?? "approved") === "approved" ? 0 : 2);
  return usable.sort((a, b) => rank(a) - rank(b))[0] ?? null;
}

/**
 * POST /store/affiliates/password/forgot. Stores the SHA-256 of a random
 * token valid for 1 hour and emails the link. Always resolves without telling
 * whether the email exists; `deliver` is the (unawaited by the route) email
 * send, so an existing account does not answer measurably slower.
 */
export async function requestPasswordReset(
  container: MedusaContainer,
  emailRaw: unknown,
  opts: { origin?: string | null; locale?: unknown; now?: Date } = {}
): Promise<{ deliver: Promise<void> | null }> {
  const logger = container.resolve<Logger>(ContainerRegistrationKeys.LOGGER);
  const email = normalizeEmail(emailRaw);
  if (!email || !isValidEmail(email)) return { deliver: null };
  const row = pickForRecovery(await promoterRowsByEmail(container, email));
  if (!row) return { deliver: null };

  const now = opts.now ?? new Date();
  const { token, hash } = newResetToken();
  await sellerService(container).updateSellers([{ id: String(row["id"]), reset_token_hash: hash, reset_expires_at: new Date(now.getTime() + RESET_TTL_MS) }]);
  await recordAudit(container, { actorId: null, action: "affiliate.password", entity: "seller", entityId: String(row["id"]), after: { event: "reset_requested" } });

  const origin = resolveReferralOrigin(opts.origin ?? (row["storefront_origin"] as string | null));
  const link = `${origin}/afiliados/clave?t=${token}`;
  const locale = resolveEmailLocale(opts.locale ?? process.env.STORE_NOTIFICATION_LOCALE);
  const deliver = (async () => {
    try {
      if (!process.env.RESEND_API_KEY) {
        // No email provider: say so, never print the link.
        logger.warn(`[affiliates] password recovery requested for seller ${String(row["id"])} but no email provider is configured; the link was not delivered.`);
        return;
      }
      const es = locale !== "en";
      const subject = es ? "Restablece tu contraseña de afiliada" : "Reset your affiliate password";
      const intro = es ? "Pediste restablecer tu contraseña. El enlace vale 1 hora y sirve una sola vez." : "You asked to reset your password. The link is valid for 1 hour and works once.";
      const cta = es ? "Elegir nueva contraseña" : "Choose a new password";
      const ignore = es ? "Si no fuiste tú, ignora este mensaje: tu contraseña no cambia." : "If this wasn't you, ignore this message: your password does not change.";
      const inner = `<p style="margin:0 0 12px;font-size:14px;line-height:1.5">${esc(intro)}</p><p style="margin:16px 0"><a href="${esc(link)}" style="display:inline-block;padding:10px 16px;background:#0f2537;color:#ffffff;text-decoration:none;border-radius:8px;font-weight:600;font-size:13px">${esc(cta)}</a></p><p style="margin:0;font-size:12px;color:#64748b">${esc(ignore)}</p>`;
      const notif = container.resolve<INotificationModuleService>(Modules.NOTIFICATION);
      // The link lives in `content` only: the local fallback provider logs `data`, never `content`.
      await notif.createNotifications({
        to: email,
        channel: "email",
        template: "affiliate-password-reset",
        trigger_type: "affiliate.password_reset",
        content: { subject, html: shell(subject, intro, inner, locale), text: `${intro}\n${link}\n${ignore}` },
      });
    } catch (e) {
      logger.warn(`[affiliates] password recovery email failed: ${(e as Error).message}`);
    }
  })();
  return { deliver };
}

export type ResetResult = { ok: true } | { ok: false; reason: "invalid_token" | PasswordProblem };

/**
 * POST /store/affiliates/password/reset. One use: the token hash is cleared,
 * `token_version` goes up (old dashboard links stop working) and the lockout
 * is lifted. A refused password does not burn the token.
 */
export async function resetPassword(container: MedusaContainer, token: unknown, password: unknown, now = new Date()): Promise<ResetResult> {
  if (typeof token !== "string" || token.length < 20 || token.length > 200) return { ok: false, reason: "invalid_token" };
  const rows = (await sellerService(container).listSellers({ reset_token_hash: hashResetToken(token) }, { take: 2 })) as unknown as Record<string, unknown>[];
  const row = rows.find((r) => !r["deleted_at"] && r["kind"] === "promoter" && resetTokenValid(token, r["reset_token_hash"], r["reset_expires_at"], now));
  if (!row) return { ok: false, reason: "invalid_token" };
  const problem = passwordProblem(password, { email: row["email"] as string | null, name: row["name"] as string | null });
  if (problem) return { ok: false, reason: problem };
  try {
    await sellerService(container).updateSellers([
      {
        id: String(row["id"]),
        password_hash: hashPassword(password as string),
        password_set_at: now,
        reset_token_hash: null,
        reset_expires_at: null,
        token_version: (Number(row["token_version"] ?? 1) || 1) + 1,
        login_failures: 0,
        locked_until: null,
      },
    ]);
  } catch (error) {
    if (isUniqueViolation(error)) return { ok: false, reason: "invalid_token" };
    throw error;
  }
  await recordAudit(container, { actorId: null, action: "affiliate.password", entity: "seller", entityId: String(row["id"]), after: { event: "reset_done" } });
  return { ok: true };
}

export type SetPasswordResult = { ok: true } | { ok: false; status: 400 | 401 | 409 | 422 | 429; reason: string };

/**
 * POST /store/promoter/password: set (first time, no `current`) or change a
 * password from the promoter's own panel. A wrong `current` counts as a login
 * failure (same lockout).
 */
export async function setPromoterPassword(container: MedusaContainer, sellerId: string, body: { current?: unknown; password?: unknown }, now = new Date()): Promise<SetPasswordResult> {
  const row = await findRawSellerById(container, sellerId);
  if (!row || row["kind"] !== "promoter") return { ok: false, status: 401, reason: "bad_token" };
  const email = normalizeEmail(row["email"]);
  if (!email) return { ok: false, status: 422, reason: "email_required" };
  const problem = passwordProblem(body.password, { email, name: row["name"] as string });
  if (problem) return { ok: false, status: 400, reason: problem };
  const svc = sellerService(container);
  if (row["password_hash"]) {
    if (isLocked(row["locked_until"], now)) return { ok: false, status: 429, reason: "locked" };
    if (typeof body.current !== "string" || !verifyPassword(body.current, row["password_hash"])) {
      const next = nextFailureState(Number(row["login_failures"] ?? 0), now);
      await svc.updateSellers([{ id: sellerId, login_failures: next.login_failures, locked_until: next.locked_until }]);
      return next.locked_until ? { ok: false, status: 429, reason: "locked" } : { ok: false, status: 401, reason: "current_invalid" };
    }
  }
  try {
    await svc.updateSellers([{ id: sellerId, password_hash: hashPassword(body.password as string), password_set_at: now, login_failures: 0, locked_until: null }]);
  } catch (error) {
    if (isUniqueViolation(error)) return { ok: false, status: 409, reason: "email_in_use" };
    throw error;
  }
  await recordAudit(container, { actorId: null, action: "affiliate.password", entity: "seller", entityId: sellerId, after: { event: row["password_hash"] ? "changed" : "set" } });
  return { ok: true };
}

// ── Approval ─────────────────────────────────────────────────────────────────

export type DecisionError = { reason: "not_found" | "commission_invalid" | "discount_invalid"; status: 404 | 400 };

/** Approve: `approved` + active, approval date; optional commission and discount. Returns the updated row. */
export async function approveAffiliate(
  container: MedusaContainer,
  id: string,
  body: { commission_pct?: unknown; customer_discount_pct?: unknown },
  now = new Date()
): Promise<{ row: Record<string, unknown> } | DecisionError> {
  const raw = await findRawSellerById(container, id);
  if (!raw || raw["kind"] !== "promoter") return { reason: "not_found", status: 404 };
  const data: Record<string, unknown> = { status: "approved", active: true, approved_at: raw["approved_at"] ?? now };
  if (body.commission_pct !== undefined && body.commission_pct !== null && body.commission_pct !== "") {
    const pct = parseCommissionPct(body.commission_pct);
    if (pct === null) return { reason: "commission_invalid", status: 400 };
    data["commission_pct"] = pct;
  }
  if (body.customer_discount_pct !== undefined && body.customer_discount_pct !== null && body.customer_discount_pct !== "") {
    const pct = parseCustomerDiscountPct(body.customer_discount_pct);
    if (pct === null) return { reason: "discount_invalid", status: 400 };
    data["customer_discount_pct"] = pct;
  }
  const [updated] = (await sellerService(container).updateSellers([{ id, ...data }])) as unknown as Record<string, unknown>[];
  const row = updated ?? { ...raw, ...data };
  await syncAffiliatePromotion(container, row).catch(() => undefined);
  return { row };
}

export async function rejectAffiliate(container: MedusaContainer, id: string): Promise<{ row: Record<string, unknown> } | DecisionError> {
  const raw = await findRawSellerById(container, id);
  if (!raw || raw["kind"] !== "promoter") return { reason: "not_found", status: 404 };
  const data = { status: "rejected", active: false };
  const [updated] = (await sellerService(container).updateSellers([{ id, ...data }])) as unknown as Record<string, unknown>[];
  const row = updated ?? { ...raw, ...data };
  await syncAffiliatePromotion(container, row).catch(() => undefined);
  return { row };
}

// ── Customer discount (S5) ───────────────────────────────────────────────────

/** Internal promotion code of a promoter. */
export const affiliatePromoCode = (code: string): string => `AF-${String(code).toUpperCase()}`;

/**
 * The discount a cart arriving with this seller's code earns, decided here
 * and nowhere else: 0 unless the feature is on, the seller is approved and
 * active, and has a discount set. Pure.
 */
export function effectiveDiscountPct(seller: { status?: unknown; active?: unknown; customer_discount_pct?: unknown }, settings: Pick<AffiliateSettings, "discount_enabled">): number {
  if (!settings.discount_enabled) return 0;
  if (String(seller.status ?? "approved") !== "approved" || seller.active === false) return 0;
  const n = Number(seller.customer_discount_pct ?? 0);
  return Number.isFinite(n) && n > 0 ? Math.min(50, n) : 0;
}

/**
 * Keeps the Medusa promotion `AF-<CODE>` in step with the promoter: a
 * percentage off the items, no usage limit, `draft` when the discount is 0 or
 * the promoter is not approved and active. Does nothing while the feature is
 * off (no promotion is created for a discount nobody can use). Best effort:
 * callers catch.
 */
export async function syncAffiliatePromotion(container: MedusaContainer, sellerRow: Record<string, unknown>): Promise<void> {
  const settings = await getAffiliateSettings(container);
  if (!settings.discount_enabled) return;
  const code = affiliatePromoCode(String(sellerRow["code"] ?? ""));
  const pct = effectiveDiscountPct({ ...sellerRow }, { discount_enabled: true });
  const promotions = container.resolve<{ listPromotions: (f: Record<string, unknown>, c?: Record<string, unknown>) => Promise<Array<{ id: string }>> }>(Modules.PROMOTION);
  const [existing] = await promotions.listPromotions({ code }, { take: 1 });
  if (!existing) {
    if (pct <= 0) return;
    await createPromotionsWorkflow(container).run({
      input: {
        promotionsData: [
          {
            code,
            type: "standard",
            status: "active",
            is_automatic: false,
            application_method: { type: "percentage", target_type: "items", allocation: "across", value: pct },
          },
        ],
      },
    });
    return;
  }
  await updatePromotionsWorkflow(container).run({
    input: { promotionsData: [pct > 0 ? { id: existing.id, status: "active", application_method: { value: pct } } : { id: existing.id, status: "draft" }] },
  });
}

/** Re-syncs every promoter (when the owner turns the discount on). */
export async function syncAllAffiliatePromotions(container: MedusaContainer): Promise<number> {
  const rows = (await sellerService(container).listSellers({ kind: "promoter" }, { take: 500 })) as unknown as Record<string, unknown>[];
  let n = 0;
  for (const r of rows.filter((x) => !x["deleted_at"])) {
    await syncAffiliatePromotion(container, r).then(() => n++).catch(() => undefined);
  }
  return n;
}

export type CartDiscountResult =
  | { applied: true; discount_pct: number; promo_code: string }
  | { applied: false; discount_pct: 0; reason: "disabled" | "no_cart" | "no_code" | "unknown_code" | "no_discount" | "other_promotion" | "failed" };

/**
 * POST /store/affiliates/discount { cart_id }. Reads `seller_code` from the
 * cart's own metadata and applies (or removes) the promoter's `AF-` promotion
 * through Medusa's official workflow. The client never sends a percentage.
 * It never stacks: a cart that already carries any other promotion is left alone.
 */
export async function applyCartDiscount(container: MedusaContainer, cartId: unknown): Promise<CartDiscountResult> {
  const no = (reason: Extract<CartDiscountResult, { applied: false }>["reason"]): CartDiscountResult => ({ applied: false, discount_pct: 0, reason });
  const settings = await getAffiliateSettings(container);
  if (!settings.discount_enabled) return no("disabled");
  if (typeof cartId !== "string" || !/^cart_[A-Za-z0-9]{10,40}$/.test(cartId)) return no("no_cart");
  const logger = container.resolve<Logger>(ContainerRegistrationKeys.LOGGER);
  try {
    const query = container.resolve(ContainerRegistrationKeys.QUERY);
    const { data } = await query.graph({ entity: "cart", fields: ["id", "metadata", "promotions.code"], filters: { id: cartId } });
    const cart = data?.[0] as { id: string; metadata?: Record<string, unknown> | null; promotions?: Array<{ code?: string | null } | null> } | undefined;
    if (!cart) return no("no_cart");
    const code = normalizeSellerCodeLoose(cart.metadata?.["seller_code"]);
    if (!code) return no("no_code");
    const rows = (await sellerService(container).listSellers({ code }, { take: 1 })) as unknown as Record<string, unknown>[];
    const seller = rows.find((r) => !r["deleted_at"] && r["kind"] === "promoter");
    if (!seller) return no("unknown_code");
    const promoCode = affiliatePromoCode(code);
    const codes = (cart.promotions ?? []).map((p) => String(p?.code ?? "")).filter(Boolean);
    const others = codes.filter((c) => c !== promoCode);
    const pct = effectiveDiscountPct(seller, settings);
    if (others.length) return no("other_promotion");
    if (pct <= 0) {
      if (codes.includes(promoCode)) await updateCartPromotionsWorkflow(container).run({ input: { cart_id: cartId, promo_codes: [promoCode], action: PromotionActions.REMOVE, force_refresh_payment_collection: true } });
      return no("no_discount");
    }
    await syncAffiliatePromotion(container, seller);
    if (!codes.includes(promoCode)) {
      await updateCartPromotionsWorkflow(container).run({ input: { cart_id: cartId, promo_codes: [promoCode], action: PromotionActions.ADD, force_refresh_payment_collection: true } });
    }
    return { applied: true, discount_pct: pct, promo_code: promoCode };
  } catch (error) {
    logger.warn(`[affiliates] cart discount failed for ${cartId}: ${(error as Error).message}`);
    return no("failed");
  }
}

export { AFFILIATE_CHANNELS };
