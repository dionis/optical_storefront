import type { CostRule } from "../src/lib/costing";
import { ledgerOf, percentRulesCents, statementOf, bucketSum, type LedgerFact, type LedgerItem } from "../src/lib/financial-statement";
import { buildStoreMonthStatement, previousMonthOf, type StoreMonthStatement } from "../src/lib/store-month-statement";
import { monthPnlOf } from "../src/lib/store-pnl";
import { breakEvenCents, computePnl } from "../src/lib/store-costs";

/**
 * F3 · FC-3 — ONE break-even point for the whole panel.
 *
 * The three places that show it (Resultado por tienda = `computePnl` / `monthPnlOf`, the financial statement's
 * `memo.break_even`, and the Estado mensual de la tienda `break_even.sales`) all call `breakEvenCents`
 * (store-costs.ts): fixed costs ÷ the UNROUNDED contribution margin of the cascade. This file pins that
 *   1. the three screens answer the same number, to the cent, over the same ledger (several stores and fixed costs);
 *   2. the shared function gives, case by case, exactly what the three inline copies gave BEFORE the unification
 *      (the table of `LEGACY` below) — so unifying did not move any number the tests knew about;
 *   3. the edge cases: no income, no margin, negative margin, shipping income inside the revenue.
 */

// ── 1. Same ledger, three screens ───────────────────────────────────────────
const A = "est_a";
const B = "est_b";
const rule = (kind: CostRule["kind"], match_key: string, amount: number, label = match_key): CostRule => ({ kind, match_key, label, amount, unit: "fixed", active: true, sort_order: 0 });
const pct = (match_key: string, amount: number, label: string): CostRule => ({ kind: "order_percent", match_key, label, amount, unit: "percent", active: true, sort_order: 0 });
const RULES: CostRule[] = [rule("frame_brand", "flexure", 20, "Montura Flexure"), rule("lens_design", "sv", 10, "Lente visión sencilla"), rule("order_fixed", "lab", 3, "Laboratorio"), pct("reserva_devoluciones", 2, "Reserva para devoluciones")];
const fact = (o: Partial<LedgerFact> & { order_id: string }): LedgerFact => ({
  channel: "pos", establishment_id: A, sale_id: o.order_id, seller_id: null, seller_code: null, product_id: "p1", sku: "FX1", qty: 1, total_cents: 20000, tax_cents: 0,
  lens_design: "sv", lens_material: null, lens_photo: null, lens_ar: null, lens_finish: null, sold_date_local: "2026-11-05", category: "frame", ...o,
});
const FACTS: LedgerFact[] = [
  fact({ order_id: "o1", total_cents: 45000 }),
  fact({ order_id: "o2", total_cents: 32100, tax_cents: 2100, sold_date_local: "2026-11-12" }),
  fact({ order_id: "o3", establishment_id: B, total_cents: 61000, sold_date_local: "2026-11-20" }),
];
type Item = LedgerItem & { description: string; vendor: string | null; category: string; tax_category: string | null };
let seq = 0;
const mk = (o: Partial<Item>): Item => ({
  id: `cst_${++seq}`, establishment_id: A, kind: "fixed", amount_cents: 100000, frequency: "monthly", amortize_months: null, starts_on: "2026-01-01", ends_on: null, allocation: null,
  description: "Costo", vendor: null, category: "other", tax_category: null, active: true, per_sale: false, ...o,
});
const ITEMS = [
  mk({ description: "Alquiler", category: "rent", amount_cents: 250000 }),
  mk({ description: "Contador (compartido)", category: "accounting", establishment_id: null, amount_cents: 31000, allocation: { method: "sales" } as never }),
  mk({ description: "Limpieza", category: "supplies", kind: "variable", amount_cents: 5000 }),
];
const c100 = (v: number | null | undefined) => Math.round((v ?? 0) * 100);

const month = "2026-11";
const stores = [A, B];
const ledger = ledgerOf({ months: [previousMonthOf(month), month], facts: FACTS, pays: [{ establishment_id: A, fee_cents: 580, created_at: "2026-11-05T12:00:00Z" }], rules: RULES, toggles: [], items: ITEMS, brandOf: () => "flexure", pctOf: () => null, storeIds: stores, activeStoreIds: stores, tz: "UTC", web: false, feeBySale: new Map([["o1", 580]]) });
const rows = stores.map((id) => ({ id, code: id.toUpperCase(), name: id, kind: "own" })) as never;
const pnlMonth = monthPnlOf({ ledger, shownStores: rows, rules: RULES }, month);

