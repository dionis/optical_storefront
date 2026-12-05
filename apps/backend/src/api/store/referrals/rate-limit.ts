import { createRateLimit } from "../../../lib/rate-limit";

export const referralTrackRateLimit = createRateLimit({
  name: "referral-track",
  windowMs: 15 * 60 * 1000,
  max: 120,
  maxEnv: "REFERRAL_TRACK_RATE_LIMIT",
});

export const promoterSelfEditRateLimit = createRateLimit({
  name: "promoter-self-edit",
  windowMs: 15 * 60 * 1000,
  max: 30,
  maxEnv: "PROMOTER_SELF_EDIT_RATE_LIMIT",
});
