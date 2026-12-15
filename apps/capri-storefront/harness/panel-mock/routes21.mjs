// F21 «Contabilidad a la vista»: API simulada del servidor para la Parte P (panel). SIN servidores reales; datos cuyas identidades cuadran al centavo.
// Contrato: SPEC-F21-desglose-contable.md Parte S (S2 período, S3 rubro a rubro). La escribe OTRO agente a la vez: aquí solo se SUPONE (ver
// INFORME-F21-frente.md → «Qué supuse»). Todo es de dólares con dos decimales, igual que el servidor real; por dentro se calcula en centavos enteros.
//
// Se APAGA por defecto (= servidor sin F21: f9, f12, f13b, f19 y f20 siguen igual). Se enciende con MOCK_F21=1 o con `s21.mode.on = true`.
//   · s21.mode.server = "new" | "old"
//        "new" = contrato S2–S4: `period`, `by_month`, `explain`, `accordions`, `not_in_accordions`, `sales.orders`, intervalos (`from`/`to`).
//        "old" = el servidor de HOY: `waterfall` por tienda y total en finance/rules, y el desglose actual de /store-costs/breakdown (sin período,
//                sin lista de ventas…). Con él, `contribution`, `contribution_pct` y `result` de pnl.stores[i] siguen siendo la CUENTA VIEJA (sin reglas %).
//   · s21.mode.truncate = N    → la lista de ventas se corta en N filas (`truncated:true`), con totales completos
//   · s21.mode.payrollHidden   → las partidas de sueldos llegan sin descripción ni importe (quien no puede ver nómina): solo el subtotal
//   · s21.mode.fail            → 500 en el desglose
//   · s21.mode.skew            → la lista de ventas NO suma el total (para ver la fila de «ajuste»)
//   · s21.log                  → cada lectura (ruta + consulta)
// «Hoy» de este simulador: 2026-12-14 (el día del pedido del dueño). El guion fija el reloj de la página a ese día.
import { STORES } from "./world.mjs";
export const TODAY = process.env.MOCK_F21_TODAY || "2026-12-14";
export const TZ = "America/Chicago";
const j = (b, s = 200) => ({ status: s, contentType: "application/json", body: JSON.stringify(b) });
const d = (c) => Math.round(c) / 100;
const rnd = Math.round;

export const s21 = { mode: { on: process.env.MOCK_F21 === "1", server: process.env.MOCK_F21_SERVER === "old" ? "old" : "new", truncate: 0, payrollHidden: false, fail: false, skew: false }, log: [] };
export const reset21 = (over = {}) => { s21.mode = { on: process.env.MOCK_F21 === "1", server: process.env.MOCK_F21_SERVER === "old" ? "old" : "new", truncate: 0, payrollHidden: false, fail: false, skew: false, ...over }; s21.log = []; };

const MONTHS = ["2026-09", "2026-10", "2026-11", "2026-12"];
const CUR = TODAY.slice(0, 7);
const DAYS_ELAPSED = Number(TODAY.slice(8, 10));
const daysIn = (ym) => { const [y, m] = ym.split("-").map(Number); return new Date(Date.UTC(y, m, 0)).getUTCDate(); };
export const monthsBetween = (from, to) => { const out = []; let [y, m] = from.split("-").map(Number); const [ty, tm] = to.split("-").map(Number); while (y < ty || (y === ty && m <= tm)) { out.push(`${y}-${String(m).padStart(2, "0")}`); m += 1; if (m > 12) { m = 1; y += 1; } } return out; };

// ── Reparto por MAYOR RESTO: las partes suman EXACTAMENTE el total ────────────────────────────────────────────────────────────────────────────
function allocate(total, weights) {
  const sum = weights.reduce((a, w) => a + w, 0);
  if (!sum) return weights.map(() => 0);
  const raw = weights.map((w) => (total * w) / sum);
  const out = raw.map(Math.floor);
  let left = total - out.reduce((a, v) => a + v, 0);
  const order = raw.map((r, i) => [r - Math.floor(r), i]).sort((a, b) => b[0] - a[0] || a[1] - b[1]);
  for (let k = 0; left > 0; k = (k + 1) % order.length, left -= 1) out[order[k][1]] += 1;
  return out;
}

