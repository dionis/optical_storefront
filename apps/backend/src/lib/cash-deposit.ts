/*
 * ── Guía en español (FD · 6-dic-2026) ──
 * Qué es: depósitos bancarios del efectivo que contó una caja CERRADA (FC-6, lote F5 del panel; docs-panel/CAJA.md). Pantalla: pestaña «Caja» →
 *   «Depósitos» (CashDeposits.jsx).
 * Reglas del negocio: solo se deposita efectivo de sesiones cerradas; la suma de las papeletas activas de una sesión no puede superar el
 *   efectivo contado (`assertCanDeposit`); una papeleta no se borra, se ANULA con motivo y solo el administrador; solo se guardan los
 *   últimos 4 dígitos de la cuenta (`cleanAccountLast4`); importe máximo `MAX_DEPOSIT_CENTS`.
 * Rutas: /admin/pos/cash-deposits, /pending, /report, /:id y /:id/void. Módulo: modules/cash-deposit. Prueba: tests/cash-deposit.test.ts.
 */
import type { MedusaContainer } from "@medusajs/framework/types";
import { ContainerRegistrationKeys } from "@medusajs/framework/utils";
import type { Knex } from "@mikro-orm/knex";
import { CASH_DEPOSIT_MODULE } from "../modules/cash-deposit";
import type CashDepositModuleService from "../modules/cash-deposit/service";
import { recordAudit, type AuditAction } from "./audit";
import { cleanText } from "./establishments";
import { PosError } from "./pos-data";
import { tenant } from "./tenant";

/**
 * Bank deposits of the cash a closed register counted (FC-6, panel batch F5;
 * docs-panel/CAJA.md).
 *
 * A deposit is a RECORD: it never touches the register's ledger, so a session's
 * expected / counted / difference are the same with or without it. The owner
 * reads three things from it:
 *
 *   1. the deposits of a session (who, when, how much, which bank, which slip);
 *   2. «Efectivo por depositar»: closed sessions whose counted cash is not yet
 *      fully deposited (no deposit, or a smaller one);
 *   3. the month «Efectivo contado vs depositado» per store.
 *
 * Rules (all pure, tested in tests/cash-deposit.test.ts):
 *   - only a CLOSED session (closed or pending_approval, with a count) takes a deposit;
 *   - amount > 0 and Σ active deposits of the session ≤ counted (cents, no floats);
 *   - the account is free text, and AT MOST its last 4 digits (a longer number is refused, never stored);
 *   - never deleted: a wrong one is VOIDED with a reason (≥ 3 characters) and stops counting;
 *   - a voided deposit cannot be edited or voided again.
 */

export type DepositStatus = "active" | "void";

export interface DepositRow {
  id: string;
  cash_session_id: string;
  establishment_id: string;
  deposited_on: string;
  amount_cents: number;
  bank: string;
  account_last4: string | null;
  reference: string | null;
  note: string | null;
  status: DepositStatus;
  created_by: string | null;
  created_at: string | null;
  updated_by: string | null;
  void_reason: string | null;
  voided_by: string | null;
  voided_at: string | null;
}

/** What the panel gets: the row in dollars, plus the amount in cents the rules were checked with. */
export interface DepositView extends Omit<DepositRow, "amount_cents"> {
  amount: number;
  amount_cents: number;
}

export interface DepositInput {
  deposited_on: string;
  amount_cents: number;
  bank: string;
  account_last4: string | null;
  reference: string | null;
  note: string | null;
}

