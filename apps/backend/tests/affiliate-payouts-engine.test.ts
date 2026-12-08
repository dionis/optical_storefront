import { addDays, allocateOrders, dueToday, executeRun, isoWeekKey, nextPayoutOf, parsePayoutPref, payableOf, payoutKey, planRun, reconcileProcessing, retryPayout, type FactOrder, type PlanSeller, type PlanSettings } from "../src/lib/affiliate-payout-run";
import { classifyStripeError, isIndeterminateError } from "../src/lib/affiliate-stripe";
import { makeFakeStripe, makeMemoryPayoutStore } from "./helpers/payout-fakes";

const S: PlanSettings = { hold_days: 30, min_cents: 2500, max_per_payout_cents: 50000, max_per_day_cents: 200000 };
const seller = (id: string, over: Partial<PlanSeller> = {}): PlanSeller => ({ id, name: id, code: id.toUpperCase(), eligible: true, pref: { schedule: "monthly", day: 1 }, account_id: `acct_${id}`, payouts_enabled: true, ...over });
const order = (id: string, date: string, cents: number, terminal = false): FactOrder => ({ order_id: id, date, commission_cents: cents, terminal });
const TODAY = "2026-12-07";

describe("F19 dates", () => {
  it("ISO week keys", () => {
    expect(isoWeekKey("2026-12-07")).toBe("2026-W50");
    expect(isoWeekKey("2025-12-29")).toBe("2026-W01");
    expect(isoWeekKey("2027-01-03")).toBe("2026-W53");
  });
});

describe("F19 payableOf", () => {
  it("holds strictly more than hold_days and ignores terminal orders", () => {
    const orders = [order("a", addDays(TODAY, -31), 1000), order("b", addDays(TODAY, -30), 500), order("c", addDays(TODAY, -40), 700, true)];
    const p = payableOf({ orders, payouts: [], today: TODAY, hold_days: 30 });
    expect(p.eligible_cents).toBe(1000);
    expect(p.on_hold_cents).toBe(500);
    expect(p.next_release).toBe(addDays(TODAY, 1));
  });
  it("subtracts paid, processing and pending but not failed or voided", () => {
    const orders = [order("a", "2026-10-01", 10000)];
    const payouts = [{ status: "paid", amount_cents: 2000 }, { status: "processing", amount_cents: 1000 }, { status: "pending", amount_cents: 500 }, { status: "failed", amount_cents: 999 }, { status: "voided", amount_cents: 999 }];
    expect(payableOf({ orders, payouts, today: TODAY, hold_days: 30 }).available_cents).toBe(6500);
  });
  it("a refund after a payout nets out and never goes below zero", () => {
    const orders = [order("a", "2026-10-01", 3000, true)];
    const p = payableOf({ orders, payouts: [{ status: "paid", amount_cents: 3000, orders_snapshot: [{ order_id: "a", covered_cents: 3000 }] }], today: TODAY, hold_days: 30 });
    expect(p.available_cents).toBe(0);
    expect(p.clawback_cents).toBe(3000);
  });
});

describe("F19 allocateOrders", () => {
  it("covers the amount to the cent, oldest first, skipping reserved", () => {
    const orders = [order("b", "2026-09-02", 700), order("a", "2026-09-01", 1000), order("c", "2026-09-03", 900)];
    const snap = allocateOrders({ orders, today: TODAY, hold_days: 30, reserved_cents: 400, amount_cents: 1500 });
    expect(snap.map((x) => x.order_id)).toEqual(["a", "b", "c"]);
    expect(snap.reduce((a, x) => a + x.covered_cents, 0)).toBe(1500);
    expect(snap[0].covered_cents).toBe(600);
  });
});