// ── Partidas de costo (centavos) ──────────────────────────────────────────────────────────────────────────────────────────────────────────
const FACTOR = { daily: [365, 12], weekly: [52, 12], biweekly: [26, 12], monthly: [1, 1], quarterly: [1, 3], annual: [1, 12] };
const ITEMS = [
  { id: "ci_a1", est: "est_01", kind: "fixed", category: "rent", tax: "rent", description: "Renta del local", cents: 240000, frequency: "monthly" },
  { id: "ci_a2", est: "est_01", kind: "fixed", category: "salaries", tax: "payroll", description: "Optómetra (contrato)", cents: 280000, frequency: "monthly" },
  { id: "ci_a3", est: "est_01", kind: "fixed", category: "insurance", tax: "insurance", description: "Seguro de negocio", cents: 195600, frequency: "annual" },
  { id: "ci_a4", est: "est_01", kind: "fixed", category: "utilities", tax: "utilities", description: "Electricidad", cents: 31000, frequency: "monthly" },
  { id: "ci_a5", est: "est_01", kind: "fixed", category: "licenses", tax: "taxes_licenses", description: "Licencia de óptica", cents: 72000, frequency: "annual" },
  { id: "ci_a6", est: "est_01", kind: "variable", category: "supplies", tax: "supplies", description: "Consumibles de laboratorio", cents: 8000, frequency: "monthly" },
  { id: "ci_b1", est: "est_02", kind: "fixed", category: "rent", tax: "rent", description: "Renta del local", cents: 115000, frequency: "monthly" },
  { id: "ci_b2", est: "est_02", kind: "fixed", category: "salaries", tax: "payroll", description: "Sueldo del optómetra", cents: 60000, frequency: "monthly" },
  { id: "ci_b3", est: "est_02", kind: "fixed", category: "salaries", tax: "payroll", description: "Sueldo de la asistente (semanal)", cents: 6000, frequency: "weekly" },
  { id: "ci_b4", est: "est_02", kind: "fixed", category: "utilities", tax: "utilities", description: "Electricidad", cents: 17956, frequency: "monthly" },
  { id: "ci_b5", est: "est_02", kind: "fixed", category: "insurance", tax: "insurance", description: "Seguro de negocio", cents: 120000, frequency: "annual" },
  { id: "ci_b6", est: "est_02", kind: "fixed", category: "equipment", tax: "depreciation", description: "Autorrefractómetro", cents: 420000, frequency: "one_time", amortize: 36 },
  { id: "ci_b7", est: "est_02", kind: "fixed", category: "licenses", tax: "taxes_licenses", description: "Licencia de óptica", cents: 60000, frequency: "annual" },
  { id: "ci_b8", est: "est_02", kind: "variable", category: "supplies", tax: "supplies", description: "Consumibles de laboratorio", cents: 12607, frequency: "monthly" },
  { id: "ci_b9", est: "est_02", kind: "variable", category: "shipping", tax: "other", description: "Flete de monturas", cents: 10000, frequency: "monthly" },
  { id: "ci_b10", est: "est_02", kind: "variable", category: "supplies", tax: "supplies", description: "Estuche, líquido y limpiador", cents: 200, frequency: "monthly", per_sale: true },
  { id: "ci_s1", est: null, kind: "fixed", category: "accounting", tax: "professional_fees", description: "Contador", cents: 120000, frequency: "annual", alloc: { method: "sales" } },
  { id: "ci_s2", est: null, kind: "fixed", category: "subscriptions", tax: "software", description: "Software de gestión", cents: 30000, frequency: "monthly", alloc: { method: "percent", shares: { est_02: 60, est_01: 40 } } },
  { id: "ci_s3", est: null, kind: "fixed", category: "other", tax: "other", description: "Publicidad compartida", cents: 35000, frequency: "monthly", alloc: { method: "sales" } },
];
const itemMonthly = (it) => (it.frequency === "one_time" ? rnd(it.cents / (it.amortize || 1)) : rnd((it.cents * FACTOR[it.frequency][0]) / FACTOR[it.frequency][1]));
const isTaxItem = (it) => it.tax === "taxes_licenses" || it.tax === "payroll_taxes";
const bucketOf = (it) => (it.per_sale ? "per_sale" : it.est === null ? "shared" : it.kind === "fixed" ? (isTaxItem(it) ? "taxes" : "fixed") : "variable");

// ── Un mes de una tienda: las piezas (centavos). Op2 de diciembre es el caso de la captura del dueño. ────────────────────────────────────────
// Op2 dic: neto 4,215.50 · fijos 2,885.71 · regla 3 % → contribución 2,685.97 · equilibrio 4,528.98 · resultado −199.74.
const K = { "2026-09": [0.8, 0.78], "2026-10": [0.92, 0.9], "2026-11": [1.12, 1.08], "2026-12": [1, 1] }; // [Op2, Op1]
const BASE = {
  est_02: {
    sellers: [["DAN", 250000, 5], ["RR01", 120000, 4], ["MAR", 51550, 6]], tax: 32000, count: 31, voided: 2,
    cogs: { frames: 35000, lenses: 30000, treatments: 9310, per_order: 6000, per_sale: 4000, adjust: 0 }, per_order_n: 6, per_sale_n: 20, exempt_own: 8, exempt_none: 3,
    fees: [["credit", 9300, 14], ["debit", 2496, 9]], fee_adjust: 1200, web_fee: 0, web_net: 0,
  },
  est_01: {
    sellers: [["LUZ", 200000, 5], ["PAT", 138822, 4]], tax: 24000, count: 24, voided: 1,
    cogs: { frames: 30000, lenses: 26000, treatments: 7000, per_order: 5000, per_sale: 0, adjust: 310 }, per_order_n: 5, per_sale_n: 0, exempt_own: 0, exempt_none: 0,
    fees: [["credit", 7800, 11], ["debit", 1900, 7]], fee_adjust: 0, web_fee: 0, web_net: 0,
  },
};
const RULE = { key: "reserva_devoluciones", label: "Reserva para devoluciones", pct: 3 };
const METHODS = { credit: "Tarjeta de crédito", debit: "Débito" };

/** Las piezas de una tienda en un mes, centavos enteros. `net`, `gross`, comisiones, cobros… salen de aquí; el resto se deriva. */
function monthParts(estId, month) {
  const k = (K[month] || [1, 1])[estId === "est_02" ? 0 : 1];
  const B = BASE[estId];
  const scale = (v) => (month === "2026-12" ? v : rnd(v * k));
  const sellers = B.sellers.map(([code, net, pct]) => ({ seller_code: code, net: scale(net), pct }));
  const net = sellers.reduce((a, s) => a + s.net, 0);
  const tax = scale(B.tax);
  const gross = net + tax;
  const cogs = Object.fromEntries(Object.entries(B.cogs).map(([n, v]) => [n, scale(v)]));
  cogs.total = cogs.frames + cogs.lenses + cogs.treatments + cogs.per_order + cogs.per_sale + cogs.adjust;
  const sc = month === CUR ? 1 : 1;
  const sellerRows = sellers.map((s) => ({ seller_code: s.seller_code, net_sales: s.net, pct: s.pct, commission: rnd((s.net * s.pct) / 100) }));
  const commission = sellerRows.reduce((a, s) => a + s.commission, 0);
  const methods = B.fees.map(([code, c, n]) => ({ method_code: code, amount: scale(c), count: Math.max(1, rnd(n * (month === "2026-12" ? 1 : k))) }));
  const feeTillSum = methods.reduce((a, m) => a + m.amount, 0);
  const feeAdjust = scale(B.fee_adjust);
  const fee = feeTillSum + feeAdjust + B.web_fee;
  const rule = rnd((net * RULE.pct) / 100);
  const count = Math.max(1, rnd(B.count * (month === "2026-12" ? 1 : k)));
  return { estId, month, sellers: sellerRows, net, tax, gross, cogs, commission, methods, feeAdjust, fee, rule, count, voided: B.voided, per_order_n: B.per_order_n, per_sale_n: scale(B.per_sale_n), exempt_own: B.exempt_own, exempt_none: B.exempt_none, sc };
}

