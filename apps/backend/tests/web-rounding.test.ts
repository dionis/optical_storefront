import { ContainerRegistrationKeys } from "@medusajs/framework/utils";
import { readFileSync, readdirSync, statSync } from "fs";
import { join } from "path";
import { computeLensBreakdown } from "../src/lib/lens-quote";
import { quoteSale } from "../src/lib/pos-data";
import type { PosLine } from "../src/lib/pos";
import { applyPct, indexItemDiscounts } from "../src/lib/price-matrix";
import { storeLinePrice, type PriceRuleLike } from "../src/lib/store-pricing";
import { roundWebCents, roundWebLensMatrix, roundWebLensParts, roundWebUsd, webRoundStepFromEnv } from "../src/lib/web-rounding";
import { applyWebPrices, productsOfBody, webLensParts, webLinePrice, webProductPrice, type WebPriceContext } from "../src/lib/web-pricing";

/**
 * T12 — the online shop's prices end in .00 / .50 (5-dic-2026). Rounding lives
 * ONLY in the web layer; the till keeps its exact cents.
 */
jest.mock("../src/lib/warranty-data", () => ({ listWarranties: jest.fn(async () => []) }));
jest.mock("../src/lib/lens-quote", () => {
  const actual = jest.requireActual("../src/lib/lens-quote");
  return { ...actual, computeLensBreakdown: jest.fn() };
});
jest.mock("../src/lib/store-pricing-data", () => ({ openRules: jest.fn(async () => []), productPrices: jest.fn(async () => []) }));
jest.mock("../src/lib/store-settings", () => ({ resolveStoreSettings: jest.fn(async () => ({ frame_tax_rate: 0 })) }));
jest.mock("../src/lib/frame-specs", () => ({
  loadProductMetadata: jest.fn(async () => new Map()),
  frameBrand: jest.fn(() => null),
  posFrameSpecs: jest.fn(() => ({})),
}));
jest.mock("../src/lib/store-assortment-data", () => ({ listAssortmentRules: jest.fn(async () => []), effectiveAssortmentRules: jest.fn(async () => []) }));

const STORE = { id: "est_4", code: "Op4", name: "Online", color: "#0E5AD0" };
const rule = (over: Partial<PriceRuleLike>): PriceRuleLike => ({ establishment_id: "est_4", scope: "frame", target: null, mode: "percent", value: 10, valid_from: "2026-10-01T00:00:00Z", valid_to: null, ...over });
const ctxOf = (rules: PriceRuleLike[] = [], discounts: Array<{ item_kind: string; item_key: string; pct: number }> = []): WebPriceContext => ({
  store: STORE,
  rules,
  discounts: indexItemDiscounts(discounts.map((d) => ({ establishment_id: "est_4", ...d }))),
  caseIds: new Set(),
});
const NOW = new Date("2026-11-11T12:00:00Z");
const P = { id: "prod_1", metadata: { brand_slug: "flexure" } };

describe("roundWebCents", () => {
  it.each([
    [1028, 1050], [6297, 6300], [5027, 5050], [1257, 1250], [1478, 1500], [1025, 1050], [1024, 1000], [1, 50], [0, 0],
  ])("%i → %i", (inp, out) => expect(roundWebCents(inp, 50)).toBe(out));
  it("step 0 (or invalid) leaves the amount alone; step 5 rounds to 5 cents", () => {
    expect(roundWebCents(1028, 0)).toBe(1028);
    expect(roundWebCents(1028, Number.NaN)).toBe(1028);
    expect(roundWebCents(1028, 5)).toBe(1030);
  });
  it("negative and NaN are 0; the default step is 50", () => {
    expect(roundWebCents(-300, 50)).toBe(0);
    expect(roundWebCents(Number.NaN, 50)).toBe(0);
    expect(roundWebCents(1028)).toBe(1050);
  });
  it("roundWebUsd works in dollars", () => {
    expect(roundWebUsd(62.97)).toBe(63);
    expect(roundWebUsd(10.28)).toBe(10.5);
    expect(roundWebUsd(0.01)).toBe(0.5);
  });
  it("the env step: default 50, 0 / invalid / negative = off", () => {
    expect(webRoundStepFromEnv(undefined)).toBe(50);
    expect(webRoundStepFromEnv("")).toBe(50);
    expect(webRoundStepFromEnv("25")).toBe(25);
    expect(webRoundStepFromEnv("0")).toBe(0);
    expect(webRoundStepFromEnv("-5")).toBe(0);
    expect(webRoundStepFromEnv("abc")).toBe(0);
  });
});

