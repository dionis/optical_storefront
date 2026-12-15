import { defineMiddlewares } from "@medusajs/medusa";
import type { MedusaNextFunction, MedusaRequest, MedusaResponse } from "@medusajs/framework/http";
import multer from "multer";
import { ocrRateLimit } from "./store/prescriptions/ocr/rate-limit";
import { ocrSettingsMiddlewares } from "./admin/ocr-settings/middlewares";
import { frameMediaMiddlewares } from "./admin/frame-media/middlewares";
import { orderAccessRateLimit } from "./store/order-access/rate-limit";
import { visionNotifyRateLimit } from "./vision-measure/notify/rate-limit";
import {
  adminLoginRateLimit,
  blockAdminSelfRegister,
  passwordResetRequestRateLimit,
  passwordResetUpdateRateLimit,
  securityHeaders,
} from "../lib/security";
import { sellerPublicRateLimit } from "./store/sellers/rate-limit";
import { offlineRequestRateLimit } from "./store/offline-requests/rate-limit";
import { OFFLINE_BODY_LIMIT } from "../lib/offline-request";
import {
  AFFILIATE_BODY_LIMIT,
  affiliateApplyRateLimit,
  affiliateConfigRateLimit,
  affiliateDiscountRateLimit,
  affiliateForgotRateLimit,
  affiliateLoginRateLimit,
  affiliateWebhookRateLimit,
  promoterPayoutPrefRateLimit,
  promoterStripeLinkRateLimit,
  promoterStripeStatusRateLimit,
  affiliateResetRateLimit,
  promoterPasswordRateLimit,
  promoterSelfEditRateLimit,
  referralTrackRateLimit,
} from "./store/referrals/rate-limit";
import { revokeSessionsAfterPasswordRecovery } from "../lib/session-control";
import { staffGuard } from "../lib/staff-guard";
import { jsonCompression, serverTiming, timed } from "../lib/admin-http-perf";
import { opContextMiddleware } from "../lib/operation-log-context";
import { warmTenantProfile } from "../lib/tenant-profile";
import { captureCartOrigin, storefrontOriginScope } from "../lib/storefront-origin-http";
import { webStorePrices } from "../lib/web-pricing-http";
import { panelLoginAudit, serverCounters } from "../lib/access-log";
import { telemetryCors } from "../lib/site-telemetry-http";

/**
 * Medusa ships `GET /store/orders/:id` with NO authentication — its own source
 * carries the comment "TODO: Do we want to apply some sort of authentication
 * here? My suggestion is that we do". Anyone holding the publishable key and an
 * order id gets the full order back, and ours reference `prescription_id` on
 * their line items, which is health data. We serve order tracking through
 * `/store/my-orders` (signed token, scoped to one email) instead, so this route
 * has no legitimate caller from our storefront and is closed off entirely.
 */
function blockUnauthenticatedOrderRetrieve(
  _req: MedusaRequest,
  res: MedusaResponse,
  _next: MedusaNextFunction
): void {
  res.status(404).json({
    type: "not_found",
    message: "Order not found.",
  });
}

const OCR_MAX_FILE_SIZE_BYTES = 10 * 1024 * 1024;

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: OCR_MAX_FILE_SIZE_BYTES },
  fileFilter: (_req, file, cb) => {
    // Keep in sync with ACCEPTED_IMAGE_TYPES / PDF_MEDIA_TYPE in
    // src/api/store/prescriptions/ocr/route.ts.
    //
    // HEIC/HEIF earn their place here even though sharp may not decode them:
    // it is what an iPhone hands over from the photo library, and rejecting it
    // at the door meant the request never reached the route — the storefront
    // just showed "we couldn't read it" while the prescription fields sat at
    // 0.00. The storefront now re-encodes to JPEG before uploading, so this is
    // the safety net for a browser that could not; the route reports a proper
    // reason if the decode then fails.
    const allowed = [
      "image/jpeg",
      "image/png",
      "image/webp",
      "image/gif",
      "image/heic",
      "image/heif",
      "application/pdf",
    ];
    if (allowed.includes(file.mimetype)) {
      cb(null, true);
    } else {
      cb(new UnsupportedUploadError(file.mimetype));
    }
  },
});

/** Marker so the handler below can tell a rejected type from a real crash. */
class UnsupportedUploadError extends Error {
  constructor(public readonly mimetype: string) {
    super(`Unsupported upload media type: ${mimetype}`);
    this.name = "UnsupportedUploadError";
  }
}