const statementDoc = (store: string): StoreMonthStatement => {
  const pnl = pnlMonth.stores.find((s) => s.establishment_id === store)!;
  return buildStoreMonthStatement({
    month, store: { id: store, code: store.toUpperCase(), name: store, kind: "own" }, cur: ledger[1].entities.get(store)!, prev: ledger[0].entities.get(store) ?? null, items: ITEMS, toggles: [], activeStoreIds: stores,
    weights: new Map([...ledger[1].entities.entries()].map(([id, e]) => [id, e.net_sales])), generatedAt: new Date("2026-12-05T15:00:00Z"), tz: "America/Chicago", currency: "USD", business: { name: "Óptica", legal_name: "Óptica LLC" },
    pnl: { net: c100(pnl.waterfall.net), net_sales_plus_shipping: c100(pnl.net_sales) + c100(pnl.shipping_income), cogs: c100(pnl.waterfall.cogs), variable: c100(pnl.waterfall.variable.total), manual: c100(pnl.variable_manual), contribution: c100(pnl.waterfall.contribution), fixed: c100(pnl.waterfall.fixed), fixed_items: c100(pnl.fixed) + c100(pnl.shared), result: c100(pnl.waterfall.result) },
  });
};

describe("FC-3 · one break-even, three screens", () => {
  for (const store of stores) {
    it(`store ${store}: Resultado por tienda = financial statement = Estado mensual, to the cent`, () => {
      const pnl = pnlMonth.stores.find((s) => s.establishment_id === store)!;
      const ent = ledger[1].entities.get(store)!;
      const st = statementOf([ent]);
      const doc = statementDoc(store);
      expect(pnl.break_even).not.toBeNull();
      // Resultado por tienda (dollars) · estado financiero (cents) · estado mensual (dollars)
      expect(c100(pnl.break_even)).toBe(st.memo.break_even);
      expect(c100(doc.break_even.sales)).toBe(st.memo.break_even);
      expect(doc.break_even.sales).toBe(pnl.break_even);
    });
  }

  it("the total row (all stores) matches the statement of all the stores", () => {
    const ents = stores.map((id) => ledger[1].entities.get(id)!);
    expect(c100(pnlMonth.total.break_even)).toBe(statementOf(ents).memo.break_even);
  });

  it("is the cascade's: fixed costs ÷ (contribution ÷ revenue), unrounded — and that contribution already counts the percentage rules (F21)", () => {
    const ent = ledger[1].entities.get(A)!;
    const st = statementOf([ent]);
    const revenue = st.revenue.total;
    const fixed = bucketSum(ent, "fixed") + bucketSum(ent, "shared");
    const rules = percentRulesCents([ent]);
    expect(rules).toBeGreaterThan(0); // the fixture has the «Reserva para devoluciones» rule
    expect(st.memo.break_even).toBe(Math.round(fixed / (st.memo.contribution / revenue)));
    // and that contribution is the waterfall's (T18 line 7), the one the Estado mensual is built on; before the rules it has its own name
    const wf = pnlMonth.stores.find((s) => s.establishment_id === A)!.waterfall;
    expect(c100(wf.contribution)).toBe(st.memo.contribution);
    expect(st.memo.contribution_before_rules).toBe(st.memo.contribution + rules);
  });

  it("BEFORE → AFTER on this ledger (F21): the percentage rules now count in the contribution and the result as well as in the break-even; the fixed costs do not move", () => {
    for (const store of stores) {
      const ent = ledger[1].entities.get(store)!;
      const rules = percentRulesCents([ent]);
      const base = { net_sales: ent.net_sales, shipping_income: ent.shipping_income ?? 0, cogs: ent.cogs.total, payment_fees: ent.payment_fees, commissions: ent.commissions, variable_manual: bucketSum(ent, "variable"), fixed: bucketSum(ent, "fixed"), shared: bucketSum(ent, "shared") };
      const before = computePnl(base); // what the screens received before F21 (no rule in the margin)
      const after = computePnl({ ...base, percent_rules: rules });
      expect(rules).toBeGreaterThan(0);
      expect(after.contribution).toBe(before.contribution - rules);
      expect(after.result).toBe(before.result - rules);
      expect(after.variable_total).toBe(before.variable_total + rules);
      expect(after.contribution_before_rules).toBe(before.contribution);
      expect(after.result_before_rules).toBe(before.result);
      expect(after.fixed_total).toBe(before.fixed_total);
      expect(after.break_even).toBeGreaterThan(before.break_even as number);
      // the break-even is the same function over the figures the screen now shows
      expect(after.break_even).toBe(breakEvenCents(after.fixed_total, after.contribution, after.net_sales + after.shipping_income));
      // without any percentage rule nothing moves at all
      expect(computePnl({ ...base, percent_rules: 0 })).toEqual(expect.objectContaining({ contribution: before.contribution, result: before.result, break_even: before.break_even }));
    }
  });
});

