import type { AuthenticatedMedusaRequest } from "@medusajs/framework/http";
import { PosError, type SaleRow } from "./pos-data";
import { posScope, saleInScope } from "./pos-route";
import { getSaleAnyState } from "./pos-sale-admin";
import { creatorRoleOf } from "./pos-sale-route";
import { saleEditDenied } from "./sale-permissions";
import type { StaffScope } from "./staff-scope";

/** The sale of a correction of articles (F27): in the person's stores, not voided or deleted (409), correctable by them. */
export async function correctableSale(req: AuthenticatedMedusaRequest): Promise<{ scope: StaffScope; sale: SaleRow }> {
  const scope = await posScope(req);
  const id = String(req.params.id ?? "");
  const sale = await saleInScope(req, scope, id).catch(async (e) => {
    if (e instanceof PosError && e.reason === "sale_not_found" && scope.is_admin && (await getSaleAnyState(req.scope, id))?.deleted_at) {
      throw new PosError("sale_deleted", 409);
    }
    throw e;
  });
  const denied = saleEditDenied(scope, sale, await creatorRoleOf(req.scope, sale.seller_id));
  if (denied) throw new PosError(denied, denied === "sale_voided" ? 409 : 403);
  return { scope, sale };
}
