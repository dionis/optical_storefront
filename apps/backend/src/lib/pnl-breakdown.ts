/**
 * WHERE EACH FIGURE OF THE PERIOD'S RESULT COMES FROM  (owner, 17-nov-2026: «en
 * cada card debe aparecer, cuando se dé clic, el desglose económico financiero
 * exacto de esos datos, de dónde sale eso»; 14-dic-2026: «rubro a rubro, para
 * cualquiera de las tiendas», «un filtro por tiempo: por mes o por intervalo»).
 *
 * The same ledger as the store result (lib/store-pnl.ts → loadLedger), opened
 * up: the parts of the net sales (and the sales one by one), of the cost of
 * goods, of the payment fees (by method), the commission of each seller, the
 * percentage rules, and each cost item with what it charged and how
 * (frequency × factor, per sale × sales, share of a shared one, salaries as a
 * group). ONE account: the cascade (lib/finance-waterfall.ts → `cascadeCents`);
 * `totals` is `computePnl` over `pnlInputOf` — the cascade's parts — so the
 * breakdown, the Resultado por tienda table, the Reglas strip, the financial
 * statement and the Estado mensual end on the same figure, to the cent
 * (tests/one-account.test.ts).
 *
 * Dollars out (two decimals). Cost items keep their own fields so the screen
 * can say «$1,200 al mes» or «$50 a la semana × 52 ÷ 12».
 *
 * F5: the breakdown speaks the CASCADE (T18/T19/T21). `waterfall` (and `stores[].waterfall`) is `entityWaterfall` of the
 * same entity-months. What the old model split by source (fees by method, commission by seller, cost of goods by type)
 * stays as DETAIL: when a detail does not add up to its cascade line (a fee recorded in another month, the owner's
 * manual cost of material) the difference comes as an explicit `adjust` figure instead of being hidden.
 *
 * F21: the period is a month OR an interval of months (≤ 24): the ledger is loaded ONCE for all of them, the figures are
 * the sum of the entity-months in cents (never an average), `by_month` lists the months (their sum = the total, to the
 * cent), `sales.orders` lists the sales one by one, `accordions` reconciles the screen's accordions with the cascade and
 * `explain` carries the REAL operands of each indicator's formula.
 */
/*
 * ── Guía en español (F21 · 14-dic-2026) ──
 * Qué es: «de dónde sale cada cifra» del resultado de un mes o de un intervalo de meses: ventas (y cada venta), costo de lo vendido,
 *   cargos de cobro por método, comisión de cada vendedor, reglas de %, cada partida de costo (con su factor al mes, su amortización y,
 *   si es compartida, su reparto), los Salarios como grupo con su subtotal, la conciliación con los acordeones y los operandos reales
 *   de cada fórmula (`explain`).
 * Reglas: UNA sola cuenta, la cascada. Los totales salen de `computePnl(pnlInputOf(...))`; las partes que no suman su línea salen como
 *   «ajuste». Sin nombres de pacientes ni datos de receta: de cada venta solo fecha, número, canal, importes y código del vendedor.
 *   Un intervalo suma los meses-tienda en centavos (nunca promedia); el mes en curso entra «parcial hasta hoy» (`period.partial`).
 * Ruta: GET /admin/store-costs/breakdown?month= | ?from=&to= (máx. 24 meses). Pruebas: tests/pnl-breakdown.test.ts, tests/one-account.test.ts,
 *   tests/period-breakdown.test.ts.
 */
import type { MedusaContainer } from "@medusajs/framework/types";
import { ContainerRegistrationKeys } from "@medusajs/framework/utils";
import type { Knex } from "@mikro-orm/knex";
import { localParts } from "./alerts";
import { accordionOf, accordionsOf, type AccordionRow, type NotInAccordion } from "./breakdown-accordions";
import type { CostRule, CostType } from "./costing";
import { cascadeCents, percentRulesOf, type Waterfall } from "./finance-waterfall";
import { accountPartsOf, bucketSum, cogsTypeOfConcept, entityWaterfall, loadLedger, monthsBetween, pnlInputOf, sumEntities, sumFeesByStore, type EntityMonth, type LedgerMonth, type LoadedLedger, type OrderAcct } from "./financial-statement";
import { mergeSellers, pnlDollars } from "./store-pnl";
import type { CostToggleRow } from "./store-cost-toggle";
import { breakEvenCents, computePnl, MONTHLY_FACTOR, monthlyCharge, normalizedMonthly, type CostItemLike, type Pnl } from "./store-costs";
import { PER_SALE_KEY_PREFIX } from "./store-per-sale";
import { tenant } from "./tenant";

const d = (cents: number) => Math.round(cents) / 100;
const dollarsOf = (cents: number | null) => (cents === null ? null : d(cents));

/** Longest period of a breakdown, in months. */
export const MAX_BREAKDOWN_MONTHS = 24;
/** Sales listed one by one (the totals always cover them all). */
export const MAX_SALE_ROWS = 2000;
const MAX_REVERSAL_ROWS = 500;

export interface BreakdownItem {
  id: string;
  description: string | null;
  category: string | null;
  tax_category: string | null;
  bucket: "fixed" | "variable" | "shared";
  per_sale: boolean;
  /** Where it belongs: a store's code, or null = shared among stores. */
  owner_store: string | null;
  /** The amount as the owner typed it (per its frequency). */
  amount: number;
  frequency: string;
  amortize_months: number | null;
  allocation_method: "sales" | "percent" | null;
  /** The item's whole charge (all stores) in the period, before any split. */
  month_total: number;
  /** What it charged the stores in view in the period. */
  charged: number;
  /** charged ÷ month_total (a shared item's part); null when the item is not shared. */
  share_pct: number | null;
  /** Sales of the period it was multiplied by (per-sale items). */
  sales_count: number | null;
  /** F21 · the accordion of the screen that holds it, and whether it is part of the «Salarios» group. */
  accordion: string;
  group: "salaries" | null;
  /** F21 · inside the Salarios group: wages (tax category `payroll`) or the employer's payroll taxes (`payroll_taxes`), as the books file them. */
  payroll_kind: "wages" | "payroll_taxes" | null;
  /** F21 · the frequency's factor to a month (52 ÷ 12 → { num: 52, den: 12 }); null for one-time and per-sale items. */
  factor: { num: number; den: number } | null;
  /** F21 · the item in an average month (what the accordion header sums), dollars. */
  configured_monthly: number;
  starts_on: string | null;
  ends_on: string | null;
  kind: "fixed" | "variable" | null;
  /** F21 · months of the period the item charged something in. */
  months_charged: number;
}