describe("F19 dueToday", () => {
  const min = { min_cents: 2500 };
  it("monthly: from the day on, once per month, catches up", () => {
    expect(dueToday({ schedule: "monthly", day: 5 }, "2026-12-04", 9999, min, null).reason).toBe("not_due");
    expect(dueToday({ schedule: "monthly", day: 5 }, "2026-12-09", 9999, min, null).due).toBe(true);
    expect(dueToday({ schedule: "monthly", day: 5 }, "2026-12-09", 9999, min, "2026-12").reason).toBe("already_paid");
    expect(dueToday({ schedule: "monthly", day: 28 }, "2026-12-31", 2499, min, null).reason).toBe("below_min");
  });
  it("weekly: ISO weekday and week", () => {
    expect(dueToday({ schedule: "weekly", weekday: 1 }, "2026-12-07", 5000, min, null)).toMatchObject({ due: true, cycle: "2026-W50" });
    expect(dueToday({ schedule: "weekly", weekday: 5 }, "2026-12-07", 5000, min, null).reason).toBe("not_due");
  });
  it("threshold: exact threshold pays, never below the owner's minimum", () => {
    expect(dueToday({ schedule: "threshold", threshold_cents: 5000 }, TODAY, 5000, min, null).due).toBe(true);
    expect(dueToday({ schedule: "threshold", threshold_cents: 5000 }, TODAY, 4999, min, null).reason).toBe("not_due");
    expect(dueToday({ schedule: "threshold", threshold_cents: 1000 }, TODAY, 2000, min, null).reason).toBe("not_due");
  });
});

describe("F19 parsePayoutPref", () => {
  const lim = { min_cents: 2500, max_per_payout_cents: 50000 };
  it("validates", () => {
    expect(parsePayoutPref({ schedule: "monthly", day: 28 }, lim).ok).toBe(true);
    expect(parsePayoutPref({ schedule: "monthly", day: 29 }, lim)).toEqual({ ok: false, reason: "day_invalid" });
    expect(parsePayoutPref({ schedule: "weekly", weekday: 8 }, lim)).toEqual({ ok: false, reason: "weekday_invalid" });
    expect(parsePayoutPref({ schedule: "threshold", threshold_cents: 100 }, lim)).toEqual({ ok: false, reason: "threshold_invalid" });
    expect(parsePayoutPref({ schedule: "yearly" }, lim)).toEqual({ ok: false, reason: "schedule_invalid" });
    expect(parsePayoutPref("x", lim).ok).toBe(false);
  });
});

