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
  /** F19 · automatic payouts: tries so far, the cycle it pays (`2026-12`, `2026-W50`, `thr:2026-12-07`, `man:…`), who started it, and when it failed. */
  attempts: model.number().default(0),
  cycle: model.text().nullable(),
  trigger: model.text().nullable(),
  failed_at: model.dateTime().nullable(),
  /** The bank refused the deposit AFTER the transfer reached her Stripe account (webhook `payout.failed`). The transfer stays `paid`. */
  bank_failed_at: model.dateTime().nullable(),
  /** The purchases this payout covers: [{ order_id, date, commission_cents, covered_cents }]; Σ covered_cents = amount_cents. */
  orders_snapshot: model.json().nullable(),
});
