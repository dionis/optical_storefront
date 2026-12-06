// Pruebas de pnlBreakdownModel.js (F5 · P1). Se corren con:  node --test src/admin/pnlBreakdownModel.test.mjs
// La igualdad «desglose = tabla = Estado mensual» al centavo se prueba en el servidor (tests/pnl-breakdown.test.ts);
// aquí se prueba lo que hace la pantalla con ese objeto: qué abre cada fila y que sus líneas suman.
// ── Mapa del módulo (FD · 6-dic-2026) ──
// Usa: pnlBreakdownModel.js, ui/waterfallModel.js
import { test } from "node:test";
import assert from "node:assert/strict";
import { BREAKDOWN_TABS, tabOfRow, costLines, partsGap, cents } from "./pnlBreakdownModel.js";
import { cascadeRows, selfCheck } from "./ui/waterfallModel.js";

const W = {
  gross: 1000.5, tax: 80.25, net: 920.25, cogs: 300.1, gross_profit: 620.15, gross_profit_pct: 67.4,
  variable: { seller_commission: 40.2, payment_fee: 25.05, percent_rules: [{ key: "reserva_devoluciones", label: "Reserva para devoluciones", amount: 27.61 }], manual: 12.5, total: 105.36 },
  contribution: 514.79, contribution_pct: 55.9, fixed: 400.33, result: 114.46,
};
const B = { waterfall: W, cogs: { adjust: 3.1 }, fees: { adjust: -1.2 }, commissions: { adjust: 0 }, stores: [], totals: {} };

test("cada fila de la cascada y de «Resultado por tienda» abre una pestaña (menos el costo, que abre su desglose por pedido)", () => {
  const keys = cascadeRows([{ key: "a", w: W }]).map((r) => r.key);
  for (const k of keys) {
    if (k === "cogs") assert.equal(tabOfRow(k), null, "el costo de lo vendido abre CostBreakdown, no esta pestaña");
    else assert.ok(BREAKDOWN_TABS.includes(tabOfRow(k)), `la fila ${k} no abre ningún desglose`);
  }
  for (const k of ["fixed_own", "fixed_shared", "break_even", "rule:cualquiera"]) assert.ok(BREAKDOWN_TABS.includes(tabOfRow(k)), k);
  assert.equal(tabOfRow("net"), "sales");
  assert.equal(tabOfRow("gross_profit"), "gross");
  assert.equal(tabOfRow("contribution"), "margin");
  assert.equal(tabOfRow("result"), "result");
  assert.equal(tabOfRow("break_even"), "breakeven");
  assert.equal(tabOfRow("rule:reserva_devoluciones"), "costs");
  assert.equal(tabOfRow(undefined), null);
});

test("las cinco tarjetas y las seis pestañas: no sobra ni falta ninguna", () => {
  assert.deepEqual(BREAKDOWN_TABS, ["sales", "gross", "costs", "margin", "result", "breakeven"]);
});

test("«Costos» suma exactamente ingreso neto − resultado (centavos, sin flotantes)", () => {
  const c = costLines(B);
  assert.equal(c.total, cents(W.net) - cents(W.result));
  assert.equal(c.cogs, 30010);
  assert.equal(c.rules[0].cents, 2761);
  assert.equal(c.fixed, 40033);
  assert.deepEqual(selfCheck(W), []);
});

test("sin cascada (respuesta vieja) no revienta", () => {
  assert.equal(costLines({}), null);
  assert.deepEqual(partsGap({}), { cogs: 0, fee: 0, seller: 0 });
});

test("las diferencias del detalle se dicen: ajuste de costo, de cobros y de comisiones", () => {
  assert.deepEqual(partsGap(B), { cogs: 310, fee: -120, seller: 0 });
});
