// Quinto lote (F4 «Finanzas por tienda»): /admin/costing/summary, /admin/finance/receivables-aging,
// /admin/finance/discounts-voids y /admin/store-costs/journal sobre el MISMO mundo simulado (world.mjs).
// Sin servidores reales. `mode.f4`: "ok" | "fail" | "forbidden" (aging y descuentos) | "bad" (el aging no cuadra).
import { STORES, SELLERS, SALES, TODAY, inRange, figures, sum } from "./world.mjs";
const j = (b, s = 200) => ({ status: s, contentType: "application/json", body: JSON.stringify(b) });
export const f4 = { mode: "ok", role: "owner" };
const c = (v) => Math.round(v * 100);
const r2 = (v) => Math.round(v * 100) / 100;
const storeOf = (q) => (q.store && q.store !== "all" ? q.store : "");

// ── /admin/costing/summary: la ventana y cada pedido traen SU waterfall ──
function summary(q) {
  const from = q.from || "0000-01-01", to = q.to || TODAY, st = storeOf(q);
  const list = SALES.filter((s) => inRange(s, from, to, st) && (!q.seller || s.seller_code === q.seller));
  const f = figures(list);
  const orders = list.slice().sort((a, b) => b.sold_at.localeCompare(a.sold_at)).slice(0, 60).map((s) => ({ order_id: s.order_id, display_id: s.number.replace("#", ""), created_at: s.sold_at, customer_name: s.customer, seller_code: s.seller_code, undefined_costs: s.missing_cost ? 1 : 0, waterfall: s.waterfall, gross: s.total, net_base: s.net, cost_total: s.cost, margin: r2(s.net - s.cost), profit_pct_net: s.margin_pct }));
  return {
    totals: { orders: list.length, gross: f.sales, revenue: f.sales, cost: f.cost, profit: f.profit, margin: f.profit, profit_pct_net: f.margin_pct, profit_target_pct: 30, profit_target_amount: r2(f.sales * 0.3), profit_gap: r2(f.profit - f.sales * 0.3) },
    waterfall: f.waterfall, orders, truncated: false,
    by_kind: [{ kind: "frame", label: "Armazones", amount: r2(f.cost * 0.45) }, { kind: "lens", label: "Lentes", amount: r2(f.cost * 0.4) }, { kind: "lab", label: "Laboratorio", amount: r2(f.cost * 0.15) }],
  };
}

// ── Antigüedad de cobros: los saldos abiertos del mundo, en tramos por días desde la venta ──
const bucketOf = (age) => (age <= 30 ? "d0_30" : age <= 60 ? "d31_60" : age <= 90 ? "d61_90" : "d90_plus");
const zero = () => ({ d0_30: { cents: 0, count: 0 }, d31_60: { cents: 0, count: 0 }, d61_90: { cents: 0, count: 0 }, d90_plus: { cents: 0, count: 0 } });
function group(list, keyf, rowf) {
  const buckets = zero(); let total = 0; const rows = new Map(); const byStore = new Map();
  const add = (acc, s, cents) => { const b = bucketOf(s._age); acc.buckets[b].cents += cents; acc.buckets[b].count += 1; acc.total_cents += cents; acc.count += 1; };
  const mk = () => ({ total_cents: 0, count: 0, buckets: zero() });
  const all = mk();
  for (const s of list) {
    const cents = c(s.balance); add(all, s, cents);
    const k = keyf(s); if (!rows.has(k)) rows.set(k, { ...rowf(s), ...mk(), oldest_days: 0, numbers: [], store_ids: [] });
    const row = rows.get(k); add(row, s, cents); row.oldest_days = Math.max(row.oldest_days, s._age); row.numbers.push(s.number); if (!row.store_ids.includes(s._store)) row.store_ids.push(s._store);
    if (!byStore.has(s._store)) { const st = STORES.find((x) => x.id === s._store); byStore.set(s._store, { store_id: s._store, code: st?.code || "WEB", name: st?.name || "Web", ...mk() }); }
    add(byStore.get(s._store), s, cents);
  }
  void buckets; void total;
  return { ...all, by_store: [...byStore.values()], rows: [...rows.values()].sort((a, b) => b.total_cents - a.total_cents) };
}
function aging(q) {
  const st = storeOf(q); const from = q.from, to = q.to;
  const list = SALES.filter((s) => s.balance > 0 && (!st || s._store === st) && (!from || !to || (s._day >= from && s._day <= to)));
  // Dos aseguradoras ficticias: el 20 % de los saldos antiguos los debe una aseguradora y NO se suma al paciente.
  const ins = list.filter((s, i) => s._age > 14 && i % 5 === 0);
  const pat = list.filter((s) => !ins.includes(s));
  const patients = group(pat, (s) => s.customer, (s) => ({ key: s.customer, name: s.customer, phone: s.customer_phone }));
  const insurers = group(ins, (s) => (s._store === "est_01" ? "Aetna" : "Humana"), (s) => ({ key: s._store === "est_01" ? "Aetna" : "Humana", name: s._store === "est_01" ? "Aetna" : "Humana" }));
  const onStreet = c(sum(list.filter((s) => !ins.includes(s)), (s) => s.balance));
  const bad = f4.mode === "bad";
  return { asof: TODAY, store: st || "all", buckets: [{ key: "d0_30", from: 0, to: 30 }, { key: "d31_60", from: 31, to: 60 }, { key: "d61_90", from: 61, to: 90 }, { key: "d90_plus", from: 91, to: null }], patients, insurers: f4.role === "seller" ? null : insurers, period: from && to ? { from, to } : null,
    check: { on_street_cents: bad ? onStreet + 4500 : onStreet, on_street_ok: !bad, executive_cents: from && to ? onStreet : null, executive_ok: from && to ? true : null } };
}

