import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http";
import { localParts } from "../../../../lib/alerts";
import { periodMonths, pnlBreakdown } from "../../../../lib/pnl-breakdown";
import { PosError } from "../../../../lib/pos-data";
import { posHandler } from "../../../../lib/pos-route";
import { costScope } from "../../../../lib/store-costs-route";
import { tenant } from "../../../../lib/tenant";

/**
 * GET /admin/store-costs/breakdown?month=YYYY-MM | ?from=YYYY-MM&to=YYYY-MM [&store=<id>]
 *
 * Where each figure of the period's result comes from (lib/pnl-breakdown.ts): the parts of the net sales (and each sale), the cost of
 * goods, the payment fees by method, each seller's commission, the percentage rules and each cost item with what it charged, the
 * reconciliation with the screen's accordions and the real operands of each formula. Without `store`, every store the person may see.
 * F21: the period is a month or an interval of whole months (≤ 24; `from ≤ to`; errors `bad_month`, `bad_range`, 400); the month in
 * progress enters «parcial hasta hoy» (`period.partial`). «Ver costos» or «Gestionar costos», like the result itself (/admin/store-costs/pnl).
 */
export async function GET(req: AuthenticatedMedusaRequest, res: MedusaResponse): Promise<void> {
  await posHandler(req, res, async () => {
    const { storeIds } = await costScope(req);
    const q = req.query as Record<string, string | undefined>;
    const period = periodMonths(q, localParts(new Date(), tenant().timezone).date.slice(0, 7));
    if ("reason" in period) throw new PosError(period.reason, 400);
    const store = q.store ? String(q.store).slice(0, 80) : null;
    if (storeIds !== null && !storeIds.length) throw new PosError("forbidden_store", 403);
    if (store && storeIds !== null && !storeIds.includes(store)) throw new PosError("forbidden_store", 403);
    res.setHeader("Cache-Control", "no-store");
    res.json(await pnlBreakdown(req.scope, { months: period.months, storeIds, storeId: store }));
  });
}
