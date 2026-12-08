/**
 * T21 · THE MONTHLY STATEMENT OF ONE STORE — one document, all computed here, the panel only paints it.
 * F3/FC-3: its break-even is breakEvenCents() of store-costs.ts, the same one the other two use.
 *
 *   A. Estado de resultados (ACCRUAL / devengado): the canonical cascade of lib/finance-waterfall.ts
 *      (gross → tax → net → cost of goods → gross profit → variable expenses → contribution → fixed → result),
 *      cost of goods ONE LINE PER TYPE (frames, lenses, photochromic, AR, lab, per-sale, other), fixed expenses grouped
 *      by category with every item on its own line, and the month's TOTAL COST (= cost of goods + variable + fixed).
 *   B. Pagos del mes (CASH): what has to be PAID this month, item by item, by frequency and `starts_on`. It is
 *      informative: it never changes the result.
 *   C. Prorrateo y amortización: for every non-monthly or amortized item, where it is in its cycle.
 *   D. Metadata + `reconciliation`: every total checked against `monthPnlOf` (the very function behind
 *      GET /admin/store-costs/pnl) and against the waterfall, to the cent.
 *
 * NOTHING here re-implements the engine: the monthly charge of an item is the ledger's own (`monthlyCharge`,
 * `spreadCents`, `allocateShared`, `inValidity` from lib/store-costs.ts, read through `EntityMonth.costs`); this file
 * arranges those cents and adds the cash view. Pure: `buildStoreMonthStatement` does no I/O; `storeMonthStatement`
 * (bottom) loads the ledger once for the month and the previous one.
 *
 * Money out is DOLLARS (two decimals, cents ÷ 100 once), like every other /admin/store-costs route.
 *
 * Cash rule (section B), per frequency — the engine only has the normalised monthly factor, so cash is counted on the
 * calendar from `starts_on` (its day is the estimated payment day; the system stores no «día de pago»):
 *   monthly            its amount, every month of its validity
 *   daily              amount × days of the month on/after starts_on
 *   weekly / biweekly  amount × occurrences starts_on + 7k / + 14k that fall in the month
 *   quarterly / annual the FULL amount only in the month that is a 3 / 12-month anniversary of starts_on, 0 the rest
 *   one_time           the FULL amount in the month of starts_on (also when it is amortised over N months)
 * The validity is read by month, like the engine (an item ending on the 10th still counts the whole last month).
 * Per-sale items are material handed over with a sale (cost of goods): they have no payment of their own here.
 * A shared item pays the store's share with the SAME weights the ledger used for its accrual.
 *
 * THE MONTHS ARE NOT FROZEN (owner, 6-dic-2026: «los meses, los cierres de mes o el reporte del mes sí tiene que poder
 * modificarse […] hay que facilitar la inserción del ticket de venta en el mes que corresponde»): this document is
 * recomputed on every request and nothing here blocks a month. In exchange, `late_entries` (lib/late-entries.ts) is the
 * audit trail: which sales entered a month AFTER it ended, when and who. It is read only and informative — a subset of
 * sales already counted in section A — so it changes no figure and no reconciliation.
 */
/*
 * ── Guía en español (FD · 6-dic-2026) ──
 * Qué es: el estado mensual de UNA tienda (T21): un solo documento calculado aquí y que el panel solo pinta (pestaña «Estado de cuenta»,
 *   GET /admin/store-costs/statement). Secciones: A estado de resultados devengado (la cascada canónica, con el costo de lo vendido
 *   UNA LÍNEA POR TIPO y los gastos fijos agrupados por categoría con cada partida); B pagos del mes en efectivo (a pagar según
 *   frecuencia y fecha de inicio; informativo, nunca cambia el resultado); C prorrateo y amortización (en qué punto de su ciclo está
 *   cada partida no mensual); D metadatos y `reconciliation`: cada total comparado, al centavo, con `monthPnlOf` (store-pnl.ts, lo que
 *   devuelve /admin/store-costs/pnl) y con la cascada.
 * Reglas: el punto de equilibrio sale de breakEvenCents() de store-costs.ts (el mismo en las tres pantallas); una partida compartida
 *   cobra a cada tienda su parte y a la cadena una sola vez; nada aquí se llama «pagado»: el sistema no registra pagos a proveedores.
 * F10 (6-dic-2026): los meses NO se congelan (decisión del dueño). `late_entries` = rastro de las ventas que entraron a un mes
 *   después de terminar (lib/late-entries.ts): solo lectura, informativo, no cambia ninguna cifra; null = no se pudo leer.
 * Quién lo usa: rutas /admin/store-costs/statement y /admin/store-costs/journal, store-accounts.ts y journal.ts.
 * Pruebas: tests/store-month-statement.test.ts, tests/break-even-unified.test.ts, tests/pnl-breakdown.test.ts, tests/late-entries.test.ts.
 */
import type { MedusaContainer } from "@medusajs/framework/types";
import { COST_TYPES, type CostType } from "./costing";
import { localParts } from "./alerts";
import { emptyParts, type Waterfall } from "./finance-waterfall";
import { bucketSum, cogsTypeOfConcept, lastDayOf, loadLedger, type CostCharge, type EntityMonth, type LedgerItem } from "./financial-statement";
import { PosError } from "./pos-data";
import { loadLateEntries, type LateEntries } from "./late-entries";
import { isEnabled, type CostToggleRow } from "./store-cost-toggle";
import { loadPeriod, sumEntities, type PeriodData } from "./store-period";
import { allocateShared, breakEvenCents, COST_CATEGORIES, inValidity, MONTHLY_FACTOR, monthlyCharge, spreadCents, type CostFrequency } from "./store-costs";
import { tenant } from "./tenant";
import { loadAffiliateStatement, type AffiliateStatement } from "./affiliate-statement";

const d = (cents: number) => Math.round(cents) / 100;
const pct1 = (part: number, whole: number): number | null => (whole > 0 ? Math.round((part / whole) * 1000) / 10 : null);
const monthIndex = (ym: string) => Number(ym.slice(0, 4)) * 12 + Number(ym.slice(5, 7)) - 1;
const ymOf = (i: number) => `${Math.floor(i / 12)}-${String((i % 12) + 1).padStart(2, "0")}`;
export const previousMonthOf = (month: string): string => ymOf(monthIndex(month) - 1);
const daysIn = (month: string) => Number(lastDayOf(month).slice(8, 10));

