/*
 * ── Guía en español (FD · 6-dic-2026) ──
 * Qué es: el resultado mensual de cada tienda (HU-96), las comisiones de vendedores (HU-34) y la liquidación con tiendas de familia, socios o
 *   consignación (HU-33). Solo ventas de caja; la web tiene sus hojas de costos en Rentabilidad.
 * Reglas: ventas netas = totales de sale_fact menos impuesto; el resultado sigue la cascada única (finance-waterfall.ts) y su cuenta
 *   debe cuadrar con el Estado mensual (store-month-statement.ts) y con /admin/finance/reconcile, al centavo.
 * Pantalla: «Resultado por tienda» (StoreCosts.jsx; GET /admin/store-costs/pnl). Prueba: tests/accounting-reconciliation.test.ts.
 */
import type { MedusaContainer } from "@medusajs/framework/types";
import { entityWaterfall, loadLedger, pnlInputOf, sumEntities, type EntityMonth, type LedgerMonth, type LoadedLedger } from "./financial-statement";
import { frameCostsLoaded } from "./frame-cost";
import { lensCellCostsKnown } from "./lens-cost";
import { costSourcesMissing } from "./sales-insights";
import type { Waterfall } from "./finance-waterfall";
import { computePnl, type Pnl } from "./store-costs";

/**
 * The monthly result of each store (HU-96) and what goes with it: seller
 * commissions (HU-34) and the settlement with family, partner or consignment
 * stores (HU-33). Till sales only; the web has its own cost sheets in Costs.
 *
 *  net sales      sale_fact totals minus sales tax
 *  delivery       what the web's customers paid for delivery (the online
 *                 store only): income next to the sales
 *  cost of goods  the owner's cost rules (Costs tab: frame by brand, lens
 *                 design/material/treatments), "material" lines only
 *  payment fees   the fee recorded with each payment at the time
 *  commissions    each seller's net sales × their commission % (profile,
 *                 seller record, then the default — lib/commission-pct.ts)
 *  costs          the store's fixed and variable items of the month, plus
 *                 its share of the shared ones, plus the per-sale items ×
 *                 its sales (always variable); inactive items out
 *
 * Since 7-nov-2026 the arithmetic lives in lib/financial-statement.ts
 * (`ledgerOf`), which the financial statement reads too: the store result and
 * the statement's column of the store are one computation. This file keeps
 * its API (`monthPnl`, and the pure helpers re-exported below).
 */

export { commissionsOf, sumFeesByStore, type CommissionFactLike, type FeeRowLike, type SellerCommission } from "./financial-statement";

export interface StorePnl extends Pnl {
  establishment_id: string;
  code: string;
  name: string;
  kind: string;
  sales_count: number;
  /**
   * The single account of the store's month (T18): cost = materials with the owner's manual material cost; fee by sale; percentage rules and manual costs
   * counted. F21: since 14-dic-2026 `contribution`, `contribution_pct`, `variable_total`, `result`, `payment_fees` and `cogs` ABOVE are this very account
   * (they used to leave out the percentage rules, the manual material cost and read fees by payment date).
   */
  waterfall: Waterfall;
  settlement: { pct: number; store_share: number; owner_share: number } | null;
}

export interface MonthPnl {
  /** The month, or the LAST month of the span (see `period`). */
  month: string;
  /** F21: the span the figures cover (a single month: from = to = month). Absent in answers of servers older than F21. */
  period: { from: string; to: string; months: string[] };
  stores: StorePnl[];
  total: Pnl & { waterfall: Waterfall };
  /** F21: the total month by month (their sum = `total`, to the cent). One row for a single month. */
  by_month: Array<{ month: string; waterfall: Waterfall; break_even: number | null; sales_count: number }>;
  sellers: Array<{ seller_id: string | null; seller_code: string | null; net_sales: number; pct: number | null; commission: number }>;
  cost_rules_missing: boolean;
  /**
   * What each cost item charged each store in the span, in dollars, by item id:
   * the split of a shared item, a per-sale item × that store's sales. It is the
   * ledger's own arithmetic, so «Reglas y comisiones» can show who pays what
   * without redoing it in the browser.
   */
  item_charges: Record<string, Array<{ establishment_id: string; amount: number }>>;
}

