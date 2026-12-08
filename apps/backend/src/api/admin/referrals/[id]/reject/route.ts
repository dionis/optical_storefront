import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http";
import type { Logger } from "@medusajs/framework/types";
import { ContainerRegistrationKeys } from "@medusajs/framework/utils";
import { rejectAffiliate } from "../../../../../lib/affiliates";
import { recordAudit } from "../../../../../lib/audit";
import { promoterCapabilities, sanitizeProjectedForResponse } from "../../../../../lib/referrals-admin";

/**
 * POST /admin/referrals/:id/reject → `rejected` + inactive (the code stops attributing and tracking).
 * 200 `{ promoter }`; 404 not_found.
 */
export async function POST(req: AuthenticatedMedusaRequest, res: MedusaResponse): Promise<void> {
  const logger = req.scope.resolve<Logger>(ContainerRegistrationKeys.LOGGER);
  const id = String(req.params.id ?? "");
  try {
    const caps = await promoterCapabilities(req.scope, req.auth_context?.actor_id);
    const out = await rejectAffiliate(req.scope, id);
    if ("reason" in out) {
      res.status(out.status).json({ type: "not_found", reason: out.reason, message: `Promoter '${id}' not found.` });
      return;
    }
    await recordAudit(req.scope, { actorId: req.auth_context?.actor_id ?? null, action: "promoter.reject", entity: "seller", entityId: id, after: { status: "rejected" } });
    res.json({ promoter: sanitizeProjectedForResponse(out.row, caps.can_view_payout_secret) });
  } catch (error) {
    logger.error(`[referrals] reject ${id} failed: ${(error as Error).message}`);
    res.status(500).json({ type: "error", reason: "reject_failed", message: "Could not reject the application." });
  }
}
