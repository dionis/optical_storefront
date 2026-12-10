/**
 * Scheduled job (F20): every 5 minutes writes «the server is alive» (with the deployed commit) and forgets the salts of past
 * days. Gaps longer than 12 minutes in these rows are what the weekly report calls an outage. Never throws.
 */
import type { MedusaContainer } from "@medusajs/framework/types";
import { writeHeartbeat } from "../lib/site-telemetry-data";
import { reportTenant } from "../lib/weekly-report/config";

export default async function siteHeartbeatJob(container: MedusaContainer) {
  await writeHeartbeat(container, reportTenant().timezone);
}

export const config = {
  name: "site-heartbeat",
  schedule: "*/5 * * * *",
};
