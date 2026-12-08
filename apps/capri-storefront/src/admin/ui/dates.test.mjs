// Pruebas de ui/dates.js. Se corren con:  node --test src/admin/ui/dates.test.mjs
// Cubren los LÍMITES que movían ventas de día: 18:59/19:00/23:59 en Texas, cambio
// de mes y de año, años bisiestos y los dos cambios de horario de 2026.
// Texas (America/Chicago) va a UTC−6 en invierno (CST) y UTC−5 en verano (CDT):
// la medianoche UTC cae a las 18:00 de invierno y a las 19:00 de verano.
// ── Mapa del módulo (FD · 6-dic-2026) ──
// Usa: ui/dates.js
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  DEFAULT_STORE_TZ, getStoreTimeZone, setStoreTimeZone, isYmd, ymdIn, todayYmd, addDaysYmd, daysAgoYmd, ymdLocal,
  monthStartYmd, monthEndYmd, addMonthsYmd, diffDaysYmd, eachDayYmd, zonedInstant, dayBoundsIso, lastDaysRange, monthToDateRange,
} from "./dates.js";

/** El `ymd` VIEJO de AdminDashboard / Costs: lo que fallaba. */
const oldUtcYmd = (d) => new Date(d).toISOString().slice(0, 10);

test("la zona por defecto es la del servidor (America/Chicago)", () => {
  assert.equal(DEFAULT_STORE_TZ, "America/Chicago");
  assert.equal(getStoreTimeZone(), "America/Chicago");
});

test("verano (CDT, UTC−5): 18:59 y 19:00 de Texas son del MISMO día", () => {
  assert.equal(ymdIn("2026-07-15T23:59:00Z"), "2026-07-15"); // 18:59 CDT
  assert.equal(ymdIn("2026-07-16T00:00:00Z"), "2026-07-15"); // 19:00 CDT: UTC ya dice 16, la tienda no
  assert.equal(oldUtcYmd("2026-07-16T00:00:00Z"), "2026-07-16", "el ymd UTC viejo sí lo movía");
  assert.equal(ymdIn("2026-07-16T04:59:59Z"), "2026-07-15"); // 23:59:59 CDT
  assert.equal(ymdIn("2026-07-16T05:00:00Z"), "2026-07-16"); // 00:00 CDT del 16
});

test("invierno (CST, UTC−6): el corte con UTC es a las 18:00", () => {
  assert.equal(ymdIn("2026-12-05T23:59:00Z"), "2026-12-05"); // 17:59 CST
  assert.equal(ymdIn("2026-12-06T00:00:00Z"), "2026-12-05"); // 18:00 CST
  assert.equal(ymdIn("2026-12-06T01:00:00Z"), "2026-12-05"); // 19:00 CST
  assert.equal(oldUtcYmd("2026-12-06T01:00:00Z"), "2026-12-06", "UTC lo movía al día siguiente");
  assert.equal(ymdIn("2026-12-06T05:59:59Z"), "2026-12-05"); // 23:59:59 CST
  assert.equal(ymdIn("2026-12-06T06:00:00Z"), "2026-12-06"); // 00:00 CST del 6
});

test("cambio de mes y de año: la venta de las 19:00 del último día no salta de mes", () => {
  assert.equal(ymdIn("2026-12-01T01:00:00Z"), "2026-11-30"); // 19:00 CST del 30-nov
  assert.equal(ymdIn("2026-08-01T00:30:00Z"), "2026-07-31"); // 19:30 CDT del 31-jul
  assert.equal(ymdIn("2027-01-01T02:00:00Z"), "2026-12-31"); // 20:00 CST del 31-dic
  assert.equal(ymdIn("2027-01-01T05:59:59Z"), "2026-12-31");
  assert.equal(ymdIn("2027-01-01T06:00:00Z"), "2027-01-01");
});

