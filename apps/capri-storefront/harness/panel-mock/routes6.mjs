// Sexto lote (F5 «Caja y cobros diarios»): API simulada FIEL de caja, cobros, aprobaciones y depósitos, con estado y escrituras.
//   · /admin/pos/cash-sessions — con el campo REAL `diff` (el mock viejo decía `difference`) y dos cajas abiertas desde
//     noviembre (el mundo simulado tiene 2 tiendas; en producción son 3). POST …/close, …/movement, …/approve, POST abrir.
//   · /admin/pos/cash-deposits (+ /pending, /report, /:id, /:id/void) con las MISMAS reglas que lib/cash-deposit.ts
//     (solo cajas cerradas, no pasar de lo contado, últimos 4 dígitos, anular con motivo).
//   · POST /admin/pos/sales/:id/payments — cobrar un saldo baja el saldo de la venta del mundo.
//   · POST /admin/pos/discount-approvals/:id/decide.
//   · GET /admin/store-costs/breakdown — el desglose en la cascada (P1), sobre el mismo `pnl` del mock.
// `f5.calls` guarda cada escritura (método, ruta, cuerpo) para comparar «mismas llamadas, mismos cuerpos».
import { SALES, STORES } from "./world.mjs";
import { pnl } from "./routes2.mjs";
const j = (b, s = 200) => ({ status: s, contentType: "application/json", body: JSON.stringify(b) });
const bad = (reason, status = 422, extra = {}) => j({ type: "invalid_data", reason, ...extra }, status);
export const f5 = { calls: [], fail: false };
const person = (id, name, code) => ({ id, name, code });
const DAN = person("u_2", "Daniela Ruiz", "DAN"), MAR = person("u_3", "Marilin García", "MAR");
const mkSession = (o) => ({ terminal_id: null, opened_by: "u_2", opened_by_person: DAN, opened_signature: "DR", opening_note: null, closed_by: null, closed_by_person: null, closed_signature: null, closed_at: null, counted: null, diff: null, note: null, approval_signature: null, approved_by: null, approved_by_person: null, approved_at: null, cash_in_sales: 0, cash_payments_count: 0, refunds: 0, manual_in: 0, manual_out: 0, movements: [], ...o });
export const state = {
  sessions: [
    mkSession({ id: "cs_open_a", establishment_id: "est_01", status: "open", opened_at: "2026-11-03T15:00:00.000Z", opening: 150, expected: 1432.5, cash_in_sales: 1282.5, cash_payments_count: 31, opened_by: "u_3", opened_by_person: MAR,
      movements: [{ id: "m_a1", session_id: "cs_open_a", kind: "in", amount: 150, amount_cents: 15000, category: "opening_float", auto: true, note: null, created_by: "u_3", by: MAR, created_at: "2026-11-03T15:00:00.000Z", sale_id: null, terminal_id: "t_est_01", terminal_code: "T1" }, { id: "m_a2", session_id: "cs_open_a", kind: "in", amount: 1282.5, amount_cents: 128250, category: "sale_payment", auto: true, note: "Op1-000012", created_by: "u_3", by: MAR, created_at: "2026-11-03T18:00:00.000Z", sale_id: "s1", terminal_id: "t_est_01", terminal_code: "T1" }] }),
    mkSession({ id: "cs_open_b", establishment_id: "est_02", status: "open", opened_at: "2026-11-20T14:00:00.000Z", opening: 200, expected: 980, cash_in_sales: 780, cash_payments_count: 12 }),
    mkSession({ id: "cs_closed_1", establishment_id: "est_02", status: "closed", opened_at: "2026-10-30T13:00:00.000Z", closed_at: "2026-10-30T23:00:00.000Z", closed_by: "u_2", closed_by_person: DAN, closed_signature: "DR", opening: 200, expected: 1180, counted: 1177.5, diff: -2.5, cash_in_sales: 980, note: "Faltan $2.50 de cambio" }),
    mkSession({ id: "cs_closed_2", establishment_id: "est_01", status: "closed", opened_at: "2026-10-29T14:00:00.000Z", closed_at: "2026-10-29T23:00:00.000Z", closed_by: "u_3", closed_by_person: MAR, closed_signature: "MG", opening: 150, expected: 640, counted: 640, diff: 0, cash_in_sales: 490 }),
    mkSession({ id: "cs_closed_3", establishment_id: "est_01", status: "closed", opened_at: "2026-10-28T14:00:00.000Z", closed_at: "2026-10-28T23:00:00.000Z", closed_by: "u_3", closed_by_person: MAR, closed_signature: "MG", opening: 150, expected: 300, counted: 300, diff: 0, cash_in_sales: 150 }),
    mkSession({ id: "cs_pend", establishment_id: "est_02", status: "pending_approval", opened_at: "2026-10-27T13:00:00.000Z", closed_at: "2026-10-27T23:00:00.000Z", closed_by: "u_2", closed_by_person: DAN, closed_signature: "DR", opening: 200, expected: 500, counted: 460, diff: -40, cash_in_sales: 300, note: "Diferencia sin explicar" }),
  ],
  deposits: [
    { id: "cdep_1", cash_session_id: "cs_closed_2", establishment_id: "est_01", deposited_on: "2026-10-30", amount: 400, amount_cents: 40000, bank: "Banco Popular", account_last4: "4821", reference: "Pap. 0091", note: null, status: "active", created_by: "u_owner", created_at: "2026-10-30T20:00:00.000Z", updated_by: "u_owner", void_reason: null, voided_by: null, voided_at: null },
    { id: "cdep_2", cash_session_id: "cs_closed_3", establishment_id: "est_01", deposited_on: "2026-10-29", amount: 300, amount_cents: 30000, bank: "Banco Popular", account_last4: "4821", reference: "Pap. 0077", note: null, status: "void", created_by: "u_owner", created_at: "2026-10-29T20:00:00.000Z", updated_by: "u_owner", void_reason: "Importe mal digitado", voided_by: "u_owner", voided_at: "2026-10-30T10:00:00.000Z" },
  ],
  decided: {},
};
const closedDay = (s) => (s.closed_at || "").slice(0, 10);
const isClosed = (s) => (s.status === "closed" || s.status === "pending_approval") && s.closed_at && s.counted != null;
const cents = (v) => Math.round(Number(v) * 100);
const active = (sid, except) => state.deposits.filter((d) => d.status === "active" && d.cash_session_id === sid && d.id !== except).reduce((a, d) => a + d.amount_cents, 0);
const inScope = (q, id) => !q.store || q.store === id;
function pending(q) {
  const rows = state.sessions.filter((s) => isClosed(s) && s.counted > 0 && inScope(q, s.establishment_id)).map((s) => ({ s, dep: active(s.id) })).filter(({ s, dep }) => dep < cents(s.counted))
    .map(({ s, dep }) => ({ session_id: s.id, establishment_id: s.establishment_id, closed_at: s.closed_at, closed_day: closedDay(s), status: s.status, needs_approval: s.status === "pending_approval", counted: s.counted, deposited: dep / 100, pending: (cents(s.counted) - dep) / 100, deposits_count: state.deposits.filter((d) => d.status === "active" && d.cash_session_id === s.id).length }))
    .sort((a, b) => a.closed_at.localeCompare(b.closed_at));
  return { pending: rows, total_pending: Math.round(rows.reduce((a, r) => a + r.pending * 100, 0)) / 100 };
}
function report(q) {
  const month = q.month || "2026-12";
  const by = new Map(STORES.filter((s) => inScope(q, s.id)).map((s) => [s.id, { establishment_id: s.id, counted: 0, deposited: 0, difference: 0, sessions_count: 0, deposits_count: 0, pending_sessions: 0 }]));
  for (const s of state.sessions) if (isClosed(s) && closedDay(s).startsWith(month) && by.has(s.establishment_id)) { const r = by.get(s.establishment_id); r.counted += s.counted; r.sessions_count += 1; if (active(s.id) < cents(s.counted)) r.pending_sessions += 1; }
  for (const d of state.deposits) if (d.status === "active" && d.deposited_on.startsWith(month) && by.has(d.establishment_id)) { const r = by.get(d.establishment_id); r.deposited += d.amount; r.deposits_count += 1; }
  const stores = [...by.values()].map((r) => ({ ...r, counted: Math.round(r.counted * 100) / 100, deposited: Math.round(r.deposited * 100) / 100, difference: Math.round((r.counted - r.deposited) * 100) / 100 }));
  const sum = (k) => Math.round(stores.reduce((a, r) => a + r[k] * 100, 0)) / 100;
  return { report: { month, stores, total: { counted: sum("counted"), deposited: sum("deposited"), difference: sum("difference"), sessions_count: stores.reduce((a, r) => a + r.sessions_count, 0), deposits_count: stores.reduce((a, r) => a + r.deposits_count, 0), pending_sessions: stores.reduce((a, r) => a + r.pending_sessions, 0) } } };
}
function breakdown(q) {
  const month = q.month || "2026-12"; const P = pnl(month);
  const st = q.store ? P.stores.find((s) => s.establishment_id === q.store) : null;
  const T = st || P.total; const w = st ? st.waterfall : P.total.waterfall;
  const cogs = w.cogs;
  return { month, store: q.store || null, calendar: { is_current: true, left: 25, days: 31 }, waterfall: w, totals: { ...T, fixed: T.fixed, shared: T.shared ?? 0, contribution: T.contribution, contribution_pct: T.contribution_pct, break_even: T.break_even ?? null, result: T.result },
    stores: P.stores.map((s) => ({ id: s.establishment_id, code: s.code, name: s.name, waterfall: s.waterfall, result: s.result })),
    sales: { count: T.sales_count ?? 0, web_count: 0 }, cogs: { frames: Math.round(cogs * 0.45 * 100) / 100, lenses: Math.round(cogs * 0.4 * 100) / 100, treatments: Math.round(cogs * 0.1 * 100) / 100, per_sale: 0, per_order: 0, total: cogs, adjust: Math.round((cogs - (Math.round(cogs * 0.45 * 100) + Math.round(cogs * 0.4 * 100) + Math.round(cogs * 0.1 * 100)) / 100) * 100) / 100 },
    fees: { web: 0, by_method: [{ method_code: "card", fee: Math.round(w.variable.payment_fee * 100) / 100 }], total: w.variable.payment_fee, adjust: 0 }, commissions: { sellers: [{ seller_code: "DAN", net_sales: 1000, pct: 5, commission: w.variable.seller_commission }], total: w.variable.seller_commission, adjust: 0 }, items: [] };
}
const body = () => { try { return JSON.parse(globalThis.__body || "{}"); } catch { return {}; } };
export const hooks = [
  (m, p, q, route) => {
    if (f5.fail && /^\/admin\/pos\/(cash-|sales|discount)/.test(p) && m === "GET") return j({ message: "boom" }, 500);
    let r;
    if (p === "/admin/pos/cash-sessions" && m === "GET") { const l = state.sessions.filter((s) => inScope(q, s.establishment_id)).slice().sort((a, b) => b.opened_at.localeCompare(a.opened_at)); return j({ sessions: l.slice(0, Number(q.limit) || 30) }); }
    if (p === "/admin/pos/cash-sessions" && m === "POST") { const b = body(); f5.calls.push({ m, p, b }); const s = mkSession({ id: `cs_new_${state.sessions.length}`, establishment_id: b.store, status: "open", opened_at: new Date().toISOString(), opening: Number(b.opening) || 0, expected: Number(b.opening) || 0, opened_signature: b.signature }); state.sessions.unshift(s); return j({ session: s }); }
    if ((r = p.match(/^\/admin\/pos\/cash-sessions\/([^/]+)\/close$/)) && m === "POST") {
      const b = body(); f5.calls.push({ m, p, b }); const s = state.sessions.find((x) => x.id === r[1]); if (!s) return bad("cash_not_found", 404);
      const counted = Number(b.counted); const diff = Math.round((counted - s.expected) * 100) / 100;
      Object.assign(s, { counted, diff, closed_at: new Date().toISOString(), closed_by: "u_owner", closed_signature: b.signature, note: b.note || null, status: diff === 0 || b.approval_signature ? "closed" : "pending_approval", approval_signature: b.approval_signature || null, closed_by_person: person("u_owner", "Dueño", null) });
      return j({ session: s });
    }
    if ((r = p.match(/^\/admin\/pos\/cash-sessions\/([^/]+)\/approve$/)) && m === "POST") { const b = body(); f5.calls.push({ m, p, b }); const s = state.sessions.find((x) => x.id === r[1]); Object.assign(s, { status: "closed", approval_signature: b.approval_signature }); return j({ session: s }); }
    if ((r = p.match(/^\/admin\/pos\/cash-sessions\/([^/]+)\/movement$/)) && m === "POST") { const b = body(); f5.calls.push({ m, p, b }); return j({ session: state.sessions.find((x) => x.id === r[1]) }); }
    if (p === "/admin/pos/cash-deposits/pending" && m === "GET") return j(pending(q));
    if (p === "/admin/pos/cash-deposits/report" && m === "GET") return j(report(q));
    if (p === "/admin/pos/cash-deposits" && m === "GET") return j({ deposits: state.deposits.filter((d) => inScope(q, d.establishment_id) && (!q.month || d.deposited_on.startsWith(q.month)) && (!q.session || d.cash_session_id === q.session)) });
    if (p === "/admin/pos/cash-deposits" && m === "POST") {
      const b = body(); f5.calls.push({ m, p, b }); const s = state.sessions.find((x) => x.id === b.session_id); if (!s) return bad("cash_not_found", 404);
      if (!isClosed(s)) return bad("deposit_session_open", 409); const c = cents(b.amount);
      if (!(c > 0)) return bad("deposit_bad_amount"); if (!String(b.bank || "").trim()) return bad("deposit_bank_required");
      if (String(b.account_last4 || "").replace(/\D/g, "").length > 4) return bad("deposit_account_too_long");
      if (c > cents(s.counted) - active(s.id)) return bad("deposit_exceeds_count");
      const d = { id: `cdep_${state.deposits.length + 1}`, cash_session_id: s.id, establishment_id: s.establishment_id, deposited_on: b.deposited_on, amount: c / 100, amount_cents: c, bank: String(b.bank).trim(), account_last4: b.account_last4 || null, reference: b.reference || null, note: b.note || null, status: "active", created_by: "u_owner", created_at: new Date().toISOString(), updated_by: "u_owner", void_reason: null, voided_by: null, voided_at: null };
      state.deposits.unshift(d); return j({ deposit: d });
    }
    if ((r = p.match(/^\/admin\/pos\/cash-deposits\/([^/]+)\/void$/)) && m === "POST") { const b = body(); f5.calls.push({ m, p, b }); const d = state.deposits.find((x) => x.id === r[1]); if (!d) return bad("deposit_not_found", 404); if (d.status === "void") return bad("deposit_already_void", 409); if (String(b.reason || "").trim().length < 3) return bad("deposit_void_reason_required"); Object.assign(d, { status: "void", void_reason: b.reason, voided_by: "u_owner", voided_at: new Date().toISOString() }); return j({ deposit: d }); }
    if ((r = p.match(/^\/admin\/pos\/cash-deposits\/([^/]+)$/)) && m === "POST") { const b = body(); f5.calls.push({ m, p, b }); const d = state.deposits.find((x) => x.id === r[1]); if (!d) return bad("deposit_not_found", 404); const s = state.sessions.find((x) => x.id === d.cash_session_id); const c = cents(b.amount); if (c > cents(s.counted) - active(s.id, d.id)) return bad("deposit_exceeds_count"); Object.assign(d, { amount: c / 100, amount_cents: c, deposited_on: b.deposited_on ?? d.deposited_on, bank: b.bank ?? d.bank, account_last4: b.account_last4 ?? null, reference: b.reference ?? null, note: b.note ?? null }); return j({ deposit: d }); }
    if ((r = p.match(/^\/admin\/pos\/sales\/([^/]+)\/payments$/)) && m === "POST") {
      const b = body(); f5.calls.push({ m, p, b }); const s = SALES.find((x) => (x.sale_id || x.order_id) === r[1]); if (!s) return bad("sale_not_found", 404);
      const paid = (b.payments || []).reduce((a, x) => a + Number(x.amount || 0), 0); s.balance = Math.max(0, Math.round((s.balance - paid) * 100) / 100); s.paid = Math.round((s.paid + paid) * 100) / 100;
      return j({ sale: { id: r[1], balance: s.balance, paid: s.paid, total: s.total, status: "completed" } });
    }
    if ((r = p.match(/^\/admin\/pos\/discount-approvals\/([^/]+)\/decide$/)) && m === "POST") { const b = body(); f5.calls.push({ m, p, b }); state.decided[r[1]] = b.decision; return j({ approval: { id: r[1], status: b.decision } }); }
    if (p === "/admin/store-costs/breakdown" && m === "GET") return j(breakdown(q));
    return null;
  },
];
