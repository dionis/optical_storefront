// Pruebas de rxUse.js (F17). Se corren con:  node --test src/admin/pos/rxUse.test.mjs
// Los casos de workingRx son LOS MISMOS que pasa el servidor (rx-use-cases.json, idéntico al de
// apps/backend/tests/fixtures/rx-use-cases.json).
// ── Mapa del módulo (FD · 7-dic-2026 · F17) ──
// Usa: rxUse.js, rx-use-cases.json
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { effectiveRxUse, fmtEyeLine, fmtPower, hasAddition, rxUseSetting, wantsMultifocalLens, workingRx } from "./rxUse.js";

const here = dirname(fileURLToPath(import.meta.url));
const { cases } = JSON.parse(readFileSync(join(here, "rx-use-cases.json"), "utf8"));

/** Cada clave de `want` debe valer lo mismo en `got` (coincidencia parcial, recursiva). */
function partial(got, want, path = "$") {
  if (want && typeof want === "object" && !Array.isArray(want)) {
    for (const [k, v] of Object.entries(want)) partial(got?.[k], v, `${path}.${k}`);
  } else {
    assert.deepEqual(got, want, `${path}: ${JSON.stringify(got)} != ${JSON.stringify(want)}`);
  }
}

test("el archivo de casos trae los mínimos de la especificación", () => {
  assert.ok(cases.length >= 12);
});
for (const c of cases) {
  test(`workingRx · ${c.name}`, () => partial(workingRx(c.rx, c.use), c.expect));
}

test("workingRx no modifica la receta que recibe", () => {
  const rx = { od: { sph: "-2.00", add: "+2.50" }, os: { sph: "-2.00", add: "+2.50" }, seg_height: "18.0" };
  const before = JSON.stringify(rx);
  for (const u of ["full", "distance", "near"]) workingRx(rx, u);
  assert.equal(JSON.stringify(rx), before);
});

test("sin ruido de coma flotante", () => {
  assert.equal(workingRx({ od: { sph: 0.1, add: 0.2 }, os: { sph: -0.35, add: 2.05 } }, "near").od.sph, 0.3);
  assert.equal(workingRx({ od: { sph: 0.1, add: 0.2 }, os: { sph: -0.35, add: 2.05 } }, "near").os.sph, 1.7);
});

test("hasAddition: adición mayor que cero en algún ojo (número o texto del formulario)", () => {
  assert.equal(hasAddition({ od: { add: "+2.00" }, os: { add: "" } }), true);
  assert.equal(hasAddition({ od: { add: 0 }, os: { add: null } }), false);
  assert.equal(hasAddition(null), false);
});

test("effectiveRxUse: solo aplica con receta multifocal escrita y el ajuste activo", () => {
  const on = { enabled: true, default: "full" };
  const base = { multi: true, noRx: false, pending: false };
  assert.equal(effectiveRxUse("near", on, base), "near");
  assert.equal(effectiveRxUse(null, on, base), "full"); // sin tocar: el defecto de la tienda
  assert.equal(effectiveRxUse(null, { enabled: true, default: "distance" }, base), "distance");
  assert.equal(effectiveRxUse("near", on, { ...base, multi: false }), "full"); // monofocal
  assert.equal(effectiveRxUse("near", on, { ...base, noRx: true }), "full"); // sin receta
  assert.equal(effectiveRxUse("near", on, { ...base, pending: true }), "full"); // graduación pendiente
  assert.equal(effectiveRxUse("near", { enabled: false, default: "full" }, base), "full"); // ajuste apagado
  assert.equal(effectiveRxUse("bogus", on, base), "full");
  assert.equal(effectiveRxUse("near", undefined, base), "near"); // un servidor sin el ajuste: activo
});

test("rxUseSetting: valores iniciales y descarte de lo roto", () => {
  assert.deepEqual(rxUseSetting(undefined), { enabled: true, default: "full" });
  assert.deepEqual(rxUseSetting({ enabled: false, default: "near" }), { enabled: false, default: "near" });
  assert.deepEqual(rxUseSetting({ enabled: "no", default: "x" }), { enabled: true, default: "full" });
});

test("wantsMultifocalLens: multifocal solo con uso «completa»", () => {
  assert.equal(wantsMultifocalLens(true, "full"), true);
  assert.equal(wantsMultifocalLens(true, "near"), false);
  assert.equal(wantsMultifocalLens(true, "distance"), false);
  assert.equal(wantsMultifocalLens(false, "full"), false);
});

test("formato de la graduación a fabricar", () => {
  assert.equal(fmtPower(0.5), "+0.50");
  assert.equal(fmtPower(-2), "-2.00");
  assert.equal(fmtPower(0), "0.00");
  assert.equal(fmtPower(null), "—");
  assert.equal(fmtEyeLine({ sph: 0.5, cyl: -0.5, axis: 90 }), "+0.50 -0.50×90");
  assert.equal(fmtEyeLine({ sph: 0.5, cyl: null, axis: null }), "+0.50");
});
