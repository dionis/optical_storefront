/**
 * Scheduled job (F20): every hour, on the configured weekday and from the configured hour (tenant time zone), builds the
 * previous week's report, stores it and — only when the owner turned the weekly mail ON and named recipients — mails the PDF.
 * Idempotent: one row per week, never a second mail to the same address. See lib/weekly-report/deliver.ts.
 */
import type { MedusaContainer } from "@medusajs/framework/types";
import { runWeeklyReportJob } from "../lib/weekly-report/deliver";

export default async function weeklyReportJob(container: MedusaContainer) {
  await runWeeklyReportJob(container);
}

export const config = {
  name: "weekly-report",
  // Minute 20 of every hour (away from :05 alerts, :35 operation log).
  schedule: "20 * * * *",
};
