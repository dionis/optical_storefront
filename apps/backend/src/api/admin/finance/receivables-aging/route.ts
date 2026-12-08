import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http";
import type { MedusaContainer } from "@medusajs/framework/types";
import { ContainerRegistrationKeys } from "@medusajs/framework/utils";
import type { Knex } from "@mikro-orm/knex";
import { localParts } from "../../../../lib/alerts";
import { listEstablishments } from "../../../../lib/establishments";
import { canSellAt } from "../../../../lib/pos";
import { PosError } from "../../../../lib/pos-data";
import { customerContacts, managesStore, posHandler, posScope, scopeStoreIds } from "../../../../lib/pos-route";
import { receivablesAgingOf, type AgingClaim, type AgingSale } from "../../../../lib/receivables-aging";
import type { AnalyticsFilter } from "../../../../lib/sales-analytics";
import { saleCashQuery } from "../../../../lib/sales-insights";
import { pendingOf, type OpenSaleRow } from "../../../../lib/start-map";
import { tenant } from "../../../../lib/tenant";

/**
 * GET /admin/finance/receivables-aging?store=<id>|all[&from=YYYY-MM-DD&to=YYYY-MM-DD] — F4 · FC-2, read only.
 *
 * Antigüedad de cuentas por cobrar: los saldos que los pacientes aún deben (por tramos 0–30 / 31–60 / 61–90 / +90 días desde
 * la venta) y, aparte, lo que deben las aseguradoras (reclamaciones `pending` / `submitted`). Por tienda y consolidado; cada
 * persona con su saldo por tramo. Permisos como «Cobros pendientes»: cualquier rol, cada uno en SUS tiendas (admin: todas);
 * las aseguradoras solo las ven quienes gestionan la tienda (dueño y encargado), como `GET /admin/pos/insurance-claims`.
 *
 * Los saldos son los de `pos_sale.balance_cents` de las ventas terminadas y no borradas (el predicado de «Dinero en la
 * calle» y de «Cobros pendientes»), así que `patients.total_cents` es esa cifra al centavo. `check` lo demuestra en la propia
 * respuesta:
 *   · `on_street_cents`  la suma que da el mismo recorrido que el mapa de inicio (lib/start-map.ts).
 *   · `executive_cents`  solo con `from`/`to`: la «Por cobrar» del Ejecutivo para ese período (saldo HOY de las ventas del
 *                        período, la misma consulta de la analítica: `saleCashQuery`). Puede diferir si hay ventas sin
 *                        fila de hechos (`sale_fact`); entonces `executive_ok` es false y se dice, no se oculta.
 * Con `from`/`to` el informe se limita a las ventas de ese período (por día de la tienda); sin ellos son TODAS las abiertas.
 */
const YMD = /^\d{4}-\d{2}-\d{2}$/;
const MAX_ROWS = 20_000;
const pgOf = (c: MedusaContainer) => c.resolve<Knex>(ContainerRegistrationKeys.PG_CONNECTION);