export interface SaleRow {
  /** Store-local day (YYYY-MM-DD). */
  date: string;
  /** Ticket number (till) or web order number; null when it could not be read. */
  number: string | null;
  channel: "pos" | "web";
  store: string | null;
  /** What the customer was charged for the goods, tax included. */
  gross: number;
  /** Delivery charged on top (web). */
  shipping: number;
  tax: number;
  /** Net of tax: goods only (the cascade's net line is this + `shipping`). */
  net: number;
  /** The cascade's cost of goods of this sale. */
  cogs: number;
  seller_code: string | null;
  /** `refund` when the sale's lines are negative (a return entered as a negative sale). */
  kind: "sale" | "refund";
}

export interface SaleFigures {
  count: number;
  gross: number;
  shipping: number;
  tax: number;
  net: number;
  cogs: number;
}

export interface PnlBreakdown {
  /** The month, or the LAST month of the period. */
  month: string;
  /** F21 · the period the figures cover. `partial`: it includes the month in progress (fixed costs are whole-month, sales are up to today). `label_days`: days it covers (the month in progress up to today). */
  period: { from: string; to: string; months: string[]; partial: boolean; label_days: number };
  store: { id: string; code: string; name: string } | null;
  stores: Array<{ id: string; code: string; name: string; net_sales: number; sales_count: number; result: number; waterfall: Waterfall }>;
  /** The cascade of the stores in view (the same account as the store result and the Estado mensual), dollars. */
  waterfall: Waterfall;
  /** F21 · month by month; Σ = `waterfall` to the cent. */
  by_month: Array<{ month: string; waterfall: Waterfall; break_even: number | null; sales_count: number }>;
  sales: {
    gross: number;
    sales_tax: number;
    net: number;
    pos_net: number;
    web_net: number;
    taxable_net: number;
    exempt_net: number;
    shipping_income: number;
    count: number;
    avg_ticket: number | null;
    /** F21 · by channel (from the sales list; null when the ledger did not carry the sales one by one). */
    by_channel: { pos: SaleFigures; web: SaleFigures } | null;
    /** F21 · the sales one by one. `totals` covers ALL of them; `omitted` = totals − the rows listed (0 when not truncated), so rows + omitted = totals. */
    orders: { rows: SaleRow[]; truncated: boolean; totals: SaleFigures; omitted: SaleFigures } | null;
    /**
     * F21 · till sales voided in the period, as negative rows. They are NOT part of the account: a voided sale leaves the sales of the
     * month it was sold in (sale_fact keeps it marked voided), so these rows explain, they do not add. null = could not be read.
     */
    reversals: { rows: Array<{ date: string; sold_on: string; number: string | null; store: string | null; amount: number; kind: "void" }>; count: number; amount: number; truncated: boolean; in_account: false } | null;
  };
  /** `total` is the cascade's cost of goods; `adjust` = what the owner's manual material cost (and rounding) adds to the sum of the parts. */
  cogs: {
    frames: number;
    lenses: number;
    treatments: number;
    per_order: number;
    per_sale: number;
    adjust: number;
    total: number;
    /** F21 · by concept (a frame brand, a lens design, «Laboratorio», each per-sale item…), dollars; Σ amount + `adjust` = total. */
    lines: Array<{ key: string; label: string; line: string; type: CostType; amount: number; qty: number; orders: number }>;
    /** F21 · each «por venta» item × the sales that carried it, and the sales left without it with the reason. */
    per_sale_items: Array<{ item_id: string; description: string | null; unit_amount: number; sales: number; amount: number }>;
    per_sale_exempt: { own_frame: number; no_frame: number };
    /** F21 · the frame cost LEFT OUT where the store does not count it (informative: NOT in the sum). */
    frame_skipped: { amount: number; sales: number };
    /** F21 · sales whose material cost the owner typed by hand (needs the sales list), and material lines still «sin definir». */
    manual_cost_sales: number | null;
    undefined_lines: number;
  };
  /** `total` is the cascade's fee; `by_method` / `web` are the detail by payment date; `adjust` = fees of sales recorded in another month. */
  fees: { total: number; by_method: Array<{ method_code: string; amount: number; count: number }>; web: number; adjust: number };
  /** `total` is the cascade's commission; `adjust` = what it differs from the sum of the sellers (normally 0). */
  commissions: { total: number; sellers: Array<{ seller_code: string | null; net_sales: number; pct: number | null; commission: number }>; adjust: number };
  /** F21 · each percentage rule: base × % = amount (`rounding` = what rounding each sale separately adds). base/pct null when the sales were not carried one by one. */
  rules: Array<{ key: string; label: string; pct: number | null; base: number | null; amount: number; rounding: number | null }>;
  items: BreakdownItem[];
  /** F21 · the «Salarios» group: the payroll items with their subtotal (ids in `items`, `group: "salaries"`). Visible to whoever sees the costs: the system has no payroll-specific privilege. */
  salaries: {
    /** Wages + payroll taxes charged in the period, for the stores in view (what the account carries; nothing estimated). */
    total: number;
    count: number;
    item_ids: string[];
    /** Wages only (the statement's `opex.payroll`) and the employer's payroll taxes (`opex.payroll_taxes`), apart. */
    wages: { total: number; rows: Array<{ id: string; description: string | null; owner_store: string | null; charged: number }> };
    payroll_taxes: { total: number; rows: Array<{ id: string; description: string | null; owner_store: string | null; charged: number }> };
    /** Wages charged as «variables a mano» (they are in `total`, not in the fixed costs). */
    wages_in_variable: number;
    /** Informative, never a failure: the stores in view with no wages registered. In a view of one store: that store. With several: `registered` = every store has wages in every month. */
    registered: boolean;
    /** Months of the period in which NO store in view has wages registered (one store: that store's missing months). */
    missing_months: string[];
    by_store: Array<{ id: string; code: string; total: number; wages: number; payroll_taxes: number; registered: boolean; missing_months: string[] }>;
  };
  /** F21 · the screen's accordions against the cascade (all in dollars): configured (an average month) vs charged in the period, and the line each goes to. */
  accordions: Array<Omit<AccordionRow, "configured" | "charged" | "by_line"> & { configured: number | null; charged: number; by_line: Record<string, number> }>;
  not_in_accordions: Array<Omit<NotInAccordion, "charged"> & { charged: number }>;
  accordions_check: { accordions: number; not_in_accordions: number; total_cost: number; diff_cents: number };
  /** The P&L object over the cascade (F21: contribution, result and break-even are the cascade's; `contribution_before_rules` has its own name). */
  totals: Pnl;
  /** F21 · break-even in detail, dollars (`fraction` unrounded: contribution ÷ revenue). `gap` = sales − break-even (negative = still to sell). */
  break_even: { fixed: number; contribution: number; revenue: number; fraction: number | null; value: number | null; result: number; gap: number | null; per_day_left: number | null };
  /** F21 · the REAL operands of each indicator's formula, dollars (the panel writes its examples with these, never with made-up numbers). */
  explain: {
    net_sales: { gross: number; tax: number; shipping: number; net: number };
    gross_profit: { net: number; cogs: number; value: number };
    commissions: { base: number; commission: number };
    variable: { commission: number; payment_fee: number; percent_rules: number; manual: number; value: number };
    fixed_total: { own: number; shared: number; value: number };
    contribution: { gross_profit: number; variable: number; value: number; revenue: number; fraction: number | null; pct: number | null; before_rules: number };
    result: { contribution: number; fixed: number; salaries: number; payroll_taxes: number; other_fixed: number; shared: number; value: number };
    break_even: { fixed: number; contribution: number; revenue: number; margin: number | null; value: number | null };
  };
  /** Days of the last month and how many are left (store calendar), for «per day to break even». */
  calendar: { days: number; left: number; is_current: boolean };
}

