import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http";
import { OFFLINE_REQUEST_MODULE } from "../../../../../modules/offline-request/index";
import type OfflineRequestModuleService from "../../../../../modules/offline-request/service";
import { OFFLINE_STATUSES, offlineAccessFor, panelRow, planStatusChange } from "../../../../../lib/offline-request";
import { getStaffScope } from "../../../../../lib/staff-scope";

/**
 * POST /admin/offline-requests/:id/status  {status} — mark a request
 * new | contacted | converted | discarded, noting who and when
 * (handled_by / handled_at). It never deletes, and it never turns the request
 * into an order or a sale: staff contact the customer and charge through the
 * normal flow, then mark it `converted` by hand.
 *
 * The same status again changes nothing (and keeps who handled it first).
 */
export async function POST(req: AuthenticatedMedusaRequest, res: MedusaResponse): Promise<void> {
  const userId = req.auth_context?.actor_id ?? null;
  const scope = userId ? await getStaffScope(req.scope, userId) : null;
  const access = scope ? offlineAccessFor(scope) : ({ allowed: false, reason: "forbidden_role" } as const);
  if (!access.allowed) {
    res.status(403).json({ type: "not_allowed", reason: access.reason, message: "This role cannot use this admin route." });
    return;
  }

  const { id } = req.params as { id: string };
  const service = req.scope.resolve<OfflineRequestModuleService>(OFFLINE_REQUEST_MODULE);
  const [row] = await service.listOfflineRequests({ id }, { take: 1 });
  if (!row) {
    res.status(404).json({ type: "not_found", reason: "request_not_found", message: "Request not found." });
    return;
  }

  const body = (req.body ?? {}) as { status?: unknown };
  const plan = planStatusChange((row as { status: string }).status, body.status, userId);
  if (plan.kind === "invalid_status") {
    res.status(400).json({ type: "invalid_data", reason: "unknown_status", message: `Unknown status. Allowed: ${OFFLINE_STATUSES.join(", ")}.` });
    return;
  }
  if (plan.kind === "unchanged") {
    res.json({ request: panelRow(row as unknown as Parameters<typeof panelRow>[0], false), changed: false });
    return;
  }

  const [updated] = (await service.updateOfflineRequests([{ id, ...plan.patch }] as never)) as unknown as Array<Parameters<typeof panelRow>[0]>;
  // The response never carries the prescription, whoever asks: that is the detail's job.
  res.json({ request: panelRow(updated, false), changed: true });
}
