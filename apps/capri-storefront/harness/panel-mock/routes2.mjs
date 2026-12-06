// Segundo lote de rutas simuladas (F1). Se encadena desde mockf1.mjs.
import fs from "node:fs";
import { STORES, SELLERS, SALES, TODAY, sum, figures } from "./world.mjs";
const j = (b, s = 200) => ({ status: s, contentType: "application/json", body: JSON.stringify(b) });
const d2 = (v) => Math.round(v * 100) / 100;
const COSTS = [
  { id: "ci_1", establishment_id: "est_01", kind: "fixed", category: "rent", description: "Renta del local", amount: 2400, frequency: "monthly", starts_on: "2026-01-01", ends_on: null, vendor: "Fry Plaza LLC", active: true, per_sale: false, allocation: null, notes: null, amortize_months: null },
  { id: "ci_2", establishment_id: "est_02", kind: "fixed", category: "rent", description: "Renta del local", amount: 3100, frequency: "monthly", starts_on: "2026-01-01", ends_on: null, vendor: "Flagler Holdings", active: true, per_sale: false, allocation: null, notes: null, amortize_months: null },
  { id: "ci_3", establishment_id: "est_02", kind: "fixed", category: "utilities", description: "Electricidad", amount: 410, frequency: "monthly", starts_on: "2026-01-01", ends_on: null, vendor: "FPL", active: true, per_sale: false, allocation: null },
  { id: "ci_4", establishment_id: "est_01", kind: "fixed", category: "insurance", description: "Seguro de negocio", amount: 1956, frequency: "annual", starts_on: "2026-03-10", ends_on: null, vendor: "State Farm", active: true, per_sale: false, allocation: null },
  { id: "ci_5", establishment_id: null, kind: "fixed", category: "accounting", description: "Contador", amount: 1200, frequency: "annual", starts_on: "2026-01-15", ends_on: null, vendor: "CPA Gómez", active: true, per_sale: false, allocation: { method: "sales" } },
  { id: "ci_6", establishment_id: "est_02", kind: "variable", category: "supplies", description: "Estuche, líquido y limpiador", amount: 2, frequency: "monthly", starts_on: "2026-01-01", ends_on: null, vendor: null, active: true, per_sale: true, allocation: null },
  { id: "ci_7", establishment_id: "est_01", kind: "fixed", category: "salaries", description: "Optómetra (contrato)", amount: 2800, frequency: "monthly", starts_on: "2026-01-01", ends_on: null, vendor: "Dra. Pérez", active: true, per_sale: false, allocation: null },
  { id: "ci_8", establishment_id: "est_02", kind: "fixed", category: "equipment", description: "Autorrefractómetro", amount: 4200, frequency: "one_time", starts_on: "2026-06-01", ends_on: null, vendor: "Topcon", active: true, per_sale: false, amortize_months: 36, allocation: null },
].map((c) => ({ ...c, amount_cents: Math.round(c.amount * 100), tax_category: c.category === "rent" ? "rent_lease" : "other_expenses", monthly: c.frequency === "annual" ? d2(c.amount / 12) : c.frequency === "one_time" ? d2(c.amount / (c.amortize_months || 1)) : c.amount, attachment_key: null, attachment_url: null }));

