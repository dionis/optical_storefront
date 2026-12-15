// F20 · pruebas del armado del cuerpo de la medición de la tienda. Uso: node --test src/data/telemetry.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { buildBody, cleanPath, cleanMeta, refHost, shouldTrack, doNotTrack, track, STORE_TYPES } from "./telemetry.js";

test("cleanPath: sin query ni fragmento; el código de referido no viaja", () => {
  assert.equal(cleanPath("/producto/di-caprio-1?color=2#x"), "/producto/di-caprio-1");
  assert.equal(cleanPath("/r/FLOR/tiktok"), "/r");
  assert.equal(cleanPath("/r/FLOR"), "/r");
  assert.equal(cleanPath("/resumen"), "/resumen");
  assert.equal(cleanPath(""), "/");
  assert.equal(cleanPath("/" + "a".repeat(500)).length, 200);
});

test("refHost: solo el host; vacío si es el propio sitio o no es URL", () => {
  assert.equal(refHost("https://www.google.com/search?q=lentes+juan+perez", "rubilens.com"), "www.google.com");
  assert.equal(refHost("https://rubilens.com/catalogo?x=1", "rubilens.com"), "");
  assert.equal(refHost("", "rubilens.com"), "");
  assert.equal(refHost("no es url", "rubilens.com"), "");
});

test("cleanMeta: lista blanca por tipo", () => {
  assert.deepEqual(cleanMeta("product_view", { handle: "di-caprio-12", email: "a@b.com", sphere: -2 }), { handle: "di-caprio-12" });
  assert.deepEqual(cleanMeta("search", { has_results: false, q: "juan" }), { has_results: false });
  assert.deepEqual(cleanMeta("search", { has_results: "yes" }), {});
  assert.deepEqual(cleanMeta("pageview", { handle: "x" }), {});
  assert.deepEqual(cleanMeta("add_to_cart", { handle: "con espacios y @" }), {});
  assert.deepEqual(cleanMeta("checkout_start", null), {});
});

test("buildBody: forma del contrato y nada personal", () => {
  const b = buildBody("product_view", { handle: "flexure-7", name: "Ana", phone: "713" }, { pathname: "/producto/flexure-7?ref=ANA", referrer: "https://instagram.com/p/abc", ownHost: "rubilens.com", lang: "EN-us", width: 390.4 });
  assert.deepEqual(b, { site: "store", type: "product_view", path: "/producto/flexure-7", lang: "en", ref: "instagram.com", w: 390, meta: { handle: "flexure-7" } });
  const s = JSON.stringify(b);
  assert.ok(!/Ana|713|ANA/.test(s));
});

test("buildBody: tipo desconocido ⇒ null; sin ref ni meta no aparecen", () => {
  assert.equal(buildBody("lead", {}, {}), null);
  assert.equal(buildBody("cta", {}, {}), null);
  const b = buildBody("pageview", {}, { pathname: "/", lang: "12" });
  assert.deepEqual(b, { site: "store", type: "pageview", path: "/", lang: "es" });
});

test("tipos de la tienda = los del contrato S2", () => {
  assert.deepEqual(Object.keys(STORE_TYPES).sort(), ["add_to_cart", "affiliate_signup_view", "checkout_start", "pageview", "product_view", "search"]);
});

test("shouldTrack: nada en /admin*, portales, localhost ni con No rastrear", () => {
  const ok = { pathname: "/catalogo", hostname: "rubilens.com", nav: {}, win: {} };
  assert.equal(shouldTrack(ok), true);
  for (const p of ["/admin", "/admin/x", "/admin_stores", "/vendedor", "/promotor", "/dev/medios"]) assert.equal(shouldTrack({ ...ok, pathname: p }), false, p);
  assert.equal(shouldTrack({ ...ok, pathname: "/administracion-publica" }), true, "solo el prefijo exacto /admin");
  assert.equal(shouldTrack({ ...ok, hostname: "localhost" }), false);
  assert.equal(shouldTrack({ ...ok, hostname: "127.0.0.1" }), false);
  assert.equal(shouldTrack({ ...ok, hostname: "localhost", dev: true }), true);
  assert.equal(shouldTrack({ ...ok, nav: { doNotTrack: "1" } }), false);
  assert.equal(shouldTrack({ ...ok, win: { doNotTrack: "1" } }), false);
  assert.equal(shouldTrack({ ...ok, nav: { globalPrivacyControl: true } }), false);
  assert.equal(shouldTrack({ ...ok, nav: { doNotTrack: "0" } }), true);
  assert.equal(shouldTrack(undefined), true, "sin datos de entorno no inventa bloqueos");
});

test("doNotTrack: valores", () => {
  assert.equal(doNotTrack({ doNotTrack: "1" }, {}), true);
  assert.equal(doNotTrack({ doNotTrack: "yes" }, {}), true);
  assert.equal(doNotTrack({ doNotTrack: "0" }, {}), false);
  assert.equal(doNotTrack({}, {}), false);
});

test("track: sin ventana (node) no lanza y devuelve false", () => {
  assert.equal(track("pageview"), false);
  assert.equal(track("loquesea", { a: 1 }), false);
});
