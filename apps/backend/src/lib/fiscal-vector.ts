/*
 * ── Guía en español (F22 · 14-dic-2026) ──
 * Qué es: el «Vector fiscal» del panel Ejecutivo: UNA hoja con lo que entra (verde), el impuesto de venta cobrado, lo que sale (rojo, por
 *   grupos y partidas), el saldo, lo que está por cobrar en la calle (ámbar), por tienda, mes a mes, el puente a la presentación fiscal y las
 *   comprobaciones. Cada fila y cada total lleva su explicación con las cifras REALES (`explain`).
 * Regla de oro: NO calcula nada por su cuenta. Lee el desglose F21 (`PnlBreakdown`, que ya es la cascada `cascadeCents` sobre el libro, una sola
 *   carga para todo el intervalo), el estado (`statementOf`, para el puente y el «Informe fiscal») y la antigüedad de cobros
 *   (`receivablesAgingOf`). Aquí solo se ARREGLAN esas cifras en filas; todo en centavos enteros; cada total = suma de sus filas; las identidades
 *   contra la cascada y contra el estado se evalúan en `explain.checks` (`diff_cents`).
 * Qué NO hace: no decide qué es deducible (agrupa por el renglón fiscal que el dueño ya asignó, `tax_category`); no estima sueldos; no inventa:
 *   lo que no hay sale como bloque `available:false` con su motivo. No lleva nombres de pacientes salvo en `receivables.people` (bloque aparte,
 *   `printable:false`), con las mismas reglas que la ruta de antigüedad de cobros.
 * Presentación de gestión; la declaración la prepara el contador.
 * Función pura: `buildFiscalVector(input)`. La lectura de la base está en lib/fiscal-vector-data.ts; la ruta, en api/admin/finance/fiscal-vector.
 */
import { AGING_BUCKETS, BUCKET_RANGES, type AgingDoc, type AgingGroup, type AgingSection } from "./receivables-aging";
import type { AgingCheck } from "./receivables-aging-data";
import type { PnlBreakdown } from "./pnl-breakdown";
import { lastDayOf, type Statement } from "./financial-statement";
import { taxCategoryOf } from "./store-costs";

// ── Money ────────────────────────────────────────────────────────────────────

/** Dollars (a whole number of cents ÷ 100) back to cents. Exact. `+ 0` turns -0 into 0. */
const c = (v: number | null | undefined): number => Math.round((v ?? 0) * 100) + 0;
const d = (cents: number): number => cents / 100 + 0;
const mo = (cents: number) => ({ amount: d(cents), amount_cents: cents });
const sum = (xs: readonly number[]): number => xs.reduce((a, b) => a + b, 0);
const pct1 = (part: number, whole: number): number | null => (whole > 0 ? Math.round((part / whole) * 1000) / 10 : null);

// ── The document ─────────────────────────────────────────────────────────────

/** Where the F21 window opens for a figure (its tabs: sales, gross, costs, margin, result, breakeven, full). */
export interface RowsRef {
  tab: "sales" | "gross" | "costs" | "margin" | "result" | "breakeven" | "full";
  store: string | null;
  from: string;
  to: string;
  /** Cost item ids / concept keys / method codes / seller codes / rule keys that make the figure up (what the panel highlights). */
  ids?: string[];
  keys?: string[];
}

export interface Operand {
  key: string;
  label?: string | null;
  label_key?: string | null;
  amount?: number;
  amount_cents?: number;
  /** A number that is not money (count, %, factor, days). */
  value?: number | string | boolean | null;
  unit?: "pct" | "count" | "days" | "months" | "ratio" | "date" | "text";
}

export interface ExplainEntry {
  /** i18n key of «Cómo se calcula» (the panel writes the sentence and fills it with `operands`). */
  formula_key: string;
  operands: Operand[];
  rows_ref: RowsRef | null;
  /** The figure itself, cents (null for a text/ratio entry). */
  result_cents: number | null;
}

export interface Check {
  id: string;
  label_key: string;
  /** `identity` = must hold by construction; `data` = depends on data outside the books (receivables vs sales). */
  kind: "identity" | "data";
  expected_cents: number;
  actual_cents: number;
  diff_cents: number;
  ok: boolean;
}

export interface FvRow {
  id: string;
  key: string;
  label_key: string | null;
  /** Text that comes from the owner's data (a cost's description, a rule's name, a seller's code…). */
  label: string | null;
  amount: number;
  amount_cents: number;
  [extra: string]: unknown;
}

export interface FvGroup {
  id: string;
  key: string;
  label_key: string;
  rows: FvRow[];
  subtotal: number;
  subtotal_cents: number;
  [extra: string]: unknown;
}

export interface AgingAgg {
  total: number;
  total_cents: number;
  count: number;
  buckets: Array<{ key: string; from: number; to: number | null; amount: number; cents: number; count: number }>;
  by_store: Array<{ store_id: string; code: string; name: string; total: number; total_cents: number; count: number; buckets: Array<{ key: string; cents: number; count: number }> }>;
}

