import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http";
import { listEstablishments } from "../../../lib/establishments";
import { sellableStores } from "../../../lib/pos";
import { PosError } from "../../../lib/pos-data";
import { posHandler, posScope, sellableStore } from "../../../lib/pos-route";
import { storeStatus } from "../../../lib/store-status";
import { affiliatePayoutsAlert } from "../../../lib/affiliate-payout-data";
import { promoterCapabilities } from "../../../lib/referrals-admin";
import { ONLINE_KIND } from "../../../lib/establishments";

/**
 * GET /admin/store-status?store=est_… — the state of one store right now
 * (lib/store-status.ts). Owner and superadmins see any store; supervisors and
 * managers, theirs. Without `store` it answers for the first store in scope.
 * Sellers have their own panel (/admin/sales-analytics/me), not this one.
 * The response also lists the stores the user may pick from. F19: for the online store, `status.affiliate_payouts` ({ failed, failed_amount, rows[] }) lists
 * affiliate payouts that failed or that her bank refused; present only for an administrator or a `payments.manage` holder.
 */
export async function GET(req: AuthenticatedMedusaRequest, res: MedusaResponse): Promise<void> {
  await posHandler(req, res, async () => {
    const scope = await posScope(req);
    if (!scope.is_admin && scope.role !== "supervisor" && scope.role !== "manager") throw new PosError("forbidden_role", 403);
    const stores = sellableStores(scope, await listEstablishments(req.scope));
    const q = req.query as Record<string, string | undefined>;
    const store = q.store ? await sellableStore(req, scope, q.store) : stores[0];
    if (!store) throw new PosError("store_not_found", 404);
    const status = await storeStatus(req.scope, store);
    // F19: failed affiliate payouts need the owner; shown on the online store only, to whoever may see referrals (best effort: never breaks the status).
    let affiliate_payouts: unknown;
    if (store.kind === ONLINE_KIND) {
      try {
        const caps = await promoterCapabilities(req.scope, req.auth_context?.actor_id);
        if (scope.is_admin || caps.can_payout) affiliate_payouts = await affiliatePayoutsAlert(req.scope);
      } catch {
        affiliate_payouts = undefined;
      }
    }
    res.json({
      stores: stores.map((s) => ({ id: s.id, code: s.code, name: s.name })),
      status: affiliate_payouts ? { ...status, affiliate_payouts } : status,
    });
  });
}
