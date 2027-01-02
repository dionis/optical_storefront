// F26 · pruebas de las funciones puras del catálogo de garantías: forma de F26 y de F24, incluidas, ofertas, documento, borrador y reparto.
import test from "node:test";
import assert from "node:assert/strict";
import {
  LEGACY_ID, WARRANTY_TEXT_MAX, apiWarranty, catalogFromContext, chosenIn, docLineWarranties, docWarrantyEntries, docWarrantyNotes,
  includedFor, offersFor, quotedWarranties, splitQuote, toggleWarranty, warrantyDraftBody, warrantyDraftOf, warrantyDraftProblems,
} from "./pos/warranty.js";

const N = (es, en = es) => ({ es, en });
const CATALOG = [
  { id: "maker", applies_to: "catalog_frame", included: true, name: N("Garantía del fabricante"), price_cents: 0, months: 6, is_active: true, establishment_ids: null },
  { id: "frame", applies_to: "frame", name: N("Garantía de montura"), price_cents: 3000, months: 12, is_active: true, establishment_ids: null },
  { id: "ar", applies_to: "ar", name: N("Garantía AR"), price_cents: 2500, months: 12, is_active: true, establishment_ids: ["s1"] },
  { id: "lens", applies_to: "lenses", name: N("Garantía de lentes"), price_cents: 1500, months: 6, is_active: true, establishment_ids: null },
  { id: "off", applies_to: "frame", name: N("Oculta"), price_cents: 100, months: 1, is_active: false, establishment_ids: null },
];
const line = { kind: "frame", selection: { design_code: "sv", ar_code: "ar-blue" } };

