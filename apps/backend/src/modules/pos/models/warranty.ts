import { model } from "@medusajs/framework/utils";

/**
 * F26 · a warranty of the store's catalog (rules in lib/frame-warranty.ts). `name` and `text` are { es, en };
 * `establishment_ids` null = every store. Deleting is soft: sold lines keep their own copy anyway.
 */
export const PosWarranty = model.define("pos_warranty", {
  id: model.id({ prefix: "poswar" }).primaryKey(),
  name: model.json(),
  /** "frame" | "ar" | "lenses" | "catalog_frame" (included ones only) */
  applies_to: model.text(),
  price_cents: model.number().default(0),
  months: model.number().default(12),
  taxable: model.boolean().default(false),
  text: model.json(),
  is_active: model.boolean().default(true),
  /** Free, attached by itself to every line it fits (the maker's warranty). */
  included: model.boolean().default(false),
  establishment_ids: model.json().nullable(),
  sort_order: model.number().default(0),
  created_by: model.text().nullable(),
  updated_by: model.text().nullable(),
});
