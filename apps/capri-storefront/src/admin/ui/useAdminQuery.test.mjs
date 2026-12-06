// Pruebas de ui/useAdminQuery.js (controlador sin React) sobre adminCache.js. Se corren con:
//   node --test src/admin/ui/useAdminQuery.test.mjs
// ── Mapa del módulo (FD · 6-dic-2026) ──
// Usa: adminCache.js, ui/useAdminQuery.js
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { configureCache, clearCache, invalidate } from "../adminCache.js";
import { buildQueryUrl, deriveStatus, createQueryController } from "./useAdminQuery.js";

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
let calls = [];
let impl;
beforeEach(() => {
  clearCache();
  calls = [];
  impl = async (url) => { calls.push(url); await wait(5); return { url, n: calls.length }; };
  configureCache({ fetcher: (u) => impl(u), enabled: true, scope: () => "ana" });
});

test("buildQueryUrl: orden estable, sin vacíos, con codificación", () => {
  assert.equal(buildQueryUrl("/admin/x"), "/admin/x");
  assert.equal(buildQueryUrl("/admin/x", {}), "/admin/x");
  assert.equal(buildQueryUrl("/admin/x", { to: "2026-12-05", from: "2026-11-01" }), "/admin/x?from=2026-11-01&to=2026-12-05");
  assert.equal(buildQueryUrl("/admin/x", { b: 1, a: "" , c: null, d: undefined, e: [] }), "/admin/x?b=1");
  assert.equal(buildQueryUrl("/admin/x", { q: "a b&c" }), "/admin/x?q=a%20b%26c");
  assert.equal(buildQueryUrl("/admin/x", { stores: ["a", "b"] }), "/admin/x?stores=a%2Cb");
  assert.equal(buildQueryUrl("/admin/x?by=seller", { from: "2026-11-01" }), "/admin/x?by=seller&from=2026-11-01");
  assert.equal(buildQueryUrl("/admin/x", { flag: false, n: 0 }), "/admin/x?flag=false&n=0", "false y 0 son valores, no vacíos");
  assert.equal(buildQueryUrl("/a", { z: 1, a: 2 }), buildQueryUrl("/a", { a: 2, z: 1 }), "misma consulta = misma clave de caché");
});

test("deriveStatus", () => {
  const base = { url: "/x", data: undefined, error: null, fetching: false, placeholder: false };
  assert.equal(deriveStatus({ ...base, url: null }), "idle");
  assert.equal(deriveStatus({ ...base, fetching: true }), "loading");
  assert.equal(deriveStatus({ ...base, data: 1 }), "ready");
  assert.equal(deriveStatus({ ...base, data: 1, fetching: true }), "refreshing");
  assert.equal(deriveStatus({ ...base, data: 1, placeholder: true }), "refreshing");
  assert.equal(deriveStatus({ ...base, error: new Error("x") }), "error");
  assert.equal(deriveStatus({ ...base, data: 1, error: new Error("x") }), "stale");
  assert.equal(deriveStatus({ ...base, data: 0 }), "ready", "un 0 es un dato");
});

test("primera carga: sin dato (loading) → con dato (ready); una sola petición", async () => {
  const c = createQueryController("/admin/a");
  assert.equal(deriveStatus(c.getState()), "loading");
  assert.equal(c.getState().data, undefined, "nada que enseñar: ni ceros ni vacío inventado");
  const seen = [];
  c.subscribe((s) => seen.push(deriveStatus(s)));
  c.start();
  await wait(30);
  assert.equal(deriveStatus(c.getState()), "ready");
  assert.deepEqual(c.getState().data, { url: "/admin/a", n: 1 });
  assert.deepEqual(seen, ["ready"]);
  assert.equal(calls.length, 1);
  c.stop();
});

test("dato en caché: sale en el primer estado, sin parpadeo y sin pedir de nuevo", async () => {
  const warm = createQueryController("/admin/a"); warm.start(); await wait(30); warm.stop();
  const c = createQueryController("/admin/a");
  assert.equal(deriveStatus(c.getState()), "ready");
  assert.equal(c.getState().data.n, 1);
  c.start(); await wait(20);
  assert.equal(calls.length, 1, "fresco: no vuelve a pedir");
  c.stop();
});

