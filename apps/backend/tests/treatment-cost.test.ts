/**
 * T17 · the cost the owner types in Precios → Tratamientos («Costo») enters the cost sheet:
 * treatment cost → lens_ar / lens_photo rule → «sin definir».
 */
import { computeCostSheet, type CostRule, type CostOrderLike } from "../src/lib/costing";
import { clearLensCellCostCache, ensureLensCellCostCache, setLensCellCostCache, treatmentCostCents, type TreatmentCostRow } from "../src/lib/lens-cost";

const rule = (kind: CostRule["kind"], match_key: string, amount: number): CostRule => ({
  id: `r_${kind}_${match_key}`, kind, match_key, label: `${kind} ${match_key}`, amount, unit: "fixed", active: true, sort_order: 0,
});

const CATEGORIES = new Map([["sv", "sv"], ["bifocal", "bifocal"], ["prog-mid", "prog"]]);
const TREATMENTS: TreatmentCostRow[] = [
  { type: "ar", code: "crystal", label_es: "Antirreflejo Crystal", cost_cents: 2500 },
  { type: "ar", code: "ar-green-plus", label_es: "AR Green Plus", cost_cents: 1050 },
  { type: "ar", code: "adequate", label_es: "Adequate", cost_cents: 1800 },
  { type: "ar", code: "ar-blue-protect", label_es: "AR Blue", cost_cents: null },
  { type: "photo", code: "trans-x-grey", label_es: "Transitions XTRActive Gris", cost_cents: 2200, cost_sv_cents: 1500, cost_bifocal_cents: null, cost_prog_cents: 4000 },
  { type: "photo", code: "photo-old", label_es: "Foto viejo", cost_cents: 700 },
];

const order = (lens: Record<string, unknown>): CostOrderLike => ({
  total: 200, items: [{ title: "x", quantity: 1, sku: null, brand_slug: null, own_frame: true, lens: { design_code: "sv", material_code: "poly", photo_code: null, ar_code: null, ...lens } }],
});
const by = (s: ReturnType<typeof computeCostSheet>) => Object.fromEntries(s.lines.map((l) => [l.key, l]));

beforeEach(() => {
  clearLensCellCostCache();
  setLensCellCostCache([], CATEGORIES, TREATMENTS);
});
afterAll(() => clearLensCellCostCache());

describe("AR cost from the treatment", () => {
  it.each([["crystal", 25], ["ar-green-plus", 10.5], ["adequate", 18]])("%s costs what the owner typed and is defined", (code, usd) => {
    const sheet = computeCostSheet(order({ ar_code: code }), []);
    expect(by(sheet)[`lens_ar:${code}`]).toMatchObject({ amount: usd, subtotal: usd, source: "supplier", undefined_cost: false, kind: "lens_ar", group: "material" });
  });

  it("matches the sold code with the project's normalisation (case, spaces) and uses the treatment label", () => {
    const sheet = computeCostSheet(order({ ar_code: " Crystal " }), []);
    expect(sheet.lines.find((l) => l.kind === "lens_ar")).toMatchObject({ amount: 25, label: "Antirreflejo Crystal", match_key: "crystal" });
  });

  it("the AR is part of the materials total", () => {
    const sheet = computeCostSheet(order({ ar_code: "crystal" }), [rule("order_fixed", "lab", 10)]);
    expect(sheet.materials_total).toBe(35);
    expect(sheet.cost_total).toBe(35);
  });

  it("a treatment cost beats the rule; a treatment with no cost leaves the rule in charge", () => {
    const rules = [rule("lens_ar", "crystal", 3), rule("lens_ar", "ar-blue-protect", 4)];
    const s = by(computeCostSheet(order({ ar_code: "crystal" }), rules));
    expect(s["lens_ar:crystal"]).toMatchObject({ amount: 25, source: "supplier" });
    const blue = by(computeCostSheet(order({ ar_code: "ar-blue-protect" }), rules));
    expect(blue["lens_ar:ar-blue-protect"]).toMatchObject({ amount: 4, source: "rule", undefined_cost: false });
  });

  it("no treatment cost and no rule: 0 and «sin definir»", () => {
    const s = by(computeCostSheet(order({ ar_code: "ar-blue-protect" }), []));
    expect(s["lens_ar:ar-blue-protect"]).toMatchObject({ amount: 0, undefined_cost: true });
    const unknown = by(computeCostSheet(order({ ar_code: "no-such" }), []));
    expect(unknown["lens_ar:no-such"]).toMatchObject({ amount: 0, undefined_cost: true });
  });

  it("a cache that never loaded leaves the rules in charge, as before", () => {
    clearLensCellCostCache();
    const s = by(computeCostSheet(order({ ar_code: "crystal" }), [rule("lens_ar", "crystal", 3)]));
    expect(s["lens_ar:crystal"]).toMatchObject({ amount: 3, source: "rule" });
  });

  it("a typed 0 is a defined 0 (the column is nullable, so 0 is not null)", () => {
    setLensCellCostCache([], CATEGORIES, [{ type: "ar", code: "free", cost_cents: 0 }]);
    expect(by(computeCostSheet(order({ ar_code: "free" }), [rule("lens_ar", "free", 9)]))["lens_ar:free"]).toMatchObject({ amount: 0, undefined_cost: false, source: "supplier" });
  });
});

