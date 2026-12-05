import { model } from "@medusajs/framework/utils";

/**
 * A commission payout sent (or queued for Stripe Connect / PayPal Payouts) to
 * an online referral promoter.
 */
export const ReferralPayout = model.define("referral_payout", {
  id: model.id({ prefix: "rpay" }).primaryKey(),
  seller_id: model.text(),
  amount_cents: model.number(),
  currency_code: model.text().default("usd"),
  method: model.text(),
  provider: model.text().default("manual"),
  provider_payout_id: model.text().nullable(),
  provider_batch_id: model.text().nullable(),
  status: model.text().default("paid"),
  failure_reason: model.text().nullable(),
  idempotency_key: model.text().nullable(),
  account_snapshot: model.json().nullable(),
  reference: model.text().nullable(),
  period_from: model.text().nullable(),
  period_to: model.text().nullable(),
  notes: model.text().nullable(),
  paid_at: model.dateTime().nullable(),
  created_by_user_id: model.text().nullable(),
});
