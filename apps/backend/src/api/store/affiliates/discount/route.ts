import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http";
import { applyCartDiscount } from "../../../../lib/affiliates";

/**
 * POST /store/affiliates/discount { cart_id }
 * Reads `seller_code` from the cart's metadata and applies (or removes) that promoter's Medusa promotion `AF-<CODE>`.
 * The client never sends a percentage. Always 200:
 *   `{ applied: true, discount_pct, promo_code }` or `{ applied: false, discount_pct: 0, reason }` with reason
 *   disabled | no_cart | no_code | unknown_code | no_discount | other_promotion | failed.
 * While `affiliate_discount_enabled` is off (the default) it answers `{ applied: false, reason: "disabled" }` and touches nothing.
 */
export async function POST(req: MedusaRequest, res: MedusaResponse): Promise<void> {
  const body = (req.body ?? {}) as { cart_id?: unknown };
  res.status(200).json(await applyCartDiscount(req.scope, body.cart_id));
}