/** Todas las partes de una (tienda, mes): las partidas con lo que cargan y la cascada completa. */
function entityMonth(estId, month, netByStore) {
  const P = monthParts(estId, month);
  const shared = []; // partidas compartidas con la parte de esta tienda
  const own = []; // partidas propias
  for (const it of ITEMS) {
    const monthly = itemMonthly(it);
    if (it.est === estId && !it.per_sale) own.push({ it, charged: monthly, month_total: monthly, share: null });
    else if (it.est === null) {
      const ids = ["est_01", "est_02"];
      let parts;
      if (it.alloc.method === "percent") parts = allocate(monthly, ids.map((id) => it.alloc.shares[id] || 0));
      else parts = allocate(monthly, ids.map((id) => netByStore[id] || 0));
      shared.push({ it, charged: parts[ids.indexOf(estId)], month_total: monthly, share: monthly ? Math.round((parts[ids.indexOf(estId)] / monthly) * 1000) / 10 : null });
    }
  }
  const fixedOwn = own.filter((x) => x.it.kind === "fixed").reduce((a, x) => a + x.charged, 0);
  const manual = own.filter((x) => x.it.kind === "variable").reduce((a, x) => a + x.charged, 0);
  const fixedShared = shared.reduce((a, x) => a + x.charged, 0);
  const fixed = fixedOwn + fixedShared;
  const variable = P.commission + P.fee + P.rule + manual;
  const gp = P.net - P.cogs.total;
  const contribution = gp - variable;
  return { P, own, shared, fixedOwn, fixedShared, fixed, manual, variable, gp, contribution, result: contribution - fixed };
}

const wfOf = (E) => ({
  gross: d(E.P.gross), tax: d(E.P.tax), net: d(E.P.net), cogs: d(E.P.cogs.total),
  per_sale_total: d(E.P.cogs.per_sale), per_sale_exempt_own_frame: E.P.exempt_own, per_sale_exempt_no_frame: E.P.exempt_none, frame_cost_skipped: 0, frame_cost_skipped_sales: 0,
  gross_profit: d(E.gp), gross_profit_pct: E.P.net ? Math.round((E.gp / E.P.net) * 1000) / 10 : null,
  variable: { seller_commission: d(E.P.commission), payment_fee: d(E.P.fee), percent_rules: [{ key: RULE.key, label: RULE.label, amount: d(E.P.rule) }], manual: d(E.manual), total: d(E.variable) },
  contribution: d(E.contribution), contribution_pct: E.P.net ? Math.round((E.contribution / E.P.net) * 1000) / 10 : null,
  fixed: d(E.fixed), result: d(E.result), manual_included: true, source: "sale_fact",
});

/** Suma de cascadas EN CENTAVOS (sin perder un centavo): el total de varias tiendas o varios meses. */
function sumEntities(list) {
  const z = { gross: 0, tax: 0, net: 0, cogs: 0, per_sale: 0, commission: 0, fee: 0, rule: 0, manual: 0, variable: 0, gp: 0, contribution: 0, fixed: 0, fixedOwn: 0, fixedShared: 0, result: 0, count: 0, exempt_own: 0, exempt_none: 0 };
  for (const E of list) {
    z.gross += E.P.gross; z.tax += E.P.tax; z.net += E.P.net; z.cogs += E.P.cogs.total; z.per_sale += E.P.cogs.per_sale; z.commission += E.P.commission; z.fee += E.P.fee; z.rule += E.P.rule;
    z.manual += E.manual; z.variable += E.variable; z.gp += E.gp; z.contribution += E.contribution; z.fixed += E.fixed; z.fixedOwn += E.fixedOwn; z.fixedShared += E.fixedShared; z.result += E.result; z.count += E.P.count; z.exempt_own += E.P.exempt_own; z.exempt_none += E.P.exempt_none;
  }
  return z;
}
const wfOfSum = (z) => ({
  gross: d(z.gross), tax: d(z.tax), net: d(z.net), cogs: d(z.cogs), per_sale_total: d(z.per_sale), per_sale_exempt_own_frame: z.exempt_own, per_sale_exempt_no_frame: z.exempt_none, frame_cost_skipped: 0, frame_cost_skipped_sales: 0,
  gross_profit: d(z.gp), gross_profit_pct: z.net ? Math.round((z.gp / z.net) * 1000) / 10 : null,
  variable: { seller_commission: d(z.commission), payment_fee: d(z.fee), percent_rules: [{ key: RULE.key, label: RULE.label, amount: d(z.rule) }], manual: d(z.manual), total: d(z.variable) },
  contribution: d(z.contribution), contribution_pct: z.net ? Math.round((z.contribution / z.net) * 1000) / 10 : null,
  fixed: d(z.fixed), result: d(z.result), manual_included: true, source: "sale_fact",
});
/** El punto de equilibrio ÚNICO (lib/store-costs.ts → breakEvenCents): fijos ÷ (contribución ÷ ingreso), nulo sin margen positivo. */
const breakEven = (fixed, contribution, revenue) => { const cm = revenue > 0 ? contribution / revenue : null; return cm !== null && cm > 0 ? rnd(fixed / cm) : null; };

