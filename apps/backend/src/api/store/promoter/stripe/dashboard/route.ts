import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http";
import type { Logger } from "@medusajs/framework/types";
import { ContainerRegistrationKeys } from "@medusajs/framework/utils";
import { loginLink, promoterFromToken } from "../../../../../lib/affiliate-connect";
import { getAffiliateStripe } from "../../../../../lib/affiliate-stripe";

/**
 * POST /store/promoter/stripe/dashboard?token=T — a one-time link to HER Stripe Express dashboard (her deposits and bank).
 *   200 `{ url }`; 401 `{ reason: "bad_token" }`; 409 `{ reason: "not_connected" }` (she has not finished connecting);
 *   503 `{ reason: "stripe_not_configured" }`; 502 `{ reason: "stripe_unavailable" }`; 429 rate limit.
 * The link is handed over once and never stored or logged.
 */
export async function POST(req: MedusaRequest, res: MedusaResponse): Promise<void> {
  const logger = req.scope.resolve<Logger>(ContainerRegistrationKeys.LOGGER);
  const q = (req.query as Record<string, string | undefined>).token;
  const raw = await promoterFromToken(req.scope, q || (typeof req.headers["x-promoter-token"] === "string" ? req.headers["x-promoter-token"] : ""));
  if (!raw) {
    res.status(401).json({ type: "unauthorized", reason: "bad_token", message: "Invalid or revoked promoter link." });
    return;
  }
  try {
    const out = await loginLink(raw, getAffiliateStripe());
    if (out.ok) {
      res.status(200).json({ url: out.url });
      return;
    }
    res.status(out.status).json({ type: "error", reason: out.reason, message: `Could not open the Stripe dashboard: ${out.reason}.` });
  } catch (error) {
    logger.error(`[promoter] stripe dashboard failed for ${String(raw["id"])}: ${(error as Error).message}`);
    res.status(500).json({ type: "error", reason: "dashboard_failed", message: "Could not open the Stripe dashboard." });
  }
}