const pgOf = (c: MedusaContainer) => c.resolve<Knex>(ContainerRegistrationKeys.PG_CONNECTION);

/** Adds an entity's figures into the running total (cents). Pure — kept for callers that add one by one; `sumEntities` is the one implementation. */
export function addEntity(acc: EntityMonth | null, e: EntityMonth): EntityMonth {
  return sumEntities(acc ? [acc, e] : [e], e.entity);
}

function daysOf(month: string): number {
  const [y, m] = month.split("-").map(Number);
  return new Date(Date.UTC(y, m, 0)).getUTCDate();
}

const YM = /^\d{4}-(0[1-9]|1[0-2])$/;

/**
 * The months of a request: `month=YYYY-MM`, or `from=YYYY-MM&to=YYYY-MM` (≤ 24 months, from ≤ to). Reason codes: `bad_month`, `bad_range`. Pure.
 * Nothing → the month in progress (`current`).
 */
export function periodMonths(q: { month?: string; from?: string; to?: string }, current: string): { months: string[] } | { reason: "bad_month" | "bad_range" } {
  if ((q.month && !YM.test(q.month)) || (q.from && !YM.test(q.from)) || (q.to && !YM.test(q.to))) return { reason: "bad_month" };
  if (q.from || q.to) {
    const from = q.from || q.to || current;
    const to = q.to || q.from || current;
    if (from > to) return { reason: "bad_range" };
    const months = monthsBetween(from, to);
    if (months.length > MAX_BREAKDOWN_MONTHS) return { reason: "bad_range" };
    return { months };
  }
  return { months: [q.month || current] };
}

export interface BreakdownArgs {
  months: string[];
  storeIds: string[] | null;
  storeId: string | null;
  /** The salary lines are listed one by one (default); false leaves only the «Salarios» subtotal. */
  salaryLines?: boolean;
  /**
   * F22 · a ledger the caller already loaded (ONE load for the whole period: the Vector fiscal reads the breakdown, the statement and the
   * receivables from it). It must have been loaded with `collectOrders: true`, for the same months and the same stores in view. Absent = load it here.
   */
  loaded?: LoadedLedger;
}

