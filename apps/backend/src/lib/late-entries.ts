/**
 * F10 · «ENTRADAS POSTERIORES AL MES» — what entered a month AFTER that month was over. Read only, informative.
 *
 * Owner, 6-dic-2026: «Los meses, los cierres de mes o el reporte del mes sí tiene que poder modificarse. Porque puede que
 * haya que agregar algún pedido nuevo que faltó […] hay que facilitar la inserción del ticket de venta en el mes que
 * corresponde. Sí es bueno que se maneje con la fecha de Texas.»
 * THE MONTHS ARE NEVER FROZEN: there is no «cierre de mes» that blocks anything and every monthly report is recomputed
 * each time. In exchange the auditor needs a TRAIL — which sales entered a month after it ended, when and who did it —
 * and this is it. It changes no figure: it is a subset of sales the statement already counts.
 *
 * What counts as «late»: a till sale of the month (its day in the STORE's calendar, America/Chicago, the same clock as
 * `sale_fact.sold_date_local`) whose `pos_sale.backdate.recorded_at` — the instant it was really written into the system
 * (lib/sale-date.ts BackdateRecord) — falls in a LATER month of the store's calendar than the sale. A sale recorded on
 * the 30th at 23:30 Texas time is NOT late even though it is already the 1st in UTC; one recorded at 00:30 of the 1st is.
 * A backdated sale written inside its own month is not late either. A sale without `backdate` was recorded the day it
 * happened: never late. `days_late` = calendar days from the LAST day of the month to the day it was recorded (≥ 1).
 *
 * Voided sales are listed (`voided: true`) so the trail is complete, but they add to no total and to no `count`
 * (`voided_count` says how many). `count` and the totals are of the whole set; `items` is cut at 200 (most recent
 * record first). No patient data: ticket number, dates, amounts, who recorded it and the note the person typed to explain
 * the date (free text: the panel keeps this response in memory only, see adminCache MEMORY_ONLY).
 *
 * `pos_sale.backdate` keeps exactly what this needs (`recorded_at`, `by`, `money_on`, `note`), so there is NO migration.
 */
/*
 * ── Guía en español (F10 · 6-dic-2026) ──
 * Qué es: la lista de ventas que entraron a un mes DESPUÉS de que ese mes terminó (día y mes siempre en hora de la tienda,
 *   America/Chicago). Es solo lectura e informativa: no cambia ninguna cifra del estado mensual y NO bloquea nada (los meses
 *   no se congelan, decisión del dueño del 6-dic-2026).
 * Reglas: «tardía» = la venta es de un mes y se registró (backdate.recorded_at) en un mes posterior; las anuladas se listan
 *   con voided=true y no suman; `items` máximo 200; sin datos del paciente.
 * Quién lo usa: store-month-statement.ts (campo `late_entries` de GET /admin/store-costs/statement) y el panel
 *   (StoreMonthStatement → «Entradas posteriores al mes»).
 * Pruebas: tests/late-entries.test.ts.
 */
import type { MedusaContainer } from "@medusajs/framework/types";
import { ContainerRegistrationKeys } from "@medusajs/framework/utils";
import type { Knex } from "@mikro-orm/knex";
import { localParts } from "./alerts";
import { daysBetween } from "./sale-date";
import { profilesByUser } from "./staff-profile-data";
import { tenant } from "./tenant";

/** How many rows `items` carries at most (the totals are always of the whole set). */
export const LATE_ITEMS_MAX = 200;

/** A till sale as the rule reads it (already joined with its figures). */
export interface LateSaleInput {
  sale_id: string;
  number: string;
  display_id: number | null;
  /** `pos_sale.created_at`: the instant the sale is OF (a backdated sale carries the chosen day). */
  sold_at: Date | string;
  /** `pos_sale.backdate` (BackdateRecord); null = recorded the day it happened. */
  backdate: { recorded_at?: string | null; by?: string | null; money_on?: "sale" | "today" | null; note?: string | null } | null;
  voided: boolean;
  gross_cents: number;
  net_cents: number;
}

