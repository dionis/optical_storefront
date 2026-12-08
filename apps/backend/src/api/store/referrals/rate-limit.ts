import type { MedusaRequest } from "@medusajs/framework/http";
import { normalizeEmail } from "../../../lib/affiliate-core";
import { clientIp } from "../../../lib/client-ip";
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

// ── F18 · public affiliate routes (/store/affiliates/*, /store/promoter/password) ──

/** Keys a request is metered against: its IP and, when the body carries one, its email (so rotating IPs does not help against one account). */
export function affiliateKeys(name: string) {
  return (req: MedusaRequest): string[] => {
    const keys = [`${name}:ip:${clientIp(req)}`];
    const email = normalizeEmail((req.body as { email?: unknown } | undefined)?.email);
    if (email && email.length <= 254) keys.push(`${name}:email:${email}`);
    return keys;
  };
}

const HOUR = 60 * 60 * 1000;

export const affiliateConfigRateLimit = createRateLimit({ name: "affiliate-config", windowMs: 15 * 60 * 1000, max: 120, maxEnv: "AFFILIATE_CONFIG_RATE_LIMIT" });

/** Applications: a handful per IP per hour, and only a few per email (nobody applies four times). */
export const affiliateApplyRateLimit = createRateLimit({
  name: "affiliate-apply",
  windowMs: HOUR,
  max: 8,
  maxEnv: "AFFILIATE_APPLY_RATE_LIMIT",
  keys: affiliateKeys("apply"),
});

/** Login: per IP, and per email (on top of the account lockout). */
export const affiliateLoginRateLimit = createRateLimit({
  name: "affiliate-login",
  windowMs: 15 * 60 * 1000,
  max: 20,
  maxEnv: "AFFILIATE_LOGIN_RATE_LIMIT",
  keys: affiliateKeys("login"),
});

/** Recovery requests send mail: few per IP and per email per hour. */
export const affiliateForgotRateLimit = createRateLimit({
  name: "affiliate-forgot",
  windowMs: HOUR,
  max: 6,
  maxEnv: "AFFILIATE_FORGOT_RATE_LIMIT",
  keys: affiliateKeys("forgot"),
});

export const affiliateResetRateLimit = createRateLimit({ name: "affiliate-reset", windowMs: HOUR, max: 20, maxEnv: "AFFILIATE_RESET_RATE_LIMIT", keys: affiliateKeys("reset") });

export const affiliateDiscountRateLimit = createRateLimit({ name: "affiliate-discount", windowMs: 15 * 60 * 1000, max: 120, maxEnv: "AFFILIATE_DISCOUNT_RATE_LIMIT" });

/** Setting/changing the panel password: guesses at `current` are metered per IP. */
export const promoterPasswordRateLimit = createRateLimit({ name: "promoter-password", windowMs: 15 * 60 * 1000, max: 10, maxEnv: "PROMOTER_PASSWORD_RATE_LIMIT" });

/** Public bodies are tiny JSON: 8 kB leaves room for a payout account and a note. */
export const AFFILIATE_BODY_LIMIT = "8kb";

// ── F19 · Stripe Connect (/store/promoter/stripe/*, /store/promoter/payout-pref, the webhook) ──

/** Starting the onboarding or opening her Stripe dashboard creates links at Stripe: a few per IP per quarter hour. */
export const promoterStripeLinkRateLimit = createRateLimit({ name: "promoter-stripe-link", windowMs: 15 * 60 * 1000, max: 10, maxEnv: "PROMOTER_STRIPE_LINK_RATE_LIMIT" });

/** Reading her status asks Stripe once per call (the panel polls it when she returns from Stripe): more room, still bounded. */
export const promoterStripeStatusRateLimit = createRateLimit({ name: "promoter-stripe-status", windowMs: 15 * 60 * 1000, max: 60, maxEnv: "PROMOTER_STRIPE_STATUS_RATE_LIMIT" });

export const promoterPayoutPrefRateLimit = createRateLimit({ name: "promoter-payout-pref", windowMs: 15 * 60 * 1000, max: 30, maxEnv: "PROMOTER_PAYOUT_PREF_RATE_LIMIT" });

/** The webhook is called by Stripe from many addresses and in bursts: a generous ceiling that only stops a flood of forged requests. */
export const affiliateWebhookRateLimit = createRateLimit({ name: "affiliate-webhook", windowMs: 5 * 60 * 1000, max: 1200, maxEnv: "AFFILIATE_WEBHOOK_RATE_LIMIT" });
