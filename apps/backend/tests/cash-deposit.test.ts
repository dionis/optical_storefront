/**
 * Bank deposits of the cash a closed register counted (FC-6, panel batch F5): the pure rules
 * of src/lib/cash-deposit.ts. The routes and the table are exercised against a real backend.
 */
import {
  assertCanDeposit,
  assertEditable,
  cleanAccountLast4,
  cleanDepositInput,
  cleanVoidReason,
  isClosedSession,
  isDay,
  monthReport,
  pendingDeposits,
  pendingView,
  reportView,
  toCents,
  type DepositRow,
  type PendingSession,
} from "../src/lib/cash-deposit";
import { PosError } from "../src/lib/pos-data";

const reason = (fn: () => unknown): string | null => {
  try {
    fn();
    return null;
  } catch (e) {
    return e instanceof PosError ? e.reason : `other:${(e as Error).message}`;
  }
};

let seq = 0;
const dep = (over: Partial<DepositRow> = {}): DepositRow => ({
  id: `cdep_${++seq}`,
  cash_session_id: "cash_1",
  establishment_id: "est_1",
  deposited_on: "2026-11-30",
  amount_cents: 10000,
  bank: "Banco",
  account_last4: "1234",
  reference: null,
  note: null,
  status: "active",
  created_by: "u1",
  created_at: null,
  updated_by: "u1",
  void_reason: null,
  voided_by: null,
  voided_at: null,
  ...over,
});
const ses = (over: Partial<PendingSession> = {}): PendingSession => ({
  id: "cash_1",
  establishment_id: "est_1",
  status: "closed",
  closed_at: "2026-11-30T23:00:00.000Z",
  closed_day: "2026-11-30",
  counted_cents: 50000,
  ...over,
});

describe("amounts and text", () => {
  it("turns dollars into whole cents, and refuses a third decimal", () => {
    expect(toCents(1234.5)).toBe(123450);
    expect(toCents("$1,234.50")).toBe(123450);
    expect(toCents("0.1")).toBe(10);
    expect(toCents(19.99)).toBe(1999);
    expect(toCents("12.345")).toBeNull();
    expect(toCents("")).toBeNull();
    expect(toCents("abc")).toBeNull();
    expect(toCents(NaN)).toBeNull();
  });

  it("keeps at most the last four digits of an account and never stores a longer number", () => {
    expect(cleanAccountLast4("1234")).toBe("1234");
    expect(cleanAccountLast4("****1234")).toBe("1234");
    expect(cleanAccountLast4("xxxx-0099")).toBe("0099");
    expect(cleanAccountLast4(42)).toBe("42");
    expect(cleanAccountLast4("")).toBeNull();
    expect(cleanAccountLast4(null)).toBeNull();
    expect(cleanAccountLast4("sin cuenta")).toBeNull();
    expect(reason(() => cleanAccountLast4("12345"))).toBe("deposit_account_too_long");
    expect(reason(() => cleanAccountLast4("0123456789012345"))).toBe("deposit_account_too_long");
    expect(reason(() => cleanAccountLast4({}))).toBe("deposit_bad_account");
  });

  it("recognises real calendar days only", () => {
    expect(isDay("2026-02-28")).toBe(true);
    expect(isDay("2026-02-30")).toBe(false);
    expect(isDay("26-02-28")).toBe(false);
    expect(isDay(20260228)).toBe(false);
  });
});

