import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http";
import { localParts } from "../../../../lib/alerts";
import { listEstablishments } from "../../../../lib/establishments";
import { canSellAt } from "../../../../lib/pos";
import { PosError } from "../../../../lib/pos-data";
import { posHandler, posScope, scopeStoreIds } from "../../../../lib/pos-route";
import { loadAging } from "../../../../lib/receivables-aging-data";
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
 * F22: las consultas viven en lib/receivables-aging-data.ts (`loadAging`), que también lee el Vector fiscal.
 */
const YMD = /^\d{4}-\d{2}-\d{2}$/;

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

    const { doc, check } = await loadAging(req.scope, { scope, ids, store, from, to, asof, tz, stores });
    res.setHeader("Cache-Control", "no-store");
    res.json({
      ...doc,
      period: from && to ? { from, to } : null,
      check,
    });
  });
}
