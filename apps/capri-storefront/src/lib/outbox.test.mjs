// node --test src/lib/outbox.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { createOutbox, sanitizeForSheet, newId, OUTBOX_KEY, MAX_AGE_MS, BACKOFF_MS } from "./outbox.js";

const SINK = "https://sink.test/pedido";
const MED = "https://med.test/store/offline-requests";
const MIN = 60 * 1000;

function mkStorage() {
  const m = new Map();
  return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k), _m: m };
}
function mkPayload(over = {}) {
  return {
    v: 1, id: newId(), created_at: "2026-12-05T10:00:00Z", locale: "es",
    contact: { name: "Ana Pérez", phone: "7135550100", email: "" }, consent: true,
    items: [{
      kind: "configured", slug: "dc406", title: "DC406", sku: "DC406", color: "Black", qty: 1, shown_price: null,
      lens_summary: "Progresivo · 1.67 · AR",
      variant_id: "variant_1", lens_selection: { design_code: "prog-mid", prescription: { od: { sph: -2.25 } } },
    }],
    shown_total: null, note: "", website: "", ...over,
  };
}
// fetch simulado: responde según el destino y registra las llamadas.
function mkFetch(plan) {
  const calls = [];
  const f = async (url, init) => {
    const body = JSON.parse(init.body);
    calls.push({ url, body, headers: init.headers });
    const r = plan(url, calls.filter((c) => c.url === url).length);
    if (r === "net") throw new TypeError("Failed to fetch");
    return { status: r };
  };
  f.calls = calls;
  return f;
}
function setup(plan, extra = {}) {
  const storage = mkStorage();
  let t = 1_000_000;
  const fetchImpl = mkFetch(plan);
  const ob = createOutbox({ storage, fetchImpl, now: () => t, sinkUrl: SINK, medusaUrl: MED, medusaHeaders: { "x-publishable-api-key": "pk_x" }, ...extra });
  return { storage, fetchImpl, ob, tick: (ms) => { t += ms; }, now: () => t };
}

test("éxito: ambos destinos 201 y la entrada se borra", async () => {
  const { ob, fetchImpl, storage } = setup(() => 201);
  const p = mkPayload();
  assert.equal(ob.enqueue(p), true);
  assert.equal(ob.pendingCount(), 1);
  const r = await ob.flush({ force: true });
  assert.deepEqual(r.results, ["done"]);
  assert.equal(ob.pendingCount(), 0);
  assert.equal(storage.getItem(OUTBOX_KEY), null);
  assert.equal(fetchImpl.calls.length, 2);
});

test("destino A nunca recibe variant_id, lens_selection ni receta", async () => {
  const { ob, fetchImpl } = setup(() => 201);
  ob.enqueue(mkPayload());
  await ob.flush({ force: true });
  const a = fetchImpl.calls.find((c) => c.url === SINK).body;
  const b = fetchImpl.calls.find((c) => c.url === MED).body;
  const txtA = JSON.stringify(a);
  assert.ok(!/variant_id|lens_selection|prescription|sph/.test(txtA), txtA);
  assert.equal(a.items[0].lens_summary, "Progresivo · 1.67 · AR");
  assert.equal(b.items[0].variant_id, "variant_1");
  assert.ok(b.items[0].lens_selection.prescription);
  assert.equal(fetchImpl.calls.find((c) => c.url === MED).headers["x-publishable-api-key"], "pk_x");
  assert.equal(fetchImpl.calls.find((c) => c.url === SINK).headers["x-publishable-api-key"], undefined);
});

test("sanitizeForSheet descarta campos extra aunque se cuelen", () => {
  const p = mkPayload(); p.items[0].rx_extra = { sph: 1 }; p.secret = "x";
  const s = sanitizeForSheet(p);
  assert.ok(!("secret" in s) && !("rx_extra" in s.items[0]) && !("lens_selection" in s.items[0]));
});

test("fallo de red: sigue pendiente, espera creciente 1,2,5,15,60 min", async () => {
  const { ob, tick, now } = setup(() => "net");
  const p = mkPayload(); ob.enqueue(p);
  const waits = [];
  for (let i = 0; i < 6; i++) {
    await ob.flush({ force: true });
    const e = ob.load()[0];
    assert.equal(e.sheet, "pending"); assert.equal(e.medusa, "pending");
    waits.push(e.next_at - now());
    tick(1);
  }
  assert.deepEqual(waits.map((w) => Math.round(w / MIN)), [1, 2, 5, 15, 60, 60]);
  assert.deepEqual(BACKOFF_MS.map((w) => w / MIN), [1, 2, 5, 15, 60]);
});

