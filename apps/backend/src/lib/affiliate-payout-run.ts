import { classifyStripeError, isIndeterminateError, type AffiliateStripe, type FailureReason } from "./affiliate-stripe";

/**
 * F19 · The payout engine. Pure where it can be (the dates, what is payable, who is paid how much, which purchases that amount
 * covers) and, where money moves (`executeRun`), written against two small interfaces — `PayoutStore` (the rows) and `AffiliateStripe`
 * (the transfer) — so the tests drive it with an in-memory store and a fake Stripe and nothing here knows about a network.
 *
 * Money is always integer CENTS. The amount is computed here from the sales; no caller supplies one.
 *
 * Idempotency: one payout per (seller, cycle). Its key `afp:<seller_id>:<cycle>` is both the `Idempotency-Key` sent to Stripe and the
 * row's `idempotency_key` (unique index). A run that dies between creating the row and hearing from Stripe leaves it `processing`;
 * the next run repeats the call with the SAME key and Stripe answers with the same transfer. A retry after a definite failure uses
 * a new key (`…:r<attempts>`) because Stripe keeps the first answer, errors included, under a key for 24 hours.
 */

// ── Preference ───────────────────────────────────────────────────────────────

export type PayoutPref =
  | { schedule: "monthly"; day: number }
  | { schedule: "weekly"; weekday: number }
  | { schedule: "threshold"; threshold_cents: number };

export const DEFAULT_PAYOUT_PREF: PayoutPref = { schedule: "monthly", day: 1 };

export type PrefReason = "pref_invalid" | "schedule_invalid" | "day_invalid" | "weekday_invalid" | "threshold_invalid";

const isInt = (v: unknown): v is number => typeof v === "number" && Number.isInteger(v);
const toInt = (v: unknown): number | null => {
  if (typeof v === "number") return Number.isInteger(v) ? v : null;
  if (typeof v === "string" && /^\d{1,9}$/.test(v.trim())) return Number(v.trim());
  return null;
};

/**
 * Validates what the affiliate chose. `monthly` needs a day 1–28 (29–31 do not exist every month), `weekly` a weekday 1–7 (Monday = 1),
 * `threshold` an amount in cents between the owner's minimum per payout and his ceiling per payout. Extra fields are dropped. Pure.
 */
export function parsePayoutPref(raw: unknown, limits: { min_cents: number; max_per_payout_cents: number }): { ok: true; pref: PayoutPref } | { ok: false; reason: PrefReason } {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return { ok: false, reason: "pref_invalid" };
  const r = raw as Record<string, unknown>;
  if (r["schedule"] === "monthly") {
    const day = toInt(r["day"]);
    if (day === null || day < 1 || day > 28) return { ok: false, reason: "day_invalid" };
    return { ok: true, pref: { schedule: "monthly", day } };
  }
  if (r["schedule"] === "weekly") {
    const weekday = toInt(r["weekday"]);
    if (weekday === null || weekday < 1 || weekday > 7) return { ok: false, reason: "weekday_invalid" };
    return { ok: true, pref: { schedule: "weekly", weekday } };
  }
  if (r["schedule"] === "threshold") {
    const t = toInt(r["threshold_cents"]);
    if (t === null || t < limits.min_cents || t > limits.max_per_payout_cents) return { ok: false, reason: "threshold_invalid" };
    return { ok: true, pref: { schedule: "threshold", threshold_cents: t } };
  }
  return { ok: false, reason: "schedule_invalid" };
}

/** The stored preference as the engine reads it: anything unreadable means the default (monthly, day 1), never a failure. Pure. */
export function storedPayoutPref(raw: unknown): PayoutPref {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return { ...DEFAULT_PAYOUT_PREF };
  const r = raw as Record<string, unknown>;
  if (r["schedule"] === "weekly" && isInt(r["weekday"]) && r["weekday"] >= 1 && r["weekday"] <= 7) return { schedule: "weekly", weekday: r["weekday"] };
  if (r["schedule"] === "threshold" && isInt(r["threshold_cents"]) && r["threshold_cents"] > 0) return { schedule: "threshold", threshold_cents: r["threshold_cents"] };
  if (r["schedule"] === "monthly" && isInt(r["day"]) && r["day"] >= 1 && r["day"] <= 28) return { schedule: "monthly", day: r["day"] };
  return { ...DEFAULT_PAYOUT_PREF };
}

// ── Dates (store local days, `YYYY-MM-DD`) ───────────────────────────────────