/** Un mes con TODAS las tiendas (el reparto de compartidos necesita las ventas de las dos). */
function monthEntities(month) {
  const net = { est_01: monthParts("est_01", month).net, est_02: monthParts("est_02", month).net };
  return { est_01: entityMonth("est_01", month, net), est_02: entityMonth("est_02", month, net) };
}
const storesIn = (store) => (store && store !== "all" ? STORES.filter((s) => s.id === store) : STORES);

// ── Período ────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
/** {from,to} de la consulta (month | from&to). `null` + motivo si no vale. */
function periodOf(q, allowRange) {
  const ok = (v) => /^\d{4}-(0[1-9]|1[0-2])$/.test(String(v || ""));
  if (q.month) { if (!ok(q.month)) return { err: "bad_month" }; return { from: q.month, to: q.month }; }
  if ((q.from || q.to) && allowRange) {
    if (!ok(q.from) || !ok(q.to)) return { err: "bad_month" };
    if (q.from > q.to) return { err: "bad_range" };
    const months = monthsBetween(q.from, q.to);
    if (months.length > 24) return { err: "bad_range" };
    return { from: q.from, to: q.to };
  }
  return { from: CUR, to: CUR };
}

// ── /admin/finance/rules ──────────────────────────────────────────────────────────────────────────────────────────────────────────────────
function financeRules(q) {
  const allow = s21.mode.server === "new";
  const per = periodOf(q, allow);
  if (per.err) return j({ reason: per.err }, 400);
  const months = (allow ? monthsBetween(per.from, per.to) : [CUR]).filter((mo) => MONTHS.includes(mo));
  const scope = q.store && q.store !== "all" ? q.store : null;
  const per_month = months.map((mo) => ({ mo, E: monthEntities(mo) }));
  const charges = {}; const rowsByStore = [];
  for (const s of STORES) {
    const Es = per_month.map((x) => x.E[s.id]);
    const z = sumEntities(Es);
    const w = wfOfSum(z);
    const fixedForBE = z.fixed;
    const be = breakEven(fixedForBE, z.contribution, z.net);
    const old = s21.mode.server === "old";
    // La cuenta VIEJA (servidor de hoy): contribución SIN la regla %, resultado sobre esa contribución.
    const contribOld = old ? z.contribution + z.rule : z.contribution;
    const row = {
      establishment_id: s.id, code: s.code, name: s.name, kind: "own", sales_count: z.count, net_sales: d(z.net), shipping_income: 0, cogs: d(z.cogs), payment_fees: d(z.fee), commissions: d(z.commission),
      variable_manual: d(z.manual), fixed: d(z.fixedOwn), shared: d(z.fixedShared), variable_total: d(old ? z.variable - z.rule : z.variable), contribution: d(contribOld),
      contribution_pct: z.net ? Math.round((contribOld / z.net) * 1000) / 10 : null, fixed_total: d(z.fixed), result: d(contribOld - z.fixed), break_even: be === null ? null : d(be), waterfall: w, settlement: null,
    };
    rowsByStore.push({ row, z });
    for (const x of per_month) for (const c of [...x.E[s.id].own, ...x.E[s.id].shared]) { (charges[c.it.id] ||= {}); charges[c.it.id][s.id] = (charges[c.it.id][s.id] || 0) + c.charged; }
    // por venta: cargo = importe × ventas cargadas
    const perSale = ITEMS.find((it) => it.per_sale && it.est === s.id);
    if (perSale) { const n = per_month.reduce((a, x) => a + x.E[s.id].P.per_sale_n, 0); (charges[perSale.id] ||= {})[s.id] = n * perSale.cents; }
  }
  const view = rowsByStore.filter(({ row }) => !scope || row.establishment_id === scope);
  const zt = sumEntities(per_month.flatMap((x) => (scope ? [x.E[scope]] : Object.values(x.E))));
  const wt = wfOfSum(zt);
  const beT = breakEven(zt.fixed, zt.contribution, zt.net);
  const oldT = s21.mode.server === "old";
  const cT = oldT ? zt.contribution + zt.rule : zt.contribution;
  const total = { net_sales: d(zt.net), shipping_income: 0, cogs: d(zt.cogs), payment_fees: d(zt.fee), commissions: d(zt.commission), variable_manual: d(zt.manual), fixed: d(zt.fixedOwn), shared: d(zt.fixedShared), variable_total: d(oldT ? zt.variable - zt.rule : zt.variable),
    contribution: d(cT), contribution_pct: zt.net ? Math.round((cT / zt.net) * 1000) / 10 : null, fixed_total: d(zt.fixed), result: d(cT - zt.fixed), break_even: beT === null ? null : d(beT), sales_count: zt.count, waterfall: wt };
  const salesCount = Object.fromEntries(rowsByStore.map(({ row }) => [row.establishment_id, row.sales_count]));
  const items = ITEMS.filter((it) => !scope || it.est === null || it.est === scope).map((it) => {
    const cm = charges[it.id] || {};
    const perSaleN = it.per_sale ? per_month.reduce((a, x) => a + x.E[it.est].P.per_sale_n, 0) : null;
    return {
      id: it.id, establishment_id: it.est, kind: it.kind, category: it.category, tax_category: it.tax, description: it.description, amount_cents: it.cents, frequency: it.frequency, amortize_months: it.amortize || null,
      starts_on: "2026-01-01", ends_on: null, vendor: null, notes: null, active: true, per_sale: Boolean(it.per_sale), allocation: it.alloc || null, amount: it.cents / 100, enabled: true,
      monthly: it.per_sale ? d(it.cents * (perSaleN ?? 0)) : d(itemMonthly(it)),
      charged: Object.entries(cm).map(([establishment_id, c]) => ({ establishment_id, amount: d(c) })),
    };
  });
  const out = {
    month: per.to,
    stores: STORES.map((s) => ({ id: s.id, code: s.code, name: s.name, color: s.color, is_active: true, kind: "own" })),
    sales_count: salesCount, items,
    rules: [
      { id: "frame_cost:all", kind: "frame_cost", match_key: "all", label: "Costo de la montura (proveedor, marca o montura de tienda)", amount: 0, unit: "fixed", active: true, sort_order: -1, synthetic: true, enabled: { total: 2, on: 2 } },
      { id: "rule_lab", kind: "order_fixed", match_key: "laboratorio", label: "Laboratorio (montaje)", amount: 10, unit: "fixed", active: true, sort_order: 10, enabled: true },
      { id: "rule_reserva", kind: "order_percent", match_key: RULE.key, label: RULE.label, amount: 3, unit: "percent", active: true, sort_order: 20, enabled: true },
    ],
    commissions: { default_pct: 4, sellers: [["DAN", "Daniela Ruiz", "est_02", 5], ["RR01", "Rafael Rojas", "est_02", 4], ["MAR", "Marilin García", "est_02", 6], ["LUZ", "Luz Mena", "est_01", 5], ["PAT", "Patricia Vega", "est_01", 4]].map(([code, name, est, pct], i) => ({ id: `sel_${i + 1}`, code, name, pct, active: true, establishment_id: est })) },
    taxes: { rate_pct: 7, source: "database" }, profit_target_pct: 30,
    pnl: { month: per.to, total, stores: view.map(({ row }) => row) },
  };
  if (allow) {
    const months2 = monthsBetween(per.from, per.to);
    out.period = { from: per.from, to: per.to, months: months2, partial: months2.includes(CUR), label_days: months2.includes(CUR) ? DAYS_ELAPSED : null };
    out.pnl.period = out.period;
  }
  return j(out);
}