// ── Line shapes ──────────────────────────────────────────────────────────────

/** An amount with its weight in the net income and its change against the previous month (dollars). */
export interface StmtAmount {
  amount: number;
  /** % of the month's net income (one decimal); null when there is no income. */
  pct: number | null;
  /** The previous month's amount for the same line (0 when it had none). */
  prev: number;
  /** amount − prev. */
  variation: number;
  /** variation ÷ |prev| in %, one decimal; null when prev is 0. */
  variation_pct: number | null;
}

export interface CogsTypeLine extends StmtAmount {
  type: CostType;
  /** Quantity of pieces / jobs charged and number of sales that carried the type. */
  units: number;
  sales: number;
  /** amount ÷ units (dollars); null without units. */
  avg_cost: number | null;
  /** Share of the cost of goods (one decimal). */
  share_pct: number | null;
  detail: Array<{ label: string; amount: number; units: number }>;
}

export interface FixedItemLine extends StmtAmount {
  item_id: string;
  description: string | null;
  vendor: string | null;
  category: string;
  tax_category: string | null;
  bucket: "fixed" | "shared";
  frequency: CostFrequency;
  /** The item's amount as the owner typed it («Anual $1,956.00»). */
  original_amount: number;
  /** Where this month falls in its cycle: month n of N (annual 12, quarterly 3, amortised one-time N); null for monthly and by-the-day frequencies. */
  period: { n: number; of: number } | null;
  /** Shared item: the store's part of the item's whole charge this month. */
  shared: { method: "percent" | "sales"; share_pct: number | null; item_month_total: number } | null;
  starts_on: string;
  ends_on: string | null;
}

export interface FixedGroup {
  category: string;
  subtotal: StmtAmount;
  items: FixedItemLine[];
}

export interface PaymentRow {
  item_id: string;
  description: string | null;
  vendor: string | null;
  category: string;
  frequency: CostFrequency;
  bucket: "fixed" | "variable" | "shared";
  /** Dates (YYYY-MM-DD) of the payments in the month, estimated from `starts_on`. */
  dates: string[];
  occurrences: number;
  /** One payment of the item (the item's own amount). */
  each: number;
  /** What the STORE pays this month (its share when the item is shared). */
  to_pay: number;
  /** What the store accrues for the item this month (section A). */
  accrued: number;
  /** to_pay − accrued: positive = paid ahead (prepayment), negative = paid earlier / amortised. */
  difference: number;
  shared: { method: "percent" | "sales"; share_pct: number | null } | null;
  /** `prepaid` (a lump sum paid now, accrued over many months), `amortized`, `none_this_month` (accrues, nothing to pay), `regular`. */
  kind: "regular" | "prepaid" | "amortized" | "none_this_month";
}

export interface ScheduleRow {
  item_id: string;
  description: string | null;
  vendor: string | null;
  frequency: CostFrequency;
  /** The item's full amount (the payment of its cycle, or the amount to amortise). */
  total: number;
  starts_on: string;
  ends_on: string | null;
  /** Months of the cycle (annual 12, quarterly 3, amortised N); null for the by-the-day frequencies. */
  months: number | null;
  /** The store's part of this month's installment, and the item's whole installment. */
  installment: number;
  installment_item: number;
  position: { n: number; of: number } | null;
  /** Of the item's cycle: accrued up to and including this month, and still to accrue. */
  accrued_to_date: number | null;
  balance: number | null;
  progress_pct: number | null;
  last_payment: string | null;
  next_payment: string | null;
  pays_this_month: boolean;
  recurrent: boolean;
  shared: boolean;
}

export interface StmtNote {
  code: string;
  severity: "info" | "warn";
  text: string;
  count?: number;
  amount?: number;
}

export interface StmtCheck {
  id: string;
  a: number;
  b: number;
  diff: number;
}

export interface StoreMonthStatement {
  meta: {
    store: { id: string; code: string; name: string; kind: string };
    month: string;
    /** The span the statement covers: one month of one store, or several months and/or the whole chain (consolidated). */
    scope: { from: string; to: string; months: number; consolidated: boolean; previous: { from: string; to: string } };
    previous_month: string;
    /** Whether the previous month had any figure at all (otherwise «anterior» columns read «—»). */
    previous_available: boolean;
    generated_at: string;
    generated_local: string;
    timezone: string;
    currency: string;
    business: { name: string; legal_name: string };
  };
  // A.1
  income: { gross: StmtAmount; sales_tax: StmtAmount; net: StmtAmount; sales_count: { value: number; prev: number }; avg_ticket: { value: number | null; prev: number | null } };
  // A.2
  cogs: {
    lines: CogsTypeLine[];
    /** Orders whose material cost the owner typed by hand: the difference with what the rules computed (shown apart, never hidden). */
    manual_adjustment: StmtAmount | null;
    total: StmtAmount;
    undefined_lines: number;
    frame_excluded: { sales: number; amount: number };
  };
  gross_profit: StmtAmount;
  // A.3
  variable: {
    lines: Array<StmtAmount & { key: string; label: string; items?: Array<{ item_id: string; description: string | null; vendor: string | null; amount: number }> }>;
    total: StmtAmount;
  };
  contribution: StmtAmount;
  // A.4
  fixed: { groups: FixedGroup[]; total: StmtAmount };
  // A.5
  result: StmtAmount;
  break_even: { sales: number | null; reached: boolean | null; gap: number | null };
  // A.6
  total_cost: StmtAmount;
  // B
  payments: {
    items: PaymentRow[];
    total_to_pay: number;
    /** Accrued by the same items this month (fixed + shared + variable by hand) and the difference. */
    accrued_items: number;
    difference: number;
    reconciliation: { accrued_fixed: number; accrued_variable_items: number; accrued_items: number; paid: number; difference: number };
    /** What the system could not put in «a pagar» (no data): seller commissions and material purchases. */
    unavailable: Array<{ code: string; accrued?: number }>;
  };
  // C
  schedule: ScheduleRow[];
  // D
  notes: StmtNote[];
  reconciliation: { ok_reconciles: boolean; checks: StmtCheck[]; differences: StmtCheck[] };
  ok_reconciles: boolean;
  /**
   * F10: sales of the span that entered AFTER their month ended (the months are never frozen). Read only and informative:
   * a subset of sales already counted above, it changes no figure. Added by `storeStatement`; null = it could not be read.
   */
  late_entries?: LateEntries | null;
  /** F19: the "Afiliados" block (accrued, paid, failed, pending at close, per promoter). Only when the online store is in view; null = it could not be read. */
  affiliates?: AffiliateStatement | null;
}

