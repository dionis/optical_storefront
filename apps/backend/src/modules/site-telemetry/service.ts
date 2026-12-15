import { MedusaService } from "@medusajs/framework/utils";
import { SiteCounterDay, SiteDaySalt, SiteEvent, SiteHeartbeat, WeeklyReport, WeeklyReportSetting } from "./models/index";

/**
 * CRUD only. Writes of the hot paths (events, counters, heartbeat) are raw SQL in
 * src/lib/site-telemetry-data.ts; the report model is src/lib/weekly-report/.
 */
export default class SiteTelemetryModuleService extends MedusaService({
  SiteEvent,
  SiteDaySalt,
  SiteHeartbeat,
  SiteCounterDay,
  WeeklyReport,
  WeeklyReportSetting,
}) {}
