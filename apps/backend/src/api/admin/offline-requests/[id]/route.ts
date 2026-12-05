import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http";
import { OFFLINE_REQUEST_MODULE } from "../../../../modules/offline-request/index";
import type OfflineRequestModuleService from "../../../../modules/offline-request/service";
import { offlineAccessFor, panelRow } from "../../../../lib/offline-request";
import { getStaffScope } from "../../../../lib/staff-scope";

/**
 * GET /admin/offline-requests/:id — one request. `lens_selection` (which can
 * include the prescription) comes back only to the owner and superadmins, the
 * people who may already open prescriptions in the panel; supervisors and
 * managers get the same row with `has_lens_selection` only. No log line carries it.
 */
export async function GET(req: AuthenticatedMedusaRequest, res: MedusaResponse): Promise<void> {
  const userId = req.auth_context?.actor_id;
  const scope = userId ? await getStaffScope(req.scope, userId) : null;
  const access = scope ? offlineAccessFor(scope) : ({ allowed: false, reason: "forbidden_role" } as const);
  if (!access.allowed) {
    res.status(403).json({ type: "not_allowed", reason: access.reason, message: "This role cannot use this admin route." });
    return;
  }

  const { id } = req.params as { id: string };
  const service = req.scope.resolve<OfflineRequestModuleService>(OFFLINE_REQUEST_MODULE);
  // listX, not retrieveX: the generated retrieve has thrown in this project (lib/prescription-read.ts).
  const [row] = await service.listOfflineRequests({ id }, { take: 1 });
  if (!row) {
    res.status(404).json({ type: "not_found", reason: "request_not_found", message: "Request not found." });
    return;
  }
  res.json({ request: panelRow(row as unknown as Parameters<typeof panelRow>[0], access.rx) });
}
