import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http";
import type { Logger } from "@medusajs/framework/types";
import { ContainerRegistrationKeys } from "@medusajs/framework/utils";
import { parseBoardDate } from "../../../../lib/board-dates";
import { insightAccess, orderEconomics } from "../../../../lib/sales-insights";
import { promoterStats } from "../../../../lib/sellers";
import { getStaffScope } from "../../../../lib/staff-scope";

/**
 * GET /admin/referrals/stats?from&to — online-store-only visits, unique visitors,
 * conversion rate, attributed web orders, commissions and payout balances per promoter.
 */
export async function GET(req: AuthenticatedMedusaRequest, res: MedusaResponse): Promise<void> {
  const logger = req.scope.resolve<Logger>(ContainerRegistrationKeys.LOGGER);
  const query = req.query as Record<string, string | undefined>;
  const from = parseBoardDate(query.from, "start");
  const to = parseBoardDate(query.to, "end");
  if (from === false || to === false) {
    res.status(400).json({ type: "invalid_data", reason: "bad_date", message: "Dates must be ISO (YYYY-MM-DD)." });
    return;
  }
  try {
    const userId = req.auth_context?.actor_id;
    const access = userId ? insightAccess(await getStaffScope(req.scope, userId)) : { profit: false };
    const profitLoader = access.profit ? (filter: Parameters<typeof orderEconomics>[1], ids: string[]) => orderEconomics(req.scope, filter, ids) : null;
    const stats = await promoterStats(req.scope, { from, to }, profitLoader);
    res.json(stats);
  } catch (error) {
    logger.error(`[referrals] stats failed: ${(error as Error).message}`);
    res.status(500).json({ type: "error", reason: "stats_failed", message: "Could not compute referral stats." });
  }
}
