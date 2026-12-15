import SiteTelemetryModuleService from "./service";
import { Module } from "@medusajs/framework/utils";

// Module names must be camelCase — a dash here breaks resolution at runtime.
export const SITE_TELEMETRY_MODULE = "siteTelemetry";

export default Module(SITE_TELEMETRY_MODULE, {
  service: SiteTelemetryModuleService,
});