test("sin force respeta next_at; con tiempo vencido reintenta", async () => {
  const { ob, fetchImpl, tick } = setup(() => "net");
  ob.enqueue(mkPayload());
  await ob.flush({ force: true });
  const n = fetchImpl.calls.length;
  const r1 = await ob.flush(); // aún no toca
  assert.equal(r1.attempted, 0); assert.equal(fetchImpl.calls.length, n);
  tick(61 * 1000);
  const r2 = await ob.flush();
  assert.equal(r2.attempted, 1); assert.ok(fetchImpl.calls.length > n);
});

test("404 en Medusa: A queda hecho, B pendiente; luego B responde 201 y se borra", async () => {
  let medusaUp = false;
  const { ob, fetchImpl, tick } = setup((url) => (url === SINK ? 201 : medusaUp ? 201 : 404));
  const p = mkPayload(); ob.enqueue(p);
  await ob.flush({ force: true });
  let e = ob.load()[0];
  assert.equal(e.sheet, "done"); assert.equal(e.medusa, "pending");
  const sinkCalls = fetchImpl.calls.filter((c) => c.url === SINK).length;
  assert.equal(sinkCalls, 1);
  // B sigue con la receta mientras no sincronice
  assert.ok(e.payload.items[0].lens_selection);
  medusaUp = true; tick(2 * MIN);
  await ob.flush();
  assert.equal(ob.pendingCount(), 0);
  // A no se reenvía una vez hecho
  assert.equal(fetchImpl.calls.filter((c) => c.url === SINK).length, 1);
});

test("409 (repetido) cuenta como hecho", async () => {
  const { ob } = setup((url) => (url === SINK ? 200 : 409));
  ob.enqueue(mkPayload());
  await ob.flush({ force: true });
  assert.equal(ob.pendingCount(), 0);
});

test("429/500/503/404 no son éxito ni rechazo: siguen pendientes", async () => {
  for (const st of [404, 429, 500, 503]) {
    const { ob } = setup(() => st);
    ob.enqueue(mkPayload());
    await ob.flush({ force: true });
    const e = ob.load()[0];
    assert.equal(e.sheet, "pending", String(st)); assert.equal(e.medusa, "pending", String(st));
  }
});

test("400/413/422 = rechazo definitivo de ese destino, sin más reintentos ahí", async () => {
  for (const st of [400, 413, 422]) {
    // A rechaza para siempre; Medusa está caída (red): solo Medusa se reintenta.
    const { ob, fetchImpl, tick } = setup((url) => (url === SINK ? st : "net"));
    ob.enqueue(mkPayload());
    await ob.flush({ force: true });
    let e = ob.load()[0];
    assert.equal(e.sheet, "rejected", String(st)); assert.equal(e.medusa, "pending", String(st));
    assert.equal(ob.pendingCount(), 1);
    const sink1 = fetchImpl.calls.filter((c) => c.url === SINK).length;
    tick(2 * MIN); await ob.flush();
    tick(6 * MIN); await ob.flush();
    assert.equal(fetchImpl.calls.filter((c) => c.url === SINK).length, sink1, "A no se reintenta");
    assert.ok(fetchImpl.calls.filter((c) => c.url === MED).length >= 3, "Medusa sí");
    assert.equal(ob.statusOf(e.payload.id), "pending");
  }
});

test("A rechazada + Medusa hecha: se borra; A hecha + Medusa rechazada: se borra", async () => {
  const r1 = setup((url) => (url === SINK ? 422 : 201));
  r1.ob.enqueue(mkPayload());
  const out1 = await r1.ob.flush({ force: true });
  assert.deepEqual(out1.results, ["done"]);
  assert.equal(r1.storage.getItem(OUTBOX_KEY), null);
  const r2 = setup((url) => (url === SINK ? 201 : 400));
  const p = mkPayload(); r2.ob.enqueue(p);
  await r2.ob.flush({ force: true });
  assert.equal(r2.storage.getItem(OUTBOX_KEY), null);
  assert.equal(r2.ob.statusOf(p.id), "sent");
});

test("los dos rechazan: se conserva sin receta, sin reintentos, estado failed, caduca a los 7 días", async () => {
  const { ob, fetchImpl, tick } = setup(() => 422);
  const p = mkPayload(); ob.enqueue(p);
  const r = await ob.flush({ force: true });
  assert.deepEqual(r.results, ["rejected"]);
  const e = ob.load()[0];
  assert.equal(e.sheet, "rejected"); assert.equal(e.medusa, "rejected");
  assert.ok(!JSON.stringify(e).includes("sph") && !("lens_selection" in e.payload.items[0]));
  assert.equal(ob.statusOf(p.id), "failed");
  assert.equal(ob.pendingCount(), 0);
  const n = fetchImpl.calls.length;
  tick(2 * MIN); const r2 = await ob.flush({ force: true });
  assert.equal(r2.attempted, 0); assert.equal(fetchImpl.calls.length, n);
  assert.equal(ob.load().length, 1);
  tick(MAX_AGE_MS + 1000); await ob.flush();
  assert.equal(ob.load().length, 0);
});

