import type { AuthenticatedMedusaRequest, MedusaRequest, MedusaResponse } from "@medusajs/framework/http";
import type { Logger } from "@medusajs/framework/types";
import { ContainerRegistrationKeys } from "@medusajs/framework/utils";
import { recordAudit } from "../../../../lib/audit";
import {
  PromoterInputError,
  notifyAdminsPayoutChanged,
  validatePromoterBody,
  type PromoterBody,
} from "../../../../lib/referrals-admin";
import { findRawSellerById, projectSeller, sellerService, verifySellerToken } from "../../../../lib/sellers";

/**
 * PATCH /store/promoter/profile?token=T
 *
 * Self-service endpoint for an active online promoter (`kind === "promoter"` and
 * `allow_self_edit !== false`). Allows updating ONLY:
 *   name, email, phone, photo_url, social, payout_account.
 *
 * Forbidden fields (`code`, `commission_pct`, `attribution_days`, `active`,
 * `notes`, etc.) are silently ignored by `allowSelfFieldsOnly: true`.
 * Changing `payout_account` logs `promoter.payout_change` and notifies store
 * admins by email (best-effort).
 */
export async function PATCH(req: MedusaRequest<PromoterBody>, res: MedusaResponse): Promise<void> {
  const logger = req.scope.resolve<Logger>(ContainerRegistrationKeys.LOGGER);
  const query = req.query as Record<string, string | undefined>;
  const token = query.token || (typeof req.headers["x-promoter-token"] === "string" ? req.headers["x-promoter-token"] : "");

  const payload = verifySellerToken(token);
  const raw = payload ? await findRawSellerById(req.scope, payload.sid) : null;
  if (!payload || !raw || raw["active"] === false || Number(raw["token_version"] ?? 1) !== payload.v) {
    res.status(401).json({ type: "unauthorized", reason: "bad_token", message: "Invalid or revoked promoter link." });
    return;
  }
  if (raw["kind"] !== "promoter" || raw["allow_self_edit"] === false) {
    res.status(403).json({ type: "not_allowed", reason: "self_edit_disabled", message: "Self-editing is disabled for this promoter." });
    return;
  }

  const body = (req.body ?? {}) as PromoterBody;
  try {
    const data = await validatePromoterBody(req as unknown as AuthenticatedMedusaRequest<PromoterBody>, body, raw, {
      allowPayoutEdit: true,
      allowSelfFieldsOnly: true,
    });
    if (Object.keys(data).length === 0) {
      res.json({ seller: projectSeller(raw) });
      return;
    }

    const [updated] = (await sellerService(req.scope).updateSellers([{ id: payload.sid, ...data }])) as unknown as Record<
      string,
      unknown
    >[];
    const nextRow = updated ?? { ...raw, ...data };
    const projected = projectSeller(nextRow);

    await recordAudit(req.scope, {
      actorId: null,
      action: "promoter.self_update",
      entity: "seller",
      entityId: payload.sid,
      after: { fields: Object.keys(data) },
    });

    if (body.payout_account !== undefined) {
      await recordAudit(req.scope, {
        actorId: null,
        action: "promoter.payout_change",
        entity: "seller",
        entityId: payload.sid,
        after: { summary: projected.payout_account_masked?.summary ?? null },
      });
      await notifyAdminsPayoutChanged(
        req.scope,
        { id: projected.id, name: projected.name, code: projected.code },
        raw["payout_account"],
        data["payout_account"]
      );
    }

    res.json({ seller: projected });
  } catch (error) {
    if (error instanceof PromoterInputError) {
      res.status(error.status).json({ type: "invalid_data", reason: error.reason, message: error.message });
      return;
    }
    logger.error(`[promoter] self-update ${payload.sid} failed: ${(error as Error).message}`);
    res.status(500).json({ type: "error", reason: "update_failed", message: "Could not update promoter profile." });
  }
}
