import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http";
import type { IFileModuleService, Logger } from "@medusajs/framework/types";
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils";
import { recordAudit } from "../../../../lib/audit";
import { absoluteImageUrl, promoterUploadKey } from "../../../../lib/image-url";
import { findRawSellerById, projectSeller, sellerService, verifySellerToken } from "../../../../lib/sellers";

/**
 * POST /store/promoter/photo?token=T (multipart field `file`) → 200 { url, seller }
 *
 * Self-service profile photo upload for an active online promoter.
 * Rate-limited and capped at 2 MB (JPEG / PNG / WEBP) by multer in `middlewares.ts`.
 */
export async function POST(req: MedusaRequest, res: MedusaResponse): Promise<void> {
  const logger = req.scope.resolve<Logger>(ContainerRegistrationKeys.LOGGER);
  const query = req.query as Record<string, string | undefined>;
  const token = query.token || (typeof req.headers["x-promoter-token"] === "string" ? req.headers["x-promoter-token"] : "");

  const payload = verifySellerToken(token);
  const raw = payload ? await findRawSellerById(req.scope, payload.sid) : null;
  if (!payload || !raw || raw["active"] === false || Number(raw["token_version"] ?? 1) !== payload.v) {
    res.status(401).json({ type: "unauthorized", reason: "bad_token", message: "Invalid or revoked promoter link." });
    return;
  }
  if (raw["kind"] !== "promoter" || raw["allow_self_edit"] === false) {
    res.status(403).json({ type: "not_allowed", reason: "self_edit_disabled", message: "Self-editing is disabled for this promoter." });
    return;
  }

  const file = (req as unknown as { file?: Express.Multer.File }).file;
  if (!file || !file.buffer?.length) {
    res.status(400).json({ type: "invalid_data", reason: "file_required", message: "Send one image in the `file` field." });
    return;
  }

  try {
    const files = req.scope.resolve<IFileModuleService>(Modules.FILE);
    const [stored] = await files.createFiles([
      {
        filename: promoterUploadKey(file.originalname),
        mimeType: file.mimetype,
        content: file.buffer.toString("base64"),
        access: "public" as const,
      },
    ]);
    const url = absoluteImageUrl(stored?.url ?? null);
    if (!url) throw new Error("the file module returned no url");

    const [updated] = (await sellerService(req.scope).updateSellers([{ id: payload.sid, photo_url: url }])) as unknown as Record<
      string,
      unknown
    >[];
    await recordAudit(req.scope, {
      actorId: null,
      action: "promoter.self_update",
      entity: "seller",
      entityId: payload.sid,
      after: { fields: ["photo_url"] },
    });

    res.json({ url, seller: projectSeller(updated ?? { ...raw, photo_url: url }) });
  } catch (error) {
    logger.error(`[promoter] photo upload ${payload.sid} failed: ${(error as Error).message}`);
    res.status(503).json({ type: "error", reason: "upload_failed", message: "Could not store the image." });
  }
}
