import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http";
import { PosError } from "../../../../../lib/pos-data";
import { posHandler } from "../../../../../lib/pos-route";
import { currentMonth, storeAccountDetail } from "../../../../../lib/store-accounts";
import { costScope } from "../../../../../lib/store-costs-route";

/**
 * GET /admin/store-costs/accounts/:code?store=<id>|all&month=… (or &from=&to=)&page=&page_size= — the detail of ONE account:
 * its items (fixed / manual), its concept lines (cost of goods) and its sales, paginated, each linkable to the sale. The detail's
 * sum equals the account's amount to the cent (`detail_reconciles`); a sale-level view that does not add up says so.
 */
export async function GET(req: AuthenticatedMedusaRequest, res: MedusaResponse): Promise<void> {
  await posHandler(req, res, async () => {
    const { storeIds } = await costScope(req);
    const q = req.query as Record<string, string | undefined>;
    const code = Number((req.params as { code?: string }).code);
    if (!Number.isInteger(code)) throw new PosError("bad_account", 400);
    const ym = /^\d{4}-(0[1-9]|1[0-2])$/;
    if ((q.month && !ym.test(q.month)) || (q.from && !ym.test(q.from)) || (q.to && !ym.test(q.to))) throw new PosError("bad_month", 400);
    const now = currentMonth();
    const from = q.from || q.month || q.to || now;
    const to = q.to || q.month || (q.from ? now : from);
    const store = String(q.store ?? "").trim().slice(0, 80);
    if (!store) throw new PosError("store_required", 400);
    res.setHeader("Cache-Control", "no-store");
    res.json(await storeAccountDetail(req.scope, { store, from, to, scopeIds: storeIds, code, page: Number(q.page) || 1, pageSize: Number(q.page_size) || 25 }));
  });
}
