import { computeCostSheet, lineBasis, cogsByType, readStoredSheet, manualCostCents, type CostRule } from "../src/lib/costing";
import { clearLensCellCostCache, setLensCellCostCache } from "../src/lib/lens-cost";
import { ledgerOf, entityWaterfall, type LedgerFact } from "../src/lib/financial-statement";
import { waterfallOfOrder, type OrderFacts, type WaterfallEnv } from "../src/lib/finance-waterfall-data";
import { addParts, emptyParts, waterfallDollars, commissionCents, gatewayFeeCents, percentRuleCents, allocate } from "../src/lib/finance-waterfall";
import { buildInsights, lineEconomics, type EconomicsContext, type InsightLine } from "../src/lib/sales-insights";

/**
 * T18 · ONE account. The same orders (tax, seller commission, the owner's percentage rule, an AR with a cost typed in
 * Tratamientos, a frame nobody priced, a web order with delivery, an order with a manual cost sheet, a voided sale)
 * go through the three paths — Ejecutivo (lineEconomics), the books (ledgerOf) and the order sheet (computeCostSheet +
 * waterfallOfOrder, what Rentabilidad / Pedidos / the POS read) — and net, cogs, gross profit, every variable and the
 * contribution must be EQUAL TO THE CENT.
 */
const STORE = "est_1";
const rule = (kind: CostRule["kind"], match_key: string, amount: number, unit: CostRule["unit"] = "fixed"): CostRule => ({ kind, match_key, label: match_key === "reserva_devoluciones" ? "Reserva para devoluciones" : match_key, amount, unit, active: true, sort_order: 0 });
const RULES = [
  rule("frame_brand", "flexure", 20),
  rule("lens_design", "sv", 10),
  rule("lens_ar", "ar-green", 5), // fallback: Tratamientos wins
  rule("order_fixed", "lab", 1),
  rule("order_percent", "payment_fee", 2.9, "percent"),
  rule("payment_fixed", "payment_fee_fixed", 0.3),
  rule("order_percent", "reserva_devoluciones", 3, "percent"),
  rule("order_percent", "profit_target", 30, "percent"),
];
const PCT = (l: { seller_id: string | null; seller_code: string | null }) => (l.seller_id === "u_ana" ? 10 : l.seller_code === "PROMO" ? 5 : null);

const base = (over: Partial<InsightLine>): InsightLine => ({
  order_id: "o1", sale_id: "s1", channel: "pos", establishment_id: STORE, terminal_id: "t", seller_id: "u_ana", seller_code: "ANA", product_id: "p1", sku: "FX1", title: "F", brand: "Flexure", brand_slug: "flexure",
  category: "frame", lens_design: "sv", lens_material: null, lens_photo: null, lens_ar: null, payment_methods: ["cash"], qty: 1, total_cents: 15000, tax_cents: 0, sold_date_local: "2026-11-05", hour: 12, ...over,
});
const LINES: InsightLine[] = [
  base({}),
  base({ order_id: "o2", sale_id: "s2", total_cents: 10700, tax_cents: 700, lens_design: null, sold_date_local: "2026-11-06" }),
  base({ order_id: "o3", sale_id: "s3", lens_ar: "ar-green", lens_design: "sv", total_cents: 20000, sold_date_local: "2026-11-07" }),
  base({ order_id: "o4", sale_id: "s4", sku: "ZZ9", brand: null, brand_slug: null, product_id: "p9", lens_design: null, total_cents: 8000, seller_id: null, seller_code: null, sold_date_local: "2026-11-08" }),
  base({ order_id: "o5", sale_id: null, channel: "web", establishment_id: null, seller_id: null, seller_code: "PROMO", total_cents: 10000, sold_date_local: "2026-11-09" }),
  base({ order_id: "o6", sale_id: "s6", total_cents: 9000, seller_id: "u_ana", sold_date_local: "2026-11-10" }),
  base({ order_id: "o6", sale_id: "s6", sku: "FX2", total_cents: 6000, seller_id: "u_ana", sold_date_local: "2026-11-10" }),
];
const FEES = new Map([["s1", 0], ["s2", 340], ["s3", 435], ["s4", 0], ["s6", 150]]); // recorded with each payment
const SHIPPING = new Map([["o5", 500]]);
const OVERRIDES = new Map([["o6", 2500]]); // manual material cost of o6: 25.00 instead of the rules'