export interface LateEntryItem {
  sale_id: string;
  /** The store's own ticket number (Op2-000147). */
  number: string;
  /** The Medusa order's display number; null when unknown. */
  display_id: number | null;
  /** The sale's day, in the store's calendar. */
  sold_date_local: string;
  /** When it was really written into the system (ISO). */
  recorded_at: string;
  /** The day it was recorded, in the store's calendar. */
  recorded_date_local: string;
  recorded_by_name: string | null;
  /** Calendar days from the last day of the sale's month to the day it was recorded (≥ 1). */
  days_late: number;
  gross_cents: number;
  net_cents: number;
  /** When the money was collected: that day (`sale`) or on the day it was recorded (`today`). */
  money_on: "sale" | "today";
  note: string | null;
  voided: boolean;
}

export interface LateEntries {
  /** Live (not voided) sales that entered after their month ended — the whole set. */
  count: number;
  gross_cents: number;
  net_cents: number;
  /** Voided late entries: listed in `items`, added to nothing. */
  voided_count: number;
  items: LateEntryItem[];
  /** F27: articles of a sale of these months corrected in a later month (absent = none). They change no total here. */
  corrected?: LateCorrection[];
}

export interface LateCorrection {
  sale_id: string;
  number: string;
  sold_date_local: string;
  corrected_date_local: string;
  corrected_by_name: string | null;
  before_total_cents: number;
  after_total_cents: number;
}

export const emptyLateEntries = (): LateEntries => ({ count: 0, gross_cents: 0, net_cents: 0, voided_count: 0, items: [] });

const lastDayOfMonth = (month: string): string => {
  const [y, m] = month.split("-").map(Number);
  return `${month}-${String(new Date(Date.UTC(y, m, 0)).getUTCDate()).padStart(2, "0")}`;
};

/**
 * The late entries among `rows`, for the sales whose month is `from`…`to` (YYYY-MM, inclusive). Pure: no I/O.
 * `names` maps a user id to the name shown as «who recorded it».
 */
export function lateEntriesOf(rows: readonly LateSaleInput[], opts: { from: string; to: string; tz: string; names?: ReadonlyMap<string, string>; limit?: number }): LateEntries {
  const { from, to, tz } = opts;
  const out = emptyLateEntries();
  const all: LateEntryItem[] = [];
  for (const r of rows) {
    const rec = r.backdate?.recorded_at;
    if (!rec) continue;
    const soldMs = new Date(r.sold_at).getTime();
    const recMs = new Date(rec).getTime();
    if (!Number.isFinite(soldMs) || !Number.isFinite(recMs)) continue;
    const soldDay = localParts(new Date(soldMs), tz).date;
    const month = soldDay.slice(0, 7);
    if (month < from || month > to) continue;
    const recDay = localParts(new Date(recMs), tz).date;
    if (recDay.slice(0, 7) <= month) continue; // recorded inside its own month: not late
    all.push({
      sale_id: r.sale_id,
      number: r.number,
      display_id: r.display_id,
      sold_date_local: soldDay,
      recorded_at: new Date(recMs).toISOString(),
      recorded_date_local: recDay,
      recorded_by_name: (r.backdate?.by && opts.names?.get(r.backdate.by)) || null,
      days_late: daysBetween(lastDayOfMonth(month), recDay),
      gross_cents: r.gross_cents,
      net_cents: r.net_cents,
      money_on: r.backdate?.money_on === "today" ? "today" : "sale",
      note: (r.backdate?.note ?? "").trim() || null,
      voided: r.voided,
    });
    if (r.voided) out.voided_count += 1;
    else {
      out.count += 1;
      out.gross_cents += r.gross_cents;
      out.net_cents += r.net_cents;
    }
  }
  all.sort((a, b) => (a.recorded_at < b.recorded_at ? 1 : a.recorded_at > b.recorded_at ? -1 : a.number < b.number ? 1 : -1));
  out.items = all.slice(0, opts.limit ?? LATE_ITEMS_MAX);
  return out;
}

