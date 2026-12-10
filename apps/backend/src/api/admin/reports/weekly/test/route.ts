import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http";
import { reportTenant } from "../../../../../lib/weekly-report/config";
import { emailProviderConfigured, loadReportRow, sendReportEmail } from "../../../../../lib/weekly-report/deliver";
import { generateWeeklyReport } from "../../../../../lib/weekly-report/load";
import { ReportRouteError, parseAudience, parseWeek, reportActor, reportHandler } from "../../../../../lib/weekly-report/route-helpers";
import { isEmail } from "../../../../../lib/weekly-report/settings";

/**
 * POST /admin/reports/weekly/test  body { email, week?, audience? } → { ok: true, sent_to, week_start }
 * Sends the PDF ONLY to that address, subject prefixed «[PRUEBA]»; it never marks the week as sent and touches no
 * recipient list. 400 email_invalid · 409 no_email_provider (RESEND_API_KEY / RESEND_FROM_EMAIL missing) · 502 send_failed.
 */
export async function POST(req: AuthenticatedMedusaRequest, res: MedusaResponse): Promise<void> {
  await reportHandler(req, res, async () => {
    await reportActor(req);
    const b = (req.body ?? {}) as Record<string, unknown>;
    if (!isEmail(b.email)) throw new ReportRouteError("email_invalid", 400);
    if (!emailProviderConfigured()) throw new ReportRouteError("no_email_provider", 409);
    const cfg = reportTenant();
    const week = parseWeek(b.week, cfg.timezone);
    const row = await loadReportRow(req.scope, week);
    const report = row?.data && !row.data.partial ? row.data : await generateWeeklyReport(req.scope, week, new Date(), { cfg });
    const to = b.email.trim().toLowerCase();
    try {
      await sendReportEmail(req.scope, to, report, parseAudience(b.audience), { test: true });
    } catch {
      throw new ReportRouteError("send_failed", 502);
    }
    res.json({ ok: true, sent_to: to, week_start: week });
  });
}