/**
 * Turns multer's rejections into the same coded JSON the routes return.
 *
 * Returns false when the error is not one of ours, so the caller can forward it.
 */
function respondToUploadError(
  err: unknown,
  res: MedusaResponse,
  opts: { unsupportedMessage: string; tooLargeMessage: string }
): boolean {
  if (err instanceof UnsupportedUploadError) {
    res.status(415).json({
      reason: "unsupported_media_type",
      error_code: "unsupported_media_type",
      error: opts.unsupportedMessage,
    });
    return true;
  }
  // multer tags its own failures with a `code`; LIMIT_FILE_SIZE is the only one
  // reachable here, and it is the common one on a modern phone camera.
  if (err && typeof err === "object" && (err as { code?: string }).code === "LIMIT_FILE_SIZE") {
    res.status(413).json({
      reason: "file_too_large",
      error_code: "file_too_large",
      error: opts.tooLargeMessage,
    });
    return true;
  }
  return false;
}

/**
 * Runs multer and converts its rejections into coded JSON.
 *
 * This deliberately does NOT use Express's four-argument error-handler form.
 * Medusa passes every entry in `defineMiddlewares` through `wrapHandler`, which
 * returns a three-argument function — so Express never classifies a four-arg
 * middleware as an error handler and calls it in the normal chain instead. The
 * arguments then land shifted (`err` receives the request, `next` receives
 * nothing), `next(err)` throws `TypeError: next is not a function`, and EVERY
 * request to the route dies as an opaque 500, upload or not. Calling multer
 * directly and handling its callback keeps the arity at three.
 */
function ocrUpload(
  req: MedusaRequest,
  res: MedusaResponse,
  next: MedusaNextFunction
): void {
  upload.single("file")(req as never, res as never, (err: unknown) => {
    if (!err) return next();
    if (
      respondToUploadError(err, res, {
        unsupportedMessage:
          "Unsupported media type. Send a JPEG, PNG, WEBP, GIF, HEIC or PDF.",
        tooLargeMessage: `File exceeds the ${Math.round(
          OCR_MAX_FILE_SIZE_BYTES / (1024 * 1024)
        )} MB limit.`,
      })
    ) {
      return;
    }
    next(err);
  });
}

const REVIEW_PHOTO_MAX_BYTES = 5 * 1024 * 1024;

/** Uploads for review photos: public images only, and small ones. */
const reviewPhotoUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: REVIEW_PHOTO_MAX_BYTES, files: 3 },
  fileFilter: (_req, file, cb) => {
    const allowed = ["image/jpeg", "image/png", "image/webp"];
    if (allowed.includes(file.mimetype)) cb(null, true);
    else cb(new UnsupportedUploadError(file.mimetype));
  },
});

/** Same three-argument shape as `ocrUpload`, and for the same reason. */
function reviewPhotosUpload(
  req: MedusaRequest,
  res: MedusaResponse,
  next: MedusaNextFunction
): void {
  reviewPhotoUpload.array("files", 3)(req as never, res as never, (err: unknown) => {
    if (!err) return next();
    if (
      respondToUploadError(err, res, {
        unsupportedMessage: "Review photos must be JPEG, PNG or WEBP.",
        tooLargeMessage: `Each photo must be under ${Math.round(
          REVIEW_PHOTO_MAX_BYTES / (1024 * 1024)
        )} MB.`,
      })
    ) {
      return;
    }
    next(err);
  });
}

/**
 * «Productos y precios» uploads (v2, docs/PRICE-MATRIX.md «Archivos»): a
 * brand logo or a model photo. One public image, JPEG / PNG / WEBP, ≤ 8 MB —
 * the limits live in src/api/admin/catalog/uploads/route.ts too.
 */
const CATALOG_UPLOAD_MAX_BYTES = 8 * 1024 * 1024;
const CATALOG_UPLOAD_TYPES = ["image/jpeg", "image/png", "image/webp"];
const catalogImageUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: CATALOG_UPLOAD_MAX_BYTES, files: 1 },
  fileFilter: (_req, file, cb) => {
    if (CATALOG_UPLOAD_TYPES.includes(file.mimetype)) cb(null, true);
    else cb(new UnsupportedUploadError(file.mimetype));
  },
});