// ── Pure helpers: cost of goods by type ──────────────────────────────────────

export { cogsTypeOfConcept };

interface CogsByType {
  cents: Record<CostType, number>;
  units: Record<CostType, number>;
  orders: Record<CostType, number>;
  detail: Record<CostType, Array<{ label: string; cents: number; units: number }>>;
}

const zeroBy = <T,>(v: () => T) => Object.fromEntries(COST_TYPES.map((t) => [t, v()])) as Record<CostType, T>;

/** The month's cost of goods by type, from the ledger's concept lines; any residue the lines do not carry goes to `other`. Pure; cents. */
export function cogsByTypeOf(e: Pick<EntityMonth, "cogs" | "cogs_lines">): CogsByType {
  const out: CogsByType = { cents: zeroBy(() => 0), units: zeroBy(() => 0), orders: zeroBy(() => 0), detail: zeroBy(() => []) };
  let seen = 0;
  for (const [key, row] of Object.entries(e.cogs_lines ?? {})) {
    const type = cogsTypeOfConcept(key, row.line);
    out.cents[type] += row.cents;
    out.units[type] += row.qty ?? 0;
    out.orders[type] += row.orders ?? 0;
    out.detail[type].push({ label: row.label, cents: row.cents, units: row.qty ?? 0 });
    seen += row.cents;
  }
  const residue = e.cogs.total - seen;
  if (residue) out.cents.other += residue;
  for (const t of COST_TYPES) out.detail[t].sort((a, b) => b.cents - a.cents || a.label.localeCompare(b.label));
  return out;
}

// ── Pure helpers: cycles and cash ────────────────────────────────────────────

/** Add whole months to a YYYY-MM-DD, clamping the day (31 Jan + 1 month = 28/29 Feb). */
export function addMonthsTo(ymd: string, months: number): string {
  const idx = monthIndex(ymd.slice(0, 7)) + months;
  const ym = ymOf(idx);
  const day = Math.min(Number(ymd.slice(8, 10)) || 1, daysIn(ym));
  return `${ym}-${String(day).padStart(2, "0")}`;
}

const addDays = (ymd: string, n: number): string => new Date(Date.parse(`${ymd}T00:00:00Z`) + n * 86400_000).toISOString().slice(0, 10);

type ItemLike = Pick<LedgerItem, "frequency" | "starts_on" | "ends_on" | "amortize_months" | "amount_cents" | "active" | "per_sale" | "establishment_id" | "allocation" | "kind">;

/** Months since the item started, in the month `month` (0 = its first month). */
const sinceStart = (item: Pick<ItemLike, "starts_on">, month: string) => monthIndex(month) - monthIndex(item.starts_on.slice(0, 7));

/** Length of an item's cycle in months, or null when it has none (by-the-day frequencies, monthly). */
export function cycleMonths(item: Pick<ItemLike, "frequency" | "amortize_months">): number | null {
  if (item.frequency === "annual") return 12;
  if (item.frequency === "quarterly") return 3;
  if (item.frequency === "one_time") return item.amortize_months && item.amortize_months > 1 ? item.amortize_months : 1;
  return null;
}

/** Month n of N of an item's cycle (annual 12, quarterly 3, amortised one-time N); null when it has none or the cycle is over. */
export function cyclePosition(item: Pick<ItemLike, "frequency" | "amortize_months" | "starts_on">, month: string): { n: number; of: number } | null {
  const len = cycleMonths(item);
  if (!len || (item.frequency === "one_time" && len === 1)) return null;
  const i = sinceStart(item, month);
  if (i < 0) return null;
  if (item.frequency === "one_time") return i < len ? { n: i + 1, of: len } : null;
  return { n: (i % len) + 1, of: len };
}

/** The dates (YYYY-MM-DD) on which an item is paid in a month, per the cash rule at the top of this file. Pure. */
export function paymentDates(item: Pick<ItemLike, "frequency" | "starts_on" | "ends_on" | "amortize_months" | "active" | "per_sale">, month: string): string[] {
  if (item.active === false || item.per_sale) return [];
  if (!inValidity(item, month)) return [];
  const start = item.starts_on.slice(0, 10);
  const first = `${month}-01`;
  const last = lastDayOf(month);
  const i = sinceStart(item, month);
  const day = Number(start.slice(8, 10)) || 1;
  const on = (dd: number) => `${month}-${String(Math.min(dd, daysIn(month))).padStart(2, "0")}`;
  switch (item.frequency) {
    case "one_time":
      return i === 0 ? [start] : [];
    case "monthly":
      return [on(day)];
    case "quarterly":
      return i % 3 === 0 ? [on(day)] : [];
    case "annual":
      return i % 12 === 0 ? [on(day)] : [];
    case "daily": {
      const out: string[] = [];
      for (let t = start > first ? start : first; t <= last; t = addDays(t, 1)) out.push(t);
      return out;
    }
    case "weekly":
    case "biweekly": {
      const step = item.frequency === "weekly" ? 7 : 14;
      const out: string[] = [];
      let t = start;
      if (t < first) {
        const skip = Math.ceil((Date.parse(`${first}T00:00:00Z`) - Date.parse(`${t}T00:00:00Z`)) / 86400_000 / step);
        t = addDays(start, skip * step);
      }
      for (; t <= last; t = addDays(t, step)) out.push(t);
      return out;
    }
    default:
      return [];
  }
}

