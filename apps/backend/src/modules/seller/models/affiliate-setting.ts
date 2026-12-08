import { model } from "@medusajs/framework/utils";

/**
 * Owner's affiliate-program settings (F18), one row (id "default"). Defaults live in
 * src/lib/affiliates.ts; a missing row means the defaults.
 */
export const AffiliateSetting = model.define("affiliate_setting", {
  id: model.id().primaryKey(),
  signup_enabled: model.boolean().default(true),
  auto_approve: model.boolean().default(false),
  default_commission_pct: model.float().default(10),
  default_discount_pct: model.float().default(0),
  /** Whether the customer discount is applied to the cart (S5). Off until the sale projection reads cart adjustments. */
  discount_enabled: model.boolean().default(false),
  /** F19 · nothing is paid on its own until the owner turns this on. */
  auto_payouts_enabled: model.boolean().default(false),
  payout_hold_days: model.number().default(30),
  payout_min_cents: model.number().default(2500),
  max_per_payout_cents: model.number().default(50000),
  max_per_day_cents: model.number().default(200000),
  /** Comma-separated addresses that get the «a payout failed» email (empty = the store's admin notification emails). */
  payout_notify_emails: model.text().nullable(),
  updated_by: model.text().nullable(),
});