describe("F19 planRun", () => {
  const facts = (id: string, cents: number) => new Map([[id, [order("o1", "2026-09-01", cents)]]]);
  const base = { settings: S, today: "2026-12-07" };
  it("pays a due, connected, enabled affiliate the exact payable", () => {
    const plan = planRun({ ...base, sellers: [seller("a")], facts: facts("a", 6000), payouts: new Map() });
    expect(plan.pay).toHaveLength(1);
    expect(plan.pay[0]).toMatchObject({ amount_cents: 6000, cycle: "2026-12", destination: "acct_a" });
    expect(plan.pay[0].orders.reduce((s, o) => s + o.covered_cents, 0)).toBe(6000);
  });
  it("skip reasons", () => {
    const one = (s: PlanSeller, f = 6000, payouts: any[] = []) => planRun({ ...base, sellers: [s], facts: facts(s.id, f), payouts: new Map([[s.id, payouts]]) }).skipped[0]?.reason;
    expect(one(seller("a", { eligible: false }))).toBe("inactive");
    expect(one(seller("a", { account_id: null }))).toBe("not_connected");
    expect(one(seller("a", { payouts_enabled: false }))).toBe("payouts_disabled");
    expect(one(seller("a"), 2000)).toBe("below_min");
    expect(one(seller("a", { pref: { schedule: "monthly", day: 15 } }))).toBe("not_due");
    expect(one(seller("a"), 6000, [{ status: "paid", amount_cents: 100, cycle: "2026-12" }])).toBe("already_paid");
    expect(one(seller("a"), 6000, [{ status: "failed", amount_cents: 100, cycle: "2026-12" }])).toBe("already_attempted");
    expect(one(seller("a"), 6000, [{ status: "voided", amount_cents: 100, cycle: "2026-12" }])).toBe("already_attempted");
    expect(one(seller("a"), 0)).toBe("no_balance");
  });
  it("over the per-payout ceiling is blocked, not paid", () => {
    const plan = planRun({ ...base, sellers: [seller("a")], facts: facts("a", 60000), payouts: new Map() });
    expect(plan.pay).toHaveLength(0);
    expect(plan.blocked).toHaveLength(1);
  });
  it("the daily cap skips deterministically", () => {
    const f = new Map([["a", [order("o1", "2026-09-01", 6000)]], ["b", [order("o2", "2026-09-01", 6000)]]]);
    const plan = planRun({ ...base, settings: { ...S, max_per_day_cents: 7000 }, sellers: [seller("b"), seller("a")], facts: f, payouts: new Map() });
    expect(plan.pay.map((p) => p.seller_id)).toEqual(["a"]);
    expect(plan.skipped[0]).toMatchObject({ seller_id: "b", reason: "daily_cap" });
  });
  it("'now' mode ignores the schedule and uses a manual cycle", () => {
    const plan = planRun({ ...base, mode: "now", sellers: [seller("a", { pref: { schedule: "monthly", day: 28 } })], facts: facts("a", 6000), payouts: new Map() });
    expect(plan.pay[0].cycle).toBe("man:2026-12-07");
  });
  it("nextPayoutOf explains why not", () => {
    const pb = payableOf({ orders: [], payouts: [], today: TODAY, hold_days: 30 });
    expect(nextPayoutOf({ seller: seller("a", { account_id: null }), payable: pb, settings: S, today: TODAY, auto_enabled: true, lastCycle: null }).reason).toBe("not_connected");
    expect(nextPayoutOf({ seller: seller("a"), payable: pb, settings: S, today: TODAY, auto_enabled: false, lastCycle: null }).reason).toBe("auto_off");
  });
});

