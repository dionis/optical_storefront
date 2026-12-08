import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http";
import type { Logger } from "@medusajs/framework/types";
import { ContainerRegistrationKeys } from "@medusajs/framework/utils";
import { requirePayoutAccess } from "../../../../../lib/affiliate-admin-http";
import { runPayouts } from "../../../../../lib/affiliate-payout-data";
import { runView } from "../../../../../lib/affiliate-payout-admin";

/**
 * POST /admin/referrals/payouts/run { seller_ids?: string[], confirm?: boolean } — pay NOW (payments permission).
 *   Pays every connected affiliate that has something payable (whatever her schedule), or only `seller_ids`. The amounts are computed by
 *   the server; nothing in the body sets one. With the automatic switch OFF the owner must send `confirm: true` (an explicit, deliberate run).
 *   200 `{ status: "ok", trigger: "manual", mode: "now", today, totals, results: [{ seller_id, seller_name, payout_id, cycle, status: "paid"|"failed"|"processing"|"skipped", amount_cents, amount, failure_reason, note }], reconciled, retried, skipped }`
 *   409 `{ reason: "confirm_required" }`; 503 `{ reason: "stripe_not_configured" }`; 400 `{ reason: "seller_ids_invalid" }`;
 *   500 `{ reason }` when the run stopped (facts_truncated | facts_unreadable | run_failed): what was paid before it stopped is in the history.
 */
export async function POST(req: AuthenticatedMedusaRequest, res: MedusaResponse): Promise<void> {
  const access = await requirePayoutAccess(req, res);
  if (!access) return;
  const logger = req.scope.resolve<Logger>(ContainerRegistrationKeys.LOGGER);
  const body = (req.body ?? {}) as { seller_ids?: unknown; confirm?: unknown };
  let sellerIds: string[] | undefined;
  if (body.seller_ids !== undefined) {
    if (!Array.isArray(body.seller_ids) || body.seller_ids.length > 500 || body.seller_ids.some((x) => typeof x !== "string" || !x || x.length > 64)) {
      res.status(400).json({ type: "invalid_data", reason: "seller_ids_invalid", message: "seller_ids must be a list of ids." });
      return;
    }
    sellerIds = body.seller_ids as string[];
  }
  try {
    const summary = await runPayouts(req.scope, { trigger: "manual", actorId: access.actorId, mode: "now", sellerIds, confirm: body.confirm === true });
    if (summary.status === "not_configured") {
      res.status(503).json({ type: "error", reason: "stripe_not_configured", message: "Stripe is not configured." });
      return;
    }
    if (summary.status === "needs_confirm") {
      res.status(409).json({ type: "not_allowed", reason: "confirm_required", message: "Automatic payouts are off: send confirm: true to run by hand." });
      return;
    }
    if (summary.status === "error") {
      res.status(500).json({ type: "error", reason: summary.error ?? "run_failed", message: "The run stopped.", ...runView(summary) });
      return;
    }
    res.json(runView(summary));
  } catch (error) {
    logger.error(`[referrals] payouts run failed: ${(error as Error).message}`);
    res.status(500).json({ type: "error", reason: "run_failed", message: "Could not run the payouts." });
  }
}
