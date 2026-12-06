// API simulada F1 (auditoría del panel). Sin servidores reales. Datos del mundo simulado (world.mjs).
import fs from "node:fs";
import { respond as base21, install, S as S21 } from "./t21/mock21.mjs";
import { STORES, SELLERS, SALES, TODAY, inRange, sum, figures } from "./world.mjs";
import { hooks as HOOKS2 } from "./routes2.mjs";
import { hooks as HOOKS3 } from "./routes3.mjs";
import { hooks as HOOKS4, ROLES, accessOf } from "./routes4.mjs";
import { hooks as HOOKS5, f4 } from "./routes5.mjs";
import { hooks as HOOKS6 } from "./routes6.mjs";
import { hooks as HOOKS7 } from "./routes7.mjs";
import { hooks as HOOKS8 } from "./routes8.mjs";
export { install };
const j = (b, s = 200) => ({ status: s, contentType: "application/json", body: JSON.stringify(b) });
export const mode = { fail: false, empty: false, role: "owner" };
const EXTRA = (() => { try { return JSON.parse(fs.readFileSync(new URL("./extra.json", import.meta.url))); } catch { return {}; } })();
const days = (from, to) => { const out = []; for (let t = Date.parse(from + "T12:00:00Z"); t <= Date.parse(to + "T12:00:00Z"); t += 864e5) out.push(new Date(t).toISOString().slice(0, 10)); return out; };
const shift = (d, n) => new Date(Date.parse(d + "T12:00:00Z") + n * 864e5).toISOString().slice(0, 10);
const storeOf = (q) => (q.stores && q.stores !== "all" ? q.stores : q.store && q.store !== "all" ? q.store : q.establishment_id || "");
const label = (id) => (id === "web" ? { label: "Tienda en línea", color: "#2D3A8C" } : STORES.find((s) => s.id === id) ? { label: STORES.find((s) => s.id === id).name, color: STORES.find((s) => s.id === id).color } : { label: null, color: null });

