/**
 * T21 · One loader for «a store or the whole chain, over a span of months»: the monthly statement
 * (lib/store-month-statement.ts) and the accounts view (lib/store-accounts.ts) read from it, so both answer from the SAME
 * ledger rows. The ledger of the span AND of the span before it (same length, right before) is loaded in one pass.
 * Consolidated = the sum of the stores' entities, month by month: nothing is computed twice, so the whole chain is the
 * sum of its stores to the cent by construction (and the reconciliation checks it against /admin/store-costs/pnl).
 */
import type { MedusaContainer } from "@medusajs/framework/types";
import type { EstablishmentRow } from "./establishments";
import { addParts, emptyParts } from "./finance-waterfall";
import { loadLedger, monthsBetween, type EntityMonth, type LoadedLedger } from "./financial-statement";
import { PosError } from "./pos-data";
import { monthPnlOf } from "./store-pnl";

/** Longest span of one statement, in months (the previous span is loaded beside it). */
export const MAX_PERIOD_MONTHS = 12;
const monthIndex = (ym: string) => Number(ym.slice(0, 4)) * 12 + Number(ym.slice(5, 7)) - 1;
const ymOf = (i: number) => `${Math.floor(i / 12)}-${String((i % 12) + 1).padStart(2, "0")}`;
export const shiftMonth = (ym: string, n: number) => ymOf(monthIndex(ym) + n);

const emptyEntity = (entity: string): EntityMonth => ({
  entity, channel: "pos", net_sales: 0, sales_tax: 0, gross_sales: 0, sales_count: 0,
  cogs: { frames: 0, lenses: 0, treatments: 0, per_order: 0, per_sale: 0, total: 0 }, payment_fees: 0, commissions: 0, costs: [],
});

/** Several entity-months (stores and/or months) as one. Pure; cents. A shared item's shares are added up under its id. */
export function sumEntities(list: readonly (EntityMonth | undefined | null)[], entity = "sum"): EntityMonth {
  const out = emptyEntity(entity);
  let wf = emptyParts();
  let hasWf = false;
  for (const e of list) {
    if (!e) continue;
    out.net_sales += e.net_sales;
    out.web_net_sales = (out.web_net_sales ?? 0) + (e.web_net_sales ?? (e.channel === "web" ? e.net_sales : 0));
    out.taxable_net_sales = (out.taxable_net_sales ?? 0) + (e.taxable_net_sales ?? 0);
    out.shipping_income = (out.shipping_income ?? 0) + (e.shipping_income ?? 0);
    out.sales_tax += e.sales_tax;
    out.gross_sales += e.gross_sales;
    out.sales_count += e.sales_count;
    for (const k of ["frames", "lenses", "treatments", "per_order", "per_sale", "total"] as const) out.cogs[k] += e.cogs[k] ?? 0;
    out.payment_fees += e.payment_fees;
    out.commissions += e.commissions;
    out.costs.push(...e.costs);
    out.undefined_lines = (out.undefined_lines ?? 0) + (e.undefined_lines ?? 0);
    for (const [k, row] of Object.entries(e.cogs_lines ?? {})) {
      const lines = (out.cogs_lines ??= {});
      const cur = (lines[k] ??= { label: row.label, line: row.line, cents: 0, qty: 0, orders: 0 });
      cur.cents += row.cents;
      cur.qty = (cur.qty ?? 0) + (row.qty ?? 0);
      cur.orders = (cur.orders ?? 0) + (row.orders ?? 0);
    }
    for (const [k, v] of Object.entries(e.per_sale_items ?? {})) {
      const items = (out.per_sale_items ??= {});
      items[k] = (items[k] ?? 0) + v;
    }
    if (e.wf) { wf = addParts(wf, e.wf); hasWf = true; }
    if (e.orders) Object.assign((out.orders ??= {}), e.orders);
  }
  if (hasWf) out.wf = wf;
  return out;
}