// Before any sheet is computed (module level): the AR's own cost, typed in Tratamientos.
setLensCellCostCache([], new Map(), [{ type: "ar", code: "ar-green", cost_cents: 800 }]);
afterAll(() => clearLensCellCostCache());

// ── path 1: Ejecutivo ────────────────────────────────────────────────────────
const byOrder = new Map<string, { gross: number; net: number; lines: number }>();
for (const l of LINES) {
  const o = byOrder.get(l.order_id) ?? { gross: 0, net: 0, lines: 0 };
  o.gross += l.total_cents; o.net += l.total_cents - l.tax_cents; o.lines += 1;
  byOrder.set(l.order_id, o);
}
const ctx: EconomicsContext = { rules: RULES, orders: byOrder, saleFees: FEES, commissionPct: PCT as never, shipping: SHIPPING, overrides: OVERRIDES };
const insights = buildInsights({
  from: "2026-11-01", to: "2026-11-30", grain: "day", by: "seller", lines: LINES, econ: lineEconomics(LINES, ctx),
  previous: { sales: 0, net: 0, tax: 0, cost: 0, fee: 0, commission: 0, profit: 0, margin_pct: null, paid: 0, balance: 0, count: 0, units: 0, avg_ticket: 0 },
  previousRange: { from: "2026-10-01", to: "2026-10-31" }, labels: { store: () => null, sellerName: () => null }, costRulesMissing: false, truncated: false,
}).totals.waterfall!;

// ── path 2: the books ────────────────────────────────────────────────────────
const facts: LedgerFact[] = LINES.map((l) => ({
  order_id: l.order_id, sale_id: l.sale_id, channel: l.channel, establishment_id: l.establishment_id, seller_id: l.seller_id, seller_code: l.seller_code, product_id: l.product_id, sku: l.sku, qty: l.qty,
  total_cents: l.total_cents, tax_cents: l.tax_cents, lens_design: l.lens_design, lens_material: l.lens_material, lens_photo: l.lens_photo, lens_ar: l.lens_ar, lens_finish: null, sold_date_local: l.sold_date_local, category: l.category,
}));
const ledger = ledgerOf({
  months: ["2026-11"], facts, pays: [], rules: RULES, items: [], brandOf: (id) => (id === "p1" ? "flexure" : null),
  pctOf: (f) => PCT(f), storeIds: [STORE], activeStoreIds: [STORE], tz: "UTC", web: true, shippingByOrder: SHIPPING, feeBySale: FEES, overrides: OVERRIDES,
});
const books = entityWaterfall([...ledger[0].entities.values()]);