const dayMs = 86_400_000;
const utc = (ymd: string): number => Date.UTC(Number(ymd.slice(0, 4)), Number(ymd.slice(5, 7)) - 1, Number(ymd.slice(8, 10)));
export const addDays = (ymd: string, n: number): string => new Date(utc(ymd) + n * dayMs).toISOString().slice(0, 10);
/** Whole days from `a` to `b` (positive when `b` is later). */
export const daysBetween = (a: string, b: string): number => Math.round((utc(b) - utc(a)) / dayMs);
/** 1 = Monday … 7 = Sunday. */
export const isoWeekday = (ymd: string): number => ((new Date(utc(ymd)).getUTCDay() + 6) % 7) + 1;

/** ISO 8601 week key `YYYY-Www` (the year is the ISO year: 2025-12-29 belongs to 2026-W01). */
export function isoWeekKey(ymd: string): string {
  const d = new Date(utc(ymd));
  const dow = (d.getUTCDay() + 6) % 7; // Monday = 0
  d.setUTCDate(d.getUTCDate() - dow + 3); // the Thursday of this week decides the year
  const isoYear = d.getUTCFullYear();
  const jan4 = new Date(Date.UTC(isoYear, 0, 4));
  const week = 1 + Math.round(((d.getTime() - jan4.getTime()) / dayMs - 3 + ((jan4.getUTCDay() + 6) % 7)) / 7);
  return `${isoYear}-W${String(week).padStart(2, "0")}`;
}

// ── What is payable ──────────────────────────────────────────────────────────

/** One web purchase attributed to an affiliate, as the engine reads it. `commission_cents` is what it earned (rounded per line). */
export interface FactOrder {
  order_id: string;
  /** Local day of the sale. */
  date: string;
  commission_cents: number;
  /** Canceled or refunded: earns nothing (and, if already paid, is clawed back from the next payout). */
  terminal: boolean;
}

export interface PayoutLite {
  id?: string;
  status: string;
  amount_cents: number;
  cycle?: string | null;
  orders_snapshot?: ReadonlyArray<{ order_id: string; commission_cents?: number; covered_cents?: number }> | null;
}

/** Statuses that hold money out of the balance: sent, being sent, or promised. `failed` and `voided` do not. */
export const RESERVING_STATUSES: ReadonlySet<string> = new Set(["paid", "processing", "pending"]);

export interface Payable {
  /** Commission of the purchases past the hold, not canceled or refunded. */
  eligible_cents: number;
  /** What the payouts already sent or in flight (manual ones too) took from it. */
  reserved_cents: number;
  /** What can be paid now: eligible − reserved, never below 0. A refund after a payout leaves the balance short, so the next ones start from the shortfall. */
  available_cents: number;
  /** Commission of the purchases still inside the hold (not yet payable). */
  on_hold_cents: number;
  /** The first day any held purchase becomes payable; null when nothing is held. */
  next_release: string | null;
  /** Commission already PAID on purchases that were refunded/canceled afterwards (informational: it is already netted inside `available_cents`). */
  clawback_cents: number;
}

const pos = (n: unknown): number => Math.max(0, Math.round(Number(n) || 0));

/**
 * What is payable today. A purchase is payable when it is MORE than `hold_days` old (the return-guarantee window) and not canceled or
 * refunded. The money already out (paid / processing / pending payouts, manual or Stripe) is subtracted. Integer cents. Pure.
 */
export function payableOf(input: { orders: readonly FactOrder[]; payouts: readonly PayoutLite[]; today: string; hold_days: number }): Payable {
  const hold = Math.max(0, Math.round(input.hold_days));
  let eligible = 0;
  let onHold = 0;
  let nextRelease: string | null = null;
  const terminal = new Set<string>();
  for (const o of input.orders) {
    const cents = pos(o.commission_cents);
    if (o.terminal) {
      terminal.add(o.order_id);
      continue;
    }
    if (!cents) continue;
    if (daysBetween(o.date, input.today) > hold) eligible += cents;
    else {
      onHold += cents;
      const release = addDays(o.date, hold + 1);
      if (nextRelease === null || release < nextRelease) nextRelease = release;
    }
  }
  const live = input.payouts.filter((p) => RESERVING_STATUSES.has(p.status));
  const reserved = live.reduce((s, p) => s + pos(p.amount_cents), 0);
  let clawback = 0;
  for (const p of live) for (const e of p.orders_snapshot ?? []) if (terminal.has(e.order_id)) clawback += pos(e.covered_cents ?? e.commission_cents);
  return { eligible_cents: eligible, reserved_cents: reserved, available_cents: Math.max(0, eligible - reserved), on_hold_cents: onHold, next_release: nextRelease, clawback_cents: clawback };
}