// ── 2. Before / after on fixed cases ───────────────────────────────────────
/** The three inline copies that existed before F3, kept here only to prove nothing moved. */
const LEGACY = {
  computePnl: (fixed: number, contribution: number, income: number) => { const f = income > 0 ? contribution / income : null; return f && f > 0 ? Math.round(fixed / f) : null; },
  statementOf: (fixed: number, contribution: number, revenue: number) => { const cm = revenue > 0 ? contribution / revenue : null; return cm && cm > 0 ? Math.round(fixed / cm) : null; },
  monthStatement: (fixed: number, contribution: number, net: number) => { const cm = net > 0 ? contribution / net : null; return cm && cm > 0 ? Math.round(fixed / cm) : null; },
};
const CASES: Array<[string, number, number, number]> = [
  // name, fixed, contribution, revenue (cents)
  ["HU-96 example (document: ≈ 5,912 dollars)", 321000, 458800, 845000],
  ["Resultado por tienda fixture (accounting-reconciliation)", 150000, 26543, 37000],
  ["thin margin", 800000, 1234, 99999],
  ["round margin 50 %", 100000, 50000, 100000],
  ["contribution = fixed", 54300, 54300, 100000],
  ["with delivery income inside the revenue", 290000, 61234, 123456],
];

describe("FC-3 · before / after (cents)", () => {
  it.each(CASES)("%s", (_name, fixed, contribution, revenue) => {
    const now = breakEvenCents(fixed, contribution, revenue);
    expect(now).toBe(LEGACY.computePnl(fixed, contribution, revenue));
    expect(now).toBe(LEGACY.statementOf(fixed, contribution, revenue));
    expect(now).toBe(LEGACY.monthStatement(fixed, contribution, revenue));
    // and computePnl hands the same number to «Resultado por tienda»
    const p = computePnl({ net_sales: revenue, cogs: revenue - contribution, payment_fees: 0, commissions: 0, variable_manual: 0, fixed, shared: 0 });
    expect(p.break_even).toBe(now);
  });

  it("the document's example: 3,210 ÷ 54.3 % ≈ 5,912 dollars", () => {
    expect(Math.round((breakEvenCents(321000, 458800, 845000) ?? 0) / 100)).toBe(5912);
  });

  it("delivery income counts in the revenue the margin is a share of", () => {
    const p = computePnl({ net_sales: 100000, shipping_income: 23456, cogs: 40000, payment_fees: 0, commissions: 0, variable_manual: 0, fixed: 290000, shared: 0 });
    expect(p.break_even).toBe(breakEvenCents(290000, 123456 - 40000, 123456));
  });
});

describe("FC-3 · edge cases", () => {
  it("null without income, without margin or with a negative margin", () => {
    expect(breakEvenCents(1000, 0, 0)).toBeNull();
    expect(breakEvenCents(1000, 0, 5000)).toBeNull();
    expect(breakEvenCents(1000, -200, 5000)).toBeNull();
    expect(breakEvenCents(1000, 100, -5)).toBeNull();
  });
  it("zero fixed costs: zero sales are enough", () => {
    expect(breakEvenCents(0, 300, 1000)).toBe(0);
  });
});
