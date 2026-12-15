// Pruebas de F23b: «por qué es negativo» compartido, aviso de salarios con la forma del servidor real, resumen de acordeones, membrete y plan del anexo.
// Se corren con:  node --test src/admin/f23b.test.mjs
// ── Mapa del módulo (F23b) ──
// Usa: accountingModel.js, fiscalVectorModel.js, ui/blockSummary.js, print/letterhead.js, i18n/parts/f21-accounting.js, f22-fiscal-vector.js, f23-accounting-polish.js, finance-f4.js
import { test } from "node:test";
import assert from "node:assert/strict";
import { reset21, breakdownOf } from "../../harness/panel-mock/routes21.mjs";
import { reset22, fiscalVectorOf } from "../../harness/panel-mock/routes22.mjs";
import F21 from "../i18n/parts/f21-accounting.js";
import F22 from "../i18n/parts/f22-fiscal-vector.js";
import F23 from "../i18n/parts/f23-accounting-polish.js";
import F4 from "../i18n/parts/finance-f4.js";
import * as A from "./accountingModel.js";
import * as V from "./fiscalVectorModel.js";
import * as B from "./ui/blockSummary.js";
import * as L from "./print/letterhead.js";

const DICT = { es: { ...F21.es, ...F22.es, ...F23.es, ...F4.es, "adm.ex.so.total": "Total" }, en: { ...F21.en, ...F22.en, ...F23.en, ...F4.en, "adm.ex.so.total": "Total" } };
const mkT = (lang) => (k, p = {}) => String(DICT[lang][k] ?? k).replace(/\[\[(.*?)\]\]/g, (_, b) => (/\{(\w+)\}/.test(b) && Object.keys(p).length ? b : "")).replace(/\{(\w+)\}/g, (_, n) => (p[n] === undefined ? `{${n}}` : p[n]));
const t = mkT("es");
const m = (v) => `${v < 0 ? "-" : ""}$${Math.abs(v).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const tx = { t, m, lang: "es", methodLabel: (c) => c, pct: (v) => `${Math.round(Number(v) * 10) / 10} %` };

// ───────── whyNegativeFromWaterfall ─────────
const W = (o = {}) => ({ gross: 1100, tax: 100, net: 1000, cogs: 400, gross_profit: 600, variable: { seller_commission: 50, payment_fee: 30, manual: 0, percent_rules: [{ key: "reserve", label: "Reserva", amount: 30 }], total: 110 }, contribution: 490, contribution_pct: 49, fixed: 800, result: -310, ...o });

test("whyNegativeFromWaterfall: salidas de mayor a menor con % de las ventas netas sin impuesto y lo que falta para el equilibrio (del servidor)", () => {
  const w = A.whyNegativeFromWaterfall(W(), { value: 1632.65, gap: -632.65, per_day_left: 20 }, tx);
  assert.deepEqual(w.reasons.map((r) => r.key), ["fixed", "cogs", "seller_commission", "payment_fee", "rule.reserve"].sort((a, b) => 0) && ["fixed", "cogs", "seller_commission", "payment_fee", "rule.reserve"]);
  assert.equal(w.reasons[0].cents, 80000);
  assert.equal(w.reasons[0].pct, "80 %");
  assert.equal(w.base, 100000);
  assert.deepEqual(w.gap, { cents: 63265, breakEven: 163265, perDay: 2000 });
  assert.equal(w.noBreakEven, false);
  for (let i = 1; i < w.reasons.length; i += 1) assert.ok(w.reasons[i - 1].cents >= w.reasons[i].cents);
});
test("whyNegativeFromWaterfall: sin punto de equilibrio (value null) lo dice; el texto sale con palabras", () => {
  const w = A.whyNegativeFromWaterfall(W({ contribution: -20 }), { value: null, gap: null }, tx);
  assert.equal(w.gap, null);
  assert.equal(w.noBreakEven, true);
  assert.match(A.whyBlockOf(w, t, m).gap, /no hay punto de equilibrio: las ventas no dejan nada/);
});
test("whyNegativeFromWaterfall: sólo la cifra del equilibrio (tira de la tienda) y positivos devuelven null", () => {
  const w = A.whyNegativeFromWaterfall(W(), 1632.65, tx);
  assert.equal(w.gap.cents, 63265);
  assert.equal(A.whyNegativeFromWaterfall(W({ result: 10 }), 100, tx), null);
  assert.equal(A.whyNegativeFromWaterfall(null, 100, tx), null);
  assert.equal(A.whyNegativeFromWaterfall(W({ contribution: 5 }), 100, tx, { level: "contribution" }), null);
});
test("whyNegativeFromWaterfall: contribución negativa sólo cuenta salidas variables y no inventa equilibrio", () => {
  const w = A.whyNegativeFromWaterfall(W({ contribution: -20, result: -820 }), 0, tx, { level: "contribution" });
  assert.ok(!w.reasons.some((r) => r.key === "fixed"));
  assert.equal(w.noBreakEven, true);
});
test("el bloque dice «ventas netas sin impuesto» (es y en)", () => {
  const w = A.whyNegativeFromWaterfall(W(), 1632.65, tx);
  assert.match(A.whyBlockOf(w, t, m).base, /Porcentajes sobre las ventas netas sin impuesto \(\$1,000\.00\)\./);
  const en = mkT("en");
  assert.match(A.whyBlockOf(w, en, m).base, /net sales before tax/);
});

// ───────── whyNegative (Vector fiscal) y la forma compartida ─────────
test("whyNegative del Vector fiscal usa la misma forma de salida y respeta el orden", () => {
  reset22({ on: true });
  const fv = fiscalVectorOf({ month: "2026-12" });
  const tx2 = { t, m, lang: "es", methodLabel: (c) => c };
  const view = V.buildView(fv, tx2);
  const w = V.whyNegative(fv, view, "balance", tx2);
  assert.ok(w && w.reasons.length > 0);
  assert.deepEqual(Object.keys(w).sort(), ["base", "gap", "noBreakEven", "reasons"]);
  for (let i = 1; i < w.reasons.length; i += 1) assert.ok(w.reasons[i - 1].cents >= w.reasons[i].cents);
  assert.ok(w.reasons.every((r) => /^\d+(\.\d)? %$/.test(r.pct)));
  const s = V.whyNegative(fv, view, `store.${fv.by_store.find((x) => x.balance_cents < 0).id}`, tx2);
  assert.deepEqual(Object.keys(s).sort(), ["base", "gap", "noBreakEven", "reasons"]);
  assert.equal(s.gap, null); // el servidor no entrega el equilibrio de la tienda: no se calcula
  assert.equal(V.whyNegative(fv, view, "inflow.total", tx2), null);
});

// ───────── aviso de salarios ─────────
const REAL = { total: 3000, registered: false, missing_months: [], warning_key: "fv.salaries.not_registered", by_store: [
  { code: "Op1", total: 0, registered: false, missing_months: ["2026-11"] }, { code: "Op2", total: 1500, registered: true, missing_months: [] },
  { code: "Op3", total: 1500, registered: true, missing_months: [] }, { code: "Op4", total: 0, registered: false, missing_months: ["2026-11"] } ] };
test("salariesNotice con la forma del servidor real: nombra las tiendas y el mes, nunca «en :»", () => {
  const msg = V.salariesNotice(REAL, { registered: false, missingMonths: [] }, tx);
  assert.equal(msg, "Sin salarios registrados en Op1 y Op4 (nov 2026): el resultado de esas tiendas no descuenta sueldos.");
  const en = V.salariesNotice(REAL, { registered: false, missingMonths: [] }, { ...tx, t: mkT("en"), lang: "en" });
  assert.match(en, /No salaries registered for Op1 and Op4 \(Nov 2026\)/);
});
test("salariesNotice: faltan en todas las tiendas → texto general con los meses; sin meses ni tiendas → texto sin lista vacía", () => {
  const all = { registered: false, missing_months: ["2026-11", "2026-12"], by_store: REAL.by_store.map((s) => ({ ...s, registered: false, missing_months: ["2026-11", "2026-12"] })) };
  assert.equal(V.salariesNotice(all, null, tx), "No hay salarios registrados en nov 2026 y dic 2026: el resultado no descuenta sueldos.");
  const none = V.salariesNotice({ registered: false, missing_months: [] }, { missingMonths: [] }, tx);
  assert.equal(none, "No hay salarios registrados: el resultado no descuenta sueldos.");
  for (const x of [all, REAL, { registered: false }, { registered: false, by_store: [] }]) assert.doesNotMatch(V.salariesNotice(x, null, tx), /en :|en \)|\(\)|\{/);
});
test("el simulador reproduce la forma real (modo partial) y buildView pone el aviso en el grupo Salarios", () => {
  reset22({ on: true, salaries: "partial" });
  const fv = fiscalVectorOf({ month: "2026-12" });
  assert.equal(fv.salaries.registered, false);
  assert.deepEqual(fv.salaries.missing_months, []);
  assert.ok(fv.salaries.by_store.some((s) => s.registered === false) && fv.salaries.by_store.some((s) => s.registered === true));
  const view = V.buildView(fv, { t, m, lang: "es", methodLabel: (c) => c });
  const g = view.outflows.groups.find((x) => x.key === "salaries");
  assert.match(g.notice, /^Sin salarios registrados en Op1 \(dic 2026\): el resultado de esas tiendas no descuenta sueldos\.$/);
  reset22({ on: true });
});
test("ventana F21: con por-tienda parcial el aviso nombra la tienda (no «en el período» completo)", () => {
  reset21({ on: true, server: "new", salaries: "none" });
  const n = breakdownOf({ month: "2026-12", store: "est_02" });
  n.salaries = { ...n.salaries, registered: false, missing_months: [], by_store: [{ code: "Op2", registered: false, missing_months: ["2026-12"] }, { code: "Op1", registered: true, missing_months: [] }] };
  const row = A.fixedRows(n, { ...tx, period: "2026-12" }).find((x) => x.id === "salaries:none");
  assert.match(row.label, /Sin salarios registrados en Op2 \(dic 2026\)/);
});

// ───────── celdas de «Resultado por tienda» ─────────
test("storeCellExplain: fórmula con las cifras de esa tienda y «por qué» sólo si es negativa", () => {
  const w = W();
  const p = { fixed: 500, shared: 300, break_even: 1632.65 };
  const res = A.storeCellExplain("result", { w, p, who: "Op1" }, tx);
  assert.equal(res.tone, "neg");
  assert.equal(res.formula, "Margen de contribución $490.00 − gastos fijos $800.00 = -$310.00");
  assert.ok(res.why && res.why.reasons[0].key === "fixed");
  assert.equal(A.storeCellExplain("fixed", { w, p, who: "Op1" }, tx).formula, "Fijos propios $500.00 + compartidos $300.00 = $800.00");
  assert.equal(A.storeCellExplain("net", { w, p, who: "Op1" }, tx).formula, "Venta bruta $1,100.00 − impuesto $100.00 = ventas netas $1,000.00");
  assert.equal(A.storeCellExplain("net", { w, p, who: "Op1" }, tx).why, null);
  assert.match(A.storeCellExplain("break_even", { w, p, who: "Op1" }, tx).formula, /Gastos fijos \$800\.00 ÷ margen de contribución 49 % = \$1,632\.65/);
  // las partes del servidor que no suman → no se escribe una fórmula falsa
  assert.equal(A.storeCellExplain("fixed", { w, p: { fixed: 1, shared: 1 }, who: "Op1" }, tx).formula, null);
  assert.equal(A.storeCellExplain("gross_profit", { w, p, who: "x" }, tx), null);
});

// ───────── anexo y resúmenes del Vector fiscal ─────────
test("annexPlan y buildSummaries: cobertura completa y resúmenes de cada acordeón", () => {
  reset22({ on: true });
  const fv = fiscalVectorOf({ month: "2026-12" });
  const tx2 = { t, m, lang: "es", methodLabel: (c) => c };
  const view = V.buildView(fv, tx2);
  const plan = V.annexPlan(fv, view, tx2);
  assert.ok(plan.sections.length >= 8);
  assert.equal(new Set(plan.sections.map((s) => s.n)).size, plan.sections.length);
  const S = V.buildSummaries(fv, view, tx2);
  for (const k of ["inflows", "tax", "outflows", "receivables", "stores", "months", "bridge", "checks"]) assert.ok(S[k] && S[k].pills.length > 0 && typeof S[k].text === "string", k);
});

// ───────── resumen de los acordeones de detalle ─────────
test("moneyValue y shareOf", () => {
  assert.equal(B.moneyValue("$1,234.50"), 1234.5);
  assert.equal(B.moneyValue("−$3.00"), -3);
  assert.equal(B.moneyValue("($40.00)"), -40);
  assert.equal(B.moneyValue("—"), null);
  assert.equal(B.shareOf(62, 100), "62 %");
  assert.equal(B.shareOf(120, 100), null);
});
test("summarizeBlock: filas, Total tal cual y la mayor con su proporción; sin importes sólo el nº de filas; sin filas nada", () => {
  const read = { rows: [{ label: "Efectivo", text: "$620.00", value: 620 }, { label: "Tarjeta", text: "$300.00", value: 300 }, { label: "Zelle", text: "$80.00", value: 80 }], total: { text: "$1,000.00", value: 1000 } };
  const s = B.summarizeBlock(read, t);
  assert.deepEqual(s.map((p) => p.value), ["3 filas", "$1,000.00", "Efectivo 62 %"]);
  assert.equal(s[1].label, "Total");
  assert.deepEqual(B.summarizeBlock({ rows: [{ label: "a", text: "", value: null }], total: null }, t).map((p) => p.value), ["1 fila"]);
  assert.deepEqual(B.summarizeBlock({ rows: [], total: null }, t), []);
  assert.deepEqual(B.summarizeBlock(null, t), []);
  assert.deepEqual(B.summarizeBlock({ rows: [{ label: "a", text: "$1.00", value: 1 }, { label: "b", text: "$1.00", value: 1 }], total: { text: "$2.00", value: 2 } }, mkT("en")).map((p) => p.value), ["2 rows", "$2.00", "a 50 %"]);
});

// ───────── membrete ─────────
const PROFILE_RAW = { profile: { display_name: "Óptica Prueba", support_phone: "(555) 010-0000" }, effective: { name: "Env", legalName: "Prueba Holdings LLC", supportEmail: "hola@prueba.test", storefrontUrl: "https://www.prueba.test/" } };
test("businessFromProfile: sólo lo que el perfil devuelve", () => {
  assert.deepEqual(L.businessFromProfile(PROFILE_RAW), { name: "Óptica Prueba", legal_name: "Prueba Holdings LLC", phone: "(555) 010-0000", email: "hola@prueba.test", website: "www.prueba.test" });
  assert.deepEqual(L.businessFromProfile({}), {});
  assert.deepEqual(L.businessFromProfile(null), {});
});
test("businessOf: perfil completo, vacío y con el documento del servidor encima", () => {
  const full = L.businessOf({ profile: L.businessFromProfile(PROFILE_RAW) });
  assert.equal(full.name, "Óptica Prueba");
  assert.equal(full.legal, "Prueba Holdings LLC");
  assert.equal(full.phone, "(555) 010-0000");
  assert.equal(full.email, "hola@prueba.test");
  assert.equal(full.site, "www.prueba.test");
  const empty = L.businessOf({ profile: {} });
  assert.equal(empty.legal, null); assert.equal(empty.phone, null); assert.equal(empty.email, null);
  assert.equal(L.businessOf({ profile: { name: "A", phone: "1" }, fv: { business: { name: "B" } } }).name, "B");
});
test("loadBusinessProfile: caché en memoria; un 403 no lanza y devuelve vacío", async () => {
  L.resetBusinessProfile();
  let calls = 0;
  const ok = async () => { calls += 1; return PROFILE_RAW; };
  assert.equal((await L.loadBusinessProfile(ok)).name, "Óptica Prueba");
  await L.loadBusinessProfile(ok);
  assert.equal(calls, 1);
  L.resetBusinessProfile();
  const denied = async () => { throw Object.assign(new Error("adm.err.tenant.load_failed"), { status: 403 }); };
  assert.deepEqual(await L.loadBusinessProfile(denied), {});
});
test("storesOf: varias tiendas, la web se omite, filtro por tienda y datos que faltan", () => {
  const ctx = { stores: [{ id: "a", code: "Op1", name: "Uno", address: "1 Calle", phone: "111" }, { id: "web", code: "WEB", name: "Web" }, { id: "b", code: "Op2", name: "Dos" }] };
  assert.deepEqual(L.storesOf({ ctx }).map((s) => s.code), ["Op1", "Op2"]);
  assert.deepEqual(L.storesOf({ ctx, storeId: "b" }).map((s) => s.id), ["b"]);
  assert.equal(L.storesOf({ ctx: {} }).length, 0);
  assert.equal(L.storesOf({ ctx: null, fv: { scope: { stores: [{ id: "z", code: "Z" }] } } })[0].address, "");
});
test("letterheadHtml: hasta 6 tiendas una línea por tienda con dirección y teléfono; con más, sólo nombres", () => {
  const mk = (n) => Array.from({ length: n }, (_, i) => ({ code: `Op${i + 1}`, name: `T${i + 1}`, address: `Dir ${i + 1}`, phone: `55${i}` }));
  const b = L.businessOf({ profile: L.businessFromProfile(PROFILE_RAW) });
  const h2 = L.letterheadHtml({ logo: null, business: b, title: "X", stores: mk(2), t });
  assert.equal((h2.match(/<li>/g) || []).length, 2);
  assert.match(h2, /<li>Op1 · T1 — Dir 1 · 550<\/li>/);
  assert.match(h2, /Prueba Holdings LLC/);
  assert.match(h2, /hola@prueba\.test/);
  const h7 = L.letterheadHtml({ logo: null, business: b, title: "X", stores: mk(7), t });
  assert.equal((h7.match(/<li>/g) || []).length, 0);
  assert.match(h7, /Op1 · T1, Op2 · T2/);
  assert.doesNotMatch(h7, /Dir 1/);
  assert.doesNotMatch(L.letterheadHtml({ logo: null, business: { name: "N" }, title: "X", stores: [], t }), /lh2-stores/);
});

test("summarizeBlock: lista por páginas cuenta TODA la lista y no afirma «la mayor»; tampoco si las filas no suman el Total al centavo", () => {
  const rows = [{ label: "a", text: "$6.00", value: 6 }, { label: "b", text: "$4.00", value: 4 }];
  const paged = B.summarizeBlock({ rows, total: { text: "$900.00", value: 900 }, count: 120 }, t).map((p) => p.value);
  assert.deepEqual(paged, ["120 filas", "$900.00"]);
  const off = B.summarizeBlock({ rows, total: { text: "$10.01", value: 10.01 }, }, t).map((p) => p.value);
  assert.deepEqual(off, ["2 filas", "$10.01"]);
  const ok = B.summarizeBlock({ rows, total: { text: "$10.00", value: 10 } }, t).map((p) => p.value);
  assert.deepEqual(ok, ["2 filas", "$10.00", "a 60 %"]);
});

test("ayuda del Resultado con sueldos sólo en algunas tiendas (forma del servidor real): dice cuánto se descontó y en qué tiendas faltan; nunca «no hay salarios» a secas", () => {
  const sal = { total: 3000, registered: false, missing_months: [], by_store: [
    { code: "Op1", registered: false, missing_months: ["2026-12"], total: 0 }, { code: "Op2", registered: true, missing_months: [], total: 1500 },
    { code: "Op3", registered: true, missing_months: [], total: 1500 }, { code: "Op4", registered: false, missing_months: ["2026-12"], total: 0 }] };
  const b = { waterfall: { net: 11080.64, contribution: 6341.08, fixed: 8709.01, result: -2367.93, variable: {} }, salaries: sal, totals: {} };
  const o = A.operandsOf(b);
  const m = (v) => `$${Number(v).toFixed(2)}`;
  const ex = A.helpExample("fin.kpi.result", o, { t, lang: "es", m, pct: (v) => `${v} %`, period: "2026-12" }, "Todas").example;
  assert.match(ex, /\$3000\.00 de salarios/);
  assert.match(ex, /Op1 y Op4/);
  assert.match(ex, /dic 2026/);
  assert.doesNotMatch(ex, /no hay salarios registrados en este período/i);
  const one = A.helpExample("fin.kpi.result", A.operandsOf({ ...b, salaries: { total: 0, registered: false, missing_months: ["2026-12"], by_store: [sal.by_store[0]] } }), { t, lang: "es", m, pct: (v) => `${v} %`, period: "2026-12" }, "Op1").example;
  assert.match(one, /No hay salarios registrados en dic 2026/);
});
test("partes del saldo: cada una con el signo con que entra en la resta", () => {
  reset22();
  const fv = fiscalVectorOf({ month: "2026-12" });
  const view = V.buildView(fv, { t, lang: "es", m: (c) => String(c), methodLabel: (c) => c });
  assert.deepEqual(V.partsOf(view, "balance").map((p) => p.sign), ["+", "−", "−"]);
});

test("sin ventas (forma real de una tienda sin movimiento): el porqué dice «no hubo ventas», no «cada venta deja menos»", () => {
  const w = { net: 0, cogs: 0, contribution: 0, fixed: 472.37, result: -472.37, variable: {} };
  const why = A.whyNegativeFromWaterfall(w, { value: null, gap: null, per_day_left: null }, { t });
  const blk = A.whyBlockOf(why, t, (v) => `$${Number(v).toFixed(2)}`);
  assert.equal(why.base, null);
  assert.match(blk.gap, /No hubo ventas en el período/);
  const w2 = { net: 100, cogs: 120, contribution: -20, fixed: 50, result: -70, variable: {} };
  const blk2 = A.whyBlockOf(A.whyNegativeFromWaterfall(w2, { value: null, gap: null }, { t }), t, (v) => `$${v}`);
  assert.match(blk2.gap, /no hay punto de equilibrio/);
});

test("pestaña Resultado con sueldos sólo en algunas tiendas: la fila Salarios no dice «no se descuenta ningún sueldo» cuando sí descuenta", () => {
  reset21();
  const b = breakdownOf({ month: "2026-12" });
  const sal = { ...(b.salaries || {}), registered: false, missing_months: [], by_store: [{ code: "Op1", registered: false, missing_months: ["2026-12"], total: 0 }, { code: "Op2", registered: true, missing_months: [], total: 1500 }] };
  const body = A.buildTab("result", { ...b, salaries: sal }, { t, lang: "es", m: (v) => String(v), pct: (v) => String(v), methodLabel: (c) => c, period: "2026-12", months: 1 });
  const row = body.rows.find((r) => r.id === "fixed_salaries");
  if (row && Number(row.value) > 0) assert.doesNotMatch(String(row.src || ""), /no se descuenta ningún sueldo/);
  const warn = body.rows.find((r) => r.id === "salaries:none");
  assert.match(String(warn?.label || ""), /Op1/);
});

test("resumen del grupo Salarios con sueldos sólo en algunas tiendas: dice lo descontado y dónde faltan, no «sin salarios registrados»", () => {
  reset22();
  const fv = fiscalVectorOf({ month: "2026-12" });
  const g = fv.outflows.groups.find((x) => x.key === "salaries");
  g.registered = false;
  fv.salaries = { ...(fv.salaries || {}), registered: false, missing_months: [], by_store: [{ code: "Op1", registered: false, missing_months: ["2026-12"] }, { code: "Op2", registered: true, missing_months: [] }] };
  const tx = { t, lang: "es", m: (c) => String(c), methodLabel: (c) => c };
  const view = V.buildView(fv, tx);
  const sum = V.buildSummaries(fv, view, tx).groups[view.outflows.groups.find((x) => x.key === "salaries").id];
  if (g.subtotal_cents > 0) { assert.match(sum.text, /faltan en Op1/); assert.doesNotMatch(sum.text, /sin salarios registrados/); }
  else assert.match(sum.text, /sin salarios registrados/);
});

test("pestaña Costos con sueldos sólo en algunas tiendas: el aviso Y los sueldos registrados se listan; lo listado suma los fijos propios", () => {
  reset21();
  const b = breakdownOf({ month: "2026-12" });
  const sal = { ...(b.salaries || {}), registered: false, missing_months: [], by_store: [{ code: "Op1", registered: false, missing_months: ["2026-12"], total: 0 }, { code: "Op2", registered: true, missing_months: [], total: 1500 }] };
  const rows = A.fixedRows({ ...b, salaries: sal }, { t, lang: "es", m: (v) => String(v), pct: (v) => String(v), methodLabel: (c) => c, period: "2026-12", months: 1 });
  assert.ok(rows.some((r) => r.id === "salaries:none"), "aviso");
  const hasWages = (b.items || []).some((i) => i.bucket === "fixed" && i.group === "salaries");
  if (hasWages) assert.ok(rows.some((r) => r.id === "salaries"), "grupo Salarios visible");
  assert.ok(!rows.some((r) => String(r.id).startsWith("fixed:own-adjust")), "sin ajuste: lo listado suma");
});
