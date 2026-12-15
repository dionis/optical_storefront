import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http";
import { localParts } from "../../../../lib/alerts";
import { PosError } from "../../../../lib/pos-data";
import { posHandler } from "../../../../lib/pos-route";
import { costScope } from "../../../../lib/store-costs-route";
import { spanPnl } from "../../../../lib/store-pnl";
import { periodMonths } from "../../../../lib/pnl-breakdown";
import { tenant } from "../../../../lib/tenant";

/**
 * GET /admin/store-costs/pnl?month=YYYY-MM (or ?from=&to=) — result of each store and break-even
 * (HU-96), commissions per seller (HU-34) and the settlement with non-own
 * stores (HU-33). With «Ver costos» or «Gestionar costos».
 */
export async function GET(req: AuthenticatedMedusaRequest, res: MedusaResponse): Promise<void> {
  await posHandler(req, res, async () => {
    const { storeIds } = await costScope(req);
    const q = req.query as Record<string, string | undefined>;
    // F21: `month` (or none = the month in progress), or `from`/`to` for an interval of whole months (≤ 24). A malformed month is `bad_month`.
    // (a malformed `month` alone keeps answering the month in progress, as this route always did)
    const period = periodMonths(q.month && !/^\d{4}-\d{2}$/.test(q.month) && !q.from && !q.to ? { ...q, month: undefined } : q, localParts(new Date(), tenant().timezone).date.slice(0, 7));
    if ("reason" in period) throw new PosError(period.reason, 400);
    if (storeIds !== null && !storeIds.length) throw new PosError("forbidden_store", 403);
    res.json(await spanPnl(req.scope, period.months, storeIds));
  });
}
