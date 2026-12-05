/**
 * T16 on the four store routes: a bifocal + photochromic outside the factory
 * range is refused with the «is not offered» error shape; everything else
 * (single vision, progressives, a bifocal inside the range) goes through as
 * before. Medusa's workflows and the price list are stubbed: only the routes'
 * own wiring is under test.
 */
const addToCart = jest.fn(async (..._a: unknown[]) => ({}));
const updateLine = jest.fn(async (..._a: unknown[]) => ({}));
const refresh = jest.fn(async () => ({}));
jest.mock("@medusajs/medusa/core-flows", () => ({
  addToCartWorkflow: () => ({ run: addToCart }),
  updateLineItemInCartWorkflow: () => ({ run: updateLine }),
  refreshCartItemsWorkflow: () => ({ run: refresh }),
}));
jest.mock("../src/lib/web-pricing", () => ({
  webPriceContext: jest.fn(async () => null),
  quoteWebLens: jest.fn(async () => ({ lens_base_cents: 4000, photo_cents: 6000, ar_cents: 0, total_cents: 10000 })),
  quoteWebLine: jest.fn(),
  webProductPrice: jest.fn(),
}));
jest.mock("../src/lib/lens-quote", () => {
  const actual = jest.requireActual("../src/lib/lens-quote");
  return { ...actual, computeLensBreakdown: jest.fn(async () => ({ lens_base_cents: 4000, photo_cents: 6000, ar_cents: 0, total_cents: 10000, category: "bifocal" })) };
});
jest.mock("../src/lib/store-settings", () => ({ resolveStoreSettings: jest.fn(async () => ({ frame_tax_rate: 0 })) }));
jest.mock("../src/lib/tryon-image", () => ({ uploadTryonImage: jest.fn(async () => null) }));
jest.mock("../src/lib/frame-specs", () => ({ loadProductMetadata: jest.fn(async () => new Map()) }));

import { POST as quote } from "../src/api/store/lens-config/quote/route";
import { POST as price } from "../src/api/store/lens-config/price/route";
import { POST as configuredLine } from "../src/api/store/carts/[id]/configured-line/route";
import { POST as revalidate } from "../src/api/store/carts/[id]/revalidate/route";

const DESIGNS: Record<string, { code: string; category: string }> = {
  bifocal: { code: "bifocal", category: "bifocal" },
  sv: { code: "sv", category: "sv" },
  "prog-mid": { code: "prog-mid", category: "prog" },
};

/** Knex stand-in: lens_design answers the design asked for; prescription answers by id; the rest is empty. */
function fakePg(prescriptions: Record<string, Record<string, unknown>>) {
  return ((table: string) => {
    const w: Record<string, unknown> = {};
    const rows = (): Promise<unknown[]> => {
      if (table === "lens_design") return Promise.resolve(DESIGNS[w.code as string] ? [DESIGNS[w.code as string]] : []);
      if (table === "prescription") return Promise.resolve(prescriptions[w.id as string] ? [prescriptions[w.id as string]] : []);
      return Promise.resolve([]);
    };
    const q: Record<string, unknown> = {
      whereNull: () => q,
      limit: () => q,
      where: (c: Record<string, string>) => { Object.assign(w, c); return q; },
      then: (res: (v: unknown[]) => unknown, rej: (e: unknown) => unknown) => rows().then(res, rej),
      catch: (f: (e: unknown) => unknown) => rows().catch(f),
    };
    return q;
  }) as never;
}

const GOOD_ROW = { id: "rx_ok", od_sph: 2, od_cyl: 0, od_add: 2.5, os_sph: 2, os_cyl: null, os_add: 2.5 };
const CYL_ROW = { id: "rx_cyl", od_sph: 2, od_cyl: -0.5, od_add: 2.5, os_sph: 2, os_cyl: -0.5, os_add: 2.5 };

