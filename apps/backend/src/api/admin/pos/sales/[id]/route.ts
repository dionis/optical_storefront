import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http";
import { listClaims, PosError } from "../../../../../lib/pos-data";
import { customerContacts, limitedSale, posHandler, posScope, saleForUser, saleInScope } from "../../../../../lib/pos-route";
import { saleCorrections } from "../../../../../lib/sale-corrections";
import { saleLinesWarranties, updateSaleDetails, type SaleDetailsPatch } from "../../../../../lib/pos-sale-admin";
import { creatorRoleOf } from "../../../../../lib/pos-sale-route";
import { saleEditDenied, salePermissions } from "../../../../../lib/sale-permissions";
import { hasPrivilege } from "../../../../../lib/staff-profile";
import { getSaleStoreFrameCost } from "../../../../../lib/store-frame-cost";

/**
 * GET /admin/pos/sales/:id — one sale of the user's stores, with its payments
 * and what insurers owe on it. For a seller (owner's rule, lib/pos-route.ts
 * saleAccessFor): their own sale in full; a colleague's sale of their store
 * only while it owes money, reduced to the collection view (`limited: true`,
 * with its payments); anything else is 403 `forbidden_sale`.
 *
 * `store_frame_cost` (T09): present only when the sale has a store frame off the
 * catalog AND the person holds costs.view or costs.manage — `{ cost_cents }`
 * (null = «sin definir»), plus `can_edit` (costs.manage and may correct the
 * sale). Receipts and every other caller never get it.
 *
 * F26: the full view carries `lines: [{ line_item_id, warranties: [{ applies_to, name, months, price_cents, tax_cents,
 * starts_on, expires_on }] }]` (lib/pos-sale-admin.ts saleLinesWarranties), matched to a document line by `line_item_id`.
 *
 * F27: and `corrections: [{ at, by, reason, note, before_total, after_total, changes: [{ es, en }] }]`, oldest first
 * (cost changes only for people who see costs).
 *
 * The full view also says what the person may do with the sale afterwards
 * (`permissions`: can_edit, can_delete, can_move — lib/sale-permissions.ts).
 * The panel only offers those; each route checks again.
 *
 * POST /admin/pos/sales/:id — corrects the sale's details (lib/pos-sale-admin.ts
 * updateSaleDetails): { customer?, delivery?, promised_on?, internal_note?,
 * prescription? }. Allowed to the person who made the sale and to anyone above
 * their role in that store; never changes lines, prices or payments.
 */
export async function GET(req: AuthenticatedMedusaRequest, res: MedusaResponse): Promise<void> {
  await posHandler(req, res, async () => {
    const scope = await posScope(req);
    const { sale, access } = await saleForUser(req, scope, String(req.params.id ?? ""));
    if (access === "limited") {
      const contacts = await customerContacts(req.scope, [sale.customer_id]);
      res.json({ sale: limitedSale(sale, sale.customer_id ? contacts.get(sale.customer_id) : null, true), insurance_claims: [], permissions: { can_edit: false, can_delete: false, can_move: false, can_view_rx: false, can_wearing_photo: false } });
      return;
    }
    const [claims, creatorRole, lines] = await Promise.all([
      listClaims(req.scope, { establishmentIds: [sale.establishment_id] }),
      creatorRoleOf(req.scope, sale.seller_id),
      saleLinesWarranties(req.scope, sale),
    ]);
    const permissions = salePermissions(scope, sale, creatorRole);
    const seesCosts = hasPrivilege(scope, "costs.view") || hasPrivilege(scope, "costs.manage");
    const frameCost = seesCosts ? await getSaleStoreFrameCost(req.scope, sale) : null;
    // F27: the history of corrections of the articles.
    const corrections = await saleCorrections(req.scope, sale.id, seesCosts);
    res.json({
      sale,
      corrections,
      // F26: the warranties of each line, with their dates.
      lines,
      insurance_claims: claims.filter((c) => c.sale_id === sale.id).map((c) => ({ id: c.id, payer_name: c.payer_name, covered: c.covered, status: c.status })),
      permissions,
      ...(frameCost ? { store_frame_cost: { cost_cents: frameCost.cost_cents, can_edit: permissions.can_edit && hasPrivilege(scope, "costs.manage") } } : {}),
    });
  });
}

export async function POST(req: AuthenticatedMedusaRequest<SaleDetailsPatch>, res: MedusaResponse): Promise<void> {
  await posHandler(req, res, async () => {
    const scope = await posScope(req);
    const sale = await saleInScope(req, scope, String(req.params.id ?? ""));
    const denied = saleEditDenied(scope, sale, await creatorRoleOf(req.scope, sale.seller_id));
    if (denied) throw new PosError(denied, denied === "sale_voided" ? 409 : 403);
    const result = await updateSaleDetails(req.scope, sale, (req.body ?? {}) as SaleDetailsPatch, scope.user_id);
    res.json(result);
  });
}