export interface FiscalVector {
  period: { from: string; to: string; months: string[]; partial: boolean; label_days: number; from_day: string; to_day: string };
  scope: { store: { id: string; code: string; name: string } | null; stores: Array<{ id: string; code: string; name: string }>; includes_web: boolean };
  generated_at: string;
  timezone: string;
  currency: string;
  business: { name: string; legal_name: string };
  disclaimer_key: string;
  inflows: { key: "inflows"; channel_split: boolean; rows: FvRow[]; total: number; total_cents: number };
  pass_through: { key: "pass_through"; label_key: string; note_key: string; sales_tax: number; sales_tax_cents: number; taxable_sales: number; taxable_sales_cents: number; exempt_sales: number; exempt_sales_cents: number; by_month: Array<{ month: string; amount: number; amount_cents: number }> };
  outflows: { key: "outflows"; groups: FvGroup[]; total: number; total_cents: number };
  balance: {
    key: "balance";
    amount: number;
    amount_cents: number;
    negative: boolean;
    margin_pct: number | null;
    cascade: { net_cents: number; cogs_cents: number; gross_profit_cents: number; variable_cents: number; contribution_cents: number; contribution_pct: number | null; fixed_cents: number; result_cents: number };
    break_even: { fixed: number; contribution: number; revenue: number; fraction: number | null; value: number | null; value_cents: number | null; result: number; gap: number | null; gap_cents: number | null; per_day_left: number | null };
  };
  receivables: Receivables;
  salaries: {
    key: "salaries";
    total: number;
    total_cents: number;
    wages: number;
    wages_cents: number;
    payroll_taxes: number;
    payroll_taxes_cents: number;
    wages_in_variable: number;
    registered: boolean;
    missing_months: string[];
    warning_key: string | null;
    by_store: Array<{ id: string; code: string; total: number; total_cents: number; wages: number; payroll_taxes: number; registered: boolean; missing_months: string[] }>;
  };
  by_store: Array<{
    id: string;
    code: string;
    name: string;
    sales_count: number;
    inflows: number;
    inflows_cents: number;
    tax: number;
    tax_cents: number;
    outflows: number;
    outflows_cents: number;
    salaries: number;
    salaries_cents: number;
    balance: number;
    balance_cents: number;
    negative: boolean;
    receivable: number | null;
    receivable_cents: number | null;
  }> | null;
  by_month: Array<{ month: string; sales_count: number; inflows: number; inflows_cents: number; tax: number; tax_cents: number; outflows: number; outflows_cents: number; balance: number; balance_cents: number; negative: boolean }>;
  bridge: {
    key: "bridge";
    note_key: string;
    start: { balance: number; balance_cents: number };
    steps: Array<{ id: string; key: string; label_key: string; delta: number; delta_cents: number }>;
    end: { net_income: number; net_income_cents: number };
    /** The «Informe fiscal» lines the bridge ends on (GET /admin/finance/statement of the same stores and months). */
    fiscal: { revenue_cents: number; cogs_cents: number; gross_profit_cents: number; opex_cents: number; operating_income_cents: number; net_income_cents: number; sales_tax_cents: number; payroll_cents: number; payroll_taxes_cents: number };
    diff_cents: number;
  };
  explain: { rows: Record<string, ExplainEntry>; checks: Check[]; ok: boolean; failed: number };
}

export type Receivables =
  | { available: false; reason: string }
  | {
      available: true;
      asof: string;
      note_key: string;
      definitions: { period_key: string; street_key: string };
      /** What patients owe TODAY for sales of the period. */
      period: AgingAgg;
      /** What patients owe today in total (every open sale of the stores in view). */
      street: AgingAgg;
      collected: { available: boolean; reason: string | null; amount: number | null; amount_cents: number | null; pos_cents: number | null; web_cents: number | null; sales: number | null };
      relation: { available: boolean; sales_gross_cents: number; net_sales_cents: number; collected_cents: number | null; receivable_cents: number; collected_pct: number | null; receivable_pct: number | null; diff_cents: number | null; ok: boolean | null };
      insurers: { available: false; reason: string } | { available: true; period: AgingAgg; street: AgingAgg; rows: Array<{ key: string; payer: string | null; total: number; total_cents: number; count: number; oldest_days: number }> };
      /** People who owe, with names: apart, so the panel can leave it out of the printed sheet. Same visibility as the aging route. */
      people: { printable: false; truncated: boolean; rows: Array<{ key: string; name: string | null; total: number; total_cents: number; count: number; oldest_days: number; numbers: string[]; buckets: Array<{ key: string; cents: number; count: number }> }> } | null;
      check: { period: AgingCheck; street: AgingCheck };
    };

export interface ReceivablesInput {
  asof: string;
  /** Aging of the sales of the period (`from`/`to`) and of every open sale. */
  period: AgingDoc;
  street: AgingDoc;
  period_check: AgingCheck;
  street_check: AgingCheck;
  /** Paid and still owed (cents) of the till sales of the period that have a `sale_fact` row (the Ejecutivo's query); null = could not be read. */
  cash: { paid_cents: number; balance_cents: number; sales: number } | null;
}

export interface FiscalVectorInput {
  breakdown: PnlBreakdown;
  /** `statementOf` over the SAME entity-months as the breakdown (stores in view × months of the period), cents. */
  statement: Statement;
  generated_at: string;
  business: { name: string; legal_name: string; timezone: string; currency: string };
  includes_web: boolean;
  /** null = not read: the block says so with `receivables_reason`. */
  receivables: ReceivablesInput | null;
  receivables_reason?: string;
}

const MAX_PEOPLE = 200;

// ── Builders ─────────────────────────────────────────────────────────────────

const op = (key: string, cents: number, label?: string | null, label_key?: string | null): Operand => ({ key, ...(label !== undefined ? { label } : {}), ...(label_key !== undefined ? { label_key } : {}), ...mo(cents) });
const val = (key: string, value: number | string | boolean | null, unit?: Operand["unit"], label?: string | null): Operand => ({ key, value, ...(unit ? { unit } : {}), ...(label !== undefined ? { label } : {}) });

function agg(section: AgingSection): AgingAgg {
  const buckets = (g: AgingGroup) => AGING_BUCKETS.map((k) => ({ key: k, cents: g.buckets[k].cents, count: g.buckets[k].count }));
  return {
    total: d(section.total_cents),
    total_cents: section.total_cents,
    count: section.count,
    buckets: BUCKET_RANGES.map((r) => ({ key: r.key, from: r.from, to: r.to, amount: d(section.buckets[r.key].cents), cents: section.buckets[r.key].cents, count: section.buckets[r.key].count })),
    by_store: section.by_store.map((s) => ({ store_id: s.store_id, code: s.code, name: s.name, total: d(s.total_cents), total_cents: s.total_cents, count: s.count, buckets: buckets(s) })),
  };
}

