import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http";
import type { Logger } from "@medusajs/framework/types";
import { ContainerRegistrationKeys } from "@medusajs/framework/utils";
import { requirePayoutAccess } from "../../../../../../lib/affiliate-admin-http";
import { retryOne } from "../../../../../../lib/affiliate-payout-data";

/**
 * POST /admin/referrals/payouts/:id/retry — try a FAILED Stripe payout again (payments permission), under a new idempotency key
 * (`afp:<seller>:<cycle>:r<attempts>`), after re-checking that she is still payable and the ceilings hold. No attempts ceiling for the owner's hand.
 *   200 `{ result: { seller_id, seller_name, payout_id, cycle, status: "paid"|"failed"|"processing"|"skipped", amount_cents, failure_reason?, note? } }`
 *       (`status: "failed"` with a `failure_reason` is a normal answer: the retry ran and failed again).
 *   404 `{ reason: "payout_not_found" }`; 409 `{ reason: "not_failed" }`; 503 `{ reason: "stripe_not_configured" }`; 500 `{ reason }`.
 */
export async function POST(req: AuthenticatedMedusaRequest, res: MedusaResponse): Promise<void> {
  const access = await requirePayoutAccess(req, res);
  if (!access) return;
  const logger = req.scope.resolve<Logger>(ContainerRegistrationKeys.LOGGER);
  const id = String(req.params.id ?? "");
  try {
    const out = await retryOne(req.scope, id, access.actorId);
    if (out.status === "done") {
      res.json({ result: { ...out.result, failure_reason: out.result.failure_reason ?? null, note: out.result.note ?? null } });
      return;
    }
    const map = { not_found: [404, "payout_not_found"], not_failed: [409, "not_failed"], not_configured: [503, "stripe_not_configured"], error: [500, out.error ?? "retry_failed"] } as const;
    const [status, reason] = map[out.status];
    res.status(status).json({ type: status === 500 || status === 503 ? "error" : "invalid_data", reason, message: `Could not retry the payout: ${reason}.` });
  } catch (error) {
    logger.error(`[referrals] payout retry ${id} failed: ${(error as Error).message}`);
    res.status(500).json({ type: "error", reason: "retry_failed", message: "Could not retry the payout." });
  }
}
