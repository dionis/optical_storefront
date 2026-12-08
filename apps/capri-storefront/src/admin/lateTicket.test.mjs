// Pruebas de lateTicket.js (F10). Se corren con:  node --test src/admin/lateTicket.test.mjs
// Fijan la fecha propuesta (último día del mes, o hoy si es el mes actual), el selector de 12 meses, el mes contable al que
// entra la venta y que el estado de la tarjeta de fecha es el mismo que deja «Otra fecha» (entregada sola pasados 30 días).
// ── Mapa del módulo (F10 · 6-dic-2026) ──
// Usa: lateTicket.js, ui/dates.js
import { test } from "node:test";
import assert from "node:assert/strict";
import { bookingOf, isBackdated, lastMonthEnd, lateMonthOptions, lateSoldOn, lateTicketDate, lateTicketNav, longDay, periodMonth, monthName, monthOfYmd, monthOnly } from "./lateTicket.js";
import { ymdIn } from "./ui/dates.js";

test("la fecha propuesta es el último día del mes mostrado (con febrero bisiesto y no bisiesto)", () => {
  assert.deepEqual(lateTicketDate("2026-11", "2026-12-06"), { date: "2026-11-30", late: true });
  assert.deepEqual(lateTicketDate("2026-10", "2026-12-06"), { date: "2026-10-31", late: true });
  assert.deepEqual(lateTicketDate("2028-02", "2028-04-02"), { date: "2028-02-29", late: true });
  assert.deepEqual(lateTicketDate("2027-02", "2027-04-02"), { date: "2027-02-28", late: true });
});

test("si el mes mostrado es el actual (o uno futuro) no hay atraso: hoy y venta normal", () => {
  assert.deepEqual(lateTicketDate("2026-12", "2026-12-06"), { date: "2026-12-06", late: false });
  assert.deepEqual(lateTicketDate("2027-01", "2026-12-06"), { date: "2026-12-06", late: false });
  assert.deepEqual(lateTicketDate("2026-12", "2026-12-31"), { date: "2026-12-31", late: false });
});

test("entradas inválidas no inventan fecha", () => {
  assert.deepEqual(lateTicketDate("", "2026-12-06"), { date: "", late: false });
  assert.deepEqual(lateTicketDate("2026-13", "2026-12-06"), { date: "", late: false });
  assert.deepEqual(lateTicketDate("2026-11", "no"), { date: "", late: false });
});

test("«hoy» es el de Texas, no el de UTC: a las 7:30 pm del 30-nov en Texas todavía es noviembre", () => {
  const today = ymdIn("2026-12-01T01:30:00Z"); // 19:30 CST del 30 de noviembre
  assert.equal(today, "2026-11-30");
  assert.deepEqual(lateTicketDate("2026-11", today), { date: "2026-11-30", late: false });
  assert.deepEqual(lateTicketDate("2026-10", today), { date: "2026-10-31", late: true });
});

test("selector rápido: 12 meses desde el actual hacia atrás, cada uno con su último día (hoy el actual)", () => {
  const o = lateMonthOptions("2026-12-06");
  assert.equal(o.length, 12);
  assert.deepEqual(o[0], { ym: "2026-12", date: "2026-12-06", current: true });
  assert.deepEqual(o[1], { ym: "2026-11", date: "2026-11-30", current: false });
  assert.deepEqual(o[2], { ym: "2026-10", date: "2026-10-31", current: false });
  assert.deepEqual(o[11], { ym: "2026-01", date: "2026-01-31", current: false });
  assert.equal(lateMonthOptions("2026-02-03")[2].ym, "2025-12"); // cruza el año
  assert.deepEqual(lateMonthOptions("x"), []);
});

test("«Mes pasado» es el último día del mes anterior (también el 1 de enero)", () => {
  assert.equal(lastMonthEnd("2026-12-06"), "2026-11-30");
  assert.equal(lastMonthEnd("2027-01-01"), "2026-12-31");
  assert.equal(lastMonthEnd("2028-03-31"), "2028-02-29");
});

