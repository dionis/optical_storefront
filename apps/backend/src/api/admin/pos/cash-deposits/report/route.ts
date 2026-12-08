import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http";
import { closedSessions, isMonth, listDeposits, monthReport, reportView, storeToday } from "../../../../../lib/cash-deposit";
import { PosError } from "../../../../../lib/pos-data";
import { posHandler, posScope, scopeStoreIds, sellableStore } from "../../../../../lib/pos-route";

/**
 * GET /admin/pos/cash-deposits/report?month=YYYY-MM&store= — «Efectivo contado vs depositado»
 * of the month, per store: what the registers counted when they closed in the month, what was
 * deposited in the month, the difference (positive = still to deposit) and how many closings
 * still owe a deposit. Own stores only.
 */
export async function GET(req: AuthenticatedMedusaRequest, res: MedusaResponse): Promise<void> {
  await posHandler(req, res, async () => {
    const scope = await posScope(req);
    const q = req.query as Record<string, string | undefined>;
    const month = q.month || storeToday().slice(0, 7);
    if (!isMonth(month)) throw new PosError("deposit_bad_month");
    const storeIds = q.store ? [(await sellableStore(req, scope, q.store)).id] : await scopeStoreIds(req, scope);
    const [sessions, deposits] = await Promise.all([closedSessions(req.scope, storeIds, month), listDeposits(req.scope, { storeIds })]);
    res.json({ report: reportView(monthReport(month, storeIds ?? [], sessions, deposits)) });
  });
}
