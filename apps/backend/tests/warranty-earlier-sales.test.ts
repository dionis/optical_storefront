import { includedForEarlierLine, normalizeWarranty, warrantyNotes } from "../src/lib/frame-warranty";

const maker = normalizeWarranty({
  id: "poswar_maker_frame", name: { es: "Garantía del fabricante", en: "Manufacturer warranty" }, applies_to: "catalog_frame", price_cents: 0, months: 6,
  taxable: false, text: { es: "Cubre defectos de fábrica por {months} meses, hasta el {expires}.", en: "Covers factory defects for {months} months, until {expires}." },
  is_active: true, included: true, establishment_ids: null, sort_order: 0,
});
const paid = normalizeWarranty({
  id: "poswar_frame", name: { es: "Garantía de montura", en: "Frame warranty" }, applies_to: "frame", price_cents: 3000, months: 12, taxable: false,
  text: { es: "x", en: "x" }, is_active: true, included: false, establishment_ids: null, sort_order: 1,
});
const catalog = [maker, paid];

describe("a sale made before the warranty catalog", () => {
  it("a catalog frame shows the maker's warranty from the day it was sold, free", () => {
    const got = includedForEarlierLine({}, catalog, "est_1", { kind: "frame" }, "2026-11-10");
    expect(got).toHaveLength(1);
    expect(got[0]).toMatchObject({ id: "poswar_maker_frame", included: true, price_cents: 0, tax_cents: 0, months: 6, starts_on: "2026-11-10", expires_on: "2027-05-10" });
    expect(got[0].text?.es).toContain("6 meses");
    expect(warrantyNotes(got)).toHaveLength(1);
  });
  it("never a paid warranty, never the customer's frame, an off-catalog frame or a case", () => {
    expect(includedForEarlierLine({}, [paid], "est_1", { kind: "frame" }, "2026-11-10")).toEqual([]);
    expect(includedForEarlierLine({}, catalog, "est_1", { kind: "own_frame" }, "2026-11-10")).toEqual([]);
    expect(includedForEarlierLine({}, catalog, "est_1", { kind: "store_frame" }, "2026-11-10")).toEqual([]);
    expect(includedForEarlierLine({}, catalog, "est_1", { kind: "frame", isCase: true }, "2026-11-10")).toEqual([]);
  });
  it("an included anti-reflective warranty the owner added shows on lenses with a coating, and only there", () => {
    const ar = normalizeWarranty({ ...maker, id: "w_ar", applies_to: "ar", months: 12, name: { es: "Garantía de antirreflejo", en: "Anti-reflective warranty" } });
    expect(includedForEarlierLine({ warranties: [] }, [ar], "est_1", { kind: "store_frame", design_code: "sv", ar_code: "premium" }, "2026-12-28").map((w) => w.id)).toEqual(["w_ar"]);
    expect(includedForEarlierLine({}, [ar], "est_1", { kind: "frame", design_code: "frame-only", ar_code: null }, "2026-12-28")).toEqual([]);
  });
  it("hidden, or not of this store: not shown", () => {
    expect(includedForEarlierLine({}, [{ ...maker, is_active: false }], "est_1", { kind: "frame" }, "2026-11-10")).toEqual([]);
    expect(includedForEarlierLine({}, [{ ...maker, establishment_ids: ["est_2"] }], "est_1", { kind: "frame" }, "2026-11-10")).toEqual([]);
  });
});
