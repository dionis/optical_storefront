/*
 * ── Guía en español (F22 · 14-dic-2026) ──
 * Qué es: la LECTURA del Vector fiscal. Carga el libro UNA sola vez para todo el intervalo (`loadLedger`), de ahí saca el desglose F21
 *   (`pnlBreakdown`, con ese mismo libro), el estado (`statementOf`) y, aparte, la antigüedad de cobros (`loadAging`, dos veces: ventas del período y todo lo
 *   abierto) y lo cobrado de las ventas del período; y se lo pasa a la función pura `buildFiscalVector` (lib/fiscal-vector.ts).
 * Reglas: solo lectura; permisos = los de costos (`costScope`) y, para cobros, los de la ruta de antigüedad (aseguradoras: `managesStore`).
 *   Si lo de cobros falla, el resto del documento sale y ese bloque dice por qué (`available:false`): una cuenta por cobrar ilegible no debe tirar el saldo.
 */
import type { MedusaContainer } from "@medusajs/framework/types";
import { ContainerRegistrationKeys } from "@medusajs/framework/utils";
import type { Knex } from "@mikro-orm/knex";
import { localParts } from "./alerts";
import { buildFiscalVector, type FiscalVector, type ReceivablesInput } from "./fiscal-vector";
import { lastDayOf, loadLedger, statementOf, type EntityMonth } from "./financial-statement";
import { pnlBreakdown } from "./pnl-breakdown";
import { loadAging } from "./receivables-aging-data";
import type { AnalyticsFilter } from "./sales-analytics";
import { saleCashQuery } from "./sales-insights";
import type { StaffScope } from "./staff-scope";
import { tenant } from "./tenant";

export interface FiscalVectorArgs {
  months: string[];
  /** The stores the person may see; null = every store. */
  storeIds: string[] | null;
  /** One store in view, or null = all of `storeIds`. */
  storeId: string | null;
  scope: StaffScope;
  now?: Date;
}

export async function loadFiscalVector(container: MedusaContainer, a: FiscalVectorArgs): Promise<FiscalVector> {
  const { months } = a;
  const now = a.now ?? new Date();
  const t = tenant();
  const view = a.storeId ? [a.storeId] : a.storeIds;

  // ONE ledger load for the whole interval; the breakdown, the statement and the receivables window read from it.
  const loaded = await loadLedger(container, months, view, { collectOrders: true });
  const breakdown = await pnlBreakdown(container, { months, storeIds: a.storeIds, storeId: a.storeId, loaded });
  const entities = loaded.shownStores.flatMap((s) => months.map((m) => loaded.ledger.find((l) => l.month === m)?.entities.get(s.id)).filter((e): e is EntityMonth => Boolean(e)));
  const statement = statementOf(entities);

  const asof = localParts(now, t.timezone).date;
  const from = `${months[0]}-01`;
  const to = lastDayOf(months[months.length - 1]);
  let receivables: ReceivablesInput | null = null;
  let reason: string | undefined;
  try {
    const base = { scope: a.scope, ids: view, store: a.storeId ?? "all", asof, tz: t.timezone, stores: loaded.stores };
    // The people who owe (names) come only with the period's report; the whole street needs no names.
    const [period, street, cash] = await Promise.all([loadAging(container, { ...base, from, to, contacts: true }), loadAging(container, { ...base, from: null, to: null, contacts: false }), cashOfPeriod(container, { from, to, stores: view })]);
    receivables = { asof, period: period.doc, street: street.doc, period_check: period.check, street_check: street.check, cash };
  } catch (e) {
    reason = e instanceof Error && "reason" in e ? String((e as { reason: unknown }).reason) : "read_failed";
  }
  return buildFiscalVector({
    breakdown,
    statement,
    generated_at: now.toISOString(),
    business: { name: t.name, legal_name: t.legalName, timezone: t.timezone, currency: t.currency.toUpperCase() },
    includes_web: Boolean(loaded.onlineStoreId && (view === null || view.includes(loaded.onlineStoreId))),
    receivables,
    receivables_reason: reason,
  });
}

/** What the till sales of the period (with a `sale_fact` row: the Ejecutivo's own query) collected and still owe, cents. null = could not be read. */
async function cashOfPeriod(container: MedusaContainer, f: AnalyticsFilter): Promise<{ paid_cents: number; balance_cents: number; sales: number } | null> {
  const pg = container.resolve<Knex>(ContainerRegistrationKeys.PG_CONNECTION);
  try {
    const rows = (await saleCashQuery(pg, f)) as Array<{ id: string; paid_cents: number | string; balance_cents: number | string }>;
    return { paid_cents: rows.reduce((s, r) => s + Number(r.paid_cents), 0), balance_cents: rows.reduce((s, r) => s + Number(r.balance_cents), 0), sales: rows.length };
  } catch {
    return null;
  }
}
