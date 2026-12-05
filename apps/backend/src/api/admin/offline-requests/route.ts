import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http";
import { ContainerRegistrationKeys } from "@medusajs/framework/utils";
import type { Knex } from "@mikro-orm/knex";
import { OFFLINE_REQUEST_MODULE } from "../../../modules/offline-request/index";
import type OfflineRequestModuleService from "../../../modules/offline-request/service";
import { OFFLINE_STATUSES, countsByStatus, isOfflineStatus, offlineAccessFor, pageWindow, panelRow } from "../../../lib/offline-request";
import { getStaffScope } from "../../../lib/staff-scope";

/**
 * GET /admin/offline-requests?status=&limit=&offset= — the requests shoppers
 * left while the server was unreachable, newest first, plus the count per
 * status (all of them, not only the filtered page).
 *
 * Who: owner and superadmin; supervisors and managers (they call the customer);
 * not sellers — offlineAccessFor, the same shape as /admin/order-board. The
 * list NEVER carries `lens_selection` (it can hold the prescription): items
 * show `has_lens_selection` and the short `lens_summary`; the detail
 * (GET /admin/offline-requests/:id) returns it to admins only.
 */
export async function GET(req: AuthenticatedMedusaRequest, res: MedusaResponse): Promise<void> {
  const userId = req.auth_context?.actor_id;
  const scope = userId ? await getStaffScope(req.scope, userId) : null;
  const access = scope ? offlineAccessFor(scope) : ({ allowed: false, reason: "forbidden_role" } as const);
  if (!access.allowed) {
    res.status(403).json({ type: "not_allowed", reason: access.reason, message: "This role cannot use this admin route." });
    return;
  }

  const q = req.query as Record<string, unknown>;
  const status = typeof q.status === "string" && q.status ? q.status : undefined;
  if (status && !isOfflineStatus(status)) {
    res.status(400).json({ type: "invalid_data", reason: "unknown_status", message: `Unknown status. Allowed: ${OFFLINE_STATUSES.join(", ")}.` });
    return;
  }
  const { limit, offset } = pageWindow(q.limit, q.offset);

  const service = req.scope.resolve<OfflineRequestModuleService>(OFFLINE_REQUEST_MODULE);
  const pg = req.scope.resolve<Knex>(ContainerRegistrationKeys.PG_CONNECTION);

  const [[rows, total], grouped] = await Promise.all([
    service.listAndCountOfflineRequests(status ? { status } : {}, { take: limit, skip: offset, order: { created_at: "DESC" } }),
    pg("offline_request").whereNull("deleted_at").select("status").count({ n: "*" }).groupBy("status"),
  ]);

  res.json({
    requests: (rows as unknown as Array<Parameters<typeof panelRow>[0]>).map((r) => panelRow(r, false)),
    count: total,
    counts: countsByStatus(grouped as Array<{ status: string; n: number | string }>),
    limit,
    offset,
  });
}
