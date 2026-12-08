import crypto from "crypto";

/**
 * F18 · Affiliates: the pure part (no database, no container) — channels and
 * their links, the referral code derived from a name, password hashing and the
 * recovery token. Tested in tests/affiliates-core.test.ts.
 *
 * No imports from the rest of lib/ on purpose: sellers.ts imports this file.
 */

// ── Channels ─────────────────────────────────────────────────────────────────

/** Canonical channels of a referral link (`/r/CODE/<channel>`). `link` = the plain link, no channel. */
export const AFFILIATE_CHANNELS = ["facebook", "instagram", "tiktok", "youtube", "whatsapp", "x", "telegram", "email", "other"] as const;
export type AffiliateChannel = (typeof AFFILIATE_CHANNELS)[number];
export const PLAIN_CHANNEL = "link";
export type ChannelKey = AffiliateChannel | typeof PLAIN_CHANNEL;

/** Short forms people type in a link. */
export const CHANNEL_ALIASES: Readonly<Record<string, AffiliateChannel>> = {
  fb: "facebook",
  ig: "instagram",
  tt: "tiktok",
  yt: "youtube",
  wa: "whatsapp",
  tw: "x",
  twitter: "x",
  tg: "telegram",
  mail: "email",
};

/** Hosts of the networks that send visitors, as the browser reports them in `document.referrer`. */
export const REFERRER_CHANNEL_HOSTS: Readonly<Record<string, AffiliateChannel>> = {
  "facebook.com": "facebook",
  "l.facebook.com": "facebook",
  "instagram.com": "instagram",
  "l.instagram.com": "instagram",
  "tiktok.com": "tiktok",
  "youtube.com": "youtube",
  "youtu.be": "youtube",
  "t.co": "x",
  "x.com": "x",
  "twitter.com": "x",
  "wa.me": "whatsapp",
  "web.whatsapp.com": "whatsapp",
  "t.me": "telegram",
};

function hostChannel(host: unknown): AffiliateChannel | null {
  if (typeof host !== "string") return null;
  let h = host.trim().toLowerCase();
  if (!h) return null;
  if (h.includes("://")) {
    try {
      h = new URL(h).hostname.toLowerCase();
    } catch {
      return null;
    }
  }
  h = h.replace(/^www\./, "").replace(/^m\./, "");
  return REFERRER_CHANNEL_HOSTS[h] ?? null;
}

/**
 * The channel of a visit or a purchase.
 *   1. An explicit `src` wins: canonical names and aliases map to the canonical channel;
 *      any other non-empty token is `other`; `link` (or an explicit "direct") means "no channel stated".
 *   2. With no explicit channel, a known network in `referrerHost` is inferred.
 *   3. Otherwise `link`.
 * Pure.
 */
export function normalizeChannel(src: unknown, referrerHost?: unknown): ChannelKey {
  const token = String(src ?? "")
    .trim()
    .toLowerCase()
    .replace(/[^a-z]/g, "")
    .slice(0, 20);
  if (token && token !== PLAIN_CHANNEL) {
    if ((AFFILIATE_CHANNELS as readonly string[]).includes(token)) return token as AffiliateChannel;
    if (CHANNEL_ALIASES[token]) return CHANNEL_ALIASES[token];
    return "other";
  }
  return hostChannel(referrerHost) ?? PLAIN_CHANNEL;
}

/** Channel of an order from its metadata: the cart's `referral_source`, else the older `seller_source`. Pure; null when neither says anything. */
export function channelFromOrderMeta(referralSource: unknown, sellerSource: unknown): ChannelKey | null {
  for (const v of [referralSource, sellerSource]) {
    if (typeof v === "string" && v.trim()) return normalizeChannel(v);
  }
  return null;
}