test("429 tras un 422 en el otro destino: el 429 sigue reintentando", async () => {
  const { ob, tick } = setup((url) => (url === SINK ? 422 : 429));
  const p = mkPayload(); ob.enqueue(p);
  await ob.flush({ force: true });
  assert.equal(ob.statusOf(p.id), "pending");
  tick(2 * MIN);
  assert.equal((await ob.flush()).attempted, 1);
});

test("receta: se borra de la bandeja al sincronizar con Medusa aunque A siga pendiente", async () => {
  const { ob } = setup((url) => (url === SINK ? 500 : 201));
  ob.enqueue(mkPayload());
  await ob.flush({ force: true });
  const e = ob.load()[0];
  assert.equal(e.medusa, "done"); assert.equal(e.sheet, "pending");
  assert.ok(!("lens_selection" in e.payload.items[0]));
  assert.ok(!JSON.stringify(e).includes("sph"));
});

test("idempotencia: encolar el mismo id dos veces deja una entrada", () => {
  const { ob } = setup(() => 201);
  const p = mkPayload();
  ob.enqueue(p); ob.enqueue(p); ob.enqueue({ ...p });
  assert.equal(ob.pendingCount(), 1);
});

test("idempotencia en el envío: el id viaja igual en cada reintento", async () => {
  const { ob, fetchImpl, tick } = setup((url, n) => (n < 2 ? "net" : 201));
  const p = mkPayload(); ob.enqueue(p);
  await ob.flush({ force: true }); tick(2 * MIN); await ob.flush({ force: true });
  const ids = new Set(fetchImpl.calls.map((c) => c.body.id));
  assert.deepEqual([...ids], [p.id]);
  assert.equal(ob.pendingCount(), 0);
});

test("caducidad: pasados 7 días se borra, sin enviar", async () => {
  const { ob, fetchImpl, tick } = setup(() => "net");
  ob.enqueue(mkPayload());
  await ob.flush({ force: true });
  const n = fetchImpl.calls.length;
  tick(MAX_AGE_MS + 1000);
  const r = await ob.flush();
  assert.equal(ob.pendingCount(), 0);
  assert.equal(r.attempted, 0); assert.equal(fetchImpl.calls.length, n);
});

test("A hecho + 7 días: se borra aunque Medusa no haya respondido", async () => {
  const { ob, tick } = setup((url) => (url === SINK ? 201 : 404));
  ob.enqueue(mkPayload());
  await ob.flush({ force: true });
  assert.equal(ob.load()[0].sheet, "done");
  tick(MAX_AGE_MS + 1);
  await ob.flush();
  assert.equal(ob.pendingCount(), 0);
});

test("candado: dos flush simultáneos no envían la misma entrada dos veces", async () => {
  let release;
  const gate = new Promise((r) => { release = r; });
  const calls = [];
  const storage = mkStorage();
  const fetchImpl = async (url, init) => { calls.push(url); await gate; return { status: 201 }; };
  const ob = createOutbox({ storage, fetchImpl, now: () => 5, sinkUrl: SINK, medusaUrl: MED });
  ob.enqueue(mkPayload());
  const f1 = ob.flush({ force: true });
  const f2 = ob.flush({ force: true });
  await new Promise((r) => setTimeout(r, 10));
  release();
  const [r1, r2] = await Promise.all([f1, f2]);
  assert.equal(calls.length, 2); // A y B una sola vez
  assert.ok([...r1.results, ...r2.results].includes("locked"));
  assert.equal(ob.pendingCount(), 0);
  assert.equal(ob._locks.size, 0);
});

test("almacenamiento bloqueado: no lanza", async () => {
  const bad = { getItem() { throw new Error("blocked"); }, setItem() { throw new Error("blocked"); }, removeItem() { throw new Error("blocked"); } };
  const ob = createOutbox({ storage: bad, fetchImpl: async () => ({ status: 201 }), sinkUrl: SINK, medusaUrl: MED });
  assert.equal(ob.enqueue(mkPayload()), false);
  assert.equal(ob.pendingCount(), 0);
  const r = await ob.flush({ force: true });
  assert.equal(r.attempted, 0);
});

test("JSON corrupto en el almacenamiento: se ignora", async () => {
  const { ob, storage } = setup(() => 201);
  storage.setItem(OUTBOX_KEY, "{no json");
  assert.equal(ob.pendingCount(), 0);
  assert.equal(ob.enqueue(mkPayload()), true);
  assert.equal(ob.pendingCount(), 1);
});

test("newId produce uuid v4 distintos", () => {
  const a = newId(), b = newId();
  assert.match(a, /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  assert.notEqual(a, b);
});
