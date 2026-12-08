/*
 * ── Guía en español (FD · 6-dic-2026 · F14) ──
 * Qué es: el «mapa de inicio» del panel (GET /admin/pos/start-map): ventas de ayer, hoy, semana y mes, lo pendiente (laboratorio, por
 *   entregar, dinero en la calle, atrasados, aprobaciones, cajas abiertas) y una línea por tienda. Desde F14 también entrega, para cada
 *   casilla de la franja «Ahora mismo», LAS FILAS EXACTAS que la componen (GET /admin/pos/start-map/detail).
 * Regla de oro de F14: la cifra de cada casilla y su lista salen de UNA sola función. `nowSetsOf` arma los ocho conjuntos de filas;
 *   la cifra de la franja es `nowFigureOf(conjunto)` = longitud / suma de ESAS filas; el detalle devuelve esas mismas filas. No hay
 *   dos consultas que puedan divergir (prueba: tests/start-map-detail.test.ts, una igualdad por casilla).
 * Orden del archivo: periodos y cascada de ventas → pendientes (reglas del laboratorio) → conjuntos y cifras de «Ahora mismo» →
 *   alcance por rol → carga de datos → mapa → detalle (filas enriquecidas con tienda, paciente y días).
 * Reglas: solo lectura, en centavos, días de la tienda en America/Chicago (`localParts`); un rol limitado ve lo mismo que en la franja.
 *   Los nombres de pacientes son datos personales: el panel guarda esta respuesta SOLO en memoria.
 * Quién lo usa: /admin/pos/start-map(/detail), receivables-aging (`pendingOf`), el Ejecutivo y el panel del vendedor.
 */
import { commissionResolverOf } from "./commission-pct";
import { loadPerSaleItems } from "./finance-waterfall-data";
import { onlineStoreId, pickOnlineStore } from "./online-store";
import { loadDefaultCommissionPct } from "./store-cost-toggle";
import type { Logger, MedusaContainer } from "@medusajs/framework/types";
import { ContainerRegistrationKeys } from "@medusajs/framework/utils";
import type { Knex } from "@mikro-orm/knex";
import { localParts } from "./alerts";
import { loadCostingContext } from "./costing";
import type { EstablishmentRow } from "./establishments";
import { loadProductMetadata } from "./frame-specs";
import { fetchBoardOrdersByIds } from "./order-board";
import { deriveOrderProgress, stageIndex, type OrderStage } from "./order-status";
import { daysBetween } from "./sale-date";
import { staffNames } from "./late-entries";
import { expectedCash } from "./cash";
import { canSellAt, sellableStores } from "./pos";
import { isLiveApproval, PosError } from "./pos-data";
import type { AnalyticsFilter } from "./sales-analytics";
import {
  insightAccess,
  lineEconomics,
  linesQuery,
  MAX_INSIGHT_LINES,
  orderTotalsQuery,
  saleFeesQuery,
  type InsightAccess,
  type InsightLine,
  type LineEconomics,
} from "./sales-insights";
import { findSellerById, findSellerByCode, sellerStats, type SourceStatRow } from "./sellers";
import { profilesByUser } from "./staff-profile-data";
import type { StaffScope } from "./staff-scope";
import { tenant } from "./tenant";

/**
 * The start map (GET /admin/pos/start-map): the one screen that opens the
 * panel. Everything on it is a door to where the person operates, so it
 * carries only numbers, each with the range or rule behind it:
 *
 *   periods   sales of yesterday, today, this week, last week, this month and
 *             last month, each against its previous equivalent (today against
 *             yesterday, this week against last week, this month against last
 *             month…), with the cost, profit and commission of the same lines
 *             (lib/sales-insights.ts lineEconomics) when the caller may see them;
 *   pending   what is waiting on someone: orders in the laboratory, glasses
 *             back from it and not yet handed over, the money "on the street"
 *             (balances customers still owe), the ones already past their
 *             promised date, discounts to approve, registers still open;
 *   stores    one line per store (admins, supervisors and managers; never a
 *             seller, who by the owner's rule sees no store's general status).
 *
 * Scope (the owner's permission matrix, lib/pos-route.ts): owner and
 * superadmin everything (`?store=` narrows to one store or the web);
 * supervisor and manager their stores; a seller ONLY their own sales — except
 * the money on the street and the overdue balances, which cover their store
 * because they may collect a colleague's balance at the counter.
 *
 * One seller (`?seller=<id|code>`, the seller panel of the Executive): the same
 * map restricted to that seller's sales (lines with their code: counter sales
 * and web referrals), their pending lab buckets and the balances of THEIR
 * sales, and `subject` describing them (resolveSubjectScope). Admins,
 * supervisors and managers may ask for a seller of their stores; a seller only
 * for themselves.
 *
 * Lab rule (documented here because the lab has no digital trail): a counter
 * sale is "in the laboratory" while it is completed, not handed over
 * (`delivered_at` null) and its Medusa order has not reached the `shipped`
 * stage (lib/order-status.ts: `metadata.lab_stage` set from the order board,
 * or inferred); once the order is `shipped` or later it is "to deliver" until
 * the seller marks the sale delivered. A sale whose order cannot be read counts
 * as in the lab (the conservative side); a canceled order counts nowhere.
 * Amounts are in cents.
 */

export const PERIOD_KEYS = ["yesterday", "today", "this_week", "last_week", "this_month", "last_month"] as const;
export type PeriodKey = (typeof PERIOD_KEYS)[number];

export interface DayRange {
  from: string;
  to: string;
}

export interface PeriodRanges {
  ranges: Record<PeriodKey, DayRange>;
  /** The previous equivalent of each period; null when it falls before `span` (not loaded). */
  previous: Record<PeriodKey, DayRange | null>;
  /** The whole stretch of days the lines are read for: first day of last month to today. */
  span: DayRange;
  today: string;
}

const DAY_MS = 86400_000;
const ymdOf = (ms: number) => new Date(ms).toISOString().slice(0, 10);
const shift = (ymd: string, days: number) => ymdOf(Date.parse(`${ymd}T00:00:00Z`) + days * DAY_MS);
const monthStart = (ymd: string) => `${ymd.slice(0, 8)}01`;

/** The ranges of the map for a local calendar day. `weekday` is 0 = Sunday … 6 = Saturday; weeks start on Monday. Pure. */
export function periodRanges(today: string, weekday: number): PeriodRanges {
  const yesterday = shift(today, -1);
  const monday = shift(today, -((weekday + 6) % 7));
  const lastMonday = shift(monday, -7);
  const lastMonthEnd = shift(monthStart(today), -1);
  const lastMonthStart = monthStart(lastMonthEnd);
  const span = { from: lastMonthStart, to: today };
  const ranges: Record<PeriodKey, DayRange> = {
    today: { from: today, to: today },
    yesterday: { from: yesterday, to: yesterday },
    this_week: { from: monday, to: today },
    last_week: { from: lastMonday, to: shift(monday, -1) },
    this_month: { from: monthStart(today), to: today },
    last_month: { from: lastMonthStart, to: lastMonthEnd },
  };
  const inSpan = (r: DayRange): DayRange | null => (r.from >= span.from ? r : null);
  const previous: Record<PeriodKey, DayRange | null> = {
    today: ranges.yesterday,
    yesterday: inSpan({ from: shift(yesterday, -1), to: shift(yesterday, -1) }),
    this_week: ranges.last_week,
    last_week: inSpan({ from: shift(lastMonday, -7), to: shift(lastMonday, -1) }),
    this_month: ranges.last_month,
    // The month before last is outside the span: no comparison for last month.
    last_month: null,
  };
  return { ranges, previous, span, today };
}

export interface PeriodFigures extends DayRange {
  sales_cents: number;
  count: number;
  units: number;
  /**
   * Cost of those lines INCLUDING the payment fee: materials, the fixed costs
   * per order and the fee of the collection. The Executive splits the two
   * (`cost` and `fee`), so `cost_cents = Executive cost + Executive fee` —
   * `fee_cents` below carries the fee on its own so the two screens can be
   * reconciled line by line. Null when the caller may not see costs
   * (lib/sales-insights.ts insightAccess).
   */
  cost_cents: number | null;
  /** The payment fee already inside `cost_cents`; null with the cost. */
  fee_cents: number | null;
  profit_cents: number | null;
  /** null when the caller may not see commissions; a seller gets their own. */
  commission_cents: number | null;
  /** Sales over orders; 0 without orders. */
  avg_ticket_cents: number;
  /** Profit over orders; null when the caller may not see profit. */
  avg_profit_per_sale_cents: number | null;
  /** The previous equivalent period, for the delta; null when it was not loaded. */
  prev: { sales_cents: number; count: number; cost_cents: number | null; fee_cents: number | null; profit_cents: number | null; commission_cents: number | null } | null;
}

interface Tally {
  sales: number;
  units: number;
  /** Materials and per-order fixed costs plus the payment fee (see PeriodFigures.cost_cents). */
  cost: number;
  fee: number;
  profit: number;
  commission: number;
  orders: Set<string>;
}

const newTally = (): Tally => ({ sales: 0, units: 0, cost: 0, fee: 0, profit: 0, commission: 0, orders: new Set() });

