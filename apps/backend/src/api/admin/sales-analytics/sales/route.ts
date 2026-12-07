import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http";
import { analyticsFilter } from "../../../../lib/analytics-route";
import { posHandler } from "../../../../lib/pos-route";
import { salesList, salesListCount, salesPageSize } from "../../../../lib/sales-analytics";
import { attachSaleEconomics, insightAccess, orderEconomics, salesListTotals } from "../../../../lib/sales-insights";

/**
 * GET /admin/sales-analytics/sales?…&page=&limit= — the sales behind a figure
 * (HU-64), each with what it collected and still owes (`paid`, `balance`) and
 * its money for the store: `cost` (frame, lens and per-order fixed rules),
 * `fee` (the payment's), `commission` (the seller's), `profit`, `margin_pct`
 * and `missing_cost`, added up from the same per-line economics as the panel.
 * Cost, fee, profit and margin come back null unless the caller may see the
 * store's profit (insightAccess: admins, costs.view, costs.manage); the
 * commission also for a seller over their own sales. `access` says which.
 * Each row also describes the sale for the printed reports: `frame_brand`,
 * `frame_model`, `frame_color`, `frame_sku`, `own_frame`, `has_rx`, `lens`
 * (codes) and `lens_summary` ({es, en} labels), plus `customer_phone`.
 *
 * The response says `limit` and `total` as well as `page`, so a client that
 * wants the whole period can ask for its pages at once rather than walking
 * them one at a time waiting to see a short one. `total` is one cheap
 * COUNT(DISTINCT order_id) over the same filter (salesListCount), the figure
 * the summary already computes, not an estimate.
 *
 * F16 · Each row also carries `tax` (sales tax of the sale, dollars; not redacted, it is not a cost), `discount` (already there: the
 * discount given, same definition as `summary.current.discount`) and `contribution` (contribution margin, cascade line 7, dollars; null
 * without profit access like `profit`). The response adds `totals` over the WHOLE filter (not the page): `{ count, gross, tax, net,
 * discount, commission, contribution, waterfall, truncated }` — the same numbers `summary` and `insights` give for that filter, and the
 * sum of the rows of every page to the cent. `commission` is null without commission access; `contribution` and `waterfall` without
 * profit access. It costs every line of the filter (one insights request): so it is opt-in: pass `totals=1` (or `true`)
 * on the first page; without it `totals: null` and the list costs what it always did. A seller's filter is already their own sales, so their totals are too.
 */
export async function GET(req: AuthenticatedMedusaRequest, res: MedusaResponse): Promise<void> {
  await posHandler(req, res, async () => {
    const { filter, scope } = await analyticsFilter(req);
    const q = req.query as Record<string, unknown>;
    const page = Math.max(0, Number(q.page) || 0);
    const limit = salesPageSize(q.limit);
    const access = insightAccess(scope);
    const [rows, total] = await Promise.all([salesList(req.scope, filter, limit, page * limit), salesListCount(req.scope, filter)]);
    const econ = access.profit || access.commission ? await orderEconomics(req.scope, filter, rows.map((r) => r.order_id)) : new Map();
    // Both halves are an end-of-list signal on their own; asking for both keeps
    // a client out of an endless loop if ever the count and the page disagree.
    const wantTotals = ["1", "true"].includes(String(q.totals ?? "").trim().toLowerCase());
    const totals = wantTotals ? await salesListTotals(req.scope, filter, access) : null;
    res.json({ access, sales: attachSaleEconomics(rows, econ, access), page, limit, total, has_more: rows.length === limit && (page + 1) * limit < total, totals });
  });
}
