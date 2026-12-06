// Pruebas de los ayudantes puros de la matriz que usan los interruptores optimistas y el aviso de «Costo de la montura».
//   node --test src/admin/pricing/matrix/model.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { groupExposure, setGroupExposure, storesWithoutFrames } from "./model.js";

const cell = (price, exposed = true) => ({ price_cents: price, exposed });
const frame = (key, a, b) => ({ key, status: "published", stores: { s1: a, s2: b } });
const groups = () => [
  { key: "dc", kind: "brand", stores: { s1: { brand_rule: true }, s2: { brand_rule: true } }, rows: [frame("m1", cell(5000), cell(5000)), frame("m2", cell(6000, false), cell(6000))] },
  { key: "fx", kind: "brand", stores: { s1: { brand_rule: true }, s2: { brand_rule: true } }, rows: [frame("m3", cell(0), cell(4000))] },
];

test("groupExposure toma una foto de cada modelo y de la regla de la marca en esa tienda", () => {
  const snap = groupExposure(groups(), "dc", "s1");
  assert.deepEqual(snap.rows, { m1: true, m2: false });
  assert.equal(snap.rule, true);
});

test("setGroupExposure apaga o enciende el grupo entero en una tienda y no toca las demás", () => {
  const g0 = groups();
  const off = setGroupExposure(g0, "dc", "s1", false);
  assert.deepEqual(off[0].rows.map((r) => r.stores.s1.exposed), [false, false]);
  assert.deepEqual(off[0].rows.map((r) => r.stores.s2.exposed), [true, true]);
  assert.equal(off[0].stores.s1.brand_rule, false);
  assert.equal(off[1], g0[1], "otro grupo: misma referencia");
});

test("setGroupExposure con la foto devuelve cada modelo a como estaba", () => {
  const g0 = groups();
  const snap = groupExposure(g0, "dc", "s1");
  const back = setGroupExposure(setGroupExposure(g0, "dc", "s1", false), "dc", "s1", snap);
  assert.deepEqual(back[0].rows.map((r) => r.stores.s1.exposed), [true, false]);
  assert.equal(back[0].stores.s1.brand_rule, true);
});

test("setGroupExposure respeta los modelos descontinuados o apagados para la cadena", () => {
  const g = groups();
  g[0].rows[0].available = false;
  const out = setGroupExposure(g, "dc", "s1", false);
  assert.equal(out[0].rows[0].stores.s1.exposed, true);
  assert.equal(out[0].rows[1].stores.s1.exposed, false);
});

test("storesWithoutFrames: una tienda sin ninguna montura a la venta se señala", () => {
  const g = groups();
  // s1: m1 a la venta → no se señala. s2 también.
  assert.equal(storesWithoutFrames(g, ["s1", "s2"]).size, 0);
  // Todo oculto o a cero en s1.
  g[0].rows[0].stores.s1.exposed = false;
  g[1].rows[0].stores.s1.price_cents = 0;
  assert.deepEqual([...storesWithoutFrames(g, ["s1", "s2"])], ["s1"]);
});

test("storesWithoutFrames: precio cero en todas las monturas también cuenta, y una marca apagada no vende", () => {
  const g = groups();
  g[0].rows.forEach((r) => { r.stores.s2.price_cents = 0; });
  g[1].active = false;
  assert.deepEqual([...storesWithoutFrames(g, ["s2"])], ["s2"]);
});

test("storesWithoutFrames: sin ningún modelo no se juzga nada, y un modelo descontinuado no cuenta como a la venta", () => {
  assert.equal(storesWithoutFrames([], ["s1"]).size, 0);
  assert.equal(storesWithoutFrames([{ key: "x", rows: [] }], ["s1"]).size, 0);
  const g = [{ key: "x", rows: [{ key: "m", status: "draft", stores: { s1: cell(5000) } }] }];
  assert.deepEqual([...storesWithoutFrames(g, ["s1"])], ["s1"]);
});