/** One order of a stretch of days, as the sales of «Ventas de ayer / hoy» count it: its lines added up (F14). */
export interface SalesDayRow {
  order_id: string;
  sale_id: string | null;
  channel: string;
  establishment_id: string | null;
  /** The day of the order in the store's calendar (America/Chicago). */
  sold_date_local: string;
  /** Local hour of its first line (newest first ordering). */
  hour: number;
  /** What its lines in the stretch charged, tax included (cents): the part of the figure this order carries. */
  total_cents: number;
  units: number;
}

/**
 * THE one function behind «Ventas de ayer» and «Ventas de hoy» (and the sales of every period of the map): the orders with a line
 * inside `range`, each with its lines added up. The figure is `sales_cents = Σ rows.total_cents` and `count = rows.length`; the
 * detail route returns these very rows, so figure and list cannot diverge. Voided sales never reach here (the lines query keeps
 * only `sale_fact.status = 'active'`). Pure.
 */
export function periodSales(lines: readonly InsightLine[], range: DayRange): { rows: SalesDayRow[]; sales_cents: number; count: number } {
  const byOrder = new Map<string, SalesDayRow>();
  for (const l of lines) {
    if (l.sold_date_local < range.from || l.sold_date_local > range.to) continue;
    const cur = byOrder.get(l.order_id);
    if (cur) {
      cur.total_cents += l.total_cents;
      cur.units += l.qty;
    } else {
      byOrder.set(l.order_id, { order_id: l.order_id, sale_id: l.sale_id ?? null, channel: l.channel, establishment_id: l.establishment_id ?? null, sold_date_local: l.sold_date_local, hour: Number(l.hour) || 0, total_cents: l.total_cents, units: l.qty });
    }
  }
  const rows = [...byOrder.values()];
  return { rows, sales_cents: rows.reduce((n, r) => n + r.total_cents, 0), count: rows.length };
}

/** Key of a line's store: the web store is "web". */
export const storeKeyOf = (l: Pick<InsightLine, "channel" | "establishment_id">): string => (l.channel === "web" ? "web" : l.establishment_id ?? "none");

export interface StoreSales {
  today_cents: number;
  week_cents: number;
  month_cents: number;
}

/**
 * The periods and the per-store sales out of the lines of `span`, with their
 * economics when given (null = the caller may not see them; then cost, profit
 * and commission stay null). Pure.
 */
export function aggregateSales(
  lines: InsightLine[],
  econ: LineEconomics[] | null,
  pr: PeriodRanges,
  access: Pick<InsightAccess, "profit" | "commission">
): { periods: Record<PeriodKey, PeriodFigures>; byStore: Map<string, StoreSales> } {
  // day → store → tally; an order lives on one day in one store.
  const days = new Map<string, Map<string, Tally>>();
  lines.forEach((l, i) => {
    const day = l.sold_date_local;
    if (!days.has(day)) days.set(day, new Map());
    const stores = days.get(day)!;
    const key = storeKeyOf(l);
    if (!stores.has(key)) stores.set(key, newTally());
    const t = stores.get(key)!;
    t.sales += l.total_cents;
    t.units += l.qty;
    t.orders.add(l.order_id);
    const e = econ?.[i];
    if (e) {
      t.cost += e.cost + e.fee;
      t.fee += e.fee;
      t.profit += e.profit;
      t.commission += e.commission;
    }
  });

  const sum = (r: DayRange, store?: string): Tally => {
    const out = newTally();
    for (const [day, stores] of days) {
      if (day < r.from || day > r.to) continue;
      for (const [key, t] of stores) {
        if (store && key !== store) continue;
        out.sales += t.sales;
        out.units += t.units;
        out.cost += t.cost;
        out.fee += t.fee;
        out.profit += t.profit;
        out.commission += t.commission;
        for (const o of t.orders) out.orders.add(o);
      }
    }
    return out;
  };
  const money = (t: Tally) => ({
    sales_cents: t.sales,
    count: t.orders.size,
    cost_cents: econ && access.profit ? t.cost : null,
    fee_cents: econ && access.profit ? t.fee : null,
    profit_cents: econ && access.profit ? t.profit : null,
    commission_cents: econ && access.commission ? t.commission : null,
  });

  const per = (v: number, n: number) => (n ? Math.round(v / n) : 0);
  const periods = {} as Record<PeriodKey, PeriodFigures>;
  for (const k of PERIOD_KEYS) {
    const cur = sum(pr.ranges[k]);
    const prev = pr.previous[k];
    // F14: sales and orders of a period are the sum and the length of the rows `periodSales` lists (the detail route's rows).
    const own = periodSales(lines, pr.ranges[k]);
    const m = { ...money(cur), sales_cents: own.sales_cents, count: own.count };
    periods[k] = {
      ...pr.ranges[k],
      ...m,
      units: cur.units,
      avg_ticket_cents: per(m.sales_cents, m.count),
      avg_profit_per_sale_cents: m.profit_cents === null ? null : per(m.profit_cents, m.count),
      prev: prev ? money(sum(prev)) : null,
    };
  }

  const byStore = new Map<string, StoreSales>();
  const keys = new Set<string>();
  for (const stores of days.values()) for (const k of stores.keys()) keys.add(k);
  for (const key of keys) {
    byStore.set(key, {
      today_cents: sum(pr.ranges.today, key).sales,
      week_cents: sum(pr.ranges.this_week, key).sales,
      month_cents: sum(pr.ranges.this_month, key).sales,
    });
  }
  return { periods, byStore };
}

// ── Pending ──────────────────────────────────────────────────────────────────

/** A counter sale as the pending rules read it (pos_sale columns, cents). */
export interface OpenSaleRow {
  id: string;
  establishment_id: string;
  seller_id: string | null;
  order_id: string | null;
  status: string;
  total_cents: number;
  balance_cents: number;
  /** YYYY-MM-DD the glasses were promised for. */
  promised_on: string | null;
  delivered_at: string | null;
  /** F14 (detail only): the store's ticket number («Op1-000123»), when the instant the sale is of, and its customer. */
  number?: string | null;
  created_at?: string | null;
  customer_id?: string | null;
}

export interface Bucket {
  count: number;
  /** Value of those sales (their totals). */
  cents: number;
  /** What customers still owe on them. */
  balance_cents: number;
}

export interface Pending {
  in_lab: Bucket;
  to_deliver: Bucket;
  /** Balances customers still owe on completed sales (delivered or not): `cents` = the balance. */
  on_street: { count: number; cents: number };
  /** Balances past their promised date. */
  overdue_balances: { count: number; cents: number };
  approvals: number;
  open_tills: number;
}

export interface StorePending {
  on_street_cents: number;
  in_lab: number;
  to_deliver: number;
}

/** The stage of a sale's order: an OrderStage, "terminal" (canceled/refunded) or undefined (not read). */
export type StageLookup = (orderId: string | null) => OrderStage | "terminal" | undefined;

/** What is "in the lab" or "to deliver" by the lab rule above (an open, completed sale). Pure. */
export function labBucketOf(sale: Pick<OpenSaleRow, "status" | "delivered_at" | "order_id">, stage: OrderStage | "terminal" | undefined): "in_lab" | "to_deliver" | null {
  if (sale.status !== "completed" || sale.delivered_at) return null;
  if (stage === "terminal") return null;
  if (stage && stageIndex(stage) >= stageIndex("shipped")) return "to_deliver";
  return "in_lab";
}

/** The four lists the pending rules cut the open sales into (F14: the figure of each is the length / sum of its list). */
export interface PendingLists {
  in_lab: OpenSaleRow[];
  to_deliver: OpenSaleRow[];
  /** Completed sales that still owe money (delivered or not). */
  on_street: OpenSaleRow[];
  /** The `on_street` ones past their promised day. */
  overdue: OpenSaleRow[];
}

/**
 * THE pending rules over the open sales: which sale is in which list. `ownSellerId` restricts the lab lists to that seller's sales
 * (a seller's map); `collectStores` restricts the balances to those stores (null = every store read). Pure.
 */
export function pendingLists(
  sales: readonly OpenSaleRow[],
  stageOf: StageLookup,
  opts: { today: string; ownSellerId: string | null; collectStores: string[] | null }
): PendingLists {
  const out: PendingLists = { in_lab: [], to_deliver: [], on_street: [], overdue: [] };
  for (const s of sales) {
    if (s.status !== "completed") continue;
    const mine = !opts.ownSellerId || s.seller_id === opts.ownSellerId;
    if (mine) {
      const b = labBucketOf(s, stageOf(s.order_id));
      if (b) out[b].push(s);
    }
    const collectable = !opts.collectStores || opts.collectStores.includes(s.establishment_id);
    if (collectable && s.balance_cents > 0) {
      out.on_street.push(s);
      if (s.promised_on && s.promised_on < opts.today) out.overdue.push(s);
    }
  }
  return out;
}

/**
 * The pending figures out of the open sales (`pendingLists` folded into counts and sums). `ownSellerId` restricts the lab buckets to
 * that seller's sales (a seller's map); `collectStores` restricts the balances to those stores (null = every store read). Pure.
 */
