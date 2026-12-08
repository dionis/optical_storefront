import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http";
import type { Logger } from "@medusajs/framework/types";
import { ContainerRegistrationKeys } from "@medusajs/framework/utils";
import { promoterFromToken, startConnect } from "../../../../../lib/affiliate-connect";
import { getAffiliateStripe } from "../../../../../lib/affiliate-stripe";

const tokenOf = (req: MedusaRequest): string => {
  const q = (req.query as Record<string, string | undefined>).token;
  return q || (typeof req.headers["x-promoter-token"] === "string" ? req.headers["x-promoter-token"] : "");
};

/**
 * POST /store/promoter/stripe/connect?token=T — start (or resume) connecting her Stripe account.
 *   200 `{ url, status }` — `url` is a one-time Stripe-hosted onboarding page (it expires: it is never stored); `status` her state so far.
 *   401 `{ reason: "bad_token" }`; 503 `{ reason: "stripe_not_configured" }`; 502 `{ reason: "stripe_unavailable" }`; 429 rate limit.
 * Her bank and identity details are typed on Stripe's page; none of them ever reaches this server.
 */
export async function POST(req: MedusaRequest, res: MedusaResponse): Promise<void> {
  const logger = req.scope.resolve<Logger>(ContainerRegistrationKeys.LOGGER);
  const raw = await promoterFromToken(req.scope, tokenOf(req));
  if (!raw) {
    res.status(401).json({ type: "unauthorized", reason: "bad_token", message: "Invalid or revoked promoter link." });
    return;
  }
  try {
    const out = await startConnect(req.scope, raw, getAffiliateStripe());
    if (out.ok) {
      res.status(200).json({ url: out.url, status: out.status });
      return;
    }
    res.status(out.status).json({ type: "error", reason: out.reason, message: `Could not connect Stripe: ${out.reason}.` });
  } catch (error) {
    logger.error(`[promoter] stripe connect failed for ${String(raw["id"])}: ${(error as Error).message}`);
    res.status(500).json({ type: "error", reason: "connect_failed", message: "Could not start the Stripe connection." });
  }
}