export function buildFiscalVector(i: FiscalVectorInput): FiscalVector {
  const b = i.breakdown;
  const wf = b.waterfall;
  const P = b.period;
  const storeId = b.store?.id ?? null;
  const from = P.from;
  const to = P.to;
  const ref = (tab: RowsRef["tab"], extra: Pick<RowsRef, "ids" | "keys"> = {}): RowsRef => ({ tab, store: storeId, from, to, ...extra });

  // The cascade of what is in view, in cents (dollar figures of a Waterfall are whole cents ÷ 100).
  const K = {
    gross: c(wf.gross),
    tax: c(wf.tax),
    net: c(wf.net),
    cogs: c(wf.cogs),
    gross_profit: c(wf.gross_profit),
    commission: c(wf.variable.seller_commission),
    fee: c(wf.variable.payment_fee),
    rules: sum(wf.variable.percent_rules.map((r) => c(r.amount))),
    manual: c(wf.variable.manual),
    variable: c(wf.variable.total),
    contribution: c(wf.contribution),
    fixed: c(wf.fixed),
    result: c(wf.result),
  };
  const totalCost = K.cogs + K.variable + K.fixed;

  const explain: Record<string, ExplainEntry> = {};
  const put = (id: string, formula_key: string, operands: Operand[], rows_ref: RowsRef | null, result_cents: number | null) => {
    explain[id] = { formula_key, operands, rows_ref, result_cents };
  };
  const mkRow = (id: string, key: string, label_key: string | null, label: string | null, cents: number, extra: Record<string, unknown> = {}): FvRow => ({ id, key, label_key, label, ...mo(cents), ...extra });
  const rowOps = (rows: readonly FvRow[]): Operand[] => rows.map((r) => op(r.id, r.amount_cents, r.label, r.label_key));
  const mkGroup = (id: string, key: string, label_key: string, rows: FvRow[], extra: Record<string, unknown> = {}): FvGroup => {
    const subtotal = sum(rows.map((r) => r.amount_cents));
    return { id, key, label_key, rows, ...extra, subtotal: d(subtotal), subtotal_cents: subtotal };
  };

  // ── ENTRADAS (inflows): what customers were charged, tax included, by channel, and the delivery charged ──
  const by = b.sales.by_channel;
  const shipTotal = c(b.sales.shipping_income);
  const split = by !== null || b.sales.count === 0;
  const inRows: FvRow[] = [];
  if (split) {
    const pos = by?.pos ?? { count: 0, gross: 0, shipping: 0, tax: 0, net: 0, cogs: 0 };
    const web = by?.web ?? { count: 0, gross: 0, shipping: 0, tax: 0, net: 0, cogs: 0 };
    const rPos = mkRow("inflow.pos", "pos", "fv.inflow.pos", null, c(pos.gross), { sales_count: pos.count });
    const rWeb = mkRow("inflow.web", "web", "fv.inflow.web", null, c(web.gross), { sales_count: web.count });
    const rShip = mkRow("inflow.shipping", "shipping", "fv.inflow.shipping", null, c(pos.shipping) + c(web.shipping), { sales_count: null });
    inRows.push(rPos, rWeb, rShip);
    for (const [r, f, name] of [[rPos, pos, "pos"], [rWeb, web, "web"]] as const) {
      put(r.id, "fv.f.gross_channel", [val("sales", f.count, "count"), op("gross", c(f.gross)), op("tax", c(f.tax)), op("net", c(f.net))], ref("sales", { keys: [name] }), r.amount_cents);
    }
    put(rShip.id, "fv.f.shipping", [val("sales_with_delivery", web.count, "count"), op("shipping", rShip.amount_cents)], ref("sales", { keys: ["shipping"] }), rShip.amount_cents);
  } else {
    // Sales exist but the ledger did not carry them one by one: no channel split to show (never invented).
    const rAll = mkRow("inflow.sales", "sales", "fv.inflow.sales", null, K.gross - shipTotal, { sales_count: b.sales.count });
    const rShip = mkRow("inflow.shipping", "shipping", "fv.inflow.shipping", null, shipTotal, { sales_count: null });
    inRows.push(rAll, rShip);
    put(rAll.id, "fv.f.gross_channel", [val("sales", b.sales.count, "count"), op("gross", rAll.amount_cents), op("tax", K.tax)], ref("sales"), rAll.amount_cents);
    put(rShip.id, "fv.f.shipping", [op("shipping", shipTotal)], ref("sales", { keys: ["shipping"] }), shipTotal);
  }
  const inTotal = sum(inRows.map((r) => r.amount_cents));
  put("inflow.total", "fv.f.sum_rows", rowOps(inRows), ref("sales"), inTotal);

  // ── Impuesto de venta cobrado (not income: money remitted to the state) ──
  const taxable = c(b.sales.taxable_net);
  const exempt = c(b.sales.exempt_net);
  put("tax.total", "fv.f.tax_collected", [val("sales", b.sales.count, "count"), op("taxable_sales", taxable), op("exempt_sales", exempt), op("sales_tax", K.tax)], ref("sales", { keys: ["tax"] }), K.tax);
  put("tax.taxable", "fv.f.taxable_sales", [op("taxable_sales", taxable), op("sales_tax", K.tax)], ref("sales", { keys: ["tax"] }), taxable);
  put("tax.exempt", "fv.f.exempt_sales", [op("net_goods", taxable + exempt), op("taxable_sales", taxable)], ref("sales", { keys: ["tax"] }), exempt);

  // ── SALIDAS (outflows) ──
  const groups: FvGroup[] = [];

  // 1 · cost of goods
  const g = b.cogs;
  const cogsOf = (line: string) => b.cogs.lines.filter((l) => l.line === line).map((l) => op(l.key, c(l.amount), l.label));
  const cogsRows: FvRow[] = (
    [
      ["frames", g.frames],
      ["lenses", g.lenses],
      ["treatments", g.treatments],
      ["per_order", g.per_order],
      ["per_sale", g.per_sale],
    ] as const
  ).map(([k, v]) => {
    const r = mkRow(`out.cogs.${k}`, k, `fv.cogs.${k}`, null, c(v));
    put(r.id, "fv.f.cogs_part", [...cogsOf(k), val("concepts", cogsOf(k).length, "count")], ref("gross", { keys: b.cogs.lines.filter((l) => l.line === k).map((l) => l.key) }), r.amount_cents);
    return r;
  });
  if (c(g.adjust) !== 0) {
    const r = mkRow("out.cogs.adjust", "adjust", "fv.cogs.adjust", null, c(g.adjust));
    put(r.id, "fv.f.cogs_adjust", [op("cogs_cascade", c(g.total)), op("cogs_parts", sum(cogsRows.map((x) => x.amount_cents))), val("sales_with_manual_cost", g.manual_cost_sales, "count")], ref("gross", { keys: ["adjust"] }), r.amount_cents);
    cogsRows.push(r);
  }
  const gCogs = mkGroup("out.cogs", "cogs", "fv.group.cogs", cogsRows, { tab: "gross" });
  put(gCogs.id, "fv.f.sum_rows", rowOps(cogsRows), ref("gross"), gCogs.subtotal_cents);
  groups.push(gCogs);

  // 2 · commissions by seller
  const comRows: FvRow[] = b.commissions.sellers.map((s) => {
    const r = mkRow(`out.commissions.${s.seller_code ?? "none"}`, s.seller_code ?? "none", s.seller_code ? null : "fv.commissions.no_seller", s.seller_code, c(s.commission), { pct: s.pct, base_cents: c(s.net_sales), base: d(c(s.net_sales)) });
    put(r.id, "fv.f.commission", [op("net_sales", c(s.net_sales)), val("pct", s.pct, "pct"), op("commission", r.amount_cents)], ref("margin", { keys: [s.seller_code ?? "none"] }), r.amount_cents);
    return r;
  });
  if (c(b.commissions.adjust) !== 0) {
    const r = mkRow("out.commissions.adjust", "adjust", "fv.commissions.adjust", null, c(b.commissions.adjust));
    put(r.id, "fv.f.adjust", [op("cascade", c(b.commissions.total)), op("sellers", sum(comRows.map((x) => x.amount_cents)))], ref("margin"), r.amount_cents);
    comRows.push(r);
  }
  const gCom = mkGroup("out.commissions", "commissions", "fv.group.commissions", comRows, { tab: "margin" });
  put(gCom.id, "fv.f.sum_rows", rowOps(comRows), ref("margin"), gCom.subtotal_cents);
  groups.push(gCom);

  // 3 · payment fees by method
  const feeRows: FvRow[] = b.fees.by_method.map((m) => {
    const r = mkRow(`out.fees.${m.method_code}`, m.method_code, null, m.method_code, c(m.amount), { count: m.count });
    put(r.id, "fv.f.fee_method", [val("payments", m.count, "count"), op("fees", r.amount_cents)], ref("margin", { keys: [m.method_code] }), r.amount_cents);
    return r;
  });
  if (c(b.fees.web) !== 0) {
    const r = mkRow("out.fees.web", "web", "fv.fees.web", null, c(b.fees.web), { count: null });
    put(r.id, "fv.f.fee_web", [op("web_gross", by ? c(by.web.gross) + c(by.web.shipping) : 0), op("fees", r.amount_cents)], ref("margin", { keys: ["web"] }), r.amount_cents);
    feeRows.push(r);
  }
  // What the methods and the web gateway do not explain (a fee recorded in another month…): the cascade's fee less the rows above, in the open.
  const feeResidual = K.fee - sum(feeRows.map((x) => x.amount_cents));
  if (feeResidual !== 0) {
    const r = mkRow("out.fees.adjust", "adjust", "fv.fees.adjust", null, feeResidual);
    put(r.id, "fv.f.fee_adjust", [op("cascade", K.fee), op("by_payment_date", sum(feeRows.map((x) => x.amount_cents)))], ref("margin"), r.amount_cents);
    feeRows.push(r);
  }
  const gFee = mkGroup("out.fees", "fees", "fv.group.fees", feeRows, { tab: "margin" });
  put(gFee.id, "fv.f.sum_rows", rowOps(feeRows), ref("margin"), gFee.subtotal_cents);
  groups.push(gFee);

  // 4 · the owner's percentage rules. They are set aside from each sale (a reserve / provision), not a payment to a third party: the real
  //     outlay, if any, is a cost item. The system has no field that says otherwise, so every rule is labelled so (`provision: true`).
  const ruleRows: FvRow[] = b.rules.map((r0) => {
    const r = mkRow(`out.rules.${r0.key}`, r0.key, null, r0.label, c(r0.amount), { pct: r0.pct, base_cents: r0.base === null ? null : c(r0.base), base: r0.base, rounding_cents: r0.rounding === null ? null : c(r0.rounding), provision: true, provision_key: "fv.rules.provision" });
    put(r.id, "fv.f.rule", [op("base", c(r0.base)), val("pct", r0.pct, "pct"), ...(r0.rounding === null ? [] : [op("rounding", c(r0.rounding))]), op("amount", r.amount_cents)], ref("margin", { keys: [r0.key] }), r.amount_cents);
    return r;
  });
  const gRules = mkGroup("out.rules", "rules", "fv.group.rules", ruleRows, { tab: "margin", provision: true, note_key: "fv.rules.provision" });
  put(gRules.id, "fv.f.sum_rows", rowOps(ruleRows), ref("margin"), gRules.subtotal_cents);
  groups.push(gRules);

  // Cost items: salaries (any bucket), «variables a mano», and the other fixed (own + share of the shared) by tax category.
  const itemCents = (it: { charged: number }) => c(it.charged);
  const itemOperands = (it: PnlBreakdown["items"][number]): Operand[] => [
    op("typed_amount", c(it.amount), it.description),
    val("frequency", it.frequency, "text"),
    ...(it.factor ? [val("factor", `${it.factor.num}/${it.factor.den}`, "ratio")] : []),
    ...(it.amortize_months ? [val("amortize_months", it.amortize_months, "months")] : []),
    val("months_charged", it.months_charged, "months"),
    ...(it.per_sale ? [val("sales", it.sales_count, "count")] : []),
    ...(it.share_pct !== null ? [op("item_total", c(it.month_total)), val("share_pct", it.share_pct, "pct")] : []),
    op("charged", itemCents(it)),
  ];
  const itemObj = (it: PnlBreakdown["items"][number]) => ({
    id: it.id,
    description: it.description,
    owner_store: it.owner_store,
    shared: it.owner_store === null,
    bucket: it.bucket,
    tax_category: taxCategoryOf(it),
    frequency: it.frequency,
    typed_amount: it.amount,
    share_pct: it.share_pct,
    months_charged: it.months_charged,
    ...mo(itemCents(it)),
  });

  const sal = b.salaries;
  const salItems = b.items.filter((x) => x.group === "salaries");
  const wagesItems = salItems.filter((x) => x.payroll_kind === "wages");
  const taxItems = salItems.filter((x) => x.payroll_kind === "payroll_taxes");
  const wagesCents = c(sal.wages.total);
  const taxesCents = c(sal.payroll_taxes.total);
  const wagesRow = mkRow("out.salaries.wages", "wages", "fv.salaries.wages", null, wagesCents, { items: wagesItems.map(itemObj) });
  const taxesRow = mkRow("out.salaries.payroll_taxes", "payroll_taxes", "fv.salaries.payroll_taxes", null, taxesCents, { items: taxItems.map(itemObj) });
  for (const [r, list] of [[wagesRow, wagesItems], [taxesRow, taxItems]] as const) {
    put(r.id, "fv.f.sum_items", [...list.map((it) => op(it.id, itemCents(it), it.description)), val("items", list.length, "count")], ref("costs", { ids: list.map((x) => x.id) }), r.amount_cents);
    for (const it of list) put(`out.salaries.item.${it.id}`, "fv.f.cost_item", itemOperands(it), ref("costs", { ids: [it.id] }), itemCents(it));
  }
  const salaryRows = [wagesRow, taxesRow];
  const salWarning = sal.registered ? null : "fv.salaries.not_registered";
  const gSal = mkGroup("out.salaries", "salaries", "fv.group.salaries", salaryRows, { tab: "costs", registered: sal.registered, missing_months: sal.missing_months, warning_key: salWarning });
  put(gSal.id, "fv.f.sum_rows", [...rowOps(salaryRows), val("registered", sal.registered, "text"), val("missing_months", sal.missing_months.join(","), "text")], ref("costs", { ids: salItems.map((x) => x.id) }), gSal.subtotal_cents);

  // «Variables a mano» that are not payroll.
  const manualItems = b.items.filter((x) => x.group !== "salaries" && x.bucket === "variable");
  const manualRows = manualItems.map((it) => {
    const r = mkRow(`out.manual.item.${it.id}`, it.id, null, it.description, itemCents(it), { items: [itemObj(it)], tax_category: taxCategoryOf(it) });
    put(r.id, "fv.f.cost_item", itemOperands(it), ref("costs", { ids: [it.id] }), r.amount_cents);
    return r;
  });
  const gMan = mkGroup("out.manual", "manual", "fv.group.manual", manualRows, { tab: "costs" });
  put(gMan.id, "fv.f.sum_rows", rowOps(manualRows), ref("costs", { ids: manualItems.map((x) => x.id) }), gMan.subtotal_cents);

  // The other fixed (the store's own and its share of the shared ones), by the tax category the owner filed each under.
  const fixedItems = b.items.filter((x) => x.group !== "salaries" && x.bucket !== "variable");
  const byCat = new Map<string, PnlBreakdown["items"]>();
  for (const it of fixedItems) {
    const cat = taxCategoryOf(it);
    (byCat.get(cat) ?? byCat.set(cat, []).get(cat)!).push(it);
  }
  const fixedRows: FvRow[] = [...byCat.entries()]
    .map(([cat, list]) => {
      const own = sum(list.filter((x) => x.bucket === "fixed").map(itemCents));
      const shared = sum(list.filter((x) => x.bucket === "shared").map(itemCents));
      const r = mkRow(`out.fixed.${cat}`, cat, `fv.tax.${cat}`, null, own + shared, { tax_category: cat, own_cents: own, shared_cents: shared, own: d(own), shared: d(shared), items: list.map(itemObj) });
      put(r.id, "fv.f.sum_items", [...list.map((it) => op(it.id, itemCents(it), it.description)), op("own", own), op("shared", shared)], ref("costs", { ids: list.map((x) => x.id) }), r.amount_cents);
      for (const it of list) put(`out.fixed.item.${it.id}`, "fv.f.cost_item", itemOperands(it), ref("costs", { ids: [it.id] }), itemCents(it));
      return r;
    })
    .sort((a, z) => z.amount_cents - a.amount_cents || a.key.localeCompare(z.key));
  const gFix = mkGroup("out.fixed", "fixed", "fv.group.fixed", fixedRows, { tab: "costs", own_cents: sum(fixedRows.map((r) => Number(r.own_cents))), shared_cents: sum(fixedRows.map((r) => Number(r.shared_cents))) });
  put(gFix.id, "fv.f.sum_rows", rowOps(fixedRows), ref("costs", { ids: fixedItems.map((x) => x.id) }), gFix.subtotal_cents);
  groups.push(gMan, gSal, gFix);

  const outTotal = sum(groups.map((x) => x.subtotal_cents));
  put("out.total", "fv.f.sum_groups", groups.map((x) => op(x.id, x.subtotal_cents, null, x.label_key)), ref("result"), outTotal);

  // ── SALDO ──
  const balance = inTotal - K.tax - outTotal;
  put("balance", "fv.f.balance", [op("inflows", inTotal), op("sales_tax", K.tax), op("outflows", outTotal), op("balance", balance)], ref("result"), balance);
  const marginPct = pct1(balance, K.net);
  put("balance.margin", "fv.f.margin", [op("balance", balance), op("net_sales", K.net), val("margin_pct", marginPct, "pct")], ref("margin"), null);
  const be = b.break_even;
  put(
    "balance.break_even",
    "fv.f.break_even",
    [op("fixed", c(be.fixed)), op("contribution", c(be.contribution)), op("revenue", c(be.revenue)), val("fraction", be.fraction, "ratio"), ...(be.value === null ? [] : [op("break_even", c(be.value))]), ...(be.gap === null ? [] : [op("gap", c(be.gap))])],
    ref("breakeven"),
    be.value === null ? null : c(be.value)
  );

  // ── Salaries (F21) ──
  const salariesBlock: FiscalVector["salaries"] = {
    key: "salaries",
    total: d(wagesCents + taxesCents),
    total_cents: wagesCents + taxesCents,
    wages: d(wagesCents),
    wages_cents: wagesCents,
    payroll_taxes: d(taxesCents),
    payroll_taxes_cents: taxesCents,
    wages_in_variable: sal.wages_in_variable,
    registered: sal.registered,
    missing_months: sal.missing_months,
    warning_key: salWarning,
    by_store: sal.by_store.map((s) => ({ id: s.id, code: s.code, total: s.total, total_cents: c(s.total), wages: s.wages, payroll_taxes: s.payroll_taxes, registered: s.registered, missing_months: s.missing_months })),
  };
  put("salaries.total", "fv.f.sum_rows", rowOps(salaryRows), ref("costs", { ids: salItems.map((x) => x.id) }), wagesCents + taxesCents);

  // ── Receivables (POR COBRAR) ──
  const receivables = receivablesOf(i, inTotal, K.net, by, put, ref);

  // ── By store (only when more than one store is in view) ──
  const salByStore = new Map(sal.by_store.map((s) => [s.id, s]));
  const recByStore = new Map(receivables.available ? receivables.period.by_store.map((s) => [s.store_id, s]) : []);
  let byStore: FiscalVector["by_store"] = null;
  if (b.store === null) {
    const rows: NonNullable<FiscalVector["by_store"]> = b.stores.map((s) => {
      const w = s.waterfall;
      const inflows = c(w.gross);
      const tax = c(w.tax);
      const outflows = c(w.cogs) + c(w.variable.total) + c(w.fixed);
      const balanceS = inflows - tax - outflows;
      const rec = recByStore.get(s.id);
      const salaryS = salByStore.get(s.id);
      const row = {
        id: s.id, code: s.code, name: s.name, sales_count: s.sales_count,
        inflows: d(inflows), inflows_cents: inflows, tax: d(tax), tax_cents: tax, outflows: d(outflows), outflows_cents: outflows,
        salaries: d(c(salaryS?.total)), salaries_cents: c(salaryS?.total), balance: d(balanceS), balance_cents: balanceS, negative: balanceS < 0,
        receivable: receivables.available ? d(rec?.total_cents ?? 0) : null, receivable_cents: receivables.available ? rec?.total_cents ?? 0 : null,
      };
      put(`store.${s.id}`, "fv.f.store_balance", [op("inflows", inflows), op("sales_tax", tax), op("cogs", c(w.cogs)), op("variable", c(w.variable.total)), op("fixed", c(w.fixed)), op("balance", balanceS), ...(receivables.available ? [op("receivable", rec?.total_cents ?? 0)] : [])], { tab: "full", store: s.id, from, to }, balanceS);
      return row;
    });
    // A store that owes money for sales of the period but has no ledger figures (never expected): listed, not lost.
    if (receivables.available) {
      for (const r of receivables.period.by_store) {
        if (rows.some((x) => x.id === r.store_id)) continue;
        rows.push({ id: r.store_id, code: r.code, name: r.name, sales_count: 0, inflows: 0, inflows_cents: 0, tax: 0, tax_cents: 0, outflows: 0, outflows_cents: 0, salaries: 0, salaries_cents: 0, balance: 0, balance_cents: 0, negative: false, receivable: r.total, receivable_cents: r.total_cents });
        put(`store.${r.store_id}`, "fv.f.store_balance", [op("receivable", r.total_cents)], { tab: "full", store: r.store_id, from, to }, 0);
      }
    }
    byStore = rows;
  }

  // ── By month ──
  const byMonth: FiscalVector["by_month"] = b.by_month.map((m) => {
    const w = m.waterfall;
    const inflows = c(w.gross);
    const tax = c(w.tax);
    const outflows = c(w.cogs) + c(w.variable.total) + c(w.fixed);
    const bal = inflows - tax - outflows;
    put(`month.${m.month}`, "fv.f.month_balance", [val("sales", m.sales_count, "count"), op("inflows", inflows), op("sales_tax", tax), op("cogs", c(w.cogs)), op("variable", c(w.variable.total)), op("fixed", c(w.fixed)), op("balance", bal)], { tab: "full", store: storeId, from: m.month, to: m.month }, bal);
    return { month: m.month, sales_count: m.sales_count, inflows: d(inflows), inflows_cents: inflows, tax: d(tax), tax_cents: tax, outflows: d(outflows), outflows_cents: outflows, balance: d(bal), balance_cents: bal, negative: bal < 0 };
  });

  // ── Bridge: the management balance → the net income of the fiscal presentation (statementOf, as the «Informe fiscal») ──
  const st = i.statement;
  const br = st.memo.result_bridge;
  const stepDefs: Array<{ key: string; delta: number; ops: Operand[] }> = [
    { key: "percent_rules", delta: br.percent_rules, ops: [op("percent_rules", K.rules), ...ruleRows.map((r) => op(r.id, r.amount_cents, r.label))] },
    { key: "manual_material_cost", delta: br.manual_material_cost, ops: [op("cogs_cascade", st.memo.cogs), op("cogs_by_rules", st.cogs.total)] },
    { key: "fee_timing", delta: br.fee_timing, ops: [op("fees_by_sale", K.fee), op("fees_by_payment_date", st.opex.card_fees)] },
    { key: "commission_diff", delta: br.commission_diff, ops: [op("commission_cascade", K.commission), op("commission_statement", st.opex.commissions)] },
    { key: "revenue_diff", delta: br.revenue_diff, ops: [op("revenue_statement", st.revenue.total), op("net_cascade", st.memo.net)] },
  ];
  const steps = stepDefs.map((s) => {
    const id = `bridge.${s.key}`;
    put(id, `fv.f.bridge_${s.key}`, [...s.ops, op("delta", s.delta)], ref("result", { keys: [s.key] }), s.delta);
    return { id, key: s.key, label_key: `fv.bridge.${s.key}`, ...{ delta: d(s.delta), delta_cents: s.delta } };
  });
  const bridgeEnd = balance + sum(steps.map((s) => s.delta_cents));
  put("bridge.start", "fv.f.balance_start", [op("balance", balance)], ref("result"), balance);
  put("bridge.end", "fv.f.bridge_end", [op("balance", balance), ...steps.map((s) => op(s.id, s.delta_cents, null, s.label_key)), op("net_income", bridgeEnd), op("net_income_statement", st.net_income)], ref("result"), bridgeEnd);

  // ── Checks: every identity, evaluated ──
  const checks: Check[] = [];
  const check = (id: string, label_key: string, expected: number, actual: number, kind: Check["kind"] = "identity") => {
    checks.push({ id, label_key, kind, expected_cents: expected, actual_cents: actual, diff_cents: actual - expected, ok: actual === expected });
  };
  check("inflows_rows", "fv.check.inflows_rows", K.gross, inTotal);
  check("inflows_sales", "fv.check.inflows_sales", c(b.sales.gross) + shipTotal, inTotal);
  check("tax_collected", "fv.check.tax", c(b.sales.sales_tax), K.tax);
  check("tax_taxable_exempt", "fv.check.tax_split", c(b.sales.net), taxable + exempt);
  check("net_cascade", "fv.check.net", c(b.sales.net) + shipTotal, K.net);
  check("cogs_cascade", "fv.check.cogs", K.cogs, gCogs.subtotal_cents);
  check("commissions_cascade", "fv.check.commissions", K.commission, gCom.subtotal_cents);
  check("fees_cascade", "fv.check.fees", K.fee, gFee.subtotal_cents);
  check("rules_cascade", "fv.check.rules", K.rules, gRules.subtotal_cents);
  const taxesVariable = taxesCents - c(b.explain.result.payroll_taxes);
  check("manual_cascade", "fv.check.manual", K.manual - c(sal.wages_in_variable) - taxesVariable, gMan.subtotal_cents);
  check("fixed_cascade", "fv.check.fixed", K.fixed - (c(b.explain.result.salaries) + c(b.explain.result.payroll_taxes)), gFix.subtotal_cents);
  check("salaries_fixed_variable", "fv.check.salaries", wagesCents + taxesCents, c(b.explain.result.salaries) + c(b.explain.result.payroll_taxes) + c(sal.wages_in_variable) + taxesVariable);
  check("outflows_cascade", "fv.check.outflows", totalCost, outTotal);
  check("balance_cascade", "fv.check.balance", K.result, balance);
  check("balance_breakdown", "fv.check.balance_breakdown", c(b.totals.result), balance);
  check("balance_statement_memo", "fv.check.balance_statement", st.memo.result, balance);
  check("net_statement_memo", "fv.check.net_statement", st.memo.net, K.net);
  check("payroll_statement", "fv.check.payroll_statement", st.opex.payroll + st.opex.payroll_taxes, wagesCents + taxesCents);
  check("bridge_end", "fv.check.bridge", st.net_income, bridgeEnd);
  // Each tax line of the statement = what the items filed under it add up to (fixed, shared and manual; payroll is the salaries group).
  const catCents = new Map<string, number>();
  for (const it of b.items) {
    const cat = it.group === "salaries" ? (it.payroll_kind === "wages" ? "payroll" : "payroll_taxes") : taxCategoryOf(it);
    catCents.set(cat, (catCents.get(cat) ?? 0) + itemCents(it));
  }
  const opexOf = (cat: string): number => (cat === "cost_of_goods" ? st.cogs.items : ((st.opex as unknown as Record<string, number>)[cat] ?? 0));
  for (const cat of [...new Set([...catCents.keys(), ...Object.keys(st.opex).filter((k) => !["card_fees", "commissions", "total"].includes(k) && opexOf(k) !== 0)])].sort()) {
    check(`tax_line.${cat}`, "fv.check.tax_line", opexOf(cat), catCents.get(cat) ?? 0);
  }
  if (byStore) {
    check("by_store_inflows", "fv.check.by_store_inflows", inTotal, sum(byStore.map((s) => s.inflows_cents)));
    check("by_store_tax", "fv.check.by_store_tax", K.tax, sum(byStore.map((s) => s.tax_cents)));
    check("by_store_outflows", "fv.check.by_store_outflows", outTotal, sum(byStore.map((s) => s.outflows_cents)));
    check("by_store_balance", "fv.check.by_store_balance", balance, sum(byStore.map((s) => s.balance_cents)));
    check("by_store_salaries", "fv.check.by_store_salaries", wagesCents + taxesCents, sum(byStore.map((s) => s.salaries_cents)));
    if (receivables.available) check("by_store_receivable", "fv.check.by_store_receivable", receivables.period.total_cents, sum(byStore.map((s) => s.receivable_cents ?? 0)));
  }
  check("by_month_inflows", "fv.check.by_month_inflows", inTotal, sum(byMonth.map((m) => m.inflows_cents)));
  check("by_month_tax", "fv.check.by_month_tax", K.tax, sum(byMonth.map((m) => m.tax_cents)));
  check("by_month_outflows", "fv.check.by_month_outflows", outTotal, sum(byMonth.map((m) => m.outflows_cents)));
  check("by_month_balance", "fv.check.by_month_balance", balance, sum(byMonth.map((m) => m.balance_cents)));
  if (receivables.available) {
    const rv = receivables;
    check("receivables_buckets", "fv.check.receivables_buckets", rv.period.total_cents, sum(rv.period.buckets.map((x) => x.cents)));
    check("receivables_street_buckets", "fv.check.receivables_buckets", rv.street.total_cents, sum(rv.street.buckets.map((x) => x.cents)));
    check("receivables_stores", "fv.check.receivables_stores", rv.period.total_cents, sum(rv.period.by_store.map((x) => x.total_cents)));
    check("receivables_on_street", "fv.check.receivables_on_street", rv.check.street.on_street_cents, rv.street.total_cents, "data");
    if (rv.check.period.executive_cents !== null) check("receivables_executive", "fv.check.receivables_executive", rv.check.period.executive_cents, rv.period.total_cents, "data");
    if (rv.relation.available && rv.relation.collected_cents !== null) check("receivables_relation", "fv.check.receivables_relation", rv.relation.sales_gross_cents, rv.relation.collected_cents + rv.relation.receivable_cents, "data");
  }
  const failed = checks.filter((x) => !x.ok).length;

  return {
    period: { from, to, months: [...P.months], partial: P.partial, label_days: P.label_days, from_day: `${from}-01`, to_day: lastDayOf(to) },
    scope: { store: b.store, stores: b.stores.map((s) => ({ id: s.id, code: s.code, name: s.name })), includes_web: i.includes_web },
    generated_at: i.generated_at,
    timezone: i.business.timezone,
    currency: i.business.currency,
    business: { name: i.business.name, legal_name: i.business.legal_name },
    disclaimer_key: "fv.disclaimer",
    inflows: { key: "inflows", channel_split: split, rows: inRows, total: d(inTotal), total_cents: inTotal },
    pass_through: {
      key: "pass_through",
      label_key: "fv.pass_through.title",
      note_key: "fv.pass_through.note",
      sales_tax: d(K.tax),
      sales_tax_cents: K.tax,
      taxable_sales: d(taxable),
      taxable_sales_cents: taxable,
      exempt_sales: d(exempt),
      exempt_sales_cents: exempt,
      by_month: b.by_month.map((m) => ({ month: m.month, ...mo(c(m.waterfall.tax)) })),
    },
    outflows: { key: "outflows", groups, total: d(outTotal), total_cents: outTotal },
    balance: {
      key: "balance",
      ...mo(balance),
      negative: balance < 0,
      margin_pct: marginPct,
      cascade: { net_cents: K.net, cogs_cents: K.cogs, gross_profit_cents: K.gross_profit, variable_cents: K.variable, contribution_cents: K.contribution, contribution_pct: wf.contribution_pct, fixed_cents: K.fixed, result_cents: K.result },
      break_even: { fixed: be.fixed, contribution: be.contribution, revenue: be.revenue, fraction: be.fraction, value: be.value, value_cents: be.value === null ? null : c(be.value), result: be.result, gap: be.gap, gap_cents: be.gap === null ? null : c(be.gap), per_day_left: be.per_day_left },
    },
    receivables,
    salaries: salariesBlock,
    by_store: byStore,
    by_month: byMonth,
    bridge: {
      key: "bridge",
      note_key: "fv.bridge.note",
      start: { balance: d(balance), balance_cents: balance },
      steps,
      end: { net_income: d(bridgeEnd), net_income_cents: bridgeEnd },
      fiscal: { revenue_cents: st.revenue.total, cogs_cents: st.cogs.total_all, gross_profit_cents: st.gross_profit, opex_cents: st.opex.total, operating_income_cents: st.operating_income, net_income_cents: st.net_income, sales_tax_cents: st.sales_tax, payroll_cents: st.opex.payroll, payroll_taxes_cents: st.opex.payroll_taxes },
      diff_cents: st.net_income - bridgeEnd,
    },
    explain: { rows: explain, checks, ok: failed === 0, failed },
  };
}

