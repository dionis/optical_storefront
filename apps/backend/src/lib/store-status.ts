import type { MedusaContainer } from "@medusajs/framework/types";
import { ContainerRegistrationKeys } from "@medusajs/framework/utils";
import type { Knex } from "@mikro-orm/knex";
import { localParts } from "./alerts";
import { listSessions } from "./cash";
import type { EstablishmentRow } from "./establishments";
import { listApprovals, listClaims, listSales, listTerminals, type ClaimRow, type SaleRow } from "./pos-data";
import { readyToHand, type ReadySale } from "./ready-orders";
import { displayIdsOfOrders, saleRefsOf, type SaleRef } from "./sale-refs";
import { salesBreakdown, salesSummary, type Summary } from "./sales-analytics";
import { listSellers } from "./sellers";
import { tenant } from "./tenant";

/**
 * Store status: one store right now, for its owner and managers — sales today
 * against the day before, week and month; who is selling; each till with its
 * register; what is waiting on someone (approvals, void requests, balances,
 * insurers, orders back from the lab); the latest sales; and a short list of
 * what needs attention. Read-only: every action stays in its own tab.
 *
 * F16 · «Pendiente» y su lista salen de la MISMA función: `pending.voids` es `void_rows.length` y `pending.insurance_claims` es
 * `insurance_rows.length` (la lista en memoria de la que sale la cifra, no una segunda consulta); `pending.approvals` cuenta solo
 * aprobaciones vivas (`isLiveApproval`, lib/pos-data.ts: pendiente Y no vencida, igual que la franja «Ahora mismo»).
 */

/** Register open longer than this is flagged: it was probably not closed last night. */
export const LONG_OPEN_REGISTER_HOURS = 14;

/**
 * The register a till works on. Since the owner made the register STORE-wide
 * (lib/cash.ts: sessions carry `terminal_id: null`), every active till shows
 * the same open session — `shared: true` says so, and the panel counts its
 * money once, not per till.
 */
export interface RegisterView {
  id: string;
  opened_at: string;
  opening: number;
  expected: number;
  cash_in_sales: number;
  /** True when this is the store's single register (terminal_id null), seen from every till. */
  shared: boolean;
}

export interface TillStatus {
  id: string;
  code: string;
  name: string | null;
  is_active: boolean;
  register: RegisterView | null;
  /** Seller records assigned to it. */
  sellers: Array<{ id: string; code: string; name: string; active: boolean }>;
}

export interface SellerStatus {
  id: string;
  code: string;
  name: string;
  active: boolean;
  /** A panel user sells at the counter with this record. */
  has_user: boolean;
  terminal_code: string | null;
  today_total: number;
  today_count: number;
}

export type AttentionKind =
  | "no_active_till"
  | "register_open_long"
  | "approvals_pending"
  | "voids_requested"
  | "ready_to_hand"
  | "counter_seller_inactive"
  | "till_without_register";

export interface Attention {
  kind: AttentionKind;
  /** How many things, or hours for register_open_long. */
  n: number;
  /** Code of the till or seller concerned, when it is one. */
  ref?: string;
  tone: "bad" | "warn" | "info";
}

/**
 * What needs someone's attention in the store, most urgent first. Pure: the
 * route passes what it loaded. `now` is injectable for tests.
 */
export function storeAttention(
  input: {
    tills: Array<Pick<TillStatus, "code" | "is_active" | "register">>;
    sellers: Array<Pick<SellerStatus, "code" | "active" | "has_user">>;
    approvals_pending: number;
    voids_requested: number;
    ready: number;
  },
  now = new Date()
): Attention[] {
  const out: Attention[] = [];
  const active = input.tills.filter((t) => t.is_active);
  if (!active.length) out.push({ kind: "no_active_till", n: 0, tone: "bad" });
  const seen = new Set<string>();
  for (const t of input.tills) {
    if (!t.register || seen.has(t.register.id)) continue;
    seen.add(t.register.id);
    const hours = Math.floor((now.getTime() - Date.parse(t.register.opened_at)) / 3_600_000);
    // A shared (store-wide) register is one warning for the store, not one per till.
    if (hours >= LONG_OPEN_REGISTER_HOURS) out.push({ kind: "register_open_long", n: hours, ref: t.register.shared ? undefined : t.code, tone: "bad" });
  }
  if (input.approvals_pending) out.push({ kind: "approvals_pending", n: input.approvals_pending, tone: "warn" });
  if (input.voids_requested) out.push({ kind: "voids_requested", n: input.voids_requested, tone: "warn" });
  // A user who sells with an inactive record is locked out of the counter.
  for (const s of input.sellers) if (s.has_user && !s.active) out.push({ kind: "counter_seller_inactive", n: 0, ref: s.code, tone: "warn" });
  if (input.ready) out.push({ kind: "ready_to_hand", n: input.ready, tone: "info" });
  const closed = active.filter((t) => !t.register).length;
  if (active.length && closed === active.length) out.push({ kind: "till_without_register", n: closed, tone: "info" });
  return out;
}

