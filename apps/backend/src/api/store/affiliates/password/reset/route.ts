import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http";
import type { Logger } from "@medusajs/framework/types";
import { ContainerRegistrationKeys } from "@medusajs/framework/utils";
import { resetPassword } from "../../../../../lib/affiliates";

/**
 * POST /store/affiliates/password/reset { token, password }
 *   200 `{ ok: true }` — password changed, token consumed, old dashboard links revoked, lockout lifted.
 *   400 `{ reason: "invalid_token" }` — unknown, expired or already used (all the same answer).
 *   400 `{ reason: "password_too_short" | "password_too_long" | "password_same_as_email" | "password_same_as_name" | "password_invalid" }` — the token stays valid.
 */
export async function POST(req: MedusaRequest, res: MedusaResponse): Promise<void> {
  const logger = req.scope.resolve<Logger>(ContainerRegistrationKeys.LOGGER);
  const body = (req.body ?? {}) as { token?: unknown; password?: unknown };
  try {
    const out = await resetPassword(req.scope, body.token, body.password);
    if (out.ok) {
      res.status(200).json({ ok: true });
      return;
    }
    res.status(400).json({ type: "invalid_data", reason: out.reason, message: `Could not reset the password: ${out.reason}.` });
  } catch (error) {
    logger.error(`[affiliates] password reset failed: ${(error as Error).message}`);
    res.status(500).json({ type: "error", reason: "reset_failed", message: "Could not reset the password." });
  }
}