function insights(q) {
  const from = q.from || "2026-11-01", to = q.to || TODAY, st = storeOf(q);
  const list = SALES.filter((s) => inRange(s, from, to, st));
  const span = days(from, to).length; const pf = shift(from, -span), pt = shift(from, -1);
  const prev = SALES.filter((s) => inRange(s, pf, pt, st));
  const grain = span > 62 ? "month" : span > 1 ? "day" : "hour";
  const series = days(from, to).map((d) => { const l = list.filter((s) => s._day === d); const f = figures(l); return { bucket: d, sales: f.sales, profit: f.profit, commission: f.commission, count: f.count, units: f.units }; });
  const group = (keyf) => { const m = new Map(); for (const s of list) { const k = keyf(s); if (!m.has(k)) m.set(k, []); m.get(k).push(s); } const tot = list.length ? sum(list, (s) => s.total) : 1; return [...m.entries()].map(([key, l]) => ({ ...figures(l), key, ...(q.by === "establishment" ? label(key) : { label: null, color: null }), share: Math.round(sum(l, (s) => s.total) / tot * 1000) / 10 })).sort((a, b) => b.sales - a.sales); };
  const bySeller = group((s) => s.seller_code || "web").map((r) => ({ ...r, label: SELLERS.find((x) => x.code === r.key)?.name || "Tienda en línea" }));
  const byEst = group((s) => s._store).map((r) => ({ ...r, ...label(r.key) }));
  const byProduct = group((s) => s.frame_brand).map((r) => ({ ...r, label: r.key }));
  const by = q.by || "seller"; const rows = by === "establishment" ? byEst : by === "product" ? byProduct : bySeller;
  return { access: accessOf(mode.role), filter: { from, to }, grain, by, totals: figures(list), previous: figures(prev), previous_range: { from: pf, to: pt }, series, rows, compare: [], breakdowns: { seller: { rows: bySeller, compare: [] }, establishment: { rows: byEst, compare: [] }, product: { rows: byProduct, compare: [] } }, missing_cost_lines: list.filter((s) => s.missing_cost).length, cost_rules_missing: false, truncated: false };
}
function salesList(q) {
  const from = q.from || "2026-11-01", to = q.to || TODAY, st = storeOf(q);
  let list = SALES.filter((s) => inRange(s, from, to, st));
  if (q.pending) list = SALES.filter((s) => s.balance > 0 && (!st || s._store === st));
  const page = Number(q.page) || 0, limit = Number(q.limit) || 200;
  const rows = list.slice().sort((a, b) => b.sold_at.localeCompare(a.sold_at)).slice(page * limit, page * limit + limit).map((s) => { const { _stage, _day, _store, _age, ...r } = s; return { ...r, id: s.sale_id || s.order_id, store: s.establishment_id, delivered_at: _stage === "delivered" ? s.sold_at : null, promised_on: shift(_day, 7), total_cents: Math.round(s.total * 100), paid_cents: Math.round(s.paid * 100), balance_cents: Math.round(s.balance * 100) }; });
  return { access: accessOf(mode.role), sales: rows, page, limit, total: list.length, has_more: false };
}
function orderBoard(q) {
  const from = q.from || "2026-11-01", to = q.to || TODAY, st = storeOf(q);
  const all = SALES.filter((s) => inRange(s, from, to, st)).map((s) => ({ id: s.order_id, number: s.number, stage: s._stage, terminal: null, created_at: s.sold_at, channel: s.channel, total: s.total, customer: s.customer, next_stages: [], establishment_id: s.establishment_id }));
  // F11b: como el servidor real, pagina con limit/offset y `count` es el total (antes devolvía las 102 y la tabla pintaba todas).
  const off = Number(q.offset) || 0, lim = Number(q.limit) || all.length;
  const orders = all.slice(off, off + lim);
  return { orders, count: all.length, truncated: false, scan_limit: 300 };
}
function cashReport(q) {
  const from = q.from || "2026-11-01", to = q.to || TODAY, st = storeOf(q);
  const list = SALES.filter((s) => s._store !== "web" && inRange(s, from, to, st));
  const c = (v) => Math.round(v * 100);
  const methods = [["cash", "Efectivo", 0.34], ["card", "Tarjeta de crédito", 0.38], ["debit", "Débito", 0.12], ["zelle", "Zelle", 0.16]];
  const paid = sum(list, (s) => s.paid);
  const by_method = methods.map(([code, , w]) => ({ method_code: code, in_count: Math.round(list.length * w), in_cents: c(paid * w), refund_count: 0, refund_cents: 0, net_cents: c(paid * w), fee_cents: code === "card" ? c(paid * w * 0.029) : 0, counts_as_cash: code === "cash", receivable: false }));
  const fees = sum(by_method, (m) => m.fee_cents);
  return { from, to, totals: { payments_cents: c(paid), cash_payments_cents: c(paid * 0.34), card_cents: c(paid * 0.5), other_cents: c(paid * 0.16), receivable_cents: 0, movements_in_cents: 20000, movements_out_cents: 35000, cash_net_cents: c(paid * 0.34) - 15000, fees_cents: fees, sessions_diff_cents: -250 }, by_method,
    movements: [{ id: "m1", at: "2026-12-03T15:00:00Z", day: "2026-12-03", session_id: "cs1", establishment_id: "est_02", terminal_code: "T1", kind: "out", category: "supplies", amount_cents: 12000, note: "Papelería y bolsas", created_by: "Daniela Ruiz" }, { id: "m2", at: "2026-12-04T15:00:00Z", day: "2026-12-04", session_id: "cs1", establishment_id: "est_02", terminal_code: "T1", kind: "in", category: "float", amount_cents: 20000, note: "Fondo", created_by: "Daniela Ruiz" }, { id: "m3", at: "2026-12-04T18:00:00Z", day: "2026-12-04", session_id: "cs1", establishment_id: "est_02", terminal_code: "T1", kind: "out", category: "deposit", amount_cents: 23000, note: "Depósito banco", created_by: "Rafael Rojas" }],
    sessions: [{ id: "cs1", establishment_id: "est_02", terminal_code: "T1", opened_at: "2026-12-04T13:00:00Z", closed_at: "2026-12-04T23:00:00Z", opened_by: "Daniela Ruiz", closed_by: "Daniela Ruiz", status: "closed", opening_cents: 20000, expected_cents: 118000, counted_cents: 117750, diff_cents: -250 }, { id: "cs2", establishment_id: "est_01", terminal_code: "T1", opened_at: "2026-12-05T14:00:00Z", closed_at: null, opened_by: "Marilin García", closed_by: null, status: "open", opening_cents: 15000, expected_cents: null, counted_cents: null, diff_cents: null }], by_day: [], truncated: false };
}
function startMap(q) {
  const st = q.store || ""; const pend = SALES.filter((s) => s.balance > 0 && (!st || s._store === st));
  const g = (a, b) => { const l = SALES.filter((s) => s._day >= a && s._day <= b && (!st || s._store === st)); return { sales_cents: Math.round(sum(l, (s) => s.total) * 100), count: l.length, cost_cents: Math.round(sum(l, (s) => s.cost) * 100), profit_cents: Math.round(sum(l, (s) => s.profit) * 100), commission_cents: Math.round(sum(l, (s) => s.commission) * 100) }; };
  return { pending: { in_lab: { count: SALES.filter((s) => s._stage === "in_lab").length, cents: 148000 }, to_deliver: { count: SALES.filter((s) => s._stage === "shipped").length, balance_cents: 31000 }, on_street: { count: pend.length, cents: Math.round(sum(pend, (s) => s.balance) * 100) }, overdue_balances: { count: pend.filter((s) => s._age > 14).length, cents: Math.round(sum(pend.filter((s) => s._age > 14), (s) => s.balance) * 100) }, approvals: 2, open_tills: 1 }, periods: Object.fromEntries([["yesterday",["2026-12-04","2026-12-04"],["2026-12-03","2026-12-03"]],["today",["2026-12-05","2026-12-05"],["2026-12-04","2026-12-04"]],["this_week",["2026-11-30","2026-12-05"],["2026-11-23","2026-11-29"]],["last_week",["2026-11-23","2026-11-29"],["2026-11-16","2026-11-22"]],["this_month",["2026-12-01","2026-12-05"],["2026-11-01","2026-11-30"]],["last_month",["2026-11-01","2026-11-30"],["2026-10-01","2026-10-31"]]].map(([k,a,b])=>[k,{...g(a[0],a[1]),prev:g(b[0],b[1])}])), pending_truncated: false, stores: [] };
}
function posContext() {
  const r = ROLES[mode.role] || ROLES.owner; const mine = r.stores.length ? STORES.filter((s) => r.stores.includes(s.id)) : STORES;
  return { role: r.role, is_admin: r.is_admin, seller_code: r.seller_code, seller_block: null, assigned: mode.role === "manager" || mode.role === "seller" ? { establishment_id: r.stores[0], terminal_id: "t_" + r.stores[0] } : null, privileges: r.privileges, stores: mine.map((s) => ({ ...s, terminals: [{ id: "t_" + s.id, code: "T1", name: "Caja 1", receipt_locale: "es", ticket_locale: "en" }], payment_methods: ["cash", "credit", "debit", "zelle", "insurance"], promotions: [] })), payment_methods: [{ code: "cash", name: { es: "Efectivo", en: "Cash" }, is_active: true, fee_pct: 0, builtin: true, kind: "cash", counts_as_cash: true, reference_fields: [] }, { code: "credit", name: { es: "Tarjeta de crédito", en: "Credit card" }, is_active: true, fee_pct: 2.9, fee_fixed_cents: 30, builtin: true, kind: "card", reference_fields: [{ key: "last4", required: true }, { key: "auth_no", required: false }] }, { code: "debit", name: { es: "Débito", en: "Debit" }, is_active: true, fee_pct: 1.5, builtin: true, kind: "card", reference_fields: [{ key: "last4", required: true }] }, { code: "zelle", name: { es: "Zelle", en: "Zelle" }, is_active: true, fee_pct: 0, builtin: true, kind: "transfer", reference_fields: [{ key: "confirmation", required: true }, { key: "sender", required: false }] }, { code: "insurance", name: { es: "Seguro (VSP)", en: "Insurance (VSP)" }, is_active: true, fee_pct: 0, builtin: true, kind: "insurance", receivable: true, reference_fields: [{ key: "payer", required: true }, { key: "member_id", required: true }] }], discount_limit_pct: 100, can_void: true, void_reasons: ["error", "return"], optical_thresholds: {}, timezone: "America/Chicago", backdate_max_days: 30, settings: {} };
}