export async function GET(req: AuthenticatedMedusaRequest, res: MedusaResponse): Promise<void> {
  await posHandler(req, res, async () => {
    const scope = await posScope(req);
    const q = req.query as Record<string, string | undefined>;
    const tz = tenant().timezone;
    const asof = localParts(new Date(), tz).date;
    const from = q.from && YMD.test(q.from) ? q.from : null;
    const to = q.to && YMD.test(q.to) ? q.to : null;
    if ((q.from && !from) || (q.to && !to) || (from && to && from > to)) throw new PosError("bad_range", 400);

    const stores = await listEstablishments(req.scope);
    let ids = await scopeStoreIds(req, scope);
    const store = String(q.store ?? "all").trim() || "all";
    if (store !== "all") {
      if (!canSellAt(scope, store) || !stores.some((s) => s.id === store)) throw new PosError("forbidden_store", 403);
      ids = [store];
    }
    if (ids && !ids.length) throw new PosError("forbidden_store", 403);

    const pg = pgOf(req.scope);
    const dayOf = (col: string) => pg.raw(`(${col} AT TIME ZONE ?)::date`, [tz]);
    const salesQ = pg("pos_sale as s")
      .whereNull("s.deleted_at")
      .where("s.status", "completed")
      .where("s.balance_cents", ">", 0)
      .select("s.id", "s.number", "s.establishment_id", "s.customer_id", "s.balance_cents", pg.raw("to_char((s.created_at AT TIME ZONE ?)::date, 'YYYY-MM-DD') AS sold_on", [tz]))
      .orderBy("s.created_at", "desc")
      .limit(MAX_ROWS + 1);
    if (ids) salesQ.whereIn("s.establishment_id", ids);
    if (from) salesQ.where(dayOf("s.created_at"), ">=", from);
    if (to) salesQ.where(dayOf("s.created_at"), "<=", to);
    const saleRows = (await salesQ) as Array<Record<string, unknown>>;
    if (saleRows.length > MAX_ROWS) throw new PosError("report_too_large", 413);
    const sales: AgingSale[] = saleRows.map((r) => ({
      id: String(r.id),
      number: String(r.number),
      establishment_id: String(r.establishment_id),
      customer_id: (r.customer_id as string | null) ?? null,
      sold_on: String(r.sold_on),
      balance_cents: Number(r.balance_cents),
    }));

    // Aseguradoras: solo en las tiendas que la persona gestiona (como la ruta de reclamaciones).
    const claimStores = (ids ?? stores.map((s) => s.id)).filter((id) => managesStore(scope, id));
    let claims: AgingClaim[] | null = null;
    if (claimStores.length) {
      const cq = pg("insurance_claim as c")
        .whereNull("c.deleted_at")
        .whereIn("c.status", ["pending", "submitted"])
        .whereIn("c.establishment_id", claimStores)
        .select("c.id", "c.sale_id", "c.establishment_id", "c.payer_name", "c.covered_cents", pg.raw("to_char((c.created_at AT TIME ZONE ?)::date, 'YYYY-MM-DD') AS created_on", [tz]))
        .limit(MAX_ROWS);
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

    const contacts = await customerContacts(req.scope, sales.map((s) => s.customer_id));
    const doc = receivablesAgingOf({
      asof,
      store,
      stores: stores.map((s) => ({ id: s.id, code: s.code, name: s.name })),
      sales,
      claims,
      contactOf: (id) => contacts.get(id),
    });

    // Prueba de igualdad (ver la cabecera): el mismo saldo, contado por el recorrido del mapa de inicio y, con período, por el del Ejecutivo.
    // `pendingOf` es la función del mapa de inicio («Dinero en la calle»): se le pasan las mismas ventas y se compara su suma.
    const openRows: OpenSaleRow[] = sales.map((s) => ({ id: s.id, establishment_id: s.establishment_id, seller_id: null, order_id: null, status: "completed", total_cents: 0, balance_cents: s.balance_cents, promised_on: null, delivered_at: null }));
    const onStreet = pendingOf(openRows, () => undefined, { today: asof, ownSellerId: null, collectStores: null }).pending.on_street.cents;
    let executive: { cents: number; ok: boolean } | null = null;
    if (from && to) {
      const filter: AnalyticsFilter = { from, to, stores: ids };
      const rows = (await saleCashQuery(pg, filter)) as Array<{ id: string; balance_cents: number | string }>;
      const cents = rows.reduce((s, r) => s + Number(r.balance_cents), 0);
      executive = { cents, ok: cents === onStreet };
    }
    res.setHeader("Cache-Control", "no-store");
    res.json({
      ...doc,
      period: from && to ? { from, to } : null,
      check: {
        on_street_cents: onStreet,
        on_street_ok: onStreet === doc.patients.total_cents,
        executive_cents: executive?.cents ?? null,
        executive_ok: executive ? executive.ok : null,
      },
    });
  });
}
