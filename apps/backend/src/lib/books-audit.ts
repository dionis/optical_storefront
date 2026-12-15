/*
 * ── Guía en español (F21 · 14-dic-2026) ──
 * Qué es: la AUDITORÍA DE LIBROS (solo lectura) de «una sola cuenta»: por cada tienda y cada mes de un período evalúa, con los datos
 *   reales del libro, las identidades de la cascada (bruto − impuesto = neto; neto − costo = ganancia bruta; − variables = contribución;
 *   − fijos = resultado; equilibrio = fijos ÷ margen y con ventas = equilibrio el resultado es 0) y que las pantallas dicen lo mismo
 *   (Resultado por tienda, estado financiero, desglose) — y, por mes, que Σ tiendas = total y que cada partida compartida reparte
 *   exactamente su cargo. Cada comprobación: `{ id, expected, actual, diff_cents, ok }` (dólares y centavos de diferencia).
 * Reglas: puro (no lee la base: `booksAuditOf` recibe el libro ya cargado) y en centavos. Nada se escribe. Un desacuerdo NO se corrige
 *   aquí: se muestra, para que el contador y el dueño lo vean.
 * Ruta: GET /admin/finance/reconcile/books?from=YYYY-MM&to=YYYY-MM[&store=]. Pruebas: tests/books-audit.test.ts.
 */
import { cascadeCents, sumParts } from "./finance-waterfall";
import { accountPartsOf, entityWaterfall, pnlInputOf, statementOf, type EntityMonth, type LoadedLedger } from "./financial-statement";
import { monthPnlOf } from "./store-pnl";
import { breakEvenCents, computePnl, monthlyCharge } from "./store-costs";
import { isEnabled } from "./store-cost-toggle";

export interface BookCheck {
  id: string;
  /** Dollars. */
  expected: number;
  actual: number;
  diff_cents: number;
  ok: boolean;
  /** Tolerance in cents when the identity is true only up to rounding (the break-even). */
  tolerance_cents?: number;
}

/** Informational, never a failure of an identity. F21: `salaries_registered` = the store-month has wages registered (cost items of tax category `payroll`); nothing is estimated. */
export interface BookNotice {
  id: "salaries_registered";
  registered: boolean;
  /** Dollars registered that month (wages / the employer's payroll taxes). */
  wages: number;
  payroll_taxes: number;
}

export interface BookRow {
  /** A store (id, code) or the whole view (`all`). */
  store: { id: string; code: string };
  month: string;
  checks: BookCheck[];
  notices: BookNotice[];
}

export interface BooksAudit {
  from: string;
  to: string;
  months: string[];
  rows: BookRow[];
  summary: { rows: number; checks: number; failed: number; ok: boolean; failed_checks: Array<{ store: string; month: string; id: string; diff_cents: number }>; notices: Array<{ store: string; month: string; id: BookNotice["id"]; registered: false }> };
}

const d = (cents: number) => Math.round(cents) / 100;
const cents = (v: number) => Math.round(v * 100);