describe("F19 executeRun", () => {
  const plan = () => planRun({ sellers: [seller("a")], facts: new Map([["a", [order("o1", "2026-09-01", 6000)]]]), payouts: new Map(), settings: S, today: TODAY });
  it("two runs of the same plan make ONE transfer, with the same key in Stripe and in the row", async () => {
    const stripe = makeFakeStripe();
    const store = makeMemoryPayoutStore();
    const ctx = { store, stripe, trigger: "auto" as const, actorId: null };
    const r1 = await executeRun(plan(), ctx);
    const r2 = await executeRun(plan(), ctx);
    expect(r1[0].status).toBe("paid");
    expect(r2[0]).toMatchObject({ status: "skipped", note: "already_exists" });
    expect(stripe.calls).toHaveLength(1);
    expect(stripe.calls[0].idempotencyKey).toBe(payoutKey("a", "2026-12"));
    expect(store.rows[0]).toMatchObject({ status: "paid", idempotency_key: stripe.calls[0].idempotencyKey, provider_payout_id: "tr_1", amount_cents: 6000 });
    expect(stripe.calls[0].amount).toBe(6000);
  });
  it("a definite failure is recorded as failed with a code, never as paid", async () => {
    const stripe = makeFakeStripe();
    stripe.state.failNext.push({ type: "StripeInvalidRequestError", code: "balance_insufficient", statusCode: 400 });
    const store = makeMemoryPayoutStore();
    const failed: string[] = [];
    const out = await executeRun(plan(), { store, stripe, trigger: "auto", actorId: null, hooks: { onFailed: (r) => void failed.push(r.id) } });
    expect(out[0]).toMatchObject({ status: "failed", failure_reason: "insufficient_funds" });
    expect(store.rows[0].status).toBe("failed");
    expect(store.rows[0].paid_at).toBeNull();
    expect(failed).toHaveLength(1);
  });
  it("an over-limit payout creates a failed row and never calls Stripe", async () => {
    const stripe = makeFakeStripe();
    const store = makeMemoryPayoutStore();
    const p = planRun({ sellers: [seller("a")], facts: new Map([["a", [order("o1", "2026-09-01", 60000)]]]), payouts: new Map(), settings: S, today: TODAY });
    const out = await executeRun(p, { store, stripe, trigger: "auto", actorId: null });
    expect(out[0]).toMatchObject({ status: "failed", failure_reason: "over_limit" });
    expect(stripe.calls).toHaveLength(0);
  });
  it("a network error leaves it processing (never failed on the first doubt), and reconcile reuses the SAME key", async () => {
    let now = Date.parse("2026-12-07T09:00:00Z");
    const stripe = makeFakeStripe();
    stripe.state.failNext.push({ type: "StripeConnectionError" });
    const store = makeMemoryPayoutStore(() => now);
    const out = await executeRun(plan(), { store, stripe, trigger: "auto", actorId: null, hooks: { now: () => new Date(now) } });
    expect(out[0].status).toBe("processing");
    now += 10 * 60_000;
    const rec = await reconcileProcessing({ store, stripe, hooks: { now: () => new Date(now) } });
    expect(rec[0].status).toBe("paid");
    expect(stripe.calls.map((c) => c.idempotencyKey)).toEqual([payoutKey("a", "2026-12"), payoutKey("a", "2026-12")]);
  });
  it("past the key's safe window Stripe is asked before any new key is used", async () => {
    let now = Date.parse("2026-12-07T09:00:00Z");
    const stripe = makeFakeStripe();
    stripe.state.failNext.push({ type: "StripeConnectionError" });
    const store = makeMemoryPayoutStore(() => now);
    await executeRun(plan(), { store, stripe, trigger: "auto", actorId: null, hooks: { now: () => new Date(now) } });
    now += 21 * 3_600_000;
    stripe.state.found = { id: "tr_found", amount: 6000, reversed: false };
    const rec = await reconcileProcessing({ store, stripe, hooks: { now: () => new Date(now) } });
    expect(rec[0]).toMatchObject({ status: "paid", note: "found_in_stripe" });
    expect(stripe.calls).toHaveLength(1);
    expect(store.rows[0].provider_payout_id).toBe("tr_found");
  });
  it("a manual retry uses a NEW key and the failed row becomes paid", async () => {
    const stripe = makeFakeStripe();
    stripe.state.failNext.push({ type: "StripeInvalidRequestError", code: "balance_insufficient", statusCode: 400 });
    const store = makeMemoryPayoutStore();
    await executeRun(plan(), { store, stripe, trigger: "auto", actorId: null });
    const row = store.rows[0];
    const out = await retryPayout({ ...row }, { store, stripe, trigger: "manual", actorId: "user_1", check: async () => ({ ok: true, destination: "acct_a" }) } as any);
    expect(out.status).toBe("paid");
    expect(stripe.calls[1].idempotencyKey).not.toBe(stripe.calls[0].idempotencyKey);
    expect(stripe.calls[1].idempotencyKey.startsWith(payoutKey("a", "2026-12"))).toBe(true);
  });
});

describe("F19 error classification", () => {
  it("maps Stripe errors to short codes", () => {
    expect(classifyStripeError({ code: "balance_insufficient" })).toBe("insufficient_funds");
    expect(classifyStripeError({ type: "StripeRateLimitError" })).toBe("rate_limited");
    expect(classifyStripeError({ code: "account_invalid" })).toBe("invalid_account");
    expect(classifyStripeError({ type: "StripeConnectionError" })).toBe("network");
    expect(isIndeterminateError({ type: "StripeConnectionError" })).toBe(true);
    expect(isIndeterminateError({ statusCode: 400, code: "balance_insufficient" })).toBe(false);
  });
});
