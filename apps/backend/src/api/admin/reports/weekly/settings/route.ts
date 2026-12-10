import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http";
import { recordAudit } from "../../../../../lib/audit";
import { reportTenant } from "../../../../../lib/weekly-report/config";
import { emailProviderConfigured } from "../../../../../lib/weekly-report/deliver";
import { ReportRouteError, reportActor, reportHandler } from "../../../../../lib/weekly-report/route-helpers";
import { getReportSettings, parseSettingsPatch, saveReportSettings } from "../../../../../lib/weekly-report/settings";

const view = async (req: AuthenticatedMedusaRequest) => ({
  settings: await getReportSettings(req.scope),
  email_provider: emailProviderConfigured(),
  timezone: reportTenant().timezone,
});

/**
 * GET   /admin/reports/weekly/settings → { settings: { enabled, recipients: [{email, internal}], send_dow, send_hour, updated_by, updated_at }, email_provider, timezone }
 * PATCH /admin/reports/weekly/settings  body: any of { enabled: boolean, recipients: [{email, internal?}] (max 6), send_dow: 0-6, send_hour: 0-23 }
 *       → same shape as GET. 400 reasons: enabled_invalid, send_dow_invalid, send_hour_invalid, recipients_invalid,
 *       recipients_too_many, recipient_email_invalid, recipient_duplicated, recipients_required (turning ON with no recipient).
 * OFF by default. Audited as `settings.change`.
 */
export async function GET(req: AuthenticatedMedusaRequest, res: MedusaResponse): Promise<void> {
  await reportHandler(req, res, async () => {
    await reportActor(req);
    res.json(await view(req));
  });
}

export async function PATCH(req: AuthenticatedMedusaRequest, res: MedusaResponse): Promise<void> {
  await reportHandler(req, res, async () => {
    const actor = await reportActor(req);
    const current = await getReportSettings(req.scope);
    const parsed = parseSettingsPatch(req.body, current);
    if ("reason" in parsed) throw new ReportRouteError(parsed.reason, 400);
    await saveReportSettings(req.scope, parsed.next, actor);
    await recordAudit(req.scope, {
      actorId: actor,
      action: "settings.change",
      entity: "weekly_report_setting",
      entityId: "weekly",
      before: { enabled: current.enabled, recipients: current.recipients.length, send_dow: current.send_dow, send_hour: current.send_hour },
      after: { enabled: parsed.next.enabled, recipients: parsed.next.recipients.length, send_dow: parsed.next.send_dow, send_hour: parsed.next.send_hour },
    });
    res.json(await view(req));
  });
}
