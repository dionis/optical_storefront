import type { MedusaContainer } from "@medusajs/framework/types";
import { failureTextAffiliate, loadTerminalIds, planSellerOf, planSettingsOf, todayLocal } from "./affiliate-payout-data";
import { nextPayoutOf, payableOf, type FactOrder, type NextPayout, type PayoutLite, type PayoutPref } from "./affiliate-payout-run";
import { getAffiliateSettings } from "./affiliates";
import type { ReferralPayoutRow } from "./referral-payouts";
import { saleCommission, type DashboardOrder, type Seller } from "./sellers";

/**
 * F19 · What the affiliate's own panel adds (`GET /store/seller-dashboard`, promoters only): how she chose to be paid, where her Stripe
 * connection stands, what is available to collect today and when the next payout comes. Every figure comes from the same arithmetic the
 * engine pays with (`payableOf`), so the panel never promises an amount the run would not make.
 */

export interface PromoterPayoutsBlock {
  payout_pref: PayoutPref;
  /** True when she never chose one (monthly, day 1 applies). */
  payout_pref_default: boolean;
  stripe: { status: "not_started" | "pending" | "complete"; payouts_enabled: boolean; bank_payout_failed: boolean };
  /** Cents payable today (purchases past the hold, not refunded, minus what was already paid); `null` when it could not be worked out. */
  available_cents: number | null;
  available: number | null;
  /** Commission still inside the return-guarantee wait, and the day the first of it is released. */
  on_hold_cents: number | null;
  on_hold: number | null;
  hold_days: number;
  min_cents: number;
  next_payout: NextPayout;
}

/** How the affiliate-facing payout rows look: status, a gentle reason, who started it. Never an id of Stripe's. */
export function payoutRowView(p: ReferralPayoutRow, locale: "es" | "en" = "es") {
  return {
    id: p.id,
    amount: p.amount,
    amount_cents: p.amount_cents,
    currency_code: p.currency_code,
    method: p.method,
    provider: p.provider,
    status: p.status,
    failure_reason: p.status === "failed" ? p.failure_reason : null,
    failure_message: p.status === "failed" ? failureTextAffiliate(p.failure_reason, locale) : null,
    trigger: p.trigger,
    reference: p.reference,
    period_from: p.period_from,
    period_to: p.period_to,
    paid_at: p.paid_at,
    created_at: p.created_at,
  };
}

/** The payouts block of her panel. Pure given its inputs except for the order-state read (`terminalOf`). */
export async function promoterPayoutsBlock(
  container: MedusaContainer,
  input: { seller: Seller; orders: readonly DashboardOrder[]; payouts: readonly ReferralPayoutRow[]; terminalOf?: (ids: string[]) => Promise<Set<string>>; now?: Date }
): Promise<PromoterPayoutsBlock> {
  const settings = await getAffiliateSettings(container);
  const today = todayLocal(input.now);
  const planSeller = planSellerOf({ id: input.seller.id, name: input.seller.name, code: input.seller.code, status: input.seller.status, active: input.seller.active, payout_pref: input.seller.payout_pref, payout_account: input.seller.payout_account_masked });
  const masked = input.seller.payout_account_masked;
  const base = {
    payout_pref: planSeller.pref,
    payout_pref_default: !input.seller.payout_pref,
    stripe: {
      status: masked?.method === "stripe_connect" ? masked.stripe_onboarding_status ?? "not_started" : ("not_started" as const),
      payouts_enabled: masked?.method === "stripe_connect" && masked.payouts_enabled === true,
      bank_payout_failed: masked?.bank_payout_failed === true,
    },
    hold_days: settings.payout_hold_days,
    min_cents: settings.payout_min_cents,
  };
  const lites: PayoutLite[] = input.payouts.map((p) => ({ id: p.id, status: p.status, amount_cents: p.amount_cents, cycle: p.cycle, orders_snapshot: p.orders_snapshot }));
  try {
    const commissions = input.orders.map((o) => ({ o, cents: Math.round(saleCommission(o, input.seller.commission_pct) * 100) }));
    const covered = new Set(lites.flatMap((p) => (p.orders_snapshot ?? []).map((e) => e.order_id)));
    const old = (date: string) => (Date.parse(`${today}T00:00:00Z`) - Date.parse(`${date}T00:00:00Z`)) / 86_400_000 > settings.payout_hold_days;
    const need = commissions.filter((c) => c.cents > 0 && (covered.has(c.o.id) || old(c.o.sold_date_local))).map((c) => c.o.id);
    const terminal = await (input.terminalOf ?? ((ids: string[]) => loadTerminalIds(container, ids)))(need);
    const facts: FactOrder[] = commissions.map((c) => ({ order_id: c.o.id, date: c.o.sold_date_local, commission_cents: c.cents, terminal: terminal.has(c.o.id) }));
    const pb = payableOf({ orders: facts, payouts: lites, today, hold_days: settings.payout_hold_days });
    const lastCycle = lites.filter((p) => p.cycle).map((p) => String(p.cycle)).sort().reverse()[0] ?? null;
    return {
      ...base,
      available_cents: pb.available_cents,
      available: pb.available_cents / 100,
      on_hold_cents: pb.on_hold_cents,
      on_hold: pb.on_hold_cents / 100,
      next_payout: nextPayoutOf({ seller: planSeller, payable: pb, settings: planSettingsOf(settings), today, auto_enabled: settings.auto_payouts_enabled, lastCycle }),
    };
  } catch {
    // The order states could not be read: say so rather than show a figure that might be wrong.
    return { ...base, available_cents: null, available: null, on_hold_cents: null, on_hold: null, next_payout: { date: null, reason: "unavailable" } };
  }
}
