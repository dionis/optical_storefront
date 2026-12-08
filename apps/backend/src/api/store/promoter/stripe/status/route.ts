import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http";
import type { Logger } from "@medusajs/framework/types";
import { ContainerRegistrationKeys } from "@medusajs/framework/utils";
import { promoterFromToken, refreshConnectStatus } from "../../../../../lib/affiliate-connect";
import { getAffiliateStripe } from "../../../../../lib/affiliate-stripe";

/**
 * GET /store/promoter/stripe/status?token=T — asks Stripe how far she got and keeps our copy in step.
 *   200 `{ status: "not_started"|"pending"|"complete", payouts_enabled: boolean, requirements_due: boolean }`
 *       (`requirements_due` only says Stripe still needs something from her; the detail stays on Stripe's page).
 *   401 `{ reason: "bad_token" }`; 502 `{ reason: "stripe_unavailable" }`; 429 rate limit.
 * With Stripe not configured it answers from what is stored (`not_started` when nothing is).
 */
export async function GET(req: MedusaRequest, res: MedusaResponse): Promise<void> {
  const logger = req.scope.resolve<Logger>(ContainerRegistrationKeys.LOGGER);
  const q = (req.query as Record<string, string | undefined>).token;
  const raw = await promoterFromToken(req.scope, q || (typeof req.headers["x-promoter-token"] === "string" ? req.headers["x-promoter-token"] : ""));
  if (!raw) {
    res.status(401).json({ type: "unauthorized", reason: "bad_token", message: "Invalid or revoked promoter link." });
    return;
  }
  try {
    const out = await refreshConnectStatus(req.scope, raw, getAffiliateStripe());
    if (out.ok) {
      res.status(200).json({ status: out.status, payouts_enabled: out.payouts_enabled, requirements_due: out.requirements_due });
      return;
    }
    res.status(out.status).json({ type: "error", reason: out.reason, message: `Could not read the Stripe status: ${out.reason}.` });
  } catch (error) {
    logger.error(`[promoter] stripe status failed for ${String(raw["id"])}: ${(error as Error).message}`);
    res.status(500).json({ type: "error", reason: "status_failed", message: "Could not read the Stripe status." });
  }
}
