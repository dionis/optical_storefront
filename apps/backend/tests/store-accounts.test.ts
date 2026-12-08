import type { CostRule } from "../src/lib/costing";
import { ledgerOf, type LedgerFact, type LedgerItem, type LoadedLedger } from "../src/lib/financial-statement";
import { accountDetailOf, accountsOfPeriod, CHART, type AccountsDoc } from "../src/lib/store-accounts";
import { statementOfPeriod } from "../src/lib/store-month-statement";
import { periodFromLedger, shiftMonth, spanOf, sumEntities } from "../src/lib/store-period";
import { isAllowedForRestrictedRole } from "../src/lib/staff-roles";

/**
 * T21 · «por partida»: the fixed chart of accounts over a store or the whole chain, a month or a range. Every figure is the
 * statement's own, so these tests pin the identities: consolidated = Σ stores, range = Σ months, Σ accounts = the section's
 * total of the statement, detail = account, a shared item once.
 */
const A = "est_a";
const B = "est_b";
const rule = (kind: CostRule["kind"], match_key: string, amount: number, label = match_key): CostRule => ({ kind, match_key, label, amount, unit: "fixed", active: true, sort_order: 0 });
const RULES: CostRule[] = [rule("frame_brand", "flexure", 20, "Montura Flexure"), rule("lens_design", "sv", 10, "Lente visión sencilla"), rule("order_fixed", "lab", 3, "Laboratorio"), { kind: "order_percent", match_key: "reserva", label: "Reserva", amount: 2, unit: "percent", active: true, sort_order: 0 }];
const fact = (o: Partial<LedgerFact> & { order_id: string }): LedgerFact => ({
  channel: "pos", establishment_id: A, sale_id: o.order_id, seller_id: null, seller_code: null, product_id: "p1", sku: "FX1", qty: 1, total_cents: 20000, tax_cents: 0,
  lens_design: "sv", lens_material: null, lens_photo: null, lens_ar: null, lens_finish: null, sold_date_local: "2026-11-05", category: "frame", ...o,
});
const FACTS: LedgerFact[] = [
  fact({ order_id: "a1" }), fact({ order_id: "a2", sold_date_local: "2026-10-12", total_cents: 30000 }), fact({ order_id: "a3", sold_date_local: "2026-09-03", total_cents: 15000 }),
  fact({ order_id: "b1", establishment_id: B, sold_date_local: "2026-11-09", total_cents: 50000 }), fact({ order_id: "b2", establishment_id: B, sold_date_local: "2026-10-21", total_cents: 10000 }),
  fact({ order_id: "p1", sold_date_local: "2026-08-14", total_cents: 9000 }),
];
type Item = LedgerItem & { description: string; vendor: string | null; category: string; tax_category: string | null };
let seq = 0;
const mk = (o: Partial<Item>): Item => ({ id: `cst_${++seq}`, establishment_id: A, kind: "fixed", amount_cents: 100000, frequency: "monthly", amortize_months: null, starts_on: "2026-01-01", ends_on: null, allocation: null, description: "Costo", vendor: null, category: "other", tax_category: null, active: true, per_sale: false, ...o });
const ITEMS: Item[] = [
  mk({ description: "Renta A", category: "rent", amount_cents: 250000 }),
  mk({ description: "Renta B", category: "rent", establishment_id: B, amount_cents: 180000 }),
  mk({ description: "Seguro", category: "insurance", frequency: "annual", amount_cents: 195600, starts_on: "2026-03-10" }),
  mk({ description: "Contador", category: "accounting", establishment_id: null, frequency: "annual", amount_cents: 120000, allocation: { method: "percent", shares: { [A]: 60, [B]: 40 } } }),
  mk({ description: "Publicidad", kind: "variable", category: "other", amount_cents: 7000 }),
];
const STORES = [A, B];
const rows = STORES.map((id) => ({ id, code: id.toUpperCase(), name: id, kind: "own" }));