/** The short link and the one-per-channel links of a promoter. Pure. */
export function affiliateLinks(origin: string, code: string): { link: string; links_by_channel: Record<AffiliateChannel, string> } {
  const base = `${origin.replace(/\/+$/, "")}/r/${encodeURIComponent(code)}`;
  const links_by_channel = {} as Record<AffiliateChannel, string>;
  for (const c of AFFILIATE_CHANNELS) links_by_channel[c] = `${base}/${c}`;
  return { link: base, links_by_channel };
}

// ── Referral code from a name ────────────────────────────────────────────────

const MIN = 3;
const MAX = 12;
/** Words that do not name a person ("Flor de Cuba"): skipped when picking the disambiguating letter. */
const STOP = new Set(["DE", "DEL", "LA", "LAS", "LOS", "EL", "Y", "E", "DA", "DO", "DI", "VON", "VAN", "THE", "OF", "AND"]);

/**
 * "FLOR DE CUBA" → FLOR; taken → FLORC (initial of the next significant word),
 * then FLOR2, FLOR3… 3–12 chars of A-Z0-9. Generated from the name only. Pure.
 */
export function deriveAffiliateCode(name: unknown, taken: ReadonlySet<string> = new Set()): string {
  const fold = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toUpperCase().replace(/[^A-Z0-9 ]/g, " ");
  const words = fold(String(name ?? "")).split(/\s+/).filter(Boolean);
  const significant = words.filter((w, i) => i === 0 || !STOP.has(w));
  let base = (significant[0] ?? "").slice(0, MAX);
  if (!base) base = "AFIL";
  while (base.length < MIN) base += "X";
  const free = (c: string) => !taken.has(c);
  if (free(base)) return base;
  const initial = (significant[1] ?? "")[0] ?? "";
  const withInitial = initial && base.length < MAX ? base + initial : base;
  if (withInitial !== base && free(withInitial)) return withInitial;
  for (let n = 2; n < 1000; n++) {
    const suffix = String(n);
    const candidate = base.slice(0, MAX - suffix.length) + suffix;
    if (free(candidate)) return candidate;
  }
  return (base.slice(0, 8) + crypto.randomBytes(2).toString("hex").toUpperCase()).slice(0, MAX);
}

// ── Customer discount ────────────────────────────────────────────────────────

export const MAX_CUSTOMER_DISCOUNT_PCT = 50;

/** 0–50, two decimals; undefined/null/"" → 0; null when invalid. Pure. */
export function parseCustomerDiscountPct(value: unknown): number | null {
  if (value === undefined || value === null || value === "") return 0;
  const n = Number(String(value).replace("%", "").trim());
  if (!Number.isFinite(n) || n < 0 || n > MAX_CUSTOMER_DISCOUNT_PCT) return null;
  return Math.round(n * 100) / 100;
}

// ── Passwords (scrypt) ───────────────────────────────────────────────────────

export const PASSWORD_MIN = 10;
export const PASSWORD_MAX = 128;

/** scrypt cost: N=2^15 (≈32 MiB, ≈70 ms). Parameters are stored in the hash so they can be raised later. */
const SCRYPT = { N: 32768, r: 8, p: 1 } as const;
const KEYLEN = 64;

export type PasswordProblem = "password_too_short" | "password_too_long" | "password_same_as_email" | "password_same_as_name" | "password_invalid";

/** Why a password is refused, or null. Pure. */
export function passwordProblem(password: unknown, ctx: { email?: string | null; name?: string | null } = {}): PasswordProblem | null {
  if (typeof password !== "string") return "password_invalid";
  if (password.length < PASSWORD_MIN) return "password_too_short";
  if (password.length > PASSWORD_MAX) return "password_too_long";
  const same = (a: string, b: string | null | undefined) => Boolean(b) && a.trim().toLowerCase() === String(b).trim().toLowerCase();
  if (same(password, ctx.email)) return "password_same_as_email";
  if (same(password, ctx.name)) return "password_same_as_name";
  return null;
}