// ── Descuentos y anulaciones: reglas deterministas sobre las ventas del mundo ──
const state = (s, i) => (i % 17 === 3 ? "voided" : i % 29 === 5 ? "deleted" : "completed");
function dv(q) {
  const from = q.from, to = q.to, st = storeOf(q);
  const list = SALES.filter((s) => s._store !== "web" && inRange(s, from, to, st));
  const mk = () => ({ sales_count: 0, sales_cents: 0, discount_count: 0, discount_cents: 0, discount_list_cents: 0, voided_count: 0, voided_cents: 0, deleted_count: 0, deleted_cents: 0, _pct: 0 });
  const fin = (g) => ({ ...g, avg_pct: g.discount_list_cents ? Math.round(g.discount_cents / g.discount_list_cents * 1000) / 10 : null, avg_pct_simple: g.discount_count ? Math.round(g._pct / g.discount_count * 10) / 10 : null });
  const clean = ({ _pct, ...x }) => x; void clean;
  const acc = { rows: new Map(), seller: new Map(), store: new Map(), month: new Map(), totals: mk() };
  const voids = [], deletions = [];
  list.forEach((s, i) => {
    const stt = state(s, i); const cents = c(s.total); const disc = s.discount ? c(s.discount) : 0; const sel = SELLERS.find((x) => x.code === s.seller_code); const stn = STORES.find((x) => x.id === s._store);
    const month = s._day.slice(0, 7);
    const keys = { rows: `${month}|${s._store}|${s.seller_code}`, seller: s.seller_code, store: s._store, month };
    for (const [k, m] of Object.entries(acc)) {
      if (k === "totals") continue;
      if (!m.has(keys[k])) m.set(keys[k], { month, store_id: s._store, store_code: stn.code, store_name: stn.name, seller_key: s.seller_code, seller_code: s.seller_code, seller_name: sel?.name, ...mk() });
    }
    for (const g of [acc.totals, ...Object.keys(keys).map((k) => acc[k].get(keys[k]))]) {
      if (stt === "deleted") { g.deleted_count++; g.deleted_cents += cents; continue; }
      if (stt === "voided") { g.voided_count++; g.voided_cents += cents; continue; }
      g.sales_count++; g.sales_cents += cents;
      if (disc) { g.discount_count++; g.discount_cents += disc; g.discount_list_cents += cents + disc; g._pct += (disc / (cents + disc)) * 100; }
    }
    const ev = { sale_id: s.sale_id, number: s.number, date: s._day, store_id: s._store, store_code: stn.code, seller_code: s.seller_code, seller_name: sel?.name, total_cents: cents, note: stt === "voided" ? "Cliente cambió de idea" : "", at: s.sold_at, by: "Ana Lugo" };
    if (stt === "voided") voids.push({ ...ev, reason: i % 2 ? "error" : "return" });
    if (stt === "deleted") deletions.push({ ...ev, reason: null });
  });
  const out = (m) => [...m.values()].map(fin).map(({ _pct, ...x }) => x);
  const reasons = (l) => Object.values(l.reduce((a, e) => { const k = e.reason || "none"; (a[k] ||= { reason: k, count: 0, cents: 0 }); a[k].count++; a[k].cents += e.total_cents; return a; }, {}));
  const { _pct, ...totals } = fin(acc.totals); void _pct;
  return { from, to, store: st || "all", rows: out(acc.rows), totals, by_seller: out(acc.seller), by_store: out(acc.store), by_month: out(acc.month), voids, deletions, void_reasons: reasons(voids), delete_reasons: reasons(deletions) };
}