// F4: como el servidor (entityWaterfall): la cuenta del mes trae también los gastos fijos (propios + compartidos) y el resultado.
const withFixed = (w, fixed) => ({ ...w, contribution_pct: w.net ? Math.round(w.contribution / w.net * 1000) / 10 : null, fixed: d2(fixed), result: d2(w.contribution - fixed), manual_included: true });
function pnl(month) {
  const list = SALES.filter((s) => s._day.startsWith(month));
  const mk = (st) => { const l = list.filter((s) => s._store === st.id); const f = figures(l); const fixed = sum(COSTS.filter((c) => c.establishment_id === st.id && !c.per_sale), (c) => c.monthly); const shared = d2(1200 / 12 * (l.length / Math.max(1, list.length))); const cogs = f.cost, fees = f.fee, com = f.commission; const contribution = d2(f.net - cogs - fees - com); const result = d2(contribution - fixed - shared);
    return { establishment_id: st.id, code: st.code, name: st.name, kind: st.kind, sales_count: l.length, net_sales: f.net, shipping_income: 0, cogs, payment_fees: fees, commissions: com, variable_manual: 0, fixed, shared, variable_total: d2(fees + com), contribution, contribution_pct: f.net ? d2(contribution / f.net * 100) : null, fixed_total: d2(fixed + shared), result, break_even: contribution > 0 ? Math.round((fixed + shared) / (contribution / f.net)) : null, waterfall: withFixed(f.waterfall, fixed + shared), settlement: null }; };
  const stores = STORES.map(mk); const web = SALES.filter((s) => s._store === "web" && s._day.startsWith(month));
  const t = {}; for (const k of ["net_sales", "cogs", "payment_fees", "commissions", "variable_manual", "fixed", "shared", "variable_total", "contribution", "fixed_total", "result", "sales_count", "shipping_income"]) t[k] = d2(sum(stores, (s) => s[k]));
  t.contribution_pct = t.net_sales ? d2(t.contribution / t.net_sales * 100) : null; t.break_even = t.contribution > 0 ? Math.round(t.fixed_total / (t.contribution / t.net_sales)) : null; t.waterfall = withFixed(figures(list.filter((s) => s._store !== "web")).waterfall, sum(stores, (s) => s.fixed) + sum(stores, (s) => s.shared));
  const bySeller = SELLERS.map((s) => { const l = list.filter((x) => x.seller_code === s.code); return { seller_code: s.code, net_sales: sum(l, (x) => x.net), pct: s.commission_pct, commission: sum(l, (x) => x.commission) }; }).filter((s) => s.net_sales);
  return { month, stores, total: t, sellers: bySeller, item_charges: {}, web_count: web.length };
}
const categoryReport = () => {
  const list = SALES.filter((s) => s._day >= "2026-11-01" && s._day <= "2026-11-30" && s._store !== "web");
  return null;
};
export const hooks = [
  (m, p, q) => p === "/admin/store-costs/pnl" ? j(pnl(q.month || "2026-12")) : null,
  (m, p, q) => p === "/admin/store-costs" && m === "GET" ? j({ items: COSTS.filter((c) => !q.store || c.establishment_id === q.store || (q.store === "shared" && !c.establishment_id)) }) : null,
  (m, p, q) => p === "/admin/store-status" ? j({ stores: STORES.map((s) => ({ id: s.id, code: s.code, name: s.name })), status: storeStatus(q.store || "est_02") }) : null,
  (m, p) => p === "/admin/costing/rules" ? j({ rules: RULES, rows: RULES, items: RULES }) : null,
];
const RULES = [
  { id: "r1", key: "frame_brand:DiCaprio", scope: "frame_brand", match_key: "DiCaprio", label: "Montura DiCaprio", kind: "per_order", amount: 17, amount_cents: 1700, active: true },
  { id: "r2", key: "lab", scope: "fixed", label: "Laboratorio (montaje)", kind: "per_order", amount: 10, amount_cents: 1000, active: true },
  { id: "r3", key: "reserva", scope: "order_percent", label: "Reserva para devoluciones", kind: "order_percent", pct: 3, active: true },
];
function storeStatus(id) {
  const st = STORES.find((s) => s.id === id) || STORES[1]; const L = SALES.filter((s) => s._store === id);
  const tot = (a, b) => { const l = L.filter((s) => s._day >= a && s._day <= b); return { total: d2(sum(l, (s) => s.total)), count: l.length, units: l.length, avg_ticket: l.length ? d2(sum(l, (s) => s.total) / l.length) : 0 }; };
  const sellers = SELLERS.filter((s) => s.establishment_id === id).map((s) => { const l = L.filter((x) => x.seller_code === s.code && x._day === TODAY); return { id: s.id, code: s.code, name: s.name, active: true, has_user: true, terminal_code: "T1", today_total: d2(sum(l, (x) => x.total)), today_count: l.length }; });
  return { store: { id, code: st.code, name: st.name, is_active: true }, today: tot(TODAY, TODAY), yesterday: tot("2026-12-04", "2026-12-04"), week: tot("2026-11-30", TODAY), month: tot("2026-12-01", TODAY), balance_due: d2(sum(L.filter((s) => s.balance > 0), (s) => s.balance)), insurance_due: 420,
    tills: [{ id: "t_" + id, code: "T1", name: "Caja 1", is_active: true, register: { id: "cs2", opened_at: "2026-12-05T14:00:00Z", opening: 150, expected: 612.5, cash_in_sales: 462.5, shared: false }, sellers: sellers.map((s) => ({ id: s.id, code: s.code, name: s.name, active: true })) }],
    register: null, sellers, pending: { approvals: 1, voids: 0, with_balance: { count: L.filter((s) => s.balance > 0).length, amount: d2(sum(L.filter((s) => s.balance > 0), (s) => s.balance)) }, insurance_claims: 2, ready: L.filter((s) => s._stage === "shipped").slice(0, 4).map((s) => ({ id: s.sale_id, number: s.number, customer: s.customer, balance: s.balance, seller_code: s.seller_code, stage: "shipped" })) },
    recent: L.slice(-8).reverse().map((s) => ({ id: s.sale_id, number: s.number, seller_code: s.seller_code, terminal_code: "T1", total: s.total, balance: s.balance, status: "completed", delivered: s._stage === "delivered", created_at: s.sold_at })), attention: [{ kind: "approvals_pending", tone: "warn", n: 2 }, { kind: "voids_requested", tone: "info", n: 1 }] };
}
export { COSTS, pnl };