describe("photochromic cost per design category", () => {
  it("sv / bifocal / prog use their own cost; a category without one falls back to the single cost", () => {
    const cost = (design: string) => by(computeCostSheet(order({ design_code: design, photo_code: "trans-x-grey" }), []))["lens_photo:trans-x-grey"];
    expect(cost("sv")).toMatchObject({ amount: 15, source: "supplier", undefined_cost: false, label: "Transitions XTRActive Gris" });
    expect(cost("bifocal")).toMatchObject({ amount: 22 }); // no own cost: the legacy single cost
    expect(cost("prog-mid")).toMatchObject({ amount: 40 });
  });

  it("beats the generic rule; without any treatment cost the rule decides", () => {
    const rules = [rule("lens_photo", "trans-x-grey", 22), rule("lens_photo", "photo-nada", 9)];
    expect(by(computeCostSheet(order({ design_code: "prog-mid", photo_code: "trans-x-grey" }), rules))["lens_photo:trans-x-grey"].amount).toBe(40);
    expect(by(computeCostSheet(order({ photo_code: "photo-nada" }), rules))["lens_photo:photo-nada"]).toMatchObject({ amount: 9, source: "rule" });
    expect(by(computeCostSheet(order({ photo_code: "photo-nada" }), []))["lens_photo:photo-nada"]).toMatchObject({ amount: 0, undefined_cost: true });
  });

  it("a design whose category is unknown does not guess: the rule decides", () => {
    const s = by(computeCostSheet(order({ design_code: "mystery", photo_code: "trans-x-grey" }), [rule("lens_photo", "trans-x-grey", 22)]));
    expect(s["lens_photo:trans-x-grey"]).toMatchObject({ amount: 22, source: "rule" });
  });

  it("the legacy single cost works on a database with no per-category columns", () => {
    expect(treatmentCostCents("photo", "photo-old", "prog-mid")).toEqual({ cents: 700, label: "Foto viejo" });
  });
});

describe("loading (one read per window, same cache as the lens cells)", () => {
  it("reads AR and photochromic options once and feeds the lookup", async () => {
    clearLensCellCostCache();
    const svc = {
      listLensDesigns: jest.fn(async () => [{ code: "sv", category: "sv" }]),
      listLensBasePrices: jest.fn(async () => []),
      listLensArOptions: jest.fn(async () => [{ code: "Crystal", label_es: "Crystal", cost_cents: 2500 }, { code: "gone", cost_cents: 100, deleted_at: new Date() }]),
      listLensPhotoOptions: jest.fn(async () => [{ code: "trans-x-grey", label_es: "XT", cost_cents: null, cost_sv_cents: 1500 }]),
    };
    const container = { resolve: () => svc } as never;
    await ensureLensCellCostCache(container);
    await ensureLensCellCostCache(container); // inside the TTL: no second read
    expect(svc.listLensArOptions).toHaveBeenCalledTimes(1);
    expect(treatmentCostCents("ar", "crystal", null)).toEqual({ cents: 2500, label: "Crystal" });
    expect(treatmentCostCents("ar", "gone", null)).toBeNull();
    expect(treatmentCostCents("photo", "trans-x-grey", "sv")).toEqual({ cents: 1500, label: "XT" });
  });

  it("a failure reading the treatments keeps the cells and leaves the rules in charge", async () => {
    clearLensCellCostCache();
    const svc = {
      listLensDesigns: jest.fn(async () => [{ code: "sv", category: "sv" }]),
      listLensBasePrices: jest.fn(async () => [{ design_code: "sv", material_code: "poly", finish: "stock", cost_cents: 648 }]),
      listLensArOptions: jest.fn(async () => { throw new Error("boom"); }),
      listLensPhotoOptions: jest.fn(async () => []),
    };
    await ensureLensCellCostCache({ resolve: () => svc } as never);
    const s = by(computeCostSheet(order({ ar_code: "crystal" }), [rule("lens_ar", "crystal", 3)]));
    expect(s["lens_design:sv"].amount).toBe(6.48);
    expect(s["lens_ar:crystal"]).toMatchObject({ amount: 3, source: "rule" });
  });
});
