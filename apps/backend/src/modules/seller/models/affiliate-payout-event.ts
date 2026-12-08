import { model } from "@medusajs/framework/utils";

/**
 * What Stripe told us about an affiliate payout (F19 · Connect webhook). One row per Stripe event id (unique): a repeated delivery
 * finds its row and does nothing. `payload_min` holds only the few fields the handler needs — never bank data, never the full body.
 */
export const AffiliatePayoutEvent = model.define("affiliate_payout_event", {
  id: model.id({ prefix: "apev" }).primaryKey(),
  payout_id: model.text().nullable(),
  seller_id: model.text().nullable(),
  type: model.text(),
  stripe_event_id: model.text(),
  payload_min: model.json().nullable(),
});
