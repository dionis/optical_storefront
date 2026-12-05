import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http";
import type { Logger } from "@medusajs/framework/types";
import { ContainerRegistrationKeys } from "@medusajs/framework/utils";
import { OFFLINE_REQUEST_MODULE } from "../../../modules/offline-request/index";
import type OfflineRequestModuleService from "../../../modules/offline-request/service";
import { parseOfflineRequest, storeOfflineRequest, type OfflineRequestStore } from "../../../lib/offline-request";

/**
 * POST /store/offline-requests — a request the shopper left while the shop's
 * server was unreachable (contract T14). Same publishable-key gate as every
 * /store route; per-IP limit and the 64 kB body ceiling are in api/middlewares.ts.
 *
 *   201 {ok, id}                 new
 *   200 {ok, id, duplicate:true} that id was already stored (a retry, or a lost race)
 *   200 {ok, id?}                `website` filled in: a bot, nothing stored
 *   422 {…}                      invalid payload (paths and codes only, never values)
 *
 * `id` is the one the browser sent (the contract's idempotency key). It is a
 * REQUEST to be contacted: no order, no sale, no price, no charge.
 *
 * Logging: nothing from the body is ever logged — `lens_selection` can hold the
 * prescription — and neither is the message of a storage error, which an ORM
 * may build from the row.
 */
export async function POST(req: MedusaRequest, res: MedusaResponse): Promise<void> {
  const parsed = parseOfflineRequest(req.body);

  if (parsed.kind === "honeypot") {
    res.status(200).json(parsed.id ? { ok: true, id: parsed.id } : { ok: true });
    return;
  }
  if (parsed.kind === "invalid") {
    res.status(422).json({ type: "invalid_data", reason: "invalid_payload", issues: parsed.issues });
    return;
  }

  try {
    const service = req.scope.resolve<OfflineRequestModuleService>(OFFLINE_REQUEST_MODULE);
    const { duplicate } = await storeOfflineRequest(service as unknown as OfflineRequestStore, parsed.data);
    if (duplicate) res.status(200).json({ ok: true, id: parsed.data.id, duplicate: true });
    else res.status(201).json({ ok: true, id: parsed.data.id });
  } catch (error) {
    const logger = req.scope.resolve<Logger>(ContainerRegistrationKeys.LOGGER);
    logger.error(`[offline-request] could not store a request (${(error as { name?: string }).name ?? "Error"}).`);
    res.status(500).json({ type: "error", reason: "store_failed", message: "Could not save the request." });
  }
}