const loadedOf = (months: string[]): LoadedLedger => {
  const ledger = ledgerOf({ months, facts: FACTS, pays: [], rules: RULES, toggles: [], items: ITEMS, brandOf: () => "flexure", pctOf: () => null, storeIds: STORES, activeStoreIds: STORES, tz: "UTC", web: false, feeBySale: new Map([["a1", 580]]), collectOrders: true });
  return { ledger, shownStores: rows, stores: rows, rules: RULES, items: ITEMS, toggles: [], activeStoreIds: STORES, netByMonthStore: new Map(ledger.map((l) => [l.month, new Map([...l.entities].map(([id, e]) => [id, e.net_sales]))])) } as unknown as LoadedLedger;
};
const periodOf = (store: string, from: string, to: string) => {
  const span = spanOf({ store, from, to, scopeIds: null });
  return periodFromLedger(loadedOf([...span.prevMonths, ...span.months]), span);
};
const docOf = (store: string, from: string, to = from) => {
  const P = periodOf(store, from, to);
  const statement = statementOfPeriod(P);
  return { P, statement, acc: accountsOfPeriod(P, statement) };
};
const amounts = (acc: AccountsDoc) => Object.fromEntries(acc.accounts.map((a) => [a.code, Math.round(a.accrued * 100)]));
const cash = (acc: AccountsDoc) => Object.fromEntries(acc.accounts.map((a) => [a.code, a.cash_due == null ? null : Math.round(a.cash_due * 100)]));

describe("T21 · chart of accounts", () => {
  it("the chart is fixed: unique codes in the 4xxx / 5xxx / 6xxx / 7xxx families", () => {
    const codes = CHART.map((a) => a.code);
    expect(new Set(codes).size).toBe(codes.length);
    expect(CHART.filter((a) => a.section === "income").every((a) => a.code === 4100)).toBe(true);
    expect(CHART.filter((a) => a.section === "cogs").every((a) => a.code >= 5100 && a.code <= 5900)).toBe(true);
    expect(CHART.filter((a) => a.section === "variable").every((a) => a.code >= 6100 && a.code <= 6900)).toBe(true);
    expect(CHART.filter((a) => a.section === "fixed").every((a) => a.code >= 7100 && a.code <= 7900)).toBe(true);
  });
  it("the accounts are open to «Ver costos» and closed without it", () => {
    for (const path of ["/admin/store-costs/accounts", "/admin/store-costs/accounts/7100"]) {
      expect(isAllowedForRestrictedRole("GET", path, ["costs.view"])).toBe(true);
      expect(isAllowedForRestrictedRole("GET", path, ["pos.sell"])).toBe(false);
    }
  });
});

