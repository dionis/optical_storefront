import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http";
import type { Logger } from "@medusajs/framework/types";
import { ContainerRegistrationKeys } from "@medusajs/framework/utils";
import { recordAudit } from "../../../../lib/audit";
import {
  PromoterInputError,
  promoterCapabilities,
  sanitizeProjectedForResponse,
  validatePromoterBody,
  type PromoterBody,
} from "../../../../lib/referrals-admin";
import { syncAffiliatePromotion } from "../../../../lib/affiliates";
import { findRawSellerById, sellerService } from "../../../../lib/sellers";

/**
 *   GET    /admin/referrals/:id — single promoter (decrypted payout_account only for admin / payments.manage).
 *   PATCH  /admin/referrals/:id — update promoter (`code` immutable after creation).
 *   DELETE /admin/referrals/:id — soft-delete promoter (frees code; preserves orders/payouts).
 */

async function loadPromoterRaw(req: AuthenticatedMedusaRequest, id: string): Promise<Record<string, unknown> | null> {
  const row = await findRawSellerById(req.scope, id);
  if (!row || row["kind"] !== "promoter") return null;
  return row;
}

export async function GET(req: AuthenticatedMedusaRequest, res: MedusaResponse): Promise<void> {
  const logger = req.scope.resolve<Logger>(ContainerRegistrationKeys.LOGGER);
  const id = String(req.params.id ?? "");
  try {
    const [raw, caps] = await Promise.all([
      loadPromoterRaw(req, id),
      promoterCapabilities(req.scope, req.auth_context?.actor_id),
    ]);
    if (!raw) {
      res.status(404).json({ type: "not_found", reason: "not_found", message: `Promoter '${id}' not found.` });
      return;
    }
    res.json({ promoter: sanitizeProjectedForResponse(raw, caps.can_view_payout_secret), capabilities: caps });
  } catch (error) {
    logger.error(`[referrals] get ${id} failed: ${(error as Error).message}`);
    res.status(500).json({ type: "error", reason: "load_failed", message: "Could not load promoter." });
  }
}

export async function PATCH(req: AuthenticatedMedusaRequest<PromoterBody>, res: MedusaResponse): Promise<void> {
  const logger = req.scope.resolve<Logger>(ContainerRegistrationKeys.LOGGER);
  const id = String(req.params.id ?? "");
  const body = (req.body ?? {}) as PromoterBody;
  try {
    const [raw, caps] = await Promise.all([
      loadPromoterRaw(req, id),
      promoterCapabilities(req.scope, req.auth_context?.actor_id),
    ]);
    if (!raw) throw new PromoterInputError("not_found", `Promoter '${id}' not found.`, 404);
    const allowPayoutEdit = caps.can_view_payout_secret || !raw["payout_account"];
    const data = await validatePromoterBody(req, body, raw, { allowPayoutEdit });
    if (Object.keys(data).length === 0) {
      res.json({ promoter: sanitizeProjectedForResponse(raw, caps.can_view_payout_secret) });
      return;
    }
    const [updated] = (await sellerService(req.scope).updateSellers([{ id, ...data }])) as unknown as Record<string, unknown>[];
    const nextRow = updated ?? { ...raw, ...data };

    const changedKeys = Object.keys(data);
    if (changedKeys.some((k) => ["customer_discount_pct", "status", "active"].includes(k))) {
      await syncAffiliatePromotion(req.scope, nextRow).catch((e) => logger.warn(`[referrals] discount promotion sync failed: ${(e as Error).message}`));
    }
    if (data["status"] === "approved" || data["status"] === "rejected") {
      await recordAudit(req.scope, {
        actorId: req.auth_context?.actor_id ?? null,
        action: data["status"] === "approved" ? "promoter.approve" : "promoter.reject",
        entity: "seller",
        entityId: id,
        after: { via: "patch" },
      });
    }
    await recordAudit(req.scope, {
      actorId: req.auth_context?.actor_id ?? null,
      action: "promoter.update",
      entity: "seller",
      entityId: id,
      after: { fields: changedKeys },
    });

    res.json({ promoter: sanitizeProjectedForResponse(nextRow, caps.can_view_payout_secret) });
  } catch (error) {
    if (error instanceof PromoterInputError) {
      res.status(error.status).json({ type: "invalid_data", reason: error.reason, message: error.message });
      return;
    }
    logger.error(`[referrals] update ${id} failed: ${(error as Error).message}`);
    res.status(500).json({ type: "error", reason: "update_failed", message: "Could not update promoter." });
  }
}

export async function DELETE(req: AuthenticatedMedusaRequest, res: MedusaResponse): Promise<void> {
  const logger = req.scope.resolve<Logger>(ContainerRegistrationKeys.LOGGER);
  const id = String(req.params.id ?? "");
  try {
    const raw = await loadPromoterRaw(req, id);
    if (!raw) {
      res.status(404).json({ type: "not_found", reason: "not_found", message: `Promoter '${id}' not found.` });
      return;
    }
    await sellerService(req.scope).softDeleteSellers([id]);
    await recordAudit(req.scope, {
      actorId: req.auth_context?.actor_id ?? null,
      action: "promoter.delete",
      entity: "seller",
      entityId: id,
      before: { code: raw["code"], name: raw["name"] },
    });
    res.json({ id, deleted: true });
  } catch (error) {
    logger.error(`[referrals] delete ${id} failed: ${(error as Error).message}`);
    res.status(500).json({ type: "error", reason: "delete_failed", message: "Could not delete promoter." });
  }
}
