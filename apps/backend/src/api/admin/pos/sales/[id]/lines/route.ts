import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http";
import { PosError } from "../../../../../../lib/pos-data";
import { posHandler } from "../../../../../../lib/pos-route";
import { correctSaleLines, type LinesBody } from "../../../../../../lib/sale-lines-correction-data";
import { cleanLineCorrectionMeta } from "../../../../../../lib/sale-lines-correction";
import { correctableSale } from "../../../../../../lib/sale-lines-route";

/**
 * POST /admin/pos/sales/:id/lines (F27) — corrects the frame, lenses / treatments and warranties of a recorded sale.
 *   { lines: [{ line_item_id, ...the line as sold, frame_price_cents?, frame_cost_cents? }], reason, note?,
 *     expected_total_cents, ack_in_lab?, approval_id?, rx_use? }
 * `preview` (same body) first: it saves nothing and gives `expected_total_cents`.
 * Who: owner and superadmin, as «Corregir los pagos»; «Gestionar costos» for a change of the frame's cost only.
 * Reasons: customer_changed_mind, entry_mistake, out_of_stock, other (+ note ≥ 5), cost_fix (cost only).
 */
export async function POST(req: AuthenticatedMedusaRequest<LinesBody>, res: MedusaResponse): Promise<void> {
  await posHandler(req, res, async () => {
    const { scope, sale } = await correctableSale(req);
    const body = (req.body ?? {}) as LinesBody;
    const meta = cleanLineCorrectionMeta(body);
    if ("reason" in meta) throw new PosError(meta.reason);
    res.json(await correctSaleLines(req.scope, sale, body, scope, meta));
  });
}
