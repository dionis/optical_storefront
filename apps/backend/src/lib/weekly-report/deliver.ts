/**
 * F20 · mailing the report and the weekly cycle that decides when to.
 *
 *   runWeeklyCycle(deps)   PURE of the container: the decision and the bookkeeping, tested with in-memory deps.
 *   runWeeklyReportJob     wires the real database, the real notification module and the clock.
 *
 * Guarantees: nothing is sent while the setting is OFF or has no recipient; one row per week; a recipient that already got the
 * week's mail is never mailed again (`sent_to` is saved after EACH send); a failure is recorded with its reason and retried on
 * the next hourly run, at most 3 attempts.
 */
import type { INotificationModuleService, Logger, MedusaContainer } from "@medusajs/framework/types";
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils";
import type { Knex } from "@mikro-orm/knex";
import { forAudience } from "./build";
import { reportTenant, safeZone, type ReportTenant } from "./config";
import { generateWeeklyReport } from "./load";
import { renderWeeklyReportPdf } from "./render-pdf";
import { getReportSettings, type Recipient, type ReportSettings } from "./settings";
import type { WeeklyReport } from "./types";
import { localDowHour, previousWeekStart } from "./week";

export const MAX_ATTEMPTS = 3;
export type ReportStatus = "generated" | "sent" | "failed" | "skipped";

export interface ReportRow {
  week_start: string;
  generated_at: string;
  data: WeeklyReport;
  sent_at: string | null;
  sent_to: string[];
  status: ReportStatus;
  error: string | null;
  attempts: number;
}

/** `Reporte-semanal-AAAA-MM-DD.pdf`. */
export const pdfFilename = (weekStart: string) => `Reporte-semanal-${weekStart}.pdf`;

export function emailProviderConfigured(env: NodeJS.ProcessEnv = process.env): boolean {
  return Boolean(env.RESEND_API_KEY && env.RESEND_FROM_EMAIL);
}

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

function figureText(f: WeeklyReport["summary"]["figures"][number], currency: string): string {
  if (f.value === null) return "sin datos";
  if (f.unit === "usd") return new Intl.NumberFormat("en-US", { style: "currency", currency: currency.toUpperCase() }).format(f.value);
  if (f.unit === "pct") return `${f.value.toFixed(2)} %`;
  return new Intl.NumberFormat("en-US").format(f.value);
}

/** The short body of the mail: the headline figures, in text and HTML. Pure. */
export function reportEmail(report: WeeklyReport, opts: { test?: boolean } = {}): { subject: string; text: string; html: string } {
  const t = report.tenant;
  const subject = `${opts.test ? "[PRUEBA] " : ""}${report.sample ? "[MUESTRA] " : ""}Reporte semanal ${report.week.label} · ${t.name}`;
  const lines = report.summary.figures.slice(0, 8).map((f) => ({ label: f.label, value: figureText(f, t.currency) }));
  const text = [
    `Reporte semanal de ${t.name}`,
    report.week.label,
    "",
    ...lines.map((l) => `- ${l.label}: ${l.value}`),
    "",
    "El detalle completo va en el PDF adjunto. Las cifras salen de registros reales; lo que no se registra aparece como «sin datos».",
    "",
    t.provider,
  ].join("\n");
  const rows = lines.map((l) => `<tr><td style="padding:6px 12px 6px 0;color:#555">${esc(l.label)}</td><td style="padding:6px 0;font-weight:bold;color:${esc(t.colors.primary)}">${esc(l.value)}</td></tr>`).join("");
  const html = `<div style="font-family:Arial,Helvetica,sans-serif;max-width:560px;color:#1f2937"><div style="border-top:4px solid ${esc(t.colors.accent)};padding-top:12px"><h2 style="margin:0;color:${esc(t.colors.primary)}">Reporte semanal</h2><p style="margin:4px 0 16px;color:#555">${esc(t.name)} · ${esc(report.week.label)}</p></div><table style="border-collapse:collapse;font-size:14px">${rows}</table><p style="font-size:13px;color:#555;margin-top:18px">El detalle completo va en el PDF adjunto. Las cifras salen de registros reales; lo que no se registra aparece como «sin datos».</p><p style="font-size:12px;color:#888">${esc(t.provider)}</p></div>`;
  return { subject, text, html };
}

