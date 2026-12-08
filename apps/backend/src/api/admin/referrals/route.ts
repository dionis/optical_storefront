import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http";
import type { Logger } from "@medusajs/framework/types";
import { ContainerRegistrationKeys } from "@medusajs/framework/utils";
import { recordAudit } from "../../../lib/audit";
import {
  PromoterInputError,
  promoterCapabilities,
  sanitizeProjectedForResponse,
  validatePromoterBody,
  type PromoterBody,
} from "../../../lib/referrals-admin";
import { syncAffiliatePromotion } from "../../../lib/affiliates";
import { projectSeller, sellerService } from "../../../lib/sellers";
import { loadDefaultCommissionPct } from "../../../lib/store-cost-toggle";
import { storefrontOrigins } from "../../../lib/storefront-origin";

/**
 * Online-store referral promoters (`kind === "promoter"`).
 *
 *   GET  /admin/referrals — lists all live promoters + capabilities + storefront origins.
 *   POST /admin/referrals — creates one promoter (never bound to a physical store/till). F18: `{ name, email, phone, commission_pct }`
 *     is enough; the code is generated from the name; the promoter is approved and active, with `link` and `links_by_channel`.
 */

export async function GET(req: AuthenticatedMedusaRequest, res: MedusaResponse): Promise<void> {
  const logger = req.scope.resolve<Logger>(ContainerRegistrationKeys.LOGGER);
  try {
    const [caps, rawRows, defaultPct] = await Promise.all([
      promoterCapabilities(req.scope, req.auth_context?.actor_id),
      sellerService(req.scope).listSellers({ kind: "promoter" }, { take: 500 }) as unknown as Promise<Record<string, unknown>[]>,
      loadDefaultCommissionPct(req.scope),
    ]);
    const live = rawRows
      .filter((r) => !r["deleted_at"])
      .sort((a, b) => String(a["name"] ?? "").localeCompare(String(b["name"] ?? ""), "es"))
      .map((r) => sanitizeProjectedForResponse(r, caps.can_view_payout_secret));
    res.json({
      promoters: live,
      capabilities: caps,
      storefront_origins: storefrontOrigins(),
      default_commission_pct: defaultPct ?? 0,
      pending_count: live.filter((p) => p.status === "pending").length,
    });
  } catch (error) {
    logger.error(`[referrals] list failed: ${(error as Error).message}`);
    res.status(500).json({ type: "error", reason: "list_failed", message: "Could not list referral promoters." });
  }
}

export async function POST(req: AuthenticatedMedusaRequest<PromoterBody>, res: MedusaResponse): Promise<void> {
  const logger = req.scope.resolve<Logger>(ContainerRegistrationKeys.LOGGER);
  const body = (req.body ?? {}) as PromoterBody;
  try {
    const caps = await promoterCapabilities(req.scope, req.auth_context?.actor_id);
    const data = await validatePromoterBody(req, body, null, { allowPayoutEdit: true });
    const commission_pct =
      body.commission_pct === undefined || body.commission_pct === null || body.commission_pct === ""
        ? (await loadDefaultCommissionPct(req.scope)) ?? 0
        : (data["commission_pct"] as number | undefined) ?? 0;

    const svc = sellerService(req.scope);
    const created = (await svc.createSellers({
      kind: "promoter",
      name: data["name"] as string,
      code: data["code"] as string,
      email: (data["email"] as string | null) ?? null,
      phone: (data["phone"] as string | null) ?? null,
      photo_url: (data["photo_url"] as string | null) ?? null,
      address: null,
      address_separate: false,
      commission_pct,
      attribution_days: data["attribution_days"] !== undefined ? (data["attribution_days"] as number | null) : 30,
      payout_account: (data["payout_account"] as Record<string, unknown> | null) ?? null,
      storefront_origin: (data["storefront_origin"] as string | null) ?? null,
      allow_self_edit: data["allow_self_edit"] !== undefined ? Boolean(data["allow_self_edit"]) : true,
      // F18: created by the owner = approved from the start.
      status: "approved",
      approved_at: new Date(),
      customer_discount_pct: (data["customer_discount_pct"] as number | undefined) ?? 0,
      notes: (data["notes"] as string | null) ?? null,
      social: (data["social"] as Record<string, unknown> | null) ?? null,
      active: data["active"] !== undefined ? Boolean(data["active"]) : true,
      establishment_id: null,
      terminal_id: null,
      user_id: null,
      token_version: 1,
    })) as unknown as Record<string, unknown>;

    await recordAudit(req.scope, {
      actorId: req.auth_context?.actor_id ?? null,
      action: "promoter.create",
      entity: "seller",
      entityId: String(created["id"]),
      after: { code: created["code"], name: created["name"], commission_pct, attribution_days: created["attribution_days"] ?? null, customer_discount_pct: created["customer_discount_pct"] ?? 0 },
    });
    await syncAffiliatePromotion(req.scope, created).catch((e) => logger.warn(`[referrals] discount promotion sync failed: ${(e as Error).message}`));

    res.status(201).json({
      promoter: sanitizeProjectedForResponse(created, caps.can_view_payout_secret) ?? projectSeller(created),
    });
  } catch (error) {
    if (error instanceof PromoterInputError) {
      res.status(error.status).json({ type: "invalid_data", reason: error.reason, message: error.message });
      return;
    }
    logger.error(`[referrals] create failed: ${(error as Error).message}`);
    res.status(500).json({ type: "error", reason: "create_failed", message: "Could not create referral promoter." });
  }
}