export async function pnlBreakdown(container: MedusaContainer, args: BreakdownArgs): Promise<PnlBreakdown> {
  const { months, storeIds, storeId } = args;
  const view = storeId ? [storeId] : storeIds;
  // ONE ledger load for the whole period (the sales one by one are collected for the list).
  const loaded = args.loaded ?? (await loadLedger(container, months, view, { collectOrders: true }));
  const { ledger, shownStores } = loaded;
  const tz = tenant().timezone;
  const pg = pgOf(container);

  // Payment fees by method: the till's rows of the period (same rule as the ledger, sumFeesByStore). What the ledger has beyond them is the web gateway's fee.
  const ids = shownStores.map((s) => s.id);
  const first = `${months[0]}-01`;
  const last = `${months[months.length - 1]}-${String(daysOf(months[months.length - 1])).padStart(2, "0")}`;
  const winFrom = new Date(Date.parse(`${first}T00:00:00Z`) - 2 * 86400_000);
  const winTo = new Date(Date.parse(`${last}T00:00:00Z`) + 3 * 86400_000);
  const pays = ids.length
    ? ((await pg("pos_sale_payment as p")
        .leftJoin("pos_sale as s", "s.id", "p.sale_id")
        .whereNull("p.deleted_at")
        .whereIn("p.establishment_id", ids)
        .whereBetween("p.created_at", [winFrom, winTo])
        .select("p.establishment_id", "p.fee_cents", "p.created_at", "p.method_code", "s.status as sale_status")) as Array<Record<string, unknown>>)
    : [];
  const methods = feesByMethod(pays, months, tz);

  // The numbers of the sales listed (two queries, not one per row) and the sales voided in the period.
  const inView = new Set(ids);
  const saleIds: string[] = [];
  const webIds: string[] = [];
  for (const lm of ledger) {
    if (!months.includes(lm.month)) continue;
    for (const [id, e] of lm.entities) {
      if (!inView.has(id)) continue;
      for (const o of Object.values(e.orders ?? {})) {
        if (o.sale_id) saleIds.push(o.sale_id);
        else if (o.order_id) webIds.push(o.order_id);
      }
    }
  }
  const saleNo = new Map<string, string>();
  const webNo = new Map<string, string>();
  for (let i = 0; i < saleIds.length; i += 1000) {
    const rows = (await pg("pos_sale").whereIn("id", saleIds.slice(i, i + 1000)).select("id", "number").catch(() => [])) as Array<{ id: string; number: string }>;
    for (const r of rows) saleNo.set(r.id, r.number);
  }
  for (let i = 0; i < webIds.length; i += 1000) {
    const rows = (await pg("order").whereIn("id", webIds.slice(i, i + 1000)).select("id", "display_id").catch(() => [])) as Array<{ id: string; display_id: number | null }>;
    for (const r of rows) if (r.display_id != null) webNo.set(r.id, `WEB-${r.display_id}`);
  }
  const voided = ids.length
    ? ((await pg("pos_sale as s")
        .whereIn("s.establishment_id", ids)
        .where("s.status", "voided")
        .whereNotNull("s.voided_at")
        .whereBetween("s.voided_at", [winFrom, winTo])
        .select("s.id", "s.number", "s.establishment_id", "s.total_cents", pg.raw("to_char((s.voided_at AT TIME ZONE ?)::date, 'YYYY-MM-DD') AS voided_on", [tz]), pg.raw("to_char((s.created_at AT TIME ZONE ?)::date, 'YYYY-MM-DD') AS sold_on", [tz]))
        .orderBy("s.voided_at", "asc")
        .limit(MAX_REVERSAL_ROWS * 4)
        .catch(() => null)) as Array<Record<string, unknown>> | null)
    : [];

  return assembleBreakdown({
    month: months[months.length - 1],
    months,
    ledger,
    shownStores,
    storeId,
    methods: methods.methods,
    tillFees: methods.tillFees,
    costRows: loaded.items as unknown as Array<Record<string, unknown>>,
    rules: loaded.rules,
    toggles: loaded.toggles,
    tz,
    now: new Date(),
    refs: { sale: (id) => saleNo.get(id), order: (id) => webNo.get(id) },
    voided: voided === null ? null : voided.map((v) => ({ number: String(v.number ?? ""), establishment_id: String(v.establishment_id ?? ""), total_cents: Number(v.total_cents) || 0, voided_on: String(v.voided_on), sold_on: String(v.sold_on) })),
    salaryLines: args.salaryLines !== false,
  });
}

/** Till payment fees by method over a set of months (the local month of each payment, voided sales out). Pure; cents. */
export function feesByMethod(pays: ReadonlyArray<Record<string, unknown>>, months: readonly string[], tz: string): { methods: PnlBreakdown["fees"]["by_method"]; tillFees: number } {
  const byMethod = new Map<string, Array<Record<string, unknown>>>();
  for (const p of pays) {
    const k = String(p.method_code ?? "other");
    (byMethod.get(k) ?? byMethod.set(k, []).get(k)!).push(p);
  }
  const methods: PnlBreakdown["fees"]["by_method"] = [];
  let tillFees = 0;
  const inPeriod = (p: Record<string, unknown>) => months.some((m) => localParts(new Date(p.created_at as string), tz).date.startsWith(m));
  for (const [method_code, rows] of byMethod) {
    const cents = months.reduce((s, m) => s + [...sumFeesByStore(rows as never, m, tz).values()].reduce((a, b) => a + b, 0), 0);
    const count = rows.filter((r) => r.sale_status !== "voided" && Number(r.fee_cents) > 0 && inPeriod(r)).length;
    if (!cents) continue;
    tillFees += cents;
    methods.push({ method_code, amount: d(cents), count });
  }
  methods.sort((a, b) => b.amount - a.amount || a.method_code.localeCompare(b.method_code));
  return { methods, tillFees };
}

/** What `assembleBreakdown` needs: the ledger and the things read from the database besides it. */
export interface BreakdownInput {
  /** The month, or the last month of the period. */
  month: string;
  /** The months of the period (default: just `month`). */
  months?: string[];
  /** One loaded month (the shape older callers pass) …  */
  lm?: { entities: ReadonlyMap<string, EntityMonth>; sellers: Array<{ seller_id?: string | null; seller_code: string | null; net_sales: number; pct: number | null; commission: number }> };
  /** … or the loaded ledger with the months of the period. */
  ledger?: readonly LedgerMonth[];
  shownStores: Array<{ id: string; code: string; name: string }>;
  storeId: string | null;
  /** Fees by payment method (till rows of the period) and their total, cents. */
  methods: PnlBreakdown["fees"]["by_method"];
  tillFees: number;
  /** Every cost item row of the books. */
  costRows: Array<Record<string, unknown>>;
  /** The owner's cost rules and the stores' switches (percentage of a rule, per-sale rules of the accordions). Absent = those details say null. */
  rules?: CostRule[];
  toggles?: readonly CostToggleRow[];
  tz: string;
  now: Date;
  /** Numbers of the sales listed. */
  refs?: { sale: (id: string) => string | undefined; order: (id: string) => string | undefined };
  /** Till sales voided in the period (null = not read). */
  voided?: Array<{ number: string; establishment_id: string; total_cents: number; voided_on: string; sold_on: string }> | null;
  salaryLines?: boolean;
}

