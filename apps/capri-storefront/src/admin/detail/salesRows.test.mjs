// Pruebas de detail/salesRows.js (F15): el desglose de descuentos e impuestos solo existe si cuadra al centavo.
import test from "node:test";
import assert from "node:assert/strict";
import { breakdown, topWithRest, toCents, MAX_LISTED } from "./salesRows.js";

const sale = (n, discount, tax = 0) => ({ number: `S-${n}`, discount, tax, status: "completed" });

test("topWithRest: ordena por importe y no resume si cabe", () => {
  const r = topWithRest([sale(1, 5), sale(2, 0), sale(3, 20), sale(4, 10)], "discount");
  assert.deepEqual(r.listed.map((s) => s.number), ["S-3", "S-4", "S-1"]);
  assert.equal(r.rest, null);
  assert.equal(r.count, 3);
});

test("topWithRest: pasado el tope, «Resto» completa el total exacto", () => {
  const sales = Array.from({ length: MAX_LISTED + 7 }, (_, i) => sale(i, 0.01 * ((i % 9) + 1)));
  const r = topWithRest(sales, "discount");
  assert.equal(r.listed.length, MAX_LISTED);
  assert.equal(r.rest.n, 7);
  const all = sales.reduce((a, s) => a + toCents(s.discount), 0);
  assert.equal(r.listed.reduce((a, s) => a + toCents(s.discount), 0) + r.rest.cents, all);
});

test("breakdown: cuadra → filas; no cuadra → motivo, nunca una lista aproximada", () => {
  const sales = [sale(1, 10.1), sale(2, 0), sale(3, 5.25)];
  const ok = breakdown({ sales, totals: { discount: 15.35 }, field: "discount", raw: 15.35 });
  assert.equal(ok.ok, true);
  assert.equal(ok.sumCents, 1535);
  assert.equal(breakdown({ sales, totals: { discount: 15.35 }, field: "discount", raw: 15.36 }).reason, "figure");
  assert.equal(breakdown({ sales, totals: { discount: 15.4 }, field: "discount", raw: 15.4 }).reason, "sum");
  assert.equal(breakdown({ sales, totals: undefined, field: "discount", raw: 15.35 }).reason, "noTotals");
  assert.equal(breakdown({ sales, totals: { tax: 1 }, field: "discount", raw: 15.35 }).reason, "noTotals");
  assert.equal(breakdown({ sales, totals: { discount: 15.35 }, field: "discount", raw: 15.35, complete: false }).reason, "partial");
});

test("breakdown: total en cero → ok con lista vacía (estado vacío con Total $0.00)", () => {
  const r = breakdown({ sales: [sale(1, 0)], totals: { tax: 0 }, field: "tax", raw: 0 });
  assert.equal(r.ok, true);
  assert.equal(r.listed.length, 0);
});
