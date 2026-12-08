// API simulada del panel con retardo artificial. Sin servidores reales.
export const STORES = [
  { id: "est_01", code: "Op1", name: "Fry Family Clinic", color: "#1B7F4C", active: true },
  { id: "est_02", code: "Op2", name: "El Rancho 39", color: "#B5651D", active: true },
];
const ACCESS = { profit: true, commission: true };
const TOT = { sales: 12345.5, count: 42, units: 55, avg_ticket: 293.9, cost: 4000, profit: 8000, margin_pct: 64, paid: 9000, balance: 3345.5, waterfall: { cogs: 4000 } };
const ROWS = Array.from({ length: 6 }, (_, i) => ({ seller_code: "V" + i, seller_name: "Vendedor " + i, sales: 1000 * (i + 1), count: i + 3, units: i + 4, cost: 300, profit: 700, establishment_id: STORES[i % 2].id }));
const SALE = (i) => ({ id: "sale_" + i, number: "OP1-" + (1000 + i), status: "paid", total_cents: 25000, paid_cents: 25000, balance_cents: 0, created_at: "2026-12-05T15:00:00Z", store: "est_01", establishment_id: "est_01", items: [], payments: [], customer: { name: "Cliente " + i }, order_id: "order_" + i });
const j = (b, s = 200) => ({ status: s, contentType: "application/json", body: JSON.stringify(b) });
export function respond(method, p, u) {
  const q = u.searchParams;
  if (p === "/version") return j({ features: ["multistore"] });
  if (p === "/admin/team/me") return j({ is_admin: true, is_super: true, role: "owner", privileges: [], must_change_password: false, email: "dueno@example.com", first_name: "Dueño" });
  if (method !== "GET") return j({ ok: true });
  if (p === "/admin/tenant/setup") return j({ completed_at: "2026-01-01T00:00:00Z", pending: 0, steps: [] });
  if (p === "/admin/establishments") return j({ establishments: STORES, stores: STORES });
  if (p === "/admin/sales-analytics/insights") return j({ totals: TOT, rows: ROWS, access: ACCESS, current: { count: 42 } });
  if (p === "/admin/sales-analytics/summary") return j({ current: { count: 42, sales: 1 }, previous: { count: 3 } });
  if (p === "/admin/sales-analytics/sales") return j({ sales: Array.from({ length: 12 }, (_, i) => SALE(i)), rows: Array.from({ length: 12 }, (_, i) => SALE(i)), count: 12, totals: { sales: 3000, paid: 2500, balance: 500, count: 12 }, access: ACCESS });
  if (p === "/admin/order-board") return j({ orders: [], stages: {}, rows: [], count: 0, board: [] });
  if (p === "/admin/pos/cash-report") return j({ totals: { cash_net_cents: 120000, cash_in_cents: 150000, cash_out_cents: 30000 }, by_method: [], movements: [], establishments: [], rows: [] });
  if (p === "/admin/pos/start-map") return j({ pending: { in_lab: { count: 2, cents: 5000 }, to_deliver: { count: 1, cents: 100, balance_cents: 300 }, on_street: { count: 1, cents: 900 }, overdue_balances: { count: 0 }, approvals: 0, open_tills: 1 }, steps: [] });
  if (p === "/admin/pos/context") return j({ stores: STORES, establishments: STORES, terminals: [], methods: [], payment_methods: [], seller: null, settings: {} });
  if (p === "/admin/sellers") return j({ sellers: [{ code: "V1", name: "Vendedor 1", establishment_id: "est_01", active: true, id: "sel_1" }], count: 1 });
  if (p === "/admin/costing/summary") return j({ orders: [], count: 0, totals: {}, summary: {} });
  return j({ items: [], list: [], rows: [], count: 0, total: 0, totals: {}, data: [], orders: [], sales: [], products: [], sellers: [], stores: [], events: [], entries: [], members: [], users: [], patients: [], requests: [], counts: {}, settings: {}, access: ACCESS });
}
export async function install(ctx, { delay = 700, calls = [], t0 = () => 0, respondFn = respond } = {}) {
  await ctx.route((u) => !["localhost", "127.0.0.1"].includes(u.hostname), (r) => r.abort());
  await ctx.route(/\/medusa\//, async (route) => {
    const req = route.request(); const u = new URL(req.url()); const p = u.pathname.replace(/^.*\/medusa(-staging)?/, "");
    if (req.method() === "OPTIONS") return route.fulfill({ status: 204 });
    const m = req.method(); const at = Date.now();
    // F5: el cuerpo de las escrituras, para comparar «mismas llamadas, mismos cuerpos» (routes6.mjs lo lee de globalThis.__body).
    const postBody = req.postData() || "";
    calls.push({ m, p, q: u.search, at: at - t0(), ...(m === "GET" ? {} : { body: postBody }) });
    await new Promise((r) => setTimeout(r, delay));
    globalThis.__body = postBody; // justo antes de responder (síncrono): ninguna petición concurrente lo pisa
    return route.fulfill(respondFn(m, p, u));
  });
}
