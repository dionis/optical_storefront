import {
  cleanWarrantyInput,
  DEFAULT_WARRANTY_TEXT,
  discountBase,
  expiresOn,
  fillWarrantyText,
  formatWarrantyDate,
  lineWarranties,
  normalizeWarranty,
  storedSaleWarranties,
  taxableNetCents,
  warrantiesForStore,
  warrantiesOf,
  warrantyNotes,
  WARRANTY_TEXT_MAX,
} from "../src/lib/frame-warranty";
import { AR, FRAME, LENS, MAKER, warranty } from "./warranty-fixture";

/**
 * F24 · F26 · the warranties — the pure rules (lib/frame-warranty.ts). The quote is in frame-warranty-quote.test.ts, the
 * books in frame-warranty-books.test.ts, the catalog routes and the migration in warranty-catalog.test.ts.
 */

const STORES = ["est_1", "est_2"];
const NEW = { name: { es: "A", en: "B" }, applies_to: "ar", price_cents: 2000, text: { es: "t", en: "t" } };
const reason = (body: unknown, current: Parameters<typeof cleanWarrantyInput>[1] = null) => {
  const r = cleanWarrantyInput(body, current, STORES);
  return "reason" in r ? r.reason : null;
};

describe("C1 · the owner's create and edit", () => {
  it("a new one: 12 months, untaxed, active, every store, not included, unless said otherwise", () => {
    expect(cleanWarrantyInput(NEW, null, STORES)).toEqual({ fields: { ...NEW, months: 12, taxable: false, is_active: true, establishment_ids: null, sort_order: 0, included: false } });
  });

  it("cannot be left active without a price", () => {
    expect(reason({ ...NEW, price_cents: 0 })).toBe("warranty_price_required");
    expect(reason({ ...NEW, price_cents: undefined })).toBe("warranty_price_required");
    expect(reason({ ...NEW, price_cents: 0, is_active: false })).toBeNull();
    expect(reason({ price_cents: 0 }, FRAME)).toBe("warranty_price_required");
    expect(reason({ is_active: true }, warranty({ price_cents: 0, is_active: false }))).toBe("warranty_price_required");
    expect(reason({ is_active: false, price_cents: 0 }, FRAME)).toBeNull();
  });

  it("an included one is free (and untaxed), and only it may be for catalog frames", () => {
    const inc = { ...NEW, price_cents: undefined, included: true, applies_to: "catalog_frame", taxable: true };
    expect(cleanWarrantyInput(inc, null, STORES)).toMatchObject({ fields: { included: true, price_cents: 0, taxable: false, is_active: true } });
    expect(reason({ ...inc, price_cents: 100 })).toBe("included_must_be_free");
    expect(reason({ included: true }, FRAME)).toBe("included_must_be_free");
    expect(reason({ included: true, price_cents: 0 }, FRAME)).toBeNull();
    expect(reason({ price_cents: 500 }, MAKER)).toBe("included_must_be_free");
    expect(reason({ ...NEW, applies_to: "catalog_frame" })).toBe("bad_warranty");
    expect(reason({ included: false }, MAKER)).toBe("bad_warranty");
  });

  it("name and text are mandatory within their limits; written in one language, both carry it", () => {
    expect(reason({ ...NEW, name: undefined })).toBe("warranty_name_required");
    expect(reason({ ...NEW, name: { es: " ", en: "  " } })).toBe("warranty_name_required");
    expect(reason({ ...NEW, name: { es: "A" } })).toBeNull();
    expect(reason({ ...NEW, name: { es: "A", en: "  " } })).toBeNull();
    expect(reason({ ...NEW, text: { en: "Only English" } })).toBeNull();
    expect(reason({ ...NEW, name: { es: "x".repeat(41), en: "B" } })).toBe("warranty_name_too_long");
    expect(reason({ ...NEW, text: undefined })).toBe("warranty_text_required");
    expect(reason({ ...NEW, text: { es: "x".repeat(WARRANTY_TEXT_MAX + 1), en: "t" } })).toBe("warranty_text_too_long");
    expect(reason({ ...NEW, text: { es: "x".repeat(WARRANTY_TEXT_MAX), en: "t" } })).toBeNull();
    expect(reason({ text: { en: "x".repeat(WARRANTY_TEXT_MAX + 1) } }, FRAME)).toBe("warranty_text_too_long");
    expect(WARRANTY_TEXT_MAX).toBe(240);
    for (const lang of ["es", "en"] as const) expect(DEFAULT_WARRANTY_TEXT[lang].length).toBeLessThanOrEqual(WARRANTY_TEXT_MAX);
  });

  it("ranges, types and stores", () => {
    for (const bad of [null, [], "x", { ...NEW, applies_to: undefined }, { ...NEW, applies_to: "case" }, { ...NEW, price_cents: 100001 }, { ...NEW, price_cents: 1.5 }, { ...NEW, months: 0 }, { ...NEW, months: 61 }, { ...NEW, taxable: "yes" }, { ...NEW, is_active: 1 }, { ...NEW, included: "no" }, { ...NEW, sort_order: -1 }, { ...NEW, name: "A" }]) {
      expect(reason(bad)).toBe("bad_warranty");
    }
    for (const establishment_ids of [[], ["est_9"], "est_1", [1]]) expect(reason({ ...NEW, establishment_ids })).toBe("bad_warranty_stores");
    expect(cleanWarrantyInput({ establishment_ids: ["est_2", "est_2"] }, FRAME, STORES)).toMatchObject({ fields: { establishment_ids: ["est_2"], price_cents: 3000 } });
    expect(cleanWarrantyInput({ establishment_ids: null }, warranty({ establishment_ids: ["est_1"] }), STORES)).toMatchObject({ fields: { establishment_ids: null } });
  });

  it("a stored row without a price is active only when included; a store's list is the active ones that sell there, in order", () => {
    expect(normalizeWarranty({ id: "w", price_cents: 0, is_active: true }).is_active).toBe(false);
    expect(normalizeWarranty({ id: "w", price_cents: 900, is_active: true, included: true })).toMatchObject({ is_active: true, price_cents: 0 });
    const catalog = [LENS, warranty({ id: "hidden", is_active: false }), warranty({ id: "other", establishment_ids: ["est_2"] }), FRAME, MAKER];
    expect(warrantiesForStore(catalog, "est_1").map((w) => w.id)).toEqual(["poswar_frame", "poswar_lens", "poswar_maker"]);
    expect(warrantiesForStore(catalog, "est_2").map((w) => w.id)).toEqual(["other", "poswar_frame", "poswar_lens", "poswar_maker"]);
  });
});