export interface SnapshotEntry {
  order_id: string;
  date: string;
  /** What the purchase earned in all. */
  commission_cents: number;
  /** The part of it this payout covers (a payout may start or end inside a purchase). Σ covered_cents = the payout's amount. */
  covered_cents: number;
}

/**
 * Which purchases an amount covers, to the cent: the payable purchases oldest first, skipping what the earlier payouts already
 * consumed, then taking from each until `amount` is reached. Σ `covered_cents` = `amount` exactly (or less only if the amount is more
 * than what is payable, which `planRun` never asks). Pure and deterministic (ties by order id).
 */
export function allocateOrders(input: { orders: readonly FactOrder[]; today: string; hold_days: number; reserved_cents: number; amount_cents: number }): SnapshotEntry[] {
  const hold = Math.max(0, Math.round(input.hold_days));
  const eligible = input.orders
    .filter((o) => !o.terminal && pos(o.commission_cents) > 0 && daysBetween(o.date, input.today) > hold)
    .sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : a.order_id < b.order_id ? -1 : a.order_id > b.order_id ? 1 : 0));
  let skip = pos(input.reserved_cents);
  let need = pos(input.amount_cents);
  const out: SnapshotEntry[] = [];
  for (const o of eligible) {
    if (need <= 0) break;
    const total = pos(o.commission_cents);
    const free = Math.max(0, total - skip);
    skip = Math.max(0, skip - total);
    if (!free) continue;
    const take = Math.min(free, need);
    out.push({ order_id: o.order_id, date: o.date, commission_cents: total, covered_cents: take });
    need -= take;
  }
  return out;
}

// ── When it is due ───────────────────────────────────────────────────────────

export type DueReason = "due" | "not_due" | "already_paid" | "below_min";

export interface Due {
  due: boolean;
  /** The cycle a payout made now would pay. */
  cycle: string;
  reason: DueReason;
}

/**
 * Whether the affiliate's chosen schedule asks for a payout today.
 *  - monthly (day 1–28): from that day on, once per calendar month. A day missed (server down, daily cap) is made up on the next run
 *    of the same month: the cycle key, not the exact day, is what makes it once.
 *  - weekly (Monday = 1): from that weekday on, once per ISO week.
 *  - threshold: when the payable reaches the threshold (never below the owner's minimum), at most once a day.
 * `lastCycle` is the cycle of the latest live payout of hers (paid, processing, or failed and still being retried). Pure.
 */
export function dueToday(pref: PayoutPref, today: string, payable_cents: number, settings: { min_cents: number }, lastCycle: string | null): Due {
  let cycle: string;
  let scheduled: boolean;
  if (pref.schedule === "monthly") {
    cycle = today.slice(0, 7);
    scheduled = Number(today.slice(8, 10)) >= pref.day;
  } else if (pref.schedule === "weekly") {
    cycle = isoWeekKey(today);
    scheduled = isoWeekday(today) >= pref.weekday;
  } else {
    cycle = `thr:${today}`;
    scheduled = payable_cents >= Math.max(pref.threshold_cents, settings.min_cents);
  }
  if (!scheduled) return { due: false, cycle, reason: "not_due" };
  if (lastCycle === cycle) return { due: false, cycle, reason: "already_paid" };
  if (payable_cents < settings.min_cents) return { due: false, cycle, reason: "below_min" };
  return { due: true, cycle, reason: "due" };
}

// ── The plan ─────────────────────────────────────────────────────────────────

export const SKIP_REASONS = ["not_connected", "payouts_disabled", "below_min", "not_due", "on_hold", "inactive", "over_limit", "daily_cap", "already_paid", "already_attempted", "no_balance"] as const;
export type SkipReason = (typeof SKIP_REASONS)[number];

export interface PlanSeller {
  id: string;
  name: string;
  code: string;
  /** `approved` and active. */
  eligible: boolean;
  pref: PayoutPref;
  /** Her connected Stripe account id (acct_…), when there is one. */
  account_id: string | null;
  payouts_enabled: boolean;
}

export interface PlanSettings {
  hold_days: number;
  min_cents: number;
  max_per_payout_cents: number;
  max_per_day_cents: number;
}