const figures = (rows: ReadonlyArray<{ gross: number; shipping: number; tax: number; net: number; cogs: number }>): SaleFigures => ({
  count: rows.length,
  gross: rows.reduce((a, r) => a + r.gross, 0),
  shipping: rows.reduce((a, r) => a + r.shipping, 0),
  tax: rows.reduce((a, r) => a + r.tax, 0),
  net: rows.reduce((a, r) => a + r.net, 0),
  cogs: rows.reduce((a, r) => a + r.cogs, 0),
});
const figuresDollars = (f: SaleFigures): SaleFigures => ({ count: f.count, gross: d(f.gross), shipping: d(f.shipping), tax: d(f.tax), net: d(f.net), cogs: d(f.cogs) });

/**
 * The breakdown of a period from a loaded ledger. PURE (no I/O): tests/pnl-breakdown.test.ts and tests/one-account.test.ts feed it a
 * `ledgerOf` result and check its `waterfall` against `monthPnlOf` and the Estado mensual, and that the parts add up to it.
 */
export function assembleBreakdown(input: BreakdownInput): PnlBreakdown {
  const { month, shownStores, storeId, methods, tillFees, costRows, tz, now } = input;
  const months = input.months ?? [month];
  const lms: Array<{ month: string; entities: ReadonlyMap<string, EntityMonth>; sellers: Array<{ seller_id?: string | null; seller_code: string | null; net_sales: number; pct: number | null; commission: number }> }> = input.ledger
    ? months.map((m) => input.ledger!.find((l) => l.month === m)).filter((l): l is LedgerMonth => Boolean(l))
    : input.lm
    ? [{ month, entities: input.lm.entities, sellers: input.lm.sellers }]
    : [];

  // Each store's figures over the whole period (a month: its entity as the ledger has it).
  const perStoreEntity = new Map<string, EntityMonth>();
  for (const s of shownStores) {
    const list = lms.map((lm) => lm.entities.get(s.id)).filter((e): e is EntityMonth => Boolean(e));
    if (list.length) perStoreEntity.set(s.id, list.length === 1 ? list[0] : sumEntities(list, s.id));
  }
  const shownEntities = shownStores.map((s) => perStoreEntity.get(s.id)).filter((e): e is EntityMonth => Boolean(e));
  const perStore: PnlBreakdown["stores"] = shownStores.flatMap((s) => {
    const e = perStoreEntity.get(s.id);
    if (!e) return [];
    const wf = entityWaterfall([e]);
    return [{ id: s.id, code: s.code, name: s.name, net_sales: d(e.net_sales), sales_count: e.sales_count, result: wf.result ?? 0, waterfall: wf }];
  });
  const e: EntityMonth = sumEntities(shownEntities, "all");

  // THE cascade of what is in view — the very call `spanPnlOf` makes for the total column (store-pnl.ts) — and its cents.
  const wf = entityWaterfall(shownEntities);
  const k = cascadeCents(accountPartsOf(shownEntities));
  const cents = (v: number) => Math.round(v * 100);

  // ── cost items: what they charged in view, and the whole of each item in the period ──
  const itemById = new Map(costRows.map((r) => [String(r.id), r]));
  const charged = new Map<string, { cents: number; bucket: BreakdownItem["bucket"]; per_sale: boolean; months: Set<string>; tax: string }>();
  // F21 · payroll straight from the ledger's charges (the SAME rows the statement's `opex.payroll` / `opex.payroll_taxes` add up): store → month → cents.
  const payrollOf = new Map<string, Map<string, { wages: number; taxes: number; wages_fixed: number; taxes_fixed: number; wages_variable: number }>>();
  for (const s0 of shownStores) payrollOf.set(s0.id, new Map(months.map((m) => [m, { wages: 0, taxes: 0, wages_fixed: 0, taxes_fixed: 0, wages_variable: 0 }])));
  const split = { other_fixed: 0, shared_other: 0 };
  for (const lm of lms) {
    for (const s of shownStores) {
      const en = lm.entities.get(s.id);
      for (const c of en?.costs ?? []) {
        if (!c.cents) continue;
        if (c.tax_category === "payroll" || c.tax_category === "payroll_taxes") {
          const pm = payrollOf.get(s.id)?.get(lm.month);
          if (pm) {
            const inFixed = c.bucket !== "variable";
            if (c.tax_category === "payroll") { pm.wages += c.cents; if (inFixed) pm.wages_fixed += c.cents; else pm.wages_variable += c.cents; }
            else { pm.taxes += c.cents; if (inFixed) pm.taxes_fixed += c.cents; }
          }
        } else if (c.bucket === "fixed") split.other_fixed += c.cents;
        else if (c.bucket === "shared") split.shared_other += c.cents;
        const cur = charged.get(c.item_id) ?? { cents: 0, bucket: c.bucket, per_sale: c.per_sale, months: new Set<string>(), tax: c.tax_category };
        cur.cents += c.cents;
        cur.months.add(lm.month);
        charged.set(c.item_id, cur);
      }
    }
  }
  const codeOf = new Map(shownStores.map((s) => [s.id, s.code]));
  const items: BreakdownItem[] = [];
  for (const [id, c] of charged) {
    const r = itemById.get(id);
    const like = r ? ({ ...r, amount_cents: Number(r.amount_cents) } as unknown as CostItemLike) : null;
    const owner = (r?.establishment_id as string | null) ?? null;
    const perSaleCount = c.per_sale ? (owner ? perStoreEntity.get(owner)?.sales_count ?? null : e.sales_count) : null;
    // A shared item's whole period: its charge before the split (per-sale shared: × the sales in view), month by month.
    const monthTotal = like ? (c.per_sale ? Math.round(like.amount_cents) * (perSaleCount ?? 0) : months.reduce((a, m) => a + monthlyCharge(like, m), 0)) : c.cents;
    const category = (r?.category as string | null) ?? null;
    const taxCategory = (r?.tax_category as string | null) ?? null;
    const group = c.tax === "payroll" || c.tax === "payroll_taxes" ? "salaries" : null;
    const payrollKind: "wages" | "payroll_taxes" | null = c.tax === "payroll" ? "wages" : c.tax === "payroll_taxes" ? "payroll_taxes" : null;
    const freq = String(r?.frequency ?? "monthly");
    const f = freq === "one_time" || c.per_sale ? null : MONTHLY_FACTOR[freq as keyof typeof MONTHLY_FACTOR] ?? MONTHLY_FACTOR.monthly;
    items.push({
      id,
      description: (r?.description as string | null) ?? null,
      category,
      tax_category: taxCategory,
      bucket: c.bucket,
      per_sale: c.per_sale,
      owner_store: owner ? codeOf.get(owner) ?? null : null,
      amount: like ? d(like.amount_cents) : d(c.cents),
      frequency: freq,
      amortize_months: r?.amortize_months == null ? null : Number(r.amortize_months),
      allocation_method: owner ? null : ((r?.allocation as { method?: string } | null)?.method === "percent" ? "percent" : "sales"),
      month_total: d(monthTotal || c.cents),
      charged: d(c.cents),
      share_pct: !owner && monthTotal > 0 ? Math.round((c.cents / monthTotal) * 1000) / 10 : null,
      sales_count: perSaleCount,
      accordion: like ? accordionOf({ ...like, kind: (r?.kind as "fixed" | "variable") ?? "fixed", tax_category: taxCategory, category }) : c.bucket === "shared" ? "shared" : c.bucket,
      group,
      payroll_kind: payrollKind,
      factor: f ? { num: f[0], den: f[1] } : null,
      configured_monthly: like ? d(normalizedMonthly(like, c.per_sale ? perSaleCount : null)) : 0,
      starts_on: (r?.starts_on as string | null) ?? null,
      ends_on: (r?.ends_on as string | null) ?? null,
      kind: r?.kind === "variable" ? "variable" : r?.kind === "fixed" ? "fixed" : null,
      months_charged: c.months.size,
    });
  }
  const order = { fixed: 0, variable: 1, shared: 2 } as const;
  items.sort((a, b) => order[a.bucket] - order[b.bucket] || b.charged - a.charged || String(a.description).localeCompare(String(b.description)));
  const salaryItems = items.filter((i) => i.group === "salaries");
  const sumPayroll = (ids: string[], f: (x: { wages: number; taxes: number }) => number) => ids.reduce((a, id) => a + months.reduce((b, m) => b + f(payrollOf.get(id)?.get(m) ?? { wages: 0, taxes: 0 }), 0), 0);
  const payrollStores = shownStores.map((s0) => {
    const byMonth = payrollOf.get(s0.id)!;
    const wages = sumPayroll([s0.id], (x) => x.wages);
    const taxes = sumPayroll([s0.id], (x) => x.taxes);
    const missing = months.filter((m) => !(byMonth.get(m)?.wages));
    return { id: s0.id, code: s0.code, total: d(wages + taxes), wages: d(wages), payroll_taxes: d(taxes), registered: missing.length === 0, missing_months: missing };
  });
  const wagesCents = sumPayroll(shownStores.map((x) => x.id), (x) => x.wages);
  const taxesCents = sumPayroll(shownStores.map((x) => x.id), (x) => x.taxes);
  const wagesFixed = shownStores.reduce((a, x) => a + months.reduce((b, m) => b + (payrollOf.get(x.id)?.get(m)?.wages_fixed ?? 0), 0), 0);
  const taxesFixed = shownStores.reduce((a, x) => a + months.reduce((b, m) => b + (payrollOf.get(x.id)?.get(m)?.taxes_fixed ?? 0), 0), 0);
  const wagesVariable = shownStores.reduce((a, x) => a + months.reduce((b, m) => b + (payrollOf.get(x.id)?.get(m)?.wages_variable ?? 0), 0), 0);
  const monthsMissingAll = months.filter((m) => !shownStores.some((x) => payrollOf.get(x.id)?.get(m)?.wages));
  const shownItems = input.salaryLines === false ? items.filter((i) => i.group !== "salaries") : items;

  // ── sales one by one ──
  const orderAccts: Array<OrderAcct & { code: string | null }> = [];
  let carried = false;
  for (const lm of lms) {
    for (const s of shownStores) {
      const en = lm.entities.get(s.id);
      if (en?.orders) carried = true;
      for (const o of Object.values(en?.orders ?? {})) orderAccts.push({ ...o, code: s.code });
    }
  }
  carried = carried || orderAccts.length > 0 || shownEntities.every((en) => !en.sales_count);
  const rowsAll: SaleRow[] = orderAccts.map((o) => {
    const goods = o.gross ?? o.net + (o.tax ?? 0);
    return {
      date: o.date,
      number: (o.sale_id ? input.refs?.sale(o.sale_id) : o.order_id ? input.refs?.order(o.order_id) : undefined) ?? null,
      channel: o.channel ?? "pos",
      store: o.code,
      gross: goods,
      shipping: o.shipping ?? 0,
      tax: o.tax ?? 0,
      net: o.net,
      cogs: o.cogs ?? 0,
      seller_code: o.seller_code ?? null,
      kind: o.net < 0 ? "refund" : "sale",
    };
  });
  rowsAll.sort((a, b) => a.date.localeCompare(b.date) || String(a.number).localeCompare(String(b.number)));
  const truncated = rowsAll.length > MAX_SALE_ROWS;
  const listed = truncated ? rowsAll.slice(rowsAll.length - MAX_SALE_ROWS) : rowsAll;
  const omitted = truncated ? rowsAll.slice(0, rowsAll.length - MAX_SALE_ROWS) : [];
  const channelFigs = (ch: "pos" | "web") => figuresDollars(figures(rowsAll.filter((r) => r.channel === ch)));
  const ordersBlock = carried && orderAccts.length ? { rows: listed.map(dollarsRow), truncated, totals: figuresDollars(figures(rowsAll)), omitted: figuresDollars(figures(omitted)) } : null;

  // ── percentage rules: base × % = amount ──
  const defs = new Map<string, { pct: number | null }>();
  if (input.rules) {
    for (const s of shownStores) for (const r of percentRulesOf(input.rules, s.id, input.toggles ?? [])) {
      const cur = defs.get(r.key);
      defs.set(r.key, { pct: cur && cur.pct !== r.pct ? null : r.pct });
    }
  }
  const ruleRows = wf.variable.percent_rules.map((r) => {
    const amount = cents(r.amount);
    const base = carried && orderAccts.length ? orderAccts.filter((o) => o.percent_rules.some((x) => x.key === r.key)).reduce((a, o) => a + Math.max(0, (o.gross ?? 0) + (o.shipping ?? 0) - (o.tax ?? 0)), 0) : null;
    const pct = defs.get(r.key)?.pct ?? null;
    return { key: r.key, label: r.label, pct, base: dollarsOf(base), amount: r.amount, rounding: base !== null && pct !== null ? d(amount - Math.round((base * pct) / 100)) : null };
  });

  // ── cost of goods ──
  const lineRows = Object.entries(e.cogs_lines ?? {})
    .map(([key, row]) => ({ key, label: row.label, line: row.line as string, type: cogsTypeOfConcept(key, row.line) as CostType, amount: d(row.cents), qty: row.qty ?? 0, orders: row.orders ?? 0 }))
    .sort((a, b) => b.amount - a.amount || a.label.localeCompare(b.label));
  const perSaleItems = Object.entries(e.per_sale_items ?? {}).map(([item_id, c]) => {
    const r = itemById.get(item_id);
    const row = e.cogs_lines?.[`${PER_SALE_KEY_PREFIX}${item_id}`];
    return { item_id, description: (r?.description as string | null) ?? row?.label ?? null, unit_amount: d(Number(r?.amount_cents) || 0), sales: row?.orders ?? 0, amount: d(c) };
  }).sort((a, b) => b.amount - a.amount || String(a.description).localeCompare(String(b.description)));
  const manualCostSales = carried && orderAccts.length ? orderAccts.filter((o) => (o.cogs_adjust ?? 0) !== 0).length : null;

  // ── accordions against the cascade ──
  const acc = accordionsOf({
    items: costRows.filter((r) => !(r as { deleted_at?: unknown }).deleted_at).map((r) => ({ ...(r as object), id: String(r.id), amount_cents: Number(r.amount_cents) })) as never,
    all: e,
    stores: shownStores.map((s) => ({ id: s.id, sales_count: perStoreEntity.get(s.id)?.sales_count ?? 0 })),
    storeId,
    rules: input.rules ?? [],
    toggles: input.toggles ?? [],
    cascade: { cogs: k.cogs, payment_fee: k.payment_fee, seller_commission: k.seller_commission, rules_total: k.rules_total, manual: k.manual, fixed: k.fixed ?? 0 },
  });

  // ── the P&L object, the break-even and what each formula is made of ──
  const totals = pnlDollars(computePnl(pnlInputOf(shownEntities)));
  const net = k.net;
  const fixed = k.fixed ?? 0;
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
  const currentMonth = today.slice(0, 7);
  const lastMonth = months[months.length - 1];
  const isCurrent = lastMonth === currentMonth;
  const days = daysOf(lastMonth);
  const left = isCurrent ? days - Number(today.slice(8, 10)) + 1 : 0;
  const be = breakEvenCents(fixed, k.contribution, net);
  const fraction = net > 0 ? k.contribution / net : null;
  const store = storeId ? shownStores.find((s) => s.id === storeId) ?? null : null;
  const web = e.web_net_sales ?? (e.channel === "web" ? e.net_sales : 0);
  const by_month = lms.map((lm) => {
    const ents = shownStores.map((s) => lm.entities.get(s.id)).filter((x): x is EntityMonth => Boolean(x));
    const p = computePnl(pnlInputOf(ents));
    return { month: lm.month, waterfall: entityWaterfall(ents), break_even: dollarsOf(p.break_even), sales_count: ents.reduce((a, x) => a + x.sales_count, 0) };
  });
  const sellers = mergeSellers(lms.map((lm) => lm.sellers.map((s) => ({ seller_id: s.seller_id ?? null, seller_code: s.seller_code, net_sales: s.net_sales, pct: s.pct, commission: s.commission }))));
  const commissionBase = sellers.reduce((a, s) => a + cents(s.net_sales), 0);
  const ownFixed = shownEntities.reduce((s, x) => s + bucketSum(x, "fixed"), 0);
  const sharedFixed = shownEntities.reduce((s, x) => s + bucketSum(x, "shared"), 0);
  const periodDays = months.reduce((a, m) => a + (m === currentMonth ? Number(today.slice(8, 10)) : daysOf(m)), 0);

  // Voided sales of the period (the local day of the void) as negative rows; they explain, they are not in the account.
  const reversals: PnlBreakdown["sales"]["reversals"] = input.voided === undefined || input.voided === null ? null : (() => {
    const rows = input.voided
      .filter((v) => months.some((m) => v.voided_on.startsWith(m)))
      .map((v) => ({ date: v.voided_on, sold_on: v.sold_on, number: v.number || null, store: codeOf.get(v.establishment_id) ?? null, amount: -d(v.total_cents), kind: "void" as const }));
    return { rows: rows.slice(0, MAX_REVERSAL_ROWS), count: rows.length, amount: d(rows.reduce((a, r) => a + cents(r.amount), 0)), truncated: rows.length > MAX_REVERSAL_ROWS, in_account: false as const };
  })();

  return {
    month: lastMonth,
    period: { from: months[0], to: lastMonth, months: [...months], partial: months.includes(currentMonth), label_days: periodDays },
    store: store ? { id: store.id, code: store.code, name: store.name } : null,
    stores: perStore,
    waterfall: wf,
    by_month,
    sales: {
      gross: d(e.gross_sales),
      sales_tax: d(e.sales_tax),
      net: d(e.net_sales),
      pos_net: d(e.net_sales - web),
      web_net: d(web),
      taxable_net: d(e.taxable_net_sales ?? 0),
      exempt_net: d(e.net_sales - (e.taxable_net_sales ?? 0)),
      shipping_income: d(e.shipping_income ?? 0),
      count: e.sales_count,
      avg_ticket: e.sales_count ? d(Math.round(e.net_sales / e.sales_count)) : null,
      by_channel: ordersBlock ? { pos: channelFigs("pos"), web: channelFigs("web") } : null,
      orders: ordersBlock,
      reversals,
    },
    cogs: {
      frames: d(e.cogs.frames), lenses: d(e.cogs.lenses), treatments: d(e.cogs.treatments), per_order: d(e.cogs.per_order), per_sale: d(e.cogs.per_sale),
      adjust: d(k.cogs - e.cogs.total),
      total: wf.cogs,
      lines: lineRows,
      per_sale_items: perSaleItems,
      per_sale_exempt: { own_frame: accountPartsOf(shownEntities).exempt_own_frame, no_frame: accountPartsOf(shownEntities).exempt_no_frame },
      frame_skipped: { amount: wf.frame_cost_skipped, sales: wf.frame_cost_skipped_sales },
      manual_cost_sales: manualCostSales,
      undefined_lines: e.undefined_lines ?? 0,
    },
    fees: { total: wf.variable.payment_fee, by_method: methods, web: d(Math.max(0, e.payment_fees - tillFees)), adjust: d(k.payment_fee - e.payment_fees) },
    // `lm.sellers` is already in dollars (commissionsOf divides once): never d() again.
    commissions: {
      total: wf.variable.seller_commission,
      sellers: sellers.map((s) => ({ seller_code: s.seller_code, net_sales: s.net_sales, pct: s.pct, commission: s.commission })).filter((s) => s.commission || s.net_sales),
      adjust: d(k.seller_commission - sellers.reduce((a, s) => a + cents(s.commission), 0)),
    },
    rules: ruleRows,
    items: shownItems,
    salaries: (() => {
      const rowsOf = (kind: "wages" | "payroll_taxes") => (input.salaryLines === false ? [] : salaryItems.filter((i) => i.payroll_kind === kind).map((i) => ({ id: i.id, description: i.description, owner_store: i.owner_store, charged: i.charged })));
      return {
        total: d(wagesCents + taxesCents),
        count: salaryItems.length,
        item_ids: input.salaryLines === false ? [] : salaryItems.map((i) => i.id),
        wages: { total: d(wagesCents), rows: rowsOf("wages") },
        payroll_taxes: { total: d(taxesCents), rows: rowsOf("payroll_taxes") },
        wages_in_variable: d(wagesVariable),
        registered: shownStores.length === 1 ? payrollStores[0].registered : payrollStores.every((x) => x.registered),
        missing_months: shownStores.length === 1 ? payrollStores[0].missing_months : monthsMissingAll,
        by_store: payrollStores,
      };
    })(),
    accordions: acc.accordions.map((a) => ({ ...a, configured: dollarsOf(a.configured), charged: d(a.charged), by_line: Object.fromEntries(Object.entries(a.by_line).map(([l, v]) => [l, d(v)])) })),
    not_in_accordions: acc.not_in_accordions.map((a) => ({ ...a, charged: d(a.charged) })),
    accordions_check: acc.check,
    totals,
    break_even: {
      fixed: d(fixed), contribution: d(k.contribution), revenue: d(net), fraction, value: dollarsOf(be), result: d(k.result ?? 0),
      gap: be === null ? null : d(net - be),
      per_day_left: be !== null && isCurrent && left > 0 && net < be ? d(Math.round((be - net) / left)) : null,
    },
    explain: {
      net_sales: { gross: d(k.gross), tax: d(k.tax), shipping: d(e.shipping_income ?? 0), net: d(net) },
      gross_profit: { net: d(net), cogs: d(k.cogs), value: d(k.gross_profit) },
      commissions: { base: d(commissionBase), commission: d(k.seller_commission) },
      variable: { commission: d(k.seller_commission), payment_fee: d(k.payment_fee), percent_rules: d(k.rules_total), manual: d(k.manual), value: d(k.variable) },
      fixed_total: { own: d(ownFixed), shared: d(sharedFixed), value: d(fixed) },
      contribution: { gross_profit: d(k.gross_profit), variable: d(k.variable), value: d(k.contribution), revenue: d(net), fraction, pct: wf.contribution_pct, before_rules: d(k.contribution_before_rules) },
      // fixed = wages + payroll taxes + the other own fixed costs + the share of the other shared ones (all in cents here; wages/taxes of every fixed or shared item)
      result: { contribution: d(k.contribution), fixed: d(fixed), salaries: d(wagesFixed), payroll_taxes: d(taxesFixed), other_fixed: d(split.other_fixed), shared: d(split.shared_other), value: d(k.result ?? 0) },
      break_even: { fixed: d(fixed), contribution: d(k.contribution), revenue: d(net), margin: fraction, value: dollarsOf(be) },
    },
    calendar: { days, left, is_current: isCurrent },
  };
}

const dollarsRow = (r: SaleRow): SaleRow => ({ ...r, gross: d(r.gross), shipping: d(r.shipping), tax: d(r.tax), net: d(r.net), cogs: d(r.cogs) });
