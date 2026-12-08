import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http";
import type { Logger } from "@medusajs/framework/types";
import { ContainerRegistrationKeys } from "@medusajs/framework/utils";
import { promoterFromToken, savePayoutPref } from "../../../../lib/affiliate-connect";

/**
 * PATCH /store/promoter/payout-pref?token=T { schedule, day?, weekday?, threshold_cents? } — how she wants to be paid.
 *   `schedule: "monthly"` + `day` 1–28 | `"weekly"` + `weekday` 1–7 (Monday = 1) | `"threshold"` + `threshold_cents` between the owner's minimum and per-payout ceiling.
 *   200 `{ payout_pref }` (what was saved); 400 `{ reason }` = pref_invalid | schedule_invalid | day_invalid | weekday_invalid | threshold_invalid;
 *   401 `{ reason: "bad_token" }`. It only chooses WHEN; the amount is always computed by the server from the sales.
 */
export async function PATCH(req: MedusaRequest, res: MedusaResponse): Promise<void> {
  const logger = req.scope.resolve<Logger>(ContainerRegistrationKeys.LOGGER);
  const q = (req.query as Record<string, string | undefined>).token;
  const raw = await promoterFromToken(req.scope, q || (typeof req.headers["x-promoter-token"] === "string" ? req.headers["x-promoter-token"] : ""));
  if (!raw) {
    res.status(401).json({ type: "unauthorized", reason: "bad_token", message: "Invalid or revoked promoter link." });
    return;
  }
  try {
    const out = await savePayoutPref(req.scope, raw, req.body);
    if (out.ok) {
      res.status(200).json({ payout_pref: out.pref });
      return;
    }
    res.status(400).json({ type: "invalid_data", reason: out.reason, message: `Invalid payout preference: ${out.reason}.` });
  } catch (error) {
    logger.error(`[promoter] payout pref failed for ${String(raw["id"])}: ${(error as Error).message}`);
    res.status(500).json({ type: "error", reason: "pref_failed", message: "Could not save the payout preference." });
  }
}
