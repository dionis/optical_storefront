import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http";
import type { Logger } from "@medusajs/framework/types";
import { ContainerRegistrationKeys } from "@medusajs/framework/utils";
import { loginAffiliate } from "../../../../lib/affiliates";

/**
 * POST /store/affiliates/login { email, password }
 *   200 `{ token, name }` — `token` is the same panel token as `/promotor?t=` (use it on `/store/seller-dashboard?token=` and `/store/promoter/*`).
 *   403 `{ reason: "pending" }` — correct password, application not approved yet.
 *   403 `{ reason: "inactive" }` — correct password, rejected or deactivated.
 *   401 `{ reason: "invalid" }` — unknown email OR wrong password (identical, same cost).
 *   429 `{ reason: "locked" }` — 5 failures in a row lock the account 15 minutes.
 */
export async function POST(req: MedusaRequest, res: MedusaResponse): Promise<void> {
  const logger = req.scope.resolve<Logger>(ContainerRegistrationKeys.LOGGER);
  const body = (req.body ?? {}) as { email?: unknown; password?: unknown };
  try {
    const out = await loginAffiliate(req.scope, body.email, body.password);
    switch (out.kind) {
      case "ok":
        res.status(200).json({ token: out.token, name: out.name });
        return;
      case "pending":
        res.status(403).json({ type: "not_allowed", reason: "pending", message: "Your application is waiting for approval." });
        return;
      case "inactive":
        res.status(403).json({ type: "not_allowed", reason: "inactive", message: "This account is not active." });
        return;
      case "locked":
        res.setHeader("Retry-After", "900");
        res.status(429).json({ type: "rate_limit", reason: "locked", message: "Too many attempts. Try again in 15 minutes." });
        return;
      default:
        res.status(401).json({ type: "unauthorized", reason: "invalid", message: "Wrong email or password." });
    }
  } catch (error) {
    logger.error(`[affiliates] login failed: ${(error as Error).message}`);
    res.status(500).json({ type: "error", reason: "login_failed", message: "Could not sign in." });
  }
}
