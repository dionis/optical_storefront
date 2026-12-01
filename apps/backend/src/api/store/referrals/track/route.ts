import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http";
import type { Logger } from "@medusajs/framework/types";
import { ContainerRegistrationKeys } from "@medusajs/framework/utils";
import {
  hashVisitor,
  recordReferralVisit,
  sanitizeLandingPath,
  sanitizeReferrerHost,
  sanitizeSessionKey,
} from "../../../../lib/referral-visits";
import { findSellerByCode } from "../../../../lib/sellers";
import { requestStorefrontOrigin } from "../../../../lib/storefront-origin";

interface TrackBody {
  code?: string;
  src?: string;
  path?: string;
  session_key?: string;
  referrer_host?: string;
}

/**
 * POST /store/referrals/track — records a click/visit through a referral link.
 * Public route (rate-limited). Deduplicated by `(seller_code, session_key)`.
 * Returns `{ ok: true, seller: { code, name, photo_url, attribution_days } }`.
 */
export async function POST(req: MedusaRequest<TrackBody>, res: MedusaResponse): Promise<void> {
  const logger = req.scope.resolve<Logger>(ContainerRegistrationKeys.LOGGER);
  const body = (req.body ?? {}) as TrackBody;
  const seller = await findSellerByCode(req.scope, body.code);
  if (!seller || !seller.active) {
    res.status(404).json({ type: "not_found", reason: "unknown_code", message: "Unknown referral code." });
    return;
  }

  const sessionKey = sanitizeSessionKey(body.session_key);
  let tracked = false;
  if (sessionKey) {
    try {
      const forwarded = String(req.headers["x-forwarded-for"] ?? "").split(",")[0]?.trim();
      const ip = forwarded || req.ip || "0.0.0.0";
      const ua = String(req.headers["user-agent"] ?? "");
      const out = await recordReferralVisit(req.scope, {
        sellerId: seller.id,
        sellerCode: seller.code,
        source: body.src ?? null,
        landingPath: sanitizeLandingPath(body.path),
        storefrontOrigin: requestStorefrontOrigin(req.headers as Record<string, string | string[] | undefined>),
        referrerHost: sanitizeReferrerHost(body.referrer_host ?? req.headers["referer"]),
        sessionKey,
        visitorHash: hashVisitor(ip, ua),
      });
      tracked = out.recorded;
    } catch (error) {
      logger.error(`[referrals] track visit failed for ${seller.code}: ${(error as Error).message}`);
    }
  }

  res.json({
    ok: true,
    tracked,
    seller: {
      code: seller.code,
      name: seller.name,
      photo_url: seller.photo_url,
      attribution_days: seller.attribution_days,
    },
  });
}
