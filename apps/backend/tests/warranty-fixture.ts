/** F26 · catalog rows for the warranty tests. */
import { DEFAULT_WARRANTY_TEXT, type CatalogWarranty } from "../src/lib/frame-warranty";

export const warranty = (over: Partial<CatalogWarranty> = {}): CatalogWarranty => ({
  id: "poswar_frame",
  name: { es: "Garantía de montura", en: "Frame warranty" },
  applies_to: "frame",
  price_cents: 3000,
  months: 12,
  taxable: false,
  text: { ...DEFAULT_WARRANTY_TEXT },
  is_active: true,
  establishment_ids: null,
  sort_order: 0,
  included: false,
  ...over,
});
export const FRAME = warranty();
export const AR = warranty({ id: "poswar_ar", name: { es: "Garantía de antirreflejo", en: "Coating warranty" }, applies_to: "ar", price_cents: 2000, months: 6, text: { es: "Antirreflejo {months} meses, {price}, hasta {expires}.", en: "Coating {months} months, {price}, until {expires}." }, sort_order: 1 });
export const LENS = warranty({ id: "poswar_lens", name: { es: "Garantía de lentes", en: "Lens warranty" }, applies_to: "lenses", price_cents: 1500, months: 1, text: { es: "Lentes hasta {expires}.", en: "Lenses until {expires}." }, sort_order: 2 });
export const MAKER = warranty({ id: "poswar_maker", name: { es: "Garantía del fabricante", en: "Manufacturer warranty" }, applies_to: "catalog_frame", price_cents: 0, months: 6, included: true, text: { es: "Fabricante {months} meses, hasta {expires}.", en: "Maker {months} months, until {expires}." }, sort_order: 3 });