export function pendingOf(
  sales: OpenSaleRow[],
  stageOf: StageLookup,
  opts: { today: string; ownSellerId: string | null; collectStores: string[] | null }
): { pending: Omit<Pending, "approvals" | "open_tills">; byStore: Map<string, StorePending> } {
  const sets = nowSetsOf({ open: sales, stageOf, today: opts.today, ownSellerId: opts.ownSellerId, collectStores: opts.collectStores });
  const { approvals: _a, open_tills: _t, ...pending } = pendingOfSets(sets);
  void _a;
  void _t;
  return { pending, byStore: storePendingOf(sets) };
}

// ── Scope ────────────────────────────────────────────────────────────────────

/** An order of the online store that is not finished: its stage and what it is worth. */
export interface OpenWebOrder {
  id: string;
  total_cents: number;
  stage: OrderStage;
  terminal: string | null;
  /** F14 (detail only): the order number, when it was placed, who bought it and its stage history. */
  display_id?: number | null;
  created_at?: string | null;
  customer_name?: string | null;
  stage_history?: ReadonlyArray<{ stage: string; at: string }>;
}

/**
 * The online store's orders in each list of the lab. A web order is paid when placed and has no till sale, so the rule of the
 * stages applies (lib/order-status.ts): confirmed or in the laboratory → «in the lab»; packed or on its way → «to deliver»;
 * delivered, canceled, refunded or not paid → nowhere. Pure.
 */
export function webPendingLists(orders: readonly OpenWebOrder[]): { in_lab: OpenWebOrder[]; to_deliver: OpenWebOrder[] } {
  const out = { in_lab: [] as OpenWebOrder[], to_deliver: [] as OpenWebOrder[] };
  for (const o of orders) {
    if (o.terminal) continue;
    const i = stageIndex(o.stage);
    if (i >= stageIndex("delivered")) continue;
    (i >= stageIndex("shipped") ? out.to_deliver : out.in_lab).push(o);
  }
  return out;
}

/** The online store's part of the lab buckets (`webPendingLists` folded into counts and sums). Pure. */
export function webPendingOf(orders: OpenWebOrder[]): { in_lab: Bucket; to_deliver: Bucket } {
  const l = webPendingLists(orders);
  const fold = (list: OpenWebOrder[]): Bucket => ({ count: list.length, cents: list.reduce((n, o) => n + o.total_cents, 0), balance_cents: 0 });
  return { in_lab: fold(l.in_lab), to_deliver: fold(l.to_deliver) };
}

// ── «Ahora mismo»: the eight sets of rows and the figure of each (F14) ───────

/** The eight boxes of the strip «Ahora mismo» (their keys in the detail route). */
export const NOW_KINDS = ["lab", "to_deliver", "overdue", "street", "approvals", "open_tills", "yesterday", "today"] as const;
export type NowKind = (typeof NOW_KINDS)[number];

/** A row of the lab / to-deliver / overdue / street lists: a till sale or an online order. */
export type OrderEntry = { src: "sale"; sale: OpenSaleRow } | { src: "web"; web: OpenWebOrder };

/** A discount waiting for the owner (a `discount_approval` still pending and not expired). */
export interface ApprovalEntry {
  id: string;
  establishment_id: string;
  requested_by: string;
  below_minimum: boolean;
  discount_pct: number;
  list_cents: number;
  total_cents: number;
  created_at: string | null;
  expires_at: string | null;
}

/** A register still open (a `cash_session` with no `closed_at`). `expected_cents` is 0 unless the loader was asked for it. */
export interface TillEntry {
  id: string;
  establishment_id: string;
  opened_by: string | null;
  opened_at: string | null;
  opening_cents: number;
  expected_cents: number;
}

export interface NowSets {
  lab: OrderEntry[];
  to_deliver: OrderEntry[];
  overdue: OrderEntry[];
  street: OrderEntry[];
  approvals: ApprovalEntry[];
  open_tills: TillEntry[];
  yesterday: SalesDayRow[];
  today: SalesDayRow[];
}

export interface NowInput {
  today: string;
  /** Open sales (completed, not handed over or still owing), as loadOpenSales reads them. */
  open?: readonly OpenSaleRow[];
  stageOf?: StageLookup;
  /** The online store's unfinished orders (lib/start-map.ts loadOpenWebOrders). */
  web?: readonly OpenWebOrder[];
  approvals?: readonly ApprovalEntry[];
  tills?: readonly TillEntry[];
  /** The lines of the sales (lib/sales-insights.ts InsightLine) and the two days «ayer» and «hoy». */
  lines?: readonly InsightLine[];
  days?: { yesterday: DayRange; today: DayRange };
  ownSellerId: string | null;
  collectStores: string[] | null;
}

/**
 * THE one function behind the strip «Ahora mismo»: the exact rows of each of its eight boxes. The figure of a box
 * (`nowFigureOf`) and the list the detail route returns are both read from THESE sets, so they cannot disagree. Pure.
 */
export function nowSetsOf(input: NowInput): NowSets {
  const lists = pendingLists(input.open ?? [], input.stageOf ?? (() => undefined), { today: input.today, ownSellerId: input.ownSellerId, collectStores: input.collectStores });
  const web = webPendingLists(input.web ?? []);
  const sale = (list: OpenSaleRow[]): OrderEntry[] => list.map((s) => ({ src: "sale", sale: s }));
  const online = (list: OpenWebOrder[]): OrderEntry[] => list.map((o) => ({ src: "web", web: o }));
  return {
    lab: [...sale(lists.in_lab), ...online(web.in_lab)],
    to_deliver: [...sale(lists.to_deliver), ...online(web.to_deliver)],
    overdue: sale(lists.overdue),
    street: sale(lists.on_street),
    approvals: [...(input.approvals ?? [])],
    open_tills: [...(input.tills ?? [])],
    yesterday: input.lines && input.days ? periodSales(input.lines, input.days.yesterday).rows : [],
    today: input.lines && input.days ? periodSales(input.lines, input.days.today).rows : [],
  };
}

const entryTotal = (e: OrderEntry): number => (e.src === "sale" ? e.sale.total_cents : e.web.total_cents);
const entryBalance = (e: OrderEntry): number => (e.src === "sale" ? e.sale.balance_cents : 0);
const sumOf = <T>(list: readonly T[], f: (x: T) => number): number => list.reduce((n, x) => n + f(x), 0);
/** What a discount approval asks to forgive: list price minus the price agreed (cents, never negative). */
export const approvalAmountCents = (a: Pick<ApprovalEntry, "list_cents" | "total_cents">): number => Math.max(0, a.list_cents - a.total_cents);

/** The figure of a box of the strip, read from its rows. */
export interface NowFigure {
  /** Rows of the box: the number the strip shows (or the orders of the day for yesterday / today). */
  count: number;
  /**
   * The box's money, cents: lab and to-deliver, the value of those sales; overdue and street, the balances owed (the strip's figure);
   * approvals, the discount asked; open registers, the cash the ledger expects; yesterday / today, the sales.
   */
  amount_cents: number;
  /** What customers still owe on those sales (lab and to-deliver show it as «por cobrar»); equals `amount_cents` for overdue and street. */
  balance_cents: number;
}

/** Count and money of a box: THE fold the strip and the detail share. Pure. */
export function nowFigureOf(sets: NowSets, kind: NowKind): NowFigure {
  switch (kind) {
    case "lab":
    case "to_deliver": {
      const list = sets[kind];
      return { count: list.length, amount_cents: sumOf(list, entryTotal), balance_cents: sumOf(list, entryBalance) };
    }
    case "overdue":
    case "street": {
      const list = sets[kind];
      const owed = sumOf(list, entryBalance);
      return { count: list.length, amount_cents: owed, balance_cents: owed };
    }
    case "approvals":
      return { count: sets.approvals.length, amount_cents: sumOf(sets.approvals, approvalAmountCents), balance_cents: 0 };
    case "open_tills":
      return { count: sets.open_tills.length, amount_cents: sumOf(sets.open_tills, (t) => t.expected_cents), balance_cents: 0 };
    case "yesterday":
    case "today": {
      const list = sets[kind];
      return { count: list.length, amount_cents: sumOf(list, (r) => r.total_cents), balance_cents: 0 };
    }
  }
}

/** The map's `pending` block read from the sets (lab / to deliver / street / overdue / approvals / open registers). Pure. */
export function pendingOfSets(sets: NowSets): Pending {
  const bucket = (k: "lab" | "to_deliver"): Bucket => {
    const f = nowFigureOf(sets, k);
    return { count: f.count, cents: f.amount_cents, balance_cents: f.balance_cents };
  };
  const owed = (k: "street" | "overdue"): { count: number; cents: number } => {
    const f = nowFigureOf(sets, k);
    return { count: f.count, cents: f.amount_cents };
  };
  return { in_lab: bucket("lab"), to_deliver: bucket("to_deliver"), on_street: owed("street"), overdue_balances: owed("overdue"), approvals: sets.approvals.length, open_tills: sets.open_tills.length };
}

/** Per-store pending numbers read from the sets (the online store's orders under «web»). Pure. */
export function storePendingOf(sets: NowSets): Map<string, StorePending> {
  const byStore = new Map<string, StorePending>();
  const storeOf = (id: string) => {
    if (!byStore.has(id)) byStore.set(id, { on_street_cents: 0, in_lab: 0, to_deliver: 0 });
    return byStore.get(id)!;
  };
  for (const e of sets.lab) storeOf(e.src === "sale" ? e.sale.establishment_id : "web").in_lab += 1;
  for (const e of sets.to_deliver) storeOf(e.src === "sale" ? e.sale.establishment_id : "web").to_deliver += 1;
  for (const e of sets.street) if (e.src === "sale") storeOf(e.sale.establishment_id).on_street_cents += e.sale.balance_cents;
  return byStore;
}

