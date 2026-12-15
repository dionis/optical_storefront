/*
 * ── Guía en español (F21 · 14-dic-2026) ──
 * Qué es: el corazón puro de la cascada (T18): las PARTES de una venta (o de cualquier suma de ventas) en centavos y la ÚNICA función que
 *   deriva de ellas ingreso neto, ganancia bruta, gastos variables, margen de contribución y resultado. Sin imports: lo usan
 *   finance-waterfall.ts (dólares), store-costs.ts (`computePnl`), financial-statement.ts y store-month-statement.ts.
 * Regla: nadie más resta costos de ingresos. Si una pantalla necesita una cifra de la cuenta, la lee de `cascadeCents`.
 */

export interface PercentRulePart {
  key: string;
  label: string;
  cents: number;
}

/** The components of one order (or any sum of orders), in cents. */
export interface WaterfallParts {
  gross: number;
  tax: number;
  cogs: number;
  seller_commission: number;
  payment_fee: number;
  percent_rules: PercentRulePart[];
  /** Month's manual variable items; 0 where the route cannot know them (`manual_included` false). */
  manual: number;
  fixed: number | null;
  /** T19: the part of `cogs` that is the store's «por venta» items (estuche, limpiador…); already INSIDE `cogs`. */
  per_sale: number;
  /** T19: sales (orders) that would have carried a per-sale item but did not: the patient's own frame / no frame sold. */
  exempt_own_frame: number;
  exempt_no_frame: number;
  /** T19: frame cost LEFT OUT (cents) and sales it was left out of: the store does not count the frame as a cost. Not inside `cogs`. */
  frame_skipped: number;
  frame_skipped_sales: number;
}

/** The whole cascade in integer cents: THE one place where the lines of T18 are derived from the parts (F21: no screen redoes this). */
export interface CascadeCents {
  gross: number;
  tax: number;
  net: number;
  cogs: number;
  gross_profit: number;
  seller_commission: number;
  payment_fee: number;
  rules: PercentRulePart[];
  /** Σ of the percentage rules (the «Reserva para devoluciones»…). */
  rules_total: number;
  manual: number;
  /** Commission + fee + rules + manual (line 6). */
  variable: number;
  contribution: number;
  /** Contribution before the percentage rules: only for a figure that needs it, under its own name (never as `contribution`). */
  contribution_before_rules: number;
  fixed: number | null;
  result: number | null;
  /** Cost of goods + variable + fixed (null without fixed). */
  total_cost: number | null;
}

/** The cascade in cents from the parts: line 3 net, 5 gross profit, 6 variable, 7 contribution, 9 result. Pure. */
export function cascadeCents(p: WaterfallParts): CascadeCents {
  const net = p.gross - p.tax;
  const grossProfit = net - p.cogs;
  const rulesTotal = p.percent_rules.reduce((s, r) => s + r.cents, 0);
  const variable = p.seller_commission + p.payment_fee + rulesTotal + p.manual;
  const contribution = grossProfit - variable;
  return {
    gross: p.gross,
    tax: p.tax,
    net,
    cogs: p.cogs,
    gross_profit: grossProfit,
    seller_commission: p.seller_commission,
    payment_fee: p.payment_fee,
    rules: p.percent_rules.map((r) => ({ key: r.key, label: r.label, cents: r.cents })),
    rules_total: rulesTotal,
    manual: p.manual,
    variable,
    contribution,
    contribution_before_rules: contribution + rulesTotal,
    fixed: p.fixed,
    result: p.fixed === null ? null : contribution - p.fixed,
    total_cost: p.fixed === null ? null : p.cogs + variable + p.fixed,
  };
}

