// API simulada F1 (auditoría del panel). Sin servidores reales. Datos del mundo simulado (world.mjs).
import fs from "node:fs";
import { respond as base21, install, S as S21 } from "./t21/mock21.mjs";
import { STORES, SELLERS, SALES, TODAY, inRange, sum, figures, taxOf, contribOf } from "./world.mjs";
import { hooks as HOOKS2 } from "./routes2.mjs";
import { hooks as HOOKS3 } from "./routes3.mjs";
import { hooks as HOOKS4, ROLES, accessOf } from "./routes4.mjs";
import { hooks as HOOKS5, f4 } from "./routes5.mjs";
import { hooks as HOOKS6 } from "./routes6.mjs";
import { hooks as HOOKS7 } from "./routes7.mjs";
import { hooks as HOOKS8 } from "./routes8.mjs";
import { hooks as HOOKS17, f17 } from "./routes17.mjs";
import { hooks as HOOKS18 } from "./routes18.mjs";
import { hooks as HOOKS19, decorate as DECORATE19 } from "./routes19.mjs";
import { hooks as HOOKS20 } from "./routes20.mjs";
import { hooks as HOOKS21 } from "./routes21.mjs";
import { hooks as HOOKS22 } from "./routes22.mjs";
import { hooks as HOOKS24, s24, decorate24 } from "./routes24.mjs";
import { hooks as HOOKS25, s25, activeCatalog } from "./routes25.mjs";
import { hooks as HOOKS27 } from "./routes27.mjs";
import { hooks as HOOKS32 } from "./routes32.mjs";
export { install };
const j = (b, s = 200) => ({ status: s, contentType: "application/json", body: JSON.stringify(b) });
// F15: interruptor del contrato de F16 (servidor con las listas de desglose). MOCK_F16=1 (por omisión) → los campos nuevos viajan; MOCK_F16=0 → servidor sin
// redesplegar: ningún campo nuevo y cada cifra que dependa de ellos debe quedar «sin desglose» con su porqué. Se lee en cada respuesta (se puede cambiar en caliente).
export const f16 = () => process.env.MOCK_F16 !== "0";
const r2f = (v) => Math.round(v * 100) / 100;
export const mode = { fail: false, empty: false, role: "owner", detail: "ok", cascade: false }; // detail: "ok" | "404" (servidor sin la ruta) | "partial" (lista parcial)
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
  const series = days(from, to).map((d) => { const l = list.filter((s) => s._day === d); const f = figures(l); return { bucket: d, sales: f.sales, profit: f.profit, cost: f.cost, commission: f.commission, count: f.count, units: f.units }; });
  const group = (keyf) => { const m = new Map(); for (const s of list) { const k = keyf(s); if (!m.has(k)) m.set(k, []); m.get(k).push(s); } const tot = list.length ? sum(list, (s) => s.total) : 1; return [...m.entries()].map(([key, l]) => ({ ...figures(l), key, ...(q.by === "establishment" ? label(key) : { label: null, color: null }), share: Math.round(sum(l, (s) => s.total) / tot * 1000) / 10 })).sort((a, b) => b.sales - a.sales); };
  const bySeller = group((s) => s.seller_code || "web").map((r) => ({ ...r, label: SELLERS.find((x) => x.code === r.key)?.name || "Tienda en línea" }));
  const byEst = group((s) => s._store).map((r) => ({ ...r, ...label(r.key) }));
  const byProduct = group((s) => s.frame_brand).map((r) => ({ ...r, label: r.key }));
  const by = q.by || "seller"; const rows = by === "establishment" ? byEst : by === "product" ? byProduct : bySeller;
  // F14: con `mode.cascade` cada total, punto de la serie y fila trae `waterfall` (ingreso neto − costo = ganancia bruta), como el servidor.
  const wf = (o) => { if (!mode.cascade || !o) return o; const tax = 0, net = Math.round((o.sales - tax) * 100) / 100, cogs = Number(o.cost) || 0, gp = Math.round((net - cogs) * 100) / 100; return { ...o, waterfall: { gross: o.sales, tax, net, cogs, gross_profit: gp, gross_profit_pct: net > 0 ? Math.round(gp / net * 1000) / 10 : null, variable: { seller_commission: o.commission || 0, payment_fee: 0, percent_rules: [], manual: 0, total: o.commission || 0 }, contribution: gp - (o.commission || 0), fixed: null, result: null, manual_included: false } }; };
  const W = (a) => a.map(wf);
  return { access: accessOf(mode.role), filter: { from, to }, grain, by, totals: wf(figures(list)), previous: figures(prev), previous_range: { from: pf, to: pt }, series: W(series), rows: W(rows), compare: [], breakdowns: { seller: { rows: W(bySeller), compare: [] }, establishment: { rows: W(byEst), compare: [] }, product: { rows: W(byProduct), compare: [] } }, missing_cost_lines: list.filter((s) => s.missing_cost).length, cost_rules_missing: false, truncated: false };
}
// F15 (contrato F16 §3): impuesto por venta. Determinista: 1 de cada 2 ventas de caja lleva 8,25 % (el resto, exento). Sin MOCK_F16 el mundo no trae `tax`.
function salesList(q) {
  const from = q.from || "2026-11-01", to = q.to || TODAY, st = storeOf(q);
  let list = SALES.filter((s) => inRange(s, from, to, st));
  // F13b: como el servidor, un vendedor (o `sellers=` = «las mías») solo recibe sus ventas; los roles sin código de vendedor, ninguna.
  if (mode.role === "seller" || q.sellers) { const code = (ROLES[mode.role] || ROLES.owner).seller_code; list = list.filter((s) => code && s.seller_code === code); }
  if (q.pending) list = SALES.filter((s) => s.balance > 0 && s._store !== "web" && (!st || s._store === st));
  const page = Number(q.page) || 0, limit = Number(q.limit) || 200;
  const acc = accessOf(mode.role);
  const slice = list.slice().sort((a, b) => b.sold_at.localeCompare(a.sold_at)).slice(page * limit, page * limit + limit);
  const rows = slice.map((s) => { const { _stage, _day, _store, _age, ...r } = s; return { ...r, ...(f16() ? { tax: taxOf(s), discount: s.discount || 0, contribution: acc.profit ? contribOf(s) : null } : {}), id: s.sale_id || s.order_id, store: s.establishment_id, delivered_at: _stage === "delivered" ? s.sold_at : null, promised_on: shift(_day, 7), total_cents: Math.round(s.total * 100), paid_cents: Math.round(s.paid * 100), balance_cents: Math.round(s.balance * 100) }; });
  // F15 (contrato F16 §3): `totals` sobre TODO el filtro (no la página). La suma de las filas de todas las páginas da `totals` al centavo.
  const live = list.filter((s) => s.status !== "voided");
  const totals = f16() && !q.pending && (q.totals === "1" || q.totals === 1 || q.totals === "true") ? { count: live.length, gross: sum(live, (s) => s.total), tax: r2f(live.reduce((a, s) => a + taxOf(s), 0)), net: r2f(sum(live, (s) => s.total) - live.reduce((a, s) => a + taxOf(s), 0)), discount: sum(live, (s) => s.discount || 0), commission: acc.commission ? sum(live, (s) => s.commission) : null, contribution: acc.profit ? r2f(live.reduce((a, s) => a + contribOf(s), 0)) : null, truncated: false } : undefined;
  return { access: acc, sales: rows, page, limit, total: list.length, has_more: (page + 1) * limit < list.length, ...(totals ? { totals } : {}) };
}
// F13b: `/admin/sales-analytics/me` FIEL (el panel del vendedor): hoy · semana · mes de SUS ventas, comisión, meta, recientes, listas para
// entregar y su lugar de trabajo. Antes el simulador devolvía otra forma y «Mi panel» pintaba ceros.
function mine(q) {
  const code = (ROLES[mode.role] || ROLES.owner).seller_code; const st = q.store || "";
  const L = SALES.filter((s) => code && s.seller_code === code && s._store !== "web" && (!st || s._store === st));
  const r2 = (v) => Math.round(v * 100) / 100;
  const agg = (a) => { const l = L.filter((s) => s._day >= a && s._day <= TODAY); const total = sum(l, (s) => s.total); return { total, count: l.length, avg_ticket: l.length ? r2(total / l.length) : 0, tax: 0, units: l.length }; };
  const month = agg("2026-12-01"); const pct = 5;
  const home = STORES.find((x) => x.id === (ROLES[mode.role] || ROLES.owner).stores[0]) || STORES[1];
  return { role: mode.role, seller_code: code, today: agg(TODAY), week: agg("2026-11-30"), month, balance_due: sum(L.filter((s) => s.balance > 0), (s) => s.balance), commission: code ? { pct, amount: r2(month.total * pct / 100) } : null, goal: code ? { amount: 8000, done: month.total, left: Math.max(0, r2(8000 - month.total)) } : null,
    ready: L.filter((s) => ["shipped", "in_transit"].includes(s._stage)).slice(-4).map((s) => ({ id: s.sale_id, number: s.number, balance: s.balance, stage: s._stage })),
    workplace: code ? { store: { id: home.id, code: home.code, name: home.name }, terminal: { id: "t_" + home.id, code: "T1", name: "Caja 1" }, cash_open: true } : null,
    store_today: mode.role === "seller" || !code ? null : { total: 0, count: 0, mine: 0 },
    recent: L.slice().sort((a, b) => b.sold_at.localeCompare(a.sold_at)).slice(0, 6).map((s) => ({ id: s.sale_id, number: s.number, total: s.total, balance: s.balance, status: s.status, delivered: s._stage === "delivered", created_at: s.sold_at })) };
}
function orderBoard(q) {
  // F13: sin fechas la vista «etapas» devuelve todo (como el servidor), no solo desde noviembre.
  const noDates = q.view === "stages" && !q.from && !q.to;
  const from = q.from || (noDates ? "0000-01-01" : "2026-11-01"), to = q.to || (noDates ? "9999-12-31" : TODAY), st = storeOf(q);
  const all = SALES.filter((s) => inRange(s, from, to, st) && (!q.stage || s._stage === q.stage)).map((s) => ({ id: s.order_id, number: s.number, stage: s._stage, terminal: null, created_at: s.sold_at, channel: s.channel, total: s.total, customer: s.customer, next_stages: [], establishment_id: s.establishment_id, pos_sale_number: s.channel === "pos" ? s.number : null, display_id: s.channel === "web" ? Number(String(s.number).replace(/\D/g, "")) : null, pos_delivered_at: s.channel === "pos" && s._stage === "delivered" ? s.sold_at : null, promised_on: shift(s._day, 7) }));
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

// F15: `/admin/sales-analytics/summary` con lo que el servidor real ya trae hoy (descuento dado, lo que se debe HOY de saldos y de aseguradoras) y,
// con MOCK_F16=1 (contrato F16 §5), `insurance_rows` (suma = `insurance_due` al centavo). Como lib/sales-analytics.ts: lo que se debe no es por período.
function summaryOf(q) {
  const i = insights(q); const from = q.from || "2026-11-01", to = q.to || TODAY, st = storeOf(q);
  const prevOf = (a, b) => SALES.filter((s) => inRange(s, a, b, st)).reduce((t, s) => t + (s.discount || 0), 0);
  const list = SALES.filter((s) => inRange(s, from, to, st));
  const open = SALES.filter((s) => s.balance > 0 && s._store !== "web" && (!st || s._store === st));
  const claims = open.filter((s) => s._age > 14).filter((s, k) => k % 4 === 0).map((s) => ({ claim_id: "ic_" + s.order_id, sale_id: s.sale_id, number: s.number, display_id: Number(String(s.number).replace(/\D/g, "")) || null, insurer: s._store === "est_01" ? "Aetna" : "Humana", amount_due: r2f(s.balance) }));
  const insurance_due = r2f(claims.reduce((a, c) => a + c.amount_due, 0));
  const cur = { ...i.totals, discount: sum(list, (s) => s.discount || 0) };
  return { access: accessOf(mode.role), current: cur, previous: { ...i.previous, discount: prevOf(i.previous_range.from, i.previous_range.to) }, ...cur, balance_due: sum(open, (s) => s.balance), insurance_due, ...(f16() ? { insurance_rows: claims, insurance_rows_partial: false } : {}) };
}

// F13/F14: GET /admin/pos/start-map/detail — las filas EXACTAS de cada casilla de «Ahora mismo», del mismo conjunto que la franja
// (mismas definiciones que startMap): count y amount_cents del conjunto completo, rows = una página (limit 50, máx 200).
function startDetail(q) {
  const st = q.store && q.store !== "all" ? q.store : ""; const kind = q.kind;
  const lim = Math.min(200, Math.max(1, Number(q.limit) || 50)), off = Math.max(0, Number(q.offset) || 0);
  const c = (v) => Math.round(v * 100);
  const pend = SALES.filter((s) => s.balance > 0 && s._store !== "web" && (!st || s._store === st));
  const open = (stages) => SALES.filter((s) => stages.includes(s._stage) && (!st || s._store === st));
  const sale = (s) => ({ kind: "sale", sale_id: s.sale_id || null, order_id: s.order_id, number: s.channel === "pos" ? s.number : null, display_id: s.channel === "web" ? Number(String(s.number).replace(/\D/g, "")) || null : null, channel: s.channel, store_id: s._store, store_code: (STORES.find((x) => x.id === s._store) || {}).code || null, store_name: (STORES.find((x) => x.id === s._store) || {}).name || null, sold_at: s.sold_at, sold_date_local: s._day, stage: s._stage, stage_since: s.sold_at, days_in_stage: Math.max(0, Math.round((Date.parse(TODAY) - Date.parse(s._day)) / 864e5)), promised_on: shift(s._day, 7), days_overdue: Math.max(0, Math.round((Date.parse(TODAY) - Date.parse(shift(s._day, 7))) / 864e5)), total_cents: c(s.total), balance_cents: c(s.balance), patient_name: s.customer || null });
  let list, rows, amount = 0, balance = 0;
  if (kind === "lab" || kind === "to_deliver") { list = open(kind === "lab" ? ["confirmed", "in_lab"] : ["shipped", "in_transit"]); rows = list.map(sale); amount = sum(list, (s) => c(s.total)); balance = sum(list, (s) => c(s.balance)); }
  else if (kind === "street" || kind === "overdue") { list = kind === "street" ? pend : pend.filter((s) => shift(s._day, 7) < TODAY); rows = list.map(sale); amount = sum(list, (s) => c(s.balance)); balance = amount; }
  else if (kind === "approvals") {
    list = (JSON.parse(respondBase("GET", "/admin/pos/discount-approvals", new URL("http://x/admin/pos/discount-approvals?status=pending" + (st && st !== "web" ? "&store=" + st : ""))).body).approvals || []).filter((a) => a.status === "pending" && (!a.expires_at || Date.parse(a.expires_at) > Date.parse("2026-12-05T18:00:00-06:00")));
    rows = list.map((a) => ({ id: a.id, type: "over_limit", store_id: a.establishment_id, store_code: (STORES.find((x) => x.id === a.establishment_id) || {}).code || null, store_name: null, requested_by: a.requested_by, requested_by_name: "Vendedor " + a.requested_by, discount_pct: a.discount_pct, list_cents: c(a.list), total_cents: c(a.total), amount_cents: c(a.list - a.total), created_at: a.created_at, expires_at: a.expires_at }));
    amount = sum(rows, (r) => r.amount_cents);
  } else if (kind === "open_tills") {
    list = (JSON.parse(respondBase("GET", "/admin/pos/cash-sessions", new URL("http://x/admin/pos/cash-sessions?limit=200" + (st && st !== "web" ? "&store=" + st : ""))).body).sessions || []).filter((x) => !x.closed_at);
    rows = list.map((x) => ({ id: x.id, store_id: x.establishment_id, store_code: (STORES.find((y) => y.id === x.establishment_id) || {}).code || null, store_name: null, opened_at: x.opened_at, opened_by: "u_1", opened_by_name: x.opened_by_person?.name || "Ana Lugo", opening_cents: c(x.opening || 0), expected_cents: c(x.expected || x.opening || 0) }));
    amount = sum(rows, (r) => r.expected_cents);
  } else return { status: 400, body: { message: "bad_kind", reason: "bad_kind" } };
  return { kind, store: q.store || "all", count: rows.length, amount_cents: amount, balance_cents: balance, rows: rows.slice(off, off + lim), limit: lim, offset: off, partial: mode.detail === "partial" };
}
function startMap(q) {
  const st = q.store || ""; const pend = SALES.filter((s) => s.balance > 0 && s._store !== "web" && (!st || s._store === st));
  const g = (a, b) => { const l = SALES.filter((s) => s._day >= a && s._day <= b && (!st || s._store === st)); return { sales_cents: Math.round(sum(l, (s) => s.total) * 100), count: l.length, cost_cents: Math.round(sum(l, (s) => s.cost) * 100), profit_cents: Math.round(sum(l, (s) => s.profit) * 100), commission_cents: Math.round(sum(l, (s) => s.commission) * 100) }; };
  // F13: las definiciones del servidor (lib/start-map.ts): laboratorio = pedido abierto antes de «empacado»; por entregar = empacado o en
  // camino; dinero en la calle = ventas de caja con saldo; atrasados = fecha prometida anterior a hoy; aprobaciones y cajas = sus listas.
  const open = (stages) => SALES.filter((s) => stages.includes(s._stage) && (!st || s._store === st));
  const lab = open(["confirmed", "in_lab"]), del = open(["shipped", "in_transit"]);
  const late = pend.filter((s) => shift(s._day, 7) < TODAY);
  const approvals = (JSON.parse(respondBase("GET", "/admin/pos/discount-approvals", new URL("http://x/admin/pos/discount-approvals?status=pending" + (st && st !== "web" ? "&store=" + st : ""))).body).approvals || []).filter((a) => a.status === "pending" && (!a.expires_at || Date.parse(a.expires_at) > Date.parse("2026-12-05T18:00:00-06:00"))).length;
  const tills = (JSON.parse(respondBase("GET", "/admin/pos/cash-sessions", new URL("http://x/admin/pos/cash-sessions?limit=200" + (st && st !== "web" ? "&store=" + st : ""))).body).sessions || []).filter((s) => !s.closed_at).length;
  return { pending: { in_lab: { count: lab.length, cents: Math.round(sum(lab, (s) => s.total) * 100), balance_cents: Math.round(sum(lab, (s) => s.balance) * 100) }, to_deliver: { count: del.length, cents: Math.round(sum(del, (s) => s.total) * 100), balance_cents: Math.round(sum(del, (s) => s.balance) * 100) }, on_street: { count: pend.length, cents: Math.round(sum(pend, (s) => s.balance) * 100) }, overdue_balances: { count: late.length, cents: Math.round(sum(late, (s) => s.balance) * 100) }, approvals, open_tills: tills }, periods: Object.fromEntries([["yesterday",["2026-12-04","2026-12-04"],["2026-12-03","2026-12-03"]],["today",["2026-12-05","2026-12-05"],["2026-12-04","2026-12-04"]],["this_week",["2026-11-30","2026-12-05"],["2026-11-23","2026-11-29"]],["last_week",["2026-11-23","2026-11-29"],["2026-11-16","2026-11-22"]],["this_month",["2026-12-01","2026-12-05"],["2026-11-01","2026-11-30"]],["last_month",["2026-11-01","2026-11-30"],["2026-10-01","2026-10-31"]]].map(([k,a,b])=>[k,{...g(a[0],a[1]),prev:g(b[0],b[1])}])), pending_truncated: false, stores: [] };
}
function posContext() {
  const r = ROLES[mode.role] || ROLES.owner; const mine = r.stores.length ? STORES.filter((s) => r.stores.includes(s.id)) : STORES;
  return { role: r.role, is_admin: r.is_admin, seller_code: r.seller_code, seller_block: null, assigned: mode.role === "manager" || mode.role === "seller" ? { establishment_id: r.stores[0], terminal_id: "t_" + r.stores[0] } : null, privileges: r.privileges, stores: mine.map((s) => ({ ...s, terminals: [{ id: "t_" + s.id, code: "T1", name: "Caja 1", receipt_locale: "es", ticket_locale: "en" }], payment_methods: ["cash", "credit", "debit", "zelle", "insurance"], promotions: [] })), rx_use: f17.rx_use, payment_methods: [{ code: "cash", name: { es: "Efectivo", en: "Cash" }, is_active: true, fee_pct: 0, builtin: true, kind: "cash", counts_as_cash: true, reference_fields: [] }, { code: "credit", name: { es: "Tarjeta de crédito", en: "Credit card" }, is_active: true, fee_pct: 2.9, fee_fixed_cents: 30, builtin: true, kind: "card", reference_fields: [{ key: "last4", required: true }, { key: "auth_no", required: false }] }, { code: "debit", name: { es: "Débito", en: "Debit" }, is_active: true, fee_pct: 1.5, builtin: true, kind: "card", reference_fields: [{ key: "last4", required: true }] }, { code: "zelle", name: { es: "Zelle", en: "Zelle" }, is_active: true, fee_pct: 0, builtin: true, kind: "transfer", reference_fields: [{ key: "confirmation", required: true }, { key: "sender", required: false }] }, { code: "insurance", name: { es: "Seguro (VSP)", en: "Insurance (VSP)" }, is_active: true, fee_pct: 0, builtin: true, kind: "insurance", receivable: true, reference_fields: [{ key: "payer", required: true }, { key: "member_id", required: true }] }], discount_limit_pct: 100, can_void: true, void_reasons: ["error", "return"], optical_thresholds: {}, timezone: "America/Chicago", backdate_max_days: 30, settings: {} };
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

// F15 (contrato F16 §4): margen de contribución por pedido en Rentabilidad. null en un pedido sin todos sus costos → el total lleva `contribution_partial`.
function withContribution(d) {
  if (!f16() || !d.waterfall || !Array.isArray(d.orders)) return d;
  const byNo = new Map(SALES.map((x) => [x.order_id, x]));
  const rows = d.orders.map((o) => { const x = byNo.get(o.order_id); return x && !o.undefined_costs ? contribOf(x) : null; });
  const partial = rows.some((v) => v == null);
  const orders = d.orders.map((o, k) => ({ ...o, contribution_margin: rows[k] }));
  // el total de la ventana es la cascada; con la lista completa el reparto de centavos se ajusta en la fila mayor para que suma = total.
  const gap = r2f(Number(d.waterfall.contribution) - r2f(rows.reduce((a, v) => a + (v || 0), 0)));
  if (!partial && gap && Math.abs(gap) <= 0.5 && orders.length) { const k = rows.indexOf(Math.max(...rows)); orders[k].contribution_margin = r2f(rows[k] + gap); }
  return { ...d, orders, totals: { ...d.totals, contribution_margin: d.waterfall.contribution, ...(partial ? { contribution_partial: true } : {}) } };
}

// F19: el filtro de pagos automáticos va DESPUÉS del simulador de siempre (apagado de serie: ver routes19.mjs).
export function respond(method, p, u) { return decorate24(method, p, DECORATE19(method, p, u, respond0(method, p, u), respond0)); }
function respond0(method, p, u) {
  const q = Object.fromEntries(u.searchParams);
  if (method === "POST" && p === "/admin/pos/sales") {
    try {
      const b = JSON.parse(globalThis.__body || "{}");
      if (b.sold_on?.date && b.sold_on.date.slice(0, 7) < TODAY.slice(0, 7)) lateLog.posted.push({ store: b.store, sale_id: "poss_new" + lateLog.posted.length, number: "OP2-0009" + (lateLog.posted.length + 1), display_id: null, sold_date_local: b.sold_on.date, recorded_at: new Date().toISOString(), recorded_date_local: TODAY, recorded_by_name: "Ana Lugo", days_late: 6, gross_cents: 30000, net_cents: 30000, money_on: b.sold_on.money_on || "sale", note: b.sold_on.note || null, voided: false });
    } catch { /* cuerpo ilegible: no se anota */ }
  }
  const r = respondBase(method, p, u);
  // F13 (A6): el servidor real trae el costo por tipo en el resumen de costos y las comisiones por vendedor en las reglas; el
  // simulador no los traía y «Costo» y «Reglas y comisiones» no se podían probar. Se completan SIN tocar ningún otro número.
  if (method === "GET" && p === "/admin/costing/summary" && !mode.fail && r.status === 200) {
    const d = JSON.parse(r.body);
    if (!d.cogs_by_type && d.waterfall) {
      const c = Number(d.waterfall.cogs) || 0, cut = (w) => Math.round(c * w * 100) / 100;
      const frame = cut(0.45), lens = cut(0.3), photo = cut(0.05), ar = cut(0.05), lab = cut(0.1), per_sale = cut(0.03);
      const other = Math.round((c - frame - lens - photo - ar - lab - per_sale) * 100) / 100;
      d.cogs_by_type = [["frame", frame], ["lens", lens], ["photo", photo], ["ar", ar], ["lab", lab], ["per_sale", per_sale], ["other", other]].map(([type, amount]) => ({ type, amount }));
    }
    return { ...r, body: JSON.stringify(withContribution(d)) };
  }
  // F15 (contrato F16 §2): estado de tienda con las filas de anulaciones pedidas y de aseguradoras (misma lista que el contador).
  if (method === "GET" && p === "/admin/store-status" && !mode.fail && r.status === 200 && f16()) {
    const d = JSON.parse(r.body); const st = d.status; const id = st?.store?.id; const L = SALES.filter((x) => x._store === id);
    const voids = L.slice(2, 2 + (st.pending.voids || 0)).map((x) => ({ sale_id: x.sale_id, number: x.number, display_id: Number(String(x.number).replace(/\D/g, "")) || null, total: x.total, requested_at: x.sold_at, seller_name: SELLERS.find((y) => y.code === x.seller_code)?.name || null }));
    const ins = [250, st.insurance_due - 250].slice(0, st.pending.insurance_claims).map((amount_due, k) => ({ claim_id: "ic_" + id + k, sale_id: L[k + 3]?.sale_id || null, number: L[k + 3]?.number || null, display_id: 900 + k, insurer: k ? "Humana" : "Aetna", amount_due, status: "submitted", created_at: "2026-12-0" + (k + 2) + "T15:00:00Z" }));
    st.pending = { ...st.pending, void_rows: voids, insurance_rows: ins, insurance_amount: r2f(ins.reduce((a, x) => a + x.amount_due, 0)) };
    return { ...r, body: JSON.stringify(d) };
  }
  if (method === "GET" && p === "/admin/finance/rules" && !mode.fail && r.status === 200) {
    const d = JSON.parse(r.body);
    if (!d.commissions) d.commissions = { default_pct: 4, sellers: SELLERS.map((s) => ({ id: s.id, code: s.code, name: s.name, establishment_id: s.establishment_id, active: s.active, pct: s.commission_pct ?? 4, own_pct: s.commission_pct })) };
    return { ...r, body: JSON.stringify(d) };
  }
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
  if (p === "/admin/pos/context") return j(s24.on ? { ...posContext(), frame_warranty: s24.setting, ...(s25.on ? { warranties: activeCatalog(), own_frame_notice: s25.notice } : {}) } : posContext());
  if (p === "/admin/sales-analytics/insights") return j(insights(q));
  if (p === "/admin/sales-analytics/sales") return j(salesList(q));
  if (p === "/admin/sales-analytics/me") return j(mine(q));
  if (p === "/admin/sales-analytics/summary") return j(summaryOf(q));
  if (p === "/admin/order-board" && q.view === "stages") return j(orderBoard(q));
  if (p === "/admin/pos/cash-report") return j(cashReport(q));
  if (p === "/admin/pos/start-map/detail") { if (mode.detail === "404") return j({ message: "Not found" }, 404); const d = startDetail(q); return d.status ? j(d.body, d.status) : j(d); }
  if (p === "/admin/pos/start-map") return j(startMap(q));
  if (p === "/admin/pos/sales" && method === "GET") return j(salesList({ ...q, pending: q.pending }));
  const ex = EXTRA[p] || EXTRA[p + "?" + [...u.searchParams].map(([k, v]) => k + "=" + v).sort().join("&")];
  if (ex) return j(ex);
  f4.role = mode.role;
  const hooks = [...HOOKS32, ...HOOKS27, ...HOOKS25, ...HOOKS24, ...HOOKS22, ...HOOKS21, ...HOOKS20, ...HOOKS19, ...HOOKS18, ...HOOKS17, ...HOOKS8, ...HOOKS7, ...HOOKS6, ...HOOKS5, ...HOOKS4, ...HOOKS3, ...HOOKS2];
  for (const h of hooks) { const r = h(method, p, q, u); if (r) return r; }
  return base21(method, p, u);
}
export { STORES, SELLERS, SALES, orderBoard };
