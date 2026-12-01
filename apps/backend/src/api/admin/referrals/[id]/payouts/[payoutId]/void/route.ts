import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http";
import type { Logger } from "@medusajs/framework/types";
import { ContainerRegistrationKeys } from "@medusajs/framework/utils";
import { promoterCapabilities } from "../../../../../../../lib/referrals-admin";
import { ReferralPayoutError, voidSellerPayout } from "../../../../../../../lib/referral-payouts";
import { findRawSellerById } from "../../../../../../../lib/sellers";

/**
 * POST /admin/referrals/:id/payouts/:payoutId/void — marks a recorded payout as voided.
 */
export async function POST(req: AuthenticatedMedusaRequest<{ reason?: string }>, res: MedusaResponse): Promise<void> {
  const logger = req.scope.resolve<Logger>(ContainerRegistrationKeys.LOGGER);
  const id = String(req.params.id ?? "");
  const payoutId = String(req.params.payoutId ?? "");
  try {
    const caps = await promoterCapabilities(req.scope, req.auth_context?.actor_id);
    if (!caps.can_payout) {
      res.status(403).json({ type: "not_allowed", reason: "forbidden_role", message: "Not authorized to void payouts." });
      return;
    }
    const raw = await findRawSellerById(req.scope, id);
    if (!raw || raw["kind"] !== "promoter") {
      res.status(404).json({ type: "not_found", reason: "not_found", message: `Promoter '${id}' not found.` });
      return;
    }
    const payout = await voidSellerPayout(req.scope, {
      sellerId: id,
      payoutId,
      reason: req.body?.reason ?? null,
      actorId: req.auth_context?.actor_id ?? null,
    });
    res.json({ payout });
  } catch (error) {
    if (error instanceof ReferralPayoutError) {
      res.status(error.status).json({ type: "invalid_data", reason: error.reason, message: error.message });
      return;
    }
    logger.error(`[referrals] void payout ${payoutId} failed: ${(error as Error).message}`);
    res.status(500).json({ type: "error", reason: "void_failed", message: "Could not void payout." });
  }
}