// ── Alcance (scope) ──────────────────────────────────────────────────────────

export interface StartScope {
  /** Filter of the sales lines (lib/sales-analytics.ts applyFilter). */
  sales: Pick<AnalyticsFilter, "stores" | "sellers" | "sellerCodes">;
  /** Stores whose open sales are read; null = every store. ["-"] = none (the web). */
  pendingStores: string[] | null;
  /** A seller: only their own sales in the lab buckets. */
  ownSellerId: string | null;
  /** Stores whose balances the person may collect (a seller: their store). */
  collectStores: string[] | null;
  /** Per-store lines go out (never to a seller). */
  showStores: boolean;
  /** The online store's unfinished orders count in the lab buckets (an administrator looking at everything or at the web). */
  webPending?: boolean;
}

const NONE = ["-"];

/**
 * What the map covers for `scope` and `?store=` ("all" or empty, "web" or a
 * store id). Throws PosError `forbidden_store` for a store outside the
 * person's scope (and the web for anyone but an admin). Pure.
 */
export function resolveStartScope(
  scope: Pick<StaffScope, "is_admin" | "role" | "establishment_ids" | "user_id" | "seller">,
  stores: Array<Pick<EstablishmentRow, "id" | "is_active">>,
  storeParam: string
): StartScope {
  const param = (storeParam || "all").trim();
  const seller = !scope.is_admin && scope.role === "seller";
  if (param === "web") {
    if (!scope.is_admin) throw new PosError("forbidden_store", 403);
    return { sales: { stores: ["web"], sellers: null }, pendingStores: NONE, ownSellerId: null, collectStores: NONE, showStores: true, webPending: true };
  }
  if (param !== "all") {
    if (!stores.some((s) => s.id === param) || !canSellAt(scope, param)) throw new PosError("forbidden_store", 403);
    return seller
      ? { sales: { stores: [param], sellers: [scope.user_id] }, pendingStores: [param], ownSellerId: scope.user_id, collectStores: [param], showStores: false }
      : { sales: { stores: [param], sellers: null }, pendingStores: [param], ownSellerId: null, collectStores: [param], showStores: true };
  }
  if (scope.is_admin) return { sales: { stores: null, sellers: null }, pendingStores: null, ownSellerId: null, collectStores: null, showStores: true, webPending: true };
  const mine = sellableStores(scope, stores).map((s) => s.id);
  if (seller) {
    // Their own sales wherever they made them; the balances of the store they sell in.
    const home = scope.seller?.establishment_id ? [scope.seller.establishment_id] : mine.length ? mine : NONE;
    return { sales: { stores: null, sellers: [scope.user_id] }, pendingStores: null, ownSellerId: scope.user_id, collectStores: home, showStores: false };
  }
  const ids = mine.length ? mine : NONE;
  return { sales: { stores: ids, sellers: null }, pendingStores: ids, ownSellerId: null, collectStores: ids, showStores: true };
}

/** The seller the map is about (`?seller=`): the seller record, as lib/sellers.ts projects it. */
export interface SubjectSeller {
  id: string;
  code: string;
  name: string;
  user_id: string | null;
  establishment_id: string | null;
  commission_pct: number;
  active: boolean;
}

/**
 * The scope of one seller's map (`?seller=`): the caller's own scope
 * (resolveStartScope) narrowed to the lines that carry the seller's code —
 * counter sales and web referrals alike — and to the open sales they made.
 * Permission: an admin asks for anyone; a supervisor or manager only for a
 * seller of a store they run (`forbidden_store`); a seller only for
 * themselves (`forbidden_role`). Store lines never go out: the map is about
 * a person. Pure.
 */
export function resolveSubjectScope(
  scope: Pick<StaffScope, "is_admin" | "role" | "establishment_ids" | "user_id" | "seller">,
  stores: Array<Pick<EstablishmentRow, "id" | "is_active">>,
  storeParam: string,
  seller: SubjectSeller
): StartScope {
  const self = !scope.is_admin && scope.role === "seller";
  if (self) {
    const own = (seller.user_id !== null && seller.user_id === scope.user_id) || (scope.seller?.id !== undefined && scope.seller?.id === seller.id);
    if (!own) throw new PosError("forbidden_role", 403);
  } else if (!scope.is_admin) {
    if (!seller.establishment_id || !canSellAt(scope, seller.establishment_id)) throw new PosError("forbidden_store", 403);
  }
  const base = resolveStartScope(scope, stores, storeParam);
  // A seller with no panel user (referral only) made no counter sale: "-" matches none.
  const ownSellerId = seller.user_id ?? "-";
  return {
    sales: { stores: base.sales.stores, sellers: null, sellerCodes: [seller.code] },
    pendingStores: base.pendingStores,
    ownSellerId,
    // The balances of THEIR sales (the on-street money the panel shows), inside the caller's stores.
    collectStores: base.pendingStores,
    showStores: false,
  };
}

// ── Loading ──────────────────────────────────────────────────────────────────

export interface StartMapStore {
  id: string;
  code: string;
  name: string;
  color: string | null;
  today_cents: number;
  week_cents: number;
  month_cents: number;
  on_street_cents: number;
  in_lab: number;
  to_deliver: number;
}

/** Who a `?seller=` map is about. */
export interface StartSubject {
  id: string;
  code: string;
  name: string;
  active: boolean;
  user_id: string | null;
  store_id: string | null;
  store_code: string | null;
  store_name: string | null;
  color: string | null;
  commission_pct: number;
  /** Where their web referrals came from over the span (lib/sellers.ts); [] when the board could not be read. */
  by_source: SourceStatRow[];
}

export interface StartMap {
  today: string;
  periods: Record<PeriodKey, PeriodFigures>;
  pending: Pending;
  stores: StartMapStore[];
  me: {
    role: string | null;
    seller_code: string | null;
    store_code: string | null;
    store_name: string | null;
    store_color: string | null;
    /** The CALLER's own commission this month; null unless the map covers their own sales (never the chain's bill). */
    commission_month_cents: number | null;
  };
  /** The seller of a `?seller=` map; null on the caller's own map. */
  subject: StartSubject | null;
  access: InsightAccess;
  /** More lines than read in the span: the month figures are partial. */
  truncated: boolean;
  /** More open sales than MAX_OPEN_SALES: the `pending` buckets and the money on the street are partial. */
  pending_truncated: boolean;
}

/** Open sales read for the pending figures. */
const MAX_OPEN_SALES = 2000;

const pgOf = (c: MedusaContainer) => c.resolve<Knex>(ContainerRegistrationKeys.PG_CONNECTION);

async function loadLines(pg: Knex, f: AnalyticsFilter, tz: string): Promise<{ lines: InsightLine[]; truncated: boolean }> {
  // Same reader as the sales panel (MAX_INSIGHT_LINES + 1 rows): past it the month figures are partial.
  const rows = (await linesQuery(pg, f, tz)) as Array<Record<string, unknown>>;
  const truncated = rows.length > MAX_INSIGHT_LINES;
  const kept = truncated ? rows.slice(0, MAX_INSIGHT_LINES) : rows;
  const meta = await loadProductMetadata(pg, [...new Set(kept.map((r) => String(r.product_id ?? "")).filter(Boolean))]);
  return {
    truncated,
    lines: kept.map((r) => {
      const m = meta.get(String(r.product_id ?? "")) ?? {};
      return {
        ...(r as unknown as InsightLine),
        brand_slug: ((m.brand_slug ?? m.collection_slug) as string | undefined) ?? null,
        qty: Number(r.qty),
        total_cents: Number(r.total_cents),
        tax_cents: Number(r.tax_cents),
        // A store frame off the catalog: its cost (T09), from linesQuery.
        store_frame_cost_cents: r.store_frame_cost_cents == null ? null : Number(r.store_frame_cost_cents),
        hour: Number(r.hour),
      };
    }),
  };
}

/** The lines of the span with their economics (lib/sales-insights.ts), or without them when the caller may see none. */
async function loadEconomics(container: MedusaContainer, f: AnalyticsFilter, access: InsightAccess): Promise<{ lines: InsightLine[]; econ: LineEconomics[] | null; truncated: boolean }> {
  const pg = pgOf(container);
  // T20: the lines and the economics' own reads need only the filter, so they leave together (the lines used to
  // be awaited first and the other five queries started after them).
  const linesP = loadLines(pg, f, tenant().timezone);
  if (!access.profit && !access.commission) return { ...(await linesP), econ: null };
  const [cur, orderRows, feeRows, costing, perSaleItems, online] = await Promise.all([
    linesP,
    orderTotalsQuery(pg, f) as Promise<Array<Record<string, unknown>>>,
    saleFeesQuery(pg, f) as Promise<Array<Record<string, unknown>>>,
    loadCostingContext(container),
    loadPerSaleItems(container),
    onlineStoreId(container).catch(() => null),
  ]);
  const sellerIds = [...new Set(cur.lines.map((l) => l.seller_id).filter((v): v is string => Boolean(v)))];
  // One precedence everywhere (lib/commission-pct.ts): profile, seller record, default.
  const [profiles, defaultPct] = await Promise.all([profilesByUser(container, sellerIds), loadDefaultCommissionPct(container)]);
  const commissionPct = commissionResolverOf(profiles, costing.sellerByCode, defaultPct);
  const econ = lineEconomics(cur.lines, {
    rules: costing.rules,
    toggles: costing.toggles,
    orders: new Map(orderRows.map((r) => [String(r.order_id), { gross: Number(r.gross), net: Number(r.net), lines: Number(r.lines), frames: Number(r.frames) || 0, own: Number(r.own) || 0 }])),
    // T19: the same per-sale items and store as the Executive's account.
    perSaleItems,
    onlineStoreId: online,
    saleFees: new Map(feeRows.map((r) => [String(r.sale_id), Number(r.fee)])),
    commissionPct,
  });
  return { ...cur, econ };
}

