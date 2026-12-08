import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http";
import type { Logger } from "@medusajs/framework/types";
import { ContainerRegistrationKeys } from "@medusajs/framework/utils";
import { StripeSignatureError, getAffiliateStripe, type ConnectEvent } from "../../../../lib/affiliate-stripe";
import { processConnectEvent } from "../../../../lib/affiliate-webhook";

/**
 * POST /hooks/affiliates/stripe — the Stripe Connect webhook for the affiliate payouts (F19).
 * It is NOT Medusa's own payment webhook (`/hooks/payment/stripe_stripe`, which keeps working untouched): this is another endpoint with its
 * own signing secret(s), `STRIPE_CONNECT_WEBHOOK_SECRET` (several, comma-separated, when «your account» and «connected accounts» endpoints are both used).
 *
 *   400 `{ type: "invalid_signature" }` and NOTHING else happens when the signature is missing or wrong (the body is never trusted before it verifies).
 *   200 `{ received: true, duplicate, handled }` — also for an event id already seen (`duplicate: true`: no effect) and for event types we do not act on.
 *   500 when applying it failed: the event is forgotten so Stripe's automatic retry applies it.
 * Events acted on: `account.updated`, `transfer.reversed`, `payout.failed`, `payout.paid`, `account.application.deauthorized`.
 * Stores one row per event in `affiliate_payout_event` with a minimal payload (no bank data, never the full body).
 */
export async function POST(req: MedusaRequest, res: MedusaResponse): Promise<void> {
  const logger = req.scope.resolve<Logger>(ContainerRegistrationKeys.LOGGER);
  const stripe = getAffiliateStripe();
  const raw = (req as unknown as { rawBody?: Buffer | string }).rawBody;
  const signature = typeof req.headers["stripe-signature"] === "string" ? req.headers["stripe-signature"] : undefined;
  let event: ConnectEvent;
  try {
    if (!stripe || raw === undefined || raw === null) throw new StripeSignatureError();
    event = stripe.constructEvent(raw, signature);
  } catch {
    res.status(400).json({ type: "invalid_signature", message: "Invalid Stripe signature." });
    return;
  }
  try {
    const out = await processConnectEvent(req.scope, event);
    if (out.status === 200) {
      res.status(200).json({ received: true, duplicate: out.duplicate, handled: out.handled });
      return;
    }
    res.status(500).json({ type: "error", reason: "event_failed", message: "Could not apply the event." });
  } catch (error) {
    logger.error(`[affiliate-webhook] ${event.type} ${event.id}: ${(error as Error).message}`);
    res.status(500).json({ type: "error", reason: "event_failed", message: "Could not apply the event." });
  }
}
