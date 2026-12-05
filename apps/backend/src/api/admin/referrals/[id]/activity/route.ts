import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http";
import type { Logger } from "@medusajs/framework/types";
import { ContainerRegistrationKeys } from "@medusajs/framework/utils";
import { parseBoardDate } from "../../../../../lib/board-dates";
import { fetchBoardOrdersByIds } from "../../../../../lib/order-board";
import { computePayoutBalance, listSellerPayouts } from "../../../../../lib/referral-payouts";
import { listSellerVisits } from "../../../../../lib/referral-visits";
import { referralSourcesByOrder, sellerFactOrders } from "../../../../../lib/sales-analytics";
import {
  attributeSale,
  customerInitials,
  findSellerById,
  netRevenueOf,
  saleCommission,
  sellerSourceOf,
  statsDayFilter,
  type DashboardOrder,
} from "../../../../../lib/sellers";

/**
 * GET /admin/referrals/:id/activity?from&to&limit — recent visits, web orders,
 * payouts and commission balance for a single online promoter.
 */
export async function GET(req: AuthenticatedMedusaRequest, res: MedusaResponse): Promise<void> {
  const logger = req.scope.resolve<Logger>(ContainerRegistrationKeys.LOGGER);
  const id = String(req.params.id ?? "");
  const query = req.query as Record<string, string | undefined>;
  const fromQ = parseBoardDate(query.from, "start");
  const toQ = parseBoardDate(query.to, "end");
  if (fromQ === false || toQ === false) {
    res.status(400).json({ type: "invalid_data", reason: "bad_date", message: "Dates must be ISO (YYYY-MM-DD)." });
    return;
  }
  const limit = Math.min(200, Math.max(1, Number(query.limit ?? 100) || 100));
  try {
    const seller = await findSellerById(req.scope, id);
    if (!seller || seller.kind !== "promoter") {
      res.status(404).json({ type: "not_found", reason: "not_found", message: `Promoter '${id}' not found.` });
      return;
    }

    const periodFilter = statsDayFilter({ from: fromQ ?? null, to: toQ ?? null, store: "web" });
    const allWebFilter = statsDayFilter({ from: null, to: null, store: "web" });
    const [visits, payouts, allFacts] = await Promise.all([
      listSellerVisits(req.scope, id, { from: fromQ ?? null, to: toQ ?? null, limit }),
      listSellerPayouts(req.scope, id),
      sellerFactOrders(req.scope, allWebFilter),
    ]);

    const byCode = new Map([[seller.code, true]]);
    const mineAll: DashboardOrder[] = allFacts.orders
      .filter((o) => o.channel === "web" && attributeSale(o, new Map(), byCode) === seller.code)
      .map((o) => ({
        id: o.order_id,
        seller_id: null,
        seller_code: o.seller_code,
        channel: "web",
        total: o.total,
        tax_total: o.tax,
        shipping_total: 0,
        net_cents_lines: o.net_cents_lines,
        terminal: null,
        created_at: o.sold_at,
        units: o.units,
        sold_date_local: o.sold_date_local,
      }));

    const allTimeEarned = mineAll.reduce((s, o) => s + saleCommission(o, seller.commission_pct), 0);
    const balance = computePayoutBalance(allTimeEarned, payouts);

    const inPeriod = mineAll
      .filter((o) => o.sold_date_local >= periodFilter.from && o.sold_date_local <= periodFilter.to)
      .sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)))
      .slice(0, limit);

    const [sources, boardRows] = await Promise.all([
      referralSourcesByOrder(req.scope, inPeriod.map((o) => o.id)),
      fetchBoardOrdersByIds(req.scope, inPeriod.map((o) => o.id)),
    ]);
    const board = new Map(boardRows.map((b) => [b.id, b]));

    const orders = inPeriod.map((o) => {
      const b = board.get(o.id);
      o.seller_source = sources.get(o.id) ?? null;
      return {
        id: o.id,
        display_id: b?.display_id ?? null,
        created_at: o.created_at,
        customer: b?.customer?.name ? customerInitials(b.customer.name) : "—",
        items: o.units ?? 0,
        total: Number(o.total ?? 0) || 0,
        net_revenue: netRevenueOf(o),
        commission: saleCommission(o, seller.commission_pct),
        currency_code: b?.currency_code ?? "usd",
        stage: b?.stage ?? null,
        terminal: b?.terminal ?? null,
        source: sellerSourceOf(o),
      };
    });

    res.json({
      visits,
      orders,
      payouts,
      balance,
    });
  } catch (error) {
    logger.error(`[referrals] activity ${id} failed: ${(error as Error).message}`);
    res.status(500).json({ type: "error", reason: "activity_failed", message: "Could not load promoter activity." });
  }
}