describe("cleanDepositInput", () => {
  const today = "2026-12-01";
  const ok = { amount: "250.00", bank: "  Banco Popular ", account_last4: "9876", reference: " Papeleta 55 ", note: "  " };

  it("cleans a good deposit and defaults the day to today", () => {
    expect(cleanDepositInput(ok, today)).toEqual({ deposited_on: today, amount_cents: 25000, bank: "Banco Popular", account_last4: "9876", reference: "Papeleta 55", note: null });
    expect(cleanDepositInput({ ...ok, deposited_on: "2026-11-30" }, today).deposited_on).toBe("2026-11-30");
  });

  it("refuses what cannot be a deposit", () => {
    expect(reason(() => cleanDepositInput({ ...ok, amount: 0 }, today))).toBe("deposit_bad_amount");
    expect(reason(() => cleanDepositInput({ ...ok, amount: -5 }, today))).toBe("deposit_bad_amount");
    expect(reason(() => cleanDepositInput({ ...ok, amount: "1.005" }, today))).toBe("deposit_bad_amount");
    expect(reason(() => cleanDepositInput({ ...ok, amount: 1e9 }, today))).toBe("deposit_bad_amount");
    expect(reason(() => cleanDepositInput({ ...ok, bank: "  " }, today))).toBe("deposit_bank_required");
    expect(reason(() => cleanDepositInput({ ...ok, deposited_on: "2026-13-01" }, today))).toBe("deposit_bad_date");
    expect(reason(() => cleanDepositInput({ ...ok, deposited_on: "2026-12-02" }, today))).toBe("deposit_future_date");
    expect(reason(() => cleanDepositInput({ ...ok, account_last4: "123456" }, today))).toBe("deposit_account_too_long");
    expect(reason(() => cleanDepositInput(null, today))).toBe("deposit_bad_amount");
  });

  it("requires a reason (3+ characters) to void", () => {
    expect(cleanVoidReason(" Importe mal digitado ")).toBe("Importe mal digitado");
    expect(reason(() => cleanVoidReason(""))).toBe("deposit_void_reason_required");
    expect(reason(() => cleanVoidReason("ab"))).toBe("deposit_void_reason_required");
    expect(reason(() => cleanVoidReason(undefined))).toBe("deposit_void_reason_required");
  });
});

describe("what may be deposited", () => {
  it("only a closed session with a count takes a deposit", () => {
    expect(isClosedSession(ses())).toBe(true);
    expect(isClosedSession(ses({ status: "pending_approval" }))).toBe(true);
    expect(isClosedSession(ses({ status: "open", closed_at: null, counted_cents: null }))).toBe(false);
    expect(reason(() => assertCanDeposit(ses({ status: "open", closed_at: null, counted_cents: null }), [], 100))).toBe("deposit_session_open");
  });

  it("never lets the deposits of a session add up to more than it counted", () => {
    const s = ses();
    expect(assertCanDeposit(s, [], 50000)).toBe(0);
    expect(assertCanDeposit(s, [dep({ amount_cents: 20000 })], 30000)).toBe(0);
    expect(reason(() => assertCanDeposit(s, [dep({ amount_cents: 20000 })], 30001))).toBe("deposit_exceeds_count");
    // A voided deposit does not count against the limit.
    expect(assertCanDeposit(s, [dep({ amount_cents: 20000, status: "void" })], 50000)).toBe(0);
  });

  it("editing a deposit ignores its own old amount", () => {
    const mine = dep({ amount_cents: 20000 });
    const other = dep({ amount_cents: 20000 });
    expect(assertCanDeposit(ses(), [mine, other], 30000, mine.id)).toBe(0);
    expect(reason(() => assertCanDeposit(ses(), [mine, other], 30001, mine.id))).toBe("deposit_exceeds_count");
  });

  it("a voided deposit can be neither edited nor voided again", () => {
    expect(() => assertEditable({ status: "active" })).not.toThrow();
    expect(reason(() => assertEditable({ status: "void" }))).toBe("deposit_already_void");
  });
});

describe("Efectivo por depositar", () => {
  it("lists closings with no deposit or a smaller one, oldest first, and drops the settled ones", () => {
    const sessions = [
      ses({ id: "s_new", closed_at: "2026-12-02T20:00:00.000Z", closed_day: "2026-12-02", counted_cents: 30000 }),
      ses({ id: "s_old", closed_at: "2026-11-02T20:00:00.000Z", closed_day: "2026-11-02", counted_cents: 40000 }),
      ses({ id: "s_done", counted_cents: 10000 }),
      ses({ id: "s_zero", counted_cents: 0 }),
      ses({ id: "s_open", status: "open", closed_at: null, counted_cents: null }),
      ses({ id: "s_sign", status: "pending_approval", closed_at: "2026-11-15T20:00:00.000Z", closed_day: "2026-11-15", counted_cents: 5000 }),
    ];
    const deposits = [
      dep({ cash_session_id: "s_done", amount_cents: 10000 }),
      dep({ cash_session_id: "s_old", amount_cents: 15000 }),
      dep({ cash_session_id: "s_old", amount_cents: 5000 }),
      dep({ cash_session_id: "s_new", amount_cents: 99999, status: "void" }),
    ];
    const rows = pendingDeposits(sessions, deposits);
    expect(rows.map((r) => r.session_id)).toEqual(["s_old", "s_sign", "s_new"]);
    expect(rows[0]).toMatchObject({ counted_cents: 40000, deposited_cents: 20000, pending_cents: 20000, deposits_count: 2, needs_approval: false });
    expect(rows[1]).toMatchObject({ pending_cents: 5000, needs_approval: true });
    expect(rows[2]).toMatchObject({ deposited_cents: 0, pending_cents: 30000, deposits_count: 0 });
    expect(pendingView(rows[0])).toMatchObject({ counted: 400, deposited: 200, pending: 200 });
  });

  it("everything is deposited when the slips add up, even in two trips", () => {
    const rows = pendingDeposits([ses()], [dep({ amount_cents: 30000 }), dep({ amount_cents: 20000 })]);
    expect(rows).toEqual([]);
  });
});