/** Same three-argument shape as `ocrUpload`, and for the same reason. */
function catalogUpload(req: MedusaRequest, res: MedusaResponse, next: MedusaNextFunction): void {
  catalogImageUpload.single("file")(req as never, res as never, (err: unknown) => {
    if (!err) return next();
    if (
      respondToUploadError(err, res, {
        unsupportedMessage: "Catalogue images must be JPEG, PNG or WEBP.",
        tooLargeMessage: `The image must be under ${Math.round(CATALOG_UPLOAD_MAX_BYTES / (1024 * 1024))} MB.`,
      })
    ) {
      return;
    }
    next(err);
  });
}

const REFERRAL_PHOTO_MAX_BYTES = 4 * 1024 * 1024;
const PROMOTER_PHOTO_MAX_BYTES = 2 * 1024 * 1024;

const referralPhotoMulter = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: REFERRAL_PHOTO_MAX_BYTES, files: 1 },
  fileFilter: (_req, file, cb) => {
    if (CATALOG_UPLOAD_TYPES.includes(file.mimetype)) cb(null, true);
    else cb(new UnsupportedUploadError(file.mimetype));
  },
});

const promoterPhotoMulter = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: PROMOTER_PHOTO_MAX_BYTES, files: 1 },
  fileFilter: (_req, file, cb) => {
    if (CATALOG_UPLOAD_TYPES.includes(file.mimetype)) cb(null, true);
    else cb(new UnsupportedUploadError(file.mimetype));
  },
});

/** Three-argument multer wrapper for `/admin/referrals/photo`. */
function referralPhotoUpload(req: MedusaRequest, res: MedusaResponse, next: MedusaNextFunction): void {
  referralPhotoMulter.single("file")(req as never, res as never, (err: unknown) => {
    if (!err) return next();
    if (
      respondToUploadError(err, res, {
        unsupportedMessage: "Profile photos must be JPEG, PNG or WEBP.",
        tooLargeMessage: `The image must be under ${Math.round(REFERRAL_PHOTO_MAX_BYTES / (1024 * 1024))} MB.`,
      })
    ) {
      return;
    }
    next(err);
  });
}

/** Three-argument multer wrapper for `/store/promoter/photo`. */
function promoterPhotoUpload(req: MedusaRequest, res: MedusaResponse, next: MedusaNextFunction): void {
  promoterPhotoMulter.single("file")(req as never, res as never, (err: unknown) => {
    if (!err) return next();
    if (
      respondToUploadError(err, res, {
        unsupportedMessage: "Profile photos must be JPEG, PNG or WEBP.",
        tooLargeMessage: `The image must be under ${Math.round(PROMOTER_PHOTO_MAX_BYTES / (1024 * 1024))} MB.`,
      })
    ) {
      return;
    }
    next(err);
  });
}

/**
 * CORS for the /vision-measure proxy routes. They live OUTSIDE /store and
 * /admin on purpose (no publishable key, no session), which also means Medusa's
 * built-in CORS middleware never covers them: a storefront configured in
 * "direct mode" (VITE_MEDUSA_URL = https://api...) got its preflight answered
 * with no Access-Control-Allow-Origin and every job POST died in the browser
 * as "Failed to fetch". Allow exactly the origins STORE_CORS already trusts.
 */
const VISION_CORS_ORIGINS = new Set(
  (process.env.STORE_CORS ?? "http://localhost:3000")
    .split(",")
    .map((o) => o.trim().replace(/\/$/, ""))
    .filter(Boolean)
);

function visionMeasureCors(
  req: MedusaRequest,
  res: MedusaResponse,
  next: MedusaNextFunction
): void {
  const origin = (req.headers.origin as string | undefined)?.replace(/\/$/, "");
  if (origin && VISION_CORS_ORIGINS.has(origin)) {
    res.setHeader("Access-Control-Allow-Origin", origin);
    res.setHeader("Vary", "Origin");
    res.setHeader("Access-Control-Allow-Methods", "GET,POST,OPTIONS");
    res.setHeader("Access-Control-Allow-Headers", "Content-Type");
    res.setHeader("Access-Control-Max-Age", "86400");
  }
  if (req.method === "OPTIONS") {
    res.status(204).end();
    return;
  }
  next();
}

