import crypto from "crypto";
import { isValidEmail } from "./field-rules";

/**
 * Payout account schema, validation, encryption, and masking for online
 * referral promoters.
 *
 * Designed so the same record supports manual payouts today (bank transfer,
 * Zelle, PayPal, Venmo, Cash App, other) AND automated payouts later via
 * Stripe Connect (`stripe_account_id`, `stripe_account_type`,
 * `stripe_onboarding_status`, `payouts_enabled`) or PayPal Payouts
 * (`paypal_recipient_type`, `paypal_recipient_value`, `paypal_payer_id`).
 *
 * Sensitive numbers (`account_number`, `tax_id`) are AES-256-GCM encrypted at
 * rest with `PAYOUT_ENCRYPTION_KEY` (falling back to `SELLER_LINK_SECRET` /
 * `JWT_SECRET` / `COOKIE_SECRET`) and only decrypted for callers explicitly
 * authorized to manage payments (`revealPayoutAccount`).
 */

export const PAYOUT_METHODS = [
  "stripe_connect",
  "paypal",
  "bank_transfer",
  "zelle",
  "venmo",
  "cashapp",
  "other",
] as const;
export type PayoutMethod = (typeof PAYOUT_METHODS)[number];

export const PAYOUT_ENTITY_TYPES = ["individual", "company"] as const;
export type PayoutEntityType = (typeof PAYOUT_ENTITY_TYPES)[number];

export const PAYPAL_RECIPIENT_TYPES = ["EMAIL", "PHONE", "PAYPAL_ID"] as const;
export type PaypalRecipientType = (typeof PAYPAL_RECIPIENT_TYPES)[number];

export const BANK_ACCOUNT_TYPES = ["checking", "savings", "clabe", "iban", "other"] as const;
export type BankAccountType = (typeof BANK_ACCOUNT_TYPES)[number];

export interface StoredPayoutAccount {
  method: PayoutMethod;
  holder_name: string;
  entity_type: PayoutEntityType;
  country: string;
  currency: string;
  payout_email: string | null;
  tax_id: string | null;
  tax_id_last4: string | null;
  // Stripe Connect
  stripe_account_id: string | null;
  stripe_account_type: "express" | "standard" | null;
  stripe_onboarding_status: "not_started" | "pending" | "complete" | null;
  payouts_enabled: boolean;
  /** F19: Stripe could not deposit to her bank (webhook `payout.failed`). A flag only: no bank data is kept. Cleared by the next successful deposit. */
  bank_payout_failed?: boolean;
  // PayPal Payouts
  paypal_recipient_type: PaypalRecipientType | null;
  paypal_recipient_value: string | null;
  paypal_payer_id: string | null;
  // Bank transfer / manual methods
  bank_name: string | null;
  account_type: BankAccountType | null;
  account_number: string | null;
  account_last4: string | null;
  routing_or_swift: string | null;
  identifier: string | null;
  notes: string | null;
}

export interface MaskedPayoutAccount {
  method: PayoutMethod;
  holder_name: string;
  entity_type: PayoutEntityType;
  country: string;
  currency: string;
  payout_email: string | null;
  tax_id_last4: string | null;
  has_tax_id: boolean;
  stripe_account_id: string | null;
  stripe_account_type: "express" | "standard" | null;
  stripe_onboarding_status: "not_started" | "pending" | "complete" | null;
  payouts_enabled: boolean;
  bank_payout_failed: boolean;
  paypal_recipient_type: PaypalRecipientType | null;
  paypal_recipient_value: string | null;
  paypal_payer_id: string | null;
  bank_name: string | null;
  account_type: BankAccountType | null;
  account_last4: string | null;
  has_account_number: boolean;
  routing_or_swift: string | null;
  identifier: string | null;
  notes: string | null;
  summary: string;
}

export interface RevealedPayoutAccount extends Omit<StoredPayoutAccount, "account_number" | "tax_id"> {
  account_number: string | null;
  tax_id: string | null;
  has_account_number: boolean;
  has_tax_id: boolean;
}

export type PayoutValidationReason =
  | "payout_invalid"
  | "payout_method_invalid"
  | "payout_holder_required"
  | "payout_email_invalid"
  | "payout_country_invalid"
  | "payout_currency_invalid"
  | "payout_paypal_required"
  | "payout_bank_required"
  | "payout_identifier_required"
  | "payout_stripe_id_invalid";

const ENC_PREFIX = "enc:v1:";
const COUNTRY_RE = /^[A-Z]{2}$/;
const CURRENCY_RE = /^[A-Z]{3}$/;
const STRIPE_ACC_RE = /^acct_[A-Za-z0-9]{4,}$/;

