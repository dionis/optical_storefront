import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http";
import type { Logger } from "@medusajs/framework/types";
import { ContainerRegistrationKeys } from "@medusajs/framework/utils";
import { requestPasswordReset } from "../../../../../lib/affiliates";
import { requestStorefrontOrigin } from "../../../../../lib/storefront-origin";

/**
 * POST /store/affiliates/password/forgot { email, locale? } → ALWAYS `200 { ok: true }`, whether the email exists or not.
 * If it does: a random 32-byte token is stored as SHA-256 (1 hour) and `<origin>/afiliados/clave?t=<token>` is emailed.
 * The email is sent without making the response wait, so the answer does not take longer for an existing account.
 */
export async function POST(req: MedusaRequest, res: MedusaResponse): Promise<void> {
  const logger = req.scope.resolve<Logger>(ContainerRegistrationKeys.LOGGER);
  const body = (req.body ?? {}) as { email?: unknown; locale?: unknown };
  try {
    const { deliver } = await requestPasswordReset(req.scope, body.email, {
      origin: requestStorefrontOrigin(req.headers as Record<string, string | string[] | undefined>),
      locale: body.locale,
    });
    void deliver?.catch(() => undefined);
  } catch (error) {
    logger.error(`[affiliates] password recovery failed: ${(error as Error).message}`);
  }
  res.status(200).json({ ok: true });
}
