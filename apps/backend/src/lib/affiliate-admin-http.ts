import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http";
import { promoterCapabilities } from "./referrals-admin";

/**
 * F19 · Moving money is a payments permission, not a referrals one: the same gate the existing `/admin/referrals/:id/payouts` uses
 * (an administrator, or whoever holds `payments.manage`). The staff guard lets `referrals.manage` people through some `/admin/referrals/*`
 * paths (a path like `/admin/referrals/payouts` looks like a promoter id to it), so EVERY payout route checks here as well.
 * Sends the 403 and returns null when the caller may not; else the actor id.
 */
export async function requirePayoutAccess(req: AuthenticatedMedusaRequest, res: MedusaResponse): Promise<{ actorId: string | null } | null> {
  const caps = await promoterCapabilities(req.scope, req.auth_context?.actor_id);
  if (!caps.can_payout) {
    res.status(403).json({ type: "not_allowed", reason: "forbidden_role", message: "Not authorized to manage payouts." });
    return null;
  }
  return { actorId: req.auth_context?.actor_id ?? null };
}