/** F16 · A void requested and not yet confirmed: one row of `pending.void_rows`. Money in dollars. */
export interface VoidRow {
  sale_id: string;
  /** Till ticket number. */
  number: string;
  /** Medusa's order number; null when it could not be read. */
  display_id: number | null;
  total: number;
  /** ISO time the void was requested. */
  requested_at: string;
  /** Name of the seller of the sale (their seller record); null when the sale has none or it is not of this store. */
  seller_name: string | null;
}

/** F16 · A claim an insurer still owes: one row of `pending.insurance_rows`. Only insurer, folio and amount: no clinical data. */
export interface InsuranceRow {
  claim_id: string;
  sale_id: string;
  number: string | null;
  display_id: number | null;
  insurer: string;
  /** What the insurer covers and has not paid (dollars). */
  amount_due: number;
  status: string;
  created_at: string;
}

/** The sales with a void requested, oldest request first (it is the filter `pending.voids` counts). Pure. */
export function voidRowsOf(sales: readonly SaleRow[], sellerName: (code: string) => string | null, display: ReadonlyMap<string, number>): VoidRow[] {
  return sales
    .filter((s) => s.void_requested_at)
    .map((s) => ({
      sale_id: s.id,
      number: s.number,
      display_id: s.order_id ? display.get(s.order_id) ?? null : null,
      total: s.total,
      requested_at: s.void_requested_at as string,
      seller_name: s.seller_code ? sellerName(s.seller_code.toUpperCase()) : null,
    }))
    .sort((a, b) => (a.requested_at < b.requested_at ? -1 : a.requested_at > b.requested_at ? 1 : a.sale_id < b.sale_id ? -1 : 1));
}

/** The claims an insurer still owes (`pending` or `submitted`) — the set `pending.insurance_claims` counts — newest first. Pure. */
export function insuranceRowsOf(claims: readonly ClaimRow[], refs: ReadonlyMap<string, SaleRef>): InsuranceRow[] {
  return claims
    .filter((c) => c.status === "pending" || c.status === "submitted")
    .map((c) => ({
      claim_id: c.id,
      sale_id: c.sale_id,
      number: refs.get(c.sale_id)?.number ?? null,
      display_id: refs.get(c.sale_id)?.display_id ?? null,
      insurer: c.payer_name,
      amount_due: c.covered,
      status: c.status,
      created_at: c.created_at,
    }));
}

export interface StoreStatus {
  store: { id: string; code: string; name: string; is_active: boolean };
  today: Summary;
  /** The day before, for the comparison. */
  yesterday: Summary;
  week: Summary;
  month: Summary;
  balance_due: number;
  insurance_due: number;
  tills: TillStatus[];
  /** The store's open register (store-wide session), null when none is open. */
  register: RegisterView | null;
  sellers: SellerStatus[];
  pending: {
    /** Live approvals only: `status` pending and not expired (isLiveApproval). */
    approvals: number;
    voids: number;
    /** F16: exactly the sales `voids` counts; `void_rows.length === voids`. */
    void_rows: VoidRow[];
    with_balance: { count: number; amount: number };
    insurance_claims: number;
    /** F16: exactly the claims `insurance_claims` counts; `insurance_rows.length === insurance_claims`. */
    insurance_rows: InsuranceRow[];
    /**
     * F16: Σ `amount_due` of `insurance_rows`, dollars. The top-level `insurance_due` comes from another read (the SQL sum of
     * every pending/submitted claim of the store, no cap): the two agree unless the store has over 500 open claims (listClaims' cap).
     */
    insurance_amount: number;
    ready: ReadySale[];
  };
  recent: Array<{ id: string; number: string; seller_code: string | null; terminal_code: string | null; total: number; balance: number; status: string; delivered: boolean; created_at: string }>;
  attention: Attention[];
}