/**
 * Completed sales not handed over or still owed, in `stores` (null = all) or
 * sold by `sellerId`; with `both`, in those stores AND by that seller (a
 * seller's map).
 */
async function loadOpenSales(pg: Knex, stores: string[] | null, sellerId: string | null, both = false): Promise<OpenSaleRow[]> {
  const q = pg("pos_sale")
    .whereNull("deleted_at")
    .where("status", "completed")
    .where((w) => { w.whereNull("delivered_at").orWhere("balance_cents", ">", 0); })
    .select("id", "number", "establishment_id", "seller_id", "order_id", "customer_id", "status", "total_cents", "balance_cents", "promised_on", "delivered_at", "created_at")
    .orderBy("created_at", "desc")
    // One row over the cap, so the caller can SAY the pending figures are short
    // instead of quietly understating the money on the street.
    .limit(MAX_OPEN_SALES + 1);
  if (both) {
    if (stores) q.whereIn("establishment_id", stores);
    q.where("seller_id", sellerId ?? "-");
  } else if (stores || sellerId) {
    q.where((w) => {
      if (stores) w.orWhereIn("establishment_id", stores);
      if (sellerId) w.orWhere("seller_id", sellerId);
    });
  }
  const rows = (await q) as Array<Record<string, unknown>>;
  return rows.map((r) => ({
    id: String(r.id),
    establishment_id: String(r.establishment_id),
    seller_id: (r.seller_id as string | null) ?? null,
    order_id: (r.order_id as string | null) ?? null,
    status: String(r.status),
    total_cents: Number(r.total_cents ?? 0),
    balance_cents: Number(r.balance_cents ?? 0),
    promised_on: r.promised_on ? String(r.promised_on).slice(0, 10) : null,
    delivered_at: r.delivered_at ? new Date(r.delivered_at as string).toISOString() : null,
    number: r.number ? String(r.number) : null,
    created_at: r.created_at ? new Date(r.created_at as string).toISOString() : null,
    customer_id: (r.customer_id as string | null) ?? null,
  }));
}

/** The stage of an order and since when (F14: the day the current stage began, for «días en la etapa»). */
export interface StageInfo {
  stage: OrderStage | "terminal";
  /** ISO instant the order entered `stage`: the last `metadata.stage_history` entry of that stage, else when the order was created; null when unknown. */
  since: string | null;
}

/** Last moment `history` says the order entered `stage`; null when it never says so. Pure. */
export function stageSince(history: ReadonlyArray<{ stage?: unknown; at?: unknown }> | null | undefined, stage: string): string | null {
  let best: string | null = null;
  for (const h of history ?? []) {
    if (h && h.stage === stage && typeof h.at === "string" && (best === null || h.at > best)) best = h.at;
  }
  return best;
}

/** The stage of each order (same derivation as the order board and the tracking page), with since when. */
async function orderStageInfo(container: MedusaContainer, orderIds: string[]): Promise<Map<string, StageInfo>> {
  const ids = [...new Set(orderIds)];
  const map = new Map<string, StageInfo>();
  if (ids.length) {
    const { data } = await container.resolve(ContainerRegistrationKeys.QUERY).graph({
      entity: "order",
      fields: ["id", "status", "payment_status", "fulfillment_status", "created_at", "metadata"],
      filters: { id: ids },
    });
    for (const o of data as Array<Record<string, unknown>>) {
      const p = deriveOrderProgress(o as never);
      const stage: StageInfo["stage"] = p.terminal === "canceled" || p.terminal === "refunded" ? "terminal" : p.stage;
      const md = (o.metadata ?? {}) as Record<string, unknown>;
      const history = Array.isArray(md.stage_history) ? (md.stage_history as Array<{ stage?: unknown; at?: unknown }>) : [];
      const created = o.created_at ? new Date(o.created_at as string).toISOString() : null;
      map.set(String(o.id), { stage, since: stage === "terminal" ? null : stageSince(history, stage) ?? created });
    }
  }
  return map;
}

/** The stage of each order as the lab rule reads it. */
async function orderStages(container: MedusaContainer, orderIds: string[]): Promise<{ stageOf: StageLookup; info: Map<string, StageInfo> }> {
  const info = await orderStageInfo(container, orderIds);
  return { info, stageOf: (id) => (id ? info.get(id)?.stage : undefined) };
}

/** Web orders older than this are not looked at: one that old and still open is a forgotten test, not work in the lab. */
const WEB_PENDING_DAYS = 120;
/** The stage needs the order's payment and shipment (one board read, lib/order-board.ts), not a column: keep the read small. */
const MAX_OPEN_WEB = 200;

/**
 * The online store's orders that may still be in progress: not canceled, not
 * a till sale, nothing delivered yet, of the last WEB_PENDING_DAYS. Their
 * stage comes from the same projection as the order board (payment +
 * shipment + the lab note), so the map and «Pedidos» never disagree. One row
 * over the cap so the caller can say the figures are short.
 */
async function loadOpenWebOrders(container: MedusaContainer, pg: Knex): Promise<{ orders: OpenWebOrder[]; truncated: boolean }> {
  const since = new Date(Date.now() - WEB_PENDING_DAYS * 86_400_000);
  const rows = (await pg("order as o")
    .whereNull("o.deleted_at")
    .whereNot("o.status", "canceled")
    .where("o.created_at", ">=", since)
    .whereRaw("COALESCE(o.metadata->>'source', '') <> 'pos'")
    .whereNotExists(pg("pos_sale as s").whereRaw("s.order_id = o.id").select(pg.raw("1")))
    .whereNotExists(
      pg("order_fulfillment as l")
        .join("fulfillment as f", "f.id", "l.fulfillment_id")
        .whereRaw("l.order_id = o.id")
        .whereNull("l.deleted_at")
        .whereNotNull("f.delivered_at")
        .whereNull("f.canceled_at")
        .select(pg.raw("1"))
    )
    .orderBy("o.created_at", "desc")
    .limit(MAX_OPEN_WEB + 1)
    .select("o.id")) as Array<{ id: string }>;
  const truncated = rows.length > MAX_OPEN_WEB;
  const board = await fetchBoardOrdersByIds(container, rows.slice(0, MAX_OPEN_WEB).map((r) => String(r.id)));
  return {
    truncated,
    orders: board.map((o) => ({
      id: o.id,
      total_cents: Math.round(Number(o.total ?? 0) * 100),
      stage: o.stage,
      terminal: o.terminal,
      display_id: o.display_id == null ? null : Number(o.display_id),
      created_at: o.created_at ? new Date(o.created_at as string).toISOString() : null,
      customer_name: o.customer?.name ?? null,
      stage_history: o.stage_history,
    })),
  };
}

/**
 * The discounts waiting for the owner, as the strip counts them: `status = pending` and not expired (F16: `isLiveApproval`, lib/pos-data.ts). `requestedBy` narrows them
 * to one person's requests (a seller, or the seller of a `?seller=` map); without it, to the stores read (`ss.pendingStores`).
 */
async function loadApprovals(pg: Knex, ss: StartScope, now: Date, requestedBy: string | null): Promise<ApprovalEntry[]> {
  const q = pg("discount_approval").whereNull("deleted_at").where("status", "pending").where("expires_at", ">", now);
  if (requestedBy !== null) q.where("requested_by", requestedBy);
  else if (ss.pendingStores) q.whereIn("establishment_id", ss.pendingStores);
  const rows = (await q.select("id", "establishment_id", "requested_by", "below_minimum", "discount_pct", "list_cents", "total_cents", "created_at", "expires_at").orderBy("created_at", "desc")) as Array<Record<string, unknown>>;
  // F16: the SQL already asks `pending` and not expired; the shared predicate is applied again so this list, Estado de tienda and the
  // approvals list can never drift apart (isLiveApproval is THE definition of «pendiente»).
  return rows.filter((r) => isLiveApproval({ status: "pending", expires_at: (r.expires_at as string | Date | null) ?? null }, now)).map((r) => ({
    id: String(r.id),
    establishment_id: String(r.establishment_id),
    requested_by: String(r.requested_by),
    below_minimum: r.below_minimum === true,
    discount_pct: Number(r.discount_pct) || 0,
    list_cents: Number(r.list_cents) || 0,
    total_cents: Number(r.total_cents) || 0,
    created_at: r.created_at ? new Date(r.created_at as string).toISOString() : null,
    expires_at: r.expires_at ? new Date(r.expires_at as string).toISOString() : null,
  }));
}