test("cambio de consulta: el dato anterior queda atenuado (placeholder) hasta que llega el nuevo", async () => {
  const a = createQueryController("/admin/r?from=1"); a.start(); await wait(30);
  const prev = a.getState().data; a.stop();
  const b = createQueryController("/admin/r?from=2", { previous: prev });
  assert.equal(deriveStatus(b.getState()), "refreshing");
  assert.equal(b.getState().placeholder, true);
  assert.equal(b.getState().data, prev, "se enseña lo anterior, no un cero");
  b.start(); await wait(30);
  assert.equal(deriveStatus(b.getState()), "ready");
  assert.equal(b.getState().placeholder, false);
  assert.equal(b.getState().data.url, "/admin/r?from=2");
  b.stop();
});

test("error sin dato → «error»; Reintentar lo resuelve", async () => {
  let fail = true;
  impl = async (url) => { calls.push(url); await wait(2); if (fail) throw new Error("boom"); return { ok: true }; };
  const c = createQueryController("/admin/e"); c.start(); await wait(30);
  assert.equal(deriveStatus(c.getState()), "error");
  assert.equal(c.getState().error.message, "boom");
  fail = false;
  const p = c.refresh();
  assert.equal(c.getState().error, null, "al reintentar se limpia el error");
  assert.equal(c.getState().fetching, true);
  await p;
  assert.equal(deriveStatus(c.getState()), "ready");
  assert.deepEqual(c.getState().data, { ok: true });
  c.stop();
});

test("error con dato → «stale»: se sigue enseñando el dato; refrescar lo pone «refreshing» y luego «ready»", async () => {
  const c = createQueryController("/admin/s"); c.start(); await wait(30);
  const good = c.getState().data;
  impl = async () => { await wait(2); throw new Error("offline"); };
  await c.refresh();
  assert.equal(deriveStatus(c.getState()), "stale");
  assert.equal(c.getState().data, good, "no se vacía la pantalla");
  impl = async () => { await wait(10); return { fresh: true }; };
  const p = c.refresh();
  assert.equal(deriveStatus(c.getState()), "refreshing");
  assert.equal(c.getState().data, good, "atenuado, no vacío");
  await p;
  assert.deepEqual(c.getState().data, { fresh: true });
  assert.equal(deriveStatus(c.getState()), "ready");
  c.stop();
});

test("invalidate() de la caché vuelve a pedir y la pantalla recibe el dato nuevo sola", async () => {
  const c = createQueryController("/admin/pos/sales?x=1"); c.start(); await wait(30);
  assert.equal(c.getState().data.n, 1);
  invalidate("/admin/pos/sales");
  await wait(30);
  assert.equal(c.getState().data.n, 2);
  assert.equal(calls.length, 2);
  c.stop();
});

test("dos pantallas con la misma consulta = una petición", async () => {
  const a = createQueryController("/admin/dup"); const b = createQueryController("/admin/dup");
  a.start(); b.start(); await wait(30);
  assert.equal(calls.length, 1);
  assert.equal(a.getState().data, b.getState().data);
  a.stop(); b.stop();
});

test("sin URL: apagada, no pide nada; stop() deja de avisar", async () => {
  const off = createQueryController(null); off.start(); await wait(10);
  assert.equal(deriveStatus(off.getState()), "idle");
  assert.equal(calls.length, 0);
  const c = createQueryController("/admin/z"); let n = 0; c.subscribe(() => n++); c.start(); c.stop(); await wait(30);
  assert.equal(n, 0, "tras stop() ya no se notifica");
});

test("otro usuario no ve el dato guardado de la sesión anterior (scope de adminCache)", async () => {
  const a = createQueryController("/admin/priv"); a.start(); await wait(30); a.stop();
  configureCache({ fetcher: (u) => impl(u), enabled: true, scope: () => "luis" });
  const b = createQueryController("/admin/priv");
  assert.equal(deriveStatus(b.getState()), "loading");
});

test("fresh (F5, regla T20): no sirve lo guardado y pide siempre; sin fresh, sí lo reutiliza", async () => {
  const warm = createQueryController("/admin/pos/cash-sessions"); warm.start(); await wait(30); warm.stop();
  assert.equal(calls.length, 1);
  const cached = createQueryController("/admin/pos/cash-sessions");
  assert.equal(cached.getState().data?.n, 1, "sin fresh arranca con lo guardado");
  const fresh = createQueryController("/admin/pos/cash-sessions", { fresh: true });
  assert.equal(fresh.getState().data, undefined, "con fresh NO arranca con lo guardado (nada de cifras viejas)");
  assert.equal(fresh.getState().fetching, true);
  fresh.start(); await wait(30);
  assert.equal(calls.length, 2, "con fresh pidió otra vez aunque había dato");
  assert.equal(fresh.getState().data.n, 2);
  fresh.stop();
});