/** Last payment on or before the end of the month and the next one on or after its first day (null when none). */
export function paymentWindow(item: Pick<ItemLike, "frequency" | "starts_on" | "ends_on" | "amortize_months">, month: string): { last: string | null; next: string | null } {
  const start = item.starts_on.slice(0, 10);
  const first = `${month}-01`;
  const end = lastDayOf(month);
  const endMonth = item.ends_on ? item.ends_on.slice(0, 7) : null;
  const i = sinceStart(item, month);
  const day = Number(start.slice(8, 10)) || 1;
  const monthsOk = (m: number) => !endMonth || monthIndex(start.slice(0, 7)) + m <= monthIndex(endMonth);
  if (item.frequency === "one_time") return { last: start <= end ? start : null, next: start >= first ? start : null };
  if (item.frequency === "monthly") {
    const here = `${month}-${String(Math.min(day, daysIn(month))).padStart(2, "0")}`;
    if (i < 0) return { last: null, next: start };
    return { last: here, next: monthsOk(i) ? here : null };
  }
  const len = item.frequency === "annual" ? 12 : item.frequency === "quarterly" ? 3 : 0;
  if (len) {
    const lastK = i >= 0 ? Math.floor(i / len) : -1;
    const nextK = i <= 0 ? 0 : Math.ceil(i / len);
    return { last: lastK >= 0 ? addMonthsTo(start, lastK * len) : null, next: monthsOk(nextK * len) ? addMonthsTo(start, nextK * len) : null };
  }
  // daily / weekly / biweekly: the occurrences of the month itself (this file only needs «this month» for them).
  const dates = paymentDates({ ...item, active: true, per_sale: false }, month);
  return { last: dates.length ? dates[dates.length - 1] : null, next: dates.length ? dates[0] : null };
}

/** Accrued so far in the CURRENT cycle (running round, exact at the cycle's end) and what is left to accrue. Cents. */
export function cycleProgress(item: Pick<ItemLike, "frequency" | "amortize_months" | "starts_on" | "amount_cents">, month: string): { accrued: number; balance: number } | null {
  const pos = cyclePosition(item, month);
  if (!pos) return null;
  const f = item.frequency === "one_time" ? [1, pos.of] : MONTHLY_FACTOR[item.frequency as Exclude<CostFrequency, "one_time">];
  // Σ parts of the cycle up to month n = round(n × amount × num ÷ den); whole cycles (12 or 3 months, or the N of an
  // amortisation) add up to the amount exactly, so the balance reaches 0 at the last month.
  const accrued = Math.round((item.amount_cents * f[0] * pos.n) / f[1]);
  return { accrued, balance: item.amount_cents - accrued };
}

// ── Cash view (section B) and cycle table (C): one store, one month ─────────

export interface CashView {
  rows: PaymentRow[];
  schedule: ScheduleRow[];
}

type StatementItem = LedgerItem & { description?: string | null; vendor?: string | null; category?: string | null; tax_category?: string | null };

/** What ONE store pays (and where each cyclic item stands) in ONE month, unsorted. Pure. */
export function cashViewOf(args: {
  store: { id: string };
  month: string;
  cur: EntityMonth;
  items: readonly StatementItem[];
  toggles: readonly CostToggleRow[];
  activeStoreIds: readonly string[];
  weights?: ReadonlyMap<string, number>;
}): CashView {
  const { store, month, cur, items, toggles } = args;
  const carriesStore = (it: LedgerItem) => isEnabled(it.id, store.id, toggles as CostToggleRow[], "cost");
  const accrualByItem = charged(cur, ["fixed", "shared", "variable"]);
  const rows: PaymentRow[] = [];
  const schedule: ScheduleRow[] = [];
  const weightsFor = args.weights ?? new Map([[store.id, cur.net_sales]]);
  const activeIds = new Set(args.activeStoreIds);
  for (const it of items) {
    if (it.active === false || it.per_sale) continue;
    const own = Boolean(it.establishment_id);
    if (own && it.establishment_id !== store.id) continue;
    if (!carriesStore(it)) continue;
    if (!own && !activeIds.has(store.id)) continue;
    const dates = paymentDates(it, month);
    const accruedCents = accrualByItem.get(it.id) ?? 0;
    const wholePay = dates.length * Math.round(it.amount_cents);
    let toPay = wholePay;
    if (!own && wholePay) {
      toPay = allocateShared(wholePay, it.allocation, args.activeStoreIds.filter((id) => isEnabled(it.id, id, toggles as CostToggleRow[], "cost")), weightsFor as Map<string, number>).get(store.id) ?? 0;
    }
    if (!toPay && !accruedCents) continue;
    const whole = monthlyCharge(it, month);
    const sharedInfo = !own ? { method: (it.allocation?.method === "percent" ? "percent" : "sales") as "percent" | "sales", share_pct: wholePay > 0 ? Math.round((toPay / wholePay) * 1000) / 10 : whole > 0 ? Math.round((accruedCents / whole) * 1000) / 10 : null } : null;
    const bucket: PaymentRow["bucket"] = !own ? "shared" : it.kind === "fixed" ? "fixed" : "variable";
    const lumpy = it.frequency === "annual" || it.frequency === "quarterly" || (it.frequency === "one_time" && (it.amortize_months ?? 1) > 1);
    rows.push({
      item_id: it.id,
      description: it.description ?? null,
      vendor: it.vendor ?? null,
      category: String(it.category ?? "other"),
      frequency: it.frequency,
      bucket,
      dates,
      occurrences: dates.length,
      each: d(Math.round(it.amount_cents)),
      to_pay: d(toPay),
      accrued: d(accruedCents),
      difference: d(toPay - accruedCents),
      shared: sharedInfo,
      kind: toPay === 0 ? "none_this_month" : lumpy ? (it.frequency === "one_time" ? "amortized" : "prepaid") : "regular",
    });
    // C. the cycle table: every non-monthly or amortised item that accrues this month.
    if (it.frequency !== "monthly" && whole > 0) {
      const win = paymentWindow(it, month);
      const prog = cycleProgress(it, month);
      const len = cycleMonths(it);
      schedule.push({
        item_id: it.id,
        description: it.description ?? null,
        vendor: it.vendor ?? null,
        frequency: it.frequency,
        total: d(it.amount_cents),
        starts_on: it.starts_on,
        ends_on: it.ends_on ?? null,
        months: it.frequency === "one_time" && len === 1 ? 1 : len,
        installment: d(accruedCents),
        installment_item: d(whole),
        position: cyclePosition(it, month),
        accrued_to_date: prog ? d(prog.accrued) : null,
        balance: prog ? d(prog.balance) : null,
        progress_pct: prog ? pct1(prog.accrued, it.amount_cents) : null,
        last_payment: win.last,
        next_payment: win.next,
        pays_this_month: toPay > 0,
        recurrent: len === null,
        shared: !own,
      });
    }
  }
  return { rows, schedule };
}