/**
 * The registers still open, as the strip counts them: a `cash_session` with no `closed_at`, in the stores whose balances the person
 * may collect (`ss.collectStores`). With `expected` each carries the cash its ledger expects (opening + Σ in − Σ out, lib/cash.ts);
 * the strip itself only counts them and skips that second read.
 */
async function loadTills(pg: Knex, ss: StartScope, expected: boolean): Promise<TillEntry[]> {
  const q = pg("cash_session").whereNull("deleted_at").whereNull("closed_at");
  if (ss.collectStores) q.whereIn("establishment_id", ss.collectStores);
  const rows = (await q.select("id", "establishment_id", "opened_by", "opened_at", "opening_cents").orderBy("opened_at", "asc")) as Array<Record<string, unknown>>;
  const ledger = new Map<string, Array<{ kind: string; amount: number; category: string | null }>>();
  if (expected && rows.length) {
    const moves = (await pg("cash_movement").whereNull("deleted_at").whereIn("session_id", rows.map((r) => String(r.id))).select("session_id", "kind", "amount_cents", "category")) as Array<Record<string, unknown>>;
    for (const m of moves) {
      const list = ledger.get(String(m.session_id)) ?? [];
      list.push({ kind: String(m.kind), amount: Number(m.amount_cents) || 0, category: (m.category as string | null) ?? null });
      ledger.set(String(m.session_id), list);
    }
  }
  return rows.map((r) => ({
    id: String(r.id),
    establishment_id: String(r.establishment_id),
    opened_by: (r.opened_by as string | null) ?? null,
    opened_at: r.opened_at ? new Date(r.opened_at as string).toISOString() : null,
    opening_cents: Number(r.opening_cents) || 0,
    expected_cents: expected ? expectedCash(Number(r.opening_cents) || 0, ledger.get(String(r.id)) ?? []) : 0,
  }));
}

/** The seller behind `?seller=` (an id or a code), or null when none is asked for. Throws `seller_not_found`. */
async function resolveSubject(container: MedusaContainer, sellerParam: string): Promise<SubjectSeller | null> {
  const key = sellerParam.trim();
  if (!key) return null;
  const row = (await findSellerById(container, key)) ?? (await findSellerByCode(container, key));
  if (!row) throw new PosError("seller_not_found", 404);
  return { id: row.id, code: row.code, name: row.name, user_id: row.user_id, establishment_id: row.establishment_id, commission_pct: row.commission_pct, active: row.active };
}

/** The seller's web referrals by network over the span; [] when the board cannot be read (the map still goes out). */
async function subjectSources(container: MedusaContainer, subject: SubjectSeller, span: DayRange, storeParam: string): Promise<SourceStatRow[]> {
  try {
    const store = storeParam && storeParam !== "all" ? storeParam : null;
    const stats = await sellerStats(container, { from: `${span.from}T00:00:00.000Z`, to: `${span.to}T23:59:59.999Z`, store });
    return stats.sellers.find((s) => s.id === subject.id)?.by_source ?? [];
  } catch {
    return [];
  }
}

export async function startMap(container: MedusaContainer, scope: StaffScope, stores: EstablishmentRow[], storeParam: string, sellerParam = ""): Promise<StartMap> {
  const pg = pgOf(container);
  const tz = tenant().timezone;
  const now = new Date();
  const local = localParts(now, tz);
  const pr = periodRanges(local.date, local.weekday);
  const subject = await resolveSubject(container, sellerParam);
  const ss = subject ? resolveSubjectScope(scope, stores, storeParam, subject) : resolveStartScope(scope, stores, storeParam);
  const access = insightAccess(scope);
  const filter: AnalyticsFilter = { from: pr.span.from, to: pr.span.to, stores: ss.sales.stores, sellers: ss.sales.sellers, sellerCodes: ss.sales.sellerCodes ?? null };
  const seller = ss.ownSellerId !== null;

  // Whose requests the approvals count: the seller of a `?seller=` map, the caller when a seller, else the stores read.
  const requestedBy = subject ? subject.user_id ?? "-" : seller ? scope.user_id : null;

  const [sales, open, approvals, tills, sources, web] = await Promise.all([
    loadEconomics(container, filter, access),
    subject ? loadOpenSales(pg, ss.pendingStores, ss.ownSellerId, true) : loadOpenSales(pg, seller ? ss.collectStores : ss.pendingStores, ss.ownSellerId),
    loadApprovals(pg, ss, now, requestedBy),
    // Registers are a store's, not a person's: a seller's map carries none.
    subject ? Promise.resolve([] as TillEntry[]) : loadTills(pg, ss, false),
    subject ? subjectSources(container, subject, pr.span, storeParam) : Promise.resolve([]),
    // The online store's orders in progress. A failure here must not take the map down: the till figures still go out.
    !subject && ss.webPending
      ? loadOpenWebOrders(container, pg).catch((e: Error) => {
          container.resolve<Logger>(ContainerRegistrationKeys.LOGGER).warn(`[start-map] web orders in progress not read: ${e.message}`);
          return { orders: [] as OpenWebOrder[], truncated: false };
        })
      : Promise.resolve({ orders: [] as OpenWebOrder[], truncated: false }),
  ]);
  const pendingTruncated = open.length > MAX_OPEN_SALES || web.truncated;
  const openSales = pendingTruncated ? open.slice(0, MAX_OPEN_SALES) : open;
  const { stageOf } = await orderStages(container, openSales.filter((s) => !s.delivered_at && s.order_id).map((s) => s.order_id as string));

  const agg = aggregateSales(sales.lines, sales.econ, pr, access);
  // F14: the eight boxes of «Ahora mismo» are read from ONE set of rows (nowSetsOf); `/start-map/detail` returns those same rows.
  const sets = nowSetsOf({ today: pr.today, open: openSales, stageOf, web: web.orders, approvals, tills, lines: sales.lines, days: { yesterday: pr.ranges.yesterday, today: pr.ranges.today }, ownSellerId: ss.ownSellerId, collectStores: ss.collectStores });
  const pend = { pending: pendingOfSets(sets), byStore: storePendingOf(sets) };

  const storeRows: StartMapStore[] = [];
  if (ss.showStores) {
    const wanted = ss.sales.stores ?? [...stores.filter((s) => s.is_active).map((s) => s.id), "web"];
    // The web shop run as a store of the panel (lib/online-store.ts): ONE row,
    // the web's, with that store's code, name and color — and whatever its own
    // till sold folded into it — instead of «WEB» plus an empty store.
    const online = pickOnlineStore(stores);
    const folded = online && wanted.includes("web") && wanted.includes(online.id) ? online.id : null;
    for (const id of wanted) {
      if (id === folded) continue;
      const est = id === "web" ? online : stores.find((s) => s.id === id);
      if (id !== "web" && !est) continue;
      const keys = id === "web" && folded ? ["web", folded] : [id];
      const sum = (pick: (k: string) => number | undefined) => keys.reduce((n, k) => n + (pick(k) ?? 0), 0);
      storeRows.push({
        id,
        code: est?.code ?? "WEB",
        name: est?.name ?? "",
        color: est?.color ?? null,
        today_cents: sum((k) => agg.byStore.get(k)?.today_cents),
        week_cents: sum((k) => agg.byStore.get(k)?.week_cents),
        month_cents: sum((k) => agg.byStore.get(k)?.month_cents),
        on_street_cents: sum((k) => pend.byStore.get(k)?.on_street_cents),
        in_lab: sum((k) => pend.byStore.get(k)?.in_lab),
        to_deliver: sum((k) => pend.byStore.get(k)?.to_deliver),
      });
    }
    storeRows.sort((a, b) => b.month_cents - a.month_cents || a.code.localeCompare(b.code));
  }

  // "My commission this month" is the CALLER's own, so it only goes out when
  // the lines aggregated are the caller's own sales. An owner's map covers
  // every store: showing the chain's whole commission bill under `me` read as
  // the owner's personal commission.
  const ownLines = !subject && ss.ownSellerId !== null && ss.ownSellerId === scope.user_id;
  const homeId = scope.seller?.establishment_id ?? (ss.collectStores && ss.collectStores.length === 1 && ss.collectStores[0] !== "-" ? ss.collectStores[0] : null);
  const home = homeId ? stores.find((s) => s.id === homeId) ?? null : null;
  const subjectStore = subject?.establishment_id ? stores.find((s) => s.id === subject.establishment_id) ?? null : null;

  return {
    today: pr.today,
    periods: agg.periods,
    pending: pend.pending,
    stores: storeRows,
    me: {
      role: scope.role,
      seller_code: scope.seller_code,
      store_code: home?.code ?? null,
      store_name: home?.name ?? null,
      store_color: home?.color ?? null,
      commission_month_cents: ownLines && access.commission ? agg.periods.this_month.commission_cents : null,
    },
    subject: subject
      ? {
        id: subject.id,
        code: subject.code,
        name: subject.name,
        active: subject.active,
        user_id: subject.user_id,
        store_id: subject.establishment_id,
        store_code: subjectStore?.code ?? null,
        store_name: subjectStore?.name ?? null,
        color: subjectStore?.color ?? null,
        commission_pct: subject.commission_pct,
        by_source: sources,
      }
      : null,
    access,
    truncated: sales.truncated,
    pending_truncated: pendingTruncated,
  };
}

