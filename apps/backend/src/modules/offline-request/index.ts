import OfflineRequestModuleService from "./service";
import { Module } from "@medusajs/framework/utils";

// Module names must be camelCase — a dash here breaks resolution at runtime.
export const OFFLINE_REQUEST_MODULE = "offlineRequest";

export default Module(OFFLINE_REQUEST_MODULE, {
  service: OfflineRequestModuleService,
});
