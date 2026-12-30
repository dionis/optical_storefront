// F32 · ficha de venta: qué celdas cambiaron entre dos recetas (rxDiff.js) y el motivo de bloqueo de los accesos directos.
import test from "node:test";
import assert from "node:assert/strict";
import { rxChanges } from "./rxDiff.js";
import { editTabBlock } from "./pos/editTabs.js";

const eye = (extra = {}) => ({ sph: -1.5, cyl: -0.5, axis: 90, add: null, prism: null, base: null, ...extra });
const rx = (extra = {}) => ({ od: eye(), os: eye(), pd: 63, pd_od: null, pd_os: null, ...extra });
const none = { od: {}, os: {} };

test("dos recetas iguales, o sin anterior, no marcan nada", () => {
  assert.deepEqual(rxChanges(rx(), rx()), none);
  assert.deepEqual(rxChanges(rx(), undefined), none);
});

test("cada celda distinta lleva el valor ANTERIOR, por ojo", () => {
  const out = rxChanges(rx({ od: eye({ sph: -1.75, axis: 85 }), os: eye({ add: 2 }) }), rx());
  assert.deepEqual(out, { od: { sph: -1.5, axis: 90 }, os: { add: null } });
});

test("vacío y 0.00 son lo mismo; el número en texto también", () => {
  assert.deepEqual(rxChanges(rx({ od: eye({ add: 0, cyl: "-0.50" }) }), rx()), none);
  assert.deepEqual(rxChanges(rx({ od: eye({ cyl: null, axis: null }) }), rx()).od, { cyl: -0.5, axis: 90 });
});

test("prisma: cambia la potencia o la base; sin prisma la base no cuenta", () => {
  const a = rx({ od: eye({ prism: 2, base: "BU" }) });
  assert.deepEqual(rxChanges(a, rx({ od: eye({ prism: 2, base: "BD" }) })).od, { prism: { prism: 2, base: "BD" } });
  assert.deepEqual(rxChanges(a, rx()).od, { prism: { prism: null, base: null } });
  assert.deepEqual(rxChanges(rx({ od: eye({ base: "BU" }) }), rx()), none);
});

test("DP: solo se compara si las dos la tienen", () => {
  assert.equal(rxChanges(rx({ pd: 64 }), rx()).pd, 63);
  assert.equal("pd" in rxChanges(rx({ pd: null }), rx()), false);
  assert.deepEqual(rxChanges(rx({ pd_od: 32, pd_os: 31 }), rx({ pd_od: 31, pd_os: null })).od, { pd: 31 });
  assert.deepEqual(rxChanges(rx({ pd_od: 32, pd_os: 31 }), rx({ pd_od: 31, pd_os: null })).os, {});
});

test("los accesos directos usan el mismo motivo que la pestaña", () => {
  assert.equal(editTabBlock("frame", { canData: true }), "adm.f27.why.lines");
  assert.equal(editTabBlock("frame", { canLines: true }), null);
  assert.equal(editTabBlock("rx", { canData: true, rxAllowed: true }), null);
  assert.equal(editTabBlock("rx", { rxAllowed: true }), "adm.f27.why.data");
  assert.equal(editTabBlock("rx", { canData: true }), "adm.f27.why.rx");
});
