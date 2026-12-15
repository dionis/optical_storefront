import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http";
import { localParts } from "../../../../lib/alerts";
import { listEstablishments } from "../../../../lib/establishments";
import { loadFiscalVector } from "../../../../lib/fiscal-vector-data";
import { periodMonths } from "../../../../lib/pnl-breakdown";
import { PosError } from "../../../../lib/pos-data";
import { posHandler } from "../../../../lib/pos-route";
import { costScope } from "../../../../lib/store-costs-route";
import { tenant } from "../../../../lib/tenant";

/**
 * GET /admin/finance/fiscal-vector?month=YYYY-MM | from=YYYY-MM&to=YYYY-MM [&store=<id>|all] — F22 «Vector fiscal», solo lectura.
 *
 * Una hoja: entradas, impuesto de venta cobrado, salidas por grupos (con salarios aparte), saldo, por cobrar en la calle, por tienda, mes a
 * mes, puente a la presentación fiscal y comprobaciones. NO calcula nada nuevo: ordena el desglose F21 (la cascada), el estado del «Informe
 * fiscal» y la antigüedad de cobros (lib/fiscal-vector.ts). Permisos: «Ver costos» o «Gestionar costos», como el resultado por tienda
 * (`costScope`): el dueño ve todas las tiendas; quien tiene el privilegio, las suyas. Cobros y aseguradoras: las reglas de receivables-aging.
 * Errores (400): `bad_month`, `bad_range` (≤ 24 meses); 403 `forbidden_store`; 404 `store_not_found`.
 */
export async function GET(req: AuthenticatedMedusaRequest, res: MedusaResponse): Promise<void> {
  await posHandler(req, res, async () => {
    const { scope, storeIds } = await costScope(req);
    const q = req.query as Record<string, string | undefined>;
    const period = periodMonths(q, localParts(new Date(), tenant().timezone).date.slice(0, 7));
    if ("reason" in period) throw new PosError(period.reason, 400);
    const raw = q.store ? String(q.store).trim().slice(0, 80) : "";
    const store = raw && raw !== "all" ? raw : null;
    if (storeIds !== null && !storeIds.length) throw new PosError("forbidden_store", 403);
    if (store && storeIds !== null && !storeIds.includes(store)) throw new PosError("forbidden_store", 403);
    if (store && !(await listEstablishments(req.scope)).some((s) => s.id === store)) throw new PosError("store_not_found", 404);
    res.setHeader("Cache-Control", "no-store");
    res.json(await loadFiscalVector(req.scope, { months: period.months, storeIds, storeId: store, scope }));
  });
}