export interface PlanItem {
  seller_id: string;
  seller_name: string;
  seller_code: string;
  amount_cents: number;
  cycle: string;
  orders: SnapshotEntry[];
  destination: string;
}

export interface Skipped {
  seller_id: string;
  seller_name: string;
  reason: SkipReason;
  /** What was payable when it was skipped (so the owner sees «$12.40 below the $25 minimum»). */
  available_cents: number;
  on_hold_cents: number;
  next_release: string | null;
}

export interface Plan {
  today: string;
  /** Payouts to make: in this order. */
  pay: PlanItem[];
  /** Due, but bigger than `max_per_payout_cents`: no money moves; each is recorded as a failed payout `over_limit` and the owner is told. */
  blocked: PlanItem[];
  skipped: Skipped[];
  total_cents: number;
}

export interface PlanInput {
  sellers: readonly PlanSeller[];
  facts: ReadonlyMap<string, readonly FactOrder[]>;
  payouts: ReadonlyMap<string, readonly PayoutLite[]>;
  settings: PlanSettings;
  today: string;
  /** `scheduled` honours each affiliate's schedule (the daily job); `now` is the owner's «pay now»: everyone with something payable. */
  mode?: "scheduled" | "now";
  /** Cents of Stripe payouts already made today (paid or in flight), against `max_per_day_cents`. */
  spent_today_cents?: number;
}

/**
 * Who gets paid, how much and for which purchases. Deterministic: affiliates are taken in id order, so the daily cap always falls on
 * the same ones. An affiliate whose cycle already has a live payout is `already_paid`; one whose cycle has a failed payout is
 * `already_attempted` (the retry path owns it, never a second payout). Pure.
 */
export function planRun(input: PlanInput): Plan {
  const mode = input.mode ?? "scheduled";
  const s = input.settings;
  const pay: PlanItem[] = [];
  const blocked: PlanItem[] = [];
  const skipped: Skipped[] = [];
  let day = Math.max(0, Math.round(input.spent_today_cents ?? 0));
  const sellers = [...input.sellers].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  for (const seller of sellers) {
    const orders = input.facts.get(seller.id) ?? [];
    const payouts = input.payouts.get(seller.id) ?? [];
    const pb = payableOf({ orders, payouts, today: input.today, hold_days: s.hold_days });
    const skip = (reason: SkipReason) => skipped.push({ seller_id: seller.id, seller_name: seller.name, reason, available_cents: pb.available_cents, on_hold_cents: pb.on_hold_cents, next_release: pb.next_release });
    if (!seller.eligible) { skip("inactive"); continue; }
    if (!seller.account_id) { skip("not_connected"); continue; }
    if (!seller.payouts_enabled) { skip("payouts_disabled"); continue; }

    let cycle: string;
    if (mode === "now") {
      cycle = `man:${input.today}`;
    } else {
      const lastCycle = latestCycle(payouts);
      const due = dueToday(seller.pref, input.today, pb.available_cents, { min_cents: s.min_cents }, lastCycle);
      cycle = due.cycle;
      if (due.reason === "not_due") { skip("not_due"); continue; }
      if (due.reason === "already_paid") { skip(payouts.some((p) => p.cycle === cycle && !RESERVING_STATUSES.has(p.status)) ? "already_attempted" : "already_paid"); continue; }
    }
    // ANY payout row of this very cycle means it was handled: a failed or discarded one belongs to the owner and the retry path, never to a second payout.
    const same = payouts.find((p) => p.cycle === cycle);
    if (same) { skip(RESERVING_STATUSES.has(same.status) ? "already_paid" : "already_attempted"); continue; }
    if (pb.available_cents <= 0) { skip(pb.on_hold_cents > 0 ? "on_hold" : "no_balance"); continue; }
    if (pb.available_cents < s.min_cents) { skip("below_min"); continue; }

    const item: PlanItem = {
      seller_id: seller.id,
      seller_name: seller.name,
      seller_code: seller.code,
      amount_cents: pb.available_cents,
      cycle,
      orders: allocateOrders({ orders, today: input.today, hold_days: s.hold_days, reserved_cents: pb.reserved_cents, amount_cents: pb.available_cents }),
      destination: seller.account_id,
    };
    if (item.amount_cents > s.max_per_payout_cents) { blocked.push(item); skip("over_limit"); continue; }
    if (day + item.amount_cents > s.max_per_day_cents) { skip("daily_cap"); continue; }
    day += item.amount_cents;
    pay.push(item);
  }
  return { today: input.today, pay, blocked, skipped, total_cents: pay.reduce((a, p) => a + p.amount_cents, 0) };
}

