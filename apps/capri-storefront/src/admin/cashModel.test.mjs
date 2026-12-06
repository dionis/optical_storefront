// Pruebas de cashModel.js (F5). Se corren con:  node --test src/admin/cashModel.test.mjs
// ── Mapa del módulo (FD · 6-dic-2026) ──
// Usa: cashModel.js, ui/dates.js
import { test } from "node:test";
import assert from "node:assert/strict";
import { closeFigures, depositState, hasFigure, lastMonths, orDash, staleOpenSessions, toCents } from "./cashModel.js";
import { setStoreTimeZone } from "./ui/dates.js";

setStoreTimeZone("America/Chicago");
const NOW = Date.parse("2026-12-05T18:00:00Z"); // 5-dic-2026, mediodía en Chicago

test("0 real no es «sin dato»", () => {
  assert.equal(hasFigure(0), true);
  assert.equal(hasFigure("0"), true);
  for (const v of [null, undefined, "", NaN]) assert.equal(hasFigure(v), false);
  const f = (v) => `$${v.toFixed(2)}`;
  assert.equal(orDash(0, f), "$0.00");
  assert.equal(orDash(null, f), "—");
  assert.equal(orDash(undefined, f), "—");
});

test("las cajas abiertas de días anteriores salen arriba, la más vieja primero; la de hoy no es aviso", () => {
  const S = (id, opened_at, extra = {}) => ({ id, opened_at, closed_at: null, status: "open", ...extra });
  const list = [
    S("hoy", "2026-12-05T14:00:00Z"),
    S("ayer", "2026-12-04T15:00:00Z"),
    S("nov20", "2026-11-20T15:00:00Z"),
    S("nov03", "2026-11-03T15:00:00Z"),
    S("cerrada", "2026-11-01T15:00:00Z", { closed_at: "2026-11-01T23:00:00Z", status: "closed" }),
    S("pendiente", "2026-11-02T15:00:00Z", { closed_at: "2026-11-02T23:00:00Z", status: "pending_approval" }),
  ];
  const r = staleOpenSessions(list, NOW);
  assert.deepEqual(r.map((x) => x.session.id), ["nov03", "nov20", "ayer"]);
  assert.deepEqual(r.map((x) => x.days), [32, 15, 1]);
  assert.deepEqual(staleOpenSessions([], NOW), []);
  assert.deepEqual(staleOpenSessions(null, NOW), []);
});

test("el día se cuenta en la tienda: abierta a las 11 pm de Chicago sigue siendo «ayer», no «hoy»", () => {
  const s = { id: "x", opened_at: "2026-12-05T05:30:00Z", closed_at: null, status: "open" }; // 4-dic 11:30 pm Chicago
  assert.equal(staleOpenSessions([s], NOW)[0].days, 1);
});

test("cierre: esperado, contado y diferencia en centavos (sin flotantes)", () => {
  assert.deepEqual(closeFigures(100.1, 100.1), { expected: 100.1, counted: 100.1, diff: 0, tone: "ok" });
  assert.deepEqual(closeFigures(0.3, 0.1 + 0.2), { expected: 0.3, counted: 0.3, diff: 0, tone: "ok" });
  assert.deepEqual(closeFigures(250, 245.5), { expected: 250, counted: 245.5, diff: -4.5, tone: "short" });
  assert.deepEqual(closeFigures(250, 251), { expected: 250, counted: 251, diff: 1, tone: "over" });
  // Sin contar no hay diferencia (null, no 0); contar $0 sí es contar.
  assert.deepEqual(closeFigures(250, null), { expected: 250, counted: null, diff: null, tone: "" });
  assert.deepEqual(closeFigures(0, 0), { expected: 0, counted: 0, diff: 0, tone: "ok" });
  assert.equal(closeFigures(80, 0).diff, -80);
  assert.equal(toCents(19.99), 1999);
});

test("estado del depósito", () => {
  assert.equal(depositState(50000, 0), "none");
  assert.equal(depositState(50000, 20000), "partial");
  assert.equal(depositState(50000, 50000), "done");
  assert.equal(depositState(50000, 50001), "over");
  assert.equal(depositState(0, 0), "done", "nada que depositar");
  assert.equal(depositState(null, null), "done");
});

test("los últimos meses, del actual hacia atrás, cruzando de año", () => {
  assert.deepEqual(lastMonths(3, NOW), ["2026-12", "2026-11", "2026-10"]);
  assert.deepEqual(lastMonths(3, Date.parse("2026-01-15T12:00:00Z")), ["2026-01", "2025-12", "2025-11"]);
  assert.equal(lastMonths(12, NOW).length, 12);
});