// F10: «Entradas posteriores al mes» del estado mensual (late_entries). Forma real del servidor (lib/late-entries.ts). Dos entradas de
// noviembre ya registradas; cada POST /admin/pos/sales con sold_on de un mes anterior al actual suma otra (así el guion f10-ticket
// comprueba que al volver el estado se pide de nuevo y trae la venta nueva). `lateLog.statements` cuenta las lecturas del estado.
export const lateLog = { statements: 0, posted: [] };
const LATE0 = [
  { store: "est_02", sale_id: "poss_l1", number: "OP2-000118", display_id: 118, sold_date_local: "2026-11-14", recorded_at: "2026-12-02T16:20:00.000Z", recorded_date_local: "2026-12-02", recorded_by_name: "Daniela Ruiz", days_late: 2, gross_cents: 24500, net_cents: 23000, money_on: "sale", note: "Venta anotada en papel", voided: false },
  { store: "est_01", sale_id: "poss_l2", number: "OP1-000093", display_id: 93, sold_date_local: "2026-11-22", recorded_at: "2026-12-04T14:05:00.000Z", recorded_date_local: "2026-12-04", recorded_by_name: "Marilin García", days_late: 4, gross_cents: 16700, net_cents: 15700, money_on: "today", note: null, voided: false },
  { store: "est_01", sale_id: "poss_l3", number: "OP1-000094", display_id: 94, sold_date_local: "2026-11-25", recorded_at: "2026-12-05T15:00:00.000Z", recorded_date_local: "2026-12-05", recorded_by_name: "Marilin García", days_late: 5, gross_cents: 5000, net_cents: 5000, money_on: "sale", note: "Duplicada", voided: true },
];
function lateOf(q) {
  const from = q.from || "2026-12", to = q.to || from;
  const list = [...LATE0, ...lateLog.posted].filter((i) => (q.store === "all" || !q.store || i.store === q.store) && i.sold_date_local.slice(0, 7) >= from && i.sold_date_local.slice(0, 7) <= to);
  const live = list.filter((i) => !i.voided);
  return { count: live.length, gross_cents: live.reduce((a, i) => a + i.gross_cents, 0), net_cents: live.reduce((a, i) => a + i.net_cents, 0), voided_count: list.length - live.length, items: list.map(({ store, ...r }) => r).sort((a, b) => (a.recorded_at < b.recorded_at ? 1 : -1)) };
}

