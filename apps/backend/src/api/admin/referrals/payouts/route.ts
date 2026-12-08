import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http";
import type { Logger } from "@medusajs/framework/types";
import { ContainerRegistrationKeys } from "@medusajs/framework/utils";
import { requirePayoutAccess } from "../../../../lib/affiliate-admin-http";
import { listAdminPayouts, parsePayoutFilters } from "../../../../lib/affiliate-payout-admin";

/**
 * GET /admin/referrals/payouts?status=&from=YYYY-MM-DD&to=YYYY-MM-DD&seller_id=&limit= — the payout history of every affiliate (payments permission).
 *   200 `{ payouts: [{ …the payout (id, seller_id, amount_cents, amount, status, provider, method, failure_reason, cycle, trigger, attempts, paid_at, failed_at,
 *         bank_failed_at, created_at, orders_snapshot: [{ order_id, date, commission_cents, covered_cents }]), seller_name, seller_code, failure_text,
 *         snapshot_reconciles }], totals: { count, paid_cents, failed_cents } }` — newest first; `from`/`to` on the day it was paid (else failed, else made).
 *   400 `{ reason: "status_invalid" | "date_invalid" }`.
 * `snapshot_reconciles` is true when the purchases listed add up to the amount to the cent (null on a payout with no breakdown, e.g. one recorded by hand).
 */
export async function GET(req: AuthenticatedMedusaRequest, res: MedusaResponse): Promise<void> {
  const access = await requirePayoutAccess(req, res);
  if (!access) return;
  const logger = req.scope.resolve<Logger>(ContainerRegistrationKeys.LOGGER);
  const parsed = parsePayoutFilters(req.query as Record<string, unknown>);
  if (!parsed.ok) {
    res.status(400).json({ type: "invalid_data", reason: parsed.reason, message: `Invalid filter: ${parsed.reason}.` });
    return;
  }
  try {
    res.json(await listAdminPayouts(req.scope, parsed.filters));
  } catch (error) {
    logger.error(`[referrals] payouts list failed: ${(error as Error).message}`);
    res.status(500).json({ type: "error", reason: "list_failed", message: "Could not list the payouts." });
  }
}