const pgOf = (c: MedusaContainer) => c.resolve<Knex>(ContainerRegistrationKeys.PG_CONNECTION);

/**
 * The query of the till sales that may be late: backdated, not deleted, of the stores in view, created inside the
 * span widened two days before and three after (the exact month is decided in the store's calendar by `lateEntriesOf`).
 * Exposed so the tests can check the SQL it writes.
 */
export function lateCandidatesQuery(pg: Knex, args: { from: string; to: string; storeIds: readonly string[] }): Knex.QueryBuilder {
  const first = Date.parse(`${args.from}-01T00:00:00Z`) - 2 * 86_400_000;
  const last = Date.parse(`${lastDayOfMonth(args.to)}T00:00:00Z`) + 3 * 86_400_000;
  return pg("pos_sale as s")
    .whereNull("s.deleted_at")
    .whereNotNull("s.backdate")
    .whereIn("s.establishment_id", args.storeIds.length ? [...args.storeIds] : ["-"])
    .where("s.created_at", ">=", new Date(first))
    .where("s.created_at", "<", new Date(last))
    .select("s.id", "s.number", "s.order_id", "s.status", "s.total_cents", "s.created_at", "s.backdate");
}

/** Names for «who recorded it»: the name the person gave in «Mi perfil», else the account's, else a seller's. */
export async function staffNames(container: MedusaContainer, pg: Knex, ids: string[]): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  if (!ids.length) return out;
  const profiles = await profilesByUser(container, ids).catch(() => new Map());
  for (const [id, pr] of profiles) {
    const name = String((pr as { display_name?: string | null }).display_name ?? "").trim();
    if (name) out.set(id, name);
  }
  const users = (await pg("user").whereIn("id", ids).select("id", "first_name", "last_name").catch(() => [])) as Array<Record<string, unknown>>;
  for (const u of users) {
    const name = [u.first_name, u.last_name].filter(Boolean).join(" ").trim();
    if (name && !out.has(String(u.id))) out.set(String(u.id), name);
  }
  const sellers = (await pg("seller").whereIn("id", ids).whereNull("deleted_at").select("id", "name").catch(() => [])) as Array<Record<string, unknown>>;
  for (const s of sellers) if (s.name && !out.has(String(s.id))) out.set(String(s.id), String(s.name));
  return out;
}

/**
 * The late entries of a span of months for the stores in view (one store, or every store of the person for the
 * consolidated statement: the same rule over the union, so the consolidated is the sum of its stores).
 * It THROWS when a read fails: the caller (store-month-statement.ts) answers `late_entries: null` — «could not be read» —
 * instead of a false «no late entries», and the statement itself still goes out (this part is informative).
 */
