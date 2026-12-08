import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http";
import { cleanDepositInput, editDeposit, getDeposit, sessionFacts, storeToday, viewOf } from "../../../../../lib/cash-deposit";
import { canSellAt } from "../../../../../lib/pos";
import { PosError } from "../../../../../lib/pos-data";
import { posHandler, posScope } from "../../../../../lib/pos-route";

/**
 * POST /admin/pos/cash-deposits/:id — corrects an ACTIVE deposit (same body as recording one;
 * the session cannot change). Audited (cash.deposit_edit) with the before and after. A voided
 * deposit cannot be edited (`deposit_already_void`). Same reach as the closing: own stores.
 */
export async function POST(req: AuthenticatedMedusaRequest, res: MedusaResponse): Promise<void> {
  await posHandler(req, res, async () => {
    const scope = await posScope(req);
    const current = await getDeposit(req.scope, String(req.params.id ?? ""));
    if (!current) throw new PosError("deposit_not_found", 404);
    if (!canSellAt(scope, current.establishment_id)) throw new PosError("forbidden_store", 403);
    const session = await sessionFacts(req.scope, current.cash_session_id);
    if (!session) throw new PosError("cash_not_found", 404);
    const input = cleanDepositInput({ ...current, amount: current.amount_cents / 100, ...((req.body ?? {}) as Record<string, unknown>) }, storeToday());
    res.json({ deposit: viewOf(await editDeposit(req.scope, current, session, input, scope.user_id)) });
  });
}