export function respond(method, p, u) {
  const q = Object.fromEntries(u.searchParams);
  if (method === "POST" && p === "/admin/pos/sales") {
    try {
      const b = JSON.parse(globalThis.__body || "{}");
      if (b.sold_on?.date && b.sold_on.date.slice(0, 7) < TODAY.slice(0, 7)) lateLog.posted.push({ store: b.store, sale_id: "poss_new" + lateLog.posted.length, number: "OP2-0009" + (lateLog.posted.length + 1), display_id: null, sold_date_local: b.sold_on.date, recorded_at: new Date().toISOString(), recorded_date_local: TODAY, recorded_by_name: "Ana Lugo", days_late: 6, gross_cents: 30000, net_cents: 30000, money_on: b.sold_on.money_on || "sale", note: b.sold_on.note || null, voided: false });
    } catch { /* cuerpo ilegible: no se anota */ }
  }
  const r = respondBase(method, p, u);
  if (method === "GET" && p === "/admin/store-costs/statement" && !mode.fail && r.status === 200) {
    lateLog.statements += 1;
    return { ...r, body: JSON.stringify({ ...JSON.parse(r.body), late_entries: lateOf(q) }) };
  }
  return r;
}

function respondBase(method, p, u) {
  const q = Object.fromEntries(u.searchParams);
  if (mode.fail && method === "GET" && !["/admin/team/me", "/version"].includes(p)) return j({ message: "boom" }, 500);
  if (p === "/admin/team/me") { const r = ROLES[mode.role] || ROLES.owner; return j({ ...r, must_change_password: false, email: mode.role + "@opticaelrancho.com", first_name: "Ana", last_name: mode.role === "owner" ? "Lugo" : mode.role, id: "u_" + mode.role }); }
  if (p === "/admin/establishments") return j({ establishments: STORES, stores: STORES, timezone: "America/Chicago" });
  if (p === "/admin/pos/context") return j(posContext());
  if (p === "/admin/sales-analytics/insights") return j(insights(q));
  if (p === "/admin/sales-analytics/sales") return j(salesList(q));
  if (p === "/admin/sales-analytics/summary") { const i = insights(q); return j({ access: accessOf(mode.role), current: i.totals, previous: i.previous, ...i.totals }); }
  if (p === "/admin/order-board" && q.view === "stages") return j(orderBoard(q));
  if (p === "/admin/pos/cash-report") return j(cashReport(q));
  if (p === "/admin/pos/start-map") return j(startMap(q));
  if (p === "/admin/pos/sales" && method === "GET") return j(salesList({ ...q, pending: q.pending }));
  const ex = EXTRA[p] || EXTRA[p + "?" + [...u.searchParams].map(([k, v]) => k + "=" + v).sort().join("&")];
  if (ex) return j(ex);
  f4.role = mode.role;
  const hooks = [...HOOKS8, ...HOOKS7, ...HOOKS6, ...HOOKS5, ...HOOKS4, ...HOOKS3, ...HOOKS2];
  for (const h of hooks) { const r = h(method, p, q, u); if (r) return r; }
  return base21(method, p, u);
}
export { STORES, SELLERS, SALES, orderBoard };
