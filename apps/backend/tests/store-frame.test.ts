/**
 * A store frame that is not in the catalog (owner, 9-nov-2026): typed in at
 * the till with brand, model, color and size, and charged at the price the
 * seller enters — unlike the customer's own frame, which is not charged.
 */
import { cleanLines, cleanStoreFrame, cleanStoreFrameCost, STORE_FRAME_COST, STORE_FRAME_PRICE } from "../src/lib/pos";
import { storeFrameCostCents, STORE_FRAME_COST_SQL } from "../src/lib/store-frame-cost";
import { projectBoardOrder } from "../src/lib/order-board";
import { isAllowedForRestrictedRole } from "../src/lib/staff-roles";
import { factFromLine } from "../src/lib/sale-facts";
import { lineFactOf } from "../src/lib/pos-sale-detail";

const store = (extra: Record<string, unknown>) => ({ kind: "store_frame", selection: { design_code: "frame-only" }, ...extra });

describe("cleanStoreFrame", () => {
  it("needs a name (brand or model) and a price", () => {
    expect(cleanStoreFrame({ brand: "Vogue", price: "89.90" })).toEqual({
      specs: { brand: "Vogue", model: null, color: null, eye_size: null, bridge: null, temple: null },
      price_cents: 8990,
      cost_cents: null,
    });
    expect(cleanStoreFrame({ model: "VO5286", color: "Carey", eye_size: 52, bridge: 18, temple: 140, price: 120 })).toMatchObject({ price_cents: 12000, specs: { model: "VO5286", eye_size: 52 } });
    expect(cleanStoreFrame({ color: "Negro", price: 50 })).toEqual({ reason: "store_frame_needs_name" });
    expect(cleanStoreFrame(null)).toEqual({ reason: "store_frame_needs_name" });
  });
  it("refuses a missing, zero, negative or absurd price", () => {
    for (const price of [undefined, "", 0, -5, "abc", STORE_FRAME_PRICE.max + 1]) {
      expect(cleanStoreFrame({ brand: "Vogue", price })).toEqual({ reason: "bad_store_frame_price" });
    }
    expect(cleanStoreFrame({ brand: "Vogue", price: "$1,200.50" })).toMatchObject({ price_cents: 120050 });
  });
  it("refuses a size outside the plausible ranges", () => {
    expect(cleanStoreFrame({ brand: "Vogue", price: 50, bridge: 3 })).toEqual({ reason: "bad_store_frame" });
  });
});

describe("the sale line", () => {
  it("carries the specs, the summary and the price; it may be sold without lenses", () => {
    const r = cleanLines([store({ store_frame: { brand: "Vogue", model: "VO5286", color: "Carey", eye_size: 52, bridge: 18, temple: 140, price: 95 }, description: "exhibidor" })]);
    expect(r).toMatchObject({
      lines: [{ kind: "store_frame", variant_id: null, frame_price_cents: 9500, own_frame: { brand: "Vogue", temple: 140 }, description: "Vogue VO5286 · Carey · 52-18-140 — exhibidor" }],
    });
    expect(cleanLines([store({ selection: { design_code: "sv", material_code: "cr39" }, store_frame: { brand: "Vogue", price: 95 } })])).toMatchObject({ lines: [{ selection: { design_code: "sv" } }] });
  });
  it("without a name or a price the line is refused", () => {
    expect(cleanLines([store({ store_frame: { price: 95 } })])).toEqual({ reason: "store_frame_needs_name" });
    expect(cleanLines([store({ store_frame: { brand: "Vogue" } })])).toEqual({ reason: "bad_store_frame_price" });
  });
  it("an own frame or a catalog frame never carry a frame price", () => {
    const own = cleanLines([{ kind: "own_frame", selection: { design_code: "sv" }, own_frame: { brand: "Oakley" }, store_frame: { brand: "x", price: 99 } }]);
    expect(own).toMatchObject({ lines: [{ kind: "own_frame", frame_price_cents: null }] });
    const cat = cleanLines([{ kind: "frame", variant_id: "variant_1", selection: { design_code: "frame-only" }, store_frame: { brand: "x", price: 99 } }]);
    expect(cat).toMatchObject({ lines: [{ kind: "frame", frame_price_cents: null, own_frame: null }] });
  });
});

