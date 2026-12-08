/**
 * T11 · the cost SUMMARY must cost each order with the same inputs as the
 * order's own sheet (costSheetForOrder) and the books (ledgerOf): the store that
 * sold it (its frame cost, the rules it switched off), the lab surcharge of a
 * high power, the lens finish and the patient's own frame. Before, the summary
 * passed none of them, so its «materiales» were lower than the sum of the
 * orders' sheets and than the statement's cost of goods (Nov-2026: 6 124,44
 * against 6 221,46).
 */
import { GET } from "../src/api/admin/costing/summary/route";
import { loadCostingContext, labSurchargesByOrder, type CostRule } from "../src/lib/costing";
import { scanBoardWindow } from "../src/lib/order-board";
import { clearLensCellCostCache, setLensCellCostCache } from "../src/lib/lens-cost";

jest.mock("../src/lib/order-board", () => ({
  matchesStore: jest.fn(() => true),
  scanBoardWindow: jest.fn(),
}));
jest.mock("../src/lib/costing", () => ({
  ...jest.requireActual("../src/lib/costing"),
  loadCostingContext: jest.fn(),
  labSurchargesByOrder: jest.fn(),
}));

const rule = (kind: CostRule["kind"], match_key: string, amount: number, over: Partial<CostRule> = {}): CostRule => ({
  id: `r_${kind}_${match_key}`, kind, match_key, label: `${kind} ${match_key}`, amount, unit: "fixed", active: true, sort_order: 0, ...over,
});

const item = (over: Record<string, unknown> = {}) => ({ id: "i", title: "x", quantity: 1, sku: null, brand_slug: null, store_frame_cost_cents: null, own_frame: false, lens: { design_code: "sv", material_code: "poly", photo_code: null, ar_code: null, finish: null }, total: 100, ...over });
const board = (over: Record<string, unknown> = {}) => ({
  id: "order_1", display_id: 1, created_at: "2026-12-04T20:00:00.000Z", terminal: null, seller_code: null, seller_source: null, customer: { name: "A" },
  total: 100, shipping_total: 0, tax_total: 0, paid: true, establishment_id: "est_1", channel: "pos", items: [item()], ...over,
});

function run(extraQuery: Record<string, string> = {}) {
  const r: { status: jest.Mock; json: jest.Mock; body?: any } = { status: jest.fn(), json: jest.fn() };
  r.status.mockImplementation(() => r);
  r.json.mockImplementation((b: unknown) => { r.body = b; return r; });
  const scope = { resolve: () => ({ info: jest.fn(), warn: jest.fn(), error: jest.fn() }) };
  return GET({ scope, query: { from: "2026-12-04", to: "2026-12-04", ...extraQuery } } as never, r as never).then(() => r.body);
}

beforeEach(() => {
  jest.clearAllMocks();
  clearLensCellCostCache();
});
afterAll(() => clearLensCellCostCache());

