/**
 * F20 · shared by /admin/reports/weekly/*. Owner and superadmin only: staffGuard already refuses these routes to every
 * restricted role (they are NOT in staff-roles.ts) and this repeats it, as the AI-usage routes do.
 */
import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http";
import type { Logger } from "@medusajs/framework/types";
import { ContainerRegistrationKeys } from "@medusajs/framework/utils";
import { getStaffScope } from "../staff-scope";
import { addDays, isDateStr, localDate, mondayOf } from "./week";

export class ReportRouteError extends Error {
  constructor(public reason: string, public status = 422) {
    super(reason);
  }
}

/** Resolves the signed-in admin or throws 403. */
export async function reportActor(req: AuthenticatedMedusaRequest): Promise<string> {
  const ctx = req.auth_context;
  if (ctx?.actor_type === "user" && ctx.actor_id) {
    const scope = await getStaffScope(req.scope, ctx.actor_id);
    if (!scope.is_admin) throw new ReportRouteError("forbidden_role", 403);
    return ctx.actor_id;
  }
  throw new ReportRouteError("forbidden_role", 403);
}

export async function reportHandler(req: AuthenticatedMedusaRequest, res: MedusaResponse, fn: () => Promise<void>): Promise<void> {
  try {
    await fn();
  } catch (e) {
    if (e instanceof ReportRouteError) {
      res.status(e.status).json({ type: "invalid_data", reason: e.reason, message: `Weekly report: ${e.reason}` });
      return;
    }
    req.scope.resolve<Logger>(ContainerRegistrationKeys.LOGGER).error(`[weekly-report] ${req.method} ${req.url}: ${(e as Error).stack ?? e}`);
    res.status(500).json({ type: "unexpected_state", reason: "weekly_report_failed", message: "The weekly report request failed." });
  }
}

/** `?week=YYYY-MM-DD` (any day of the week; it is moved to its Monday). Default: the previous week. A future week is refused. */
export function parseWeek(q: unknown, timezone: string, now: Date = new Date()): string {
  const today = localDate(now, timezone);
  const thisMonday = mondayOf(today);
  if (q === undefined || q === null || q === "") return addDays(thisMonday, -7);
  if (!isDateStr(q)) throw new ReportRouteError("invalid_week", 400);
  const monday = mondayOf(q);
  if (monday > thisMonday) throw new ReportRouteError("future_week", 400);
  return monday;
}

export const parseAudience = (v: unknown): "client" | "internal" => (v === "internal" ? "internal" : "client");

export function sendPdf(res: MedusaResponse, pdf: Buffer, filename: string): void {
  res.setHeader("Content-Type", "application/pdf");
  res.setHeader("Content-Disposition", `attachment; filename="${filename}"`);
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("Content-Length", String(pdf.length));
  res.status(200).end(pdf);
}
