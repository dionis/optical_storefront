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
  updated_by: model.text().nullable(),
});