describe("C2 · which line may carry which, and what it costs", () => {
  const ask = (ids: string[], line: Parameters<typeof lineWarranties>[0]["line"], rate = 0, catalog = [FRAME, AR, LENS]) => lineWarranties({ ids, catalog, storeId: "est_1", line, taxRate: rate });
  const sv = { kind: "store_frame" as const, design_code: "sv", ar_code: "crystal" };

  it("frame: a store or catalog frame; ar: a coating; lenses: lenses (the customer's frame too)", () => {
    expect(ask(["poswar_frame", "poswar_ar", "poswar_lens"], sv)).toMatchObject({ ok: true });
    expect(ask(["poswar_frame"], { kind: "frame", design_code: "frame-only" })).toMatchObject({ ok: true });
    expect(ask(["poswar_ar", "poswar_lens"], { ...sv, kind: "own_frame" })).toMatchObject({ ok: true });
    for (const [id, line] of [
      ["poswar_frame", { ...sv, kind: "own_frame" as const }],
      ["poswar_frame", { kind: "frame" as const, isCase: true, design_code: "frame-only" }],
      ["poswar_ar", { ...sv, ar_code: null }],
      ["poswar_ar", { kind: "frame" as const, design_code: "frame-only", ar_code: "crystal" }],
      ["poswar_lens", { kind: "frame" as const, design_code: "frame-only" }],
    ] as const) {
      expect(ask([id], line)).toEqual({ ok: false, reason: "warranty_not_allowed" });
    }
  });

  it("unknown, hidden or free: warranty_not_found; another store's: warranty_not_in_store", () => {
    expect(ask(["nope"], sv)).toEqual({ ok: false, reason: "warranty_not_found" });
    expect(ask(["poswar_frame"], sv, 0, [warranty({ is_active: false })])).toEqual({ ok: false, reason: "warranty_not_found" });
    expect(ask(["poswar_frame"], sv, 0, [warranty({ establishment_ids: ["est_2"] })])).toEqual({ ok: false, reason: "warranty_not_in_store" });
  });

  it("tax only on the taxable ones, each rounded once; in the catalog's order", () => {
    const r = ask(["poswar_lens", "poswar_frame"], sv, 0.0825, [warranty({ taxable: true }), LENS]);
    expect(r).toMatchObject({ ok: true, warranties: [{ id: "poswar_frame", price_cents: 3000, tax_cents: 248 }, { id: "poswar_lens", price_cents: 1500, tax_cents: 0 }] });
  });

  it("the included ones attach by themselves, first, free; catalog_frame never to an off-catalog or customer's frame", () => {
    const run = (line: Parameters<typeof lineWarranties>[0]["line"], ids?: string[], catalog = [FRAME, MAKER]) => lineWarranties({ ids, catalog, storeId: "est_1", line, taxRate: 0.0825 });
    const cat = { kind: "frame" as const, design_code: "frame-only" };
    expect(run(cat)).toMatchObject({ ok: true, warranties: [{ id: "poswar_maker", included: true, price_cents: 0, tax_cents: 0, months: 6 }] });
    expect(run(cat, ["poswar_frame"])).toMatchObject({ warranties: [{ id: "poswar_maker" }, { id: "poswar_frame", included: false }] });
    expect(run(cat, ["poswar_maker"])).toMatchObject({ warranties: [{ id: "poswar_maker" }] });
    for (const line of [sv, { ...sv, kind: "own_frame" as const }, { ...cat, isCase: true }]) expect(run(line)).toEqual({ ok: true, warranties: [], chosen: [] });
    expect(run(sv, ["poswar_maker"])).toEqual({ ok: false, reason: "warranty_not_allowed" });
    expect(run(cat, undefined, [warranty({ ...MAKER, is_active: false })])).toMatchObject({ warranties: [] });
    expect(run(cat, undefined, [warranty({ ...MAKER, establishment_ids: ["est_2"] })])).toMatchObject({ warranties: [] });
  });

  it("warranty: true (F24) is the store's first active PAID frame warranty", () => {
    const run = (catalog: ReturnType<typeof warranty>[]) => lineWarranties({ frameFlag: true, catalog, storeId: "est_1", line: sv, taxRate: 0 });
    expect(run([AR, warranty({ id: "b", sort_order: 5 }), warranty({ id: "a", sort_order: 3 }), warranty({ id: "i", sort_order: 0, included: true, price_cents: 0, applies_to: "frame" }), warranty({ id: "x", sort_order: 1, establishment_ids: ["est_2"] })])).toMatchObject({ ok: true, warranties: [{ id: "i" }, { id: "a" }] });
    expect(run([warranty({ establishment_ids: ["est_2"] })])).toEqual({ ok: false, reason: "warranty_not_in_store" });
    expect(run([AR, warranty({ is_active: false })])).toEqual({ ok: false, reason: "warranty_not_found" });
  });
});

