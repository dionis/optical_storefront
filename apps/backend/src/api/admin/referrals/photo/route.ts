import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http";
import type { IFileModuleService, Logger } from "@medusajs/framework/types";
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils";
import { absoluteImageUrl, promoterUploadKey } from "../../../../lib/image-url";

/**
 * POST /admin/referrals/photo (multipart field `file`) → 201 { url }
 *
 * Uploads a promoter profile photo to the public assets bucket (R2 / S3 or local)
 * via `Modules.FILE`. JPEG / PNG / WEBP up to 4 MB checked by multer in `middlewares.ts`.
 */
export async function POST(req: AuthenticatedMedusaRequest, res: MedusaResponse): Promise<void> {
  const logger = req.scope.resolve<Logger>(ContainerRegistrationKeys.LOGGER);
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
    logger.info(`[referrals] promoter photo uploaded (${file.mimetype}, ${file.size} bytes) by ${req.auth_context?.actor_id ?? "?"}`);
    res.status(201).json({ url });
  } catch (error) {
    logger.error(`[referrals] photo upload failed: ${(error as Error).message}`);
    res.status(503).json({ type: "error", reason: "upload_failed", message: "Could not store the image." });
  }
}