/** The newest cycle that has a payout row (voided ones count: a discarded payout is not paid again in its own cycle). What `dueToday` compares against. */
function latestCycle(payouts: readonly PayoutLite[]): string | null {
  const cycles = payouts.filter((p) => p.cycle).map((p) => String(p.cycle));
  if (!cycles.length) return null;
  // Month and week keys sort by time; `thr:` and `man:` carry the day. Anything newer wins.
  return cycles.sort((a, b) => (a < b ? 1 : a > b ? -1 : 0))[0];
}

// ── When is her next payout (her panel) ──────────────────────────────────────

export type NextReason = "unavailable" | "scheduled" | "not_connected" | "payouts_disabled" | "auto_off" | "below_min" | "below_threshold" | "on_hold" | "no_balance" | "inactive";

export interface NextPayout {
  /** Local day of the next payout; null when none is coming, with `reason` saying why. */
  date: string | null;
  reason: NextReason;
  /** On hold: the day her next purchase becomes payable. */
  release?: string | null;
}

/**
 * What her panel says about the next payout. An honest answer: `date` only when the engine would really pay her (connected, switch
 * on, enough payable, schedule). Pure.
 */
export function nextPayoutOf(input: { seller: PlanSeller; payable: Payable; settings: PlanSettings; today: string; auto_enabled: boolean; lastCycle: string | null }): NextPayout {
  const { seller, payable, settings: s, today } = input;
  if (!seller.eligible) return { date: null, reason: "inactive" };
  if (!seller.account_id) return { date: null, reason: "not_connected" };
  if (!seller.payouts_enabled) return { date: null, reason: "payouts_disabled" };
  if (!input.auto_enabled) return { date: null, reason: "auto_off" };
  const pref = seller.pref;
  const need = pref.schedule === "threshold" ? Math.max(pref.threshold_cents, s.min_cents) : s.min_cents;
  if (payable.available_cents < need) {
    if (payable.available_cents <= 0 && payable.on_hold_cents > 0) return { date: null, reason: "on_hold", release: payable.next_release };
    if (payable.available_cents <= 0) return { date: null, reason: "no_balance" };
    return { date: null, reason: pref.schedule === "threshold" ? "below_threshold" : "below_min", release: payable.next_release };
  }
  // Enough is payable now: the next day the schedule asks for.
  for (let i = 0; i < 400; i++) {
    const day = addDays(today, i);
    const due = dueToday(pref, day, payable.available_cents, { min_cents: s.min_cents }, input.lastCycle);
    if (due.due) return { date: day, reason: "scheduled" };
  }
  return { date: null, reason: "no_balance" };
}

// ── Executing ────────────────────────────────────────────────────────────────

export type PayoutTrigger = "auto" | "manual" | "retry";

export interface PayoutRow {
  id: string;
  seller_id: string;
  amount_cents: number;
  status: string;
  provider: string;
  provider_payout_id: string | null;
  failure_reason: string | null;
  idempotency_key: string | null;
  cycle: string | null;
  trigger: string | null;
  attempts: number;
  failed_at: string | null;
  paid_at: string | null;
  bank_failed_at: string | null;
  orders_snapshot: SnapshotEntry[] | null;
  /** The Stripe account the money goes to (kept so a reconciliation after a crash needs no lookup). */
  destination: string | null;
  created_at: string;
  updated_at: string;
}

export interface NewPayout {
  seller_id: string;
  amount_cents: number;
  cycle: string;
  trigger: PayoutTrigger;
  idempotency_key: string;
  orders_snapshot: SnapshotEntry[];
  destination: string;
  actor_id: string | null;
  /** When set, the row is created already `failed` with this reason and no money moves. */
  failed_reason?: FailureReason;
}

export interface PayoutStore {
  /** Inserts the row (`processing`, or `failed` when `failed_reason` is set); returns null when its key or its (seller, cycle) is already there. */
  insert(row: NewPayout): Promise<PayoutRow | null>;
  update(id: string, patch: Partial<Pick<PayoutRow, "status" | "provider_payout_id" | "failure_reason" | "idempotency_key" | "attempts" | "failed_at" | "paid_at" | "trigger" | "amount_cents" | "orders_snapshot">>): Promise<PayoutRow | null>;
  /** `processing` Stripe payouts not touched for `olderThanMs`. */
  listStale(olderThanMs: number): Promise<PayoutRow[]>;
  /** `failed` Stripe payouts of the automatic engine with fewer than `maxAttempts` tries. */
  listRetryable(maxAttempts: number): Promise<PayoutRow[]>;
}