/** Sends one mail with the PDF attached. Throws when the notification module refuses. */
export async function sendReportEmail(container: MedusaContainer, to: string, report: WeeklyReport, audience: "client" | "internal", opts: { test?: boolean } = {}): Promise<void> {
  const pdf = renderWeeklyReportPdf(report, { audience });
  const body = reportEmail(forAudience(report, audience), opts);
  await container.resolve<INotificationModuleService>(Modules.NOTIFICATION).createNotifications({
    to,
    channel: "email",
    template: "weekly-report",
    trigger_type: opts.test ? "weekly_report.test" : "weekly_report",
    resource_id: report.week.start,
    resource_type: "weekly_report",
    content: body,
    attachments: [{ content: pdf.toString("base64"), filename: pdfFilename(report.week.start), content_type: "application/pdf", disposition: "attachment" }],
  } as never);
}

// ── the cycle ────────────────────────────────────────────────────────────────

export interface CycleDeps {
  now: Date;
  cfg: Pick<ReportTenant, "timezone">;
  settings: ReportSettings;
  providerReady: boolean;
  getRow(weekStart: string): Promise<ReportRow | null>;
  saveRow(row: ReportRow): Promise<void>;
  generate(weekStart: string): Promise<WeeklyReport>;
  send(to: Recipient, report: WeeklyReport): Promise<void>;
  log?(message: string): void;
}

export type CycleResult =
  | { action: "not_due" }
  | { action: "already_sent"; week_start: string }
  | { action: "skipped"; week_start: string; reason: string }
  | { action: "failed"; week_start: string; reason: string }
  | { action: "sent"; week_start: string; sent: number };

/** One hourly pass. Pure with respect to the container. */
export async function runWeeklyCycle(d: CycleDeps): Promise<CycleResult> {
  const tz = safeZone(d.cfg.timezone);
  const week = previousWeekStart(d.now, tz);
  const existing = await d.getRow(week);
  if (existing?.status === "sent") return { action: "already_sent", week_start: week };
  const here = localDowHour(d.now, tz);
  const due = (here.dow === d.settings.send_dow && here.hour >= d.settings.send_hour) || (existing?.status === "failed" && existing.attempts < MAX_ATTEMPTS);
  if (!due) return { action: "not_due" };
  if (existing?.status === "failed" && existing.attempts >= MAX_ATTEMPTS) return { action: "failed", week_start: week, reason: existing.error ?? "max_attempts" };

  // Same week ⇒ same report: a stored one is reused, never rebuilt.
  const report = existing?.data ?? (await d.generate(week));
  const row: ReportRow = existing ?? { week_start: week, generated_at: d.now.toISOString(), data: report, sent_at: null, sent_to: [], status: "generated", error: null, attempts: 0 };
  row.data = report;

  if (!d.settings.enabled || d.settings.recipients.length === 0) {
    row.status = "skipped";
    row.error = !d.settings.enabled ? "weekly_mail_off" : "no_recipients";
    await d.saveRow(row);
    return { action: "skipped", week_start: week, reason: row.error };
  }
  if (!d.providerReady) {
    row.status = "failed";
    row.error = "no_email_provider";
    row.attempts += 1;
    await d.saveRow(row);
    d.log?.(`weekly report ${week} not sent: no email provider configured (attempt ${row.attempts}/${MAX_ATTEMPTS})`);
    return { action: "failed", week_start: week, reason: row.error };
  }

  row.attempts += 1;
  const errors: string[] = [];
  let sent = 0;
  for (const r of d.settings.recipients) {
    if (row.sent_to.includes(r.email)) continue; // never twice to the same address for the same week
    try {
      await d.send(r, report);
      row.sent_to.push(r.email);
      sent++;
      await d.saveRow({ ...row, status: "generated" }); // remembered after EACH send
    } catch (e) {
      errors.push(`${r.email}: ${(e as Error).message}`.slice(0, 200));
    }
  }
  if (errors.length) {
    row.status = "failed";
    row.error = errors.join(" | ").slice(0, 500);
    await d.saveRow(row);
    d.log?.(`weekly report ${week}: ${errors.length} recipient(s) failed (attempt ${row.attempts}/${MAX_ATTEMPTS})`);
    return { action: "failed", week_start: week, reason: row.error };
  }
  row.status = "sent";
  row.sent_at = d.now.toISOString();
  row.error = null;
  await d.saveRow(row);
  return { action: "sent", week_start: week, sent };
}

