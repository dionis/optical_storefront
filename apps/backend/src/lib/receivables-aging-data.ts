/*
 * ── Guía en español (F22 · 14-dic-2026) ──
 * Qué es: la LECTURA de la base para «Antigüedad de cobros» (antes dentro de la ruta GET /admin/finance/receivables-aging), sacada a una función
 *   para que la ruta y el Vector fiscal (lib/fiscal-vector-data.ts) lean los saldos EXACTAMENTE igual. La aritmética sigue siendo `receivablesAgingOf`
 *   (lib/receivables-aging.ts); aquí solo van las consultas, el alcance de aseguradoras (`managesStore`) y la prueba de igualdad con «Dinero en la calle».
 * Reglas: ventas terminadas, no borradas, con saldo > 0; aseguradoras solo en las tiendas que la persona gestiona; con `from`/`to` el informe se limita
 *   a las ventas (y reclamos) de ese período por día de la tienda. Solo lectura.
 */
import type { MedusaContainer } from "@medusajs/framework/types";
import { ContainerRegistrationKeys } from "@medusajs/framework/utils";
import type { Knex } from "@mikro-orm/knex";
import type { EstablishmentRow } from "./establishments";
import { customerContacts, managesStore } from "./pos-route";
import { PosError } from "./pos-data";
import { receivablesAgingOf, type AgingClaim, type AgingDoc, type AgingSale } from "./receivables-aging";
import type { AnalyticsFilter } from "./sales-analytics";
import { saleCashQuery } from "./sales-insights";
import type { StaffScope } from "./staff-scope";
import { pendingOf, type OpenSaleRow } from "./start-map";

export const AGING_MAX_ROWS = 20_000;
const pgOf = (c: MedusaContainer) => c.resolve<Knex>(ContainerRegistrationKeys.PG_CONNECTION);

export interface AgingCheck {
  /** Lo que da el recorrido del mapa de inicio («Dinero en la calle») sobre las mismas ventas. */
  on_street_cents: number;
  on_street_ok: boolean;
  /** Con período: la «Por cobrar» del Ejecutivo (saldo HOY de las ventas del período con fila de hechos). */
  executive_cents: number | null;
  executive_ok: boolean | null;
}

export interface AgingLoadArgs {
  scope: StaffScope;
  /** Tiendas en vista; null = todas. */
  ids: string[] | null;
  /** Etiqueta de la tienda que se devuelve en el documento («all» o un id). */
  store: string;
  from: string | null;
  to: string | null;
  asof: string;
  tz: string;
  stores: ReadonlyArray<Pick<EstablishmentRow, "id" | "code" | "name">>;
  /** Con nombre y teléfono del paciente (la ruta de antigüedad); false = sin tocar la tabla de clientes. */
  contacts?: boolean;
}

/** El informe de antigüedad y su prueba de igualdad. Lee la base; no escribe. */
export async function loadAging(container: MedusaContainer, a: AgingLoadArgs): Promise<{ doc: AgingDoc; check: AgingCheck }> {
  const { scope, ids, from, to, asof, tz } = a;
  const pg = pgOf(container);
  const dayOf = (col: string) => pg.raw(`(${col} AT TIME ZONE ?)::date`, [tz]);
  const salesQ = pg("pos_sale as s")
    .whereNull("s.deleted_at")
    .where("s.status", "completed")
    .where("s.balance_cents", ">", 0)
    .select("s.id", "s.number", "s.establishment_id", "s.customer_id", "s.balance_cents", pg.raw("to_char((s.created_at AT TIME ZONE ?)::date, 'YYYY-MM-DD') AS sold_on", [tz]))
    .orderBy("s.created_at", "desc")
    .limit(AGING_MAX_ROWS + 1);
  if (ids) salesQ.whereIn("s.establishment_id", ids);
  if (from) salesQ.where(dayOf("s.created_at"), ">=", from);
  if (to) salesQ.where(dayOf("s.created_at"), "<=", to);
  const saleRows = (await salesQ) as Array<Record<string, unknown>>;
  if (saleRows.length > AGING_MAX_ROWS) throw new PosError("report_too_large", 413);
  const sales: AgingSale[] = saleRows.map((r) => ({
    id: String(r.id),
    number: String(r.number),
    establishment_id: String(r.establishment_id),
    customer_id: (r.customer_id as string | null) ?? null,
    sold_on: String(r.sold_on),
    balance_cents: Number(r.balance_cents),
  }));

  // Aseguradoras: solo en las tiendas que la persona gestiona (como la ruta de reclamaciones).
  const claimStores = (ids ?? a.stores.map((s) => s.id)).filter((id) => managesStore(scope, id));
  let claims: AgingClaim[] | null = null;
  if (claimStores.length) {
    const cq = pg("insurance_claim as c")
      .whereNull("c.deleted_at")
      .whereIn("c.status", ["pending", "submitted"])
      .whereIn("c.establishment_id", claimStores)
      .select("c.id", "c.sale_id", "c.establishment_id", "c.payer_name", "c.covered_cents", pg.raw("to_char((c.created_at AT TIME ZONE ?)::date, 'YYYY-MM-DD') AS created_on", [tz]))
      .limit(AGING_MAX_ROWS);
    if (from) cq.where(dayOf("c.created_at"), ">=", from);
    if (to) cq.where(dayOf("c.created_at"), "<=", to);
    claims = ((await cq) as Array<Record<string, unknown>>).map((r) => ({
      id: String(r.id),
      sale_id: String(r.sale_id),
      establishment_id: String(r.establishment_id),
      payer_name: String(r.payer_name),
      covered_cents: Number(r.covered_cents),
      created_on: String(r.created_on),
    }));
  }

  const contacts = a.contacts === false ? new Map<string, { name: string | null; phone: string | null }>() : await customerContacts(container, sales.map((s) => s.customer_id));
  const doc = receivablesAgingOf({
    asof,
    store: a.store,
    stores: a.stores.map((s) => ({ id: s.id, code: s.code, name: s.name })),
    sales,
    claims,
    contactOf: (id) => contacts.get(id),
  });

  // Prueba de igualdad: el mismo saldo, contado por el recorrido del mapa de inicio y, con período, por el del Ejecutivo.
  const openRows: OpenSaleRow[] = sales.map((s) => ({ id: s.id, establishment_id: s.establishment_id, seller_id: null, order_id: null, status: "completed", total_cents: 0, balance_cents: s.balance_cents, promised_on: null, delivered_at: null }));
  const onStreet = pendingOf(openRows, () => undefined, { today: asof, ownSellerId: null, collectStores: null }).pending.on_street.cents;
  let executive: { cents: number; ok: boolean } | null = null;
  if (from && to) {
    const filter: AnalyticsFilter = { from, to, stores: ids };
    const rows = (await saleCashQuery(pg, filter)) as Array<{ id: string; balance_cents: number | string }>;
    const cents = rows.reduce((s, r) => s + Number(r.balance_cents), 0);
    executive = { cents, ok: cents === onStreet };
  }
  return {
    doc,
    check: { on_street_cents: onStreet, on_street_ok: onStreet === doc.patients.total_cents, executive_cents: executive?.cents ?? null, executive_ok: executive ? executive.ok : null },
  };
}