export interface RunHooks {
  /** A payout failed (a definite failure, or gave up after repeated unknowns): alert the owner. Best effort; errors are swallowed. */
  onFailed?: (row: PayoutRow) => Promise<void> | void;
  log?: (message: string) => void;
  now?: () => Date;
}

export type ItemStatus = "paid" | "failed" | "processing" | "skipped";

export interface ItemResult {
  seller_id: string;
  payout_id: string | null;
  cycle: string;
  status: ItemStatus;
  amount_cents: number;
  failure_reason?: FailureReason;
  /** Why nothing was done (`already_exists`). */
  note?: string;
}

/** The stable half of a payout's idempotency key. */
export const payoutKey = (sellerId: string, cycle: string): string => `afp:${sellerId}:${cycle}`;
/** Stripe's `transfer_group` for a cycle. */
export const transferGroup = (cycle: string): string => `aff_${cycle.replace(/[^A-Za-z0-9_-]/g, "_")}`;
/** Max tries of the automatic engine on one payout (the first plus two retries). */
export const MAX_AUTO_ATTEMPTS = 3;
/** A `processing` row is left alone this long (it may be in flight right now). */
export const STALE_AFTER_MS = 5 * 60_000;
/** Stripe keeps an idempotency key for 24 h: a same-key repeat is only trusted well inside that. */
export const KEY_SAFE_MS = 20 * 3_600_000;

interface AttemptCtx {
  store: PayoutStore;
  stripe: AffiliateStripe;
  hooks: RunHooks;
}

const iso = (hooks: RunHooks): string => (hooks.now ? hooks.now() : new Date()).toISOString();

async function notifyFailed(ctx: AttemptCtx, row: PayoutRow | null): Promise<void> {
  if (!row) return;
  try {
    await ctx.hooks.onFailed?.(row);
  } catch (e) {
    ctx.hooks.log?.(`[affiliate-payouts] failure notice not delivered: ${(e as Error).message}`);
  }
}

/** Sends (or re-sends under the same key) one payout's transfer and writes down the outcome. */
async function attempt(ctx: AttemptCtx, row: PayoutRow, destination: string, key: string): Promise<ItemResult> {
  const base = { seller_id: row.seller_id, payout_id: row.id, cycle: row.cycle ?? "", amount_cents: row.amount_cents };
  const attempts = row.attempts + 1;
  try {
    const t = await ctx.stripe.createTransfer({
      amount: row.amount_cents,
      currency: "usd",
      destination,
      transfer_group: transferGroup(row.cycle ?? "manual"),
      metadata: { payout_id: row.id, seller_id: row.seller_id, cycle: row.cycle ?? "" },
      idempotencyKey: key,
    });
    try {
      await ctx.store.update(row.id, { status: "paid", provider_payout_id: t.id, paid_at: iso(ctx.hooks), failure_reason: null, failed_at: null, attempts });
    } catch (e) {
      // Stripe took it but we could not write it down: the row stays `processing`; the next run repeats the call with the same key.
      ctx.hooks.log?.(`[affiliate-payouts] ${row.id}: transfer sent but not recorded (${(e as Error).message}); left processing`);
      return { ...base, status: "processing" };
    }
    return { ...base, status: "paid" };
  } catch (err) {
    if (isIndeterminateError(err)) {
      // We cannot tell whether Stripe created it. Never mark it failed and send it again under another key: keep it processing.
      try {
        const updated = await ctx.store.update(row.id, { attempts });
        if (attempts < MAX_AUTO_ATTEMPTS) return { ...base, status: "processing" };
        // Too many unknowns: stop and tell the owner. A later retry looks the transfer up in Stripe before sending another.
        const failed = await ctx.store.update(row.id, { status: "failed", failure_reason: "network", failed_at: iso(ctx.hooks), attempts });
        await notifyFailed(ctx, failed ?? updated);
        return { ...base, status: "failed", failure_reason: "network" };
      } catch {
        return { ...base, status: "processing" };
      }
    }
    const reason = classifyStripeError(err);
    const failed = await ctx.store.update(row.id, { status: "failed", failure_reason: reason, failed_at: iso(ctx.hooks), attempts });
    await notifyFailed(ctx, failed);
    return { ...base, status: "failed", failure_reason: reason };
  }
}