export async function loadLateEntries(container: MedusaContainer, args: { from: string; to: string; storeIds: readonly string[] }): Promise<LateEntries> {
  const pg = pgOf(container);
  const tz = tenant().timezone;
  const raw = (await lateCandidatesQuery(pg, args)) as Array<Record<string, unknown>>;
  const parse = (v: unknown): LateSaleInput["backdate"] => {
    if (!v) return null;
    if (typeof v === "string") { try { return JSON.parse(v); } catch { return null; } }
    return typeof v === "object" ? (v as LateSaleInput["backdate"]) : null;
  };
  // Cheap pre-filter in memory (the month is decided in the store's calendar) before looking anything else up.
  const probe = lateEntriesOf(
    raw.map((s) => ({ sale_id: String(s.id), number: String(s.number), display_id: null, sold_at: s.created_at as Date, backdate: parse(s.backdate), voided: s.status === "voided", gross_cents: 0, net_cents: 0 })),
    { from: args.from, to: args.to, tz, limit: Number.MAX_SAFE_INTEGER },
  );
  if (!probe.items.length) return emptyLateEntries();
  const late = new Set(probe.items.map((i) => i.sale_id));
  const sales = raw.filter((s) => late.has(String(s.id)));
  const saleIds = sales.map((s) => String(s.id));
  // The figures the statement itself counts: the sale's facts (gross = total, net = total − tax); a sale without facts
  // yet falls back to the till's total (tax unknown → net = gross).
  const factRows = (await pg("sale_fact").whereNull("deleted_at").where("status", "active").whereIn("sale_id", saleIds).groupBy("sale_id").select("sale_id", pg.raw("SUM(total_cents)::bigint AS total"), pg.raw("SUM(tax_cents)::bigint AS tax"))) as Array<Record<string, unknown>>;
  const facts = new Map(factRows.map((f) => [String(f.sale_id), { gross: Number(f.total) || 0, net: (Number(f.total) || 0) - (Number(f.tax) || 0) }]));
  const orderIds = sales.map((s) => s.order_id).filter(Boolean).map(String);
  const displayRows = orderIds.length ? ((await pg("order").whereIn("id", orderIds).select("id", "display_id").catch(() => [])) as Array<Record<string, unknown>>) : [];
  const display = new Map(displayRows.map((o) => [String(o.id), Number(o.display_id) || null]));
  const userIds = [...new Set(sales.map((s) => parse(s.backdate)?.by).filter((v): v is string => Boolean(v)))];
  const names = await staffNames(container, pg, userIds);
  return lateEntriesOf(
    sales.map((s) => {
      const f = facts.get(String(s.id));
      const total = Number(s.total_cents) || 0;
      return {
        sale_id: String(s.id),
        number: String(s.number),
        display_id: s.order_id ? display.get(String(s.order_id)) ?? null : null,
        sold_at: s.created_at as Date,
        backdate: parse(s.backdate),
        voided: s.status === "voided",
        gross_cents: f ? f.gross : total,
        net_cents: f ? f.net : total,
      };
    }),
    { from: args.from, to: args.to, tz, names },
  );
}

/**
 * F27 · «Corregir montura y lentes» made in a later month (store calendar) than the sale's: added to the late entries as
 * `corrected`. Informative: a read that fails leaves the entries as they were.
 */
export async function withLateCorrections(container: MedusaContainer, args: { from: string; to: string; storeIds: readonly string[] }, late: LateEntries): Promise<LateEntries> {
  try {
    const pg = pgOf(container);
    const tz = tenant().timezone;
    const rows = (await pg("pos_sale_correction as c")
      .join("pos_sale as s", "s.id", "c.sale_id")
      .whereNull("c.deleted_at")
      .whereNull("s.deleted_at")
      .whereIn("s.establishment_id", args.storeIds.length ? [...args.storeIds] : ["-"])
      .orderBy("c.created_at", "desc")
      .select("s.id as sale_id", "s.number", "s.created_at as sold_at", "c.created_at as corrected_at", "c.actor_id", "c.before_total_cents", "c.after_total_cents")) as Array<Record<string, unknown>>;
    const day = (v: unknown) => localParts(new Date(v as string), tz).date;
    const found = rows.filter((r) => {
      if (!r.sold_at || !r.corrected_at) return false;
      const month = day(r.sold_at).slice(0, 7);
      return month >= args.from && month <= args.to && day(r.corrected_at).slice(0, 7) > month;
    });
    if (!found.length) return late;
    const names = await staffNames(container, pg, [...new Set(found.map((r) => String(r.actor_id ?? "")).filter(Boolean))]);
    return {
      ...late,
      corrected: found.slice(0, LATE_ITEMS_MAX).map((r) => ({
        sale_id: String(r.sale_id),
        number: String(r.number),
        sold_date_local: day(r.sold_at),
        corrected_date_local: day(r.corrected_at),
        corrected_by_name: names.get(String(r.actor_id ?? "")) ?? null,
        before_total_cents: Number(r.before_total_cents) || 0,
        after_total_cents: Number(r.after_total_cents) || 0,
      })),
    };
  } catch {
    return late;
  }
}