describe("the frozen picture on the line, and F24 sales", () => {
  const q = { id: "poswar_frame", applies_to: "frame" as const, name: { es: "G", en: "W" }, months: 12, price_cents: 3000, tax_cents: 0, included: false };
  const terms = { poswar_frame: DEFAULT_WARRANTY_TEXT };

  it("dates and the small print already filled; a warranty on two lines carries what both paid and gives one note", () => {
    const lines = storedSaleWarranties([[q], [q], []], terms, "2026-12-20");
    expect(lines[2]).toEqual([]);
    expect(lines[0][0]).toMatchObject({ starts_on: "2026-12-20", expires_on: "2027-12-20" });
    expect(lines[0][0].text!.es).toContain("($60.00). Vigente hasta el 20 dic 2027.");
    expect(warrantyNotes(lines.flat())).toEqual([{ name: { es: "G", en: "W" }, text: lines[0][0].text }]);
  });

  it("metadata.warranty (F24) reads as one frame entry with F24's name and default text", () => {
    const md = { warranty: { months: 12, price_cents: 3000, tax_cents: 0, starts_on: "2026-12-20", expires_on: "2027-12-20" } };
    const read = warrantiesOf(md);
    expect(read).toEqual([{ id: "legacy-frame", applies_to: "frame", name: { es: "Garantía de montura", en: "Frame warranty" }, ...md.warranty, included: false, text: null }]);
    expect(warrantyNotes(read)[0].text.en).toBe("12-month frame warranty, paid ($30.00). Valid until Dec 20, 2027. Includes maintenance and replacement under the store's terms; loss and intentional damage are not covered.");
  });

  it("broken or missing entries give nothing", () => {
    const ok = { months: 12, price_cents: 3000, starts_on: "2026-12-20", expires_on: "2027-12-20" };
    expect(warrantiesOf({ warranty: ok })[0].tax_cents).toBe(0);
    for (const bad of [null, undefined, "x", {}, { ...ok, months: 0 }, { ...ok, price_cents: -1 }, { ...ok, price_cents: 30.5 }, { ...ok, expires_on: "27-12-20" }, { ...ok, starts_on: undefined }]) {
      expect(warrantiesOf({ warranty: bad })).toEqual([]);
      expect(warrantiesOf({ warranties: [bad] })).toEqual([]);
    }
    expect(warrantiesOf(null)).toEqual([]);
  });
});

