/**
 * F25 (contract C3) · which photo a line of a printed document shows, and, when it shows none, why. Pure; no I/O: the data is
 * read by lib/pos-documents.ts.
 *
 *   catalog frame         the sold colour's photo (variant metadata `image`, else the variant's thumbnail) → the product's
 *                         thumbnail (the one copied on the order line first, then the product's) → its first image → none
 *   store frame off the   the photo taken at the store: its public URL, else (older sales) a signed link to the private key
 *   catalog
 *   the customer's frame  a signed link to the photo in the private bucket
 *
 * Every URL is absolute `https://`; a candidate that cannot give one is skipped and the next one is tried.
 */
import { productImageUrl } from "./email/order-enrich";
import { imageRefUrl, type ImageRefReason } from "./photo-url";

export type ImageSource = "catalog" | "store_photo" | "customer_photo";

/** Codes only: a reason never carries a key or a link. */
export type PhotoReason =
  | ImageRefReason
  | "no_product"
  | "no_thumbnail"
  | "catalog_lookup_failed"
  | "no_photo_key"
  | "signing_unavailable"
  | "photo_urls_not_requested";

export interface PhotoResult {
  url: string | null;
  source: ImageSource;
  /** Null when there is a URL. */
  reason: PhotoReason | null;
}

const isHttps = (url: string): boolean => url.startsWith("https://");
const filled = (v: unknown): v is string => typeof v === "string" && v.trim() !== "";

/** The first candidate that gives an https URL; else why none did. Null when there is no candidate at all. */
function firstUsable(candidates: unknown[], base: string): { url: string | null; reason: ImageRefReason | null } | null {
  let failed: ImageRefReason | null = null;
  for (const c of candidates) {
    if (!filled(c)) continue;
    const url = productImageUrl(c, 480, base);
    if (url && isHttps(url)) return { url, reason: null };
    const reason = imageRefUrl(c, base).reason ?? "bad_image_reference";
    if (reason === "asset_base_missing" || !failed) failed = reason;
  }
  return failed ? { url: null, reason: failed } : null;
}

export interface CatalogPhotoInput {
  productId: string | null;
  variantImage?: unknown;
  variantThumbnail?: unknown;
  /** The thumbnail copied on the order line when it was sold. */
  lineThumbnail?: unknown;
  productThumbnail?: unknown;
  /** The product's images, in their order. */
  productImages?: ReadonlyArray<unknown>;
  /** A catalog read failed, so «nothing found» is not certain. */
  lookupFailed?: boolean;
}

export function catalogPhoto(p: CatalogPhotoInput, base: string): PhotoResult {
  const found = firstUsable([p.variantImage, p.variantThumbnail, p.lineThumbnail, p.productThumbnail, ...(p.productImages ?? [])], base);
  if (found) return { ...found, source: "catalog" };
  return { url: null, source: "catalog", reason: p.lookupFailed ? "catalog_lookup_failed" : !p.productId ? "no_product" : "no_thumbnail" };
}

export interface TakenPhotoInput {
  source: "store_photo" | "customer_photo";
  /** The public URL (store frame only). */
  publicUrl?: unknown;
  /** The private key, only to know whether there is one; it is never returned. */
  privateKey?: unknown;
  /** The signed link to that key, null when it was not or could not be made. */
  signedUrl?: string | null;
  /** Whether signed links were asked for (prints). */
  signing: boolean;
}

/** A photo taken at the store (a store frame off the catalog, or the customer's own frame). The signed link is left untouched. */
export function takenPhoto(p: TakenPhotoInput, base: string): PhotoResult {
  const open = p.source === "store_photo" ? firstUsable([p.publicUrl], base) : null;
  if (open?.url) return { url: open.url, source: p.source, reason: null };
  if (p.signedUrl && isHttps(p.signedUrl)) return { url: p.signedUrl, source: p.source, reason: null };
  const reason: PhotoReason = filled(p.privateKey)
    ? p.signedUrl
      ? "bad_image_reference"
      : p.signing
      ? "signing_unavailable"
      : "photo_urls_not_requested"
    : open?.reason ?? "no_photo_key";
  return { url: null, source: p.source, reason };
}
