import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http";
import { analyticsFilter } from "../../../../lib/analytics-route";
import { posHandler } from "../../../../lib/pos-route";
import { salesSummary } from "../../../../lib/sales-analytics";

/**
 * GET /admin/sales-analytics/summary?from=&to=&stores=&sellers=&products=&brands=&categories=&payment_methods=&lens_designs=&rx=
 * Sales, number of sales, average ticket, units, the previous period of the
 * same length, and what customers and insurers still owe (HU-60, HU-62).
 * Scoped to the caller (lib/analytics-route.ts).
 *
 * F16: also `insurance_rows` — [{ claim_id, sale_id, display_id, number, insurer, amount_due }], dollars — the open claims that
 * `insurance_due` adds up (same stores; empty for a seller, whose `insurance_due` is 0), newest first. At most 200 rows: past that
 * `insurance_rows_partial` is true and the rows no longer add up to the figure (the panel then shows no breakdown). When
 * `insurance_rows_partial` is false, Σ `amount_due` = `insurance_due` to the cent.
 */
export async function GET(req: AuthenticatedMedusaRequest, res: MedusaResponse): Promise<void> {
  await posHandler(req, res, async () => {
    const { filter } = await analyticsFilter(req);
    res.json({ filter, ...(await salesSummary(req.scope, filter, { insuranceRows: true })) });
  });
}
