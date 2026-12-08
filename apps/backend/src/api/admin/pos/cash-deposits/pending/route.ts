import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http";
import { closedSessions, listDeposits, pendingDeposits, pendingView } from "../../../../../lib/cash-deposit";
import { posHandler, posScope, scopeStoreIds, sellableStore } from "../../../../../lib/pos-route";

/**
 * GET /admin/pos/cash-deposits/pending?store= — «Efectivo por depositar»: the closed registers
 * whose counted cash is not fully deposited (no deposit, or a smaller one), oldest first, with
 * the total still to take to the bank. Own stores only.
 */
export async function GET(req: AuthenticatedMedusaRequest, res: MedusaResponse): Promise<void> {
  await posHandler(req, res, async () => {
    const scope = await posScope(req);
    const q = req.query as Record<string, string | undefined>;
    const storeIds = q.store ? [(await sellableStore(req, scope, q.store)).id] : await scopeStoreIds(req, scope);
    const [sessions, deposits] = await Promise.all([closedSessions(req.scope, storeIds), listDeposits(req.scope, { storeIds })]);
    const rows = pendingDeposits(sessions, deposits);
    res.json({ pending: rows.map(pendingView), total_pending: rows.reduce((a, r) => a + r.pending_cents, 0) / 100 });
  });
}
