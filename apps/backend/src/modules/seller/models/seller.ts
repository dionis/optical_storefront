import { model } from "@medusajs/framework/utils";

/**
 * A seller (vendedor): someone who brings customers to the store through a
 * referral link and earns a commission on what they buy.
 *
 * Attribution is by `code`: the storefront reads `?ref=CODE` from the referral
 * link, keeps it, and writes it on the cart as `metadata.seller_code`; Medusa's
 * complete-cart workflow copies cart metadata onto the order verbatim, so the
 * order carries it with no extra plumbing. Stats group orders by that code.
 *
 * `token_version` is the revocation handle for the seller's dashboard link:
 * the link carries an HMAC token of (seller id, version); bumping the version
 * invalidates every previously issued link without touching any secret.
 *
 * Configuration, not order data — never purged by purge-orders.
 */
export const Seller = model.define("seller", {
  id: model.id({ prefix: "sel" }).primaryKey(),
  name: model.text(),
  email: model.text().nullable(),
  phone: model.text().nullable(),
  /** Personal data: returned by the admin routes only, never by the public dashboard. */
  address: model.text().nullable(),
  /** Someone chose to keep an address here different from the person's profile (lib/seller-address.ts). */
  address_separate: model.boolean().default(false),
  /**
   * Uppercase A-Z0-9, 3–12 chars. The referral code. Unique among live rows
   * (partial index in the migration; enforced in code so a soft-deleted seller
   * frees its code).
   */
  code: model.text(),
  /** Commission as a percentage of the attributed revenue (0–100). */
  commission_pct: model.float().default(0),
  active: model.boolean().default(true),
  /**
   * Store (establishment) and till (pos_terminal) the seller works from. An
   * active seller always has both, the till inside that store; an inactive one
   * may have neither. Enforced in code (`sellerPlacementProblem`), not by the
   * schema: the rule depends on `active`.
   */
  establishment_id: model.text().nullable(),
  terminal_id: model.text().nullable(),
  /**
   * Panel user (Equipo) who sells at the counter as this seller. One to one:
   * every user with the `seller` role has exactly one; a referral-only seller
   * has none. Unique among live rows (partial index in CreateSeller3).
   */
  user_id: model.text().nullable(),
  notes: model.text().nullable(),
  token_version: model.number().default(1),
  /** { instagram?, facebook?, tiktok?, youtube?, whatsapp?, x?, telegram?, other?: [{ label, value }] } */
  social: model.json().nullable(),
  /** "counter" = physical store/till seller; "promoter" = online-store referral promoter. */
  kind: model.text().default("counter"),
  /** Public asset URL or key for promoter avatar. */
  photo_url: model.text().nullable(),
  /** Attribution cookie/storage window in days (DB default 30; null = indefinite). */
  attribution_days: model.number().nullable(),
  /** Encrypted/structured payout destination ready for manual, Stripe Connect, or PayPal Payouts. */
  payout_account: model.json().nullable(),
  /** Optional storefront origin override when multiple online domains share this backend. */
  storefront_origin: model.text().nullable(),
  /** Whether the promoter may self-edit profile, social, photo, and payout account from /promotor. */
  allow_self_edit: model.boolean().default(true),
  /**
   * Affiliate lifecycle (F18): `pending` (applied from /afiliados, waiting for the owner),
   * `approved`, `rejected`. Rows that predate F18 are `approved`.
   */
  status: model.text().default("approved"),
  /** scrypt hash (`scrypt$N$r$p$salt$hash`). NEVER leaves the server: responses only say `has_password`. */
  password_hash: model.text().nullable(),
  password_set_at: model.dateTime().nullable(),
  /** SHA-256 of the password-recovery token (never the token itself) and its expiry. */
  reset_token_hash: model.text().nullable(),
  reset_expires_at: model.dateTime().nullable(),
  /** Consecutive wrong passwords; 5 locks the login for 15 minutes (`locked_until`). */
  login_failures: model.number().default(0),
  locked_until: model.dateTime().nullable(),
  /** % off for a customer who arrives through this promoter's link (0–50; 0 = none). */
  customer_discount_pct: model.float().default(0),
  applied_at: model.dateTime().nullable(),
  approved_at: model.dateTime().nullable(),
  /** What the applicant wrote about how she will promote. */
  signup_note: model.text().nullable(),
  /** F19 · how she chose to be paid: { schedule: "monthly"|"weekly"|"threshold", day?, weekday?, threshold_cents? } (null = monthly, day 1). */
  payout_pref: model.json().nullable(),
});