export function sortCash(v: CashView): CashView {
  const { rows, schedule } = v;
  rows.sort((a, b) => {
    const ap = a.to_pay > 0 ? 0 : 1;
    const bp = b.to_pay > 0 ? 0 : 1;
    return ap - bp || (a.dates[0] ?? "9").localeCompare(b.dates[0] ?? "9") || String(a.description).localeCompare(String(b.description));
  });
  schedule.sort((a, b) => Number(b.pays_this_month) - Number(a.pays_this_month) || (a.next_payment ?? "9").localeCompare(b.next_payment ?? "9") || String(a.description).localeCompare(String(b.description)));

  return { rows, schedule };
}

/** The same month of several stores into one view: an item shared among them appears once, the stores' parts added up. */
export function mergeCashStores(list: readonly CashView[]): CashView {
  const rows = new Map<string, PaymentRow>();
  const sched = new Map<string, ScheduleRow>();
  for (const v of list) {
    for (const r of v.rows) {
      const cur = rows.get(r.item_id);
      if (!cur) { rows.set(r.item_id, { ...r, dates: [...r.dates], shared: r.shared ? { ...r.shared, share_pct: null } : null }); continue; }
      cur.to_pay = d(Math.round(cur.to_pay * 100) + Math.round(r.to_pay * 100));
      cur.accrued = d(Math.round(cur.accrued * 100) + Math.round(r.accrued * 100));
      cur.difference = d(Math.round(cur.to_pay * 100) - Math.round(cur.accrued * 100));
      if (!cur.dates.length) cur.dates = [...r.dates];
    }
    for (const x of v.schedule) {
      const cur = sched.get(x.item_id);
      if (!cur) { sched.set(x.item_id, { ...x }); continue; }
      cur.installment = d(Math.round(cur.installment * 100) + Math.round(x.installment * 100));
      cur.pays_this_month = cur.pays_this_month || x.pays_this_month;
    }
  }
  for (const r of rows.values()) r.kind = r.to_pay === 0 ? "none_this_month" : r.kind === "none_this_month" ? "regular" : r.kind;
  return { rows: [...rows.values()], schedule: [...sched.values()] };
}

/** Several months of one scope into one view: payments added up, the cycle table as of the LAST month. */
export function mergeCashMonths(list: readonly CashView[]): CashView {
  const rows = new Map<string, PaymentRow>();
  for (const v of list) {
    for (const r of v.rows) {
      const cur = rows.get(r.item_id);
      if (!cur) { rows.set(r.item_id, { ...r, dates: [...r.dates] }); continue; }
      cur.to_pay = d(Math.round(cur.to_pay * 100) + Math.round(r.to_pay * 100));
      cur.accrued = d(Math.round(cur.accrued * 100) + Math.round(r.accrued * 100));
      cur.difference = d(Math.round(cur.to_pay * 100) - Math.round(cur.accrued * 100));
      cur.dates = [...cur.dates, ...r.dates];
      cur.occurrences += r.occurrences;
      if (r.kind !== "none_this_month" && r.kind !== "regular") cur.kind = r.kind;
      else if (cur.kind === "none_this_month" && r.kind === "regular") cur.kind = "regular";
    }
  }
  for (const r of rows.values()) if (r.to_pay === 0) r.kind = "none_this_month";
  return { rows: [...rows.values()], schedule: list.length ? [...list[list.length - 1].schedule] : [] };
}

// ── The builder ──────────────────────────────────────────────────────────────

export interface StatementInput {
  month: string;
  store: { id: string; code: string; name: string; kind: string };
  cur: EntityMonth;
  prev: EntityMonth | null;
  items: readonly StatementItem[];
  toggles: readonly CostToggleRow[];
  activeStoreIds: readonly string[];
  /** Weights of «by sales» sharing for the month (net by store); absent = this store only. */
  weights?: ReadonlyMap<string, number>;
  generatedAt: Date;
  tz: string;
  currency: string;
  business: { name: string; legal_name: string };
  /** The same span read from `monthPnlOf` (what /admin/store-costs/pnl answers, summed over stores and months), CENTS, for the reconciliation; absent = not comparable. */
  pnl?: { net: number; net_sales_plus_shipping: number; cogs: number; variable: number; manual: number; contribution: number; fixed: number; fixed_items: number; result: number } | null;
  /** Payments and cycle table already computed (several stores or months); absent = this store and month. */
  cash?: CashView;
  /** Several stores or months: the cycle position of an item and a store's share of a shared item mean nothing, so they are left out. */
  span?: { from: string; to: string; months: number; consolidated: boolean; previous: { from: string; to: string } };
  costRulesMissing?: boolean;
}

const hasFigures = (e: EntityMonth | null): boolean => Boolean(e && (e.net_sales || e.shipping_income || e.cogs.total || e.sales_count || e.payment_fees || e.commissions || e.costs.some((c) => c.cents)));

/** One store-month in cents, in the canonical cascade (the same arithmetic as `StorePnl.waterfall`). */
interface Cents {
  gross: number; tax: number; net: number; cogs: number; gross_profit: number;
  seller_commission: number; payment_fee: number; rules: Array<{ key: string; label: string; cents: number }>; manual: number; variable: number;
  contribution: number; fixed: number; result: number; total_cost: number;
}

function centsOf(e: EntityMonth | null): Cents {
  const p = e?.wf ?? emptyParts();
  const net = p.gross - p.tax;
  const rules = p.percent_rules.map((r) => ({ key: r.key, label: r.label, cents: r.cents }));
  const manual = e ? bucketSum(e, "variable") : 0;
  const variable = p.seller_commission + p.payment_fee + rules.reduce((s, r) => s + r.cents, 0) + manual;
  const gross_profit = net - p.cogs;
  const contribution = gross_profit - variable;
  const fixed = e ? bucketSum(e, "fixed") + bucketSum(e, "shared") : 0;
  return { gross: p.gross, tax: p.tax, net, cogs: p.cogs, gross_profit, seller_commission: p.seller_commission, payment_fee: p.payment_fee, rules, manual, variable, contribution, fixed, result: contribution - fixed, total_cost: p.cogs + variable + fixed };
}

