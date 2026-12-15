// Pruebas de fiscalVectorModel.js (F22 · Parte P). Se corren con:  node --test src/admin/fiscalVectorModel.test.mjs
// Los datos son los del simulador del contrato real (harness/panel-mock/routes22.mjs, porte de fiscal-vector.ts). Aquí se prueba lo que hace el panel:
// presentar, ordenar y VERIFICAR que las filas suman (nunca hacer aritmética contable), con cifras reales en cada explicación.
// ── Mapa del módulo (F22) ──
// Usa: fiscalVectorModel.js, i18n/parts/f22-fiscal-vector.js, harness/panel-mock/routes22.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { reset22, fiscalVectorOf } from "../../harness/panel-mock/routes22.mjs";
import F22 from "../i18n/parts/f22-fiscal-vector.js";
import * as M from "./fiscalVectorModel.js";

const t = (k, p = {}) => String(F22.es[k] ?? k).replace(/\[\[(.*?)\]\]/g, (_, b) => (/\{(\w+)\}/.test(b) && Object.keys(p).length ? b : "")).replace(/\{(\w+)\}/g, (_, n) => (p[n] === undefined ? `{${n}}` : p[n]));
const m = (v) => `${v < 0 ? "-" : ""}$${Math.abs(v).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const tx = { t, m, methodLabel: (c) => c, lang: "es" };
reset22({ on: true });

test("todas las tiendas, diciembre: el saldo es el de la cascada y es negativo", () => {
  const fv = fiscalVectorOf({ month: "2026-12" });
  const v = M.buildView(fv, tx);
  assert.equal(v.balance.cents, -398232);
  assert.equal(v.balance.negative, true);
  assert.equal(v.balance.sign, "=");
});

test("las filas suman sus totales (comprobación local = 0 de diferencia) en todos los alcances", () => {
  for (const q of [{ month: "2026-12" }, { month: "2026-12", store: "est_02" }, { from: "2026-09", to: "2026-12" }]) {
    const v = M.buildView(fiscalVectorOf(q), tx);
    const bad = M.localChecks(v).filter((c) => !c.ok);
    assert.deepEqual(bad.map((c) => c.id), [], JSON.stringify(q));
  }
});

test("las comprobaciones de datos que fallan son avisos, no fallos", () => {
  reset22({ on: true, relationOff: true });
  const fv = fiscalVectorOf({ month: "2026-12" });
  const v = M.buildView(fv, tx);
  assert.ok(v.checks.warnings.length >= 1);
  assert.equal(v.checks.failed.length, 0);
  reset22({ on: true });
});

test("cada fila con explicación trae operandos reales del servidor", () => {
  const fv = fiscalVectorOf({ month: "2026-12" });
  for (const [id, row] of Object.entries(fv.explain.rows)) {
    const e = M.explainOf(fv, id, tx);
    assert.equal(e.missing, false, id);
    for (const o of row.operands.filter((x) => x.amount_cents !== undefined)) {
      assert.ok(e.operands.some((x) => x.cents === o.amount_cents), `${id}:${o.key}`);
    }
  }
});

test("una fila sin cálculo del servidor se dice sin inventar", () => {
  const fv = fiscalVectorOf({ month: "2026-12" });
  const e = M.explainOf(fv, "no.existe", tx);
  assert.equal(e.missing, true);
  assert.equal(e.operands.length, 0);
});

test("checks no lista (ejemplo abreviado) no rompe la vista", () => {
  const fv = fiscalVectorOf({ month: "2026-12" });
  fv.explain.checks = "[43 objetos]";
  assert.doesNotThrow(() => M.buildView(fv, tx));
});

test("sin salarios registrados: grupo presente con aviso", () => {
  reset22({ on: true, salaries: "none" });
  const v = M.buildView(fiscalVectorOf({ month: "2026-12" }), tx);
  const g = v.outflows.groups.find((x) => x.key === "salaries");
  assert.ok(g);
  assert.equal(g.registered, false);
  reset22({ on: true });
});

test("por cobrar no disponible: sin cifras y con motivo", () => {
  reset22({ on: true, recUnavailable: "report_too_large" });
  const v = M.buildView(fiscalVectorOf({ month: "2026-12" }), tx);
  assert.equal(v.receivables.available, false);
  assert.equal(v.receivables.reason, "report_too_large");
  reset22({ on: true });
});

test("amountText: «=» con signo, el resto sin signo y los negativos entre paréntesis", () => {
  assert.equal(M.amountText({ sign: "=", cents: -19974 }, m), "−$199.74");
  assert.equal(M.amountText({ sign: "−", cents: 1000 }, m), "$10.00");
  assert.equal(M.amountText({ sign: "+", cents: -310 }, m), "($3.10)");
});

test("monthsOfDates cubre el intervalo y recorta a los últimos 24 meses", () => {
  assert.deepEqual(M.monthsOfDates("2026-10-05", "2026-12-14"), { from: "2026-10", to: "2026-12" });
  assert.deepEqual(M.monthsOfDates("2020-01-01", "2026-12-14"), { from: "2025-01", to: "2026-12" });
  assert.equal(M.monthsOfDates("2026-12", "2026-01"), null);
});
