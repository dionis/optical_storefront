import { createRateLimit } from "../../../lib/rate-limit";

/**
 * POST /store/offline-requests is an unauthenticated write beyond the
 * publishable key, retried by every browser holding an outbox (on load, when it
 * comes back online, every 60 s). Per IP, shared with nobody else. The ceiling
 * is generous on purpose: a shopper behind a shared connection with a few
 * pending requests must still get through once the server is back, and a 429
 * only delays them (the browser keeps the request and tries again).
 */
export const offlineRequestRateLimit = createRateLimit({
  name: "offline-request",
  windowMs: 15 * 60 * 1000,
  max: 60,
  maxEnv: "OFFLINE_REQUEST_RATE_LIMIT",
  message: "Too many requests. Try again later.",
});
