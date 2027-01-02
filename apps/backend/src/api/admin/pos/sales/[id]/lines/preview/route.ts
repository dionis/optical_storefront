import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http";
import { posHandler } from "../../../../../../../lib/pos-route";
import { previewLinesCorrection, type LinesBody } from "../../../../../../../lib/sale-lines-correction-data";
import { correctableSale } from "../../../../../../../lib/sale-lines-route";

/** POST /admin/pos/sales/:id/lines/preview (F27): what the correction would do. Saves nothing. Same body and rules as `/lines`. */
export async function POST(req: AuthenticatedMedusaRequest<LinesBody>, res: MedusaResponse): Promise<void> {
  await posHandler(req, res, async () => {
    const { scope, sale } = await correctableSale(req);
    res.json(await previewLinesCorrection(req.scope, sale, (req.body ?? {}) as LinesBody, scope));
  });
}
