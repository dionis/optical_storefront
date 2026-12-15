import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http";
import { buildWeeklyReport } from "../../../../../lib/weekly-report/build";
import { reportTenant } from "../../../../../lib/weekly-report/config";
import { renderWeeklyReportPdf } from "../../../../../lib/weekly-report/render-pdf";
import { reportActor, reportHandler, sendPdf } from "../../../../../lib/weekly-report/route-helpers";
import { SAMPLE_WEEK_START, sampleInputs } from "../../../../../lib/weekly-report/sample";

/**
 * GET /admin/reports/weekly/sample.pdf → application/pdf with deterministic EXAMPLE data and the watermark
 * «MUESTRA · DATOS DE EJEMPLO». Uses the tenant's real name, colours and branches (generic ones if none are configured),
 * so the owner can see the design before any real data exists. Never reads the database.
 */
export async function GET(req: AuthenticatedMedusaRequest, res: MedusaResponse): Promise<void> {
  await reportHandler(req, res, async () => {
    await reportActor(req);
    const report = buildWeeklyReport(sampleInputs(reportTenant()));
    sendPdf(res, renderWeeklyReportPdf(report, { audience: "client" }), `Reporte-semanal-MUESTRA-${SAMPLE_WEEK_START}.pdf`);
  });
}