const charged = (e: EntityMonth | null, bucket: CostCharge["bucket"][]): Map<string, number> => {
  const m = new Map<string, number>();
  for (const c of e?.costs ?? []) if (c.cents && bucket.includes(c.bucket)) m.set(c.item_id, (m.get(c.item_id) ?? 0) + c.cents);
  return m;
};

export function buildStoreMonthStatement(input: StatementInput): StoreMonthStatement {
  const { month, store, cur, prev, items, toggles, tz } = input;
  const cc = centsOf(cur);
  const pc = centsOf(prev);
  const net = cc.net;
  const amt = (c: number, p: number): StmtAmount => ({ amount: d(c), pct: pct1(c, net), prev: d(p), variation: d(c - p), variation_pct: p !== 0 ? Math.round(((c - p) / Math.abs(p)) * 1000) / 10 : null });

  // ── A.2 cost of goods by type ──
  const curBy = cogsByTypeOf(cur);
  const prevBy = cogsByTypeOf(prev ?? ({ cogs: { frames: 0, lenses: 0, treatments: 0, per_order: 0, per_sale: 0, total: 0 } } as EntityMonth));
  const cogsComputed = cur.cogs.total;
  const cogsLines: CogsTypeLine[] = COST_TYPES.filter((t) => t !== "other" || curBy.cents.other !== 0 || prevBy.cents.other !== 0).map((type) => ({
    type,
    ...amt(curBy.cents[type], prevBy.cents[type]),
    units: curBy.units[type],
    sales: curBy.orders[type],
    avg_cost: curBy.units[type] > 0 ? d(Math.round(curBy.cents[type] / curBy.units[type])) : null,
    share_pct: pct1(curBy.cents[type], cc.cogs),
    detail: curBy.detail[type].map((x) => ({ label: x.label, amount: d(x.cents), units: x.units })),
  }));
  const adjust = cc.cogs - cogsComputed;
  const prevAdjust = pc.cogs - (prev?.cogs.total ?? 0);
  const frameExcludedSales = cur.wf?.frame_skipped_sales ?? 0;

  // ── A.3 variable expenses ──
  const itemById = new Map(items.map((it) => [it.id, it]));
  const manualCur = charged(cur, ["variable"]);
  const manualItems = [...manualCur.entries()].map(([id, cents]) => {
    const it = itemById.get(id);
    return { item_id: id, description: it?.description ?? null, vendor: it?.vendor ?? null, amount: d(cents) };
  }).sort((a, b) => b.amount - a.amount);
  const prevRule = new Map(pc.rules.map((r) => [r.key, r.cents]));
  const ruleKeys = [...new Map([...pc.rules, ...cc.rules].map((r) => [r.key, r.label])).entries()];
  const variableLines: StoreMonthStatement["variable"]["lines"] = [
    { key: "seller_commission", label: "seller_commission", ...amt(cc.seller_commission, pc.seller_commission) },
    { key: "payment_fee", label: "payment_fee", ...amt(cc.payment_fee, pc.payment_fee) },
    ...ruleKeys.map(([key, label]) => ({ key: `rule:${key}`, label, ...amt(cc.rules.find((r) => r.key === key)?.cents ?? 0, prevRule.get(key) ?? 0) })),
    { key: "manual", label: "manual", ...amt(cc.manual, pc.manual), items: manualItems },
  ];

  // ── A.4 fixed expenses by category ──
  const fixedCur = charged(cur, ["fixed", "shared"]);
  const fixedPrev = charged(prev, ["fixed", "shared"]);
  const bucketOf = new Map<string, "fixed" | "shared">();
  for (const c of cur.costs) if (c.bucket !== "variable") bucketOf.set(c.item_id, c.bucket);
  const groupsMap = new Map<string, FixedItemLine[]>();
  const fixedIds = new Set<string>([...fixedCur.keys(), ...fixedPrev.keys()]);
  for (const id of fixedIds) {
    const it = itemById.get(id);
    const cents = fixedCur.get(id) ?? 0;
    if (!it && !cents) continue;
    const category = String(it?.category ?? "other");
    const whole = it ? monthlyCharge(it, month) : cents;
    const multi = Boolean(input.span && (input.span.months > 1 || input.span.consolidated));
    const shared = it && !it.establishment_id && multi
      ? { method: (it.allocation?.method === "percent" ? "percent" : "sales") as "percent" | "sales", share_pct: null, item_month_total: d(cents) }
      : it && !it.establishment_id
      ? { method: (it.allocation?.method === "percent" ? "percent" : "sales") as "percent" | "sales", share_pct: whole > 0 ? Math.round((cents / whole) * 1000) / 10 : null, item_month_total: d(whole) }
      : null;
    const line: FixedItemLine = {
      item_id: id,
      description: it?.description ?? null,
      vendor: it?.vendor ?? null,
      category,
      tax_category: it?.tax_category ?? null,
      bucket: bucketOf.get(id) ?? (it?.establishment_id ? "fixed" : "shared"),
      frequency: (it?.frequency ?? "monthly") as CostFrequency,
      original_amount: d(it?.amount_cents ?? cents),
      period: it && !multi ? cyclePosition(it, month) : null,
      shared,
      starts_on: it?.starts_on ?? "",
      ends_on: it?.ends_on ?? null,
      ...amt(cents, fixedPrev.get(id) ?? 0),
    };
    (groupsMap.get(category) ?? groupsMap.set(category, []).get(category)!).push(line);
  }
  const catOrder = (c: string) => { const i = (COST_CATEGORIES as readonly string[]).indexOf(c); return i < 0 ? COST_CATEGORIES.length : i; };
  const groups: FixedGroup[] = [...groupsMap.entries()]
    .sort((a, b) => catOrder(a[0]) - catOrder(b[0]) || a[0].localeCompare(b[0]))
    .map(([category, list]) => {
      list.sort((a, b) => b.amount - a.amount || String(a.description).localeCompare(String(b.description)));
      const c = Math.round(list.reduce((s, x) => s + x.amount * 100, 0));
      const p = Math.round(list.reduce((s, x) => s + x.prev * 100, 0));
      return { category, subtotal: amt(c, p), items: list };
    })
    .filter((g) => g.items.some((x) => x.amount !== 0 || x.prev !== 0));

  // ── break-even: the panel's ONE formula (store-costs.ts breakEvenCents), fed with this statement's own cascade ──
  const beCents = breakEvenCents(cc.fixed, cc.contribution, net);

  // ── B. cash (and C, the cycle table) ──
  const cash = input.cash ?? sortCash(cashViewOf({ store, month, cur, items, toggles, activeStoreIds: input.activeStoreIds, weights: input.weights }));
  const rows = cash.rows;
  const schedule = cash.schedule;

  const paidCents = Math.round(rows.reduce((s, r) => s + r.to_pay * 100, 0));
  const accruedFixed = [...charged(cur, ["fixed", "shared"]).values()].reduce((s, v) => s + v, 0);
  const accruedVariable = cc.manual;
  const accruedItems = accruedFixed + accruedVariable;
  const listedAccrued = Math.round(rows.reduce((s, r) => s + r.accrued * 100, 0));

  // ── notes ──
  const notes: StmtNote[] = [];
  if (cur.undefined_lines) notes.push({ code: "undefined_costs", severity: "warn", count: cur.undefined_lines, text: `${cur.undefined_lines} línea(s) de material sin costo definido en el mes: el costo de lo vendido puede estar por debajo del real.` });
  if (input.costRulesMissing) notes.push({ code: "cost_rules_missing", severity: "warn", text: "Aún no hay costos de material definidos (montura, lente, laboratorio): el costo de lo vendido sale incompleto." });
  if (frameExcludedSales) notes.push({ code: "frame_excluded", severity: "info", count: frameExcludedSales, amount: d(cur.wf?.frame_skipped ?? 0), text: `En ${frameExcludedSales} venta(s) la tienda no cuenta la montura como costo (interruptor «La montura no es costo»): ${d(cur.wf?.frame_skipped ?? 0)} no incluidos en el costo.` });
  if (adjust) notes.push({ code: "manual_cost", severity: "info", amount: d(adjust), text: "Hay pedidos con el costo de material escrito a mano: la diferencia con el costo por reglas se muestra aparte." });
  const carriesStore = (it: LedgerItem) => store.id === "all" || isEnabled(it.id, store.id, toggles as CostToggleRow[], "cost");
  const own = items.filter((it) => !it.establishment_id || store.id === "all" || it.establishment_id === store.id);
  const offCount = own.filter((it) => it.active !== false && !carriesStore(it)).length;
  if (offCount) notes.push({ code: "items_off", severity: "info", count: offCount, text: `${offCount} costo(s) apagado(s) en esta tienda («Se cobra» desactivado): no suman en ninguna cifra.` });
  const inactive = own.filter((it) => it.active === false).length;
  if (inactive) notes.push({ code: "items_inactive", severity: "info", count: inactive, text: `${inactive} costo(s) desactivado(s) (se conservan con su historial pero no suman).` });
  const outOfValidity = own.filter((it) => it.active !== false && !it.per_sale && carriesStore(it) && !inValidity(it, month)).length;
  if (outOfValidity) notes.push({ code: "items_out_of_validity", severity: "info", count: outOfValidity, text: `${outOfValidity} costo(s) fuera de vigencia este mes (aún no empiezan o ya terminaron).` });
  const sharedVar = own.filter((it) => !it.establishment_id && it.kind === "variable" && it.active !== false && !it.per_sale && inValidity(it, month)).length;
  if (sharedVar) notes.push({ code: "shared_variable_in_fixed", severity: "info", count: sharedVar, text: `${sharedVar} costo(s) compartido(s) marcados como variables se cuentan entre los gastos fijos (regla vigente del estado de resultados).` });
  const perSaleCount = own.filter((it) => it.per_sale && it.active !== false).length;
  if (perSaleCount) notes.push({ code: "per_sale_items", severity: "info", count: perSaleCount, text: `${perSaleCount} costo(s) «por venta» van dentro del costo de lo vendido y no tienen un pago propio en «Pagos del mes».` });
  if (!cur.sales_count) notes.push({ code: "no_sales", severity: "info", text: "La tienda no tuvo ventas en el mes: solo hay gastos." });
  if (!hasFigures(prev)) notes.push({ code: "no_previous", severity: "info", text: "El mes anterior no tiene cifras de esta tienda: las columnas «mes anterior» van en blanco." });
  notes.push({ code: "payment_day_estimated", severity: "info", text: "El sistema no guarda un «día de pago»: la fecha de cada pago se estima con el día de inicio del costo." });
  notes.push({ code: "no_payables", severity: "info", text: "No hay cuentas por pagar ni compras de inventario registradas: lo que se debe al laboratorio o a proveedores de material no aparece en «a pagar»." });
  notes.push({ code: "seller_commission_unpaid", severity: "info", amount: d(cc.seller_commission), text: `Las comisiones de vendedores (${d(cc.seller_commission)} devengadas) se calculan por venta; el sistema no registra cuándo se liquidan y no se suman en «a pagar».` });
  notes.push({ code: "card_fees_netted", severity: "info", text: "La comisión del cobro la descuenta el procesador de cada pago: es costo del mes, no una salida de caja aparte." });

  // ── D. reconciliation ──
  const checks: StmtCheck[] = [];
  const chk = (id: string, a: number, b: number) => checks.push({ id, a: d(a), b: d(b), diff: d(a - b) });
  const sumTypes = COST_TYPES.reduce((s, t) => s + curBy.cents[t], 0);
  chk("cogs_lines_sum", sumTypes + adjust, cc.cogs);
  chk("fixed_groups_sum", Math.round(groups.reduce((s, g) => s + g.subtotal.amount * 100, 0)), cc.fixed);
  chk("variable_lines_sum", cc.seller_commission + cc.payment_fee + cc.rules.reduce((s, r) => s + r.cents, 0) + cc.manual, cc.variable);
  chk("total_cost_identity", cc.cogs + cc.variable + cc.fixed, cc.total_cost);
  chk("result_identity", net - cc.total_cost, cc.result);
  chk("payments_accrual_matches_items", listedAccrued, accruedItems);
  chk("paid_equals_rows", paidCents, Math.round(rows.reduce((s, r) => s + r.to_pay * 100, 0)));
  if (input.pnl) {
    const w = input.pnl;
    chk("net_vs_pnl", net, w.net);
    chk("net_vs_pnl_sales", net, w.net_sales_plus_shipping);
    chk("cogs_vs_pnl", cc.cogs, w.cogs);
    chk("variable_vs_pnl", cc.variable, w.variable);
    chk("manual_vs_pnl", cc.manual, w.manual);
    chk("contribution_vs_pnl", cc.contribution, w.contribution);
    chk("fixed_vs_pnl", cc.fixed, w.fixed);
    chk("fixed_vs_pnl_items", cc.fixed, w.fixed_items);
    chk("result_vs_pnl", cc.result, w.result);
  }
  const differences = checks.filter((x) => Math.abs(x.diff) >= 0.005);
  const ok = differences.length === 0;

  const gen = localParts(input.generatedAt, tz);
  return {
    meta: {
      store,
      month,
      scope: input.span ?? { from: month, to: month, months: 1, consolidated: false, previous: { from: previousMonthOf(month), to: previousMonthOf(month) } },
      previous_month: previousMonthOf(month),
      previous_available: hasFigures(prev),
      generated_at: input.generatedAt.toISOString(),
      generated_local: `${gen.date} ${String(gen.hour ?? "").toString().padStart(2, "0")}:${String(gen.minute ?? "").toString().padStart(2, "0")}`,
      timezone: tz,
      currency: input.currency,
      business: input.business,
    },
    income: {
      gross: amt(cc.gross, pc.gross),
      sales_tax: amt(cc.tax, pc.tax),
      net: amt(cc.net, pc.net),
      sales_count: { value: cur.sales_count, prev: prev?.sales_count ?? 0 },
      avg_ticket: { value: cur.sales_count ? d(Math.round(cc.net / cur.sales_count)) : null, prev: prev?.sales_count ? d(Math.round(pc.net / prev.sales_count)) : null },
    },
    cogs: {
      lines: cogsLines,
      manual_adjustment: adjust || prevAdjust ? amt(adjust, prevAdjust) : null,
      total: amt(cc.cogs, pc.cogs),
      undefined_lines: cur.undefined_lines ?? 0,
      frame_excluded: { sales: frameExcludedSales, amount: d(cur.wf?.frame_skipped ?? 0) },
    },
    gross_profit: amt(cc.gross_profit, pc.gross_profit),
    variable: { lines: variableLines, total: amt(cc.variable, pc.variable) },
    contribution: amt(cc.contribution, pc.contribution),
    fixed: { groups, total: amt(cc.fixed, pc.fixed) },
    result: amt(cc.result, pc.result),
    break_even: { sales: beCents === null ? null : d(beCents), reached: beCents === null ? null : cc.net >= beCents, gap: beCents === null ? null : d(cc.net - beCents) },
    total_cost: amt(cc.total_cost, pc.total_cost),
    payments: {
      items: rows,
      total_to_pay: d(paidCents),
      accrued_items: d(accruedItems),
      difference: d(paidCents - accruedItems),
      reconciliation: { accrued_fixed: d(accruedFixed), accrued_variable_items: d(accruedVariable), accrued_items: d(accruedItems), paid: d(paidCents), difference: d(paidCents - accruedItems) },
      unavailable: [{ code: "seller_commissions", accrued: d(cc.seller_commission) }, { code: "material_purchases" }],
    },
    schedule,
    notes,
    reconciliation: { ok_reconciles: ok, checks, differences },
    ok_reconciles: ok,
  };
}

