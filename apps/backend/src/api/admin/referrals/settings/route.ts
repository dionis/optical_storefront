import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http";
import type { Logger } from "@medusajs/framework/types";
import { ContainerRegistrationKeys } from "@medusajs/framework/utils";
import { getAffiliateSettings, parseSettingsPatch, saveAffiliateSettings, settingsView, syncAllAffiliatePromotions } from "../../../../lib/affiliates";
import { recordAudit } from "../../../../lib/audit";

/**
 * Owner's affiliate-program settings.
 *   GET   /admin/referrals/settings → `{ settings: { signup_enabled, auto_approve, default_commission_pct, default_discount_pct, discount_enabled, updated_by,
 *           + the same five under the spec's names: affiliate_signup_enabled, affiliate_auto_approve, affiliate_default_commission_pct,
 *             affiliate_default_discount_pct, affiliate_discount_enabled }, public_path: "/afiliados" }`
 *   PATCH /admin/referrals/settings { any of the five, either spelling } → `{ settings }` (same shape); 400 `{ reason }` on a bad value.
 * Same permission as the rest of Referidos (`referrals.manage`).
 */
export async function GET(req: AuthenticatedMedusaRequest, res: MedusaResponse): Promise<void> {
  const logger = req.scope.resolve<Logger>(ContainerRegistrationKeys.LOGGER);
  try {
    res.json({ settings: settingsView(await getAffiliateSettings(req.scope)), public_path: "/afiliados" });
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
    const { before, after } = await saveAffiliateSettings(req.scope, parsed.patch, req.auth_context?.actor_id ?? null);
    await recordAudit(req.scope, { actorId: req.auth_context?.actor_id ?? null, action: "affiliate.settings", entity: "affiliate_setting", entityId: "default", before, after });
    if (after.discount_enabled && !before.discount_enabled) {
      await syncAllAffiliatePromotions(req.scope).catch((e) => logger.warn(`[referrals] discount promotions sync failed: ${(e as Error).message}`));
    }
    res.json({ settings: settingsView(after) });
  } catch (error) {
    logger.error(`[referrals] settings save failed: ${(error as Error).message}`);
    res.status(500).json({ type: "error", reason: "settings_failed", message: "Could not save the settings." });
  }
}
