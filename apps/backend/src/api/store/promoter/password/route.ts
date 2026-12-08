import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http";
import type { Logger } from "@medusajs/framework/types";
import { ContainerRegistrationKeys } from "@medusajs/framework/utils";
import { setPromoterPassword } from "../../../../lib/affiliates";
import { findRawSellerById, verifySellerToken } from "../../../../lib/sellers";

/**
 * POST /store/promoter/password?token=T { current?, password }
 * Sets (first time, no `current`) or changes the promoter's login password from their panel.
 *   200 `{ ok: true }`
 *   401 `{ reason: "bad_token" }` | `{ reason: "current_invalid" }` (a wrong `current` counts toward the 5-failure lockout)
 *   429 `{ reason: "locked" }`
 *   400 password_* reasons; 422 `{ reason: "email_required" }` (no email on file: it is the username); 409 `{ reason: "email_in_use" }`.
 * `token_version` is NOT changed here (the panel session keeps working); the reset flow does change it.
 */
export async function POST(req: MedusaRequest, res: MedusaResponse): Promise<void> {
  const logger = req.scope.resolve<Logger>(ContainerRegistrationKeys.LOGGER);
  const query = req.query as Record<string, string | undefined>;
  const token = query.token || (typeof req.headers["x-promoter-token"] === "string" ? req.headers["x-promoter-token"] : "");
  const payload = verifySellerToken(token);
  const raw = payload ? await findRawSellerById(req.scope, payload.sid) : null;
  if (!payload || !raw || raw["kind"] !== "promoter" || raw["active"] === false || String(raw["status"] ?? "approved") !== "approved" || Number(raw["token_version"] ?? 1) !== payload.v) {
    res.status(401).json({ type: "unauthorized", reason: "bad_token", message: "Invalid or revoked promoter link." });
    return;
  }
  try {
    const out = await setPromoterPassword(req.scope, payload.sid, (req.body ?? {}) as { current?: unknown; password?: unknown });
    if (out.ok) {
      res.status(200).json({ ok: true });
      return;
    }
    res.status(out.status).json({ type: out.status === 401 ? "unauthorized" : "invalid_data", reason: out.reason, message: `Could not change the password: ${out.reason}.` });
  } catch (error) {
    logger.error(`[promoter] password change failed for ${payload.sid}: ${(error as Error).message}`);
    res.status(500).json({ type: "error", reason: "password_failed", message: "Could not change the password." });
  }
}
