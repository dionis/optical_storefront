/**
 * The breakdown of the month's result (lib/pnl-breakdown.ts): adding the
 * stores' ledger figures keeps every part, so the breakdown adds up to the
 * cards. The full read is checked against /admin/store-costs/pnl in the QA run.
 */
import { addEntity, assembleBreakdown } from "../src/lib/pnl-breakdown";
import { bucketSum, ledgerOf, statementOf, type EntityMonth, type LedgerFact, type LedgerItem } from "../src/lib/financial-statement";
import type { CostRule } from "../src/lib/costing";
import { buildStoreMonthStatement, previousMonthOf } from "../src/lib/store-month-statement";
import { monthPnlOf } from "../src/lib/store-pnl";

const e = (over: Partial<EntityMonth>): EntityMonth => ({
  entity: "est_1", channel: "pos", net_sales: 0, sales_tax: 0, gross_sales: 0, sales_count: 0,
  cogs: { frames: 0, lenses: 0, treatments: 0, per_order: 0, per_sale: 0, total: 0 }, payment_fees: 0, commissions: 0, costs: [], ...over,
});

describe("pnl breakdown", () => {
  it("adds two stores part by part", () => {
    const a = e({ net_sales: 10000, sales_tax: 500, gross_sales: 10500, sales_count: 3, taxable_net_sales: 4000, cogs: { frames: 2000, lenses: 1000, treatments: 300, per_order: 100, per_sale: 0, total: 3400 }, payment_fees: 250, commissions: 700, costs: [{ item_id: "i1", bucket: "fixed", tax_category: "rent", per_sale: false, cents: 120000 }] });
    const b = e({ entity: "est_2", net_sales: 5000, sales_tax: 0, gross_sales: 5000, sales_count: 2, web_net_sales: 5000, shipping_income: 3000, cogs: { frames: 1000, lenses: 0, treatments: 0, per_order: 0, per_sale: 0, total: 1000 }, payment_fees: 150, commissions: 0, costs: [{ item_id: "i2", bucket: "shared", tax_category: "rent", per_sale: false, cents: 30000 }] });
    const s = addEntity(addEntity(null, a), b);
    expect(s).toMatchObject({ net_sales: 15000, sales_tax: 500, gross_sales: 15500, sales_count: 5, taxable_net_sales: 4000, shipping_income: 3000, web_net_sales: 5000, payment_fees: 400, commissions: 700 });
    expect(s.cogs).toEqual({ frames: 3000, lenses: 1000, treatments: 300, per_order: 100, per_sale: 0, total: 4400 });
    expect(s.costs.map((c) => c.item_id)).toEqual(["i1", "i2"]);
  });

  it("never changes the first entity it starts from", () => {
    const a = e({ net_sales: 100, costs: [{ item_id: "x", bucket: "variable", tax_category: "other", per_sale: true, cents: 5 }] });
    const s = addEntity(addEntity(null, a), e({ net_sales: 1 }));
    expect(a.net_sales).toBe(100);
    expect(a.costs).toHaveLength(1);
    expect(s.net_sales).toBe(101);
  });
});

/**
 * F5 · P1 — «Ver de dónde sale» of Resultado por tienda speaks the cascade. The breakdown (`assembleBreakdown`), the
 * result table (`monthPnlOf`, GET /admin/store-costs/pnl) and the Estado mensual are built from ONE ledger and must give
 * the same figures, to the cent, for every store and for the total.
 */