/** The charges of a ledger month by cost item (cents → dollars). Pure. */
export function itemChargesOf(entities: ReadonlyMap<string, { costs: ReadonlyArray<{ item_id: string; cents: number }>; per_sale_items?: Record<string, number> }>, storeOrder: readonly string[]): MonthPnl["item_charges"] {
  const out: MonthPnl["item_charges"] = {};
  for (const store of storeOrder) {
    const e = entities.get(store);
    if (!e) continue;
    // T19: the per-sale items are charged sale by sale (cost of goods); the sum is what each store paid for them this month.
    const charges = [...e.costs, ...Object.entries(e.per_sale_items ?? {}).map(([item_id, cents]) => ({ item_id, cents }))];
    for (const c of charges) {
      if (!c.cents) continue;
      const list = (out[c.item_id] ??= []);
      const same = list.find((x) => x.establishment_id === store);
      if (same) same.amount = Math.round(same.amount * 100 + c.cents) / 100;
      else list.push({ establishment_id: store, amount: c.cents / 100 });
    }
  }
  return out;
}

export async function monthPnl(container: MedusaContainer, month: string, storeIds: string[] | null): Promise<MonthPnl> {
  return spanPnl(container, [month], storeIds);
}

/** The result of a span of months (F21: ONE ledger load for all of them), the stores in view. */
export async function spanPnl(container: MedusaContainer, months: string[], storeIds: string[] | null): Promise<MonthPnl> {
  return spanPnlOf(await loadLedger(container, months, storeIds), months);
}

/** The result of one month from an already loaded ledger. Pure: no I/O. */
export function monthPnlOf(loaded: Pick<LoadedLedger, "ledger" | "shownStores" | "rules">, month: string): MonthPnl {
  return spanPnlOf(loaded, [loaded.ledger.some((l) => l.month === month) ? month : loaded.ledger[0].month]);
}

/**
 * The result of a span of months from an already loaded ledger (T21: the monthly store statement loads two months once and reads
 * its reconciliation from THIS function, the very one `/admin/store-costs/pnl` runs). Pure: no I/O.
 *
 * F21: every store's figures, the total and each month are `computePnl` over `pnlInputOf` — the CASCADE's parts of the entity-months —
 * so the P&L, the cascade, the statement and the breakdown are one account. A span is the sum of its entity-months (cents added, never
 * averaged): the break-even of a span is `breakEvenCents(Σ fixed, Σ contribution, Σ income)`.
 */