export async function storeStatus(container: MedusaContainer, store: EstablishmentRow): Promise<StoreStatus> {
  const tz = tenant().timezone;
  const today = localParts(new Date(), tz);
  const back = (days: number) => new Date(Date.parse(`${today.date}T00:00:00Z`) - days * 86400_000).toISOString().slice(0, 10);
  const weekStart = back((today.weekday + 6) % 7); // Monday
  const monthStart = `${today.date.slice(0, 8)}01`;
  const base = { to: today.date, stores: [store.id], sellers: null };

  const [d, w, m, bySeller, tills, sessions, allSellers, approvals, claims, recentSales, openSales] = await Promise.all([
    salesSummary(container, { ...base, from: today.date }),
    salesSummary(container, { ...base, from: weekStart }),
    salesSummary(container, { ...base, from: monthStart }),
    salesBreakdown(container, { ...base, from: today.date }, "seller", 100),
    listTerminals(container, [store.id]),
    listSessions(container, [store.id], 50),
    listSellers(container),
    listApprovals(container, { status: "pending", establishmentIds: [store.id] }, 200),
    listClaims(container, { establishmentIds: [store.id] }),
    listSales(container, { establishmentIds: [store.id] }, 10),
    listSales(container, { establishmentIds: [store.id], status: "completed" }, 300),
  ]);

  const live = sessions.filter((s) => !s.closed_at);
  const open = new Map(live.filter((s) => s.terminal_id).map((s) => [s.terminal_id, s]));
  const view = (s: (typeof live)[number], shared: boolean): RegisterView => ({ id: s.id, opened_at: s.opened_at, opening: s.opening, expected: s.expected, cash_in_sales: s.cash_in_sales, shared });
  // The store-wide session (terminal_id null) is THE register of every active
  // till: before, it matched no till and the screen said "closed" with the
  // drawer open and money in it.
  const storeSession = live.find((s) => !s.terminal_id) ?? null;
  const storeRegister = storeSession ? view(storeSession, true) : null;
  const sellers = allSellers.filter((s) => s.establishment_id === store.id);
  const tillCode = new Map(tills.map((t) => [t.id, t.code]));
  const todayByCode = new Map(bySeller.map((r) => [String(r.key ?? "").toUpperCase(), r]));

  const tillRows: TillStatus[] = tills
    .slice()
    .sort((a, b) => a.code.localeCompare(b.code, undefined, { numeric: true }))
    .map((t) => {
      const s = open.get(t.id);
      return {
        id: t.id,
        code: t.code,
        name: t.name,
        is_active: t.is_active,
        register: s ? view(s, false) : t.is_active ? storeRegister : null,
        sellers: sellers.filter((x) => x.terminal_id === t.id).map((x) => ({ id: x.id, code: x.code, name: x.name, active: x.active })),
      };
    });

  const sellerRows: SellerStatus[] = sellers
    .map((s) => {
      const r = todayByCode.get(s.code);
      return {
        id: s.id,
        code: s.code,
        name: s.name,
        active: s.active,
        has_user: Boolean(s.user_id),
        terminal_code: s.terminal_id ? tillCode.get(s.terminal_id) ?? null : null,
        today_total: r?.total ?? 0,
        today_count: r?.count ?? 0,
      };
    })
    .sort((a, b) => b.today_total - a.today_total || Number(b.active) - Number(a.active) || a.name.localeCompare(b.name, "es"));

  const withBalance = openSales.filter((s) => s.balance > 0);
  const pg = container.resolve<Knex>(ContainerRegistrationKeys.PG_CONNECTION);
  const sellerNames = new Map(sellers.map((x) => [x.code.toUpperCase(), x.name]));
  const voidSales = openSales.filter((s) => s.void_requested_at);
  const insuranceOpen = claims.filter((c) => c.status === "pending" || c.status === "submitted");
  const [ready, display, refs] = await Promise.all([
    readyToHand(container, openSales),
    displayIdsOfOrders(pg, voidSales.map((s) => s.order_id)),
    saleRefsOf(pg, insuranceOpen.map((c) => c.sale_id)),
  ]);
  // F16: the figure IS the length of the list; both come from the same in-memory filter.
  const voidRows = voidRowsOf(voidSales, (code) => sellerNames.get(code) ?? null, display);
  const insuranceRows = insuranceRowsOf(insuranceOpen, refs);
  const voids = voidRows.length;
  const insuranceClaims = insuranceRows.length;

  return {
    store: { id: store.id, code: store.code, name: store.name, is_active: store.is_active },
    today: d.current,
    yesterday: d.previous,
    week: w.current,
    month: m.current,
    balance_due: m.balance_due,
    insurance_due: m.insurance_due,
    tills: tillRows,
    register: storeRegister,
    sellers: sellerRows,
    pending: {
      approvals: approvals.length,
      voids,
      void_rows: voidRows,
      with_balance: { count: withBalance.length, amount: Math.round(withBalance.reduce((a, s) => a + s.balance, 0) * 100) / 100 },
      insurance_claims: insuranceClaims,
      insurance_rows: insuranceRows,
      insurance_amount: Math.round(insuranceRows.reduce((a, r) => a + Math.round(r.amount_due * 100), 0)) / 100,
      ready,
    },
    recent: recentSales.map((s) => ({
      id: s.id,
      number: s.number,
      seller_code: s.seller_code,
      terminal_code: s.terminal_id ? tillCode.get(s.terminal_id) ?? null : null,
      total: s.total,
      balance: s.balance,
      status: s.status,
      delivered: Boolean(s.delivered_at),
      created_at: s.created_at,
    })),
    attention: storeAttention({ tills: tillRows, sellers: sellerRows, approvals_pending: approvals.length, voids_requested: voids, ready: ready.length }),
  };
}