// ── Detail of «Ahora mismo» (F14) ────────────────────────────────────────────

/** Rows per page of the detail: default and ceiling. */
export const NOW_DETAIL_DEFAULT_LIMIT = 50;
export const NOW_DETAIL_MAX_LIMIT = 200;

/** Where a row happened: the store (the online store for a web order). */
export interface NowStoreRef {
  store_id: string | null;
  store_code: string | null;
  store_name: string | null;
}

/**
 * A row of the lab / to-deliver / overdue / street lists and of «Ventas de ayer / hoy»: one till sale or online order.
 * Money in cents. `patient_name` is personal data: the panel keeps this response in memory only. No clinical data, no prescription.
 */
export interface NowOrderRow extends NowStoreRef {
  /** `sale` = a till sale (pos_sale); `web_order` = an online order. */
  kind: "sale" | "web_order";
  sale_id: string | null;
  order_id: string | null;
  /** The store's ticket number («Op1-000123»); null for a web order. */
  number: string | null;
  /** The Medusa order number (the web order's); null when unknown. */
  display_id: number | null;
  channel: "pos" | "web";
  /** When the sale was made (ISO) and its day in the store's calendar (America/Chicago). */
  sold_at: string | null;
  sold_date_local: string | null;
  /** The order's stage and since when; null for the day lists and for sales whose order was not read. */
  stage: OrderStage | null;
  stage_since: string | null;
  days_in_stage: number | null;
  promised_on: string | null;
  /** Whole days past the promised day while a balance is owed; null otherwise. */
  days_overdue: number | null;
  /** The value of the sale (for the day lists: what its lines charged that day). */
  total_cents: number;
  /** What the customer still owes (0 for a web order, which is paid when placed). */
  balance_cents: number;
  patient_name: string | null;
}

/** A discount waiting for the owner. */
export interface NowApprovalRow extends NowStoreRef {
  id: string;
  /** `below_minimum` = under the minimum price; `over_limit` = above the seller's discount limit. */
  type: "below_minimum" | "over_limit";
  requested_by: string;
  requested_by_name: string | null;
  discount_pct: number;
  list_cents: number;
  total_cents: number;
  /** What the discount forgives: list price minus agreed price. */
  amount_cents: number;
  created_at: string | null;
  expires_at: string | null;
}

/** A register still open. */
export interface NowTillRow extends NowStoreRef {
  id: string;
  opened_at: string | null;
  opened_by: string | null;
  opened_by_name: string | null;
  opening_cents: number;
  /** The cash its ledger says should be in the drawer now (opening + Σ in − Σ out). */
  expected_cents: number;
}

export type NowRow = NowOrderRow | NowApprovalRow | NowTillRow;

/** The detail of one box: the whole set's count and money (identical to the strip's figure) and one page of its rows. */
export interface NowDetail {
  kind: NowKind;
  store: string;
  /** Rows of the WHOLE set — the number the box shows. */
  count: number;
  /** The box's money for the whole set (see NowFigure). */
  amount_cents: number;
  /** What customers still owe on the set (lab and to-deliver: the «por cobrar»). */
  balance_cents: number;
  rows: NowRow[];
  limit: number;
  offset: number;
  /** The lists were cut at their read caps (`pending_truncated` / too many lines): count and money are then partial, as in the strip. */
  partial: boolean;
}

/** What the row builders need to name a store, a patient and a stage. */
export interface NowRowContext {
  today: string;
  tz: string;
  stores: ReadonlyArray<Pick<EstablishmentRow, "id" | "code" | "name">>;
  /** The online store (lib/online-store.ts); a web order is shown under it. */
  online: { id: string; code: string; name: string } | null;
  stageInfo: ReadonlyMap<string, StageInfo>;
  patients: ReadonlyMap<string, string>;
}

const isoOf = (v: unknown): string | null => (v ? new Date(v as string).toISOString() : null);

function storeRefOf(ctx: NowRowContext, id: string | null, web = false): NowStoreRef {
  if (web) return { store_id: ctx.online?.id ?? "web", store_code: ctx.online?.code ?? "WEB", store_name: ctx.online?.name ?? null };
  const s = id ? ctx.stores.find((x) => x.id === id) : undefined;
  return { store_id: id, store_code: s?.code ?? null, store_name: s?.name ?? null };
}

/** Whole days from the local day of `iso` to `today`, never negative; null without a date. */
function daysSince(iso: string | null, ctx: Pick<NowRowContext, "today" | "tz">): number | null {
  if (!iso) return null;
  return Math.max(0, daysBetween(localParts(new Date(iso), ctx.tz).date, ctx.today));
}

/** The row of an entry of the lab / to-deliver / overdue / street lists. Pure. */
export function orderRowOf(e: OrderEntry, ctx: NowRowContext): NowOrderRow {
  if (e.src === "web") {
    const o = e.web;
    const since = stageSince(o.stage_history, o.stage) ?? o.created_at ?? null;
    return {
      kind: "web_order",
      sale_id: null,
      order_id: o.id,
      number: null,
      display_id: o.display_id ?? null,
      channel: "web",
      ...storeRefOf(ctx, null, true),
      sold_at: o.created_at ?? null,
      sold_date_local: o.created_at ? localParts(new Date(o.created_at), ctx.tz).date : null,
      stage: o.stage,
      stage_since: since,
      days_in_stage: daysSince(since, ctx),
      promised_on: null,
      days_overdue: null,
      total_cents: o.total_cents,
      balance_cents: 0,
      patient_name: o.customer_name ?? null,
    };
  }
  const s = e.sale;
  const info = s.order_id ? ctx.stageInfo.get(s.order_id) : undefined;
  const stage = info && info.stage !== "terminal" ? info.stage : null;
  const since = stage ? info?.since ?? null : null;
  const late = s.promised_on && s.promised_on < ctx.today && s.balance_cents > 0 ? daysBetween(s.promised_on, ctx.today) : null;
  return {
    kind: "sale",
    sale_id: s.id,
    order_id: s.order_id,
    number: s.number ?? null,
    display_id: null,
    channel: "pos",
    ...storeRefOf(ctx, s.establishment_id),
    sold_at: s.created_at ?? null,
    sold_date_local: s.created_at ? localParts(new Date(s.created_at), ctx.tz).date : null,
    stage,
    stage_since: since,
    days_in_stage: daysSince(since, ctx),
    promised_on: s.promised_on,
    days_overdue: late,
    total_cents: s.total_cents,
    balance_cents: s.balance_cents,
    patient_name: s.customer_id ? ctx.patients.get(s.customer_id) ?? null : null,
  };
}

/** What the day lists need from the sale / order behind each row (looked up for the page only). */
export interface DayRowLookup {
  number: string | null;
  display_id: number | null;
  sold_at: string | null;
  balance_cents: number;
  customer_id: string | null;
}

/** The row of an order of «Ventas de ayer / hoy». Pure. */
export function dayRowOf(r: SalesDayRow, look: DayRowLookup | undefined, ctx: NowRowContext): NowOrderRow {
  const web = r.channel === "web";
  return {
    kind: web ? "web_order" : "sale",
    sale_id: r.sale_id,
    order_id: r.order_id,
    number: look?.number ?? null,
    display_id: look?.display_id ?? null,
    channel: web ? "web" : "pos",
    ...storeRefOf(ctx, r.establishment_id, web),
    sold_at: look?.sold_at ?? null,
    sold_date_local: r.sold_date_local,
    stage: null,
    stage_since: null,
    days_in_stage: null,
    promised_on: null,
    days_overdue: null,
    total_cents: r.total_cents,
    balance_cents: look?.balance_cents ?? 0,
    patient_name: look?.customer_id ? ctx.patients.get(look.customer_id) ?? null : null,
  };
}

/** Sorting keys: newest first, ties by id, so a page boundary is stable between calls. Pure. */
export function sortNowSets(sets: NowSets): NowSets {
  const at = (e: OrderEntry): string => (e.src === "sale" ? e.sale.created_at ?? "" : e.web.created_at ?? "");
  const idOf = (e: OrderEntry): string => (e.src === "sale" ? e.sale.id : e.web.id);
  const byOrder = (a: OrderEntry, b: OrderEntry) => (at(a) < at(b) ? 1 : at(a) > at(b) ? -1 : idOf(a) < idOf(b) ? -1 : 1);
  const byDay = (a: SalesDayRow, b: SalesDayRow) => (a.sold_date_local !== b.sold_date_local ? (a.sold_date_local < b.sold_date_local ? 1 : -1) : a.hour !== b.hour ? b.hour - a.hour : a.order_id < b.order_id ? -1 : 1);
  return {
    lab: [...sets.lab].sort(byOrder),
    to_deliver: [...sets.to_deliver].sort(byOrder),
    overdue: [...sets.overdue].sort(byOrder),
    street: [...sets.street].sort(byOrder),
    approvals: [...sets.approvals].sort((a, b) => ((a.created_at ?? "") < (b.created_at ?? "") ? 1 : (a.created_at ?? "") > (b.created_at ?? "") ? -1 : a.id < b.id ? -1 : 1)),
    open_tills: [...sets.open_tills].sort((a, b) => ((a.opened_at ?? "") < (b.opened_at ?? "") ? -1 : (a.opened_at ?? "") > (b.opened_at ?? "") ? 1 : a.id < b.id ? -1 : 1)),
    yesterday: [...sets.yesterday].sort(byDay),
    today: [...sets.today].sort(byDay),
  };
}