function call(handler: (req: never, res: never) => Promise<void>, body: unknown, opts: { prescriptions?: Record<string, Record<string, unknown>>; cart?: unknown; params?: unknown } = {}) {
  const out: { status: number; body: unknown } = { status: 200, body: undefined };
  const res = { status: (s: number) => { out.status = s; return res; }, json: (b: unknown) => { out.body = b; } };
  const pg = fakePg(opts.prescriptions ?? {});
  const query = { graph: jest.fn(async ({ entity }: { entity: string }) => ({ data: entity === "cart" ? [opts.cart ?? { id: "cart_1", region_id: "r", currency_code: "usd", items: [] }] : [{ id: "var_1", product_id: "prod_1", calculated_price: { calculated_amount: 100 } }] })) };
  const scope = { resolve: (k: string) => (/pg/i.test(k) ? pg : /query/i.test(k) ? query : { warn: jest.fn() }) };
  const req = { body, params: opts.params ?? { id: "cart_1" }, scope };
  return handler(req as never, res as never).then(() => out);
}

beforeEach(() => jest.clearAllMocks());

describe("POST /store/lens-config/quote", () => {
  const sel = (design: string, photo: string | null = "photo-grey") => ({ design_code: design, material_code: "cr39", photo_code: photo, ar_code: null });

  it("bifocal + photochromic, sph +2.00 / no cyl / add +2.50 → quoted", async () => {
    const r = await call(quote, { frame_price_cents: 8000, selection: sel("bifocal"), rx: { od_sph: "2.00", od_cyl: "0", os_sph: "2.00", os_cyl: "0", add: "2.50" } });
    expect(r.status).toBe(200);
    expect((r.body as { quote: { frame_only: boolean } }).quote.frame_only).toBe(false);
  });

  it("bifocal + photochromic with cylinder -0.50 → 400 photo_not_offered_bifocal", async () => {
    const r = await call(quote, { frame_price_cents: 8000, selection: sel("bifocal"), rx: { od_sph: "2.00", od_cyl: "-0.50", os_sph: "2.00", os_cyl: "0", add: "2.50" } });
    expect(r.status).toBe(400);
    expect(r.body).toMatchObject({ reason: "photo_not_offered_bifocal", rule_reason: "cyl" });
    expect((r.body as { error: string }).error).toMatch(/is not offered/);
  });

  it("sphere -1.00 → sph; add +3.25 → add; no rx sent → no_rx", async () => {
    const base = { od_cyl: "0", os_cyl: "0", add: "2.50" };
    expect((await call(quote, { frame_price_cents: 1, selection: sel("bifocal"), rx: { ...base, od_sph: "-1.00", os_sph: "-1.00" } })).body).toMatchObject({ rule_reason: "sph" });
    expect((await call(quote, { frame_price_cents: 1, selection: sel("bifocal"), rx: { ...base, od_sph: "2", os_sph: "2", add: "3.25" } })).body).toMatchObject({ rule_reason: "add" });
    expect((await call(quote, { frame_price_cents: 1, selection: sel("bifocal") })).body).toMatchObject({ rule_reason: "no_rx" });
  });

  it("a bifocal WITHOUT photochromic, single vision and progressive are quoted exactly as before, whatever the rx", async () => {
    const bad = { od_sph: "-6.00", od_cyl: "-2.00", os_sph: "-6.00", os_cyl: "-2.00", add: "3.50" };
    expect((await call(quote, { frame_price_cents: 1, selection: sel("bifocal", null), rx: bad })).status).toBe(200);
    expect((await call(quote, { frame_price_cents: 1, selection: sel("sv"), rx: bad })).status).toBe(200);
    expect((await call(quote, { frame_price_cents: 1, selection: sel("prog-mid"), rx: bad })).status).toBe(200);
    expect((await call(quote, { frame_price_cents: 1, selection: sel("prog-mid") })).status).toBe(200);
  });
});