describe("analytics and lists read it as a sold frame", () => {
  const md = { kind: "store-frame", lens_config: { design_code: "frame-only" }, list_price: 95, frame_price: 95, lens_addon: 0, tax_amount: 0, store_frame: { brand: "Vogue", model: "VO5286", color: "Carey", description: "Vogue VO5286 · Carey" } };
  it("sale facts: a frame, with the typed brand and model, no product", () => {
    const ctx = { orderId: "order_1", channel: "pos" as const, saleId: "poss_1", saleNumber: "Op1-000001", establishmentId: "est_1", terminalId: null, sellerId: null, sellerCode: null, customerId: null, paymentMethods: ["cash"], soldAt: new Date("2026-11-09T12:00:00Z"), status: "active" as const, tz: "America/Chicago" };
    const f = factFromLine({ id: "li_1", unit_price: 95, quantity: 1, title: "Vogue VO5286 · Carey", product_id: null, metadata: md }, {}, ctx);
    expect(f).toMatchObject({ category: "frame", brand: "Vogue", title: "VO5286", product_id: null, frame_cents: 9500 });
  });
  it("sale list: brand, model and color as typed", () => {
    const f = lineFactOf({ id: "li_1", title: "Vogue VO5286 · Carey", product_id: null, metadata: md } as never, undefined);
    expect(f).toMatchObject({ category: "frame", brand: "Vogue", title: "VO5286", variant_title: "Carey", sku: null });
  });
});

describe("T09 · the cost of a store frame (what the shop paid)", () => {
  const frame = (extra: Record<string, unknown>) => ({ brand: "Vogue", price: 95, ...extra });
  it("a valid cost is kept in cents; the price and the cost are independent", () => {
    expect(cleanStoreFrame(frame({ cost: "42.50" }))).toMatchObject({ price_cents: 9500, cost_cents: 4250 });
    expect(cleanStoreFrame(frame({ cost: 30 }))).toMatchObject({ cost_cents: 3000 });
    expect(cleanStoreFrame(frame({ cost: "$1,200.55" }))).toMatchObject({ cost_cents: 120055 });
    expect(cleanStoreFrame(frame({ cost: STORE_FRAME_COST.max }))).toMatchObject({ cost_cents: 500000 });
    // The cost may be above the price (a loss is a real thing): it is not the price's business.
    expect(cleanStoreFrame(frame({ cost: 120 }))).toMatchObject({ price_cents: 9500, cost_cents: 12000 });
  });
  it("an explicit 0 is accepted and stays 0 (a gifted or fully amortised frame)", () => {
    for (const cost of [0, "0", "0.00", ".0"]) expect(cleanStoreFrame(frame({ cost }))).toMatchObject({ cost_cents: 0 });
  });
  it("an absent cost (a panel from before T09) is accepted and is null, never 0", () => {
    const r = cleanStoreFrame(frame({}));
    expect(r).toMatchObject({ price_cents: 9500, cost_cents: null });
    expect((r as { cost_cents: number | null }).cost_cents).not.toBe(0);
    expect(cleanStoreFrame(frame({ cost: null }))).toMatchObject({ cost_cents: null });
    expect(cleanStoreFrame(frame({ cost: undefined }))).toMatchObject({ cost_cents: null });
  });
  it("a cost that is there but invalid is refused: blank, negative, text, absurd, not a number", () => {
    for (const cost of ["", "   ", -1, "-5", "abc", "1e3", "12.3.4", NaN, Infinity, STORE_FRAME_COST.max + 0.01, 99999, true, false, [], [5], {}, "$"]) {
      expect(cleanStoreFrame(frame({ cost }))).toEqual({ reason: "bad_store_frame_cost" });
    }
    expect(cleanStoreFrameCost("")).toEqual({ reason: "bad_store_frame_cost" });
  });
  it("name, sizes and price are judged before the cost, so their reasons do not change", () => {
    expect(cleanStoreFrame({ price: 50, cost: "x" })).toEqual({ reason: "store_frame_needs_name" });
    expect(cleanStoreFrame({ brand: "V", price: 0, cost: "x" })).toEqual({ reason: "bad_store_frame_price" });
  });
  it("the sale line carries the cost (null when absent); an own or catalog frame never does", () => {
    expect(cleanLines([store({ store_frame: frame({ cost: 40 }) })])).toMatchObject({ lines: [{ kind: "store_frame", frame_price_cents: 9500, frame_cost_cents: 4000 }] });
    expect(cleanLines([store({ store_frame: frame({ cost: 0 }) })])).toMatchObject({ lines: [{ frame_cost_cents: 0 }] });
    expect(cleanLines([store({ store_frame: frame({}) })])).toMatchObject({ lines: [{ frame_cost_cents: null }] });
    expect(cleanLines([store({ store_frame: frame({ cost: "oops" }) })])).toEqual({ reason: "bad_store_frame_cost" });
    expect(cleanLines([{ kind: "own_frame", selection: { design_code: "sv" }, own_frame: { brand: "Oakley" }, store_frame: frame({ cost: 40 }) }])).toMatchObject({ lines: [{ kind: "own_frame", frame_cost_cents: null }] });
    expect(cleanLines([{ kind: "frame", variant_id: "variant_1", selection: { design_code: "frame-only" }, store_frame: frame({ cost: 40 }) }])).toMatchObject({ lines: [{ kind: "frame", frame_cost_cents: null }] });
  });
});