describe("GET /admin/costing/summary costs an order as its own sheet does", () => {
  const rules = [rule("lens_design", "sv", 8), rule("lens_material", "poly", 6), rule("frame_brand", "flexure", 0, { id: "r_flex" })];
  const ctx = (toggles: unknown[] = []) => ({ rules, sellerByCode: new Map(), toggles });

  it("adds the lab surcharge of the order's lens job to the materials", async () => {
    (loadCostingContext as jest.Mock).mockResolvedValue(ctx());
    (labSurchargesByOrder as jest.Mock).mockResolvedValue(new Map([["order_1", 30]]));
    (scanBoardWindow as jest.Mock).mockResolvedValue({ orders: [board()], raw: [{ metadata: null }], scanned: 1, truncated: false });
    const body = await run();
    expect(labSurchargesByOrder).toHaveBeenCalledWith(expect.anything(), ["order_1"]);
    // frame unknown 0 + sv 8 + poly 6 + surcharge 30
    expect(body.totals.materials).toBe(44);
  });

  it("leaves out a rule the order's store switched off («Se cobra»), and only for that store", async () => {
    (loadCostingContext as jest.Mock).mockResolvedValue(ctx([{ id: "t1", establishment_id: "est_1", ref_kind: "rule", ref_id: "r_lens_material_poly", enabled: false, created_by: null }]));
    (labSurchargesByOrder as jest.Mock).mockResolvedValue(new Map());
    (scanBoardWindow as jest.Mock).mockResolvedValue({
      orders: [board({ id: "order_1", establishment_id: "est_1" }), board({ id: "order_2", establishment_id: "est_2" })],
      raw: [{ metadata: null }, { metadata: null }], scanned: 2, truncated: false,
    });
    const body = await run();
    const byId = Object.fromEntries(body.orders.map((o: any) => [o.id, o]));
    // est_1 switched poly off: 8 only; est_2 pays both: 14.
    expect(byId.order_1.cost_total).toBe(8);
    expect(byId.order_2.cost_total).toBe(14);
  });

  it("prices the lens with the cell of the sold finish, not always the default one", async () => {
    setLensCellCostCache(
      [
        { design_code: "sv", material_code: "poly", finish: "stock", cost_cents: 648 },
        { design_code: "sv", material_code: "poly", finish: "digital", cost_cents: 2000 },
      ],
      new Map([["sv", "sv"]])
    );
    (loadCostingContext as jest.Mock).mockResolvedValue(ctx());
    (labSurchargesByOrder as jest.Mock).mockResolvedValue(new Map());
    const digital = board({ items: [item({ lens: { design_code: "sv", material_code: "poly", photo_code: null, ar_code: null, finish: "digital" } })] });
    (scanBoardWindow as jest.Mock).mockResolvedValue({ orders: [digital], raw: [{ metadata: null }], scanned: 1, truncated: false });
    expect((await run()).totals.materials).toBe(20);
  });

  it("adds the owner's treatment cost (AR crystal) to the materials, like the order's own sheet", async () => {
    setLensCellCostCache([], new Map([["sv", "sv"]]), [{ type: "ar", code: "crystal", label_es: "Crystal", cost_cents: 2500 }]);
    (loadCostingContext as jest.Mock).mockResolvedValue(ctx());
    (labSurchargesByOrder as jest.Mock).mockResolvedValue(new Map());
    const withAr = board({ items: [item({ lens: { design_code: "sv", material_code: "poly", photo_code: null, ar_code: "crystal", finish: null } })] });
    (scanBoardWindow as jest.Mock).mockResolvedValue({ orders: [withAr], raw: [{ metadata: null }], scanned: 1, truncated: false });
    // frame unknown 0 + sv 8 + poly 6 + crystal 25
    expect((await run()).totals.materials).toBe(39);
  });

  it("the patient's own frame is not an incomplete cost", async () => {
    (loadCostingContext as jest.Mock).mockResolvedValue(ctx());
    (labSurchargesByOrder as jest.Mock).mockResolvedValue(new Map());
    (scanBoardWindow as jest.Mock).mockResolvedValue({ orders: [board({ items: [item({ own_frame: true })] }), board({ id: "order_2", items: [item()] })], raw: [{ metadata: null }, { metadata: null }], scanned: 2, truncated: false });
    const body = await run();
    const byId = Object.fromEntries(body.orders.map((o: any) => [o.id, o]));
    expect(byId.order_1.undefined_costs).toBe(0);
    expect(byId.order_2.undefined_costs).toBe(1); // a frame with no SKU, brand or cost that is not the patient's stays «sin definir»
  });
});

// T20: the per-order concept list (`breakdown`) was most of the payload and the panel never reads it from the list.
describe("GET /admin/costing/summary ?lines", () => {
  beforeEach(() => {
    (loadCostingContext as jest.Mock).mockResolvedValue({ rules: [rule("lens_design", "sv", 8), rule("lens_material", "poly", 6)], sellerByCode: new Map(), toggles: [] });
    (labSurchargesByOrder as jest.Mock).mockResolvedValue(new Map());
    (scanBoardWindow as jest.Mock).mockResolvedValue({ orders: [board()], raw: [{ metadata: null }], scanned: 1, truncated: false });
  });

  it("leaves the per-order breakdown out by default and with lines=0", async () => {
    for (const q of [{}, { lines: "0" }, { lines: "" }, { lines: "no" }] as Array<Record<string, string>>) {
      const body = await run(q);
      expect(body.orders).toHaveLength(1);
      expect(body.orders[0]).not.toHaveProperty("breakdown");
    }
  });

  it("brings it back with lines=1 (or true), and every number is the same either way", async () => {
    const light = await run();
    const full = await run({ lines: "1" });
    const alsoFull = await run({ lines: "true" });
    expect(Array.isArray(full.orders[0].breakdown)).toBe(true);
    expect(full.orders[0].breakdown.length).toBeGreaterThan(0);
    expect(alsoFull.orders[0].breakdown).toEqual(full.orders[0].breakdown);
    const { breakdown: _drop, ...rest } = full.orders[0];
    expect(rest).toEqual(light.orders[0]);
    expect(full.totals).toEqual(light.totals);
    expect(full.waterfall).toEqual(light.waterfall);
    expect(full.by_kind).toEqual(light.by_kind);
  });
});