test("cambio de horario 2026: 8-mar (adelanta) y 1-nov (atrasa)", () => {
  // 8-mar-2026: a las 2:00 CST pasan a 3:00 CDT. Antes: UTC−6; después: UTC−5.
  assert.equal(ymdIn("2026-03-08T07:59:00Z"), "2026-03-08"); // 1:59 CST
  assert.equal(ymdIn("2026-03-08T08:00:00Z"), "2026-03-08"); // 3:00 CDT
  assert.equal(ymdIn("2026-03-09T00:00:00Z"), "2026-03-08"); // 19:00 CDT del 8
  assert.equal(ymdIn("2026-03-09T05:00:00Z"), "2026-03-09"); // 00:00 CDT del 9
  // 1-nov-2026: a las 2:00 CDT vuelven a 1:00 CST (el día dura 25 h).
  assert.equal(ymdIn("2026-11-01T05:00:00Z"), "2026-11-01"); // 00:00 CDT
  assert.equal(ymdIn("2026-11-02T05:59:59Z"), "2026-11-01"); // 23:59:59 CST
  assert.equal(ymdIn("2026-11-02T06:00:00Z"), "2026-11-02");
});

test("un texto que ya es «YYYY-MM-DD» no se reinterpreta; lo inválido da vacío", () => {
  assert.equal(ymdIn("2026-12-05"), "2026-12-05");
  assert.equal(ymdIn(""), "");
  assert.equal(ymdIn(null), "");
  assert.equal(ymdIn("no es fecha"), "");
  assert.equal(ymdIn(NaN), "");
});

test("acepta Date, milisegundos e ISO con la misma respuesta", () => {
  const iso = "2026-12-06T01:00:00Z";
  assert.equal(ymdIn(new Date(iso)), "2026-12-05");
  assert.equal(ymdIn(Date.parse(iso)), "2026-12-05");
});

test("otra zona: America/New_York corta una hora antes", () => {
  assert.equal(ymdIn("2026-12-06T04:59:00Z", "America/New_York"), "2026-12-05");
  assert.equal(ymdIn("2026-12-06T05:00:00Z", "America/New_York"), "2026-12-06");
  assert.equal(setStoreTimeZone("Zona/Inexistente"), "America/Chicago", "una zona desconocida no cambia nada");
});

test("todayYmd y daysAgoYmd cuentan días de CALENDARIO de la tienda", () => {
  const now = Date.parse("2026-12-06T01:00:00Z"); // 19:00 del 5-dic en Texas
  assert.equal(todayYmd(now), "2026-12-05");
  assert.equal(oldUtcYmd(now), "2026-12-06");
  assert.equal(daysAgoYmd(0, now), "2026-12-05");
  assert.equal(daysAgoYmd(7, now), "2026-11-28");
  assert.equal(daysAgoYmd(30, now), "2026-11-05");
  assert.equal(oldUtcYmd(now - 7 * 864e5), "2026-11-29", "el cálculo viejo se corría un día");
});

test("daysAgoYmd cruza el cambio de horario sin perder ni repetir un día", () => {
  const now = Date.parse("2026-03-10T15:00:00Z"); // 10:00 CDT del 10-mar
  assert.equal(daysAgoYmd(2, now), "2026-03-08");
  assert.equal(daysAgoYmd(3, now), "2026-03-07");
  const nov = Date.parse("2026-11-02T18:00:00Z"); // 12:00 CST del 2-nov
  assert.equal(daysAgoYmd(1, nov), "2026-11-01");
  assert.equal(daysAgoYmd(2, nov), "2026-10-31");
});

test("aritmética de días y meses (bisiestos, fin de mes, fin de año)", () => {
  assert.equal(addDaysYmd("2026-12-31", 1), "2027-01-01");
  assert.equal(addDaysYmd("2028-02-28", 1), "2028-02-29");
  assert.equal(addDaysYmd("2027-02-28", 1), "2027-03-01");
  assert.equal(addDaysYmd("2026-03-01", -1), "2026-02-28");
  assert.equal(addDaysYmd("basura", 1), "");
  assert.equal(monthStartYmd("2026-12-05"), "2026-12-01");
  assert.equal(monthEndYmd("2026-12-05"), "2026-12-31");
  assert.equal(monthEndYmd("2028-02-10"), "2028-02-29");
  assert.equal(monthEndYmd("2027-02-10"), "2027-02-28");
  assert.equal(addMonthsYmd("2026-01-31", 1), "2026-02-28");
  assert.equal(addMonthsYmd("2026-03-31", -1), "2026-02-28");
  assert.equal(addMonthsYmd("2026-12-15", 1), "2027-01-15");
  assert.equal(addMonthsYmd("2026-01-15", -1), "2025-12-15");
});

