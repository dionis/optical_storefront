import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http";
import { listEstablishments } from "../../../../lib/establishments";
import { PosError } from "../../../../lib/pos-data";
import { posHandler, posScope } from "../../../../lib/pos-route";
import { startMap } from "../../../../lib/start-map";
import { affiliatePayoutsAlert } from "../../../../lib/affiliate-payout-data";
import { promoterCapabilities } from "../../../../lib/referrals-admin";
import { onlineStore } from "../../../../lib/online-store";

/**
 * GET /admin/pos/start-map?store=<id|web|all>&seller=<id|code> — the start map
 * that opens the panel (lib/start-map.ts): sales of yesterday / today / this
 * week / last week / this month / last month with their costs, what is pending
 * (in the lab, to deliver, money on the street, overdue, approvals, open
 * registers) and one line per store. One call, scoped by role: owner and
 * superadmin everything (`store` narrows to one store or `web`); supervisor and
 * manager their stores; a seller their own sales, plus the balances of their
 * store. Cost and profit leave only when the server allows (`access.profit`);
 * a seller gets their own commission.
 *
 * `seller` (the seller panel): the same map about ONE seller — their sales,
 * their lab buckets, the balances of their sales — with `subject` describing
 * them and no store lines. Admins ask for anyone, supervisors and managers for
 * a seller of their stores, a seller only for themselves.
 *
 * F19: `affiliate_payouts` ({ failed, failed_amount, rows[] }) at the top level when the view includes the online store (`web`, `all` or none) and there is no
 * `seller`, only for an administrator or a `payments.manage` holder. Errors with `reason`
 * (adm.err.pos.<reason>): `seller_not_found`, `forbidden_store`, `forbidden_role`.
 */
export async function GET(req: AuthenticatedMedusaRequest, res: MedusaResponse): Promise<void> {
  await posHandler(req, res, async () => {
    const scope = await posScope(req);
    if (!scope.role) throw new PosError("forbidden_role", 403);
    const q = req.query as Record<string, unknown>;
    const store = String(q.store ?? "").trim();
    const seller = String(q.seller ?? "").trim();
    const map = await startMap(req.scope, scope, await listEstablishments(req.scope), store, seller);
    // F19: failed affiliate payouts, top level, only on the web / online / all views with no seller subject, for whoever may see referrals (best effort).
    let affiliate_payouts: unknown;
    if (!seller && (store === "web" || store === "all" || store === "")) {
      try {
        const caps = await promoterCapabilities(req.scope, req.auth_context?.actor_id);
        if ((scope.is_admin || caps.can_payout) && (await onlineStore(req.scope))) affiliate_payouts = await affiliatePayoutsAlert(req.scope);
      } catch {
        affiliate_payouts = undefined;
      }
    }
    res.json(affiliate_payouts ? { ...map, affiliate_payouts } : map);
  });
}
