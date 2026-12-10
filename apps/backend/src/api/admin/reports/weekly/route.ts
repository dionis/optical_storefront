import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http";
import { reportTenant } from "../../../../lib/weekly-report/config";
import { loadReportRow } from "../../../../lib/weekly-report/deliver";
import { generateWeeklyReport } from "../../../../lib/weekly-report/load";
import { parseWeek, reportActor, reportHandler } from "../../../../lib/weekly-report/route-helpers";

/**
 * GET /admin/reports/weekly?week=YYYY-MM-DD → { report, stored }
 *
 * `report` is the model (see lib/weekly-report/types.ts). A closed week that was already generated is returned exactly as
 * stored (`stored: true`); otherwise it is built now (`stored: false`). The week in progress is allowed and comes with
 * `report.partial = true`. A future week is 400 `future_week`. Owner and superadmin only.
 */
export async function GET(req: AuthenticatedMedusaRequest, res: MedusaResponse): Promise<void> {
  await reportHandler(req, res, async () => {
    await reportActor(req);
    const cfg = reportTenant();
    const week = parseWeek((req.query as Record<string, unknown>).week, cfg.timezone);
    const row = await loadReportRow(req.scope, week);
    if (row?.data && !row.data.partial) {
      res.json({ report: row.data, stored: true });
      return;
    }
    res.json({ report: await generateWeeklyReport(req.scope, week, new Date(), { cfg }), stored: false });
  });
}
