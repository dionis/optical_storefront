// Pruebas de la cola de interruptores optimistas (ui/useOptimisticToggle.js). Sin React: `createToggleQueue`.
//   node --test src/admin/ui/useOptimisticToggle.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { createToggleQueue } from "./useOptimisticToggle.js";

const deferred = () => { let ok, no; const p = new Promise((a, b) => { ok = a; no = b; }); return { p, ok, no }; };
const tick = () => new Promise((r) => setImmediate(r));

/** Un «control» simulado: lleva su posición, el rastro de escrituras y cuántas hay en vuelo a la vez. */
function rig({ base = false, sends = [] } = {}) {
  const st = { shown: base, log: [], inflight: 0, maxInflight: 0, failed: [], saved: [], idle: [] };
  const idleInfo = [];
  const q = createToggleQueue({ onIdle: (i) => idleInfo.push(i) });
  const h = {
    base,
    apply: (v) => { st.shown = v; },
    revert: (v) => { st.shown = v; },
    send: (v) => {
      st.log.push(v);
      st.inflight += 1; st.maxInflight = Math.max(st.maxInflight, st.inflight);
      const d = sends.shift() || deferred();
      return d.p.finally(() => { st.inflight -= 1; });
    },
    onFail: (e, retry) => st.failed.push({ e, retry }),
    onSaved: (v) => st.saved.push(v),
  };
  return { q, h, st, idleInfo };
}

test("el control se mueve en el mismo instante del clic, antes de que responda el servidor", () => {
  const { q, h, st } = rig();
  q.run("k", true, h);
  assert.equal(st.shown, true, "apply corre de forma síncrona");
  assert.deepEqual(st.log, [true], "la escritura sale en el acto");
  assert.equal(q.isPending("k"), true);
});

test("al guardar: onSaved con el valor aceptado, la clave queda libre y onIdle corre una vez", async () => {
  const d = deferred();
  const { q, h, st, idleInfo } = rig({ sends: [d] });
  q.run("k", true, h);
  d.ok({});
  await tick();
  assert.deepEqual(st.saved, [true]);
  assert.equal(q.isPending("k"), false);
  assert.deepEqual(idleInfo, [{ wrote: true, failed: false }]);
});

test("si el servidor falla: vuelve a la posición anterior y ofrece reintentar", async () => {
  const d = deferred();
  const { q, h, st, idleInfo } = rig({ base: false, sends: [d] });
  q.run("k", true, h);
  assert.equal(st.shown, true);
  d.no(new Error("boom"));
  await tick();
  assert.equal(st.shown, false, "revierte");
  assert.equal(st.failed.length, 1);
  assert.equal(q.isPending("k"), false);
  assert.deepEqual(idleInfo, [{ wrote: false, failed: true }]);
  // «Reintentar»: la misma escritura (mismo valor) y el control vuelve a moverse.
  const again = deferred();
  const rig2sends = [again];
  h.send = (v) => { st.log.push(v); return rig2sends.shift().p; };
  st.failed[0].retry();
  assert.equal(st.shown, true);
  again.ok({});
  await tick();
  assert.deepEqual(st.saved, [true]);
});

test("clics rápidos: nunca dos escrituras a la vez y se envía el ÚLTIMO estado, en orden", async () => {
  const a = deferred(); const b = deferred();
  const { q, h, st } = rig({ base: false, sends: [a, b] });
  q.run("k", true, h);   // sale POST(true)
  q.run("k", false, h);  // espera
  q.run("k", true, h);   // espera; el último deseado vuelve a coincidir con lo que ya está en vuelo
  q.run("k", false, h);  // el último deseado: false
  assert.equal(st.shown, false, "la pantalla siempre refleja el último clic");
  assert.deepEqual(st.log, [true], "solo una escritura en vuelo");
  a.ok({});
  await tick();
  assert.deepEqual(st.log, [true, false], "después, SOLO el último estado");
  b.ok({});
  await tick();
  assert.equal(st.maxInflight, 1);
  assert.deepEqual(st.saved, [false]);
  assert.equal(st.shown, false);
});

test("clic y clic de vuelta mientras guarda: si el último estado ya es el del servidor, no se envía nada más", async () => {
  const a = deferred();
  const { q, h, st } = rig({ base: false, sends: [a] });
  q.run("k", true, h);
  q.run("k", false, h);
  q.run("k", true, h);
  a.ok({});
  await tick();
  assert.deepEqual(st.log, [true]);
  assert.equal(st.shown, true);
});

test("un error en la segunda escritura vuelve a lo que el servidor SÍ aceptó (la primera)", async () => {
  const a = deferred(); const b = deferred();
  const { q, h, st } = rig({ base: false, sends: [a, b] });
  q.run("k", true, h);
  q.run("k", false, h);
  a.ok({});
  await tick();
  b.no(new Error("500"));
  await tick();
  assert.equal(st.shown, true, "el servidor se quedó con true");
  assert.equal(st.failed.length, 1);
});

test("claves distintas van por separado y onIdle espera a que NINGUNA esté en vuelo", async () => {
  const a = deferred(); const b = deferred();
  const r1 = rig({ sends: [a] }); const r2 = rig({ sends: [b] });
  const idle = [];
  const q = createToggleQueue({ onIdle: (i) => idle.push(i) });
  q.run("x", true, r1.h);
  q.run("y", true, r2.h);
  a.ok({});
  await tick();
  assert.equal(idle.length, 0, "y sigue en camino");
  b.ok({});
  await tick();
  assert.deepEqual(idle, [{ wrote: true, failed: false }]);
});

test("el contador de clics sube con cada run (sirve para descartar relecturas anteriores a un clic)", () => {
  const { q, h } = rig();
  const w0 = q.writes();
  q.run("k", true, h);
  q.run("k", false, h);
  assert.equal(q.writes(), w0 + 2);
});