describe("roundWebLensParts / roundWebLensMatrix", () => {
  it("each part on its own; the total is their sum", () => {
    const r = roundWebLensParts({ lens_base_cents: 6297, photo_cents: 1028, ar_cents: 1024 });
    expect(r).toEqual({ lens_base_cents: 6300, photo_cents: 1050, ar_cents: 1000, total_cents: 8350 });
  });
  it("rounds every figure of the matrix, keeps N/A (null) and zero, and leaves the input alone", () => {
    const m = {
      designs: [],
      materials: [],
      base_prices: [{ design_code: "sv", material_code: "cr39", price_cents: 6297, price_before_cents: 7027, discount_pct: 10 }],
      photos: [{ code: "photo-grey", price_sv_cents: 1028, price_bifocal_cents: null, price_prog_cents: 0, price_before: { sv: 1257 }, cost_sv_cents: 1 }],
      ars: [{ code: "ar-green", price_cents: 1478 }],
      treatment_prices: [{ design_code: "sv", material_code: "cr39", treatment_code: "photo", price_cents: 5027 }],
    };
    const copy = JSON.parse(JSON.stringify(m));
    const r = roundWebLensMatrix(m, 50);
    expect(r.base_prices[0]).toMatchObject({ price_cents: 6300, price_before_cents: 7050, discount_pct: 10 });
    expect(r.photos[0]).toMatchObject({ price_sv_cents: 1050, price_bifocal_cents: null, price_prog_cents: 0, price_before: { sv: 1250 } });
    expect(r.ars[0]!.price_cents).toBe(1500);
    expect(r.treatment_prices[0]!.price_cents).toBe(5050);
    expect(m).toEqual(copy);
  });
});

describe("web prices are rounded after the store's rule and promotion", () => {
  it("a store with no rule: 62.97 → 63.00", () => {
    expect(webProductPrice(ctxOf(), P, 62.97, NOW)).toEqual({ price: 63, before: 63, discount_pct: null });
  });
  it("with a promotion: rounds the discounted price and the price before it", () => {
    // 120 → -25% = 90.00 ; 62.97 -10% = 56.67 → 56.50 (before 63.00)
    expect(webProductPrice(ctxOf([], [{ item_kind: "frame", item_key: "prod_1", pct: 25 }]), P, 120, NOW)).toEqual({ price: 90, before: 120, discount_pct: 25 });
    expect(webProductPrice(ctxOf([], [{ item_kind: "frame", item_key: "prod_1", pct: 10 }]), P, 62.97, NOW)).toEqual({ price: 56.5, before: 63, discount_pct: 10 });
  });
  it("a promotion that disappears in the rounding shows no discount", () => {
    // 10.20 → -2% = 10.00 (rounds 10.00) vs before 10.20 → 10.00
    expect(webProductPrice(ctxOf([], [{ item_kind: "frame", item_key: "prod_1", pct: 2 }]), P, 10.2, NOW)).toEqual({ price: 10, before: 10, discount_pct: null });
  });
  it("applyWebPrices rewrites 62.97 → 63.00 with no rules and rescales the tax siblings", () => {
    const b = { products: [{ id: "prod_1", variants: [{ id: "v", calculated_price: { calculated_amount: 62.97, original_amount: 62.97, calculated_amount_with_tax: 67.38, calculated_amount_without_tax: 62.97 } }] }] };
    expect(applyWebPrices(ctxOf(), productsOfBody(b), new Map([["prod_1", {}]]), NOW)).toBe(1);
    const cp = b.products[0]!.variants[0]!.calculated_price;
    expect(cp.calculated_amount).toBe(63);
    expect(cp.original_amount).toBe(63);
    expect(cp.calculated_amount_without_tax).toBe(63);
    expect(cp.calculated_amount_with_tax).toBe(67.41); // 67.38 × 63 / 62.97
  });
  it("applyWebPrices with no online store (null ctx) still rounds the master's price", () => {
    const b = { products: [{ id: "p", variants: [{ id: "v", calculated_price: { calculated_amount: 62.97, original_amount: 62.97 } }, { id: "w", calculated_price: { calculated_amount: 60, original_amount: 60 } }] }] };
    expect(applyWebPrices(null, productsOfBody(b), new Map(), NOW)).toBe(1);
    expect(b.products[0]!.variants[0]!.calculated_price.calculated_amount).toBe(63);
    expect(b.products[0]!.variants[1]!.calculated_price).toEqual({ calculated_amount: 60, original_amount: 60 });
  });
});