// ── The loader ───────────────────────────────────────────────────────────────

/**
 * The statement of ONE store (or `all` = consolidated over the person's stores) and a span of months, with the previous
 * span of the same length beside it. A single month of a single store is the plain monthly statement.
 */
export async function storeStatement(container: MedusaContainer, args: { store: string; from: string; to: string; scopeIds: string[] | null }): Promise<StoreMonthStatement> {
  const P = await loadPeriod(container, args);
  const doc = statementOfPeriod(P);
  // F10: the trail of entries after the month ended, over the SAME stores the statement covers (consolidated = all of them).
  const late = await loadLateEntries(container, { from: P.months[0], to: P.months[P.months.length - 1], storeIds: P.stores.map((x) => x.id) }).catch(() => null);
  const online = P.loaded.onlineStoreId;
  let affiliates: AffiliateStatement | null | undefined;
  if (online && P.stores.some((x) => x.id === online)) {
    const ledger = P.loaded.ledger.filter((l) => P.months.includes(l.month)).flatMap((l) => l.sellers);
    affiliates = await loadAffiliateStatement(container, { from: P.months[0], to: P.months[P.months.length - 1], ledger });
  }
  return { ...doc, late_entries: late, ...(affiliates !== undefined ? { affiliates } : {}) };
}

