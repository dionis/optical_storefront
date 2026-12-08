import type { MedusaContainer } from "@medusajs/framework/types";
import { Modules } from "@medusajs/framework/utils";
import { channelFromOrderMeta, normalizeChannel, PLAIN_CHANNEL, type ChannelKey } from "./affiliate-core";
import { markVisitConverted, visitSourceOfSession } from "./referral-visits";
import { findSellerByCode } from "./sellers";

/**
 * F18 · What the order-placed subscriber does for a web order that came through a referral link.
 *
 * The CHANNEL of the purchase is decided once, here, and written on the order as `metadata.seller_source`
 * (the field every stats read already uses, so reports need no join and a purchase is counted in exactly one channel):
 *   1. the cart's `referral_source` (what the link said: `/r/CODE/tiktok`),
 *   2. the older `seller_source`,
 *   3. the channel of the visit that converted (same session key: it carries the referrer-host inference),
 *   4. `link`.
 * Every value goes through `normalizeChannel`.
 */
export function resolveOrderChannel(meta: Record<string, unknown>, visitSource: string | null): ChannelKey {
  const fromCart = channelFromOrderMeta(meta["referral_source"], meta["seller_source"]);
  if (fromCart) return fromCart;
  return visitSource ? normalizeChannel(visitSource) : PLAIN_CHANNEL;
}

type OrderRef = { id: string; metadata?: Record<string, unknown> | null };

export async function recordReferralAttribution(container: MedusaContainer, order: OrderRef): Promise<{ channel: ChannelKey; wrote: boolean } | null> {
  const orderMeta = (order.metadata ?? {}) as Record<string, unknown>;
  const refCode = typeof orderMeta["seller_code"] === "string" ? orderMeta["seller_code"].trim() : "";
  if (!refCode || orderMeta["pos_sale_id"]) return null;

  const seller = await findSellerByCode(container, refCode);
  const sessKey = typeof orderMeta["referral_session_key"] === "string" ? orderMeta["referral_session_key"] : "";
  const hasCartChannel = channelFromOrderMeta(orderMeta["referral_source"], orderMeta["seller_source"]) !== null;
  const visitSource = !hasCartChannel && sessKey && seller ? await visitSourceOfSession(container, sessKey, seller.code).catch(() => null) : null;
  const channel = resolveOrderChannel(orderMeta, visitSource);

  const needsSnapshot = Boolean(seller && seller.active && orderMeta["seller_commission_pct_snapshot"] === undefined);
  const needsChannel = Boolean(seller) && orderMeta["seller_source"] !== channel;
  let wrote = false;
  if (needsSnapshot || needsChannel) {
    const orderSvc = container.resolve<{ updateOrders: (rows: Array<{ id: string; metadata: Record<string, unknown> }>) => Promise<unknown> }>(Modules.ORDER);
    await orderSvc.updateOrders([
      {
        id: order.id,
        metadata: {
          ...orderMeta,
          ...(needsSnapshot && seller ? { seller_commission_pct_snapshot: seller.commission_pct } : {}),
          ...(needsChannel ? { seller_source: channel } : {}),
        },
      },
    ]);
    wrote = true;
  }
  if (sessKey && seller) await markVisitConverted(container, sessKey, seller.code, order.id);
  return { channel, wrote };
}