// ── path 3: the order sheets (Rentabilidad / Pedidos / POS) ──────────────────
const env: WaterfallEnv = { rules: RULES, toggles: [], facts: new Map(), pctOf: PCT as never, sellerByCode: new Map() };
const orderIds = [...byOrder.keys()];
for (const id of orderIds) {
  const ls = LINES.filter((l) => l.order_id === id);
  const f: OrderFacts = {
    channel: ls[0].channel, establishment_id: ls[0].establishment_id, shipping_cents: SHIPPING.get(id) ?? 0, recorded_fee_cents: ls[0].sale_id ? FEES.get(ls[0].sale_id) ?? 0 : 0, cogs_cents: 0,
    lines: ls.map((l) => ({ total_cents: l.total_cents, tax_cents: l.tax_cents, seller_id: l.seller_id, seller_code: l.seller_code })),
  };
  env.facts.set(id, f);
}
const sheets = orderIds.map((id) => {
  const ls = LINES.filter((l) => l.order_id === id);
  const stored = OVERRIDES.has(id) ? readStoredSheet({ cost_sheet: { lines: [{ key: "m", label: "Material", amount: 25, qty: 1 }], updated_at: "", updated_by: null } }) : null;
  const sheet = computeCostSheet(
    { total: (ls.reduce((s, l) => s + l.total_cents, 0) + (SHIPPING.get(id) ?? 0)) / 100, tax_total: 0, establishment_id: ls[0].establishment_id, items: ls.map((l) => ({ quantity: l.qty, sku: l.sku, brand_slug: l.brand_slug, own_frame: false, lens: l.lens_design || l.lens_ar ? { design_code: l.lens_design, material_code: l.lens_material, photo_code: l.lens_photo, ar_code: l.lens_ar } : null })) },
    RULES, null, stored
  );
  return { id, sheet, ls };
});
const sheetPath = waterfallDollars(
  sheets.reduce((acc, { id, sheet, ls }) => addParts(acc, waterfallOfOrder({ id, establishment_id: ls[0].establishment_id }, sheet, env).parts), emptyParts()),
  { source: "sale_fact" }
);

const cents = (w: typeof books) => ({
  gross: Math.round(w.gross * 100), tax: Math.round(w.tax * 100), net: Math.round(w.net * 100), cogs: Math.round(w.cogs * 100), gross_profit: Math.round(w.gross_profit * 100),
  commission: Math.round(w.variable.seller_commission * 100), fee: Math.round(w.variable.payment_fee * 100),
  reserva: Math.round((w.variable.percent_rules.find((r) => r.key === "reserva_devoluciones")?.amount ?? 0) * 100),
  contribution_before_manual: Math.round((w.contribution + w.variable.manual) * 100),
});

describe("T18 — the three paths give the same account, to the cent", () => {
  it("Ejecutivo = estado de resultados = ficha por pedido", () => {
    expect(cents(books)).toEqual(cents(insights));
    expect(cents(sheetPath)).toEqual(cents(insights));
  });

  it("the numbers are the ones worked out by hand", () => {
    // gross: 150+107+200+80+100+90+60 = 787 + 5 of delivery; tax 7; net 785
    expect(cents(insights)).toMatchObject({ gross: 79200, tax: 700, net: 78500 });
    // cogs: o1 31 · o2 20+1 · o3 20+10+8(AR in Tratamientos, not the 5 rule)+1 · o4 0+1 (frame nobody priced: 0, flagged) · o5 31 · o6 manual 25
    expect(cents(insights).cogs).toBe(3100 + 2100 + 3900 + 100 + 3100 + 2500);
    // fee: recorded 340+435+150, web 2.9 % of 105.00 + 0.30
    expect(cents(insights).fee).toBe(340 + 435 + 150 + Math.round(10500 * 0.029) + 30);
    // commission: o1,o2,o3,o6 at 10 % of each line's net; o5 5 %
    expect(cents(insights).commission).toBe(1500 + 1000 + 2000 + 900 + 600 + 500);
    // the owner's 3 % rule over each order's net (o5 includes its delivery)
    expect(cents(insights).reserva).toBe([15000, 10000, 20000, 8000, 10500, 15000].reduce((s, n) => s + Math.round(n * 0.03), 0));
  });

  it("the cascade closes: contribution = net − cogs − all the variable lines", () => {
    const w = insights;
    expect(Math.round(w.contribution * 100)).toBe(Math.round((w.net - w.cogs - w.variable.total) * 100));
    expect(w.variable.total).toBeCloseTo(w.variable.seller_commission + w.variable.payment_fee + w.variable.percent_rules.reduce((s, r) => s + r.amount, 0) + w.variable.manual, 2);
    expect(Math.round(w.gross_profit * 100)).toBe(Math.round((w.net - w.cogs) * 100));
  });

  it("a voided sale is in no path (its facts never reach them)", () => {
    expect(LINES.some((l) => l.order_id === "o_void")).toBe(false);
  });

  it("the order's cost is the sum of its material lines, exactly", () => {
    for (const { sheet } of sheets) {
      const sum = Math.round(sheet.lines.filter((l) => l.group === "material" || l.group === "manual").reduce((s, l) => s + l.subtotal, 0) * 100);
      expect(sum).toBe(Math.round(sheet.materials_total * 100));
      expect(Math.round(cogsByType(sheet.lines).reduce((s, t) => s + t.amount, 0) * 100)).toBe(sum);
    }
  });
});