/**
 * Keeps the owner-edited tenant profile (name, legal name…) loaded so the
 * synchronous `tenant()` used by emails, SMS and the sheet reflects it. Fire and
 * forget: the request never waits for the database here.
 */
function tenantProfileWarm(req: MedusaRequest, _res: MedusaResponse, next: MedusaNextFunction): void {
  warmTenantProfile(req.scope);
  next();
}

export default defineMiddlewares({
  routes: [
    {
      // Security headers on every response (HSTS, nosniff, no framing…). See
      // lib/security.ts; the storefront gets its own set from vercel.json.
      matcher: "/*",
      // Security headers first (tests/security.test.ts); then the operation log's context, so every write of the
      // request carries who and from where (lib/operation-log-context.ts).
      middlewares: [securityHeaders, opContextMiddleware, tenantProfileWarm, serverCounters],
    },
    {
      // Several storefronts on one backend (lib/storefront-origin.ts): links built
      // while answering a shopper point at the storefront they came from, and the
      // cart records it so the order's emails do too.
      matcher: "/store*",
      middlewares: [storefrontOriginScope],
    },
    {
      matcher: "/store/carts*",
      method: ["POST"],
      middlewares: [captureCartOrigin],
    },
    {
      // The web shop sells at the online store's prices (lib/web-pricing.ts):
      // the catalogue's `calculated_price` leaves with that store's figure.
      matcher: "/store/products*",
      method: ["GET"],
      middlewares: [webStorePrices],
    },
    {
      // Role gate for every admin route, Medusa's own included: owner and
      // superadmin pass, other roles only reach their allowlist. See
      // lib/staff-guard.ts.
      matcher: "/admin*",
      // T20: Server-Timing and gzip/brotli for JSON (lib/admin-http-perf.ts); the guard shows up as its own segment.
      middlewares: [serverTiming, jsonCompression, timed("guard", staffGuard)],
    },
    {
      // Admin login: Medusa has no throttle of its own. Per IP and per email.
      matcher: "/auth/user/emailpass",
      method: ["POST"],
      // F20: the access log first, so it also sees the limiter's 429 (lib/access-log.ts; never in the way of the sign-in).
      middlewares: [panelLoginAudit, adminLoginRateLimit],
    },
    {
      // Nobody self-registers an admin identity here (admins are created with
      // the CLI). 404 unless ADMIN_SELF_REGISTER=1.
      matcher: "/auth/user/emailpass/register",
      method: ["POST"],
      middlewares: [blockAdminSelfRegister],
    },
    {
      // "Forgot my password" (HU-03): each call mails a link, so per IP and per
      // identifier. The subscriber in subscribers/auth-password-reset.ts sends.
      matcher: "/auth/user/emailpass/reset-password",
      method: ["POST"],
      middlewares: [passwordResetRequestRateLimit],
    },
    {
      // Consumes the single-use reset token. Per IP. On success the person's
      // previous sessions are signed out (lib/session-control.ts).
      matcher: "/auth/user/emailpass/update",
      method: ["POST"],
      middlewares: [passwordResetUpdateRateLimit, revokeSessionsAfterPasswordRecovery],
    },
    {
      // CORS for every vision-measure route (see visionMeasureCors above) —
      // health, providers, models, job, job/:id, image-proxy, result, …
      matcher: "/vision-measure*",
      middlewares: [visionMeasureCors],
    },
    {
      // Two photos travel here as base64 data URLs (JSON, not multipart) — the
      // client caps each at 1568px/JPEG q0.9, but that still runs well past
      // Medusa's default JSON body limit for a single request.
      matcher: "/vision-measure",
      method: ["POST"],
      bodyParser: { sizeLimit: "10mb" },
    },
    {
      // The async job route carries the same two base64 photos as the sync route,
      // so it needs the same raised JSON body limit.
      matcher: "/vision-measure/job",
      method: ["POST"],
      bodyParser: { sizeLimit: "10mb" },
    },
    {
      // Persisting a finished try-on carries the frontal render as a base64
      // `data:` URL (JSON), which runs past Medusa's default body limit.
      matcher: "/vision-measure/result",
      method: ["POST"],
      bodyParser: { sizeLimit: "10mb" },
    },
    {
      // Called BY vision-measure (see that folder's notify/route.ts), never by the
      // browser. Unauthenticated by design, so the rate limit is the backstop against
      // it turning into a spam relay on top of the shared-secret check inside the route.
      matcher: "/vision-measure/notify",
      method: ["POST"],
      middlewares: [visionNotifyRateLimit],
    },
    {
      // The owner's exported price list: one entry per model plus the lens
      // matrix, past Medusa's default JSON body limit on a full catalog.
      matcher: "/admin/store-pricing/import",
      method: ["POST"],
      bodyParser: { sizeLimit: "2mb" },
    },
    {
      // A brand logo (≤ 300 KB) travels as a base64 `data:` URL; the route
      // checks the decoded size, this only lets the encoded body in.
      matcher: "/admin/tenant/brand/logo",
      method: ["POST"],
      bodyParser: { sizeLimit: "1mb" },
    },
    {
      // «Productos y precios» → Importar: the whole Excel book (every model,
      // lens cell and treatment, price and discount per store) as JSON rows.
      matcher: "/admin/pricing/matrix/import",
      method: ["POST"],
      bodyParser: { sizeLimit: "5mb" },
    },
    {
      // A point-of-sale sale carries the photo of each frame the customer
      // brought as a base64 `data:` URL.
      matcher: "/admin/pos/sales",
      method: ["POST"],
      bodyParser: { sizeLimit: "10mb" },
    },
    {
      // The photo of a store frame off the catalog added after the sale (lib/store-frame-photo.ts).
      matcher: "/admin/pos/sales/:id/store-frame-photo",
      method: ["POST"],
      bodyParser: { sizeLimit: "9mb" },
    },
    {
      // The photo of the patient wearing the frame (lib/pos-wearing-photo.ts),
      // a base64 `data:` URL of at most 6 MB decoded.
      matcher: "/admin/pos/sales/:id/wearing-photo",
      method: ["POST"],
      bodyParser: { sizeLimit: "9mb" },
    },
    {
      // The prescription write can carry the AI try-on render as a base64 `data:`
      // URL (JSON, not multipart), which runs past Medusa's default JSON body
      // limit. Exact path — the /ocr and /validate subroutes are separate entries.
      matcher: "/store/prescriptions",
      method: ["POST"],
      bodyParser: { sizeLimit: "8mb" },
    },
    {
      // A frame-only line (no prescription) carries the try-on render itself, as
      // the same base64 `data:` URL the prescription write accepts.
      matcher: "/store/carts/:id/configured-line",
      method: ["POST"],
      bodyParser: { sizeLimit: "8mb" },
    },
    {
      matcher: "/store/prescriptions/ocr",
      method: ["POST"],
      // Rate limit runs before multer so a flood is rejected without buffering
      // 10 MB per request into memory first. `ocrUpload` runs multer and owns
      // its error reporting — see the note on its definition.
      middlewares: [ocrRateLimit, ocrUpload],
    },
    {
      // The same reader at the counter (point of sale), with the panel session.
      matcher: "/admin/pos/prescriptions/ocr",
      method: ["POST"],
      middlewares: [ocrRateLimit, ocrUpload],
    },
    {
      // Review photos are ordinary public images — a much tighter allowlist
      // than the prescription upload, since there is no camera-format problem
      // to accommodate here and these are served to every visitor.
      matcher: "/store/product-review-photos",
      method: ["POST"],
      middlewares: [reviewPhotosUpload],
    },
    {
      // Brand logos and model photos from «Productos y precios» (multipart, one
      // image). The staff guard on /admin* runs first: restricted roles never
      // reach multer.
      matcher: "/admin/catalog/uploads",
      method: ["POST"],
      middlewares: [catalogUpload],
    },
    {
      matcher: "/store/orders/:id",
      method: ["GET"],
      middlewares: [blockUnauthenticatedOrderRetrieve],
    },
    {
      // Magic-link requests are the one unauthenticated write in this feature:
      // rate limited so the endpoint can't be used to blast mail at an address.
      matcher: "/store/order-access/request",
      method: ["POST"],
      middlewares: [orderAccessRateLimit],
    },
    {
      matcher: "/store/order-support",
      method: ["POST"],
      middlewares: [orderAccessRateLimit],
    },
    {
      // Requests left while the server was unreachable (T14b): an anonymous write
      // (publishable key only), per-IP limit and a 64 kB body ceiling (≤ 20 items).
      matcher: "/store/offline-requests",
      method: ["POST"],
      bodyParser: { sizeLimit: OFFLINE_BODY_LIMIT },
      middlewares: [offlineRequestRateLimit],
    },
    {
      // Self-cancellation moves money and sends mail. The session token already
      // gates it, but the same per-IP ceiling keeps a leaked token from being
      // used to hammer the payment provider with refund calls.
      matcher: "/store/my-orders/:id/cancel",
      method: ["POST"],
      middlewares: [orderAccessRateLimit],
    },
    {
      // Public seller routes: the referral-code lookup is an enumeration target
      // and the dashboard token a brute-force one. Same publishable-key gate as
      // every /store route, plus a per-IP ceiling (see store/sellers/rate-limit).
      matcher: "/store/sellers/resolve",
      method: ["GET"],
      middlewares: [sellerPublicRateLimit],
    },
    {
      matcher: "/store/seller-dashboard",
      method: ["GET"],
      middlewares: [sellerPublicRateLimit],
    },
    {
      matcher: "/store/referrals/track",
      method: ["POST"],
      middlewares: [referralTrackRateLimit],
    },
    {
      matcher: "/store/promoter/profile",
      method: ["PATCH"],
      middlewares: [promoterSelfEditRateLimit],
    },
    {
      matcher: "/store/promoter/photo",
      method: ["POST"],
      middlewares: [promoterSelfEditRateLimit, promoterPhotoUpload],
    },
    {
      matcher: "/admin/referrals/photo",
      method: ["POST"],
      middlewares: [referralPhotoUpload],
    },
    // F18 · public affiliate routes: tiny JSON bodies, per-IP (and per-email) limits.
    { matcher: "/store/affiliates/config", method: ["GET"], middlewares: [affiliateConfigRateLimit] },
    { matcher: "/store/affiliates/apply", method: ["POST"], bodyParser: { sizeLimit: AFFILIATE_BODY_LIMIT }, middlewares: [affiliateApplyRateLimit] },
    { matcher: "/store/affiliates/login", method: ["POST"], bodyParser: { sizeLimit: AFFILIATE_BODY_LIMIT }, middlewares: [affiliateLoginRateLimit] },
    { matcher: "/store/affiliates/password/forgot", method: ["POST"], bodyParser: { sizeLimit: AFFILIATE_BODY_LIMIT }, middlewares: [affiliateForgotRateLimit] },
    { matcher: "/store/affiliates/password/reset", method: ["POST"], bodyParser: { sizeLimit: AFFILIATE_BODY_LIMIT }, middlewares: [affiliateResetRateLimit] },
    { matcher: "/store/affiliates/discount", method: ["POST"], bodyParser: { sizeLimit: AFFILIATE_BODY_LIMIT }, middlewares: [affiliateDiscountRateLimit] },
    { matcher: "/store/promoter/password", method: ["POST"], bodyParser: { sizeLimit: AFFILIATE_BODY_LIMIT }, middlewares: [promoterPasswordRateLimit] },
    // F19 · Stripe Connect for affiliates: limits on the panel routes; the webhook keeps its RAW body (the signature is over the exact bytes).
    { matcher: "/store/promoter/stripe/connect", method: ["POST"], middlewares: [promoterStripeLinkRateLimit] },
    { matcher: "/store/promoter/stripe/dashboard", method: ["POST"], middlewares: [promoterStripeLinkRateLimit] },
    { matcher: "/store/promoter/stripe/status", method: ["GET"], middlewares: [promoterStripeStatusRateLimit] },
    { matcher: "/store/promoter/payout-pref", method: ["PATCH"], bodyParser: { sizeLimit: AFFILIATE_BODY_LIMIT }, middlewares: [promoterPayoutPrefRateLimit] },
    { matcher: "/hooks/affiliates/stripe", method: ["POST"], bodyParser: { preserveRawBody: true, sizeLimit: "1mb" }, middlewares: [affiliateWebhookRateLimit] },
    {
      // F20 · the anonymous beacon of the tenant's public sites. CORS for those origins only; the route reads its own
      // body (≤ 2 kB, JSON or text/plain) because sendBeacon sends text/plain, which Medusa's JSON parser skips.
      matcher: "/telemetry*",
      middlewares: [telemetryCors],
    },
    { matcher: "/telemetry/collect", method: ["POST"], bodyParser: false },
    ...ocrSettingsMiddlewares,
    ...frameMediaMiddlewares,
  ],
});