export const MAX_DEPOSIT_CENTS = 1_000_000_00;

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;
export const isDay = (v: unknown): v is string => {
  if (typeof v !== "string" || !DAY.test(v)) return false;
  const d = new Date(`${v}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === v;
};
export const isMonth = (v: unknown): v is string => typeof v === "string" && MONTH.test(v);

/** Dollars (a number or a «1,234.50» string) → whole cents, or null when it is not a clean amount. */
export function toCents(v: unknown): number | null {
  const raw = typeof v === "string" ? v.replace(/[$,\s]/g, "") : v;
  const n = typeof raw === "number" ? raw : typeof raw === "string" && raw !== "" ? Number(raw) : NaN;
  if (!Number.isFinite(n)) return null;
  const c = Math.round(n * 100);
  return Math.abs(n * 100 - c) < 1e-6 ? c : null; // more than two decimals is a typing mistake, not rounding
}

/**
 * Only the last digits of an account are kept. «1234», «****1234» and «xxxx-1234» → «1234».
 * More than 4 digits is refused: the panel must never store a whole account number.
 */
export function cleanAccountLast4(v: unknown): string | null {
  if (v === null || v === undefined || v === "") return null;
  if (typeof v !== "string" && typeof v !== "number") throw new PosError("deposit_bad_account");
  const digits = String(v).replace(/[^0-9]/g, "");
  if (!digits) return null;
  if (digits.length > 4) throw new PosError("deposit_account_too_long");
  return digits;
}

/** Validates and cleans a deposit coming from the panel. `today` is the store's calendar day. */
export function cleanDepositInput(raw: unknown, today: string): DepositInput {
  const b = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const day = b.deposited_on ?? today;
  if (!isDay(day)) throw new PosError("deposit_bad_date");
  if (day > today) throw new PosError("deposit_future_date");
  const cents = toCents(b.amount);
  if (cents === null || cents <= 0 || cents > MAX_DEPOSIT_CENTS) throw new PosError("deposit_bad_amount");
  const bank = cleanText(b.bank, 60);
  if (!bank) throw new PosError("deposit_bank_required");
  return {
    deposited_on: day,
    amount_cents: cents,
    bank,
    account_last4: cleanAccountLast4(b.account_last4),
    reference: cleanText(b.reference, 60),
    note: cleanText(b.note, 300),
  };
}

export const cleanVoidReason = (v: unknown): string => {
  const r = cleanText(v, 300);
  if (!r || r.length < 3) throw new PosError("deposit_void_reason_required");
  return r;
};

/** The session facts the rules need (a subset of CashSessionView). */
export interface SessionFacts {
  id: string;
  establishment_id: string;
  status: string;
  closed_at: string | null;
  counted_cents: number | null;
}

export const isClosedSession = (s: Pick<SessionFacts, "status" | "closed_at" | "counted_cents">): boolean =>
  (s.status === "closed" || s.status === "pending_approval") && Boolean(s.closed_at) && s.counted_cents !== null;

const sumActive = (deposits: Array<Pick<DepositRow, "amount_cents" | "status" | "id">>, exceptId?: string): number =>
  deposits.reduce((a, d) => (d.status === "active" && d.id !== exceptId ? a + d.amount_cents : a), 0);

/**
 * May this deposit be recorded (or, with `exceptId`, edited into this amount)?
 * Throws the reason the panel shows; returns what is still to deposit after it.
 */
export function assertCanDeposit(session: SessionFacts, existing: DepositRow[], amountCents: number, exceptId?: string): number {
  if (!isClosedSession(session)) throw new PosError("deposit_session_open", 409);
  const counted = session.counted_cents as number;
  const left = counted - sumActive(existing, exceptId);
  if (amountCents > left) throw new PosError("deposit_exceeds_count", 422, { counted: counted / 100, left: Math.max(0, left) / 100 });
  return left - amountCents;
}

/** A voided deposit stays as it is: no edit, no second void. */
export function assertEditable(d: Pick<DepositRow, "status">): void {
  if (d.status === "void") throw new PosError("deposit_already_void", 409);
}

export interface PendingRow {
  session_id: string;
  establishment_id: string;
  closed_at: string;
  closed_day: string;
  status: string;
  counted_cents: number;
  deposited_cents: number;
  pending_cents: number;
  deposits_count: number;
  /** true = the owner has not yet signed the difference of this closing. */
  needs_approval: boolean;
}

export interface PendingSession extends SessionFacts {
  closed_day: string;
}

/**
 * «Efectivo por depositar»: closed sessions with counted cash > 0 whose active deposits
 * add up to less than the count. Oldest first (the oldest cash is the one to chase).
 */
export function pendingDeposits(sessions: PendingSession[], deposits: DepositRow[]): PendingRow[] {
  const by = new Map<string, DepositRow[]>();
  for (const d of deposits) by.set(d.cash_session_id, [...(by.get(d.cash_session_id) ?? []), d]);
  const out: PendingRow[] = [];
  for (const s of sessions) {
    if (!isClosedSession(s)) continue;
    const counted = s.counted_cents as number;
    if (counted <= 0) continue;
    const mine = by.get(s.id) ?? [];
    const dep = sumActive(mine);
    if (dep >= counted) continue;
    out.push({
      session_id: s.id,
      establishment_id: s.establishment_id,
      closed_at: s.closed_at as string,
      closed_day: s.closed_day,
      status: s.status,
      counted_cents: counted,
      deposited_cents: dep,
      pending_cents: counted - dep,
      deposits_count: mine.filter((d) => d.status === "active").length,
      needs_approval: s.status === "pending_approval",
    });
  }
  return out.sort((a, b) => (a.closed_at < b.closed_at ? -1 : a.closed_at > b.closed_at ? 1 : a.session_id < b.session_id ? -1 : 1));
}

export interface MonthStoreRow {
  establishment_id: string;
  /** Σ counted of the sessions CLOSED in the month. */
  counted_cents: number;
  /** Σ active deposits DATED in the month (they may belong to an earlier closing). */
  deposited_cents: number;
  /** counted − deposited: positive = cash that has not reached the bank yet. */
  difference_cents: number;
  sessions_count: number;
  deposits_count: number;
  /** Sessions closed in the month that still owe a deposit. */
  pending_sessions: number;
}

export interface MonthReport {
  month: string;
  stores: MonthStoreRow[];
  total: Omit<MonthStoreRow, "establishment_id">;
}

/**
 * «Efectivo contado vs depositado» of a month, per store. `sessions` are those closed in the
 * month (`closed_day` in the store's calendar), `deposits` all the deposits of the stores asked
 * for: only the active ones dated in the month count as deposited.
 */
export function monthReport(month: string, storeIds: string[], sessions: PendingSession[], deposits: DepositRow[]): MonthReport {
  const rows = new Map<string, MonthStoreRow>();
  const row = (id: string): MonthStoreRow => {
    let r = rows.get(id);
    if (!r) rows.set(id, (r = { establishment_id: id, counted_cents: 0, deposited_cents: 0, difference_cents: 0, sessions_count: 0, deposits_count: 0, pending_sessions: 0 }));
    return r;
  };
  for (const id of storeIds) row(id);
  const inMonth = sessions.filter((s) => isClosedSession(s) && s.closed_day.slice(0, 7) === month);
  const pend = new Set(pendingDeposits(inMonth, deposits).map((p) => p.session_id));
  for (const s of inMonth) {
    const r = row(s.establishment_id);
    r.counted_cents += s.counted_cents as number;
    r.sessions_count += 1;
    if (pend.has(s.id)) r.pending_sessions += 1;
  }
  for (const d of deposits) {
    if (d.status !== "active" || d.deposited_on.slice(0, 7) !== month) continue;
    const r = row(d.establishment_id);
    r.deposited_cents += d.amount_cents;
    r.deposits_count += 1;
  }
  const stores = [...rows.values()].map((r) => ({ ...r, difference_cents: r.counted_cents - r.deposited_cents })).sort((a, b) => (a.establishment_id < b.establishment_id ? -1 : 1));
  const total = stores.reduce(
    (t, r) => ({
      counted_cents: t.counted_cents + r.counted_cents,
      deposited_cents: t.deposited_cents + r.deposited_cents,
      difference_cents: t.difference_cents + r.difference_cents,
      sessions_count: t.sessions_count + r.sessions_count,
      deposits_count: t.deposits_count + r.deposits_count,
      pending_sessions: t.pending_sessions + r.pending_sessions,
    }),
    { counted_cents: 0, deposited_cents: 0, difference_cents: 0, sessions_count: 0, deposits_count: 0, pending_sessions: 0 },
  );
  return { month, stores, total };
}

// ---------------------------------------------------------------------------
// Database (thin: the rules above decide)
// ---------------------------------------------------------------------------

const svc = (c: MedusaContainer) => c.resolve<CashDepositModuleService>(CASH_DEPOSIT_MODULE);
const pgOf = (c: MedusaContainer) => c.resolve<Knex>(ContainerRegistrationKeys.PG_CONNECTION);
const iso = (v: unknown): string | null => (v ? new Date(v as string).toISOString() : null);
const num = (v: unknown): number => Math.round(Number(v) || 0);

const rowOf = (r: Record<string, unknown>): DepositRow => ({
  id: String(r.id),
  cash_session_id: String(r.cash_session_id),
  establishment_id: String(r.establishment_id),
  deposited_on: String(r.deposited_on),
  amount_cents: num(r.amount_cents),
  bank: String(r.bank ?? ""),
  account_last4: (r.account_last4 as string | null) ?? null,
  reference: (r.reference as string | null) ?? null,
  note: (r.note as string | null) ?? null,
  status: r.status === "void" ? "void" : "active",
  created_by: (r.created_by as string | null) ?? null,
  created_at: iso(r.created_at),
  updated_by: (r.updated_by as string | null) ?? null,
  void_reason: (r.void_reason as string | null) ?? null,
  voided_by: (r.voided_by as string | null) ?? null,
  voided_at: iso(r.voided_at),
});

export const viewOf = (d: DepositRow): DepositView => ({ ...d, amount: d.amount_cents / 100 });

/** The store's calendar day (YYYY-MM-DD) in the tenant's timezone. */
export function storeToday(now = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: tenant().timezone, year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
}

export async function listDeposits(container: MedusaContainer, f: { storeIds: string[] | null; sessionId?: string; month?: string }): Promise<DepositRow[]> {
  if (f.storeIds && !f.storeIds.length) return [];
  const where: Record<string, unknown> = {};
  if (f.storeIds) where.establishment_id = f.storeIds;
  if (f.sessionId) where.cash_session_id = f.sessionId;
  const rows = await svc(container).listCashDeposits(where as never, { take: 5000, order: { deposited_on: "DESC", created_at: "DESC" } });
  const all = (rows as unknown as Array<Record<string, unknown>>).map(rowOf);
  return f.month ? all.filter((d) => d.deposited_on.slice(0, 7) === f.month) : all;
}

export async function getDeposit(container: MedusaContainer, id: string): Promise<DepositRow | null> {
  const [r] = await svc(container).listCashDeposits({ id } as never, { take: 1 });
  return r ? rowOf(r as unknown as Record<string, unknown>) : null;
}

/** Closed sessions of the stores (optionally only those closed in a month), with the day they closed on in the store's calendar. */
export async function closedSessions(container: MedusaContainer, storeIds: string[] | null, month?: string): Promise<PendingSession[]> {
  if (storeIds && !storeIds.length) return [];
  const pg = pgOf(container);
  const tz = tenant().timezone;
  const q = pg("cash_session")
    .whereNull("deleted_at")
    .whereNotNull("closed_at")
    .whereIn("status", ["closed", "pending_approval"])
    .whereNotNull("counted_cents")
    .select("id", "establishment_id", "status", "closed_at", "counted_cents")
    .select(pg.raw("to_char(closed_at AT TIME ZONE ?, 'YYYY-MM-DD') AS closed_day", [tz]));
  if (storeIds) q.whereIn("establishment_id", storeIds);
  if (month) q.whereRaw("to_char(closed_at AT TIME ZONE ?, 'YYYY-MM') = ?", [tz, month]);
  const rows = (await q) as Array<Record<string, unknown>>;
  return rows.map((r) => ({
    id: String(r.id),
    establishment_id: String(r.establishment_id),
    status: String(r.status),
    closed_at: iso(r.closed_at),
    closed_day: String(r.closed_day),
    counted_cents: num(r.counted_cents),
  }));
}

export async function sessionFacts(container: MedusaContainer, id: string): Promise<SessionFacts | null> {
  const [r] = (await pgOf(container)("cash_session").whereNull("deleted_at").where({ id }).select("id", "establishment_id", "status", "closed_at", "counted_cents").limit(1)) as Array<Record<string, unknown>>;
  if (!r) return null;
  return { id: String(r.id), establishment_id: String(r.establishment_id), status: String(r.status), closed_at: iso(r.closed_at), counted_cents: r.counted_cents == null ? null : num(r.counted_cents) };
}

const audit = (container: MedusaContainer, action: string, d: DepositRow, actorId: string | null, after: unknown, before?: unknown) =>
  recordAudit(container, { actorId, action: action as AuditAction, entity: "cash_deposit", entityId: d.id, establishmentId: d.establishment_id, after, before });

const auditShape = (d: DepositRow) => ({ session: d.cash_session_id, on: d.deposited_on, amount: d.amount_cents / 100, bank: d.bank, last4: d.account_last4, reference: d.reference, status: d.status, reason: d.void_reason });

export async function createDeposit(container: MedusaContainer, session: SessionFacts, input: DepositInput, actorId: string | null): Promise<DepositRow> {
  const existing = await listDeposits(container, { storeIds: null, sessionId: session.id });
  assertCanDeposit(session, existing, input.amount_cents);
  const created = await svc(container).createCashDeposits({ cash_session_id: session.id, establishment_id: session.establishment_id, ...input, status: "active", created_by: actorId, updated_by: actorId } as never);
  const row = rowOf(created as unknown as Record<string, unknown>);
  await audit(container, "cash.deposit", row, actorId, auditShape(row));
  return row;
}

export async function editDeposit(container: MedusaContainer, current: DepositRow, session: SessionFacts, input: DepositInput, actorId: string | null): Promise<DepositRow> {
  assertEditable(current);
  const existing = await listDeposits(container, { storeIds: null, sessionId: current.cash_session_id });
  assertCanDeposit(session, existing, input.amount_cents, current.id);
  const [updated] = (await svc(container).updateCashDeposits([{ id: current.id, ...input, updated_by: actorId }] as never)) as unknown as Array<Record<string, unknown>>;
  const row = rowOf(updated);
  await audit(container, "cash.deposit_edit", row, actorId, auditShape(row), auditShape(current));
  return row;
}

export async function voidDeposit(container: MedusaContainer, current: DepositRow, reason: string, actorId: string | null): Promise<DepositRow> {
  assertEditable(current);
  const [updated] = (await svc(container).updateCashDeposits([{ id: current.id, status: "void", void_reason: reason, voided_by: actorId, voided_at: new Date(), updated_by: actorId }] as never)) as unknown as Array<Record<string, unknown>>;
  const row = rowOf(updated);
  await audit(container, "cash.deposit_void", row, actorId, auditShape(row), auditShape(current));
  return row;
}

// ---------------------------------------------------------------------------
// Answers for the panel (dollars; the rules above work in cents)
// ---------------------------------------------------------------------------

export const pendingView = (p: PendingRow) => ({
  session_id: p.session_id,
  establishment_id: p.establishment_id,
  closed_at: p.closed_at,
  closed_day: p.closed_day,
  status: p.status,
  needs_approval: p.needs_approval,
  counted: p.counted_cents / 100,
  deposited: p.deposited_cents / 100,
  pending: p.pending_cents / 100,
  deposits_count: p.deposits_count,
});

const monthPart = (r: Omit<MonthStoreRow, "establishment_id">) => ({
  counted: r.counted_cents / 100,
  deposited: r.deposited_cents / 100,
  difference: r.difference_cents / 100,
  sessions_count: r.sessions_count,
  deposits_count: r.deposits_count,
  pending_sessions: r.pending_sessions,
});

export const reportView = (r: MonthReport) => ({
  month: r.month,
  stores: r.stores.map((s) => ({ establishment_id: s.establishment_id, ...monthPart(s) })),
  total: monthPart(r.total),
});