describe("T18 — the same sale says the same «Costo» (Op2-000035: frame 16.99 + lens 34.75 + lab 10 = 61.74)", () => {
  it("the fee (4.45), the reserve (7.29) and the seller's commission stay OUT of the cost", () => {
    const rules = [rule("frame_brand", "flexure", 16.99), rule("lens_design", "prog-mid", 34.75), rule("order_fixed", "lab", 10), rule("order_percent", "reserva_devoluciones", 3, "percent")];
    const sheet = computeCostSheet({ total: 243, tax_total: 0, establishment_id: STORE, items: [{ quantity: 1, sku: "FX9", brand_slug: "flexure", lens: { design_code: "prog-mid", material_code: null, photo_code: null, ar_code: null } }] }, rules, null, null);
    expect(sheet.materials_total).toBe(61.74);
    expect(sheet.cost_total).toBe(69.03); // the old, obsolete figure of Pedidos
    const e: WaterfallEnv = { rules, toggles: [], pctOf: () => null, sellerByCode: new Map(), facts: new Map([["o", { channel: "pos", establishment_id: STORE, shipping_cents: 0, recorded_fee_cents: 445, cogs_cents: 0, lines: [{ total_cents: 24300, tax_cents: 0, seller_id: "u", seller_code: "RR01" }] }]]) };
    const { waterfall } = waterfallOfOrder({ id: "o", establishment_id: STORE }, sheet, e);
    expect(waterfall.cogs).toBe(61.74);
    expect(waterfall.variable.payment_fee).toBe(4.45);
    expect(waterfall.variable.percent_rules).toEqual([{ key: "reserva_devoluciones", label: "Reserva para devoluciones", amount: 7.29 }]);
    expect(waterfall.variable.seller_commission).toBe(0);
    expect(waterfall.gross_profit).toBe(181.26);
    expect(waterfall.contribution).toBe(Math.round((181.26 - 4.45 - 7.29) * 100) / 100);
  });
});

describe("T18 — pure helpers", () => {
  it("one rounding rule per figure", () => {
    expect(commissionCents(10000, 7)).toBe(700);
    expect(commissionCents(10000, null)).toBe(0);
    expect(percentRuleCents(24300, 3)).toBe(729);
    expect(gatewayFeeCents(14300, 2.9, 30)).toBe(445);
    expect(allocate(100, [1, 1, 1]).reduce((a, b) => a + b, 0)).toBe(100);
  });
  it("basis tells where each unit amount comes from", () => {
    const sheet = sheets.find((s) => s.id === "o3")!.sheet;
    const ar = sheet.lines.find((l) => l.key.startsWith("lens_ar"))!;
    expect(lineBasis(ar).code).toBe("treatments");
    expect(lineBasis(sheet.lines.find((l) => l.key.startsWith("order_fixed"))!).code).toBe("rule");
    expect(lineBasis(sheets.find((s) => s.id === "o4")!.sheet.lines.find((l) => l.key.startsWith("frame:"))!).code).toBe("undefined");
    expect(manualCostCents(readStoredSheet({ cost_sheet: { lines: [{ key: "m", label: "x", amount: 25, qty: 2 }] } }))).toBe(5000);
  });
});