test("el estado de la tarjeta de fecha: abierta, sin hora ni nota, dinero ese día, entregada solo si pasaron más de 30 días", () => {
  assert.deepEqual(lateSoldOn("2026-11-30", "2026-12-06"), { open: true, date: "2026-11-30", time: "", note: "", moneyOn: "sale", delivered: false, deliveredTouched: false });
  assert.equal(lateSoldOn("2026-11-06", "2026-12-06").delivered, false); // exactamente 30 días
  assert.equal(lateSoldOn("2026-11-05", "2026-12-06").delivered, true);
  assert.equal(lateSoldOn("2026-12-06", "2026-12-06"), null); // hoy = venta normal
  assert.equal(lateSoldOn("2026-12-07", "2026-12-06"), null); // futuro: nunca
  assert.equal(lateSoldOn("nope", "2026-12-06"), null);
});

test("el mes contable de la venta y el del cobro", () => {
  const sale = lateSoldOn("2026-11-14", "2026-12-06");
  assert.deepEqual(bookingOf(sale, "2026-12-06"), { month: "2026-11", moneyMonth: "2026-11", moneyToday: false });
  assert.deepEqual(bookingOf({ ...sale, moneyOn: "today" }, "2026-12-06"), { month: "2026-11", moneyMonth: "2026-12", moneyToday: true });
  assert.deepEqual(bookingOf({ open: false }, "2026-12-06"), { month: "2026-12", moneyMonth: "2026-12", moneyToday: false });
  // hoy elegido a mano no es un atraso: el cobro no se separa
  assert.deepEqual(bookingOf({ open: true, date: "2026-12-06", moneyOn: "today" }, "2026-12-06"), { month: "2026-12", moneyMonth: "2026-12", moneyToday: false });
});

test("isBackdated solo es cierto con la tarjeta abierta y un día distinto de hoy", () => {
  assert.equal(isBackdated(null, "2026-12-06"), false);
  assert.equal(isBackdated({ open: false, date: "2026-11-30" }, "2026-12-06"), false);
  assert.equal(isBackdated({ open: true, date: "2026-12-06" }, "2026-12-06"), false);
  assert.equal(isBackdated({ open: true, date: "2026-11-30" }, "2026-12-06"), true);
});

test("la navegación lleva solo fecha, tienda y de dónde viene; sin tienda no hay navegación", () => {
  assert.deepEqual(lateTicketNav({ month: "2026-11", today: "2026-12-06", store: "est_02", from: { tab: "statement" } }), { date: "2026-11-30", store: "est_02", month: "2026-11", from: { tab: "statement" } });
  assert.equal(lateTicketNav({ month: "2026-11", today: "2026-12-06", store: "", from: { tab: "statement" } }), null);
  assert.equal(lateTicketNav({ month: "", today: "2026-12-06", store: "est_02" }), null);
  assert.deepEqual(lateTicketNav({ month: "2026-12", today: "2026-12-06", store: "est_02" }).date, "2026-12-06");
});

test("nombres de mes en es y en, calendario puro", () => {
  assert.equal(monthName("2026-11", "es"), "noviembre de 2026");
  assert.equal(monthName("2026-11", "en"), "November 2026");
  assert.equal(monthOnly("2026-12", "es"), "diciembre");
  assert.equal(monthOnly("2026-12", "en"), "December");
  assert.equal(monthOfYmd("2026-11-30"), "2026-11");
  assert.equal(monthOfYmd("bad"), "");
});

test("el día largo de la franja: «sábado 14 de noviembre de 2026» (14-nov-2026 fue sábado)", () => {
  assert.equal(longDay("2026-11-14", "es"), "sábado, 14 de noviembre de 2026");
  assert.equal(longDay("2026-11-14", "en"), "Saturday, November 14, 2026");
  assert.equal(longDay("x", "es"), "x");
});

test("qué períodos del panel son «un mes»: Mes, Mes pasado y un rango dentro de un mes; no Hoy, Semana ni Año", () => {
  assert.equal(periodMonth("month", "2026-12-01", "2026-12-06"), "2026-12");
  assert.equal(periodMonth("lastMonth", "2026-11-01", "2026-11-30"), "2026-11");
  assert.equal(periodMonth("range", "2026-11-03", "2026-11-20"), "2026-11");
  assert.equal(periodMonth("range", "2026-11-03", "2026-12-02"), "");
  assert.equal(periodMonth("week", "2026-12-01", "2026-12-06"), "");
  assert.equal(periodMonth("today", "2026-12-06", "2026-12-06"), "");
  assert.equal(periodMonth("year", "2026-01-01", "2026-12-06"), "");
});
