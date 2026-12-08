import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http";
import type { Logger } from "@medusajs/framework/types";
import { ContainerRegistrationKeys } from "@medusajs/framework/utils";
import { requirePayoutAccess } from "../../../../../lib/affiliate-admin-http";
import { FactsError, previewPayouts } from "../../../../../lib/affiliate-payout-data";
import { previewView } from "../../../../../lib/affiliate-payout-admin";
import { stripeConnectStatus } from "../../../../../lib/affiliate-stripe";

/**
 * GET /admin/referrals/payouts/preview?mode=scheduled|now — the plan, WITHOUT executing anything (payments permission).
 *   `mode=scheduled` (default): who the daily run would pay today, following each affiliate's own schedule.
 *   `mode=now`: who «Pay now» would pay — everyone connected with something payable, whatever their schedule.
 *   200 `{ mode, today, auto_payouts_enabled, stripe: { configured, mode }, will_pay: [{ seller_id, seller_name, seller_code, amount_cents, amount, cycle, orders_count, orders }],
 *         over_limit: [same shape; bigger than the per-payout ceiling: no money would move], skipped: [{ seller_id, seller_name, reason, available_cents, available, on_hold_cents, on_hold, next_release }],
 *         totals: { count, cents, amount, skipped, over_limit } }`
 *   `reason` = not_connected | payouts_disabled | below_min | not_due | on_hold | inactive | over_limit | daily_cap | already_paid | already_attempted | no_balance.
 *   503 `{ reason: "facts_truncated"|"facts_unreadable" }` when the sales cannot be read in full (nothing is ever planned from a partial picture).
 */
export async function GET(req: AuthenticatedMedusaRequest, res: MedusaResponse): Promise<void> {
  const access = await requirePayoutAccess(req, res);
  if (!access) return;
  const logger = req.scope.resolve<Logger>(ContainerRegistrationKeys.LOGGER);
  const q = req.query as Record<string, string | undefined>;
  const mode = q.mode === "now" ? "now" : "scheduled";
  try {
    const { plan, inputs } = await previewPayouts(req.scope, { mode });
    res.json({ ...previewView(plan, { mode, auto_payouts_enabled: inputs.settings.auto_payouts_enabled }), stripe: stripeConnectStatus() });
  } catch (error) {
    if (error instanceof FactsError) {
      res.status(503).json({ type: "error", reason: error.reason, message: "The sales could not be read in full; nothing was planned." });
      return;
    }
    logger.error(`[referrals] payouts preview failed: ${(error as Error).message}`);
    res.status(500).json({ type: "error", reason: "preview_failed", message: "Could not build the payout preview." });
  }
}
