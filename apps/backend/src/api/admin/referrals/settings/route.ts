import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http";
import type { Logger } from "@medusajs/framework/types";
import { ContainerRegistrationKeys } from "@medusajs/framework/utils";
import { getAffiliateSettings, parseSettingsPatch, payoutLimitsProblem, saveAffiliateSettings, settingsView, syncAllAffiliatePromotions } from "../../../../lib/affiliates";
import { getAffiliateStripe, stripeConnectStatus, webhookConfigured } from "../../../../lib/affiliate-stripe";
import { recordAudit } from "../../../../lib/audit";
import { promoterCapabilities } from "../../../../lib/referrals-admin";

/** The settings that move money: only an administrator or whoever holds `payments.manage` may change them. */
const PAYOUT_KEYS = ["auto_payouts_enabled", "payout_hold_days", "payout_min_cents", "max_per_payout_cents", "max_per_day_cents", "payout_notify_emails"] as const;

const stripeView = () => ({ ...stripeConnectStatus(), webhook_configured: webhookConfigured() });

/**
 * Owner's affiliate-program settings.
 *   GET   /admin/referrals/settings → `{ settings: { signup_enabled, auto_approve, default_commission_pct, default_discount_pct, discount_enabled, updated_by,
 *           + the same five under the spec's names: affiliate_signup_enabled, affiliate_auto_approve, affiliate_default_commission_pct,
 *             affiliate_default_discount_pct, affiliate_discount_enabled }, public_path: "/afiliados" }`
 *   PATCH /admin/referrals/settings { any of the five, either spelling } → `{ settings }` (same shape); 400 `{ reason }` on a bad value.
 * Same permission as the rest of Referidos (`referrals.manage`).
 *
 * F19 · both answers also carry, in `settings`: `auto_payouts_enabled` (default false), `payout_hold_days` (30), `payout_min_cents` (2500), `max_per_payout_cents` (50000),
 * `max_per_day_cents` (200000), `payout_notify_emails` (string[], at most 5; empty = the store's admin notification emails); and, beside `settings`,
 * `stripe: { configured, mode: "test"|"live"|null, webhook_configured }` (never the key). PATCH accepts those six; changing any of them needs
 * the payments permission (403 `forbidden_role` otherwise). 400 reasons: `hold_days_invalid` | `min_invalid` | `max_per_payout_invalid` | `max_per_day_invalid` |
 * `notify_emails_invalid` | `limits_inconsistent` (minimum ≤ per payout ≤ per day must hold on the merged values). 409 `stripe_not_configured` when turning
 * `auto_payouts_enabled` on without a Stripe key. Turning it on starts nothing by itself: the next daily run (03:xx store time) is what pays.
 */
export async function GET(req: AuthenticatedMedusaRequest, res: MedusaResponse): Promise<void> {
  const logger = req.scope.resolve<Logger>(ContainerRegistrationKeys.LOGGER);
  try {
    res.json({ settings: settingsView(await getAffiliateSettings(req.scope)), public_path: "/afiliados", stripe: stripeView() });
  } catch (error) {
    logger.error(`[referrals] settings read failed: ${(error as Error).message}`);
    res.status(500).json({ type: "error", reason: "settings_failed", message: "Could not read the settings." });
  }
}

export async function PATCH(req: AuthenticatedMedusaRequest, res: MedusaResponse): Promise<void> {
  const logger = req.scope.resolve<Logger>(ContainerRegistrationKeys.LOGGER);
  const parsed = parseSettingsPatch(req.body ?? {});
  if ("reason" in parsed) {
    res.status(400).json({ type: "invalid_data", reason: parsed.reason, message: `Invalid settings: ${parsed.reason}.` });
    return;
  }
  try {
    if (PAYOUT_KEYS.some((k) => k in parsed.patch)) {
      const caps = await promoterCapabilities(req.scope, req.auth_context?.actor_id);
      if (!caps.can_payout) {
        res.status(403).json({ type: "not_allowed", reason: "forbidden_role", message: "Not authorized to change the payout settings." });
        return;
      }
      const merged = { ...(await getAffiliateSettings(req.scope)), ...parsed.patch };
      const bad = payoutLimitsProblem(merged);
      if (bad) {
        res.status(400).json({ type: "invalid_data", reason: bad, message: "The minimum, the per-payout ceiling and the per-day ceiling must nest: minimum <= per payout <= per day." });
        return;
      }
      if (parsed.patch.auto_payouts_enabled === true && !getAffiliateStripe()) {
        res.status(409).json({ type: "not_allowed", reason: "stripe_not_configured", message: "Stripe is not configured: automatic payouts cannot be turned on." });
        return;
      }
    }
    const { before, after } = await saveAffiliateSettings(req.scope, parsed.patch, req.auth_context?.actor_id ?? null);
    await recordAudit(req.scope, { actorId: req.auth_context?.actor_id ?? null, action: "affiliate.settings", entity: "affiliate_setting", entityId: "default", before, after });
    if (after.discount_enabled && !before.discount_enabled) {
      await syncAllAffiliatePromotions(req.scope).catch((e) => logger.warn(`[referrals] discount promotions sync failed: ${(e as Error).message}`));
    }
    res.json({ settings: settingsView(after), stripe: stripeView() });
  } catch (error) {
    logger.error(`[referrals] settings save failed: ${(error as Error).message}`);
    res.status(500).json({ type: "error", reason: "settings_failed", message: "Could not save the settings." });
  }
}