/** The statement of an already loaded span (the accounts view builds on the same load). Pure. */
export function statementOfPeriod(P: PeriodData): StoreMonthStatement {
  const { months, prevMonths, stores, loaded } = P;
  const month = months[months.length - 1];
  const ids = stores.map((s) => s.id);
  const cur = sumEntities(months.flatMap((m) => ids.map((id) => P.ent(id, m))), "span");
  const prev = sumEntities(prevMonths.flatMap((m) => ids.map((id) => P.ent(id, m))), "prev-span");
  const items = loaded.items as StatementInput["items"];
  const perMonth = months.map((m) => mergeCashStores(stores.map((s) => cashViewOf({ store: s, month: m, cur: P.ent(s.id, m) ?? sumEntities([]), items, toggles: loaded.toggles, activeStoreIds: loaded.activeStoreIds, weights: P.weights(m) }))));
  const cash = sortCash(mergeCashMonths(perMonth));
  const t = tenant();
  const one = !P.consolidated ? stores[0] : null;
  return buildStoreMonthStatement({
    month,
    store: one ? { id: one.id, code: one.code, name: one.name, kind: one.kind } : { id: "all", code: "ALL", name: "all", kind: "all" },
    cur,
    prev: hasFigures(prev) ? prev : null,
    items,
    toggles: loaded.toggles,
    activeStoreIds: loaded.activeStoreIds,
    generatedAt: new Date(),
    tz: t.timezone,
    currency: t.currency.toUpperCase(),
    business: { name: t.name, legal_name: t.legalName },
    pnl: P.pnl,
    cash,
    span: { from: months[0], to: month, months: months.length, consolidated: P.consolidated, previous: { from: prevMonths[0], to: prevMonths[prevMonths.length - 1] } },
    costRulesMissing: P.costRulesMissing,
  });
}
