/**
 * F26 · reading and writing the warranty catalog (table `pos_warranty`, module pos). The rules are in lib/frame-warranty.ts.
 * Deleting is soft, and neither deleting nor hiding touches what was already sold (each line keeps its own copy).
 */
import type { MedusaContainer } from "@medusajs/framework/types";
import { POS_MODULE } from "../modules/pos";
import type PosModuleService from "../modules/pos/service";
import { byOrder, normalizeWarranty, type CatalogWarranty, type WarrantyFields } from "./frame-warranty";

const svc = (c: MedusaContainer) => c.resolve<PosModuleService>(POS_MODULE);

/** Every warranty not deleted, hidden ones included, in the catalog's order. */
export async function listWarranties(container: MedusaContainer): Promise<CatalogWarranty[]> {
  // A container without the POS module (a partial boot, a narrow test double) has no catalog: no warranties, not a crash at the till.
  const pos = svc(container) as PosModuleService | undefined;
  if (!pos || typeof pos.listPosWarranties !== "function") return [];
  const rows = await pos.listPosWarranties({}, { take: 500, order: { sort_order: "ASC", created_at: "ASC" } });
  return rows.map(normalizeWarranty).sort(byOrder);
}

export async function createWarranty(container: MedusaContainer, fields: WarrantyFields, actorId: string | null): Promise<CatalogWarranty> {
  const row = await svc(container).createPosWarranties({ ...fields, created_by: actorId, updated_by: actorId } as never);
  return normalizeWarranty(row);
}

export async function updateWarranty(container: MedusaContainer, id: string, fields: WarrantyFields, actorId: string | null): Promise<void> {
  const { id: _ignored, ...data } = fields as WarrantyFields & { id?: string };
  await svc(container).updatePosWarranties({ id, ...data, updated_by: actorId } as never);
}

export async function deleteWarranty(container: MedusaContainer, id: string): Promise<void> {
  await svc(container).softDeletePosWarranties([id]);
}