describe("T21 · consolidated, range, sections, detail", () => {
  it("consolidated = the sum of the stores, account by account, to the cent (a month)", () => {
    const all = docOf("all", "2026-11");
    const a = docOf(A, "2026-11");
    const b = docOf(B, "2026-11");
    const mine = amounts(all.acc);
    for (const code of Object.keys(mine)) expect(mine[Number(code)]).toBe(amounts(a.acc)[Number(code)] + amounts(b.acc)[Number(code)]);
    expect(all.acc.totals.net_sales).toBeCloseTo(a.acc.totals.net_sales + b.acc.totals.net_sales, 2);
    expect(all.acc.totals.result).toBeCloseTo(a.acc.totals.result + b.acc.totals.result, 2);
    expect(all.acc.meta.scope.consolidated).toBe(true);
    // the cash due adds up too
    const ca = cash(a.acc), cb = cash(b.acc), cc = cash(all.acc);
    for (const code of Object.keys(cc)) if (cc[Number(code)] != null) expect(cc[Number(code)]).toBe((ca[Number(code)] ?? 0) + (cb[Number(code)] ?? 0));
  });

  it("the sections add up to the statement's totals and the chain's statement still reconciles with the pnl", () => {
    for (const store of ["all", A, B]) {
      const { acc, statement } = docOf(store, "2026-09", "2026-11");
      expect(acc.checks.filter((c) => c.diff !== 0)).toEqual([]);
      expect(acc.ok_reconciles).toBe(true);
      expect(acc.totals.cogs).toBe(statement.cogs.total.amount);
      expect(acc.totals.fixed).toBe(statement.fixed.total.amount);
      expect(acc.totals.variable).toBe(statement.variable.total.amount);
      expect(acc.totals.total_cost).toBe(statement.total_cost.amount);
      expect(statement.reconciliation.differences).toEqual([]);
      expect(statement.ok_reconciles).toBe(true);
    }
  });

  it("a range is the sum of its months (accounts, by_month and the statement)", () => {
    const range = docOf("all", "2026-09", "2026-11");
    const months = ["2026-09", "2026-10", "2026-11"].map((m) => docOf("all", m).acc);
    for (const code of Object.keys(amounts(range.acc))) {
      const c = Number(code);
      expect(amounts(range.acc)[c]).toBe(months.reduce((s, m) => s + amounts(m)[c], 0));
      const row = range.acc.accounts.find((a) => a.code === c)!;
      expect(row.by_month.map((x) => Math.round(x.accrued * 100))).toEqual(months.map((m) => amounts(m)[c]));
      expect(row.by_store.reduce((s, x) => s + Math.round(x.accrued * 100), 0)).toBe(amounts(range.acc)[c]);
    }
    expect(range.acc.accounts.find((a) => a.key === "fixed:rent")!.count).toEqual({ kind: "items", n: 2 }); // distinct items, not item × store × month
    expect(range.acc.meta.scope.months).toBe(3);
    expect(range.acc.meta.scope.previous).toEqual({ from: "2026-06", to: "2026-08" });
    // the previous period (Jun-Aug) is the statement's «anterior»: the August sale shows as the previous net sales
    expect(range.acc.accounts.find((a) => a.code === 4100)!.previous.accrued).toBe(90);
  });

  it("a shared item is charged once to the chain: the accountant ($1,200 a year, 60/40) is 100 a month, not 200", () => {
    const all = docOf("all", "2026-11").acc;
    const a = docOf(A, "2026-11").acc;
    const b = docOf(B, "2026-11").acc;
    const acct = (acc: AccountsDoc) => acc.accounts.find((x) => x.key === "fixed:accounting")!;
    expect(acct(all).accrued).toBe(100);
    expect(acct(a).accrued).toBe(60);
    expect(acct(b).accrued).toBe(40);
    // cash: the annual is paid whole in its anniversary month only (starts 2026-01-01 → January), nothing in November
    expect(acct(all).cash_due).toBe(0);
    expect(docOf("all", "2026-01").acc.accounts.find((x) => x.key === "fixed:accounting")!.cash_due).toBe(1200);
  });

  it("the detail of every account adds up to the account, to the cent", () => {
    const { P, statement, acc } = docOf("all", "2026-09", "2026-11");
    for (const a of acc.accounts) {
      const det = accountDetailOf(P, statement, a.code, 1, 2);
      expect(det.account.accrued).toBe(a.accrued);
      expect(det.detail_reconciles).toBe(true);
      expect(Math.round(det.detail_sum * 100)).toBe(Math.round(a.accrued * 100));
      if (det.sales) {
        expect(det.sales.rows.length).toBeLessThanOrEqual(2);
        expect(det.sales_reconciles).toBe(true);
      }
    }
    const rent = accountDetailOf(P, statement, acc.accounts.find((a) => a.key === "fixed:rent")!.code);
    expect(rent.items.map((i) => i.description).sort()).toEqual(["Renta A", "Renta B"]);
    expect(rent.items.find((i) => i.description === "Renta A")!.accrued).toBe(7500);
    expect(rent.items.find((i) => i.description === "Renta A")!.cash_due).toBe(7500);
  });

  it("sales detail is paginated and each row names its order", () => {
    const { P, statement } = docOf("all", "2026-09", "2026-11");
    const p1 = accountDetailOf(P, statement, 4100, 1, 2);
    const p2 = accountDetailOf(P, statement, 4100, 2, 2);
    expect(p1.sales!.total_rows).toBe(5);
    expect(p1.sales!.rows.map((r) => r.order_id)).not.toEqual(p2.sales!.rows.map((r) => r.order_id));
    expect(p1.sales!.sum).toBe(1250);
  });

  it("a store the person cannot see is refused, and a range over 12 months too", () => {
    expect(() => spanOf({ store: "est_x", from: "2026-11", to: "2026-11", scopeIds: [A] })).toThrow();
    expect(() => spanOf({ store: "all", from: "2025-01", to: "2026-11", scopeIds: null })).toThrow();
    expect(() => spanOf({ store: "all", from: "2026-11", to: "2026-10", scopeIds: null })).toThrow();
  });

  it("sumEntities of nothing is an empty entity and shifting months crosses the year", () => {
    expect(sumEntities([]).net_sales).toBe(0);
    expect(shiftMonth("2026-01", -3)).toBe("2025-10");
  });
});