test("isYmd, diffDaysYmd y eachDayYmd", () => {
  assert.ok(isYmd("2028-02-29"));
  assert.ok(!isYmd("2027-02-29"));
  assert.ok(!isYmd("2026-13-01"));
  assert.ok(!isYmd("2026-1-1"));
  assert.equal(diffDaysYmd("2026-03-07", "2026-03-09"), 2, "el cambio de horario no altera la cuenta");
  assert.equal(diffDaysYmd("2026-12-31", "2027-01-01"), 1);
  assert.ok(Number.isNaN(diffDaysYmd("x", "2027-01-01")));
  assert.deepEqual(eachDayYmd("2026-02-27", "2026-03-02"), ["2026-02-27", "2026-02-28", "2026-03-01", "2026-03-02"]);
  assert.deepEqual(eachDayYmd("2026-03-02", "2026-02-27"), []);
  assert.deepEqual(eachDayYmd("2000-01-01", "2026-01-01"), [], "un rango absurdo no cuelga la pantalla");
});

test("ymdLocal usa los campos locales del Date (no UTC)", () => {
  assert.equal(ymdLocal(new Date(2026, 11, 5, 23, 59)), "2026-12-05");
  assert.equal(ymdLocal(new Date(2026, 0, 1, 0, 0)), "2026-01-01");
});

test("zonedInstant y dayBoundsIso: el mismo corte que parseBoardDate del servidor", () => {
  assert.equal(zonedInstant("2026-12-05", "00:00").toISOString(), "2026-12-05T06:00:00.000Z");
  assert.equal(zonedInstant("2026-07-15", "00:00").toISOString(), "2026-07-15T05:00:00.000Z");
  assert.deepEqual(dayBoundsIso("2026-12-05"), { start: "2026-12-05T06:00:00.000Z", end: "2026-12-06T05:59:59.999Z" });
  // Día de 23 h (8-mar-2026): empieza en CST y termina en CDT.
  assert.deepEqual(dayBoundsIso("2026-03-08"), { start: "2026-03-08T06:00:00.000Z", end: "2026-03-09T04:59:59.999Z" });
  // Día de 25 h (1-nov-2026).
  assert.deepEqual(dayBoundsIso("2026-11-01"), { start: "2026-11-01T05:00:00.000Z", end: "2026-11-02T05:59:59.999Z" });
  assert.equal(dayBoundsIso("2026-02-30"), null);
});

test("la venta de las 19:00 cae DENTRO de los límites de su día y no del siguiente", () => {
  const sale = Date.parse("2026-12-06T01:00:00Z"); // 19:00 CST del 5-dic
  const b5 = dayBoundsIso("2026-12-05"), b6 = dayBoundsIso("2026-12-06");
  assert.ok(sale >= Date.parse(b5.start) && sale <= Date.parse(b5.end));
  assert.ok(!(sale >= Date.parse(b6.start)));
});

test("rangos: últimos N días y mes en curso, vistos desde las 19:00", () => {
  const now = Date.parse("2026-12-06T01:00:00Z"); // 5-dic en Texas
  assert.deepEqual(lastDaysRange(1, now), { from: "2026-12-05", to: "2026-12-05" });
  assert.deepEqual(lastDaysRange(7, now), { from: "2026-11-29", to: "2026-12-05" });
  assert.deepEqual(monthToDateRange(now), { from: "2026-12-01", to: "2026-12-05" });
  const nov30 = Date.parse("2026-12-01T01:00:00Z"); // 19:00 del 30-nov
  assert.deepEqual(monthToDateRange(nov30), { from: "2026-11-01", to: "2026-11-30" });
});
