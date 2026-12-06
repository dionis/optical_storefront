// Pruebas de coherencia del mock F4 (aging, descuentos y libro) sobre el mundo simulado: lo que la pantalla suma
// tiene que ser lo que el servidor real garantiza (tramos = total, filas = totales, Haber − Debe = resultado).
import test from "node:test"; import assert from "node:assert/strict";
import { respond } from "./mockf1.mjs";
const get = (p, q = {}) => { const u = new URL("http://x" + p); for (const [k, v] of Object.entries(q)) u.searchParams.set(k, v); return JSON.parse(respond("GET", p, u).body); };
const sum = (a, f) => a.reduce((x, y) => x + f(y), 0);
test("aging: los cuatro tramos suman el total y las tiendas también", () => {
  const d = get("/admin/finance/receivables-aging", { store: "all" });
  const g = d.patients;
  assert.equal(sum(Object.values(g.buckets), (b) => b.cents), g.total_cents);
  assert.equal(sum(g.by_store, (s) => s.total_cents), g.total_cents);
  assert.equal(sum(g.rows, (r) => r.total_cents), g.total_cents);
  assert.equal(d.check.on_street_cents, g.total_cents);
  assert.equal(d.check.on_street_ok, true);
});
test("aging con período: compara con el Ejecutivo", () => {
  const d = get("/admin/finance/receivables-aging", { store: "all", from: "2026-11-01", to: "2026-11-30" });
  assert.equal(d.check.executive_ok, true);
});
test("descuentos: totales = suma de filas = suma por vendedor", () => {
  const d = get("/admin/finance/discounts-voids", { from: "2026-11-01", to: "2026-12-05", store: "all" });
  for (const k of ["sales_cents", "discount_cents", "voided_cents", "deleted_cents", "sales_count"]) {
    assert.equal(sum(d.rows, (r) => r[k]), d.totals[k], k);
    assert.equal(sum(d.by_seller, (r) => r[k]), d.totals[k], k);
  }
  assert.equal(d.voids.length, d.totals.voided_count);
  assert.equal(d.deletions.length, d.totals.deleted_count);
});
test("libro: Haber − Debe = resultado y cuadra con el estado", () => {
  const d = get("/admin/store-costs/journal", { store: "all", from: "2026-11", to: "2026-11" });
  assert.equal(Math.round((d.totals.credit - d.totals.debit) * 100), Math.round(d.totals.result * 100));
  assert.equal(d.ok_reconciles, true);
  assert.equal(d.statement.result, d.totals.result);
});
test("rentabilidad: el resumen trae su cascada y la de cada pedido", () => {
  const d = get("/admin/costing/summary", { from: "2026-11-01", to: "2026-11-30" });
  assert.ok(d.waterfall.gross_profit > 0);
  assert.ok(d.orders.every((o) => o.waterfall));
});