// ── the real wiring ──────────────────────────────────────────────────────────

const pgOf = (c: MedusaContainer) => c.resolve<Knex>(ContainerRegistrationKeys.PG_CONNECTION);

export async function loadReportRow(container: MedusaContainer, weekStart: string): Promise<ReportRow | null> {
  const r = (await pgOf(container).raw(`SELECT week_start, generated_at, data, sent_at, sent_to, status, error, attempts FROM weekly_report WHERE week_start = ? AND deleted_at IS NULL`, [weekStart])) as {
    rows: Array<{ week_start: string; generated_at: Date | string; data: WeeklyReport; sent_at: Date | string | null; sent_to: unknown; status: ReportStatus; error: string | null; attempts: number }>;
  };
  const x = r.rows[0];
  if (!x) return null;
  return {
    week_start: x.week_start,
    generated_at: new Date(x.generated_at).toISOString(),
    data: x.data,
    sent_at: x.sent_at ? new Date(x.sent_at).toISOString() : null,
    sent_to: Array.isArray(x.sent_to) ? (x.sent_to as string[]) : [],
    status: x.status,
    error: x.error,
    attempts: Number(x.attempts ?? 0),
  };
}

export async function saveReportRow(container: MedusaContainer, row: ReportRow): Promise<void> {
  await pgOf(container).raw(
    `INSERT INTO weekly_report (id, week_start, generated_at, data, sent_at, sent_to, status, error, attempts)
     VALUES (?, ?, ?, ?::jsonb, ?, ?::jsonb, ?, ?, ?)
     ON CONFLICT (week_start) DO UPDATE SET data = EXCLUDED.data, sent_at = EXCLUDED.sent_at, sent_to = EXCLUDED.sent_to,
       status = EXCLUDED.status, error = EXCLUDED.error, attempts = EXCLUDED.attempts, updated_at = NOW()`,
    [`wrep_${row.week_start}`, row.week_start, row.generated_at, JSON.stringify(row.data), row.sent_at, JSON.stringify(row.sent_to), row.status, row.error, row.attempts]
  );
}

/** The hourly job's body. Never throws. */
export async function runWeeklyReportJob(container: MedusaContainer, now: Date = new Date()): Promise<CycleResult | null> {
  const logger = container.resolve<Logger>(ContainerRegistrationKeys.LOGGER);
  try {
    const cfg = reportTenant();
    return await runWeeklyCycle({
      now,
      cfg,
      settings: await getReportSettings(container),
      providerReady: emailProviderConfigured(),
      getRow: (w) => loadReportRow(container, w),
      saveRow: (r) => saveReportRow(container, r),
      generate: (w) => generateWeeklyReport(container, w, now, { cfg }),
      send: (to, report) => sendReportEmail(container, to.email, report, to.internal ? "internal" : "client"),
      log: (m) => logger.error(`[weekly-report] ${m}`),
    });
  } catch (e) {
    logger.error(`[weekly-report] job failed: ${(e as Error).message}`);
    return null;
  }
}
