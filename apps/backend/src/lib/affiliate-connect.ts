import type { Logger, MedusaContainer } from "@medusajs/framework/types";
import { ContainerRegistrationKeys } from "@medusajs/framework/utils";
import { parsePayoutPref, storedPayoutPref, type PayoutPref, type PrefReason } from "./affiliate-payout-run";
import { accountState, classifyStripeError, type AffiliateStripe, type OnboardingStatus } from "./affiliate-stripe";
import { getAffiliateSettings } from "./affiliates";
import { recordAudit } from "./audit";
import type { StoredPayoutAccount } from "./payout-account";
import { findRawSellerById, resolveReferralOrigin, sellerService, verifySellerToken } from "./sellers";

/**
 * F19 · The affiliate side of Stripe Connect: connect her account (an Express account on a page Stripe hosts), read how far she got,
 * open her Stripe dashboard, and save how she wants to be paid.
 *
 * What is stored of Stripe in `payout_account`: the account id, `express`, an onboarding state and «payouts enabled». No bank data, no
 * identity data, and never the onboarding or login link (they expire and are handed to her once, in the response).
 */

/** The promoter a panel token belongs to, or null (bad token, revoked, not approved, not active). Same rule as the other `/store/promoter/*` routes. */
export async function promoterFromToken(container: MedusaContainer, token: unknown): Promise<Record<string, unknown> | null> {
  const payload = verifySellerToken(token);
  if (!payload) return null;
  const raw = await findRawSellerById(container, payload.sid);
  if (!raw || raw["kind"] !== "promoter" || raw["active"] === false || String(raw["status"] ?? "approved") !== "approved" || Number(raw["token_version"] ?? 1) !== payload.v) return null;
  return raw;
}

const EMPTY_ACCOUNT: StoredPayoutAccount = {
  method: "stripe_connect",
  holder_name: "",
  entity_type: "individual",
  country: "US",
  currency: "USD",
  payout_email: null,
  tax_id: null,
  tax_id_last4: null,
  stripe_account_id: null,
  stripe_account_type: null,
  stripe_onboarding_status: null,
  payouts_enabled: false,
  paypal_recipient_type: null,
  paypal_recipient_value: null,
  paypal_payer_id: null,
  bank_name: null,
  account_type: null,
  account_number: null,
  account_last4: null,
  routing_or_swift: null,
  identifier: null,
  notes: null,
};

const accountOf = (raw: Record<string, unknown>): StoredPayoutAccount | null => (raw["payout_account"] && typeof raw["payout_account"] === "object" && !Array.isArray(raw["payout_account"]) ? (raw["payout_account"] as StoredPayoutAccount) : null);

/** The stored account with the Stripe fields changed. Whatever else she had (a PayPal address, an encrypted number) stays as it was. Pure. */
export function withStripe(existing: StoredPayoutAccount | null, seller: { name: string; email: string | null }, patch: Partial<Pick<StoredPayoutAccount, "stripe_account_id" | "stripe_onboarding_status" | "payouts_enabled" | "bank_payout_failed">>): StoredPayoutAccount {
  const base = existing ?? EMPTY_ACCOUNT;
  return {
    ...EMPTY_ACCOUNT,
    ...base,
    method: "stripe_connect",
    holder_name: base.holder_name || seller.name,
    payout_email: base.payout_email ?? seller.email,
    country: "US",
    currency: "USD",
    stripe_account_type: "express",
    ...patch,
  };
}

async function saveAccount(container: MedusaContainer, sellerId: string, account: StoredPayoutAccount | null): Promise<void> {
  await sellerService(container).updateSellers([{ id: sellerId, payout_account: account as unknown as Record<string, unknown> | null }] as never);
}

export type ConnectError = { ok: false; status: 409 | 502 | 503; reason: "stripe_not_configured" | "stripe_unavailable" | "not_connected" };

/**
 * Starts or resumes her onboarding. Creates the Express account once (a fixed idempotency key per promoter, so a double click or a
 * retry returns the same account), saves its id, and returns a fresh Account Link. `refresh_url` / `return_url` point at her panel on
 * HER storefront (allow-listed origin), with `?stripe=refresh|return` and no token in them.
 */