// ── F16 · margen de contribución por pedido ──────────────────────────────────

describe("F16 · GET /admin/costing/summary: contribution_margin por pedido y en totales", () => {
  const rules = [rule("frame_brand", "flexure", 20), rule("lens_design", "sv", 8), rule("lens_material", "poly", 6), rule("order_percent", "reserva_devoluciones", 3, { unit: "percent" })];
  const ctx = () => ({ rules, sellerByCode: new Map(), toggles: [] });
  const withFrame = (extra: Record<string, unknown> = {}) => [item({ brand_slug: "flexure", ...extra })];
  const cents = (v: number) => Math.round(v * 100);

  it("cada fila lleva su margen y Σ filas = totals.contribution_margin = waterfall.contribution, al centavo", async () => {
    (loadCostingContext as jest.Mock).mockResolvedValue(ctx());
    (labSurchargesByOrder as jest.Mock).mockResolvedValue(new Map());
    (scanBoardWindow as jest.Mock).mockResolvedValue({
      orders: [board({ id: "order_1", total: 100, items: withFrame() }), board({ id: "order_2", display_id: 2, total: 133.33, items: withFrame() }), board({ id: "order_3", display_id: 3, total: 87.01, items: withFrame() })],
      raw: [{ metadata: null }, { metadata: null }, { metadata: null }], scanned: 3, truncated: false,
    });
    const body = await run();
    expect(body.orders).toHaveLength(3);
    for (const o of body.orders) expect(o.contribution_margin).toBe(o.waterfall.contribution);
    const rowsSum = body.orders.reduce((s: number, o: { contribution_margin: number }) => s + cents(o.contribution_margin), 0);
    expect(body.totals.contribution_partial).toBe(false);
    expect(cents(body.totals.contribution_margin)).toBe(rowsSum);
    expect(cents(body.totals.contribution_margin_known)).toBe(rowsSum);
    expect(cents(body.waterfall.contribution)).toBe(rowsSum);
    // the existing totals are untouched
    expect(body.totals.orders).toBe(3);
    expect(body.totals).toHaveProperty("materials");
  });

  it("una fila sin costo definido es null y el total avisa contribution_partial (known ≠ total)", async () => {
    (loadCostingContext as jest.Mock).mockResolvedValue(ctx());
    (labSurchargesByOrder as jest.Mock).mockResolvedValue(new Map());
    // "unknown" design has no cost rule: that order's materials are not defined
    const lacking = board({ id: "order_2", display_id: 2, total: 120, items: withFrame({ lens: { design_code: "unknown", material_code: "poly", photo_code: null, ar_code: null, finish: null } }) });
    (scanBoardWindow as jest.Mock).mockResolvedValue({ orders: [board({ id: "order_1", total: 100, items: withFrame() }), lacking], raw: [{ metadata: null }, { metadata: null }], scanned: 2, truncated: false });
    const body = await run();
    const [ok, partial] = body.orders;
    expect(ok.undefined_costs).toBe(0);
    expect(ok.contribution_margin).toBe(ok.waterfall.contribution);
    expect(partial.undefined_costs).toBeGreaterThan(0);
    expect(partial.contribution_margin).toBeNull();
    expect(body.totals.contribution_partial).toBe(true);
    expect(cents(body.totals.contribution_margin_known)).toBe(cents(ok.contribution_margin));
    expect(cents(body.totals.contribution_margin)).toBe(cents(body.waterfall.contribution));
    expect(cents(body.totals.contribution_margin)).toBe(cents(ok.contribution_margin) + cents(partial.waterfall.contribution));
  });

  it("sin pedidos: cero y no parcial", async () => {
    (loadCostingContext as jest.Mock).mockResolvedValue(ctx());
    (labSurchargesByOrder as jest.Mock).mockResolvedValue(new Map());
    (scanBoardWindow as jest.Mock).mockResolvedValue({ orders: [], raw: [], scanned: 0, truncated: false });
    const body = await run();
    expect(body.totals).toMatchObject({ contribution_margin: 0, contribution_margin_known: 0, contribution_partial: false });
  });
});
