import { model } from "@medusajs/framework/utils";

/**
 * One tracked visit through a referral link (`/r/CODE` or `?ref=CODE`).
 * Deduplicated per `(seller_code, session_key)` so page refreshes do not
 * inflate click counts; visitor_hash is a daily HMAC of IP + UA (never raw IP).
 */
export const ReferralVisit = model.define("referral_visit", {
  id: model.id({ prefix: "rvis" }).primaryKey(),
  seller_id: model.text(),
  seller_code: model.text(),
  source: model.text().default("link"),
  landing_path: model.text().nullable(),
  storefront_origin: model.text().nullable(),
  referrer_host: model.text().nullable(),
  session_key: model.text(),
  visitor_hash: model.text(),
  converted_order_id: model.text().nullable(),
  visited_at: model.dateTime(),
});
