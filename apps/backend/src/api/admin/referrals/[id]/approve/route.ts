import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http";
import type { Logger } from "@medusajs/framework/types";
import { ContainerRegistrationKeys } from "@medusajs/framework/utils";
import { approveAffiliate } from "../../../../../lib/affiliates";
import { recordAudit } from "../../../../../lib/audit";
import { promoterCapabilities, sanitizeProjectedForResponse } from "../../../../../lib/referrals-admin";

/**
 * POST /admin/referrals/:id/approve { commission_pct?, customer_discount_pct? }
 * → `approved` + active, approval date. Same permission as editing promoters (`referrals.manage`).
 * 200 `{ promoter }`; 404 not_found; 400 commission_invalid | discount_invalid.
 */
export async function POST(req: AuthenticatedMedusaRequest, res: MedusaResponse): Promise<void> {
  const logger = req.scope.resolve<Logger>(ContainerRegistrationKeys.LOGGER);
  const id = String(req.params.id ?? "");
  const body = (req.body ?? {}) as { commission_pct?: unknown; customer_discount_pct?: unknown };
  try {
    const caps = await promoterCapabilities(req.scope, req.auth_context?.actor_id);
    const out = await approveAffiliate(req.scope, id, body);
    if ("reason" in out) {
      res.status(out.status).json({ type: out.status === 404 ? "not_found" : "invalid_data", reason: out.reason, message: `Could not approve: ${out.reason}.` });
      return;
    }
    await recordAudit(req.scope, {
      actorId: req.auth_context?.actor_id ?? null,
      action: "promoter.approve",
      entity: "seller",
      entityId: id,
      after: { commission_pct: out.row["commission_pct"], customer_discount_pct: out.row["customer_discount_pct"] ?? 0 },
    });
    res.json({ promoter: sanitizeProjectedForResponse(out.row, caps.can_view_payout_secret) });
  } catch (error) {
    logger.error(`[referrals] approve ${id} failed: ${(error as Error).message}`);
    res.status(500).json({ type: "error", reason: "approve_failed", message: "Could not approve the application." });
  }
}
