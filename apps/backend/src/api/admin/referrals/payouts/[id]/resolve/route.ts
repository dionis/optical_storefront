import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http";
import type { Logger } from "@medusajs/framework/types";
import { ContainerRegistrationKeys } from "@medusajs/framework/utils";
import { requirePayoutAccess } from "../../../../../../lib/affiliate-admin-http";
import { resolveFailedPayout } from "../../../../../../lib/affiliate-payout-admin";

/**
 * POST /admin/referrals/payouts/:id/resolve { action: "manual" | "discard", reference?, notes? } — close a FAILED payout by hand (payments permission).
 *   `manual` = «marcar pagado a mano»: records a manual payout of the same amount (it reserves her balance, so she is not paid twice)
 *   and voids the failed row. `discard`: voids the failed row; nothing is paid, and that cycle is not paid again.
 *   Either way the failure leaves the owner's board. (An addition to the F19 contract: the spec asked for the button, this is its route.)
 *   200 `{ voided, manual }` (`manual` null for `discard`); 400 `{ reason: "action_invalid"|"reference_invalid"|"amount_invalid" }`;
 *   404 `{ reason: "payout_not_found" }`; 409 `{ reason: "not_failed" }`.
 */
export async function POST(req: AuthenticatedMedusaRequest, res: MedusaResponse): Promise<void> {
  const access = await requirePayoutAccess(req, res);
  if (!access) return;
  const logger = req.scope.resolve<Logger>(ContainerRegistrationKeys.LOGGER);
  const body = (req.body ?? {}) as { action?: unknown; reference?: unknown; notes?: unknown };
  try {
    const out = await resolveFailedPayout(req.scope, { payoutId: String(req.params.id ?? ""), action: body.action, reference: body.reference, notes: body.notes, actorId: access.actorId });
    if (out.ok) {
      res.json({ voided: out.voided, manual: out.manual });
      return;
    }
    res.status(out.status).json({ type: "invalid_data", reason: out.reason, message: `Could not resolve the payout: ${out.reason}.` });
  } catch (error) {
    logger.error(`[referrals] payout resolve failed: ${(error as Error).message}`);
    res.status(500).json({ type: "error", reason: "resolve_failed", message: "Could not resolve the payout." });
  }
}
