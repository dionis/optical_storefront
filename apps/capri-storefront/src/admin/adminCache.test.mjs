// Pruebas de la capa de caché del panel. Se corren con:
//   node --test src/admin/adminCache.test.mjs
// Sin navegador: sessionStorage no existe en Node (la caché debe vivir sin él).
// ── Mapa del módulo (FD · 6-dic-2026) ──
// Usa: adminCache.js
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { configureCache, cachedGet, invalidate, clearCache, peek, subscribe } from "./adminCache.js";

let user = "ana";
let calls = [];
let impl;
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
beforeEach(() => {
  clearCache();
  user = "ana"; calls = [];
  impl = async (url) => { calls.push(url); await wait(5); return { url, n: calls.length }; };
  configureCache({ fetcher: (u) => impl(u), enabled: true, scope: () => user });
});

test("de-duplica lecturas simultáneas de la misma URL", async () => {
  const [a, b, c] = await Promise.all([cachedGet("/x"), cachedGet("/x"), cachedGet("/x")]);
  assert.equal(calls.length, 1);
  assert.deepEqual(a, b); assert.deepEqual(b, c);
});

test("dato fresco se sirve sin pedir nada", async () => {
  await cachedGet("/x", { ttl: 10_000 });
  await cachedGet("/x", { ttl: 10_000 });
  assert.equal(calls.length, 1);
});

test("SWR: con dato vencido devuelve el viejo YA, refresca por detrás y avisa con onFresh", async () => {
  await cachedGet("/x", { ttl: 0 });
  await wait(3);
  let fresh = null;
  const got = await cachedGet("/x", { ttl: 0, onFresh: (d) => { fresh = d; } });
  assert.equal(got.n, 1, "devuelve el dato viejo");
  await wait(30);
  assert.equal(fresh?.n, 2, "onFresh recibe el dato nuevo");
  assert.equal(peek("/x").n, 2);
});

test("sin swr ni onFresh un dato vencido espera a la red (nunca devuelve uno viejo)", async () => {
  await cachedGet("/x", { ttl: 0 });
  await wait(3);
  const got = await cachedGet("/x", { ttl: 0 });
  assert.equal(got.n, 2);
});

test("una escritura (invalidate) borra lo guardado y obliga a pedir de nuevo", async () => {
  await cachedGet("/orders?a=1"); await cachedGet("/other");
  invalidate("");
  assert.equal(peek("/orders?a=1"), undefined);
  assert.equal(peek("/other"), undefined);
  await cachedGet("/orders?a=1");
  assert.equal(calls.length, 3);
});

test("invalidate con prefijo solo borra ese prefijo", async () => {
  await cachedGet("/a/1"); await cachedGet("/b/1");
  invalidate("/a");
  assert.equal(peek("/a/1"), undefined);
  assert.ok(peek("/b/1"));
});

test("carrera: una lectura que salió ANTES de la escritura no se guarda", async () => {
  let release;
  impl = (url) => { calls.push(url); return new Promise((r) => { release = () => r({ old: true }); }); };
  const p = cachedGet("/x");
  await wait(2);
  invalidate("");            // llega una escritura mientras la lectura vuela
  release();
  const d = await p;
  assert.deepEqual(d, { old: true }, "quien la pidió la recibe");
  assert.equal(peek("/x"), undefined, "pero no queda guardada");
});

test("invalidate avisa y vuelve a pedir lo que tiene suscriptores", async () => {
  await cachedGet("/x");
  const seen = [];
  const off = subscribe("/x", (p) => seen.push(p));
  invalidate("");
  await wait(30);
  off();
  assert.equal(calls.length, 2);
  assert.equal(seen.at(-1).data.n, 2);
});

test("cambio de sesión: lo de una persona no lo ve la siguiente", async () => {
  await cachedGet("/x");
  assert.ok(peek("/x"));
  user = "beto";
  assert.equal(peek("/x"), undefined);
  await cachedGet("/x");
  assert.equal(calls.length, 2);
});

test("una lectura que empezó con otra sesión no se guarda para la nueva", async () => {
  let release;
  impl = (url) => { calls.push(url); return new Promise((r) => { release = () => r({ de: "ana" }); }); };
  const p = cachedGet("/x");
  await wait(2);
  user = "beto";
  release(); await p;
  assert.equal(peek("/x"), undefined);
});

test("clearCache vacía todo (cerrar sesión)", async () => {
  await cachedGet("/x"); await cachedGet("/y");
  clearCache();
  assert.equal(peek("/x"), undefined); assert.equal(peek("/y"), undefined);
});

test("force salta la caché y guarda el resultado; un error no se guarda", async () => {
  await cachedGet("/x");
  const d = await cachedGet("/x", { force: true });
  assert.equal(d.n, 2); assert.equal(peek("/x").n, 2);
  impl = async () => { throw new Error("boom"); };
  await assert.rejects(cachedGet("/z"), /boom/);
  assert.equal(peek("/z"), undefined);
});

test("caché desactivada (enabled:false): siempre a la red, nada guardado", async () => {
  configureCache({ enabled: false });
  await cachedGet("/x"); await cachedGet("/x");
  assert.equal(calls.length, 2);
  assert.equal(peek("/x"), undefined);
});

test("fetcher por llamada sustituye al global", async () => {
  const d = await cachedGet("/x", { fetcher: async () => ({ own: 1 }) });
  assert.deepEqual(d, { own: 1 }); assert.equal(calls.length, 0);
});
