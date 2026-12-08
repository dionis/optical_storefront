import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http";
import { AFFILIATE_CHANNELS } from "../../../../lib/affiliate-core";
import { getAffiliateSettings, PUBLIC_PAYOUT_METHODS } from "../../../../lib/affiliates";

/**
 * GET /store/affiliates/config → `{ signup_enabled, payout_methods, channels, payout: { min_cents, max_per_payout_cents, hold_days, weekdays, day_min, day_max } }`
 * What the public form at /afiliados needs: whether applications are open, the payout methods it may offer
 * (card numbers are never collected), the canonical channels, and the limits of «how do you want to be paid» (F19): the owner's minimum
 * and per-payout ceiling in cents (a threshold must lie between them), the days a purchase waits, the monthly day range (1–28) and weekdays (1 = Monday … 7).
 */
export async function GET(req: MedusaRequest, res: MedusaResponse): Promise<void> {
  const settings = await getAffiliateSettings(req.scope);
  res.json({
    signup_enabled: settings.signup_enabled,
    payout_methods: PUBLIC_PAYOUT_METHODS,
    channels: AFFILIATE_CHANNELS,
    payout: { min_cents: settings.payout_min_cents, max_per_payout_cents: settings.max_per_payout_cents, hold_days: settings.payout_hold_days, day_min: 1, day_max: 28, weekdays: [1, 2, 3, 4, 5, 6, 7] },
  });
}