test("catálogo de la tienda: solo activas y de esa tienda; con el servidor de F24, su único ajuste como una entrada", () => {
  assert.deepEqual(catalogFromContext({ warranties: CATALOG }, "s1").map((w) => w.id), ["maker", "frame", "ar", "lens"]);
  assert.deepEqual(catalogFromContext({ warranties: CATALOG }, "s2").map((w) => w.id), ["maker", "frame", "lens"]);
  const old = catalogFromContext({ frame_warranty: { price_cents: 3000, months: 12 } }, "s1");
  assert.deepEqual([old.length, old[0].id, old[0].price_cents], [1, LEGACY_ID, 3000]);
  assert.deepEqual(catalogFromContext({ frame_warranty: { enabled: false } }), []);
  assert.deepEqual(catalogFromContext({}), []);
});
test("ofertas: las incluidas no se ofrecen; la del fabricante solo en montura del catálogo", () => {
  const list = catalogFromContext({ warranties: CATALOG }, "s1");
  assert.deepEqual(offersFor(list, line, "frame").map((w) => w.id), ["frame"]);
  assert.deepEqual(offersFor(list, line, "ar").map((w) => w.id), ["ar"]);
  assert.deepEqual(includedFor(list, line).map((w) => w.id), ["maker"]);
  assert.deepEqual(includedFor(list, { kind: "store_frame" }), []);
  assert.deepEqual(includedFor(list, { kind: "own_frame" }), []);
  assert.deepEqual(offersFor(list, { kind: "own_frame", selection: line.selection }, "lenses").map((w) => w.id), ["lens"]);
  assert.deepEqual(offersFor(list, { kind: "frame", selection: { design_code: "frame-only" } }, "lenses"), []);
});
test("lo que se manda: warranty_ids de las elegidas que siguen valiendo; con F24, warranty: true", () => {
  const list = catalogFromContext({ warranties: CATALOG }, "s1");
  let l = toggleWarranty(toggleWarranty(toggleWarranty(line, "lens", true), "frame", true), "maker", true);
  assert.deepEqual(apiWarranty(list, l), { warranty_ids: ["frame", "lens"] });
  l = { ...l, selection: { design_code: "frame-only" } };
  assert.deepEqual(chosenIn(list, l).map((w) => w.id), ["frame"]);
  assert.deepEqual(apiWarranty(list, { kind: "frame" }), {});
  const old = catalogFromContext({ frame_warranty: { price_cents: 3000 } });
  assert.deepEqual(apiWarranty(old, toggleWarranty({ kind: "frame" }, LEGACY_ID, true)), { warranty: true });
});
test("documento: la forma de F26 y la de F24 salen iguales", () => {
  const f26 = { warranties: [{ applies_to: "frame", name: N("Garantía de montura", "Frame warranty"), months: 12, price: 30, tax: 0, expires_on: "2027-12-20" }] };
  const f24 = { warranty: { months: 12, price: 30, tax: 0, expires_on: "2027-12-20" } };
  assert.deepEqual(docLineWarranties(f24), docLineWarranties(f26));
  assert.deepEqual(docLineWarranties({}), []);
  assert.deepEqual(docLineWarranties({ warranties: [] }), []);
  assert.equal(docWarrantyNotes({ warranty_text: N("a") })[0].text.es, "a");
  assert.deepEqual(docWarrantyNotes({}), []);
});
test("documento: la misma garantía en dos líneas se junta y suma; las incluidas van primero; cada nota con su garantía", () => {
  const w = (name, price, included = false) => ({ applies_to: "frame", name: N(name), months: 12, price, expires_on: "2027-01-01", included });
  const lines = [{ warranties: [w("Paga", 30), w("Fábrica", 0, true)] }, { warranties: [w("Paga", 30)] }];
  const out = docWarrantyEntries(lines, [{ name: N("Paga"), text: N("letra paga") }, { name: N("Fábrica"), text: N("letra fábrica") }]);
  assert.deepEqual(out.map((e) => [e.name.es, e.price, e.count, e.note.es]), [["Fábrica", 0, 1, "letra fábrica"], ["Paga", 60, 2, "letra paga"]]);
});
test("reparto de la cotización: 0, 1, 2 y 3 garantías, con y sin impuesto, cierran al centavo; las incluidas no hacen renglón", () => {
  const items = [["maker", 0], ["frame", 3000], ["ar", 2500], ["lens", 1999]].map(([id, cents]) => ({ id, price_cents: cents, months: 12, name: N(id), included: id === "maker" }));
  for (const taxed of [false, true]) {
    for (let n = 0; n <= 3; n++) {
      const chosen = [items[0], ...items.slice(1, 1 + n)].map((x) => ({ ...x, tax_cents: taxed ? Math.round(x.price_cents * 0.07) : 0 }));
      const price = chosen.reduce((s, x) => s + x.price_cents, 0);
      const tax = chosen.reduce((s, x) => s + x.tax_cents, 0);
      const q = { list_cents: 28500 + price, warranty_cents: price, lines: [{ list: (28500 + price) / 100, unit_price: (28500 + price + tax) / 100, tax_amount: tax / 100, warranties: chosen }] };
      const s = splitQuote(q);
      assert.equal(s.lines[0].listCents, 28500);
      assert.equal(s.lines[0].totalCents, 28500);
      assert.equal(s.lines[0].taxAmountCents, 0);
      assert.equal(s.listWithoutCents, 28500);
      assert.equal(s.rows.length, n);
      assert.equal(s.rows.reduce((a, r) => a + r.cents, 0), price);
    }
  }
  assert.equal(quotedWarranties({ warranty: { months: 12, price_cents: 3000, tax_cents: 0 } })[0].id, LEGACY_ID);
});
test("borrador: nombre y texto en los dos idiomas, 240 caracteres, sin activar a $0; una incluida va a $0", () => {
  const ok = { ...warrantyDraftOf(null), name_es: "A", name_en: "B", price: "30", es: "t", en: "t" };
  assert.deepEqual(warrantyDraftProblems(ok), {});
  assert.deepEqual(warrantyDraftBody(ok), { name: N("A", "B"), applies_to: "frame", included: false, price_cents: 3000, months: 12, taxable: false, text: N("t"), establishment_ids: null, is_active: true });
  assert.equal(warrantyDraftProblems({ ...ok, price: "0" }).price, "adm.err.pos.warranty_price_required");
  assert.deepEqual(warrantyDraftProblems({ ...ok, price: "0", is_active: false }), {});
  assert.ok(warrantyDraftProblems({ ...ok, price: "1000.01" }).price);
  assert.ok(warrantyDraftProblems({ ...ok, es: "x".repeat(WARRANTY_TEXT_MAX + 1) }).es);
  assert.deepEqual(warrantyDraftProblems({ ...ok, es: "x".repeat(WARRANTY_TEXT_MAX) }), {});
  assert.ok(warrantyDraftProblems({ ...ok, months: "61" }).months);
  assert.ok(warrantyDraftProblems({ ...ok, all_stores: false, establishment_ids: [] }).stores);
  assert.ok(warrantyDraftProblems({ ...ok, applies_to: "catalog_frame" }).applies_to);
  const inc = { ...ok, included: true, price: "", applies_to: "catalog_frame" };
  assert.deepEqual(warrantyDraftProblems(inc), {});
  assert.equal(warrantyDraftBody(inc).price_cents, 0);
});

// ── F26 · P4: la marca de tienda de lo que se imprime ──
const { marksFor, setStoreDirectory, storeMarkHtml, hasStoreMark } = await import("./print/storeMark.js");

test("marca de tienda: una → franja; varias → tira con el color, código y nombre de cada una", () => {
  setStoreDirectory([{ id: "a", code: "A1", name: "Uno", color: "#1b7f4c" }, { id: "b", code: "B2", name: "Dos <x>", color: "#C2185B" }], { id: "w", code: "W", name: "Web", color: "#0E5AD0" });
  assert.equal(marksFor("a").length, 1);
  assert.match(storeMarkHtml(marksFor("a")), /data-store-band="#1B7F4C"/);
  const strip = storeMarkHtml(marksFor("all"));
  assert.match(strip, /data-store-strip="2"/);
  assert.match(strip, /data-store-chip="#1B7F4C"/);
  assert.match(strip, /data-store-chip="#C2185B"/);
  assert.match(strip, /Dos &lt;x&gt;/);
  assert.ok(hasStoreMark(strip) && !hasStoreMark("<p>x</p>"));
  assert.equal(marksFor("web")[0].code, "W");
  assert.equal(marksFor(false).length, 0);
  assert.equal(marksFor(undefined).length, 2); // sin filtro en el navegador = todas
  assert.equal(marksFor({ id: "b", code: "B2", name: "Dos" })[0].color, "#C2185B"); // sin color propio, el del directorio
  setStoreDirectory([]);
  assert.equal(storeMarkHtml(marksFor("all")), "");
});