/** Names of the customers (patients) behind `ids`: «first last», else their email. Personal data: memory only in the panel. */
async function patientNames(pg: Knex, ids: string[]): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  const list = [...new Set(ids.filter(Boolean))];
  if (!list.length) return out;
  const rows = (await pg("customer").whereIn("id", list).select("id", "first_name", "last_name", "email")) as Array<Record<string, unknown>>;
  for (const c of rows) {
    const name = [c.first_name, c.last_name].filter(Boolean).join(" ").trim() || (c.email ? String(c.email) : "");
    if (name) out.set(String(c.id), name);
  }
  return out;
}

/** Clamps `limit` / `offset` of the detail route: 1…200 (default 50) and ≥ 0. Pure. */
export function nowPage(limit: unknown, offset: unknown): { limit: number; offset: number } {
  const l = Math.floor(Number(limit));
  const o = Math.floor(Number(offset));
  return { limit: Number.isFinite(l) && l > 0 ? Math.min(l, NOW_DETAIL_MAX_LIMIT) : NOW_DETAIL_DEFAULT_LIMIT, offset: Number.isFinite(o) && o > 0 ? o : 0 };
}

/**
 * The exact rows of one box of «Ahora mismo» (GET /admin/pos/start-map/detail). Same scope as `startMap` (`resolveStartScope`), same
 * loaders (`loadOpenSales`, `loadOpenWebOrders`, `loadApprovals`, `loadTills`, `loadLines`) and the same `nowSetsOf` — the box's figure in
 * the strip is `nowFigureOf` over those very sets, so `count` and `amount_cents` here ARE the figure. Only the page asked for is
 * enriched (store, patient, stage, days), so a box with hundreds of rows stays cheap. Throws PosError `bad_kind` (400),
 * `forbidden_store` (403), `forbidden_role` (403). Read only.
 */
export async function startDetail(
  container: MedusaContainer,
  scope: StaffScope,
  stores: EstablishmentRow[],
  kind: string,
  storeParam: string,
  pageParams: { limit?: unknown; offset?: unknown } = {}
): Promise<NowDetail> {
  if (!(NOW_KINDS as readonly string[]).includes(kind)) throw new PosError("bad_kind", 400);
  const k = kind as NowKind;
  const page = nowPage(pageParams.limit, pageParams.offset);
  const pg = pgOf(container);
  const tz = tenant().timezone;
  const now = new Date();
  const local = localParts(now, tz);
  const pr = periodRanges(local.date, local.weekday);
  const ss = resolveStartScope(scope, stores, storeParam);
  const seller = ss.ownSellerId !== null;
  const storeLabel = (storeParam || "all").trim() || "all";

  const input: NowInput = { today: pr.today, ownSellerId: ss.ownSellerId, collectStores: ss.collectStores };
  let partial = false;
  const stageInfo = new Map<string, StageInfo>();
  if (k === "lab" || k === "to_deliver" || k === "overdue" || k === "street") {
    const needWeb = (k === "lab" || k === "to_deliver") && ss.webPending;
    const [open, web] = await Promise.all([
      loadOpenSales(pg, seller ? ss.collectStores : ss.pendingStores, ss.ownSellerId),
      needWeb
        ? loadOpenWebOrders(container, pg).catch((e: Error) => {
            container.resolve<Logger>(ContainerRegistrationKeys.LOGGER).warn(`[start-map] web orders in progress not read: ${e.message}`);
            return { orders: [] as OpenWebOrder[], truncated: false };
          })
        : Promise.resolve({ orders: [] as OpenWebOrder[], truncated: false }),
    ]);
    partial = open.length > MAX_OPEN_SALES || web.truncated;
    const openSales = partial ? open.slice(0, MAX_OPEN_SALES) : open;
    const stages = await orderStages(container, openSales.filter((s) => !s.delivered_at && s.order_id).map((s) => s.order_id as string));
    for (const [id, i] of stages.info) stageInfo.set(id, i);
    input.open = openSales;
    input.stageOf = stages.stageOf;
    input.web = web.orders;
  } else if (k === "approvals") {
    input.approvals = await loadApprovals(pg, ss, now, seller ? scope.user_id : null);
  } else if (k === "open_tills") {
    input.tills = await loadTills(pg, ss, true);
  } else {
    const range = pr.ranges[k];
    const filter: AnalyticsFilter = { from: range.from, to: range.to, stores: ss.sales.stores, sellers: ss.sales.sellers, sellerCodes: ss.sales.sellerCodes ?? null };
    const loaded = await loadLines(pg, filter, tz);
    partial = loaded.truncated;
    input.lines = loaded.lines;
    input.days = { yesterday: pr.ranges.yesterday, today: pr.ranges.today };
  }

  const sets = sortNowSets(nowSetsOf(input));
  const figure = nowFigureOf(sets, k);
  const online = pickOnlineStore(stores);
  const ctx: NowRowContext = { today: pr.today, tz, stores, online, stageInfo, patients: new Map() };
  let rows: NowRow[];

  if (k === "approvals") {
    const slice = sets.approvals.slice(page.offset, page.offset + page.limit);
    const names = await staffNames(container, pg, [...new Set(slice.map((a) => a.requested_by))]).catch(() => new Map<string, string>());
    rows = slice.map((a) => ({
      id: a.id,
      type: a.below_minimum ? "below_minimum" : "over_limit",
      ...storeRefOf(ctx, a.establishment_id),
      requested_by: a.requested_by,
      requested_by_name: names.get(a.requested_by) ?? null,
      discount_pct: a.discount_pct,
      list_cents: a.list_cents,
      total_cents: a.total_cents,
      amount_cents: approvalAmountCents(a),
      created_at: a.created_at,
      expires_at: a.expires_at,
    }));
  } else if (k === "open_tills") {
    const slice = sets.open_tills.slice(page.offset, page.offset + page.limit);
    const names = await staffNames(container, pg, [...new Set(slice.map((t) => t.opened_by).filter((v): v is string => Boolean(v)))]).catch(() => new Map<string, string>());
    rows = slice.map((t) => ({
      id: t.id,
      ...storeRefOf(ctx, t.establishment_id),
      opened_at: t.opened_at,
      opened_by: t.opened_by,
      opened_by_name: t.opened_by ? names.get(t.opened_by) ?? null : null,
      opening_cents: t.opening_cents,
      expected_cents: t.expected_cents,
    }));
  } else if (k === "yesterday" || k === "today") {
    const slice = sets[k].slice(page.offset, page.offset + page.limit);
    const saleIds = [...new Set(slice.map((r) => r.sale_id).filter((v): v is string => Boolean(v)))];
    const webIds = slice.filter((r) => r.channel === "web").map((r) => r.order_id);
    const [saleRows, orderRows] = await Promise.all([
      saleIds.length ? (pg("pos_sale").whereIn("id", saleIds).select("id", "number", "created_at", "customer_id", "balance_cents") as Promise<Array<Record<string, unknown>>>) : Promise.resolve([]),
      webIds.length ? (pg("order").whereIn("id", webIds).select("id", "display_id", "created_at", "customer_id") as Promise<Array<Record<string, unknown>>>) : Promise.resolve([]),
    ]);
    const look = new Map<string, DayRowLookup>();
    const sold = new Map(saleRows.map((r) => [String(r.id), r]));
    const ords = new Map(orderRows.map((r) => [String(r.id), r]));
    for (const r of slice) {
      const sale = r.sale_id ? sold.get(r.sale_id) : undefined;
      const ord = r.channel === "web" ? ords.get(r.order_id) : undefined;
      if (sale) look.set(r.order_id, { number: sale.number ? String(sale.number) : null, display_id: null, sold_at: isoOf(sale.created_at), balance_cents: Number(sale.balance_cents) || 0, customer_id: (sale.customer_id as string | null) ?? null });
      else if (ord) look.set(r.order_id, { number: null, display_id: ord.display_id == null ? null : Number(ord.display_id), sold_at: isoOf(ord.created_at), balance_cents: 0, customer_id: (ord.customer_id as string | null) ?? null });
    }
    const patients = await patientNames(pg, [...look.values()].map((l) => l.customer_id).filter((v): v is string => Boolean(v)));
    const full: NowRowContext = { ...ctx, patients };
    rows = slice.map((r) => dayRowOf(r, look.get(r.order_id), full));
  } else {
    const slice = sets[k].slice(page.offset, page.offset + page.limit);
    const patients = await patientNames(pg, slice.map((e) => (e.src === "sale" ? e.sale.customer_id ?? "" : "")));
    const full: NowRowContext = { ...ctx, patients };
    rows = slice.map((e) => orderRowOf(e, full));
  }

  return { kind: k, store: storeLabel, count: figure.count, amount_cents: figure.amount_cents, balance_cents: figure.balance_cents, rows, limit: page.limit, offset: page.offset, partial };
}
