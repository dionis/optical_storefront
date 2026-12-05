import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http";
import { recordAudit } from "../../../../../../lib/audit";
import { PosError } from "../../../../../../lib/pos-data";
import { posHandler, posScope, saleInScope } from "../../../../../../lib/pos-route";
import { creatorRoleOf } from "../../../../../../lib/pos-sale-route";
import { saleEditDenied } from "../../../../../../lib/sale-permissions";
import { hasPrivilege } from "../../../../../../lib/staff-profile";
import { setSaleStoreFrameCost } from "../../../../../../lib/store-frame-cost";

/**
 * POST /admin/pos/sales/:id/store-frame-cost { cost: dollars } — writes what the
 * shop paid for the sale's store frame off the catalog (T09), for a sale
 * recorded before the till asked for it or to correct a typo. Allowed to whoever
 * may correct the sale (lib/sale-permissions.ts saleEditDenied) AND holds
 * «Gestionar costos» (costs.manage; admins implicitly), the same privilege that
 * edits every other cost. `cost` is required; 0 is valid (a gifted frame).
 * Answers `{ cost_cents }`; audited as `sale.edit` (field `store_frame_cost`,
 * with the previous and the new figure).
 */
export async function POST(req: AuthenticatedMedusaRequest<{ cost?: unknown }>, res: MedusaResponse): Promise<void> {
  await posHandler(req, res, async () => {
    const scope = await posScope(req);
    if (!hasPrivilege(scope, "costs.manage")) throw new PosError("forbidden_role", 403);
    const sale = await saleInScope(req, scope, String(req.params.id ?? ""));
    const denied = saleEditDenied(scope, sale, await creatorRoleOf(req.scope, sale.seller_id));
    if (denied) throw new PosError(denied, denied === "sale_voided" ? 409 : 403);
    const r = await setSaleStoreFrameCost(req.scope, sale, (req.body ?? {}).cost);
    if ("reason" in r) throw new PosError(r.reason, r.status);
    await recordAudit(req.scope, {
      actorId: scope.user_id,
      action: "sale.edit",
      entity: "pos_sale",
      entityId: sale.id,
      establishmentId: sale.establishment_id,
      before: { number: sale.number, store_frame_cost_cents: r.previous_cents },
      after: { changed: ["store_frame_cost"], store_frame_cost_cents: r.cost_cents },
    });
    res.json({ cost_cents: r.cost_cents });
  });
}
