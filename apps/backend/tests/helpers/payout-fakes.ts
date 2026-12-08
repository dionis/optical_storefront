/** F19 test doubles: a fake Stripe (never the real one) and an in-memory PayoutStore with the same uniqueness rules as the database. */
import type { AffiliateStripe, ConnectEvent, CreateTransferInput, TransferResult } from "../../src/lib/affiliate-stripe";
import { StripeSignatureError } from "../../src/lib/affiliate-stripe";
import type { NewPayout, PayoutRow, PayoutStore } from "../../src/lib/affiliate-payout-run";

export function makeFakeStripe() {
  const transfers = new Map<string, TransferResult>(); // by idempotency key, like Stripe's 24 h cache
  const calls: CreateTransferInput[] = [];
  const state = { failNext: [] as unknown[], found: null as TransferResult | null, findCalls: 0, events: new Map<string, ConnectEvent>() };
  const fake: AffiliateStripe & { calls: CreateTransferInput[]; transfers: Map<string, TransferResult>; state: typeof state } = {
    calls,
    transfers,
    state,
    async createExpressAccount() { return { id: "acct_test" }; },
    async createAccountLink() { return { url: "https://connect.example/link" }; },
    async retrieveAccount() { throw new Error("not used"); },
    async createLoginLink() { return { url: "https://connect.example/login" }; },
    async createTransfer(input) {
      calls.push(input);
      const err = state.failNext.shift();
      if (err) throw err;
      const prior = transfers.get(input.idempotencyKey);
      if (prior) return prior;
      const t = { id: `tr_${transfers.size + 1}`, amount: input.amount, reversed: false };
      transfers.set(input.idempotencyKey, t);
      return t;
    },
    async findTransfer() { state.findCalls += 1; return state.found; },
    constructEvent(raw, sig) {
      if (sig !== "good") throw new StripeSignatureError();
      const ev = JSON.parse(String(raw)) as ConnectEvent;
      return ev;
    },
  };
  return fake;
}

export function makeMemoryPayoutStore(clock: () => number = () => Date.now()) {
  const rows: PayoutRow[] = [];
  let n = 0;
  const store: PayoutStore & { rows: PayoutRow[] } = {
    rows,
    async insert(r: NewPayout) {
      if (rows.some((x) => x.idempotency_key === r.idempotency_key)) return null;
      if (rows.some((x) => x.seller_id === r.seller_id && x.cycle === r.cycle && x.status !== "voided")) return null;
      const at = new Date(clock()).toISOString();
      const row: PayoutRow = {
        id: `rpo_${++n}`, seller_id: r.seller_id, amount_cents: r.amount_cents, status: r.failed_reason ? "failed" : "processing", provider: "stripe", provider_payout_id: null,
        failure_reason: r.failed_reason ?? null, idempotency_key: r.idempotency_key, cycle: r.cycle, trigger: r.trigger, attempts: r.failed_reason ? 1 : 0, failed_at: r.failed_reason ? at : null,
        paid_at: null, bank_failed_at: null, orders_snapshot: r.orders_snapshot, destination: r.destination, created_at: at, updated_at: at,
      };
      rows.push(row);
      return { ...row };
    },
    async update(id, patch) {
      const row = rows.find((x) => x.id === id);
      if (!row) return null;
      Object.assign(row, patch, { updated_at: new Date(clock()).toISOString() });
      return { ...row };
    },
    async listStale(ms) { return rows.filter((x) => x.status === "processing" && clock() - Date.parse(x.updated_at) >= ms).map((x) => ({ ...x })); },
    async listRetryable(max) { return rows.filter((x) => x.status === "failed" && x.failure_reason !== "reversed" && x.attempts < max).map((x) => ({ ...x })); },
  };
  return store;
}
