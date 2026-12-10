/**
 * Scheduled job (F20): weekly cleanup of the measurement tables — events past 400 days, heartbeats past 60, counters past 400.
 * Never throws.
 */
import type { MedusaContainer } from "@medusajs/framework/types";
import { pruneTelemetry } from "../lib/site-telemetry-data";
import { reportTenant } from "../lib/weekly-report/config";

export default async function siteTelemetryMaintainJob(container: MedusaContainer) {
  await pruneTelemetry(container, reportTenant().timezone);
}

export const config = {
  name: "site-telemetry-maintain",
  // Sundays 04:40 UTC.
  schedule: "40 4 * * 0",
};