export interface RunContext {
  store: PayoutStore;
  stripe: AffiliateStripe;
  trigger: PayoutTrigger;
  actorId: string | null;
  hooks?: RunHooks;
}

/**
 * Makes the planned payouts. For each: the row is created first (`processing`, with its key; if the key or the (seller, cycle) already
 * exists the item is skipped), then the transfer is sent with the SAME key, then the row says `paid` or `failed` + a short reason.
 * One failure never stops the others. A payout bigger than the per-payout ceiling is recorded failed `over_limit` without calling Stripe.
 */
export async function executeRun(plan: Pick<Plan, "pay" | "blocked">, ctx: RunContext): Promise<ItemResult[]> {
  const hooks = ctx.hooks ?? {};
  const a: AttemptCtx = { store: ctx.store, stripe: ctx.stripe, hooks };
  const out: ItemResult[] = [];
  for (const item of plan.pay) {
    const key = payoutKey(item.seller_id, item.cycle);
    let row: PayoutRow | null;
    try {
      row = await ctx.store.insert({ seller_id: item.seller_id, amount_cents: item.amount_cents, cycle: item.cycle, trigger: ctx.trigger, idempotency_key: key, orders_snapshot: item.orders, destination: item.destination, actor_id: ctx.actorId });
    } catch (e) {
      hooks.log?.(`[affiliate-payouts] ${item.seller_id}: could not create the payout (${(e as Error).message})`);
      out.push({ seller_id: item.seller_id, payout_id: null, cycle: item.cycle, status: "skipped", amount_cents: item.amount_cents, note: "insert_failed" });
      continue;
    }
    if (!row) {
      out.push({ seller_id: item.seller_id, payout_id: null, cycle: item.cycle, status: "skipped", amount_cents: item.amount_cents, note: "already_exists" });
      continue;
    }
    out.push(await attempt(a, row, item.destination, key));
  }
  for (const item of plan.blocked) {
    const key = payoutKey(item.seller_id, item.cycle);
    const row = await ctx.store.insert({ seller_id: item.seller_id, amount_cents: item.amount_cents, cycle: item.cycle, trigger: ctx.trigger, idempotency_key: key, orders_snapshot: item.orders, destination: item.destination, actor_id: ctx.actorId, failed_reason: "over_limit" });
    if (!row) {
      out.push({ seller_id: item.seller_id, payout_id: null, cycle: item.cycle, status: "skipped", amount_cents: item.amount_cents, note: "already_exists" });
      continue;
    }
    await notifyFailed(a, row);
    out.push({ seller_id: item.seller_id, payout_id: row.id, cycle: item.cycle, status: "failed", amount_cents: item.amount_cents, failure_reason: "over_limit" });
  }
  return out;
}

/**
 * A run that died between creating the row and hearing from Stripe leaves it `processing`. Here each one is resolved: inside the
 * key's safe window the call is repeated with the SAME key (Stripe returns the same transfer, or the same error); past it Stripe is
 * asked first whether the transfer exists, and only if it does not is a fresh key used.
 */
export async function reconcileProcessing(ctx: Omit<RunContext, "trigger" | "actorId">): Promise<ItemResult[]> {
  const hooks = ctx.hooks ?? {};
  const a: AttemptCtx = { store: ctx.store, stripe: ctx.stripe, hooks };
  const now = (hooks.now ? hooks.now() : new Date()).getTime();
  const out: ItemResult[] = [];
  for (const row of await ctx.store.listStale(STALE_AFTER_MS)) {
    if (!row.destination || !row.cycle) {
      out.push({ seller_id: row.seller_id, payout_id: row.id, cycle: row.cycle ?? "", status: "processing", amount_cents: row.amount_cents, note: "no_destination" });
      continue;
    }
    const key = row.idempotency_key ?? payoutKey(row.seller_id, row.cycle);
    const age = now - Date.parse(row.created_at);
    if (age > KEY_SAFE_MS) {
      try {
        const found = await ctx.stripe.findTransfer({ destination: row.destination, transfer_group: transferGroup(row.cycle), payout_id: row.id });
        if (found) {
          await ctx.store.update(row.id, { status: "paid", provider_payout_id: found.id, paid_at: iso(hooks), failure_reason: null, failed_at: null });
          out.push({ seller_id: row.seller_id, payout_id: row.id, cycle: row.cycle, status: "paid", amount_cents: row.amount_cents, note: "found_in_stripe" });
          continue;
        }
      } catch (e) {
        hooks.log?.(`[affiliate-payouts] ${row.id}: could not look the transfer up (${(e as Error).message}); left processing`);
        out.push({ seller_id: row.seller_id, payout_id: row.id, cycle: row.cycle, status: "processing", amount_cents: row.amount_cents, note: "lookup_failed" });
        continue;
      }
      const fresh = `${payoutKey(row.seller_id, row.cycle)}:r${row.attempts + 1}`;
      await ctx.store.update(row.id, { idempotency_key: fresh });
      out.push(await attempt(a, { ...row, idempotency_key: fresh }, row.destination, fresh));
      continue;
    }
    out.push(await attempt(a, row, row.destination, key));
  }
  return out;
}

