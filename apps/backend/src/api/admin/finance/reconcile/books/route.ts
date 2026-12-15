import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http";
import { booksAuditOf } from "../../../../../lib/books-audit";
import { localParts } from "../../../../../lib/alerts";
import { loadLedger } from "../../../../../lib/financial-statement";
import { periodMonths } from "../../../../../lib/pnl-breakdown";
import { PosError } from "../../../../../lib/pos-data";
import { posHandler } from "../../../../../lib/pos-route";
import { costScope } from "../../../../../lib/store-costs-route";
import { tenant } from "../../../../../lib/tenant";

/**
 * GET /admin/finance/reconcile/books?from=YYYY-MM&to=YYYY-MM[&store=<id>|all] (or &month=YYYY-MM) — read only (F21 · S4).
 *
 * The audit of the books (lib/books-audit.ts): for every store and month of the period, the identities of THE one account (the cascade)
 * evaluated on the real ledger — `rows: [{ store, month, checks: [{ id, expected, actual, diff_cents, ok }] }]` — plus a row `all` per month
 * (Σ stores = total, shared items split exactly) and a `summary` (`ok`, `failed`, the failed checks). Up to 24 months; one ledger load.
 * It writes nothing and trusts nothing: a disagreement is shown, never fixed. Same scope as the costs (`costScope`); like /reconcile, the
 * guard keeps it to the owner and superadmin.
 */
export async function GET(req: AuthenticatedMedusaRequest, res: MedusaResponse): Promise<void> {
  await posHandler(req, res, async () => {
    const { storeIds } = await costScope(req);
    const q = req.query as Record<string, string | undefined>;
    const period = periodMonths(q, localParts(new Date(), tenant().timezone).date.slice(0, 7));
    if ("reason" in period) throw new PosError(period.reason, 400);
    if (storeIds !== null && !storeIds.length) throw new PosError("forbidden_store", 403);
    const store = String(q.store ?? "").trim();
    if (storeIds !== null && store && store !== "all" && !storeIds.includes(store)) throw new PosError("forbidden_store", 403);
    const view = store && store !== "all" ? [store] : storeIds;
    const loaded = await loadLedger(req.scope, period.months, view);
    res.setHeader("Cache-Control", "no-store");
    res.json(booksAuditOf(loaded, period.months));
  });
}
