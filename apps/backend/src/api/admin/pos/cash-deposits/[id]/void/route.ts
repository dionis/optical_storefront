import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http";
import { cleanVoidReason, getDeposit, viewOf, voidDeposit } from "../../../../../../lib/cash-deposit";
import { PosError } from "../../../../../../lib/pos-data";
import { posHandler, posScope } from "../../../../../../lib/pos-route";

/**
 * POST /admin/pos/cash-deposits/:id/void — { reason } annuls a deposit (nothing is deleted:
 * it stays in the list as «anulado» with who and why, and stops counting). Owner and superadmin
 * only, like approving a difference: not allow-listed for restricted roles. Audited (cash.deposit_void).
 */
export async function POST(req: AuthenticatedMedusaRequest, res: MedusaResponse): Promise<void> {
  await posHandler(req, res, async () => {
    const scope = await posScope(req);
    if (!scope.is_admin) throw new PosError("forbidden_role", 403);
    const current = await getDeposit(req.scope, String(req.params.id ?? ""));
    if (!current) throw new PosError("deposit_not_found", 404);
    const reason = cleanVoidReason(((req.body ?? {}) as { reason?: unknown }).reason);
    res.json({ deposit: viewOf(await voidDeposit(req.scope, current, reason, scope.user_id)) });
  });
}
