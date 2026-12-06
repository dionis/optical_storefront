import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http";
import { localParts } from "../../../../lib/alerts";
import { PosError } from "../../../../lib/pos-data";
import { posHandler } from "../../../../lib/pos-route";
import { costScope } from "../../../../lib/store-costs-route";
import { storeStatement } from "../../../../lib/store-month-statement";
import { tenant } from "../../../../lib/tenant";

/**
 * GET /admin/store-costs/statement?store=<id>|all&month=YYYY-MM (or &from=YYYY-MM&to=YYYY-MM) — THE statement of ONE store, or consolidated (`all`), for a month or a range (T21), read only:
 * the accrual income statement with cost of goods by type and fixed expenses by category, the payments to make in the
 * month (cash), the proration / amortisation table, and its own reconciliation with /admin/store-costs/pnl and the
 * waterfall (lib/store-month-statement.ts). The panel computes nothing. F10: it also carries `late_entries`, the trail of the
 * sales that entered a month after it ended (lib/late-entries.ts; read only, changes no figure; the months are never frozen). Same permission as the result with costs
 * («Ver costos» or «Gestionar costos»); a person with a store scope reads only their stores.
 */
export async function GET(req: AuthenticatedMedusaRequest, res: MedusaResponse): Promise<void> {
  await posHandler(req, res, async () => {
    const { storeIds } = await costScope(req);
    const q = req.query as Record<string, string | undefined>;
    const ym = /^\d{4}-(0[1-9]|1[0-2])$/;
    if ((q.month && !ym.test(q.month)) || (q.from && !ym.test(q.from)) || (q.to && !ym.test(q.to))) throw new PosError("bad_month", 400);
    const now = localParts(new Date(), tenant().timezone).date.slice(0, 7);
    // `month` = one month; `from`/`to` = a range (year to date: from=YYYY-01).
    const from = q.from || q.month || q.to || now;
    const to = q.to || q.month || (q.from ? now : from);
    const store = String(q.store ?? "").trim().slice(0, 80);
    if (!store) throw new PosError("store_required", 400);
    if (storeIds !== null && !storeIds.length) throw new PosError("forbidden_store", 403);
    res.setHeader("Cache-Control", "no-store");
    res.json(await storeStatement(req.scope, { store, from, to, scopeIds: storeIds }));
  });
}