const A = "est_a";
const B = "est_b";
const rule = (kind: CostRule["kind"], match_key: string, amount: number, label = match_key): CostRule => ({ kind, match_key, label, amount, unit: "fixed", active: true, sort_order: 0 });
const pct = (match_key: string, amount: number, label: string): CostRule => ({ kind: "order_percent", match_key, label, amount, unit: "percent", active: true, sort_order: 0 });
const RULES: CostRule[] = [rule("frame_brand", "flexure", 20, "Montura Flexure"), rule("lens_design", "sv", 10, "Lente visión sencilla"), rule("order_fixed", "lab", 3, "Laboratorio"), pct("reserva_devoluciones", 3, "Reserva para devoluciones")];
const fact = (o: Partial<LedgerFact> & { order_id: string }): LedgerFact => ({
  channel: "pos", establishment_id: A, sale_id: o.order_id, seller_id: "u1", seller_code: "ANA", product_id: "p1", sku: "FX1", qty: 1, total_cents: 20000, tax_cents: 0,
  lens_design: "sv", lens_material: null, lens_photo: null, lens_ar: null, lens_finish: null, sold_date_local: "2026-11-05", category: "frame", ...o,
});
const FACTS: LedgerFact[] = [
  fact({ order_id: "o1", total_cents: 45000 }),
  fact({ order_id: "o2", total_cents: 32100, tax_cents: 2100, sold_date_local: "2026-11-12" }),
  fact({ order_id: "o3", establishment_id: B, total_cents: 61000, sold_date_local: "2026-11-20", seller_code: "LUC", seller_id: "u2" }),
];
type Item = LedgerItem & { description: string; vendor: string | null; category: string; tax_category: string | null };
let seq = 0;
const mk = (o: Partial<Item>): Item => ({ id: `cst_${++seq}`, establishment_id: A, kind: "fixed", amount_cents: 100000, frequency: "monthly", amortize_months: null, starts_on: "2026-01-01", ends_on: null, allocation: null, description: "Costo", vendor: null, category: "other", tax_category: null, active: true, per_sale: false, ...o });
const ITEMS = [
  mk({ description: "Alquiler", category: "rent", amount_cents: 250000 }),
  mk({ description: "Contador (compartido)", category: "accounting", establishment_id: null, amount_cents: 31000, allocation: { method: "sales" } as never }),
  mk({ description: "Limpieza", category: "supplies", kind: "variable", amount_cents: 5000 }),
];
const month = "2026-11";
const stores = [A, B];
const ledger = ledgerOf({ months: [previousMonthOf(month), month], facts: FACTS, pays: [{ establishment_id: A, fee_cents: 580, created_at: "2026-11-05T12:00:00Z" }], rules: RULES, toggles: [], items: ITEMS, brandOf: () => "flexure", pctOf: () => 4, storeIds: stores, activeStoreIds: stores, tz: "UTC", web: false, feeBySale: new Map([["o1", 580]]) });
const shownStores = stores.map((id) => ({ id, code: id.toUpperCase(), name: id, kind: "own" }));
const pnlMonth = monthPnlOf({ ledger, shownStores: shownStores as never, rules: RULES }, month);
const breakdown = (storeId: string | null, tillFees = 0) =>
  assembleBreakdown({ month, lm: ledger[1] as never, shownStores: storeId ? shownStores.filter((s) => s.id === storeId) : shownStores, storeId, methods: [], tillFees, costRows: ITEMS as never, tz: "UTC", now: new Date("2026-12-05T15:00:00Z") });
const c100 = (v: number | null | undefined) => Math.round((v ?? 0) * 100);

