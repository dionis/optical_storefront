import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http";
import type { MedusaContainer } from "@medusajs/framework/types";
import { ContainerRegistrationKeys } from "@medusajs/framework/utils";
import type { Knex } from "@mikro-orm/knex";
import { journalOf, journalSaleRefs } from "../../../../lib/journal";
import { PosError } from "../../../../lib/pos-data";
import { posHandler } from "../../../../lib/pos-route";
import { currentMonth } from "../../../../lib/store-accounts";
import { costScope } from "../../../../lib/store-costs-route";
import { statementOfPeriod } from "../../../../lib/store-month-statement";
import { loadPeriod } from "../../../../lib/store-period";

/**
 * GET /admin/store-costs/journal?store=<id>|all&month=YYYY-MM (or &from=&to=) — F4 · FC-8, read only.
 *
 * El «Libro diario» del período (lib/journal.ts): una línea por venta y cuenta (4100 … 6300) y por costo y mes (6900 y
 * 7100 … 7900), con fecha, cuenta, tienda, referencia, debe y haber, y los totales con su comparación contra el estado
 * mensual (`checks`, `ok_reconciles`). El panel lo exporta a CSV / Excel. Mismos privilegios y alcance de tiendas que el
 * estado mensual y «Por partida» (`costs.view` / `costs.manage`).
 */
const pgOf = (c: MedusaContainer) => c.resolve<Knex>(ContainerRegistrationKeys.PG_CONNECTION);

export async function GET(req: AuthenticatedMedusaRequest, res: MedusaResponse): Promise<void> {
  await posHandler(req, res, async () => {
    const { storeIds } = await costScope(req);
    const q = req.query as Record<string, string | undefined>;
    const ym = /^\d{4}-(0[1-9]|1[0-2])$/;
    if ((q.month && !ym.test(q.month)) || (q.from && !ym.test(q.from)) || (q.to && !ym.test(q.to))) throw new PosError("bad_month", 400);
    const now = currentMonth();
    const from = q.from || q.month || q.to || now;
    const to = q.to || q.month || (q.from ? now : from);
    const store = String(q.store ?? "").trim().slice(0, 80);
    if (!store) throw new PosError("store_required", 400);

    const P = await loadPeriod(req.scope, { store, from, to, scopeIds: storeIds, collectOrders: true });
    // Número de cada venta (o del pedido web) en dos consultas, no una por línea.
    const { saleIds, orderIds } = journalSaleRefs(P);
    const pg = pgOf(req.scope);
    const [saleRows, orderRows] = await Promise.all([
      saleIds.length ? (pg("pos_sale").whereIn("id", saleIds).select("id", "number") as Promise<Array<{ id: string; number: string }>>) : Promise.resolve([]),
      orderIds.length ? (pg("order").whereIn("id", orderIds).select("id", "display_id") as Promise<Array<{ id: string; display_id: number | null }>>) : Promise.resolve([]),
    ]);
    const saleNo = new Map(saleRows.map((r) => [r.id, r.number]));
    const orderNo = new Map(orderRows.map((r) => [r.id, r.display_id == null ? undefined : `WEB-${r.display_id}`]));
    res.setHeader("Cache-Control", "no-store");
    res.json(journalOf({ P, statement: statementOfPeriod(P), refs: { sale: (id) => saleNo.get(id), order: (id) => orderNo.get(id) } }));
  });
}
