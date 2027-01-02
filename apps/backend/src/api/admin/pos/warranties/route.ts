import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http";
import { recordAudit } from "../../../../lib/audit";
import { listEstablishments } from "../../../../lib/establishments";
import { cleanWarrantyInput } from "../../../../lib/frame-warranty";
import { PosError } from "../../../../lib/pos-data";
import { posHandler, posScope } from "../../../../lib/pos-route";
import { createWarranty, listWarranties } from "../../../../lib/warranty-data";

/**
 * F26 · CATÁLOGO DE GARANTÍAS.
 *
 *   GET  /admin/pos/warranties — las activas, ya ordenadas (todos los roles). `?all=1`: también las ocultas
 *        (dueño y superadmin).
 *   POST /admin/pos/warranties — crea { name:{es,en}, applies_to, price_cents, months?, taxable?, text:{es,en},
 *        is_active?, establishment_ids?, sort_order? } (dueño y superadmin, con auditoría).
 *
 * 422: warranty_price_required, warranty_name_required, warranty_name_too_long, warranty_text_required,
 * warranty_text_too_long, bad_warranty_stores, bad_warranty.
 */
export async function GET(req: AuthenticatedMedusaRequest, res: MedusaResponse): Promise<void> {
  await posHandler(req, res, async () => {
    const scope = await posScope(req);
    const all = (req.query as Record<string, unknown>).all === "1";
    if (all && !scope.is_admin) throw new PosError("forbidden_role", 403);
    const warranties = await listWarranties(req.scope);
    res.json({ warranties: all ? warranties : warranties.filter((w) => w.is_active) });
  });
}

export async function POST(req: AuthenticatedMedusaRequest<Record<string, unknown>>, res: MedusaResponse): Promise<void> {
  await posHandler(req, res, async () => {
    const scope = await posScope(req);
    if (!scope.is_admin) throw new PosError("forbidden_role", 403);
    const stores = (await listEstablishments(req.scope)).map((s) => s.id);
    const cleaned = cleanWarrantyInput(req.body ?? {}, null, stores);
    if ("reason" in cleaned) throw new PosError(cleaned.reason);
    const fields = cleaned.fields;
    // A new one goes last unless the panel says where.
    if ((req.body as Record<string, unknown>).sort_order === undefined) fields.sort_order = Math.max(-1, ...(await listWarranties(req.scope)).map((w) => w.sort_order)) + 1;
    const created = await createWarranty(req.scope, fields, scope.user_id);
    await recordAudit(req.scope, { actorId: scope.user_id, action: "settings.change", entity: "pos_warranty", entityId: created.id, after: fields as unknown as Record<string, unknown> });
    res.json({ warranty: created, warranties: await listWarranties(req.scope) });
  });
}
