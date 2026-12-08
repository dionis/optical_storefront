// Pruebas de adminF8.js (funciones puras de F8). Ejecutar:  node --test src/admin/adminF8.test.mjs
// ── Mapa del módulo (FD · 6-dic-2026) ──
// Usa: adminF8.js
import test from "node:test";
import assert from "node:assert/strict";
import { SYNC_STATUSES, ALERT_SEVERITY, LOGBOOK_LEGACY, alertSeverity, diffRows, humanizeCode, logbookView, normSyncStatus, showValue, sortRules, syncPhaseLabel, syncReasonLabel, syncStatusLabel, syncStatusTone, tOr } from "./adminF8.js";

// `t` de prueba: devuelve la clave cuando no existe (como el diccionario real).
const DICT = { "adm.sync.status.succeeded": "Completada", "adm.sync.status.failed": "Fallida", "adm.sync.reason.crashed": "Se interrumpió" };
const t = (k) => DICT[k] ?? k;

test("humanizeCode vuelve frase un código", () => {
  assert.equal(humanizeCode("worker_lost"), "Worker lost");
  assert.equal(humanizeCode("in-progress"), "In progress");
  assert.equal(humanizeCode(""), "—");
  assert.equal(humanizeCode(null), "—");
});
test("tOr nunca deja la clave a la vista", () => {
  assert.equal(tOr(t, "adm.sync.status.failed", "x"), "Fallida");
  assert.equal(tOr(t, "adm.nope", "respaldo"), "respaldo");
});
test("los seis estados del servidor se reconocen y 'done' es una sinónimo de completada", () => {
  for (const s of SYNC_STATUSES) assert.equal(normSyncStatus(s), s);
  assert.equal(normSyncStatus("done"), "succeeded");
  assert.equal(normSyncStatus("CANCELLED"), "canceled");
  assert.equal(normSyncStatus("weird"), null);
});
test("etiqueta de estado: conocido, sinónimo y desconocido (sin clave cruda)", () => {
  assert.equal(syncStatusLabel(t, "failed"), "Fallida");
  assert.equal(syncStatusLabel(t, "done"), "Completada");
  assert.equal(syncStatusLabel(t, "paused_by_worker"), "Paused by worker");
  assert.ok(!/adm\./.test(syncStatusLabel(t, "algo_nuevo")));
  assert.equal(syncStatusLabel(t, undefined), "—");
});
test("tono del estado", () => {
  assert.equal(syncStatusTone("succeeded"), "ok");
  assert.equal(syncStatusTone("done"), "ok");
  assert.equal(syncStatusTone("partial"), "warn");
  assert.equal(syncStatusTone("failed"), "bad");
  assert.equal(syncStatusTone("???"), "neutral");
});
test("motivo y fase con respaldo", () => {
  assert.equal(syncReasonLabel(t, "crashed"), "Se interrumpió");
  assert.equal(syncReasonLabel(t, "disk_full"), "Disk full");
  assert.equal(syncReasonLabel(t, null), "");
  assert.equal(syncPhaseLabel(t, "warming_up"), "Warming up");
});
test("severidad de alertas: eventos conocidos y desconocido", () => {
  assert.equal(alertSeverity("sale.void_requested"), "high");
  assert.equal(alertSeverity("digest"), "low");
  assert.equal(alertSeverity("evento.nuevo"), "low");
  assert.ok(Object.values(ALERT_SEVERITY).every((v) => ["high", "medium", "low"].includes(v)));
});
test("sortRules: activas primero, luego severidad, luego nombre; no muta", () => {
  const rules = [
    { id: 1, name: "B resumen", event: "digest", is_active: true },
    { id: 2, name: "A inactiva alta", event: "cash.diff", is_active: false },
    { id: 3, name: "C anulación", event: "sale.void_requested", is_active: true },
    { id: 4, name: "A descuento", event: "discount.applied", is_active: true },
  ];
  const copy = JSON.stringify(rules);
  assert.deepEqual(sortRules(rules).map((r) => r.id), [3, 4, 1, 2]);
  assert.equal(JSON.stringify(rules), copy);
  assert.deepEqual(sortRules(null), []);
});
test("pestañas antiguas de la bitácora", () => {
  assert.equal(LOGBOOK_LEGACY.audit, "changes");
  assert.equal(LOGBOOK_LEGACY.oplog, "ops");
  assert.equal(logbookView("ops"), "ops");
  assert.equal(logbookView("otra"), "changes");
  assert.equal(logbookView(undefined), "changes");
});
test("showValue", () => {
  assert.equal(showValue(null), "—");
  assert.equal(showValue(undefined), "—");
  assert.equal(showValue(0), "0");
  assert.equal(showValue(false), "false");
  assert.equal(showValue({ a: 1 }), '{"a":1}');
});
test("diffRows: cambiados primero, uniones y nulos", () => {
  const rows = diffRows({ role: "supervisor", name: "Ana" }, { role: "manager", name: "Ana", extra: 1 });
  assert.deepEqual(rows.map((r) => [r.key, r.changed]), [["role", true], ["extra", true], ["name", false]]);
  assert.equal(rows[0].before, "supervisor");
  assert.equal(rows[0].after, "manager");
  assert.deepEqual(diffRows(null, { a: 1 }).map((r) => r.key), ["a"]);
  assert.deepEqual(diffRows(null, null), []);
  assert.equal(diffRows({ x: { a: 1 } }, { x: { a: 1 } })[0].changed, false);
});