describe("the wizard and the cart charge the same lens figure", () => {
  const selection = { design_code: "sv", material_code: "poly", photo_code: "photo-grey", ar_code: "ar-green" };
  const lens = { lens_base_cents: 6297, photo_cents: 4028, ar_cents: 2024 };
  const cases: Array<[string, WebPriceContext]> = [
    ["no rule, no promotion", ctxOf()],
    ["an AR and a photo promotion", ctxOf([], [{ item_kind: "ar", item_key: "ar-green", pct: 15 }, { item_kind: "photo", item_key: "photo-grey", pct: 7 }])],
    ["a store-wide % over frames and lenses", ctxOf([rule({ scope: "all", value: 7 })])],
  ];
  it.each(cases)("%s: parts add up to the total, all multiples of 50, and webLinePrice.lens_cents === webLensParts.total_cents", (_n, ctx) => {
    const parts = webLensParts(ctx, { selection, lens, category: "sv", finish: null }, NOW);
    expect(parts.lens_base_cents + parts.photo_cents + parts.ar_cents).toBe(parts.total_cents);
    for (const v of [parts.lens_base_cents, parts.photo_cents, parts.ar_cents, parts.total_cents]) expect(v % 50).toBe(0);
    const line = webLinePrice(ctx, { product: P, base: 62.97, selection, lens, category: "sv", finish: null }, NOW);
    expect(line.lens_cents).toBe(parts.total_cents);
    expect(Math.round(line.frame * 100) % 50).toBe(0);
  });
  it("the promo's before_cents is rounded like the prices it is compared with", () => {
    const ctx = ctxOf([], [{ item_kind: "frame", item_key: "prod_1", pct: 10 }]);
    const line = webLinePrice(ctx, { product: P, base: 62.97, selection, lens, category: "sv", finish: null }, NOW);
    expect(line.promo?.before_cents).toBe(6300 + roundWebCents(12349));
    expect(line.frame).toBe(56.5);
  });
});

describe("the till does NOT change", () => {
  const breakdown = computeLensBreakdown as jest.MockedFunction<typeof computeLensBreakdown>;
  const container = () => {
    const registry: Record<string, unknown> = {
      [ContainerRegistrationKeys.PG_CONNECTION]: {},
      [ContainerRegistrationKeys.QUERY]: { graph: jest.fn(async () => ({ data: [] })) },
      [ContainerRegistrationKeys.LOGGER]: { info: jest.fn(), warn: jest.fn(), error: jest.fn() },
    };
    return { resolve: (k: string) => registry[k] } as never;
  };
  it("storeLinePrice keeps loose cents (the web's 62.97 is 62.97 at the till)", () => {
    const got = storeLinePrice([], { establishmentId: "est_1", scope: "frame", target: "prod_1", base: 62.97, lenses: 10.28, brand: null }, NOW);
    expect(got.frame).toBe(62.97);
    expect(got.lenses).toBe(10.28);
    expect(got.total).toBe(73.25);
  });
  it("quoteSale totals a lens line at its exact cents", async () => {
    breakdown.mockResolvedValue({ lens_base_cents: 6297, photo_cents: 1028, ar_cents: 0, total_cents: 7325, category: "sv", requires_add: false, finish: "stock", cost_cents: null });
    const line: PosLine = { kind: "own_frame", variant_id: null, selection: { design_code: "sv", material_code: "cr39", photo_code: "photo-grey", ar_code: null, finish: null }, description: "Ray-Ban", photo: null, own_frame: null };
    const q = await quoteSale(container(), "est_1", [line]);
    expect(q.total_cents).toBe(7325);
  });
  it("applyPct (shared with the till) is untouched", () => {
    expect(applyPct(6297, 10)).toBe(5667);
  });
  it("nothing the till runs imports the web rounding or web pricing", () => {
    const lib = join(__dirname, "..", "src", "lib");
    const files = readdirSync(lib).filter((f) => /^(pos.*|price-matrix.*|store-pricing.*|pricing.*)\.ts$/.test(f)).map((f) => join(lib, f));
    const walk = (d: string): string[] => readdirSync(d).flatMap((f) => (statSync(join(d, f)).isDirectory() ? walk(join(d, f)) : [join(d, f)]));
    const admin = walk(join(__dirname, "..", "src", "api", "admin")).filter((f) => f.endsWith(".ts"));
    expect(files.length).toBeGreaterThan(5);
    for (const f of [...files, ...admin]) expect(readFileSync(f, "utf8")).not.toMatch(/web-rounding|web-pricing/);
  });
});