/** `scrypt$N$r$p$<salt b64>$<hash b64>`: a fresh 16-byte salt every time. */
export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16);
  const hash = crypto.scryptSync(password.normalize("NFKC"), salt, KEYLEN, { ...SCRYPT, maxmem: 128 * SCRYPT.N * SCRYPT.r * 2 });
  return `scrypt$${SCRYPT.N}$${SCRYPT.r}$${SCRYPT.p}$${salt.toString("base64")}$${hash.toString("base64")}`;
}

/** Constant-time check; false for a malformed hash or a wrong password. */
export function verifyPassword(password: string, stored: unknown): boolean {
  if (typeof stored !== "string") return false;
  const [algo, n, r, p, saltB64, hashB64] = stored.split("$");
  if (algo !== "scrypt" || !n || !r || !p || !saltB64 || !hashB64) return false;
  const N = Number(n);
  const R = Number(r);
  const P = Number(p);
  if (![N, R, P].every((v) => Number.isInteger(v) && v > 0) || N > 1 << 20 || R > 32 || P > 16) return false;
  try {
    const expected = Buffer.from(hashB64, "base64");
    if (!expected.length) return false;
    const actual = crypto.scryptSync(String(password).normalize("NFKC"), Buffer.from(saltB64, "base64"), expected.length, { N, r: R, p: P, maxmem: 128 * N * R * 2 });
    return actual.length === expected.length && crypto.timingSafeEqual(actual, expected);
  } catch {
    return false;
  }
}

let dummyHash: string | null = null;
/**
 * A throw-away hash so a login for an unknown email costs the same time as a
 * wrong password (the answer must not tell the two apart). Computed once.
 */
export function burnPasswordTime(password: string): void {
  dummyHash ??= hashPassword(crypto.randomBytes(12).toString("hex"));
  verifyPassword(password, dummyHash);
}

// ── Recovery token ───────────────────────────────────────────────────────────

export const RESET_TTL_MS = 60 * 60 * 1000;

/** 32 random bytes (URL-safe) and the SHA-256 that is the only thing stored. */
export function newResetToken(): { token: string; hash: string } {
  const token = crypto.randomBytes(32).toString("base64url");
  return { token, hash: hashResetToken(token) };
}

export function hashResetToken(token: unknown): string {
  return crypto.createHash("sha256").update(String(token ?? "")).digest("hex");
}

/** Does the presented token match the stored hash and is it still valid? Constant-time. Pure given `now`. */
export function resetTokenValid(presented: unknown, storedHash: unknown, expiresAt: unknown, now = new Date()): boolean {
  if (typeof presented !== "string" || !presented || typeof storedHash !== "string" || !storedHash) return false;
  const exp = expiresAt instanceof Date ? expiresAt : expiresAt ? new Date(String(expiresAt)) : null;
  if (!exp || Number.isNaN(exp.getTime()) || exp.getTime() <= now.getTime()) return false;
  const a = Buffer.from(hashResetToken(presented), "hex");
  const b = Buffer.from(storedHash, "hex");
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

// ── Lockout ──────────────────────────────────────────────────────────────────

export const MAX_LOGIN_FAILURES = 5;
export const LOCK_MS = 15 * 60 * 1000;

/** Next state after a wrong password: the 5th consecutive failure locks for 15 minutes. Pure. */
export function nextFailureState(failures: number, now = new Date()): { login_failures: number; locked_until: Date | null } {
  const n = Math.max(0, Math.floor(Number(failures) || 0)) + 1;
  return n >= MAX_LOGIN_FAILURES ? { login_failures: 0, locked_until: new Date(now.getTime() + LOCK_MS) } : { login_failures: n, locked_until: null };
}

export function isLocked(lockedUntil: unknown, now = new Date()): boolean {
  if (!lockedUntil) return false;
  const d = lockedUntil instanceof Date ? lockedUntil : new Date(String(lockedUntil));
  return !Number.isNaN(d.getTime()) && d.getTime() > now.getTime();
}

export const normalizeEmail = (v: unknown): string => String(v ?? "").trim().toLowerCase();