export interface PeriodData {
  from: string;
  to: string;
  months: string[];
  prevMonths: string[];
  consolidated: boolean;
  /** The stores the span covers (one, or every store in the person's view). */
  stores: EstablishmentRow[];
  loaded: LoadedLedger;
  /** The entity-month of a store (undefined when it has none). */
  ent: (storeId: string, month: string) => EntityMonth | undefined;
  /** Weights a «by sales» share used in `month`: the net of every active store. */
  weights: (month: string) => Map<string, number>;
  /** What /admin/store-costs/pnl answers for the span, summed over the covered stores and months (cents). */
  pnl: { net: number; net_sales_plus_shipping: number; cogs: number; variable: number; manual: number; contribution: number; fixed: number; fixed_items: number; result: number };
  costRulesMissing: boolean;
}

/** Validates the span: the months, the previous months and the stores' view. Pure. */
export function spanOf(args: { store: string; from: string; to: string; scopeIds: string[] | null }) {
  const { store, from, to, scopeIds } = args;
  const ym = /^\d{4}-(0[1-9]|1[0-2])$/;
  if (!ym.test(from) || !ym.test(to) || from > to) throw new PosError("bad_range", 400);
  const months = monthsBetween(from, to);
  if (months.length > MAX_PERIOD_MONTHS) throw new PosError("range_too_long", 400);
  const prevMonths = months.map((m) => shiftMonth(m, -months.length));
  const consolidated = store === "all";
  if (!consolidated && scopeIds !== null && !scopeIds.includes(store)) throw new PosError("forbidden_store", 403);
  if (consolidated && scopeIds !== null && !scopeIds.length) throw new PosError("forbidden_store", 403);
  return { store, from, to, months, prevMonths, consolidated, view: consolidated ? scopeIds : [store] };
}

/** The span over an already loaded ledger (pure: the tests build it from `ledgerOf`). */
export function periodFromLedger(loaded: LoadedLedger, span: ReturnType<typeof spanOf>): PeriodData {
  const { store, from, to, months, prevMonths, consolidated } = span;
  const stores = consolidated ? loaded.shownStores : loaded.stores.filter((s) => s.id === store);
  if (!consolidated && !stores.length) throw new PosError("store_not_found", 404);
  const ent = (id: string, month: string) => loaded.ledger.find((l) => l.month === month)?.entities.get(id);
  const weights = (month: string) => {
    const w = loaded.netByMonthStore?.get(month);
    if (w) return w;
    const out = new Map<string, number>();
    for (const [id, e] of loaded.ledger.find((l) => l.month === month)?.entities ?? []) if (e.channel === "pos") out.set(id, e.net_sales);
    return out;
  };
  const c = (v: number | null | undefined) => Math.round((v ?? 0) * 100);
  const pnl = { net: 0, net_sales_plus_shipping: 0, cogs: 0, variable: 0, manual: 0, contribution: 0, fixed: 0, fixed_items: 0, result: 0 };
  let costRulesMissing = false;
  for (const month of months) {
    const p = monthPnlOf(loaded, month);
    costRulesMissing = p.cost_rules_missing;
    for (const s of p.stores) {
      if (!stores.some((x) => x.id === s.establishment_id)) continue;
      pnl.net += c(s.waterfall.net);
      pnl.net_sales_plus_shipping += c(s.net_sales) + c(s.shipping_income);
      pnl.cogs += c(s.waterfall.cogs);
      pnl.variable += c(s.waterfall.variable.total);
      pnl.manual += c(s.variable_manual);
      pnl.contribution += c(s.waterfall.contribution);
      pnl.fixed += c(s.waterfall.fixed);
      pnl.fixed_items += c(s.fixed) + c(s.shared);
      pnl.result += c(s.waterfall.result);
    }
  }
  return { from, to, months, prevMonths, consolidated, stores, loaded, ent, weights, pnl, costRulesMissing };
}

/** Validates the span and loads it. `store` = a store id, or `all` (consolidated, within `scopeIds`). */
export async function loadPeriod(container: MedusaContainer, args: { store: string; from: string; to: string; scopeIds: string[] | null; collectOrders?: boolean }): Promise<PeriodData> {
  const span = spanOf(args);
  const loaded = await loadLedger(container, [...span.prevMonths, ...span.months], span.view, { collectOrders: args.collectOrders });
  return periodFromLedger(loaded, span);
}
