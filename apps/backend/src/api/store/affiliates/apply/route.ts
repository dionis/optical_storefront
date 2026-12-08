import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http";
import type { Logger } from "@medusajs/framework/types";
import { ContainerRegistrationKeys } from "@medusajs/framework/utils";
import { applyAffiliate, type ApplyBody } from "../../../../lib/affiliates";

/**
 * POST /store/affiliates/apply { name, email, phone, password, signup_note?, social?, payout_account?, payout_pref?, website? }
 *   200 `{ ok: true, status: "received" }` — also when the email already has an account, and when the honeypot `website` is filled
 *       (nothing is created in either case; the answer is identical).
 *   400 `{ type: "invalid_data", reason }` — name_invalid | email_invalid | phone_invalid | password_too_short | password_too_long |
 *       password_same_as_email | password_same_as_name | password_invalid | signup_note_invalid | payout_* (payout validator reasons) |
 *       pref_invalid | schedule_invalid | day_invalid | weekday_invalid | threshold_invalid (`payout_pref`, F19)
 *   403 `{ reason: "signup_closed" }` — the owner turned applications off.
 *   429 — rate limit (per IP and per email).
 * The password is hashed (scrypt) and never echoed or logged.
 */
export async function POST(req: MedusaRequest<ApplyBody>, res: MedusaResponse): Promise<void> {
  const logger = req.scope.resolve<Logger>(ContainerRegistrationKeys.LOGGER);
  try {
    const out = await applyAffiliate(req.scope, (req.body ?? {}) as ApplyBody);
    if (out.ok) {
      res.status(200).json({ ok: true, status: "received" });
      return;
    }
    res.status(out.status).json({ type: out.status === 403 ? "not_allowed" : "invalid_data", reason: out.reason, message: `Application refused: ${out.reason}.` });
  } catch (error) {
    logger.error(`[affiliates] apply failed: ${(error as Error).message}`);
    res.status(500).json({ type: "error", reason: "apply_failed", message: "Could not process the application." });
  }
}
