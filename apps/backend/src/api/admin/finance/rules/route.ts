import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http";
import { currentMonthOf, financeRules } from "../../../../lib/finance-rules";
import { periodMonths } from "../../../../lib/pnl-breakdown";
import { PosError } from "../../../../lib/pos-data";
import { posHandler } from "../../../../lib/pos-route";
import { resolvePricingStore } from "../../../../lib/pricing-overview";
import { costScope } from "../../../../lib/store-costs-route";

/**
 * GET /admin/finance/rules?store=<id|all>[&month=YYYY-MM | &from=YYYY-MM&to=YYYY-MM]
 *
 * Everything «Productos y precios → Reglas y comisiones» shows in its
 * accordions: store costs with their monthly normalisation, per-sale cost
 * rules (with that store's «Se cobra» switch when a store is chosen),
 * commissions and the default, the sales-tax rate and the period's store
 * result for the indicators. Owner / superadmin (the /admin/pricing area).
 * F21: the period is the month in progress by default, or `month`, or an interval of whole months (≤ 24, `bad_month` / `bad_range`),
 * the same one the breakdown window speaks about (GET /admin/store-costs/breakdown).
 */
export async function GET(req: AuthenticatedMedusaRequest, res: MedusaResponse): Promise<void> {
  await posHandler(req, res, async () => {
    const { storeIds } = await costScope(req);
    const q = req.query as Record<string, string | undefined>;
    const period = periodMonths(q, currentMonthOf());
    if ("reason" in period) throw new PosError(period.reason, 400);
    const store = await resolvePricingStore(req.scope, q.store);
    if ("reason" in store) throw new PosError(store.reason, 404);
    res.json(await financeRules(req.scope, store.storeId, storeIds, period.months));
  });
}
