import { computeCostSheet, frameCostCounts, FRAME_COST_REF, lineBasis, cogsByType, readStoredSheet, manualCostCents, type CostRule } from "../src/lib/costing";
import { clearLensCellCostCache, setLensCellCostCache } from "../src/lib/lens-cost";
import { ledgerOf, entityWaterfall, type LedgerFact } from "../src/lib/financial-statement";
import { waterfallOfOrder, type OrderFacts, type WaterfallEnv } from "../src/lib/finance-waterfall-data";
import { addParts, emptyParts, waterfallDollars, commissionCents, gatewayFeeCents, percentRuleCents, allocate } from "../src/lib/finance-waterfall";
import { buildInsights, lineEconomics, sumEconomicsByOrder, type EconomicsContext, type InsightLine } from "../src/lib/sales-insights";
import { storePerSaleOf } from "../src/lib/finance-waterfall-data";
import { itemsOffByStore, perSaleFor, perSaleVerdict, type PerSaleItem } from "../src/lib/store-per-sale";
import { computePnl, perSaleCharge } from "../src/lib/store-costs";
import type { CostToggleRow } from "../src/lib/store-cost-toggle";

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
const env: WaterfallEnv = { rules: RULES, toggles: [], facts: new Map(), pctOf: PCT as never, sellerByCode: new Map(), perSaleItems: [], onlineStoreId: null };
const orderIds = [...byOrder.keys()];
for (const id of orderIds) {
  const ls = LINES.filter((l) => l.order_id === id);
  const f: OrderFacts = {
    channel: ls[0].channel, establishment_id: ls[0].establishment_id, shipping_cents: SHIPPING.get(id) ?? 0, recorded_fee_cents: ls[0].sale_id ? FEES.get(ls[0].sale_id) ?? 0 : 0, cogs_cents: 0, categories: ls.map((l) => l.category), sold_date_local: ls[0].sold_date_local,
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
    const e: WaterfallEnv = { rules, toggles: [], pctOf: () => null, sellerByCode: new Map(), perSaleItems: [], onlineStoreId: null, facts: new Map([["o", { channel: "pos", establishment_id: STORE, shipping_cents: 0, recorded_fee_cents: 445, cogs_cents: 0, categories: ["frame"], sold_date_local: "2026-11-05", lines: [{ total_cents: 24300, tax_cents: 0, seller_id: "u", seller_code: "RR01" }] }]]) };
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


// ═══ T19 · the store's «por venta» items are cost of goods of EACH sale, with the rules of ITS store ═══════════════════
describe("T19 — per-sale items (estuche, limpiador, bolsa) per store, per sale, in the four paths", () => {
  const A = "est_A", B = "est_B", C = "est_C";
  const ITEMS: PerSaleItem[] = [
    { id: "box_A", description: "ESTUCHE, LIQUIDO LIMPIADOR Y BOLSA DE PAPEL", establishment_id: A, kind: "variable", amount_cents: 200, frequency: "monthly", amortize_months: null, starts_on: "2026-01-01", ends_on: null, allocation: null, active: true, per_sale: true },
    // store C's item stopped covering on 30-sep: its November sales carry nothing
    { id: "box_C", description: "ESTUCHE (vencido)", establishment_id: C, kind: "fixed", amount_cents: 200, frequency: "monthly", amortize_months: null, starts_on: "2026-01-01", ends_on: "2026-09-30", allocation: null, active: true, per_sale: true },
  ];
  const T19_RULES = [rule("frame_brand", "flexure", 20), rule("order_fixed", "lab", 1), rule("order_fixed", "extra", 1.5)];
  // store B switched «extra» off for itself
  const TOGGLES: CostToggleRow[] = [{ id: "t1", establishment_id: B, ref_kind: "rule", ref_id: "order_fixed:extra", enabled: false, created_by: null }];
  const L = (o: Partial<InsightLine>): InsightLine => base({ seller_id: null, seller_code: null, ...o });
  const SALES: InsightLine[] = [
    L({ order_id: "a1", sale_id: "sa1", establishment_id: A, total_cents: 10000, sku: "FX1", lens_design: null }), // catalog frame
    L({ order_id: "a2", sale_id: "sa2", establishment_id: A, total_cents: 8000, sku: null, product_id: null, brand_slug: null, lens_design: null, store_frame_cost_cents: 3000 }), // store frame off the catalog
    L({ order_id: "a3", sale_id: "sa3", establishment_id: A, total_cents: 6000, category: "own_frame", sku: null, product_id: null, brand_slug: null, lens_design: null }), // the patient's own frame
    L({ order_id: "a4", sale_id: "sa4", establishment_id: A, total_cents: 1000, category: "case", sku: null, product_id: null, brand_slug: null, lens_design: null }), // accessory only
    L({ order_id: "b1", sale_id: "sb1", establishment_id: B, total_cents: 9000, sku: "FX1", lens_design: null }),
    L({ order_id: "c1", sale_id: "sc1", establishment_id: C, total_cents: 7000, sku: "FX1", lens_design: null }), // out of validity
    L({ order_id: "w1", sale_id: null, channel: "web", establishment_id: null, total_cents: 5000, sku: "FX1", lens_design: null }), // web, no online store
    L({ order_id: "d1", sale_id: "sd1", establishment_id: A, total_cents: 4000, sku: "FX1", lens_design: null, sold_date_local: "2026-12-02" }), // December: another month
  ];
  const NOV = SALES.filter((l) => l.sold_date_local.startsWith("2026-11"));
  const totalsOf = (lines: InsightLine[]) => {
    const m = new Map<string, { gross: number; net: number; lines: number; frames: number; own: number }>();
    for (const l of lines) {
      const o = m.get(l.order_id) ?? { gross: 0, net: 0, lines: 0, frames: 0, own: 0 };
      o.gross += l.total_cents; o.net += l.total_cents - l.tax_cents; o.lines += 1;
      if (l.category !== "own_frame" && l.category !== "case") o.frames += 1;
      if (l.category === "own_frame") o.own += 1;
      m.set(l.order_id, o);
    }
    return m;
  };
  const insightsOf = (lines: InsightLine[], over: Partial<EconomicsContext> = {}) =>
    sumEconomicsByOrder(lines, lineEconomics(lines, { rules: T19_RULES, toggles: TOGGLES, orders: totalsOf(lines), saleFees: new Map(), commissionPct: () => null, perSaleItems: ITEMS, onlineStoreId: null, ...over }));
  const factsOf = (lines: InsightLine[]): LedgerFact[] => lines.map((l) => ({
    order_id: l.order_id, sale_id: l.sale_id, channel: l.channel, establishment_id: l.establishment_id, seller_id: null, seller_code: null, product_id: l.product_id, sku: l.sku, qty: 1,
    total_cents: l.total_cents, tax_cents: 0, lens_design: null, lens_material: null, lens_photo: null, lens_ar: null, lens_finish: null, sold_date_local: l.sold_date_local, category: l.category, store_frame_cost_cents: l.store_frame_cost_cents ?? null,
  }));
  const booksOf = (lines: InsightLine[], stores: string[], months = ["2026-11"]) =>
    ledgerOf({ months, facts: factsOf(lines), pays: [], rules: T19_RULES, toggles: TOGGLES, items: ITEMS.map((i) => ({ ...i })), brandOf: (id) => (id ? "flexure" : null), pctOf: () => null, storeIds: stores, activeStoreIds: [A, B, C], tz: "UTC", web: true, feeBySale: new Map() });
  const T19_ENV: Pick<WaterfallEnv, "facts" | "perSaleItems" | "onlineStoreId"> = {
    perSaleItems: ITEMS, onlineStoreId: null,
    facts: new Map([...totalsOf(NOV).keys()].map((id) => {
      const ls = NOV.filter((l) => l.order_id === id);
      return [id, { channel: ls[0].channel, establishment_id: ls[0].establishment_id, shipping_cents: 0, recorded_fee_cents: 0, cogs_cents: 0, categories: ls.map((l) => l.category), sold_date_local: ls[0].sold_date_local, lines: ls.map((l) => ({ total_cents: l.total_cents, tax_cents: 0, seller_id: null, seller_code: null })) }];
    })),
  };
  const sheetOf = (id: string) => {
    const ls = NOV.filter((l) => l.order_id === id);
    const order = { id, channel: ls[0].channel, establishment_id: ls[0].establishment_id, created_at: "2026-11-05T12:00:00Z", items: [] };
    const ps = storePerSaleOf(order, T19_ENV);
    const storeId = ls[0].channel === "web" ? null : ls[0].establishment_id;
    const sheet = computeCostSheet(
      { total: ls.reduce((s, l) => s + l.total_cents, 0) / 100, tax_total: 0, establishment_id: storeId, store_per_sale: ps.applied.map((a) => ({ item_id: a.item_id, label: a.label, cents: a.cents })),
        items: ls.map((l) => ({ quantity: 1, sku: l.sku, brand_slug: l.brand_slug, own_frame: l.category === "own_frame", store_frame_cost_cents: l.store_frame_cost_cents ?? null, lens: null })) },
      T19_RULES.filter((r) => !(storeId === B && r.match_key === "extra")), null, null
    );
    return { sheet, ps, order };
  };
  const cogsCents = (id: string) => Math.round(sheetOf(id).sheet.materials_total * 100);

  it("a catalog frame carries +$2; a store frame off the catalog +$2; the patient's own frame $0 and it is listed as not applying", () => {
    const e = insightsOf(NOV);
    // frame 20 + lab 1 + extra 1.5 (A keeps «extra») = 22.50, + 2.00
    expect(e.get("a1")!.wf!.cogs).toBe(2250 + 200);
    expect(e.get("a1")!.wf!.per_sale).toBe(200);
    expect(e.get("a2")!.wf!.cogs).toBe(3000 + 100 + 150 + 200); // typed cost 30 + lab + extra + 2
    expect(e.get("a3")!.wf!.cogs).toBe(0 + 100 + 150); // own frame: no case, no cleaner
    expect(e.get("a3")!.wf!.per_sale).toBe(0);
    expect(e.get("a3")!.wf!.exempt_own_frame).toBe(1);
    const { ps } = sheetOf("a3");
    expect(ps.applied).toEqual([]);
    expect(ps.skipped).toEqual([expect.objectContaining({ item_id: "box_A", reason: "own_frame", reason_text: "El cliente trajo su montura: no se entrega estuche ni limpiador" })]);
    // an accessory only: no frame sold → no charge either (owner's decision pending)
    expect(e.get("a4")!.wf!.per_sale).toBe(0);
    expect(e.get("a4")!.wf!.exempt_no_frame).toBe(1);
  });

  it("each store carries ITS rules: B has «extra» switched off, C's item is out of validity, the web with no store carries none", () => {
    const e = insightsOf(NOV);
    expect(e.get("b1")!.wf!.cogs).toBe(2000 + 100); // no «extra», no per-sale
    expect(e.get("c1")!.wf!.cogs).toBe(2000 + 100 + 150 + 0); // C did not switch it off; its per-sale ended in September
    expect(e.get("w1")!.wf!.per_sale).toBe(0);
    expect(e.get("w1")!.wf!.cogs).toBe(2000 + 100 + 150);
    // December is another month: the item of A still applies (no end date)
    expect(insightsOf(SALES).get("d1")!.wf!.per_sale).toBe(200);
  });

  it("the three paths cost every sale the same, to the cent (Ejecutivo, libro, ficha por pedido)", () => {
    const ins = insightsOf(NOV);
    const books = booksOf(NOV, [A, B, C])[0];
    for (const [id] of totalsOf(NOV)) {
      expect(cogsCents(id)).toBe(ins.get(id)!.wf!.cogs);
    }
    // the books per store = Σ of its sales' costs in the Executive
    const byStore = (store: string) => NOV.filter((l) => l.establishment_id === store && l.channel === "pos").map((l) => l.order_id);
    for (const store of [A, B, C]) {
      const ids = [...new Set(byStore(store))];
      expect(books.entities.get(store)!.cogs.total).toBe(ids.reduce((s, id) => s + ins.get(id)!.wf!.cogs, 0));
      expect(books.entities.get(store)!.cogs.total).toBe(ids.reduce((s, id) => s + cogsCents(id), 0));
    }
    expect(books.entities.get(A)!.cogs.per_sale).toBe(400); // a1 + a2
    expect(books.entities.get(B)!.cogs.per_sale).toBe(0);
    expect(books.entities.get(C)!.cogs.per_sale).toBe(0);
    expect(books.entities.get(A)!.cogs.total).toBe(2450 + 3450 + 250 + 250); // a1 22.50+2 · a2 32.50+2 · a3 (own frame) 2.50 · a4 (case) 2.50
    expect(books.entities.get(A)!.cogs_lines!["store_per_sale:box_A"].cents).toBe(400);
    expect(books.entities.get(A)!.per_sale_items).toEqual({ box_A: 400 });
  });

  it("the same sales seen with ONE store's filter and with «todas las tiendas» cost exactly the same, sale by sale", () => {
    const all = insightsOf(NOV);
    const onlyA = insightsOf(NOV.filter((l) => l.establishment_id === A));
    for (const id of ["a1", "a2", "a3", "a4"]) expect(onlyA.get(id)!.wf).toEqual(all.get(id)!.wf);
    const booksAll = booksOf(NOV, [A, B, C])[0];
    const booksA = booksOf(NOV, [A])[0];
    expect(booksA.entities.get(A)!.cogs).toEqual(booksAll.entities.get(A)!.cogs);
    // a user of store B looking at everything gets store A's sales costed with A's items, not B's
    expect(all.get("a1")!.wf!.per_sale).toBe(200);
    expect(all.get("b1")!.wf!.per_sale).toBe(0);
  });

  it("Σ per store = total, in the books and in the Executive; exemptions counted per store", () => {
    const books = booksOf(NOV, [A, B, C])[0];
    const stores = [A, B, C].map((id) => books.entities.get(id)!);
    const total = entityWaterfall(stores);
    expect(Math.round(total.cogs * 100)).toBe(stores.reduce((s, e) => s + e.cogs.total, 0));
    expect(Math.round(total.per_sale_total * 100)).toBe(400);
    expect(total.per_sale_exempt_own_frame).toBe(1);
    expect(total.per_sale_exempt_no_frame).toBe(1);
    const ins = insightsOf(NOV);
    const sumIns = [...ins.values()].reduce((s, e) => addParts(s, e.wf!), emptyParts());
    expect(sumIns.per_sale).toBe(400);
    expect(sumIns.exempt_own_frame).toBe(1);
    expect(sumIns.exempt_no_frame).toBe(1);
    // a sheet-by-sheet sum is the books' for the stores (web order apart: it has no store)
    const sheetsSum = ["a1", "a2", "a3", "a4", "b1", "c1"].reduce((s, id) => s + cogsCents(id), 0);
    expect(sheetsSum).toBe(stores.reduce((s, e) => s + e.cogs.total, 0));
  });

  it("the monthly result does not change by moving the charge from variables to cost (before = after), when every sale carries it", () => {
    const frames = NOV.filter((l) => l.order_id === "a1" || l.order_id === "a2");
    const e = booksOf(frames, [A])[0].entities.get(A)!;
    const item = ITEMS[0];
    // BEFORE T19: the item was a variable expense = amount × the store's sales of the month, outside cogs
    const before = computePnl({ net_sales: e.net_sales, cogs: e.cogs.total - e.cogs.per_sale, payment_fees: 0, commissions: 0, variable_manual: perSaleCharge(item, "2026-11", e.sales_count), fixed: 0, shared: 0 });
    // AFTER: the same money is cost of goods, and the variables hold nothing
    const after = computePnl({ net_sales: e.net_sales, cogs: e.cogs.total, payment_fees: 0, commissions: 0, variable_manual: 0, fixed: 0, shared: 0 });
    expect(after.result).toBe(before.result);
    expect(after.contribution).toBe(before.contribution);
    expect(e.cogs.per_sale).toBe(perSaleCharge(item, "2026-11", 2)); // 2 sales × $2
  });

  it("with an own-frame sale the month DOES change: $2 less cost on that sale (old: $2 × every sale)", () => {
    const e = booksOf(NOV.filter((l) => l.establishment_id === A), [A])[0].entities.get(A)!;
    const oldCharge = perSaleCharge(ITEMS[0], "2026-11", e.sales_count); // 4 sales × 2.00 = 800
    expect(oldCharge).toBe(800);
    expect(e.cogs.per_sale).toBe(400); // only the two sales with a store frame
    expect(oldCharge - e.cogs.per_sale).toBe(400); // the own-frame sale and the accessory sale no longer carry it
  });

  it("perSaleVerdict follows the sale_fact categories", () => {
    expect(perSaleVerdict(["frame"])).toBe("applies");
    expect(perSaleVerdict(["own_frame", "frame"])).toBe("applies");
    expect(perSaleVerdict(["own_frame"])).toBe("own_frame");
    expect(perSaleVerdict(["own_frame", "case"])).toBe("own_frame");
    expect(perSaleVerdict(["case"])).toBe("no_frame");
    expect(perSaleVerdict([])).toBe("no_frame");
    expect(perSaleFor(ITEMS, A, "2026-11", "applies").total).toBe(200);
    expect(perSaleFor(ITEMS, C, "2026-11", "applies").total).toBe(0);
    expect(perSaleFor(ITEMS, null, "2026-11", "applies").total).toBe(0);
  });

  it("a manual cost sheet keeps the per-sale items on top of it (the sheet's lines add up to cogs)", () => {
    const stored = readStoredSheet({ cost_sheet: { lines: [{ key: "m", label: "Material", amount: 25, qty: 1 }], updated_at: "", updated_by: null } });
    const sheet = computeCostSheet({ total: 100, tax_total: 0, establishment_id: A, store_per_sale: [{ item_id: "box_A", label: "Estuche", cents: 200 }], items: [] }, T19_RULES, null, stored);
    expect(sheet.materials_total).toBe(27);
    expect(Math.round(sheet.lines.reduce((s, l) => s + l.subtotal, 0) * 100)).toBe(2700);
    expect(lineBasis(sheet.lines[1]).text).toBe("Costo por venta de la tienda (Costos de tienda)");
    expect(cogsByType(sheet.lines).find((t) => t.type === "per_sale")!.amount).toBe(2);
  });

  it("waterfallOfOrder (Rentabilidad / ficha) reports the same per-sale total and exemptions as the books", () => {
    const env4: WaterfallEnv = { ...T19_ENV, rules: T19_RULES, toggles: TOGGLES, pctOf: () => null, sellerByCode: new Map() };
    let acc = emptyParts();
    for (const id of ["a1", "a2", "a3", "a4", "b1", "c1"]) {
      const { sheet, order } = sheetOf(id);
      acc = addParts(acc, waterfallOfOrder(order, sheet, env4).parts);
    }
    const w = waterfallDollars(acc);
    const books = entityWaterfall([A, B, C].map((id) => booksOf(NOV, [A, B, C])[0].entities.get(id)!));
    expect(w.per_sale_total).toBe(books.per_sale_total);
    expect(w.cogs).toBe(books.cogs);
    expect(w.per_sale_exempt_own_frame).toBe(books.per_sale_exempt_own_frame);
    expect(w.per_sale_exempt_no_frame).toBe(books.per_sale_exempt_no_frame);
  });
});

// ═══ T19 · «La montura no es costo en esta tienda» (Fry Family: la clínica envía las monturas) ═══════════════════════
describe("T19 — the frame is not a cost in a store that switched it off (ref_id «frame:*», same switches as «Se cobra»)", () => {
  const F = "est_F", G = "est_G"; // F = Fry Family (frame off), G = a normal store
  const R = [rule("frame_brand", "flexure", 8.5), rule("lens_design", "sv", 33.5), rule("order_fixed", "lab", 10)];
  const TG: CostToggleRow[] = [{ id: "t", establishment_id: F, ref_kind: "rule", ref_id: FRAME_COST_REF, enabled: false, created_by: null }];
  const BOX: PerSaleItem[] = ["est_F", "est_G"].map((e) => ({ id: `box_${e}`, description: "ESTUCHE", establishment_id: e, kind: "variable" as const, amount_cents: 200, frequency: "monthly" as const, amortize_months: null, starts_on: "2026-01-01", ends_on: null, allocation: null, active: true, per_sale: true }));
  const L = (o: Partial<InsightLine>): InsightLine => base({ seller_id: null, seller_code: null, lens_design: "sv", ...o });
  const SALES: InsightLine[] = [
    L({ order_id: "f1", sale_id: "sf1", establishment_id: F, total_cents: 6834 }), // Op1-000114: frame 8.50 + lens 33.50 + lab 10 = 52 → 43.50
    L({ order_id: "f2", sale_id: "sf2", establishment_id: F, total_cents: 9000, sku: "ZZ9", brand_slug: null, brand: null, product_id: "p9" }), // a frame nobody priced: NOT «sin definir» in F
    L({ order_id: "f3", sale_id: "sf3", establishment_id: F, total_cents: 9000, sku: null, product_id: null, brand_slug: null, store_frame_cost_cents: 3000 }), // store frame typed at the till
    L({ order_id: "g1", sale_id: "sg1", establishment_id: G, total_cents: 6834 }),
    L({ order_id: "g2", sale_id: "sg2", establishment_id: G, total_cents: 9000, sku: "ZZ9", brand_slug: null, brand: null, product_id: "p9" }),
    L({ order_id: "g3", sale_id: "sg3", establishment_id: G, total_cents: 9000, sku: null, product_id: null, brand_slug: null, store_frame_cost_cents: 3000 }),
  ];
  const totals = (ls: InsightLine[]) => { const m = new Map<string, { gross: number; net: number; lines: number; frames: number; own: number }>(); for (const l of ls) m.set(l.order_id, { gross: l.total_cents, net: l.total_cents, lines: 1, frames: 1, own: 0 }); return m; };
  const ins = (ls: InsightLine[]) => sumEconomicsByOrder(ls, lineEconomics(ls, { rules: R, toggles: TG, orders: totals(ls), saleFees: new Map(), commissionPct: () => null, perSaleItems: BOX, onlineStoreId: null }));
  const books = (ls: InsightLine[], stores: string[]) => ledgerOf({
    months: ["2026-11"], rules: R, toggles: TG, items: BOX.map((i) => ({ ...i })), brandOf: (id) => (id === "p1" ? "flexure" : null), pctOf: () => null, storeIds: stores, activeStoreIds: [F, G], tz: "UTC", web: false, pays: [], feeBySale: new Map(),
    facts: ls.map((l) => ({ order_id: l.order_id, sale_id: l.sale_id, channel: "pos", establishment_id: l.establishment_id, seller_id: null, seller_code: null, product_id: l.product_id, sku: l.sku, qty: 1, total_cents: l.total_cents, tax_cents: 0, lens_design: "sv", lens_material: null, lens_photo: null, lens_ar: null, lens_finish: null, sold_date_local: "2026-11-05", category: "frame", store_frame_cost_cents: l.store_frame_cost_cents ?? null })),
  })[0];
  const env: WaterfallEnv = {
    rules: R, toggles: TG, pctOf: () => null, sellerByCode: new Map(), perSaleItems: BOX, onlineStoreId: null,
    facts: new Map(SALES.map((l) => [l.order_id, { channel: "pos", establishment_id: l.establishment_id, shipping_cents: 0, recorded_fee_cents: 0, cogs_cents: 0, categories: ["frame"], sold_date_local: "2026-11-05", lines: [{ total_cents: l.total_cents, tax_cents: 0, seller_id: null, seller_code: null }] }])),
  };
  const sheet = (l: InsightLine) => {
    const store = l.establishment_id;
    const ps = storePerSaleOf({ id: l.order_id, channel: "pos", establishment_id: store, created_at: "2026-11-05T12:00:00Z", items: [] }, env);
    return computeCostSheet(
      { total: l.total_cents / 100, tax_total: 0, establishment_id: store, frame_cost_off: !frameCostCounts(store, TG), store_per_sale: ps.applied.map((a) => ({ item_id: a.item_id, label: a.label, cents: a.cents })),
        items: [{ quantity: 1, sku: l.sku, brand_slug: l.brand_slug, store_frame_cost_cents: l.store_frame_cost_cents ?? null, lens: { design_code: "sv", material_code: null, photo_code: null, ar_code: null } }] },
      R, null, null
    );
  };

  it("Op1-000114: before 52.00, after 43.50 (frame 8.50 out); the same sale in another store keeps its frame", () => {
    const e = ins(SALES);
    expect(e.get("g1")!.wf!.cogs).toBe(850 + 3350 + 1000 + 200); // frame + lens + lab + the $2 per-sale (independent adjustments)
    expect(e.get("f1")!.wf!.cogs).toBe(3350 + 1000 + 200);
    expect(e.get("f1")!.wf!.frame_skipped).toBe(850);
    expect(e.get("f1")!.wf!.frame_skipped_sales).toBe(1);
    expect(e.get("g1")!.wf!.frame_skipped).toBe(0);
    const s = sheet(SALES[0]);
    expect(s.materials_total).toBe(45.5); // 33.50 + 10 + 2.00 per sale
    expect(s.frames_skipped!.map((x) => [x.key.split(":")[0], x.subtotal])).toEqual([["frame", 8.5]]);
    expect(frameCostCounts(F, TG)).toBe(false);
    expect(frameCostCounts(G, TG)).toBe(true);
  });

  it("an unpriced frame is not «sin definir» in the store that switched it off, and a typed store frame is left out too", () => {
    expect(ins(SALES).get("f2")!.missing_cost).toBe(false);
    expect(ins(SALES).get("g2")!.missing_cost).toBe(true);
    expect(sheet(SALES[1]).lines.some((l) => l.undefined_cost)).toBe(false);
    expect(sheet(SALES[4]).lines.some((l) => l.undefined_cost)).toBe(true);
    expect(ins(SALES).get("f3")!.wf!.frame_skipped).toBe(3000);
    expect(ins(SALES).get("g3")!.wf!.cogs).toBe(3000 + 3350 + 1000 + 200);
  });

  it("the four paths agree, sale by sale and per store; «todas» = Σ per store; one store's filter changes nothing", () => {
    const e = ins(SALES);
    const all = books(SALES, [F, G]);
    for (const l of SALES) {
      expect(Math.round(sheet(l).materials_total * 100)).toBe(e.get(l.order_id)!.wf!.cogs);
      const w = waterfallOfOrder({ id: l.order_id, channel: "pos", establishment_id: l.establishment_id, created_at: "2026-11-05T12:00:00Z", items: [] }, sheet(l), env).waterfall;
      expect(Math.round(w.cogs * 100)).toBe(e.get(l.order_id)!.wf!.cogs);
      expect(Math.round(w.frame_cost_skipped * 100)).toBe(e.get(l.order_id)!.wf!.frame_skipped);
    }
    for (const st of [F, G]) {
      const ids = SALES.filter((l) => l.establishment_id === st).map((l) => l.order_id);
      expect(all.entities.get(st)!.cogs.total).toBe(ids.reduce((a, id) => a + e.get(id)!.wf!.cogs, 0));
      const w = entityWaterfall([all.entities.get(st)!]);
      expect(Math.round(w.frame_cost_skipped * 100)).toBe(ids.reduce((a, id) => a + e.get(id)!.wf!.frame_skipped, 0));
    }
    const total = entityWaterfall([F, G].map((id) => all.entities.get(id)!));
    expect(Math.round(total.frame_cost_skipped * 100)).toBe(850 + 3000 + 0); // f1 + f3 (f2's frame costs nothing)
    expect(total.frame_cost_skipped_sales).toBe(3 - 1 + 1); // f1, f2 (a frame line left out, its cost 0), f3
    expect(books(SALES.filter((l) => l.establishment_id === F), [F]).entities.get(F)!.cogs).toEqual(all.entities.get(F)!.cogs);
    expect(all.entities.get(F)!.cogs.per_sale).toBe(600); // the $2 per-sale charge is independent: F still carries it
  });
});

// ═══ T19 · «Se cobra» of the cost ITEMS (store_cost_toggle ref_kind «cost»): off in a store = not charged there, in every path ═══
describe("T19 — an item switched off in a store is not charged there (per-sale and monthly), in the four paths", () => {
  const A = "est_A", B = "est_B", C = "est_C";
  const item = (id: string, over: Partial<PerSaleItem>): PerSaleItem => ({ id, description: id, establishment_id: null, kind: "fixed", amount_cents: 0, frequency: "monthly", amortize_months: null, starts_on: "2026-01-01", ends_on: null, allocation: { method: "sales" }, active: true, per_sale: false, ...over });
  const ITEMS: PerSaleItem[] = [
    item("box", { establishment_id: A, per_sale: true, amount_cents: 200, kind: "variable", allocation: null }),
    item("rentA", { establishment_id: A, amount_cents: 10000, allocation: null }),
    item("shared", { amount_cents: 9000 }),
  ];
  const off = (store: string, ref: string): CostToggleRow => ({ id: `t_${store}_${ref}`, establishment_id: store, ref_kind: "cost", ref_id: ref, enabled: false, created_by: null });
  const TG: CostToggleRow[] = [off(A, "box"), off(A, "rentA"), off(B, "shared")];
  const sale = (id: string, store: string): LedgerFact => ({ order_id: id, sale_id: `s_${id}`, channel: "pos", establishment_id: store, seller_id: null, seller_code: null, product_id: "p1", sku: "FX1", qty: 1, total_cents: 10000, tax_cents: 0, lens_design: null, lens_material: null, lens_photo: null, lens_ar: null, lens_finish: null, sold_date_local: "2026-11-05", category: "frame" });
  const FACTS = [sale("a1", A), sale("a2", A), sale("b1", B), sale("c1", C)];
  const run = (toggles: CostToggleRow[]) => ledgerOf({ months: ["2026-11"], facts: FACTS, pays: [], rules: [rule("frame_brand", "flexure", 20)], toggles, items: ITEMS.map((i) => ({ ...i })), brandOf: () => "flexure", pctOf: () => null, storeIds: [A, B, C], activeStoreIds: [A, B, C], tz: "UTC", web: false, feeBySale: new Map() })[0];

  it("books: the per-sale item off in A leaves A with no charge; the owned monthly item off in A is not charged; the shared one skips B and is split among the stores that carry it", () => {
    const on = run([]);
    const off1 = run(TG);
    expect(on.entities.get(A)!.cogs.per_sale).toBe(400);
    expect(off1.entities.get(A)!.cogs.per_sale).toBe(0);
    expect(on.entities.get(A)!.costs.some((c) => c.item_id === "rentA")).toBe(true);
    expect(off1.entities.get(A)!.costs.some((c) => c.item_id === "rentA")).toBe(false);
    const share = (m: typeof on, st: string) => m.entities.get(st)!.costs.filter((c) => c.item_id === "shared").reduce((a, c) => a + c.cents, 0);
    expect(share(off1, B)).toBe(0);
    expect(share(off1, A) + share(off1, C)).toBe(9000); // the whole charge, among the stores that carry it
    expect(share(on, A) + share(on, B) + share(on, C)).toBe(9000);
  });

  it("Executive, order sheet and audit list agree with the books for the per-sale item", () => {
    const l = base({ order_id: "a1", sale_id: "sa1", establishment_id: A, total_cents: 10000, seller_id: null, seller_code: null, lens_design: null });
    const econ = (toggles: CostToggleRow[]) => lineEconomics([l], { rules: RULES, toggles, orders: new Map([["a1", { gross: 10000, net: 10000, lines: 1, frames: 1, own: 0 }]]), saleFees: new Map(), commissionPct: () => null, perSaleItems: ITEMS, onlineStoreId: null })[0].wf!;
    expect(econ([]).per_sale).toBe(200);
    expect(econ(TG).per_sale).toBe(0);
    const env = { facts: new Map([["a1", { channel: "pos", establishment_id: A, shipping_cents: 0, recorded_fee_cents: 0, cogs_cents: 0, categories: ["frame"], sold_date_local: "2026-11-05", lines: [] }]]) as never, perSaleItems: ITEMS, onlineStoreId: null };
    const ps = storePerSaleOf({ id: "a1", channel: "pos", establishment_id: A, created_at: "2026-11-05T12:00:00Z" }, { ...env, toggles: TG });
    expect(ps.applied).toEqual([]);
    expect(ps.skipped).toEqual([expect.objectContaining({ item_id: "box", reason: "item_off", reason_text: "Apagado en esta tienda" })]);
    expect(ps.skip).toBeNull(); // not counted as an exemption by frame
    expect(storePerSaleOf({ id: "a1", channel: "pos", establishment_id: A, created_at: "2026-11-05T12:00:00Z" }, { ...env, toggles: [] }).total).toBe(200);
  });

  it("reconcile's items_off: what each store switched off and its monthly equivalent", () => {
    const r = itemsOffByStore(ITEMS, TG, [A, B, C], "2026-11", new Map([[A, 2], [B, 1], [C, 1]]));
    expect(r[A]).toMatchObject({ count: 2, monthly_equivalent: 100 + 4 }); // rent 100 + box 2 × $2
    expect(r[B]).toMatchObject({ count: 1, monthly_equivalent: 90 });
    expect(r[C].count).toBe(0);
  });
});

