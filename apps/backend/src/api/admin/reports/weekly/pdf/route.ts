import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http";
import { reportTenant } from "../../../../../lib/weekly-report/config";
import { pdfFilename, loadReportRow } from "../../../../../lib/weekly-report/deliver";
import { generateWeeklyReport } from "../../../../../lib/weekly-report/load";
import { renderWeeklyReportPdf } from "../../../../../lib/weekly-report/render-pdf";
import { parseAudience, parseWeek, reportActor, reportHandler, sendPdf } from "../../../../../lib/weekly-report/route-helpers";

/**
 * GET /admin/reports/weekly/pdf?week=YYYY-MM-DD&audience=client|internal → application/pdf
 * (Content-Disposition attachment «Reporte-semanal-AAAA-MM-DD.pdf», Cache-Control no-store). Default audience: client.
 */
export async function GET(req: AuthenticatedMedusaRequest, res: MedusaResponse): Promise<void> {
  await reportHandler(req, res, async () => {
    await reportActor(req);
    const q = req.query as Record<string, unknown>;
    const cfg = reportTenant();
    const week = parseWeek(q.week, cfg.timezone);
    const row = await loadReportRow(req.scope, week);
    const report = row?.data && !row.data.partial ? row.data : await generateWeeklyReport(req.scope, week, new Date(), { cfg });
    sendPdf(res, renderWeeklyReportPdf(report, { audience: parseAudience(q.audience) }), pdfFilename(week));
  });
}