/** The checks of one set of entity-months (one store, or all of them). Cents in, `BookCheck`s out. */
function checksOf(ents: readonly EntityMonth[], ctx: { pnlStore?: ReturnType<typeof monthPnlOf>["stores"][number]; pnlTotal?: ReturnType<typeof monthPnlOf>["total"] }): BookCheck[] {
  const out: BookCheck[] = [];
  const chk = (id: string, expected: number, actual: number, tolerance = 0) => {
    const diff = actual - expected;
    out.push({ id, expected: d(expected), actual: d(actual), diff_cents: diff, ok: Math.abs(diff) <= tolerance, ...(tolerance ? { tolerance_cents: tolerance } : {}) });
  };
  const k = cascadeCents(accountPartsOf(ents));
  const wf = entityWaterfall(ents);
  const shipping = ents.reduce((s, e) => s + (e.shipping_income ?? 0), 0);
  const fixedItems = ents.reduce((s, e) => s + e.costs.reduce((a, c) => a + (c.bucket !== "variable" ? c.cents : 0), 0), 0);
  const manualItems = ents.reduce((s, e) => s + e.costs.reduce((a, c) => a + (c.bucket === "variable" ? c.cents : 0), 0), 0);

  // the ledger's own sums against the cascade
  chk("gross_vs_ledger", ents.reduce((s, e) => s + e.gross_sales, 0) + shipping, k.gross);
  chk("tax_vs_ledger", ents.reduce((s, e) => s + e.sales_tax, 0), k.tax);
  chk("net_vs_ledger", ents.reduce((s, e) => s + e.net_sales, 0) + shipping, k.net);
  // bruto − impuesto = neto … resultado, as the cascade (in dollars) prints them
  chk("gross_minus_tax_is_net", cents(wf.gross) - cents(wf.tax), cents(wf.net));
  chk("net_minus_cogs_is_gross_profit", cents(wf.net) - cents(wf.cogs), cents(wf.gross_profit));
  const variable = cents(wf.variable.seller_commission) + cents(wf.variable.payment_fee) + wf.variable.percent_rules.reduce((s, r) => s + cents(r.amount), 0) + cents(wf.variable.manual);
  chk("variable_lines_sum", variable, cents(wf.variable.total));
  chk("gross_profit_minus_variable_is_contribution", cents(wf.gross_profit) - cents(wf.variable.total), cents(wf.contribution));
  chk("fixed_vs_cost_items", fixedItems, cents(wf.fixed ?? 0));
  chk("manual_vs_cost_items", manualItems, cents(wf.variable.manual));
  chk("contribution_minus_fixed_is_result", cents(wf.contribution) - cents(wf.fixed ?? 0), cents(wf.result ?? 0));
  // the cost of goods by concept (plus the owner's manual replacement) is the cascade's cost
  const lines = ents.reduce((s, e) => s + Object.values(e.cogs_lines ?? {}).reduce((a, r) => a + r.cents, 0), 0);
  chk("cogs_lines_vs_computed", ents.reduce((s, e) => s + e.cogs.total, 0), lines);
  // the screens
  const p = computePnl(pnlInputOf(ents));
  chk("pnl_contribution_vs_cascade", k.contribution, p.contribution);
  chk("pnl_result_vs_cascade", k.result ?? 0, p.result);
  chk("pnl_variable_vs_cascade", k.variable, p.variable_total);
  if (ctx.pnlStore || ctx.pnlTotal) {
    const row = (ctx.pnlStore ?? ctx.pnlTotal)!;
    chk("rules_pnl_result_vs_cascade", k.result ?? 0, cents(row.result));
    chk("rules_pnl_contribution_vs_cascade", k.contribution, cents(row.contribution));
  }
  const st = statementOf(ents);
  chk("statement_contribution_vs_cascade", k.contribution, st.memo.contribution);
  chk("statement_result_vs_cascade", k.result ?? 0, st.memo.result);
  chk("statement_bridge_to_net_income", st.net_income, st.memo.result + st.memo.result_bridge.percent_rules + st.memo.result_bridge.manual_material_cost + st.memo.result_bridge.fee_timing + st.memo.result_bridge.commission_diff + st.memo.result_bridge.revenue_diff);
  // break-even: THE function, and at that sales level the result is 0 (±1 cent of rounding)
  const be = breakEvenCents(k.fixed ?? 0, k.contribution, k.net);
  chk("break_even_vs_function", be ?? 0, p.break_even ?? 0);
  chk("break_even_vs_statement", be ?? 0, st.memo.break_even ?? 0);
  if (be !== null && k.net > 0) chk("break_even_result_is_zero", 0, Math.round((be * k.contribution) / k.net) - (k.fixed ?? 0), 1);
  return out;
}