export async function startConnect(container: MedusaContainer, raw: Record<string, unknown>, stripe: AffiliateStripe | null): Promise<{ ok: true; url: string; status: OnboardingStatus } | ConnectError> {
  if (!stripe) return { ok: false, status: 503, reason: "stripe_not_configured" };
  const logger = container.resolve<Logger>(ContainerRegistrationKeys.LOGGER);
  const id = String(raw["id"]);
  const existing = accountOf(raw);
  let accountId = existing?.stripe_account_id ?? null;
  let status: OnboardingStatus = existing?.stripe_onboarding_status ?? "not_started";
  try {
    if (!accountId) {
      const created = await stripe.createExpressAccount({ email: (raw["email"] as string | null) ?? null, country: "US", metadata: { seller_id: id, code: String(raw["code"] ?? "") }, idempotencyKey: `afp-acct:${id}` });
      accountId = created.id;
      status = "pending";
      await saveAccount(container, id, withStripe(existing, { name: String(raw["name"] ?? ""), email: (raw["email"] as string | null) ?? null }, { stripe_account_id: accountId, stripe_onboarding_status: "pending", payouts_enabled: false }));
    } else if (existing && existing.method !== "stripe_connect") {
      // She had another way to be paid; choosing to connect Stripe makes it her method (the old details stay stored).
      await saveAccount(container, id, withStripe(existing, { name: String(raw["name"] ?? ""), email: (raw["email"] as string | null) ?? null }, {}));
    }
    const origin = resolveReferralOrigin(raw["storefront_origin"] as string | null);
    const link = await stripe.createAccountLink({ account: accountId, refreshUrl: `${origin}/promotor?stripe=refresh`, returnUrl: `${origin}/promotor?stripe=return` });
    await recordAudit(container, { actorId: null, action: "affiliate.stripe_connect", entity: "seller", entityId: id, after: { step: "link_created", status } });
    return { ok: true, url: link.url, status };
  } catch (e) {
    logger.warn(`[affiliate-connect] ${id}: Stripe refused the connect step (${classifyStripeError(e)})`);
    return { ok: false, status: 502, reason: "stripe_unavailable" };
  }
}

export interface ConnectStatusView {
  status: OnboardingStatus;
  payouts_enabled: boolean;
  /** Stripe still needs something from her (no detail about what: that stays on Stripe's page). */
  requirements_due: boolean;
}

/** Reads her account from Stripe and keeps our copy of its state (`not_started` | `pending` | `complete`, `payouts_enabled`) in step. */
export async function refreshConnectStatus(container: MedusaContainer, raw: Record<string, unknown>, stripe: AffiliateStripe | null): Promise<({ ok: true } & ConnectStatusView) | ConnectError> {
  const existing = accountOf(raw);
  if (!existing?.stripe_account_id) return { ok: true, status: "not_started", payouts_enabled: false, requirements_due: false };
  if (!stripe) return { ok: true, status: existing.stripe_onboarding_status ?? "pending", payouts_enabled: existing.payouts_enabled === true, requirements_due: false };
  try {
    const acct = await stripe.retrieveAccount(existing.stripe_account_id);
    const st = accountState(acct);
    if (st.status !== existing.stripe_onboarding_status || st.payouts_enabled !== (existing.payouts_enabled === true)) {
      await saveAccount(container, String(raw["id"]), withStripe(existing, { name: String(raw["name"] ?? ""), email: (raw["email"] as string | null) ?? null }, { stripe_onboarding_status: st.status, payouts_enabled: st.payouts_enabled }));
    }
    return { ok: true, ...st };
  } catch (e) {
    container.resolve<Logger>(ContainerRegistrationKeys.LOGGER).warn(`[affiliate-connect] ${String(raw["id"])}: status read failed (${classifyStripeError(e)})`);
    return { ok: false, status: 502, reason: "stripe_unavailable" };
  }
}

/** A one-time link to her Express dashboard (her deposits, her bank). Only once she finished connecting. */
export async function loginLink(raw: Record<string, unknown>, stripe: AffiliateStripe | null): Promise<{ ok: true; url: string } | ConnectError> {
  if (!stripe) return { ok: false, status: 503, reason: "stripe_not_configured" };
  const existing = accountOf(raw);
  if (!existing?.stripe_account_id || existing.stripe_onboarding_status !== "complete") return { ok: false, status: 409, reason: "not_connected" };
  try {
    return { ok: true, url: (await stripe.createLoginLink(existing.stripe_account_id)).url };
  } catch {
    return { ok: false, status: 502, reason: "stripe_unavailable" };
  }
}

/** Validates and saves how she wants to be paid, against the owner's current limits. */
export async function savePayoutPref(container: MedusaContainer, raw: Record<string, unknown>, body: unknown): Promise<{ ok: true; pref: PayoutPref } | { ok: false; reason: PrefReason }> {
  const settings = await getAffiliateSettings(container);
  const parsed = parsePayoutPref(body, { min_cents: settings.payout_min_cents, max_per_payout_cents: settings.max_per_payout_cents });
  if (!parsed.ok) return parsed;
  const before = storedPayoutPref(raw["payout_pref"]);
  await sellerService(container).updateSellers([{ id: String(raw["id"]), payout_pref: parsed.pref as unknown as Record<string, unknown> }] as never);
  await recordAudit(container, { actorId: null, action: "affiliate.payout_pref", entity: "seller", entityId: String(raw["id"]), before, after: parsed.pref });
  return { ok: true, pref: parsed.pref };
}

