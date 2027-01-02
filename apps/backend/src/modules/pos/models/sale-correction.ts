import { model } from "@medusajs/framework/utils";

/**
 * F27 · one correction of a sale's articles (lib/sale-lines-correction-data.ts): who, when, why and the full picture of the
 * lines and totals before and after. Written once, never edited.
 */
export const PosSaleCorrection = model.define("pos_sale_correction", {
  id: model.id({ prefix: "poscor" }).primaryKey(),
  sale_id: model.text(),
  order_id: model.text().nullable(),
  actor_id: model.text().nullable(),
  reason: model.text(),
  note: model.text().nullable(),
  before: model.json(),
  after: model.json(),
  before_total_cents: model.number(),
  after_total_cents: model.number(),
  /** [{ es, en }] */
  changes: model.json(),
});
