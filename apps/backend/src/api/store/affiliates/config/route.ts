import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http";
import { AFFILIATE_CHANNELS } from "../../../../lib/affiliate-core";
import { getAffiliateSettings, PUBLIC_PAYOUT_METHODS } from "../../../../lib/affiliates";

/**
 * GET /store/affiliates/config → `{ signup_enabled, payout_methods, channels }`
 * What the public form at /afiliados needs: whether applications are open, the payout methods it may offer
 * (card numbers are never collected), and the canonical channels.
 */
export async function GET(req: MedusaRequest, res: MedusaResponse): Promise<void> {
  const settings = await getAffiliateSettings(req.scope);
  res.json({ signup_enabled: settings.signup_enabled, payout_methods: PUBLIC_PAYOUT_METHODS, channels: AFFILIATE_CHANNELS });
}
