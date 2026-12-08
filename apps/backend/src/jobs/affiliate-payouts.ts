/**
 * F19 · Scheduled job: the daily run of the automatic affiliate payouts (Stripe Connect).
 *
 * Wakes every hour (the server clock is not the store's) and acts only in the store's 03:xx hour (America/Chicago by default): settle
 * what a crashed run left `processing`, retry earlier failures (at most 3 tries each), then plan and pay what is due today. It does
 * NOTHING — touches no data, calls no Stripe — while the owner's `auto_payouts_enabled` is off or Stripe is not configured.
 * Idempotent: running it twice in a day pays nobody twice (one payout per affiliate and cycle, one idempotency key per payout).
 */
import type { MedusaContainer } from "@medusajs/framework/types";
import { ContainerRegistrationKeys } from "@medusajs/framework/utils";
import type { Logger } from "@medusajs/framework/types";
import { localParts } from "../lib/alerts";
import { runPayouts } from "../lib/affiliate-payout-data";
import { tenant } from "../lib/tenant";

/** The store's local hour in which the daily run happens. */
export const PAYOUT_RUN_HOUR = 3;

export default async function affiliatePayoutsJob(container: MedusaContainer) {
  if (localParts(new Date(), tenant().timezone).hour !== PAYOUT_RUN_HOUR) return;
  const logger = container.resolve<Logger>(ContainerRegistrationKeys.LOGGER);
  try {
    const s = await runPayouts(container, { trigger: "auto", actorId: null, mode: "scheduled", retryFailed: true });
    if (s.status === "ok") logger.info(`[affiliate-payouts] ${s.today}: paid ${s.paid} (${s.paid_cents} cents), failed ${s.failed}, processing ${s.processing}, skipped ${s.skipped_count}`);
    else if (s.status === "error") logger.error(`[affiliate-payouts] ${s.today}: run stopped (${s.error})`);
  } catch (e) {
    logger.error(`[affiliate-payouts] job failed: ${(e as Error).message}`);
  }
}

export const config = {
  name: "affiliate-payouts",
  // Minute 17 of every hour; the function itself acts only in the store's local hour PAYOUT_RUN_HOUR.
  schedule: "17 * * * *",
};
