import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http";
import { PosError } from "../../../../lib/pos-data";
import { posHandler } from "../../../../lib/pos-route";
import { currentMonth, storeAccounts } from "../../../../lib/store-accounts";
import { costScope } from "../../../../lib/store-costs-route";

/**
 * GET /admin/store-costs/accounts?store=<id>|all&month=YYYY-MM (or &from=&to=) — the statement BY ACCOUNT (T21): the fixed chart
 * (4100 sales, 5xxx cost of goods, 6xxx variable, 7xxx fixed) with, per account, accrued, cash due by calendar, by store, by month,
 * previous period and its own reconciliation with the statement. Read only; same permission as the statement.
 */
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
    res.setHeader("Cache-Control", "no-store");
    res.json(await storeAccounts(req.scope, { store, from, to, scopeIds: storeIds }));
  });
}