// ── Libro diario: una línea por venta y cuenta + los costos fijos del mes, sobre el mismo mundo ──
const ACC = { sales: ["4000", "Ventas netas", "Net sales", "ingresos"], cogs: ["5000", "Costo de lo vendido", "Cost of goods sold", "costo"], comm: ["6100", "Comisión del vendedor", "Seller commission", "variable"], fee: ["6200", "Comisión de pago", "Payment fee", "variable"], reserve: ["6300", "Reserva para devoluciones", "Returns reserve", "variable"], fixed: ["7000", "Gastos fijos del mes", "Fixed expenses", "fijo"] };
function journal(q) {
  const from = q.from || q.month || "2026-11", to = q.to || q.month || from; const st = q.store && q.store !== "all" ? q.store : "";
  const f = `${from}-01`, t = `${to}-31`;
  const list = SALES.filter((s) => s._store !== "web" && inRange(s, f, t, st)).sort((a, b) => a._day.localeCompare(b._day));
  const lines = []; const push = (s, key, debit, credit, kind = "sale", ref, desc) => { if (!debit && !credit) return; const [code, es, en, section] = ACC[key]; const stn = STORES.find((x) => x.id === (s ? s._store : st)) || STORES[0]; lines.push({ date: s ? s._day : `${from}-28`, code, account_es: es, account_en: en, section, store_id: stn.id, store_code: stn.code, store_name: stn.name, kind, ref: ref || s.number, ref_id: s?.sale_id || null, description: desc || s.items, debit: r2(debit), credit: r2(credit), signed: r2(credit - debit) }); };
  for (const s of list) { push(s, "sales", 0, s.net); push(s, "cogs", s.cost, 0); push(s, "comm", s.commission, 0); push(s, "fee", s.fee, 0); push(s, "reserve", r2(s.net * 0.03), 0); }
  const months = [...new Set(list.map((s) => s._day.slice(0, 7)))];
  for (const m of months) for (const stn of STORES.filter((x) => !st || x.id === st)) push(null, "fixed", 1250, 0, "item", `${stn.code}-${m}`, "Renta y servicios");
  for (const l of lines.filter((x) => x.code === "7000")) { l.date = `${l.ref.split("-").slice(1).join("-")}-28`; }
  lines.sort((a, b) => a.date.localeCompare(b.date));
  const sec = (k) => r2(lines.filter((l) => l.section === k).reduce((a, l) => a + l.signed, 0));
  const by = new Map(); for (const l of lines) { if (!by.has(l.code)) by.set(l.code, { code: l.code, es: l.account_es, en: l.account_en, section: l.section, debit: 0, credit: 0, lines: 0 }); const a = by.get(l.code); a.debit = r2(a.debit + l.debit); a.credit = r2(a.credit + l.credit); a.lines++; }
  const debit = r2(lines.reduce((a, l) => a + l.debit, 0)), credit = r2(lines.reduce((a, l) => a + l.credit, 0));
  const statement = { net_sales: sec("ingresos"), cogs: -sec("costo"), variable: -sec("variable"), fixed: -sec("fijo"), result: r2(credit - debit) };
  const chk = (id, a) => ({ id, journal: a, statement: a, diff: 0 });
  return { meta: { from, to, months, store_id: st || "all", consolidated: !st, currency: "USD" }, lines, by_account: [...by.values()], totals: { debit, credit, result: r2(credit - debit) }, statement,
    checks: [chk("net_sales", statement.net_sales), chk("cogs", statement.cogs), chk("variable", statement.variable), chk("fixed", statement.fixed), chk("result", statement.result)], ok_reconciles: true, adjustments: 0, balanced: true };
}

export const hooks = [
  (m, p, q) => {
    if (m !== "GET") return null;
    if (p === "/admin/costing/summary") return f4.mode === "fail" ? j({ message: "boom" }, 500) : j(summary(q));
    if (!["/admin/finance/receivables-aging", "/admin/finance/discounts-voids", "/admin/store-costs/journal"].includes(p)) return null;
    if (f4.mode === "fail") return j({ message: "boom" }, 500);
    if (f4.mode === "forbidden") return j({ message: "forbidden_store", reason: "forbidden_store" }, 403);
    if (p === "/admin/finance/receivables-aging") return j(aging(q));
    if (p === "/admin/finance/discounts-voids") return f4.role === "owner" ? j(dv(q)) : j({ message: "forbidden", reason: "forbidden" }, 403);
    return j(journal(q));
  },
];
