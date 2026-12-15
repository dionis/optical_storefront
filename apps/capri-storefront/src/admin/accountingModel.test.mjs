// Pruebas de accountingModel.js (F21 · Parte P). Se corren con:  node --test src/admin/accountingModel.test.mjs
// Los datos son los del simulador del contrato (harness/panel-mock/routes21.mjs: Op2 de diciembre = la captura del dueño: ventas netas 4,215.50,
// fijos 2,885.71, regla 3 %, contribución 2,685.97, equilibrio 4,528.98). Aquí se prueba lo que hace el panel con esas respuestas: la tira lee la
// cascada, cada pestaña suma a su cifra al centavo, el intervalo mes a mes suma al total y cada ayuda lleva sus cifras reales.
// ── Mapa del módulo (F21) ──
// Usa: accountingModel.js, i18n/parts/f21-accounting.js, harness/panel-mock/routes21.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { s21, reset21, breakdownOf, rulesOf } from "../../harness/panel-mock/routes21.mjs";
import F21 from "../i18n/parts/f21-accounting.js";
import * as M from "./accountingModel.js";

const DICT = { ...F21.es, "adm.wf.net": "Ingreso neto", "adm.wf.gross": "Venta bruta", "adm.wf.tax": "Impuesto", "adm.wf.cogs": "Costo de lo vendido", "adm.wf.grossProfit": "Ganancia bruta", "adm.wf.sellerCommission": "Comisión de vendedores", "adm.wf.paymentFee": "Comisión del cobro", "adm.wf.manual": "Variables manuales", "adm.wf.variable": "Gastos variables", "adm.wf.contribution": "Margen de contribución", "adm.wf.fixed": "Gastos fijos del mes", "adm.wf.fixedOwn": "Fijos propios", "adm.wf.fixedShared": "Fijos compartidos", "adm.wf.result": "Resultado del mes", "adm.wf.breakEven": "Punto de equilibrio", "adm.scr.sc.costs": "Costos del mes" };
const t = (k, p = {}) => String(DICT[k] ?? k).replace(/\{(\w+)\}/g, (_, n) => (p[n] === undefined ? `{${n}}` : p[n]));
const m = (v) => `${v < 0 ? "-" : ""}$${Math.abs(v).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const pct = (v) => `${Math.round(Number(v) * 10) / 10} %`;
const tx = { t, m, pct, methodLabel: (c) => c };
const C = (v) => Math.round(v * 100);
const SCOPES = [{ store: "est_02", month: "2026-12" }, { store: "all", month: "2026-12" }, { store: "est_01", month: "2026-11" }, { store: "est_02", from: "2026-09", to: "2026-12" }, { store: "all", from: "2026-09", to: "2026-12" }];

test("la tira lee la cascada: Op2 de la captura del dueño (4,215.50 · 2,885.71 · 63.7 % · 4,528.98 · −199.74), con el servidor de HOY", () => {
  reset21({ on: true, server: "old" });
  const fin = rulesOf({ store: "est_02" });
  const focus = fin.pnl.stores[0];
  // la cuenta VIEJA sigue en el objeto (la captura: 66.7 % y −73.27): la tira no la puede usar
  assert.equal(focus.contribution_pct, 66.7);
  assert.equal(focus.result, -73.27);
  const cards = Object.fromEntries(M.stripCards(focus).map((c) => [c.k, c]));
  assert.equal(cards.net_sales.value, 4215.5);
  assert.equal(cards.fixed_total.value, 2885.71);
  assert.equal(cards.contribution.value, 2685.97);
  assert.equal(cards.contribution.pct, 63.7);
  assert.equal(cards.break_even.value, 4528.98);
  assert.equal(cards.result.value, -199.74);
  assert.equal(cards.result.tone, "bad");
  assert.equal(cards.gross_profit.value, 3372.4);
  for (const c of M.stripCards(focus)) assert.ok(![2812.44, -73.27, 66.7].includes(c.value) && c.pct !== 66.7, `${c.k} lee la cuenta vieja`);
});

test("sin cascada la tira queda vacía: nunca cae a la cuenta vieja", () => {
  assert.deepEqual(M.stripCards({ contribution: 10, contribution_pct: 50, result: 3, break_even: 9 }), []);
  assert.deepEqual(M.stripCards(null), []);
});

test("la línea de cuenta cuadra a la vista en todas las tiendas y períodos", () => {
  for (const server of ["old", "new"]) {
    reset21({ on: true, server });
    for (const q of SCOPES.filter((s) => server === "new" || !s.from)) {
      const b = breakdownOf(q);
      const line = M.accountLine(b.waterfall);
      assert.equal(line.known, true);
      assert.equal(line.gap, 0, `${server} ${JSON.stringify(q)}`);
    }
  }
  const bad = M.accountLine({ net: 100, cogs: 40, variable: { total: 10 }, contribution: 49.99, fixed: 20, result: 29.99 });
  assert.equal(bad.gapContribution, 1, "una diferencia de un centavo se ve");
  assert.equal(M.accountLine(null), null);
});

test("cada pestaña suma a su cifra al centavo (todas las tiendas, mes e intervalo, servidor nuevo y de hoy)", () => {
  for (const server of ["old", "new"]) {
    reset21({ on: true, server });
    for (const q of SCOPES.filter((s) => server === "new" || !s.from)) {
      const b = breakdownOf(q);
      for (const tab of M.WINDOW_TABS) {
        const r = M.buildTab(tab, b, tx);
        const label = `${server} ${JSON.stringify(q)} ${tab}`;
        assert.ok(r.rows.length > 0, label);
        assert.deepEqual(r.checks.filter((c) => !c.ok), [], label);
        assert.equal(C(r.total.value), C(r.figure), `${label}: total = cifra`);
        // «Cobros registrados en otro mes» (12.00) y «Costo anotado a mano» son AJUSTES REALES del servidor; ninguna fila de ajuste de más
        assert.deepEqual(r.rows.filter((x) => x.kind === "adjust" && !["fee:adjust", "cogs:adjust", "seller:adjust"].includes(x.id)).map((x) => x.id), [], `${label}: datos coherentes ⇒ sin ajustes propios`);
        // la fila que cierra la pestaña lleva la cifra
        const closing = r.rows.filter((x) => x.kind === "total").pop();
        if (closing && !["full"].includes(tab)) assert.equal(C(closing.value), C(r.figure), label);
      }
    }
  }
});

test("Costos = ingreso neto − resultado, y los acordeones + lo que no está en ninguno = los costos", () => {
  reset21({ on: true, server: "new" });
  for (const q of SCOPES) {
    const b = breakdownOf(q);
    const c = M.costTotals(b.waterfall);
    assert.equal(c.total, c.expected);
    const a = M.accordionTable(b);
    assert.equal(a.gap, 0, JSON.stringify(q));
    assert.equal(C(a.sum), c.total);
  }
  reset21({ on: true, server: "old" });
  assert.equal(M.accordionTable(breakdownOf({ month: "2026-12" })), null, "el servidor de hoy no trae acordeones: el bloque se oculta");
});

test("una diferencia entre el detalle y su línea sale como fila de «ajuste», nunca escondida", () => {
  reset21({ on: true, server: "new" });
  const b = breakdownOf({ month: "2026-12", store: "est_02" });
  const bent = JSON.parse(JSON.stringify(b));
  bent.items.find((i) => i.bucket === "fixed").charged += 0.07;
  const r = M.buildTab("costs", bent, tx);
  const adj = r.rows.filter((x) => x.kind === "adjust");
  assert.ok(adj.some((x) => x.id === "fixed:own-adjust" && C(x.value) === -7), JSON.stringify(adj.map((x) => [x.id, x.value])));
  assert.ok(adj.some((x) => x.id === "fixed:residual" || x.id === "fixed:own-adjust"));
  const bent2 = JSON.parse(JSON.stringify(b)); bent2.commissions.sellers[0].commission += 0.03;
  assert.ok(M.buildTab("costs", bent2, tx).rows.some((x) => x.id === "seller:residual" && C(x.value) === -3));
  // tabla de ventas que no suma
  const bent3 = JSON.parse(JSON.stringify(b)); bent3.waterfall.net = 4215.51;
  assert.ok(M.buildTab("sales", bent3, tx).rows.some((x) => x.id === "sales-adjust"));
});

test("la fila «Salarios» agrupa las partidas de sueldos con su subtotal; quien no ve nómina ve solo el subtotal", () => {
  reset21({ on: true, server: "new" });
  const b = breakdownOf({ month: "2026-12", store: "est_02" });
  const rows = M.fixedRows(b, tx);
  const g = rows.find((x) => x.id === "salaries");
  assert.equal(g.value, 860);
  const kids = rows.filter((x) => x.lvl === 3 && /^item:ci_b[23]$/.test(x.id));
  assert.equal(kids.length, 2);
  assert.equal(C(kids.reduce((a, x) => a + x.value, 0)), C(g.value));
  assert.equal(rows.find((x) => x.id === "salaries:wages").value, 860, "sueldos");
  assert.equal(rows.some((x) => x.id === "salaries:payroll_taxes"), false, "sin impuestos de nómina registrados no hay fila vacía");
  reset21({ on: true, server: "new", payrollHidden: true });
  const hid = M.fixedRows(breakdownOf({ month: "2026-12", store: "est_02" }), tx);
  assert.equal(hid.find((x) => x.id === "salaries").value, 860, "el subtotal sigue");
  assert.equal(hid.filter((x) => /^item:ci_b[23]$/.test(x.id)).length, 0, "sin detalle de sueldos");
  assert.equal(hid.filter((x) => x.kind === "adjust").length, 0, "el subtotal de sueldos sigue sumando en la cuenta");
});

test("el intervalo mes a mes suma al total (y una diferencia se ve)", () => {
  reset21({ on: true, server: "new" });
  for (const store of ["est_02", "all"]) {
    const b = breakdownOf({ store, from: "2026-09", to: "2026-12" });
    const tbl = M.monthTable(b);
    assert.equal(tbl.rows.length, 4);
    assert.equal(tbl.ok, true, JSON.stringify(tbl.gap));
    for (const col of tbl.cols) assert.equal(tbl.rows.reduce((a, r) => a + C(r.cells[col.k]), 0), C(tbl.total[col.k]), col.k);
  }
  const b = breakdownOf({ store: "est_02", from: "2026-09", to: "2026-12" });
  b.by_month[1].waterfall.result += 0.05;
  assert.equal(M.monthTable(b).gap.result, -5);
  assert.equal(M.monthTable(breakdownOf({ store: "est_02", month: "2026-12" })), null, "un mes: sin tabla");
});

test("el equilibrio del intervalo sale del servidor, no de un promedio de los meses", () => {
  reset21({ on: true, server: "new" });
  const b = breakdownOf({ store: "est_02", from: "2026-09", to: "2026-12" });
  const e = b.explain.break_even;
  assert.equal(C(e.fixed), C(b.waterfall.fixed));
  assert.equal(Math.round(e.fixed * 100 / (e.contribution / e.revenue)), C(e.value), "= fijos ÷ (contribución ÷ ingreso) del período");
  const avg = b.by_month.reduce((a, x) => a + x.break_even, 0) / b.by_month.length;
  assert.notEqual(C(avg), C(e.value));
});

test("la lista de ventas suma al total; cortada, el resto se dice con su cifra", () => {
  reset21({ on: true, server: "new" });
  const b = breakdownOf({ month: "2026-12", store: "est_02" });
  const v = M.ordersView(b, 0);
  assert.equal(v.ok, true);
  assert.equal(v.count, 31);
  assert.equal(v.page.length, 31);
  assert.ok(v.all.some((r) => r.kind === "refund" && r.net < 0), "el reembolso es una fila propia con signo");
  assert.equal(v.shown.net, C(b.waterfall.net));
  reset21({ on: true, server: "new", truncate: 10 });
  const tr = M.ordersView(breakdownOf({ month: "2026-12", store: "est_02" }), 0);
  assert.equal(tr.truncated, true);
  assert.equal(tr.all.length, 10);
  assert.equal(tr.restN, 21);
  assert.equal(tr.shown.net + tr.rest.net, tr.totals.net, "lo listado + el resto = el total");
  assert.ok(tr.rest.net !== 0);
  reset21({ on: true, server: "old" });
  assert.equal(M.ordersView(breakdownOf({ month: "2026-12" })), null);
});

test("cada ayuda lleva sus cifras reales (Op2, diciembre) y el equilibrio escribe la cuenta de la captura", () => {
  reset21({ on: true, server: "new" });
  const o = M.operandsOf(breakdownOf({ month: "2026-12", store: "est_02" }));
  const ex = (topic) => M.helpExample(topic, o, tx, "Op2, dic 2026");
  const be = ex("fin.breakEven");
  assert.equal(be.real, true);
  for (const s of ["Con tus cifras — Op2, dic 2026", "$2,885.71", "$2,685.97", "$4,215.50", "63.72 %", "$4,528.98"]) assert.ok(be.example.includes(s), `${s} ∉ ${be.example}`);
  assert.ok(ex("fin.kpi.netSales").example.includes("$4,535.50") && ex("fin.kpi.netSales").example.includes("$320.00") && ex("fin.kpi.netSales").example.includes("$4,215.50"));
  assert.ok(ex("fin.grossProfit").example.includes("$843.10") && ex("fin.grossProfit").example.includes("$3,372.40"));
  assert.ok(ex("fin.fixedTotal").example.includes("$2,456.23") && ex("fin.fixedTotal").example.includes("$429.48") && ex("fin.fixedTotal").example.includes("$2,885.71"));
  assert.ok(ex("fin.contribution").example.includes("Reserva para devoluciones $126.47") && ex("fin.contribution").example.includes("$2,685.97"));
  assert.ok(ex("fin.contributionMargin").example.includes("63.72 %"));
  assert.ok(ex("fin.kpi.result").example.includes("−$199.74"));
  // con el servidor de HOY (sin `explain`): las cifras de la cascada y el % de un decimal, avisándolo
  reset21({ on: true, server: "old" });
  const old = M.operandsOf(breakdownOf({ month: "2026-12", store: "est_02" }));
  const be2 = M.helpExample("fin.breakEven", old, tx, "Op2, dic 2026");
  assert.ok(be2.real && be2.example.includes("$4,528.98") && be2.example.includes("63.7 %") && /redondeado/.test(be2.example));
  // sin cifras: nunca se inventan; quien llama rotula el genérico como «Ejemplo ilustrativo»
  assert.equal(M.helpExample("fin.breakEven", null, tx, "x").real, false);
  assert.equal(M.operandsOf(null), null);
});

test("cada acordeón dice Configurado y Cargado; con el servidor de hoy lo cargado sale de las partidas, y por venta dice por qué no", () => {
  reset21({ on: true, server: "new" });
  const b = breakdownOf({ month: "2026-12", store: "est_02" });
  const fin = rulesOf({ store: "est_02", month: "2026-12" });
  const perSale = M.accordionView("perSale", { accordions: b.accordions });
  assert.equal(perSale.unit, "month", "el servidor real manda el promedio del mes: reglas por venta × ventas del período");
  assert.equal(perSale.configured, 372, "($2.00 + $10.00) × 31 ventas");
  assert.equal(perSale.line, "cogs", "«cogs.per_sale+per_order» → la línea del costo de lo vendido");
  assert.equal(M.accordionView("commissions", { accordions: b.accordions }).line, "seller_commission");
  assert.equal(perSale.charged, 100);
  assert.equal(M.accordionView("commissions", { accordions: b.accordions }).charged, 203.93);
  assert.equal(M.accordionView("fixed", { accordions: b.accordions }).charged, 2406.23);
  assert.equal(M.accordionView("shared", { accordions: b.accordions }).configured, 750);
  assert.equal(M.accordionView("shared", { accordions: b.accordions }).charged, 429.48);
  reset21({ on: true, server: "old" });
  const old = rulesOf({ store: "est_02" });
  const f = M.accordionView("fixed", { accordions: null, items: old.items, scopeStore: "est_02" });
  assert.equal(f.source, "items");
  assert.equal(f.charged, 2406.23);
  assert.equal(M.accordionView("shared", { items: old.items, scopeStore: "est_02" }).charged, 429.48);
  const ps = M.accordionView("perSale", { items: old.items, scopeStore: "est_02" });
  assert.equal(ps.charged, null);
  assert.equal(ps.source, "none");
  void fin;
});

test("los períodos: atajos, validación y consulta", () => {
  assert.deepEqual(M.presetRange("month", "2026-12"), { from: "2026-12", to: "2026-12" });
  assert.deepEqual(M.presetRange("last", "2026-01"), { from: "2025-12", to: "2025-12" });
  assert.deepEqual(M.presetRange("quarter", "2026-11"), { from: "2026-10", to: "2026-11" });
  assert.deepEqual(M.presetRange("year", "2026-12"), { from: "2026-01", to: "2026-12" });
  assert.deepEqual(M.presetRange("last12", "2026-12"), { from: "2026-01", to: "2026-12" });
  assert.deepEqual(M.presetRange("last12", "2026-03"), { from: "2025-04", to: "2026-03" });
  assert.equal(M.presetOf({ from: "2026-10", to: "2026-12" }, "2026-12"), "quarter");
  assert.equal(M.presetOf({ from: "2026-05", to: "2026-05" }, "2026-12"), "pick");
  assert.equal(M.presetOf({ from: "2026-05", to: "2026-07" }, "2026-12"), "range");
  assert.equal(M.validateRange({ from: "2026-12", to: "2026-11" }), "bad_range");
  assert.equal(M.validateRange({ from: "2024-01", to: "2026-12" }), "too_long");
  assert.equal(M.validateRange({ from: "2025-01", to: "2026-12" }), null);
  assert.equal(M.validateRange({ from: "2026-13", to: "2026-12" }), "bad_month");
  assert.equal(M.monthsCount("2025-11", "2026-02"), 4);
  assert.deepEqual(M.monthList("2025-11", "2026-02"), ["2025-11", "2025-12", "2026-01", "2026-02"]);
  assert.deepEqual(M.periodParams({ from: "2026-12", to: "2026-12" }), { month: "2026-12" });
  assert.deepEqual(M.periodParams({ from: "2026-10", to: "2026-12" }), { from: "2026-10", to: "2026-12" });
  assert.equal(M.periodQueryString({ from: "2026-10", to: "2026-12" }), "from=2026-10&to=2026-12");
  reset21({ on: true, server: "old" });
  assert.equal(M.supportsPeriod(breakdownOf({ month: "2026-12" })), false);
  reset21({ on: true, server: "new" });
  assert.equal(M.supportsPeriod(breakdownOf({ month: "2026-12" })), true);
  assert.equal(M.supportsPeriod(rulesOf({ store: "all" })), true);
  assert.equal(M.isPartial(breakdownOf({ month: "2026-12" })), true);
  assert.equal(M.isPartial(breakdownOf({ month: "2026-11" })), false);
});

test("Op2 de diciembre cuadra con el simulador del contrato (la captura del dueño)", () => {
  reset21({ on: true, server: "new" });
  const b = breakdownOf({ month: "2026-12", store: "est_02" });
  assert.equal(b.waterfall.net, 4215.5);
  assert.equal(b.waterfall.fixed, 2885.71);
  assert.equal(b.waterfall.variable.percent_rules[0].amount, 126.47);
  assert.equal(b.waterfall.contribution, 2685.97);
  assert.equal(b.totals.break_even, 4528.98);
  assert.equal(b.waterfall.result, -199.74);
  assert.equal(s21.mode.server, "new");
});

test("salarios siempre explícitos: sueldos + impuestos de nómina aparte, subtotal que cuadra; sin salarios registrados hay aviso y nunca una estimación", () => {
  reset21({ on: true, server: "new" });
  const b = breakdownOf({ month: "2026-12", store: "est_02" });
  // una partida de impuestos sobre nómina (tipo fiscal payroll_taxes) se muestra aparte de los sueldos
  const b2 = JSON.parse(JSON.stringify(b));
  b2.items.push({ ...b2.items.find((i) => i.id === "ci_b2"), id: "ci_x1", description: "Impuestos sobre nómina", category: "taxes", tax_category: "payroll_taxes", charged: 50, amount: 50, month_total: 50, group: "salaries" });
  b2.waterfall.fixed += 50; b2.totals.fixed += 50; b2.waterfall.result -= 50; b2.waterfall.contribution = b.waterfall.contribution;
  const rows = M.fixedRows(b2, { ...tx, period: "2026-12" });
  assert.equal(rows.find((x) => x.id === "salaries").value, 910);
  assert.equal(rows.find((x) => x.id === "salaries:wages").value, 860);
  assert.equal(rows.find((x) => x.id === "salaries:payroll_taxes").value, 50);
  const fs = M.fixedSplit(b);
  assert.equal(fs.ok, true);
  assert.equal(C(fs.salaries / 100 + fs.others / 100 + fs.shared / 100), C(b.waterfall.fixed));
  assert.equal(fs.salaries, 86000);
  // la pestaña Resultado abre los fijos en Salarios + demás + compartidos y suma
  const res = M.buildTab("result", b, tx);
  assert.deepEqual(res.rows.map((r) => r.id).filter((x) => x.startsWith("fixed_")), ["fixed_salaries", "fixed_others", "fixed_shared"]);
  assert.equal(res.checks.every((c) => c.ok), true);
  // sin salarios registrados: aviso con el período; la ayuda del resultado lo dice con las cifras reales
  reset21({ on: true, server: "new", salaries: "none" });
  const n = breakdownOf({ month: "2026-12", store: "est_02" });
  const warn = M.fixedRows(n, { ...tx, period: "2026-12" }).find((x) => x.id === "salaries:none");
  assert.match(warn.label, /No hay salarios registrados en dic 2026: el resultado no descuenta sueldos/);
  assert.equal(M.salariesRegistered(n.salaries), false);
  const ex = M.helpExample("fin.kpi.result", M.operandsOf(n), tx, "Op2, 2026-12");
  assert.match(ex.example, /no hay salarios registrados en dic 2026/i);
  const withSal = M.helpExample("fin.kpi.result", M.operandsOf(b), tx, "Op2, 2026-12");
  assert.match(withSal.example, /\$860\.00 de salarios/);
  // un servidor que no dice nada de salarios no inventa el aviso
  assert.equal(M.salariesRegistered(undefined), null);
});

test("el servidor real: ventas sin id, cogs.lines, rules[] y break_even en detalle", () => {
  reset21({ on: true, server: "new" });
  const b = breakdownOf({ month: "2026-12", store: "est_02" });
  const ov = M.ordersView(b);
  assert.equal(ov.ok, true);
  assert.ok(ov.all.every((r) => r.id), "la fila se identifica por su número");
  const cg = M.cogsRows(b, tx);
  assert.ok(cg.some((r) => r.id.startsWith("cogs:line:")));
  assert.equal(cg.filter((r) => r.kind === "adjust" && r.id !== "cogs:adjust").length, 0);
  const rr = M.ruleRows(b, tx);
  assert.match(rr[0].src, /3/);
  const o = M.operandsOf(b);
  assert.equal(o.missing, 313.48);
  assert.equal(o.perDay, 17.42);
  assert.ok(b.totals.contribution_before_rules > b.waterfall.contribution, "existe, pero NO es la contribución");
  assert.equal(M.stripCards({ waterfall: b.waterfall, break_even: b.totals.break_even }).find((c) => c.k === "contribution").value, b.waterfall.contribution);
  reset21({ on: true, server: "new", truncate: 10 });
  const tr = M.ordersView(breakdownOf({ month: "2026-12", store: "est_02" }));
  assert.equal(tr.truncated, true);
  assert.equal(tr.ok, true, "lo listado + lo omitido = el total");
});