export type RetryRefusal = "not_failed" | "no_longer_payable" | "not_connected" | "payouts_disabled" | "inactive" | "over_limit" | "daily_cap" | "max_attempts";

export interface RetryCheck {
  ok: boolean;
  refusal?: RetryRefusal;
  /** The account to pay now (it may have changed since the row was made). */
  destination?: string;
}

/**
 * Retries one failed payout under a NEW key (`afp:<seller>:<cycle>:r<attempts>`). `check` re-validates everything the plan checks
 * (seller approved and active, account connected and enabled, still payable, ceilings) at this moment. If the failure was one we could
 * not be sure about (network), Stripe is asked first whether the transfer already exists. `auto` retries stop at `MAX_AUTO_ATTEMPTS`;
 * the owner's manual retry has no such limit.
 */
export async function retryPayout(row: PayoutRow, ctx: RunContext & { check: (row: PayoutRow) => Promise<RetryCheck> }): Promise<ItemResult> {
  const hooks = ctx.hooks ?? {};
  const a: AttemptCtx = { store: ctx.store, stripe: ctx.stripe, hooks };
  const base = { seller_id: row.seller_id, payout_id: row.id, cycle: row.cycle ?? "", amount_cents: row.amount_cents };
  if (row.status !== "failed" || !row.cycle) return { ...base, status: "skipped", note: "not_failed" };
  if (ctx.trigger === "auto" && row.attempts >= MAX_AUTO_ATTEMPTS) return { ...base, status: "skipped", note: "max_attempts" };
  const verdict = await ctx.check(row);
  if (!verdict.ok || !verdict.destination) {
    const reason: FailureReason = verdict.refusal === "over_limit" ? "over_limit" : verdict.refusal === "no_longer_payable" ? "no_longer_payable" : verdict.refusal === "payouts_disabled" || verdict.refusal === "inactive" ? "account_restricted" : verdict.refusal === "not_connected" ? "invalid_account" : (row.failure_reason as FailureReason) ?? "unknown";
    if (verdict.refusal === "daily_cap") return { ...base, status: "skipped", note: "daily_cap" };
    await ctx.store.update(row.id, { failure_reason: reason, failed_at: iso(hooks), attempts: row.attempts + 1 });
    return { ...base, status: "failed", failure_reason: reason, note: verdict.refusal };
  }
  // A failure we could not be sure about: has the transfer perhaps been made after all?
  if (row.failure_reason === "network" || row.failure_reason === "unknown") {
    try {
      const found = await ctx.stripe.findTransfer({ destination: verdict.destination, transfer_group: transferGroup(row.cycle), payout_id: row.id });
      if (found) {
        await ctx.store.update(row.id, { status: "paid", provider_payout_id: found.id, paid_at: iso(hooks), failure_reason: null, failed_at: null });
        return { ...base, status: "paid", note: "found_in_stripe" };
      }
    } catch (e) {
      hooks.log?.(`[affiliate-payouts] ${row.id}: could not look the transfer up (${(e as Error).message}); not retried now`);
      return { ...base, status: "skipped", note: "lookup_failed" };
    }
  }
  const key = `${payoutKey(row.seller_id, row.cycle)}:r${row.attempts}`;
  const moved = await ctx.store.update(row.id, { status: "processing", idempotency_key: key, trigger: ctx.trigger === "auto" ? "retry" : ctx.trigger });
  if (!moved) return { ...base, status: "skipped", note: "key_taken" };
  return attempt(a, moved, verdict.destination, key);
}