describe("POST /store/lens-config/price", () => {
  it("refuses a bifocal photochromic outside the range and prices it inside", async () => {
    const lens_config = { design_code: "bifocal", material_code: "cr39", photo_code: "photo-grey" };
    const no = await call(price, { frame_price_cents: 1000, lens_config, rx: { od: { sph: 2, cyl: -1, add: 2 }, os: { sph: 2, cyl: -1, add: 2 } } });
    expect(no.status).toBe(400);
    expect(no.body).toMatchObject({ reason: "photo_not_offered_bifocal", rule_reason: "cyl" });
    const yes = await call(price, { frame_price_cents: 1000, lens_config, rx: { od: { sph: 2, cyl: 0, add: 2 }, os: { sph: 2, cyl: 0, add: 2 } } });
    expect(yes.status).toBe(200);
    const sv = await call(price, { frame_price_cents: 1000, lens_config: { ...lens_config, design_code: "sv" } });
    expect(sv.status).toBe(200);
  });
});

describe("POST /store/carts/:id/configured-line", () => {
  const body = (design: string, prescription_id: string | null, photo: string | null = "photo-grey") => ({
    variant_id: "var_1",
    selection: { design_code: design, material_code: "cr39", photo_code: photo, ar_code: null },
    prescription_id,
  });
  const rx = { rx_ok: GOOD_ROW, rx_cyl: CYL_ROW };

  it("refuses it from the stored prescription (not from anything the browser sends) and adds nothing", async () => {
    const r = await call(configuredLine, { ...body("bifocal", "rx_cyl"), rx: { od_sph: 2, od_cyl: 0, add: 2 } }, { prescriptions: rx });
    expect(r.status).toBe(400);
    expect(r.body).toMatchObject({ reason: "photo_not_offered_bifocal", rule_reason: "cyl" });
    expect(addToCart).not.toHaveBeenCalled();
  });
  it("refuses it with no prescription id", async () => {
    const r = await call(configuredLine, body("bifocal", null), { prescriptions: rx });
    expect(r.status).toBe(400);
    expect(r.body).toMatchObject({ rule_reason: "no_rx" });
    expect(addToCart).not.toHaveBeenCalled();
  });
  it("adds the line inside the range, and single vision / progressive with the same bad prescription", async () => {
    expect((await call(configuredLine, body("bifocal", "rx_ok"), { prescriptions: rx })).status).toBe(200);
    expect((await call(configuredLine, body("sv", "rx_cyl"), { prescriptions: rx })).status).toBe(200);
    expect((await call(configuredLine, body("prog-mid", "rx_cyl"), { prescriptions: rx })).status).toBe(200);
    expect((await call(configuredLine, body("bifocal", "rx_cyl", null), { prescriptions: rx })).status).toBe(200);
    expect(addToCart).toHaveBeenCalledTimes(4);
  });
});

describe("POST /store/carts/:id/revalidate", () => {
  const line = (id: string, design: string, prescription_id: string, photo: string | null = "photo-grey") => ({
    id,
    variant_id: "var_1",
    title: `Line ${id}`,
    unit_price: 100,
    quantity: 1,
    metadata: { kind: "configured-frame", prescription_id, lens_config: { design_code: design, material_code: "cr39", photo_code: photo, ar_code: null } },
  });

  it("flags a bifocal photochromic line that stopped being valid as stale (reason), leaves it as it is, and never removes it", async () => {
    const cart = { id: "cart_1", region_id: "r", currency_code: "usd", completed_at: null, payment_collection: null, items: [line("a", "bifocal", "rx_cyl"), line("b", "bifocal", "rx_ok"), line("c", "sv", "rx_cyl"), line("d", "prog-mid", "rx_cyl")] };
    const r = await call(revalidate, {}, { cart, prescriptions: { rx_ok: GOOD_ROW, rx_cyl: CYL_ROW } });
    const out = r.body as { stale: Array<{ item_id: string; reason?: string }>; repriced: Array<{ item_id: string }> };
    expect(out.stale).toEqual([{ item_id: "a", title: "Line a", reason: "photo_not_offered_bifocal" }]);
    // The lines that still comply are re-quoted as always (100 -> 100 + 100.00 lens: moved), the stale one is not touched.
    expect(out.repriced.map((x) => x.item_id).sort()).toEqual(["b", "c", "d"]);
    expect(updateLine.mock.calls.every(([arg]) => (arg as { input: { item_id: string } }).input.item_id !== "a")).toBe(true);
  });
});