const noticeOf = (ents: readonly EntityMonth[], everyStore: boolean): BookNotice[] => {
  const sum = (t: string) => ents.reduce((s, e) => s + e.costs.reduce((a, c) => a + (c.tax_category === t ? c.cents : 0), 0), 0);
  const wages = sum("payroll");
  const has = (e: EntityMonth) => e.costs.some((c) => c.tax_category === "payroll" && c.cents !== 0);
  return [{ id: "salaries_registered", registered: ents.length > 0 && (everyStore ? ents.every(has) : ents.some(has)), wages: d(wages), payroll_taxes: d(sum("payroll_taxes")) }];
};

/** The audit of a loaded ledger, for the months and the stores shown. Pure. */
export function booksAuditOf(loaded: Pick<LoadedLedger, "ledger" | "shownStores" | "rules" | "items" | "toggles" | "activeStoreIds">, months: string[]): BooksAudit {
  const rows: BookRow[] = [];
  for (const month of months) {
    const lm = loaded.ledger.find((l) => l.month === month);
    if (!lm) continue;
    const pnl = monthPnlOf(loaded, month);
    const all: EntityMonth[] = [];
    for (const s of loaded.shownStores) {
      const e = lm.entities.get(s.id);
      if (!e) continue;
      all.push(e);
      rows.push({ store: { id: s.id, code: s.code }, month, checks: checksOf([e], { pnlStore: pnl.stores.find((x) => x.establishment_id === s.id) }), notices: noticeOf([e], false) });
    }
    // all the stores in view: the sum of the stores is the total, and every shared item splits exactly its charge
    const checks = checksOf(all, { pnlTotal: pnl.total });
    const perStore = all.map((e) => cascadeCents(accountPartsOf([e])));
    const sumK = cascadeCents(sumParts(all.map((e) => accountPartsOf([e]))));
    const totalK = cascadeCents(accountPartsOf(all));
    const push = (id: string, expected: number, actual: number) => checks.push({ id, expected: d(expected), actual: d(actual), diff_cents: actual - expected, ok: actual === expected });
    push("sum_of_stores_net", totalK.net, perStore.reduce((s, x) => s + x.net, 0));
    push("sum_of_stores_contribution", totalK.contribution, perStore.reduce((s, x) => s + x.contribution, 0));
    push("sum_of_stores_result", totalK.result ?? 0, perStore.reduce((s, x) => s + (x.result ?? 0), 0));
    push("sum_of_stores_vs_sum_parts", sumK.contribution, totalK.contribution);
    const everyActiveInView = loaded.activeStoreIds.every((id) => loaded.shownStores.some((s) => s.id === id));
    if (everyActiveInView) {
      const shared = loaded.items.filter((it) => !it.establishment_id && !it.per_sale);
      const expected = shared.reduce((s, it) => {
        const carriers = loaded.activeStoreIds.filter((id) => isEnabled(it.id, id, loaded.toggles as never, "cost"));
        return carriers.length ? s + monthlyCharge(it, month) : s;
      }, 0);
      const split = all.reduce((s, e) => s + e.costs.reduce((a, c) => a + (c.bucket === "shared" ? c.cents : 0), 0), 0);
      push("shared_items_split_exactly", expected, split);
    }
    rows.push({ store: { id: "all", code: "ALL" }, month, checks, notices: noticeOf(all, true) });
  }
  const failed = rows.flatMap((r) => r.checks.filter((c) => !c.ok).map((c) => ({ store: r.store.code, month: r.month, id: c.id, diff_cents: c.diff_cents })));
  const notices = rows.flatMap((r) => r.notices.filter((n) => !n.registered).map((n) => ({ store: r.store.code, month: r.month, id: n.id, registered: false as const })));
  return { from: months[0], to: months[months.length - 1], months, rows, summary: { rows: rows.length, checks: rows.reduce((s, r) => s + r.checks.length, 0), failed: failed.length, ok: failed.length === 0, failed_checks: failed.slice(0, 200), notices: notices.slice(0, 500) } };
}
