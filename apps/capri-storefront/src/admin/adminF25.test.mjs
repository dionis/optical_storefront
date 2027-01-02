// F25 · pruebas de las funciones puras: fotos preparadas antes de imprimir, aviso de montura del cliente (las garantías, en adminF26.test.mjs).
import test from "node:test";
import assert from "node:assert/strict";
import { preparePhotos, loadPhoto, loadableUrl, docLinesOf, originalOf } from "./print/docPhotos.js";
import { ownNoticeSetting, DEFAULT_OWN_NOTICE, NOTICE_TEXT_MAX } from "./pos/warranty.js";

const DATA = "data:image/jpeg;base64,AAAA";
const deps = (over = {}) => ({ fetchData: async () => DATA, decode: async (u) => u, now: () => Date.now(), ...over });

test("loadableUrl: solo lo que un <img> puede cargar", () => {
  for (const u of ["https://x.test/a.jpg", "data:image/png;base64,AA", "blob:http://x/1", "/img/a.jpg"]) assert.ok(loadableUrl(u), u);
  for (const u of [null, undefined, "", "frames/a.jpg", "undefined/a.jpg", "//otro.test/a.jpg", "javascript:1"]) assert.ok(!loadableUrl(u), String(u));
});
test("loadPhoto: data URL; si el primer intento falla se reintenta una vez; si no hay manera, null", async () => {
  const later = Date.now() + 2000;
  assert.equal(await loadPhoto("https://x.test/a.jpg", later, deps()), DATA);
  let n = 0;
  assert.equal(await loadPhoto("https://x.test/a.jpg", later, deps({ fetchData: async () => { if (++n === 1) throw new Error("x"); return DATA; }, decode: async () => { throw new Error("x"); } })), DATA);
  assert.equal(n, 2);
  let tries = 0;
  assert.equal(await loadPhoto("https://x.test/a.jpg", later, deps({ fetchData: async () => { tries++; throw new Error("404"); }, decode: async () => { throw new Error("404"); } })), null);
  assert.equal(tries, 2);
});
test("loadPhoto: sin CORS se queda la URL ya decodificada", async () => {
  assert.equal(await loadPhoto("https://x.test/a.jpg", Date.now() + 2000, deps({ fetchData: async () => { throw new TypeError("cors"); } })), "https://x.test/a.jpg");
});
test("preparePhotos: respeta el tope, marca la que falla y no toca el documento original", async () => {
  const doc = { lines: [{ image_url: "https://x.test/ok.jpg" }, { image_url: "https://x.test/hang.jpg" }, { image_url: null }] };
  const d = deps({ fetchData: (u) => (u.includes("hang") ? new Promise(() => {}) : Promise.resolve(DATA)), decode: () => new Promise(() => {}) });
  const t0 = Date.now();
  const out = await preparePhotos(doc, { timeoutMs: 150, deps: d });
  assert.ok(Date.now() - t0 < 1000);
  assert.equal(out.lines[0].image_url, DATA);
  assert.deepEqual([out.lines[1].image_url, out.lines[1].photo_failed], [null, true]);
  assert.equal(out.lines[2].image_url, null);
  assert.equal(doc.lines[1].image_url, "https://x.test/hang.jpg");
  assert.equal(docLinesOf({ lines: doc.lines, tickets: [{ line: doc.lines[0] }] }).length, 4);
});
test("aviso de montura del cliente: texto del ajuste, con el de fábrica si falta o es demasiado largo", () => {
  assert.equal(ownNoticeSetting(undefined), null);
  assert.deepEqual(ownNoticeSetting({ text: { es: "A", en: "B" } }).text, { es: "A", en: "B" });
  assert.deepEqual(ownNoticeSetting({ text: { es: " ", en: "x".repeat(NOTICE_TEXT_MAX + 1) } }).text, DEFAULT_OWN_NOTICE);
});
test("aviso de montura: el texto de fábrica cabe en el tope y niega la responsabilidad material en los dos idiomas", () => {
  for (const lg of ["es", "en"]) assert.ok(DEFAULT_OWN_NOTICE[lg].length <= NOTICE_TEXT_MAX);
  assert.match(DEFAULT_OWN_NOTICE.es, /no asume responsabilidad material/);
  assert.match(DEFAULT_OWN_NOTICE.en, /no material liability/);
});
test("si el almacén rechaza la URL redimensionada que manda el servidor, se prueba el objeto original", async () => {
  const sized = "https://x.test/storage/v1/render/image/public/b/a.jpg?width=480&resize=contain";
  assert.equal(originalOf(sized), "https://x.test/storage/v1/object/public/b/a.jpg");
  const only = (u) => (u.includes("/render/") ? Promise.reject(new Error("400")) : Promise.resolve(DATA));
  assert.equal(await loadPhoto(sized, Date.now() + 2000, deps({ fetchData: only, decode: only })), DATA);
});