describe("F5 · P1 · el desglose habla la cascada", () => {
  it("total: la cascada del desglose es la de la tabla de Resultado por tienda, línea por línea", () => {
    const b = breakdown(null);
    expect(b.waterfall).toEqual(pnlMonth.total.waterfall);
    expect(b.waterfall.variable.percent_rules.length).toBeGreaterThan(0); // la reserva está en la cuenta
  });

  for (const store of stores) {
    it(`tienda ${store}: desglose = tabla = Estado mensual, al centavo`, () => {
      const b = breakdown(store);
      const pnl = pnlMonth.stores.find((x) => x.establishment_id === store)!;
      expect(b.waterfall).toEqual(pnl.waterfall);
      expect(b.stores.find((x) => x.id === store)!.waterfall).toEqual(pnl.waterfall);
      // El Estado mensual de la tienda, construido sobre el mismo libro.
      const doc = buildStoreMonthStatement({
        month, store: { id: store, code: store.toUpperCase(), name: store, kind: "own" }, cur: ledger[1].entities.get(store)!, prev: ledger[0].entities.get(store) ?? null, items: ITEMS, toggles: [], activeStoreIds: stores,
        weights: new Map([...ledger[1].entities.entries()].map(([id, e]) => [id, e.net_sales])), generatedAt: new Date("2026-12-05T15:00:00Z"), tz: "America/Chicago", currency: "USD", business: { name: "Óptica", legal_name: "Óptica LLC" },
        pnl: { net: c100(pnl.waterfall.net), net_sales_plus_shipping: c100(pnl.net_sales) + c100(pnl.shipping_income), cogs: c100(pnl.waterfall.cogs), variable: c100(pnl.waterfall.variable.total), manual: c100(pnl.variable_manual), contribution: c100(pnl.waterfall.contribution), fixed: c100(pnl.waterfall.fixed), fixed_items: c100(pnl.fixed) + c100(pnl.shared), result: c100(pnl.waterfall.result) },
      });
      expect(b.waterfall.net).toBe(doc.income.net.amount);
      expect(b.waterfall.cogs).toBe(doc.cogs.total.amount);
      expect(b.waterfall.contribution).toBe(doc.contribution.amount);
      expect(b.waterfall.result).toBe(doc.result.amount);
      expect(b.totals.break_even).toBe(doc.break_even.sales);
    });
  }

  it("los totales viejos ya son los de la cascada (reserva incluida); lo que no tiene la cascada no se movió", () => {
    const b = breakdown(null);
    const wf = b.waterfall;
    expect(b.totals.contribution).toBe(wf.contribution);
    expect(b.totals.result).toBe(wf.result);
    expect(b.totals.variable_total).toBe(wf.variable.total);
    expect(b.totals.cogs).toBe(wf.cogs);
    expect(b.totals.payment_fees).toBe(wf.variable.payment_fee);
    expect(b.totals.commissions).toBe(wf.variable.seller_commission);
    expect(b.totals.fixed_total).toBe(wf.fixed);
    expect(wf.variable.percent_rules.reduce((a, r) => a + c100(r.amount), 0)).toBeGreaterThan(0);
    // Con la reserva: contribución = ganancia bruta − comisión − cobro − reserva − manuales.
    const rules = wf.variable.percent_rules.reduce((a, r) => a + c100(r.amount), 0);
    expect(c100(wf.contribution)).toBe(c100(wf.gross_profit) - c100(wf.variable.seller_commission) - c100(wf.variable.payment_fee) - rules - c100(wf.variable.manual));
  });

  it("las partes de cada línea suman a su línea de la cascada (o la diferencia viene como «ajuste» explícito)", () => {
    const b = breakdown(null);
    const wf = b.waterfall;
    const parts = b.cogs.frames + b.cogs.lenses + b.cogs.treatments + b.cogs.per_order + b.cogs.per_sale;
    expect(c100(parts) + c100(b.cogs.adjust)).toBe(c100(wf.cogs));
    expect(b.cogs.total).toBe(wf.cogs);
    expect(c100(b.fees.web) + c100(b.fees.adjust)).toBe(c100(wf.variable.payment_fee)); // sin cobros de caja en este caso
    expect(c100(b.commissions.sellers.reduce((a, x) => a + x.commission, 0)) + c100(b.commissions.adjust)).toBe(c100(wf.variable.seller_commission));
    // Ingreso neto → ganancia bruta → margen → resultado: la escalera cierra.
    expect(c100(wf.net)).toBe(c100(wf.gross) - c100(wf.tax));
    expect(c100(wf.gross_profit)).toBe(c100(wf.net) - c100(wf.cogs));
    expect(c100(wf.result)).toBe(c100(wf.contribution) - c100(wf.fixed));
    // Los gastos fijos del libro (propios + compartidos) son los de la cascada.
    const fixedItems = b.items.filter((i) => i.bucket !== "variable").reduce((a, i) => a + c100(i.charged), 0);
    expect(fixedItems).toBe(c100(wf.fixed));
    const manual = b.items.filter((i) => i.bucket === "variable").reduce((a, i) => a + c100(i.charged), 0);
    expect(manual).toBe(c100(wf.variable.manual));
    expect(bucketSum(ledger[1].entities.get(A)!, "variable")).toBe(manual);
  });

  it("el desglose del punto de equilibrio es el del Estado financiero", () => {
    const ents = stores.map((id) => ledger[1].entities.get(id)!);
    expect(c100(breakdown(null).totals.break_even)).toBe(statementOf(ents).memo.break_even);
  });

  it("sin ventas ni gastos: todo cero, sin reventar", () => {
    const empty = assembleBreakdown({ month, lm: { entities: new Map(), sellers: [] }, shownStores, storeId: null, methods: [], tillFees: 0, costRows: [], tz: "UTC", now: new Date("2026-12-05T15:00:00Z") });
    expect(empty.waterfall.net).toBe(0);
    expect(empty.waterfall.result).toBe(0);
    expect(empty.totals.break_even).toBeNull();
  });
});
