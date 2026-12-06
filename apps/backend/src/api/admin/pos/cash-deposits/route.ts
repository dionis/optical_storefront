import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http";
import { cleanDepositInput, createDeposit, isMonth, listDeposits, sessionFacts, storeToday, viewOf } from "../../../../lib/cash-deposit";
import { canSellAt } from "../../../../lib/pos";
import { PosError } from "../../../../lib/pos-data";
import { posHandler, posScope, scopeStoreIds, sellableStore } from "../../../../lib/pos-route";

/**
 * DEPÓSITOS BANCARIOS del efectivo de la caja (FC-6; lib/cash-deposit.ts, docs-panel/CAJA.md).
 *
 *   GET  /admin/pos/cash-deposits?store=&session=&month=YYYY-MM — the deposits (active and
 *        voided) of the user's stores, newest first. Same reach as the closing: own stores.
 *   POST /admin/pos/cash-deposits — { session_id, amount, bank, deposited_on?, account_last4?,
 *        reference?, note? } records a deposit of a CLOSED session. Whoever may close the
 *        register at that store may record it. It never touches the register's figures.
 *
 * Audited (cash.deposit). Errors: deposit_session_open · deposit_exceeds_count · deposit_bad_*.
 */
export async function GET(req: AuthenticatedMedusaRequest, res: MedusaResponse): Promise<void> {
  await posHandler(req, res, async () => {
    const scope = await posScope(req);
    const q = req.query as Record<string, string | undefined>;
    if (q.month && !isMonth(q.month)) throw new PosError("deposit_bad_month");
    const storeIds = q.store ? [(await sellableStore(req, scope, q.store)).id] : await scopeStoreIds(req, scope);
    const deposits = await listDeposits(req.scope, { storeIds, sessionId: q.session || undefined, month: q.month || undefined });
    res.json({ deposits: deposits.map(viewOf) });
  });
}

export async function POST(req: AuthenticatedMedusaRequest, res: MedusaResponse): Promise<void> {
  await posHandler(req, res, async () => {
    const scope = await posScope(req);
    const body = (req.body ?? {}) as Record<string, unknown>;
    const session = await sessionFacts(req.scope, String(body.session_id ?? ""));
    if (!session) throw new PosError("cash_not_found", 404);
    if (!canSellAt(scope, session.establishment_id)) throw new PosError("forbidden_store", 403);
    const input = cleanDepositInput(body, storeToday());
    res.json({ deposit: viewOf(await createDeposit(req.scope, session, input, scope.user_id)) });
  });
}
