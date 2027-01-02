// F27 · lo que manda el panel al corregir los artículos de una venta (pos/correction.js).
import test from "node:test";
import assert from "node:assert/strict";
import { applyBody, blocker, centsOf, costOnly, humanizeChange, initLine, linesBody, moneyMessage, repricedWarranties } from "./pos/correction.js";

const view = (extra = {}) => ({ line_item_id: "li_1", kind: "store_frame", variant_id: null, title: "Ray-Ban RB2140", frame_list: 180, design_code: "sv", material_code: "cr39", photo_code: null, ar_code: null, finish: "stock",
  warranties: [{ id: "w_frame", price: 30, included: false }, { id: "w_maker", price: 0, included: true }], ...extra });
const start = () => [initLine(view(), { frame: { brand: "Ray-Ban", model: "RB2140" } }, 7000)];
const edit = (patch) => [{ ...start()[0], ...patch }];

test("lo vendido queda precargado y sin cambios no se manda nada", () => {
  const [l] = start();
  assert.equal(l.price, "180");
  assert.equal(l.cost, "70");
  assert.deepEqual(l.warranty_ids, ["w_frame"]);
  assert.deepEqual(linesBody(start(), start()), []);
  assert.deepEqual(linesBody(start(), edit({ price: "180.00", cost: "70.0" })), []);
});

test("solo costo: centavos, motivo cost_fix y sin nota ni confirmación", () => {
  const lines = linesBody(start(), edit({ cost: "82.5" }));
  assert.deepEqual(lines, [{ line_item_id: "li_1", frame_cost_cents: 8250 }]);
  assert.equal(costOnly(lines), true);
  const preview = { expected_total_cents: 23000, requires_ack: false };
  assert.equal(blocker({ lines, preview, reason: "", note: "" }), null);
  assert.deepEqual(applyBody({ lines, preview, reason: "other", note: "x", ack: true }), { lines, reason: "cost_fix", expected_total_cents: 23000 });
});

test("precio 0 vale al corregir; antirreflejo y garantías van solo si cambian; la selección va entera", () => {
  assert.equal(linesBody(start(), edit({ price: "0" }))[0].frame_price_cents, 0);
  const l = start()[0];
  const [out] = linesBody(start(), [{ ...l, selection: { ...l.selection, ar_code: "ar1" }, warranty_ids: [] }]);
  assert.deepEqual(out.selection, { design_code: "sv", material_code: "cr39", photo_code: null, ar_code: "ar1", finish: "stock" });
  assert.deepEqual(out.warranty_ids, []);
  assert.equal(out.frame_price_cents, undefined);
});

test("cambiar de montura manda la nueva entera; los datos de la escrita a mano, solo lo que cambió", () => {
  const [frame] = linesBody(start(), edit({ replaced: true, kind: "frame", variant_id: "var_9" }));
  assert.equal(frame.kind, "frame");
  assert.equal(frame.variant_id, "var_9");
  assert.ok(frame.selection);
  const [own] = linesBody(start(), edit({ replaced: true, kind: "own_frame", specs: { brand: "Oakley", model: "", color: "negro" }, description: " usada ", photo: "data:x" }));
  assert.deepEqual(own.own_frame, { brand: "Oakley", color: "negro" });
  assert.equal(own.description, "usada");
  assert.equal(own.photo, "data:x");
  assert.deepEqual(linesBody(start(), edit({ specs: { ...start()[0].specs, color: "carey" } }))[0].store_frame, { color: "carey" });
});

test("motivo, nota, laboratorio y aprobación bloquean el guardado", () => {
  const lines = [{ line_item_id: "li_1", frame_price_cents: 100 }];
  const preview = { expected_total_cents: 100, requires_ack: true, needs_approval: true };
  const b = (x) => blocker({ lines, preview, reason: "", note: "", ack: false, approved: false, ...x });
  assert.equal(b({}), "reason");
  assert.equal(b({ reason: "other", note: "abc" }), "note");
  assert.equal(b({ reason: "entry_mistake" }), "ack");
  assert.equal(b({ reason: "entry_mistake", ack: true }), "approval");
  assert.equal(b({ reason: "entry_mistake", ack: true, approved: true }), null);
  assert.equal(blocker({ lines: [], preview, reason: "", note: "" }), "nothing");
  assert.deepEqual(applyBody({ lines, preview, reason: "other", note: " cambio ", ack: true, approvalId: "ap1" }), { lines, reason: "other", note: "cambio", expected_total_cents: 100, ack_in_lab: true, approval_id: "ap1" });
});

test("el mensaje de la diferencia y la garantía recotizada", () => {
  const p = (total, balance) => moneyMessage({ diff: { total }, after: { totals: { balance } } }).key;
  assert.equal(p(20, 20), "pays");
  assert.equal(p(-50, -10), "credit");
  assert.equal(p(-50, 10), "less");
  assert.equal(p(0, 0), "same");
  const r = repricedWarranties({ before: { lines: [{ line_item_id: "a", warranties: [{ id: "w", price: 30 }] }] }, after: { lines: [{ line_item_id: "a", changed: true, warranties: [{ id: "w", name: { es: "G" }, price: 35 }] }] } });
  assert.deepEqual(r, [{ name: { es: "G" }, before: 30, after: 35 }]);
  assert.equal(centsOf(""), null);
  assert.equal(centsOf("$1,200.10"), 120010);
});

test("los códigos de la lista se enseñan con su nombre", () => {
  const cat = { DESIGNS: [{ id: "sv", label: { es: "Visión sencilla", en: "Single vision" } }], AR: { sv: [{ id: "ar-x", label: { es: "AR X", en: "AR X" } }] } };
  assert.equal(humanizeChange("Antirreflejo: ninguno → ar-x", cat, "es"), "Antirreflejo: ninguno → AR X");
  assert.equal(humanizeChange("Lenses: solo montura / frame only → sv", cat, "en"), "Lenses: frame only → Single vision");
  assert.equal(humanizeChange("Frame: A → B", cat, "en"), "Frame: A → B");
});

test("los códigos de la lista se enseñan con su nombre", () => {
  const cat = { DESIGNS: [{ id: "sv", label: { es: "Visión sencilla", en: "Single vision" } }], AR: { sv: [{ id: "ar-x", label: { es: "AR X", en: "AR X" } }] } };
  assert.equal(humanizeChange("Antirreflejo: ninguno → ar-x", cat, "es"), "Antirreflejo: ninguno → AR X");
  assert.equal(humanizeChange("Lenses: solo montura / frame only → sv", cat, "en"), "Lenses: frame only → Single vision");
  assert.equal(humanizeChange("Frame: A → B", cat, "en"), "Frame: A → B");
});