// ── Lista de ventas (de la tienda, hora de la tienda). Sin nombres de pacientes ni receta. ────────────────────────────────────────────────────
function ordersOf(Es, months) {
  const rows = [];
  for (const mo of months) for (const E of Es.filter((x) => x.P.month === mo)) {
    const P = E.P; const n = Math.max(1, P.count - 1);
    const nets = allocate(P.net + 1500, Array.from({ length: n }, (_, i) => 3 + ((i * 7) % 5))); // las ventas suman neto + el reembolso (1,500)
    const taxes = allocate(P.tax + 110, nets); const cogs = allocate(P.cogs.total + 400, nets);
    const dim = mo === CUR ? DAYS_ELAPSED : daysIn(mo);
    const sellerCodes = P.sellers.flatMap((s) => Array(Math.max(1, Math.round(s.net_sales / 20000))).fill(s.seller_code));
    nets.forEach((net, i) => {
      const day = 1 + Math.floor((i * dim) / n); const hh = 9 + (i * 5) % 9; const mm = (i * 17) % 60;
      rows.push({ id: `${E.P.estId}_${mo}_${i}`, number: `${E.P.estId === "est_02" ? "OP2" : "OP1"}-${String(100 + i + (mo.slice(5) === "12" ? 18 : 0)).padStart(6, "0")}`, date: `${mo}-${String(day).padStart(2, "0")} ${String(hh).padStart(2, "0")}:${String(mm).padStart(2, "0")}`,
        channel: "pos", kind: "sale", gross: d(net + taxes[i]), tax: d(taxes[i]), net: d(net), cogs: d(cogs[i]), seller_code: sellerCodes[i % sellerCodes.length], store: E.P.estId === "est_02" ? "Op2" : "Op1" });
    });
    // el reembolso: una fila propia con signo
    rows.push({ id: `${E.P.estId}_${mo}_refund`, number: `${E.P.estId === "est_02" ? "OP2" : "OP1"}-R${mo.slice(5)}`, date: `${mo}-${String(Math.min(dim, 9)).padStart(2, "0")} 16:05`, channel: "pos", kind: "refund", gross: d(-(1500 + 110)), tax: d(-110), net: d(-1500), cogs: d(-400), seller_code: null, store: E.P.estId === "est_02" ? "Op2" : "Op1" });
  }
  rows.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : a.number < b.number ? -1 : 1));
  return rows;
}

