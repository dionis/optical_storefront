import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http";
import { recordAudit } from "../../../../../lib/audit";
import { listEstablishments } from "../../../../../lib/establishments";
import { cleanWarrantyInput, type CatalogWarranty } from "../../../../../lib/frame-warranty";
import { PosError } from "../../../../../lib/pos-data";
import { posHandler, posScope } from "../../../../../lib/pos-route";
import type { StaffScope } from "../../../../../lib/staff-scope";
import { deleteWarranty, listWarranties, updateWarranty } from "../../../../../lib/warranty-data";

/**
 * F26 (dueño y superadmin, con auditoría):
 *   POST   /admin/pos/warranties/:id — modifica, oculta / muestra (`is_active`), cambia tiendas. Solo lo enviado.
 *   DELETE /admin/pos/warranties/:id — borrado lógico. Ni ocultar ni borrar toca ventas ya hechas.
 */
async function target(req: AuthenticatedMedusaRequest): Promise<{ scope: StaffScope; warranty: CatalogWarranty }> {
  const scope = await posScope(req);
  if (!scope.is_admin) throw new PosError("forbidden_role", 403);
  const warranty = (await listWarranties(req.scope)).find((w) => w.id === String(req.params.id ?? ""));
  if (!warranty) throw new PosError("warranty_not_found", 404);
  return { scope, warranty };
}

export async function POST(req: AuthenticatedMedusaRequest<Record<string, unknown>>, res: MedusaResponse): Promise<void> {
  await posHandler(req, res, async () => {
    const { scope, warranty } = await target(req);
    const stores = (await listEstablishments(req.scope)).map((s) => s.id);
    const cleaned = cleanWarrantyInput(req.body ?? {}, warranty, stores);
    if ("reason" in cleaned) throw new PosError(cleaned.reason);
    await updateWarranty(req.scope, warranty.id, cleaned.fields, scope.user_id);
    await recordAudit(req.scope, { actorId: scope.user_id, action: "settings.change", entity: "pos_warranty", entityId: warranty.id, before: warranty as unknown as Record<string, unknown>, after: cleaned.fields as unknown as Record<string, unknown> });
    res.json({ warranties: await listWarranties(req.scope) });
  });
}

export async function DELETE(req: AuthenticatedMedusaRequest, res: MedusaResponse): Promise<void> {
  await posHandler(req, res, async () => {
    const { scope, warranty } = await target(req);
    await deleteWarranty(req.scope, warranty.id);
    await recordAudit(req.scope, { actorId: scope.user_id, action: "settings.change", entity: "pos_warranty", entityId: warranty.id, before: warranty as unknown as Record<string, unknown> });
    res.json({ warranties: await listWarranties(req.scope) });
  });
}