describe("expiresOn: the same day N months later, the end of the month when that day does not exist", () => {
  it.each([
    ["2026-12-20", 12, "2027-12-20"],
    ["2026-01-31", 1, "2026-02-28"],
    ["2028-01-31", 1, "2028-02-29"],
    ["2028-02-29", 12, "2029-02-28"],
    ["2028-02-29", 48, "2032-02-29"],
    ["2026-03-31", 1, "2026-04-30"],
    ["2026-08-31", 6, "2027-02-28"],
    ["2026-12-31", 2, "2027-02-28"],
    ["2026-11-30", 3, "2027-02-28"],
    ["2026-05-15", 0, "2026-05-15"],
    ["2026-05-15", 60, "2031-05-15"],
    ["2026-01-01", 13, "2027-02-01"],
  ])("%s + %i months = %s", (start, months, want) => {
    expect(expiresOn(start, months)).toBe(want);
  });

  it("an invalid start or months gives null, never a throw", () => {
    for (const [s, m] of [["2026-02-30", 1], ["2026-13-01", 1], ["26-01-01", 1], ["", 1], [null, 1], [undefined, 1], ["2026-01-31", -1], ["2026-01-31", 1.5], ["2026-01-31", "1"]] as const) {
      expect(expiresOn(s, m)).toBeNull();
    }
  });
});

describe("the small print", () => {
  const v = { months: 12, price_cents: 3000, expires_on: "2027-12-20" };

  it("fills {months}, {price} and {expires} in each language", () => {
    expect(fillWarrantyText(DEFAULT_WARRANTY_TEXT.es, v, "es")).toBe(
      "Garantía de 12 meses sobre la montura, pagada ($30.00). Vigente hasta el 20 dic 2027. Incluye mantenimiento y cambio según las condiciones de la tienda; no cubre pérdida ni daño intencional."
    );
    expect(fillWarrantyText(DEFAULT_WARRANTY_TEXT.en, v, "en")).toBe(
      "12-month frame warranty, paid ($30.00). Valid until Dec 20, 2027. Includes maintenance and replacement under the store's terms; loss and intentional damage are not covered."
    );
  });

  it("unknown markers are left as written, a repeated one is filled each time, and it never throws", () => {
    expect(fillWarrantyText("{foo} {months} {months} {Price} {} {", v, "es")).toBe("{foo} 12 12 {Price} {} {");
    expect(fillWarrantyText("", v, "en")).toBe("");
    expect(() => fillWarrantyText(undefined as never, v, "en")).not.toThrow();
    expect(fillWarrantyText("{price}", { ...v, price_cents: 0 }, "en")).toBe("$0.00");
    expect(fillWarrantyText("{price}", { ...v, price_cents: 123456 }, "en")).toBe("$1234.56");
  });

  it("an odd date comes back as it was", () => {
    expect(formatWarrantyDate("soon", "es")).toBe("soon");
    expect(formatWarrantyDate("2027-13-01", "en")).toBe("2027-13-01");
  });
});

describe("what the discount is measured on", () => {
  it("the quote without the warranty: list and total (its own tax out too)", () => {
    const quote = { list_cents: 25000 + 3000, total_cents: 22500 + 3000 + 248, lines: [{ warranties: [{ id: "w", applies_to: "frame" as const, name: { es: "", en: "" }, months: 12, price_cents: 3000, tax_cents: 248, included: false }] }] };
    expect(discountBase(quote)).toEqual({ list_cents: 25000, total_cents: 22500 });
    expect(discountBase({ list_cents: 100, total_cents: 90, lines: [{ warranties: [] }, {}] })).toEqual({ list_cents: 100, total_cents: 90 });
    expect(discountBase({ list_cents: 100, total_cents: 90, lines: undefined as never })).toEqual({ list_cents: 100, total_cents: 90 });
  });
});

describe("taxableNetCents: the sales-tax return", () => {
  it("is what it was without a warranty: net when the line has tax, nothing when it has none", () => {
    expect(taxableNetCents({ total_cents: 10825, tax_cents: 825 })).toBe(10000);
    expect(taxableNetCents({ total_cents: 6000, tax_cents: 0 })).toBe(0);
  });
  it("an untaxed warranty beside a taxed frame is NOT a taxable sale", () => {
    expect(taxableNetCents({ total_cents: 10825 + 3000, tax_cents: 825, warranty_cents: 3000, warranty_tax_cents: 0 })).toBe(10000);
  });
  it("a taxed warranty on lenses (no tax on them) is taxable by itself", () => {
    expect(taxableNetCents({ total_cents: 6000 + 3000 + 248, tax_cents: 248, warranty_cents: 3000, warranty_tax_cents: 248 })).toBe(3000);
  });
  it("a taxed warranty beside a taxed frame: all of it", () => {
    expect(taxableNetCents({ total_cents: 10825 + 3248, tax_cents: 825 + 248, warranty_cents: 3000, warranty_tax_cents: 248 })).toBe(13000);
  });
  it("an untaxed warranty on lenses: nothing taxable", () => {
    expect(taxableNetCents({ total_cents: 9000, tax_cents: 0, warranty_cents: 3000, warranty_tax_cents: 0 })).toBe(0);
  });
});