describe("T09 · reading the stored cost", () => {
  const md = (cost: unknown, kind = "store-frame") => ({ kind, store_frame: { brand: "Vogue", price: 95, ...(cost === undefined ? {} : { cost_cents: cost }) } });
  it("whole non-negative cents of a store-frame line; everything else is null", () => {
    expect(storeFrameCostCents(md(4250))).toBe(4250);
    expect(storeFrameCostCents(md(0))).toBe(0);
    for (const bad of [undefined, null, -1, 12.5, "4250", NaN, true, {}]) expect(storeFrameCostCents(md(bad))).toBeNull();
    expect(storeFrameCostCents(md(4250, "own-frame"))).toBeNull();
    expect(storeFrameCostCents(md(4250, "configured-frame"))).toBeNull();
    expect(storeFrameCostCents(null)).toBeNull();
    expect(storeFrameCostCents({ kind: "store-frame" })).toBeNull();
    expect(storeFrameCostCents({ kind: "store-frame", store_frame: [] })).toBeNull();
  });
  it("the SQL twin only accepts a store-frame line and a whole number of cents", () => {
    expect(STORE_FRAME_COST_SQL).toContain("li.metadata->>'kind' = 'store-frame'");
    expect(STORE_FRAME_COST_SQL).toContain("^[0-9]{1,15}$");
    expect(STORE_FRAME_COST_SQL).toContain("li.id = sale_fact.line_item_id");
  });
  it("the order board projection hands the cost to the costing, and null when the sale has none", () => {
    const order = (cost: unknown) => ({
      id: "order_1", display_id: 1, status: "pending", created_at: "2026-12-01T10:00:00Z", currency_code: "usd", total: 95, metadata: {}, fulfillments: [],
      items: [{ id: "li_1", title: "Vogue", quantity: 1, unit_price: 95, total: 95, metadata: md(cost) }],
    });
    expect(projectBoardOrder(order(4250)).items[0]).toMatchObject({ store_frame_cost_cents: 4250 });
    expect(projectBoardOrder(order(undefined)).items[0]).toMatchObject({ store_frame_cost_cents: null });
    expect(projectBoardOrder(order(0)).items[0]).toMatchObject({ store_frame_cost_cents: 0 });
  });
});

describe("T09 · the route that fills in the cost afterwards", () => {
  const url = "/admin/pos/sales/poss_1/store-frame-cost";
  it("a restricted role reaches it only with costs.manage (the route then checks who may correct the sale)", () => {
    expect(isAllowedForRestrictedRole("POST", url, ["costs.manage"])).toBe(true);
    expect(isAllowedForRestrictedRole("POST", url, [])).toBe(false);
    expect(isAllowedForRestrictedRole("POST", url)).toBe(false);
    // «Ver costos» reads costs, it does not write them (same as every other cost screen).
    expect(isAllowedForRestrictedRole("POST", url, ["costs.view"])).toBe(false);
    expect(isAllowedForRestrictedRole("GET", url, ["costs.manage"])).toBe(false);
    expect(isAllowedForRestrictedRole("DELETE", url, ["costs.manage"])).toBe(false);
  });
});