export function spanPnlOf(loaded: Pick<LoadedLedger, "ledger" | "shownStores" | "rules">, months: string[]): MonthPnl {
  const { ledger, shownStores, rules } = loaded;
  const lms = months.map((m) => ledger.find((l) => l.month === m)).filter((l): l is LedgerMonth => Boolean(l));
  const c = (v: number) => v / 100;
  const entOf = (lm: LedgerMonth, id: string) => lm.entities.get(id);
  const spanEntity = (id: string): EntityMonth | undefined => {
    const list = lms.map((lm) => entOf(lm, id)).filter((e): e is EntityMonth => Boolean(e));
    return list.length ? (list.length === 1 ? list[0] : sumEntities(list, id)) : undefined;
  };
  const summed = new Map<string, EntityMonth>();
  for (const s of shownStores) {
    const e = spanEntity(s.id);
    if (e) summed.set(s.id, e);
  }
  const stores: StorePnl[] = shownStores.map((s) => {
    const e = summed.get(s.id);
    const net = e?.net_sales ?? 0;
    const p = computePnl(pnlInputOf(e ? [e] : []));
    const pct = (s as { settlement_pct?: number | null }).settlement_pct ?? null;
    return {
      ...pnlDollars(p),
      establishment_id: s.id,
      code: s.code,
      name: s.name,
      kind: s.kind,
      sales_count: e?.sales_count ?? 0,
      waterfall: entityWaterfall(e ? [e] : []),
      settlement: s.kind !== "own" && s.kind !== "online" && pct !== null ? { pct, store_share: c(Math.round((net * pct) / 100)), owner_share: c(net - Math.round((net * pct) / 100)) } : null,
    };
  });
  const shown = [...summed.values()];
  const total = { ...pnlDollars(computePnl(pnlInputOf(shown))), waterfall: entityWaterfall(shown) };
  const by_month = lms.map((lm) => {
    const ents = shownStores.map((s) => entOf(lm, s.id)).filter((e): e is EntityMonth => Boolean(e));
    return { month: lm.month, waterfall: entityWaterfall(ents), break_even: ((b) => (b === null ? null : c(b)))(computePnl(pnlInputOf(ents)).break_even), sales_count: ents.reduce((a, e) => a + e.sales_count, 0) };
  });
  const sellers = mergeSellers(lms.map((lm) => lm.sellers));
  const first = months[0];
  const last = months[months.length - 1];
  // "No cost of goods defined yet": the same predicate as the Executive
  // (lib/sales-insights.ts costSourcesMissing) — no material rule with an
  // amount AND no supplier list AND no lens cell cost. `listCostRules` (inside
  // the ledger) warmed both caches, so the two screens answer the same banner.
  return {
    month: last,
    period: { from: first, to: last, months: [...months] },
    stores,
    total,
    by_month,
    sellers,
    item_charges: itemChargesOf(summed, shownStores.map((x) => x.id)),
    cost_rules_missing: costSourcesMissing(rules, frameCostsLoaded(), lensCellCostsKnown()),
  };
}

/** The sellers of several months as one list (net sales and commission added in cents; the % is the seller's own). Pure. */
export function mergeSellers(lists: ReadonlyArray<MonthPnl["sellers"]>): MonthPnl["sellers"] {
  if (lists.length === 1) return lists[0];
  const by = new Map<string, MonthPnl["sellers"][number] & { net_c: number; com_c: number }>();
  for (const list of lists) {
    for (const s of list) {
      const key = s.seller_id ?? (s.seller_code ? `code:${s.seller_code}` : "-");
      const cur = by.get(key) ?? { ...s, net_c: 0, com_c: 0 };
      cur.net_c += Math.round(s.net_sales * 100);
      cur.com_c += Math.round(s.commission * 100);
      by.set(key, cur);
    }
  }
  return [...by.values()].map(({ net_c, com_c, ...s }) => ({ ...s, net_sales: net_c / 100, commission: com_c / 100 }));
}

/** A P&L in dollars (cents ÷ 100 once; the percentage untouched). */
export function pnlDollars(p: Pnl): Pnl {
  const d = (v: number | null) => (v === null ? null : v / 100);
  return {
    net_sales: p.net_sales / 100,
    shipping_income: p.shipping_income / 100,
    cogs: p.cogs / 100,
    payment_fees: p.payment_fees / 100,
    commissions: p.commissions / 100,
    variable_manual: p.variable_manual / 100,
    percent_rules: p.percent_rules / 100,
    fixed: p.fixed / 100,
    shared: p.shared / 100,
    variable_total: p.variable_total / 100,
    contribution: p.contribution / 100,
    contribution_pct: p.contribution_pct,
    contribution_before_rules: p.contribution_before_rules / 100,
    fixed_total: p.fixed_total / 100,
    result: p.result / 100,
    result_before_rules: p.result_before_rules / 100,
    break_even: d(p.break_even),
  };
}
