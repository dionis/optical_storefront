import { MedusaService } from "@medusajs/framework/utils";
import { OfflineRequest } from "./models/index";

/** CRUD only — validation, idempotency and the status rules live in src/lib/offline-request.ts. */
export default class OfflineRequestModuleService extends MedusaService({
  OfflineRequest,
}) {}