// ── /admin/store-costs/breakdown ──────────────────────────────────────────────────────────────────────────────────────────────────────────
function breakdown(q) {
  if (s21.mode.fail) return j({ message: "boom" }, 500);
  const allow = s21.mode.server === "new";
  const per = periodOf(q, allow);
  if (per.err) return j({ reason: per.err }, 400);
  const months = (allow ? monthsBetween(per.from, per.to) : [per.to]).filter((mo) => MONTHS.includes(mo));
  const scope = q.store && q.store !== "all" ? q.store : null;
  const view = storesIn(scope);
  const all = months.map((mo) => ({ mo, E: monthEntities(mo) }));
  const Es = all.flatMap((x) => view.map((s) => x.E[s.id]));
  const z = sumEntities(Es); const w = wfOfSum(z);
  const beZ = breakEven(z.fixed, z.contribution, z.net);

  // por tienda (para los selectores y las tablas por tienda)
  const perStore = STORES.map((s) => { const zz = sumEntities(all.map((x) => x.E[s.id])); const ww = wfOfSum(zz); return { id: s.id, code: s.code, name: s.name, net_sales: d(zz.net), sales_count: zz.count, result: ww.result, waterfall: ww }; }).filter((s) => !scope || s.id === scope);

  // cargos de cobro por método y vendedores, sumados de los meses
  const mapSum = (arr, key, fields) => { const m = new Map(); for (const r of arr) { const k = r[key]; const cur = m.get(k) || { [key]: k, ...Object.fromEntries(fields.map((f) => [f, 0])) }; for (const f of fields) cur[f] += r[f]; m.set(k, cur); } return [...m.values()]; };
  const methods = mapSum(Es.flatMap((E) => E.P.methods.map((x) => ({ ...x }))), "method_code", ["amount", "count"]).sort((a, b) => b.amount - a.amount);
  const tillFees = methods.reduce((a, m) => a + m.amount, 0);
  const sellers = mapSum(Es.flatMap((E) => E.P.sellers.map((x) => ({ ...x }))), "seller_code", ["net_sales", "commission"]).map((s) => ({ seller_code: s.seller_code, net_sales: d(s.net_sales), pct: null, commission: d(s.commission) }));
  for (const s of sellers) { const src = Es.flatMap((E) => E.P.sellers).find((x) => x.seller_code === s.seller_code); s.pct = src?.pct ?? null; }

  // partidas (con lo que cargaron en lo que se ve)
  const items = []; let salaryHiddenTotal = 0; let salaryHiddenN = 0;
  for (const it of ITEMS) {
    if (scope && it.est !== null && it.est !== scope) continue;
    let charged = 0; let monthTotal = 0; let nMonths = 0; let perSaleN = null;
    for (const x of all) {
      if (it.per_sale) { if (!view.some((s) => s.id === it.est)) continue; const n = x.E[it.est].P.per_sale_n; perSaleN = (perSaleN ?? 0) + n; charged += n * it.cents; monthTotal += n * it.cents; nMonths += 1; continue; }
      const parts = it.est === null ? view.map((s) => x.E[s.id].shared.find((c) => c.it.id === it.id)).filter(Boolean) : it.est === scope || (!scope && view.some((s) => s.id === it.est)) ? [x.E[it.est].own.find((c) => c.it.id === it.id)].filter(Boolean) : [];
      for (const c of parts) charged += c.charged;
      if (parts.length) { monthTotal += parts[0].month_total; nMonths += 1; }
    }
    if (!charged) continue;
    const bucket = it.per_sale ? "variable" : it.est === null ? "shared" : it.kind;
    const hidden = false;
    if (s21.mode.payrollHidden && allow && (it.category === "salaries" || it.tax === "payroll")) { salaryHiddenTotal += charged; salaryHiddenN += 1; continue; }
    items.push({
      id: it.id, description: hidden ? null : it.description, category: it.category, tax_category: it.tax, bucket, per_sale: Boolean(it.per_sale), owner_store: it.est ? STORES.find((s) => s.id === it.est).code : null,
      amount: hidden ? null : d(it.cents), frequency: it.frequency, amortize_months: it.amortize || null, allocation_method: it.est === null ? it.alloc.method : null,
      month_total: d(monthTotal), charged: d(charged), share_pct: it.est === null && monthTotal ? Math.round((charged / monthTotal) * 1000) / 10 : null, sales_count: perSaleN,
      ...(allow ? { accordion: it.per_sale ? "per_sale" : it.est === null ? "shared" : isTaxItem(it) ? "taxes" : it.kind, group: it.category === "salaries" || it.tax === "payroll" ? "salaries" : null,
        factor: ({ weekly: { num: 52, den: 12 }, annual: { num: 1, den: 12 } })[it.frequency] || null, configured_monthly: d(itemMonthly(it)), starts_on: null, ends_on: null, kind: it.kind, months_charged: nMonths } : {}),
    });
  }
  const order = { fixed: 0, variable: 1, shared: 2 };
  items.sort((a, b) => order[a.bucket] - order[b.bucket] || b.charged - a.charged);

  const feeWeb = 0;
  const cogsOut = { frames: d(Es.reduce((a, E) => a + E.P.cogs.frames, 0)), lenses: d(Es.reduce((a, E) => a + E.P.cogs.lenses, 0)), treatments: d(Es.reduce((a, E) => a + E.P.cogs.treatments, 0)), per_order: d(Es.reduce((a, E) => a + E.P.cogs.per_order, 0)), per_sale: d(z.per_sale), adjust: d(Es.reduce((a, E) => a + E.P.cogs.adjust, 0)), total: w.cogs };
  const web = 0;
  const calendar = { days: daysIn(per.to), left: per.to === CUR ? daysIn(per.to) - DAYS_ELAPSED + 1 : 0, is_current: per.to === CUR };
  const sums = sumEntities(Es);
  const out = {
    month: per.to, store: scope ? (({ id, code, name }) => ({ id, code, name }))(view[0]) : null, stores: perStore, waterfall: w,
    sales: { gross: d(z.gross), sales_tax: d(z.tax), net: d(z.net), pos_net: d(z.net - web), web_net: d(web), taxable_net: d(rnd(z.net * 0.62)), exempt_net: d(z.net - rnd(z.net * 0.62)), shipping_income: 0, count: z.count, avg_ticket: z.count ? d(rnd(z.net / z.count)) : null },
    cogs: cogsOut,
    fees: { total: w.variable.payment_fee, by_method: methods.map((m) => ({ method_code: m.method_code, amount: d(m.amount), count: m.count })), web: d(feeWeb), adjust: d(z.fee - tillFees - feeWeb) },
    commissions: { total: w.variable.seller_commission, sellers, adjust: d(z.commission - sellers.reduce((a, s) => a + rnd(s.commission * 100), 0)) },
    items,
    totals: { net_sales: w.net, shipping_income: 0, cogs: w.cogs, payment_fees: w.variable.payment_fee, commissions: w.variable.seller_commission, variable_manual: w.variable.manual, fixed: d(z.fixedOwn), shared: d(z.fixedShared), variable_total: w.variable.total, contribution: w.contribution, contribution_pct: w.contribution_pct, fixed_total: w.fixed, result: w.result, break_even: beZ === null ? null : d(beZ) },
    calendar,
  };
  if (!allow) return j(out);

  // ── Contrato nuevo (S2 + S3): los nombres REALES de lib/pnl-breakdown.ts (INFORME-F21-servidor.md) ──
  out.period = { from: per.from, to: per.to, months: monthsBetween(per.from, per.to), partial: months.includes(CUR), label_days: months.includes(CUR) ? DAYS_ELAPSED : 0 };
  out.by_month = all.map((x) => { const zz = sumEntities(view.map((s) => x.E[s.id])); const b = breakEven(zz.fixed, zz.contribution, zz.net); return { month: x.mo, waterfall: wfOfSum(zz), break_even: b === null ? null : d(b), sales_count: zz.count }; });
  const orders = ordersOf(Es, months).map(({ id, ...r }) => ({ ...r, date: r.date.slice(0, 10), shipping: 0 })); // sin id; fecha del día de la tienda
  const tot = { count: orders.length, gross: d(z.gross), shipping: 0, tax: d(z.tax), net: d(z.net), cogs: d(z.cogs - 0) };
  const cap = s21.mode.truncate || 2000;
  const shown = orders.slice(0, cap);
  const skew = s21.mode.skew ? 1 : 0;
  if (skew && shown.length) shown[0] = { ...shown[0], net: d(rnd(shown[0].net * 100) + 7) };
  const sumC = (k) => shown.reduce((a, r) => a + rnd(r[k] * 100), 0);
  const omitted = { count: tot.count - shown.length, gross: d(rnd(tot.gross * 100) - sumC("gross")), shipping: 0, tax: d(rnd(tot.tax * 100) - sumC("tax")), net: d(rnd(tot.net * 100) - sumC("net")), cogs: d(rnd(tot.cogs * 100) - sumC("cogs")) };
  const none = { count: 0, gross: 0, shipping: 0, tax: 0, net: 0, cogs: 0 };
  out.sales.orders = { rows: shown, truncated: orders.length > shown.length, totals: tot, omitted };
  out.sales.by_channel = { pos: tot, web: none };
  out.sales.reversals = { rows: [], count: Es.reduce((a, E) => a + E.P.voided, 0), amount: 0, truncated: false, in_account: false };
  const perOrderTot = Es.reduce((a, E) => a + E.P.cogs.per_order, 0);
  const psN = Es.reduce((a, E) => a + E.P.per_sale_n, 0);
  out.cogs.lines = [
    { key: "frames", label: "Monturas", line: "cogs.frames", type: "frame", amount: cogsOut.frames, qty: z.count, orders: z.count },
    { key: "lenses", label: "Lentes", line: "cogs.lenses", type: "lens", amount: cogsOut.lenses, qty: z.count, orders: z.count },
    { key: "treatments", label: "Tratamientos", line: "cogs.treatments", type: "treatment", amount: cogsOut.treatments, qty: z.count, orders: z.count },
    { key: "rule_lab", label: "Laboratorio (montaje)", line: "cogs.per_order", type: "per_order", amount: cogsOut.per_order, qty: z.count, orders: z.count },
    ...(cogsOut.per_sale ? [{ key: "ci_b10", label: "Estuche, líquido y limpiador", line: "cogs.per_sale", type: "per_sale", amount: cogsOut.per_sale, qty: psN, orders: psN }] : []),
  ];
  out.cogs.per_sale_items = [{ item_id: "ci_b10", description: "Estuche, líquido y limpiador", unit_amount: 2, sales: psN, amount: d(z.per_sale) }].filter((x) => x.amount > 0);
  out.cogs.per_sale_exempt = { own_frame: z.exempt_own, no_frame: z.exempt_none };
  out.cogs.frame_skipped = { amount: 0, sales: 0 };
  out.cogs.manual_cost_sales = null; out.cogs.undefined_lines = 0;
  out.rules = w.variable.percent_rules.map((r) => ({ key: r.key, label: r.label, pct: RULE.pct, base: w.net, amount: r.amount, rounding: null }));
  const sal = items.filter((i) => i.group === "salaries");
  const salTotal = d(sal.reduce((a, i) => a + rnd(i.charged * 100), 0) + salaryHiddenTotal);
  const noSal = s21.mode.salaries === "none";
  out.salaries = noSal ? { total: 0, count: 0, item_ids: [], registered: false, missing_months: months.slice() } : { total: salTotal, count: sal.length + salaryHiddenN, item_ids: sal.map((i) => i.id), registered: sal.length + salaryHiddenN > 0, missing_months: [] };
  const sumItems = (f) => d(items.filter(f).reduce((a, i) => a + rnd(i.charged * 100), 0) + (f({ bucket: "fixed", tax_category: "payroll", group: "salaries" }) ? salaryHiddenTotal : 0));
  const cfg = (b) => d(ITEMS.filter((it) => (!scope || it.est === null || it.est === scope) && bucketOf(it) === b && !it.per_sale).reduce((a, it) => a + (b === "shared" ? 0 : itemMonthly(it)), 0)) * months.length;
  const cfgShared = d(ITEMS.filter((it) => it.est === null).reduce((a, it) => a + itemMonthly(it), 0)) * months.length;
  const catalogCogs = d(z.cogs - z.per_sale - perOrderTot);
  const nA = (id) => ITEMS.filter((it) => (id === "per_sale" ? it.per_sale : false)).length;
  out.accordions = [
    { id: "fixed", configured: cfg("fixed"), charged: sumItems((i) => i.bucket === "fixed" && !isTaxCat(i)), line: "fixed", by_line: {}, items: 0, note_key: "month_normalised" },
    { id: "variable", configured: cfg("variable"), charged: sumItems((i) => i.bucket === "variable" && !i.per_sale), line: "variable.manual", by_line: {}, items: 0, note_key: "manual_items" },
    { id: "shared", configured: Math.round(cfgShared * 100) / 100, charged: d(z.fixedShared), line: "fixed", by_line: {}, items: 0, note_key: "shared_split" },
    { id: "per_sale", configured: d((ITEMS.filter((it) => it.per_sale).reduce((a, it) => a + it.cents, 0) + 1000) * z.count), charged: d(z.per_sale + perOrderTot), line: "cogs.per_sale+per_order", by_line: {}, items: nA("per_sale"), note_key: "per_sale_in_cogs" },
    { id: "taxes", configured: Math.round(d(ITEMS.filter((it) => (!scope || it.est === scope) && it.est !== null && isTaxItem(it)).reduce((a, it) => a + itemMonthly(it), 0)) * months.length * 100) / 100, charged: sumItems((i) => i.bucket === "fixed" && isTaxCat(i)), line: "fixed", by_line: {}, items: 0, note_key: "taxes_in_fixed" },
    { id: "commissions", configured: null, charged: w.variable.seller_commission, line: "variable.seller_commission", by_line: {}, items: 0, note_key: "commission_by_seller" },
  ];
  out.not_in_accordions = [
    { id: "catalog_cogs", charged: catalogCogs, line: "cogs", note_key: "catalog_cogs" },
    { id: "payment_fees", charged: w.variable.payment_fee, line: "variable.payment_fee", note_key: "payment_fees" },
    { id: "percent_rules", charged: w.variable.percent_rules.reduce((a, r) => a + r.amount, 0), line: "variable.percent_rules", note_key: "percent_rules" },
  ];
  const accSum = out.accordions.reduce((a, x) => a + rnd(x.charged * 100), 0); const outSum = out.not_in_accordions.reduce((a, x) => a + rnd(x.charged * 100), 0);
  const totalCost = rnd(w.cogs * 100) + rnd(w.variable.total * 100) + rnd(w.fixed * 100);
  out.accordions_check = { accordions: d(accSum), not_in_accordions: d(outSum), total_cost: d(totalCost), diff_cents: totalCost - accSum - outSum };
  const fraction = w.net ? w.contribution / w.net : null;
  out.break_even = { fixed: w.fixed, contribution: w.contribution, revenue: w.net, fraction, value: beZ === null ? null : d(beZ), result: w.result, gap: beZ === null ? null : d(rnd(w.net * 100) - beZ), per_day_left: beZ !== null && beZ > rnd(w.net * 100) && calendar.left > 0 ? Math.ceil((beZ - rnd(w.net * 100)) / calendar.left) / 100 : null };
  const rulesSum = w.variable.percent_rules.reduce((a, r) => a + r.amount, 0);
  out.totals.contribution_before_rules = d(rnd(w.contribution * 100) + rnd(rulesSum * 100)); out.totals.result_before_rules = d(rnd(w.result * 100) + rnd(rulesSum * 100));
  void sums;
  const margin = w.net ? (w.contribution / w.net) * 100 : null;
  out.explain = {
    net_sales: { gross: w.gross, tax: w.tax, shipping: 0, net: w.net },
    gross_profit: { net: w.net, cogs: w.cogs, value: w.gross_profit },
    commissions: { base: w.net, commission: w.variable.seller_commission },
    variable: { commission: w.variable.seller_commission, payment_fee: w.variable.payment_fee, percent_rules: rulesSum, manual: w.variable.manual, value: w.variable.total },
    fixed_total: { own: d(z.fixedOwn), shared: d(z.fixedShared), value: w.fixed },
    contribution: { gross_profit: w.gross_profit, variable: w.variable.total, value: w.contribution, revenue: w.net, fraction, pct: w.contribution_pct, before_rules: out.totals.contribution_before_rules },
    break_even: { fixed: w.fixed, contribution: w.contribution, revenue: w.net, margin: margin === null ? null : Math.round(margin * 100) / 100, value: beZ === null ? null : d(beZ) },
    result: { contribution: w.contribution, fixed: w.fixed, value: w.result },
  };
  return j(out);
}
const isTaxCat = (i) => i.tax_category === "taxes_licenses" || i.tax_category === "payroll_taxes";

