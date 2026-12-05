import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http";
import type { Logger } from "@medusajs/framework/types";
import { ContainerRegistrationKeys } from "@medusajs/framework/utils";
import { findRawSellerById, projectSeller, sellerService } from "../../../../../lib/sellers";

/**
 * POST /admin/referrals/:id/rotate-link — revokes existing promoter dashboard tokens
 * by bumping `token_version`.
 */
export async function POST(req: AuthenticatedMedusaRequest, res: MedusaResponse): Promise<void> {
  const logger = req.scope.resolve<Logger>(ContainerRegistrationKeys.LOGGER);
  const id = String(req.params.id ?? "");
  try {
    const raw = await findRawSellerById(req.scope, id);
    if (!raw || raw["kind"] !== "promoter") {
      res.status(404).json({ type: "not_found", reason: "not_found", message: `Promoter '${id}' not found.` });
      return;
    }
    const nextVersion = Math.max(1, Number(raw["token_version"] ?? 1) || 1) + 1;
    const [updated] = (await sellerService(req.scope).updateSellers([{ id, token_version: nextVersion }])) as unknown as Record<string, unknown>[];
    res.json({ promoter: projectSeller(updated ?? { ...raw, token_version: nextVersion }) });
  } catch (error) {
    logger.error(`[referrals] rotate-link ${id} failed: ${(error as Error).message}`);
    res.status(500).json({ type: "error", reason: "rotate_failed", message: "Could not rotate promoter link." });
  }
}