// ── Receivables ──────────────────────────────────────────────────────────────

function receivablesOf(
  i: FiscalVectorInput,
  inflowsTotal: number,
  netSales: number,
  by: PnlBreakdown["sales"]["by_channel"],
  put: (id: string, formula_key: string, operands: Operand[], rows_ref: RowsRef | null, result_cents: number | null) => void,
  ref: (tab: RowsRef["tab"], extra?: Pick<RowsRef, "ids" | "keys">) => RowsRef
): Receivables {
  const r = i.receivables;
  if (!r) return { available: false, reason: i.receivables_reason ?? "not_read" };
  const period = agg(r.period.patients);
  const street = agg(r.street.patients);
  const recOps = (a: AgingAgg): Operand[] => [...a.buckets.map((x) => op(x.key, x.cents)), val("sales", a.count, "count")];
  put("rec.period", "fv.f.receivable_period", [...recOps(period), val("asof", r.asof, "date")], ref("sales", { keys: ["receivable"] }), period.total_cents);
  put("rec.street", "fv.f.receivable_street", [...recOps(street), val("asof", r.asof, "date")], ref("sales", { keys: ["receivable"] }), street.total_cents);
  for (const bk of period.buckets) put(`rec.period.${bk.key}`, "fv.f.receivable_bucket", [op("balance", bk.cents), val("sales", bk.count, "count"), val("from_days", bk.from, "days"), val("to_days", bk.to, "days")], ref("sales", { keys: ["receivable", bk.key] }), bk.cents);
  for (const s of period.by_store) put(`rec.store.${s.store_id}`, "fv.f.receivable_store", [op("balance", s.total_cents), val("sales", s.count, "count"), ...s.buckets.map((x) => op(x.key, x.cents))], { ...ref("sales", { keys: ["receivable"] }), store: s.store_id }, s.total_cents);

  // collected from the sales of the period: the till's paid amount (pos_sale) + the web's orders (charged at checkout)
  const webCents = by ? Math.round(by.web.gross * 100) + Math.round(by.web.shipping * 100) : null;
  const cashOk = r.cash !== null && webCents !== null;
  const posCents = r.cash ? r.cash.paid_cents : null;
  const collectedCents = cashOk ? (posCents as number) + (webCents as number) : null;
  const collected = {
    available: cashOk,
    reason: cashOk ? null : r.cash === null ? "cash_not_read" : "channel_split_unavailable",
    amount: collectedCents === null ? null : d(collectedCents),
    amount_cents: collectedCents,
    pos_cents: posCents,
    web_cents: webCents,
    sales: r.cash ? r.cash.sales : null,
  };
  put("rec.collected", "fv.f.collected", collectedCents === null ? [val("reason", collected.reason, "text")] : [op("pos_paid", posCents as number), op("web_charged", webCents as number), val("sales", r.cash?.sales ?? null, "count")], ref("sales", { keys: ["collected"] }), collectedCents);
  const recCents = period.total_cents;
  const relation = {
    available: collectedCents !== null,
    sales_gross_cents: inflowsTotal,
    net_sales_cents: netSales,
    collected_cents: collectedCents,
    receivable_cents: recCents,
    collected_pct: collectedCents === null ? null : pct1(collectedCents, inflowsTotal),
    receivable_pct: pct1(recCents, inflowsTotal),
    diff_cents: collectedCents === null ? null : inflowsTotal - (collectedCents + recCents),
    ok: collectedCents === null ? null : inflowsTotal === collectedCents + recCents,
  };
  put("rec.relation", "fv.f.receivable_relation", [op("sales_gross", inflowsTotal), op("net_sales", netSales), ...(collectedCents === null ? [] : [op("collected", collectedCents)]), op("receivable", recCents), val("receivable_pct", relation.receivable_pct, "pct")], ref("sales", { keys: ["receivable", "collected"] }), recCents);

  let insurers: Extract<Receivables, { available: true }>["insurers"];
  if (r.period.insurers && r.street.insurers) {
    const ip = agg(r.period.insurers);
    const is = agg(r.street.insurers);
    insurers = { available: true, period: ip, street: is, rows: r.street.insurers.rows.map((x) => ({ key: x.key, payer: x.name, total: d(x.total_cents), total_cents: x.total_cents, count: x.count, oldest_days: x.oldest_days })) };
    put("rec.insurers", "fv.f.insurers_owed", [...recOps(is), val("claims", is.count, "count")], ref("sales", { keys: ["insurers"] }), is.total_cents);
  } else insurers = { available: false, reason: "role" };

  const rows = r.period.patients.rows;
  const people = {
    printable: false as const,
    truncated: rows.length > MAX_PEOPLE,
    rows: rows.slice(0, MAX_PEOPLE).map((x) => ({
      key: x.key,
      name: x.name,
      total: d(x.total_cents),
      total_cents: x.total_cents,
      count: x.count,
      oldest_days: x.oldest_days,
      numbers: x.numbers,
      buckets: AGING_BUCKETS.map((k) => ({ key: k, cents: x.buckets[k].cents, count: x.buckets[k].count })),
    })),
  };

  return {
    available: true,
    asof: r.asof,
    note_key: "fv.receivables.not_subtracted",
    definitions: { period_key: "fv.receivables.def_period", street_key: "fv.receivables.def_street" },
    period,
    street,
    collected,
    relation,
    insurers,
    people,
    check: { period: r.period_check, street: r.street_check },
  };
}