function keyBytes(): Buffer {
  const raw =
    process.env.PAYOUT_ENCRYPTION_KEY ||
    process.env.SELLER_LINK_SECRET ||
    process.env.ORDER_ACCESS_SECRET ||
    process.env.JWT_SECRET ||
    process.env.COOKIE_SECRET ||
    "";
  if (!raw) throw new Error("PAYOUT_ENCRYPTION_KEY (or SELLER_LINK_SECRET) must be set to store payout secrets.");
  return crypto.createHash("sha256").update(raw).digest();
}

export function encryptSecret(plain: string): string {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", keyBytes(), iv);
  const enc = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${ENC_PREFIX}${iv.toString("base64url")}.${tag.toString("base64url")}.${enc.toString("base64url")}`;
}

export function decryptSecret(stored: unknown): string | null {
  if (typeof stored !== "string" || !stored) return null;
  if (!stored.startsWith(ENC_PREFIX)) return stored;
  const parts = stored.slice(ENC_PREFIX.length).split(".");
  if (parts.length !== 3) return null;
  try {
    const iv = Buffer.from(parts[0], "base64url");
    const tag = Buffer.from(parts[1], "base64url");
    const enc = Buffer.from(parts[2], "base64url");
    const decipher = crypto.createDecipheriv("aes-256-gcm", keyBytes(), iv);
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(enc), decipher.final()]).toString("utf8");
  } catch {
    return null;
  }
}

const cleanStr = (v: unknown, max = 160): string | null => {
  if (typeof v !== "string") return null;
  const s = v.trim().slice(0, max);
  return s || null;
};

const last4Of = (v: string | null): string | null => {
  if (!v) return null;
  const compact = v.replace(/\s+/g, "");
  return compact.length ? compact.slice(-4) : null;
};

const isMaskedPlaceholder = (v: string | null): boolean => Boolean(v && /^[*•]{2,}/.test(v));

function maskToken(value: string | null): string | null {
  if (!value) return null;
  const s = value.trim();
  if (!s) return null;
  const at = s.indexOf("@");
  if (at > 0) {
    const local = s.slice(0, at);
    const domain = s.slice(at + 1);
    const shown = local.length <= 2 ? local[0] : local.slice(0, 2);
    return `${shown}***@${domain}`;
  }
  if (s.length <= 4) return `***${s}`;
  return `***${s.slice(-4)}`;
}

/**
 * Validates and normalizes a payout account payload.
 * Passing `null` clears the payout account (`{ ok: true, account: null }`).
 * When updating an existing account, omitting `account_number` / `tax_id` (or
 * sending a masked placeholder like `****1234`) preserves the previously stored
 * encrypted value unless `clear_account_number` / `clear_tax_id` is true.
 */
export function normalizePayoutAccount(
  raw: unknown,
  existing: StoredPayoutAccount | null = null
): { ok: true; account: StoredPayoutAccount | null } | { ok: false; reason: PayoutValidationReason } {
  if (raw === null) return { ok: true, account: null };
  if (raw === undefined) return { ok: true, account: existing };
  if (typeof raw !== "object" || Array.isArray(raw)) return { ok: false, reason: "payout_invalid" };

  const r = raw as Record<string, unknown>;
  const methodRaw = cleanStr(r["method"], 32)?.toLowerCase() ?? "";
  if (!(PAYOUT_METHODS as readonly string[]).includes(methodRaw)) {
    return { ok: false, reason: "payout_method_invalid" };
  }
  const method = methodRaw as PayoutMethod;

  const holder_name = cleanStr(r["holder_name"], 120);
  if (!holder_name) return { ok: false, reason: "payout_holder_required" };

  const entityRaw = cleanStr(r["entity_type"], 20)?.toLowerCase() ?? "individual";
  const entity_type: PayoutEntityType = entityRaw === "company" ? "company" : "individual";

  const country = (cleanStr(r["country"], 4) ?? "US").toUpperCase();
  if (!COUNTRY_RE.test(country)) return { ok: false, reason: "payout_country_invalid" };

  const currency = (cleanStr(r["currency"], 4) ?? "USD").toUpperCase();
  if (!CURRENCY_RE.test(currency)) return { ok: false, reason: "payout_currency_invalid" };

  const payout_email = cleanStr(r["payout_email"], 254)?.toLowerCase() ?? null;
  if (payout_email && !isValidEmail(payout_email)) return { ok: false, reason: "payout_email_invalid" };

  const stripe_account_id = cleanStr(r["stripe_account_id"], 80);
  if (stripe_account_id && !STRIPE_ACC_RE.test(stripe_account_id)) {
    return { ok: false, reason: "payout_stripe_id_invalid" };
  }
  const stripeTypeRaw = cleanStr(r["stripe_account_type"], 20)?.toLowerCase();
  const stripe_account_type: "express" | "standard" | null =
    stripeTypeRaw === "standard" ? "standard" : stripeTypeRaw === "express" ? "express" : existing?.stripe_account_type ?? null;
  const stripeStatusRaw = cleanStr(r["stripe_onboarding_status"], 20)?.toLowerCase();
  const stripe_onboarding_status: "not_started" | "pending" | "complete" | null =
    stripeStatusRaw === "complete" || stripeStatusRaw === "pending" || stripeStatusRaw === "not_started"
      ? stripeStatusRaw
      : existing?.stripe_onboarding_status ?? (method === "stripe_connect" ? "not_started" : null);
  const payouts_enabled = r["payouts_enabled"] === true || (r["payouts_enabled"] === undefined && Boolean(existing?.payouts_enabled));

  const ppTypeRaw = cleanStr(r["paypal_recipient_type"], 20)?.toUpperCase();
  const paypal_recipient_type: PaypalRecipientType | null =
    ppTypeRaw && (PAYPAL_RECIPIENT_TYPES as readonly string[]).includes(ppTypeRaw)
      ? (ppTypeRaw as PaypalRecipientType)
      : method === "paypal"
        ? "EMAIL"
        : null;
  const paypal_recipient_value = cleanStr(r["paypal_recipient_value"], 200) ?? (method === "paypal" ? payout_email : null);
  const paypal_payer_id = cleanStr(r["paypal_payer_id"], 64);

  const bank_name = cleanStr(r["bank_name"], 100);
  const accTypeRaw = cleanStr(r["account_type"], 20)?.toLowerCase();
  const account_type: BankAccountType | null =
    accTypeRaw && (BANK_ACCOUNT_TYPES as readonly string[]).includes(accTypeRaw) ? (accTypeRaw as BankAccountType) : null;
  const routing_or_swift = cleanStr(r["routing_or_swift"], 40);
  const identifier = cleanStr(r["identifier"], 160);
  const notes = cleanStr(r["notes"], 500);

  // Account number (encrypted)
  const rawAccNum = cleanStr(r["account_number"], 64);
  let account_number: string | null = null;
  let account_last4: string | null = null;
  if (r["clear_account_number"] === true) {
    account_number = null;
    account_last4 = null;
  } else if (rawAccNum && !isMaskedPlaceholder(rawAccNum)) {
    account_number = encryptSecret(rawAccNum);
    account_last4 = last4Of(rawAccNum);
  } else if (existing?.account_number) {
    account_number = existing.account_number;
    account_last4 = existing.account_last4 ?? null;
  }

  // Tax ID (encrypted)
  const rawTaxId = cleanStr(r["tax_id"], 40);
  let tax_id: string | null = null;
  let tax_id_last4: string | null = null;
  if (r["clear_tax_id"] === true) {
    tax_id = null;
    tax_id_last4 = null;
  } else if (rawTaxId && !isMaskedPlaceholder(rawTaxId)) {
    tax_id = encryptSecret(rawTaxId);
    tax_id_last4 = last4Of(rawTaxId);
  } else if (existing?.tax_id) {
    tax_id = existing.tax_id;
    tax_id_last4 = existing.tax_id_last4 ?? null;
  }

  // Method-specific minimum requirements
  if (method === "paypal") {
    const target = paypal_recipient_value || payout_email;
    if (!target) return { ok: false, reason: "payout_paypal_required" };
    if (paypal_recipient_type === "EMAIL" && !isValidEmail(target.toLowerCase())) {
      return { ok: false, reason: "payout_email_invalid" };
    }
  } else if (method === "bank_transfer") {
    if (!bank_name || (!account_number && !account_last4)) {
      return { ok: false, reason: "payout_bank_required" };
    }
  } else if (method === "zelle" || method === "venmo" || method === "cashapp") {
    if (!identifier && !payout_email) {
      return { ok: false, reason: "payout_identifier_required" };
    }
  } else if (method === "stripe_connect") {
    if (!payout_email && !stripe_account_id) {
      return { ok: false, reason: "payout_email_invalid" };
    }
  }

  return {
    ok: true,
    account: {
      method,
      holder_name,
      entity_type,
      country,
      currency,
      payout_email,
      tax_id,
      tax_id_last4,
      stripe_account_id,
      stripe_account_type,
      stripe_onboarding_status,
      payouts_enabled,
      ...(existing?.bank_payout_failed ? { bank_payout_failed: true } : {}),
      paypal_recipient_type,
      paypal_recipient_value,
      paypal_payer_id,
      bank_name,
      account_type,
      account_number,
      account_last4,
      routing_or_swift,
      identifier,
      notes,
    },
  };
}

export function payoutSummaryText(a: Pick<StoredPayoutAccount, "method" | "bank_name" | "account_last4" | "paypal_recipient_value" | "payout_email" | "identifier" | "stripe_account_id" | "holder_name">): string {
  switch (a.method) {
    case "stripe_connect":
      return a.stripe_account_id
        ? `Stripe Connect (${a.stripe_account_id})`
        : `Stripe Connect (${maskToken(a.payout_email) ?? a.holder_name})`;
    case "paypal":
      return `PayPal (${maskToken(a.paypal_recipient_value ?? a.payout_email) ?? a.holder_name})`;
    case "bank_transfer":
      return [a.bank_name || "Bank", a.account_last4 ? `••••${a.account_last4}` : null].filter(Boolean).join(" ");
    case "zelle":
      return `Zelle (${maskToken(a.identifier ?? a.payout_email) ?? a.holder_name})`;
    case "venmo":
      return `Venmo (${maskToken(a.identifier ?? a.payout_email) ?? a.holder_name})`;
    case "cashapp":
      return `Cash App (${maskToken(a.identifier ?? a.payout_email) ?? a.holder_name})`;
    default:
      return a.identifier ? `${a.holder_name} (${maskToken(a.identifier)})` : a.holder_name;
  }
}

export function maskPayoutAccount(raw: unknown): MaskedPayoutAccount | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const a = raw as Partial<StoredPayoutAccount>;
  if (!a.method || !(PAYOUT_METHODS as readonly string[]).includes(a.method)) return null;
  const method = a.method as PayoutMethod;
  const holder_name = String(a.holder_name ?? "");
  const payout_email = maskToken(a.payout_email ?? null);
  const paypal_recipient_value = maskToken(a.paypal_recipient_value ?? null);
  const identifier = maskToken(a.identifier ?? null);
  return {
    method,
    holder_name,
    entity_type: a.entity_type === "company" ? "company" : "individual",
    country: String(a.country ?? "US"),
    currency: String(a.currency ?? "USD"),
    payout_email,
    tax_id_last4: a.tax_id_last4 ?? null,
    has_tax_id: Boolean(a.tax_id || a.tax_id_last4),
    stripe_account_id: a.stripe_account_id ?? null,
    stripe_account_type: a.stripe_account_type ?? null,
    stripe_onboarding_status: a.stripe_onboarding_status ?? null,
    payouts_enabled: Boolean(a.payouts_enabled),
    bank_payout_failed: a.bank_payout_failed === true,
    paypal_recipient_type: a.paypal_recipient_type ?? null,
    paypal_recipient_value,
    paypal_payer_id: a.paypal_payer_id ?? null,
    bank_name: a.bank_name ?? null,
    account_type: a.account_type ?? null,
    account_last4: a.account_last4 ?? null,
    has_account_number: Boolean(a.account_number || a.account_last4),
    routing_or_swift: a.routing_or_swift ? maskToken(a.routing_or_swift) : null,
    identifier,
    notes: a.notes ?? null,
    summary: payoutSummaryText({
      method,
      holder_name,
      bank_name: a.bank_name ?? null,
      account_last4: a.account_last4 ?? null,
      paypal_recipient_value: a.paypal_recipient_value ?? null,
      payout_email: a.payout_email ?? null,
      identifier: a.identifier ?? null,
      stripe_account_id: a.stripe_account_id ?? null,
    }),
  };
}

/** Admin / payments.manage only: returns full account with decrypted numbers for editing. */
export function revealPayoutAccount(raw: unknown): RevealedPayoutAccount | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const a = raw as Partial<StoredPayoutAccount>;
  if (!a.method || !(PAYOUT_METHODS as readonly string[]).includes(a.method)) return null;
  return {
    method: a.method as PayoutMethod,
    holder_name: String(a.holder_name ?? ""),
    entity_type: a.entity_type === "company" ? "company" : "individual",
    country: String(a.country ?? "US"),
    currency: String(a.currency ?? "USD"),
    payout_email: a.payout_email ?? null,
    tax_id: decryptSecret(a.tax_id),
    tax_id_last4: a.tax_id_last4 ?? null,
    has_tax_id: Boolean(a.tax_id || a.tax_id_last4),
    stripe_account_id: a.stripe_account_id ?? null,
    stripe_account_type: a.stripe_account_type ?? null,
    stripe_onboarding_status: a.stripe_onboarding_status ?? null,
    payouts_enabled: Boolean(a.payouts_enabled),
    paypal_recipient_type: a.paypal_recipient_type ?? null,
    paypal_recipient_value: a.paypal_recipient_value ?? null,
    paypal_payer_id: a.paypal_payer_id ?? null,
    bank_name: a.bank_name ?? null,
    account_type: a.account_type ?? null,
    account_number: decryptSecret(a.account_number),
    account_last4: a.account_last4 ?? null,
    has_account_number: Boolean(a.account_number || a.account_last4),
    routing_or_swift: a.routing_or_swift ?? null,
    identifier: a.identifier ?? null,
    notes: a.notes ?? null,
  };
}
