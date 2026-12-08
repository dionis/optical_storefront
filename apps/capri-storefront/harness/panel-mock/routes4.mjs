// Cuarto lote (F3 «Resumen del dueño»): /admin/finance/reconcile (FC-1) y los roles del armazón.
// `mode.recon`: "ok" (todos los caminos iguales) | "bad" (la ficha por pedido y el libro se desvían) | "fail" | "forbidden".
import { STORES, SALES, TODAY, inRange, figures } from "./world.mjs";
const j = (b, s = 200) => ({ status: s, contentType: "application/json", body: JSON.stringify(b) });
export const f3 = { recon: "ok" };

export const ROLES = {
  owner: { is_admin: true, is_super: true, role: "owner", privileges: [], stores: [], seller_code: null },
  supervisor: { is_admin: false, is_super: false, role: "supervisor", privileges: [], stores: ["est_01", "est_02"], seller_code: null },
  manager: { is_admin: false, is_super: false, role: "manager", privileges: ["costs.view"], stores: ["est_01"], seller_code: null },
  seller: { is_admin: false, is_super: false, role: "seller", privileges: [], stores: ["est_02"], seller_code: "DAN" },
};
/** Lo que el servidor deja ver de costos a cada rol (access.profit / access.commission). */
export const accessOf = (role) => ({ profit: role === "owner" || role === "manager", commission: role === "owner" || role === "seller", role });

const lastDay = (ym) => { const [y, m] = ym.split("-").map(Number); return new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10); };
const wholeMonths = (from, to) => from.endsWith("-01") && to === lastDay(to.slice(0, 7));

const full = (w, d = {}) => ({ gross: w.gross, tax: w.tax, net: w.net, cogs: w.cogs + (d.cogs || 0), per_sale_total: 0, frame_cost_skipped: 0, frame_cost_skipped_sales: 0, per_sale_exempt_own_frame: 0, per_sale_exempt_no_frame: 0, gross_profit: w.gross_profit - (d.cogs || 0), variable: { ...w.variable, manual: 0 }, contribution: w.contribution - (d.cogs || 0) - (d.contribution || 0) });
const cut = (list) => { const f = figures(list); return { frame_cost_skipped: 0, frame_cost_skipped_sales: 0, cogs: f.cost, per_sale_total: 0, sales: list.length, per_sale_exempt_own_frame: Math.round(list.length * 0.1), per_sale_exempt_no_frame: Math.round(list.length * 0.04) }; };
const flat = (w) => ({ gross: w.gross, tax: w.tax, net: w.net, cogs: w.cogs, per_sale_total: 0, frame_skipped: 0, gross_profit: w.gross_profit, seller_commission: w.variable.seller_commission, payment_fee: w.variable.payment_fee, ...Object.fromEntries(w.variable.percent_rules.map((r) => [`rule:${r.key}`, r.amount])), contribution: w.contribution + (w.variable.manual || 0) });

function reconcile(q) {
  const from = q.from, to = q.to, store = q.store || "";
  if (!from || !to || from > to) return j({ message: "bad_range" }, 400);
  const list = SALES.filter((s) => inRange(s, from, to, store));
  const wf = figures(list).waterfall;
  const bad = f3.recon === "bad";
  const whole = wholeMonths(from, to);
  const paths = { orders: full(wf, bad ? { cogs: 12.5 } : {}), insights: full(wf) };
  if (whole) paths.ledger = full(wf, bad ? { contribution: 3 } : {});
  const ref = flat(paths.insights); const differences = {}; let ok = true;
  for (const [name, w] of Object.entries(paths)) {
    if (name === "insights") continue;
    const f = flat(w); const diff = {};
    for (const k of Object.keys({ ...ref, ...f })) { const d = Math.round(((f[k] ?? 0) - (ref[k] ?? 0)) * 100) / 100; if (d !== 0) { diff[k] = d; ok = false; } }
    differences[name] = diff;
  }
  const keys = store ? [store] : [...STORES.map((s) => s.id), "web"];
  const by = (extra = 0) => Object.fromEntries(keys.map((k) => { const l = list.filter((s) => s._store === k); return [k, { ...cut(l), cogs: cut(l).cogs + (k === "est_01" ? extra : 0) }]; }).filter(([, v]) => v.sales));
  const by_store = { orders: by(bad ? 12.5 : 0), insights: by() };
  if (whole) by_store.ledger = by();
  return j({ from, to, store: store || "all", ok, whole_months: whole, paths, differences, by_store, items_off: { est_01: { count: 1, monthly_equivalent: 38.5, items: [{ id: "ci_1", per_sale: true, monthly_equivalent: 38.5 }] } },
    sets: { board_orders: list.length, excluded_by_board: [], excluded_count: 2, truncated: false }, note: "contribution is compared before the month's manual variable items" });
}

export const hooks = [
  (m, p, q) => {
    if (p !== "/admin/finance/reconcile") return null;
    if (f3.recon === "fail") return j({ message: "boom" }, 500);
    if (f3.recon === "forbidden") return j({ message: "forbidden" }, 403);
    return reconcile(q);
  },
];