export const hooks = [
  (m, p, q) => {
    if (!s21.mode.on) return null;
    if (m === "GET" && p === "/admin/finance/rules") { s21.log.push({ route: "rules", q: { ...q } }); return financeRules(q); }
    // «Reglas» también lee el resumen de precios (ajuste y banda): aquí vacío, solo para que la vista abra con F21 encendido.
    if (m === "GET" && p === "/admin/pricing/overview") {
      const st = q.store && q.store !== "all" ? STORES.find((x) => x.id === q.store) : null;
      return j({ store: st ? { id: st.id, code: st.code, name: st.name } : null, frames: { rule: null, case_rule: null, overrides: [], counts: { frames: 0, cases: 0 } },
        lenses: { designs: [], materials: [], base: [], photo: [], ar: [], store: null }, commissions: { sellers: [] }, costs: { taxes: { rate_pct: 8.25 }, rules: [] } });
    }
    if (m === "GET" && p === "/admin/store-costs/breakdown") { s21.log.push({ route: "breakdown", q: { ...q } }); return breakdown(q); }
    return null;
  },
];
/** Para las pruebas del modelo: el cuerpo ya leído (mismo contrato que sirve el simulador). */
export const breakdownOf = (q = {}) => JSON.parse(breakdown(q).body);
export const rulesOf = (q = {}) => JSON.parse(financeRules(q).body);
export { CUR, STORES };
