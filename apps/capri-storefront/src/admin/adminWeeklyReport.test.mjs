// F20 · funciones puras de la pantalla «Reporte semanal». Uso: node --test src/admin/adminWeeklyReport.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { currentWeekStart, previousWeekStart, cleanRecipients, recipientProblem, readFigure, platformState, missingBlocks, branchRows, branchCount, siteName, weeklyPdfPath, FIGURES, MAX_RECIPIENTS } from "./adminWeeklyReport.js";

const at = (iso) => Date.parse(iso);
test("semana de Texas: el lunes que contiene el instante", () => {
  assert.equal(currentWeekStart(at("2026-12-10T18:00:00-06:00")), "2026-12-07"); // jueves
  assert.equal(currentWeekStart(at("2026-12-07T00:30:00-06:00")), "2026-12-07"); // lunes recién empezado en Texas
  assert.equal(currentWeekStart(at("2026-12-07T05:30:00Z")), "2026-11-30");      // domingo 23:30 en Texas: aún la semana anterior
  assert.equal(currentWeekStart(at("2026-12-13T23:59:00-06:00")), "2026-12-07"); // domingo
  assert.equal(previousWeekStart(at("2026-12-10T18:00:00-06:00")), "2026-11-30");
});
test("destinatarios: limpia, sin repetidos, valida", () => {
  assert.deepEqual(cleanRecipients([{ email: " A@B.com ", internal: 1 }, { email: "a@b.com" }, { email: "" }]), [{ email: "a@b.com", internal: true }]);
  assert.equal(recipientProblem([], "x"), "adm.f20.err.email");
  assert.equal(recipientProblem([{ email: "a@b.co" }], "A@B.co"), "adm.f20.err.dup");
  assert.equal(recipientProblem(Array.from({ length: MAX_RECIPIENTS }, (_, i) => ({ email: `u${i}@b.co` })), "z@b.co"), "adm.f20.err.max");
  assert.equal(recipientProblem([], "z@b.co"), null);
});
const blk = (data, extra = {}) => ({ available: true, coverage: { complete: true }, data, ...extra });
test("cifras: sin dato ⇒ null (nunca 0); el cero real se respeta; bloque apagado ⇒ null", () => {
  const def = FIGURES.store[0]; // visits.visitors
  assert.equal(readFigure({ visits: blk({ visitors: 0 }) }, def), 0);
  assert.equal(readFigure({ visits: blk({}) }, def), null);
  assert.equal(readFigure({ visits: blk({ visitors: "12" }) }, def), null);
  assert.equal(readFigure({ visits: { available: false, reason: "x", data: null } }, def), null);
  assert.equal(readFigure(undefined, def), null);
  assert.equal(readFigure({ availability: blk({ outages: [1, 2] }) }, FIGURES.security[1]), 2);
  assert.equal(readFigure({ availability: blk({}) }, FIGURES.security[1]), null);
});
test("estado de plataforma y bloques sin datos", () => {
  const off = { visits: { available: false, reason: "sin_fuente" }, sales: { available: false } };
  assert.equal(platformState(off), "off");
  assert.deepEqual(missingBlocks(off), [{ block: "visits", reason: "sin_fuente" }, { block: "sales", reason: "" }]);
  assert.equal(platformState({ visits: blk({}), sales: off.sales }), "ok");
  assert.equal(platformState(null), "missing");
});
test("nombres: salen del modelo; sin modelo no se inventan", () => {
  const r = { sites: [{ key: "store", label: "Norte Lentes" }, { key: "landing", label: "v.example" }] };
  assert.equal(siteName(r, "store"), "Norte Lentes");
  assert.equal(siteName(r, "landing"), "v.example");
  assert.equal(siteName(r, "panel"), null);
  assert.equal(siteName({}, "store"), null);
});
test("sucursales: nombres y conteos de rows", () => {
  const landing = { actions: blk({ rows: [{ branch: "sur", name: "Sucursal Sur", by_kind: { call: 3 }, total: 3 }, { branch: "oeste", by_kind: {}, total: 0 }] }), leads: { available: false } };
  assert.deepEqual(branchRows(landing), [{ id: "sur", name: "Sucursal Sur" }, { id: "oeste", name: "oeste" }]);
  assert.equal(branchCount(landing.actions, "sur", "call"), 3);
  assert.equal(branchCount(landing.actions, "sur", "map"), undefined ?? 0);
  assert.equal(branchCount(landing.leads, "sur", "booking"), null);
});
test("ruta del PDF", () => {
  assert.equal(weeklyPdfPath({ week: "2026-11-30", audience: "internal" }), "/admin/reports/weekly/pdf?week=2026-11-30&audience=internal");
  assert.equal(weeklyPdfPath({ week: "2026-11-30" }), "/admin/reports/weekly/pdf?week=2026-11-30&audience=client");
});