describe("Efectivo contado vs depositado (mes)", () => {
  const sessions = [
    ses({ id: "a1", establishment_id: "est_a", counted_cents: 100000, closed_day: "2026-11-10" }),
    ses({ id: "a2", establishment_id: "est_a", counted_cents: 50000, closed_day: "2026-11-20" }),
    ses({ id: "b1", establishment_id: "est_b", counted_cents: 70000, closed_day: "2026-11-05" }),
    ses({ id: "a_dec", establishment_id: "est_a", counted_cents: 99900, closed_day: "2026-12-01" }),
    ses({ id: "a_open", establishment_id: "est_a", status: "open", closed_at: null, counted_cents: null, closed_day: "2026-11-25" }),
  ];
  const deposits = [
    dep({ cash_session_id: "a1", establishment_id: "est_a", amount_cents: 100000, deposited_on: "2026-11-11" }),
    dep({ cash_session_id: "a2", establishment_id: "est_a", amount_cents: 20000, deposited_on: "2026-11-21" }),
    dep({ cash_session_id: "a2", establishment_id: "est_a", amount_cents: 99999, deposited_on: "2026-11-22", status: "void" }),
    dep({ cash_session_id: "b1", establishment_id: "est_b", amount_cents: 70000, deposited_on: "2026-12-02" }),
    dep({ cash_session_id: "a_dec", establishment_id: "est_a", amount_cents: 1000, deposited_on: "2026-12-02" }),
  ];

  it("counts per store what was counted in the month and what was deposited in it", () => {
    const r = monthReport("2026-11", ["est_a", "est_b", "est_c"], sessions, deposits);
    const a = r.stores.find((s) => s.establishment_id === "est_a")!;
    const b = r.stores.find((s) => s.establishment_id === "est_b")!;
    const c = r.stores.find((s) => s.establishment_id === "est_c")!;
    expect(a).toMatchObject({ counted_cents: 150000, deposited_cents: 120000, difference_cents: 30000, sessions_count: 2, deposits_count: 2, pending_sessions: 1 });
    // est_b closed in November but deposited on 2 December: November shows it still to deposit.
    expect(b).toMatchObject({ counted_cents: 70000, deposited_cents: 0, difference_cents: 70000, sessions_count: 1, pending_sessions: 0 });
    // A store with no closings is still listed, with real zeros (not missing).
    expect(c).toMatchObject({ counted_cents: 0, deposited_cents: 0, difference_cents: 0, sessions_count: 0 });
  });

  it("the total is the sum of the stores, to the cent", () => {
    const r = monthReport("2026-11", ["est_a", "est_b"], sessions, deposits);
    expect(r.total.counted_cents).toBe(r.stores.reduce((x, s) => x + s.counted_cents, 0));
    expect(r.total.deposited_cents).toBe(120000);
    expect(r.total.difference_cents).toBe(r.total.counted_cents - r.total.deposited_cents);
    const v = reportView(r);
    expect(v.total).toMatchObject({ counted: 2200, deposited: 1200, difference: 1000 });
  });

  it("an empty month is all zeros and keeps the stores asked for", () => {
    const r = monthReport("2027-01", ["est_a"], sessions, deposits);
    expect(r.stores).toHaveLength(1);
    expect(r.total).toEqual({ counted_cents: 0, deposited_cents: 0, difference_cents: 0, sessions_count: 0, deposits_count: 0, pending_sessions: 0 });
  });
});
