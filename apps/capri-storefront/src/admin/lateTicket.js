// ─────────────────────────────────────────────────────────────────────────────
// lateTicket.js — «Agregar ticket atrasado»: las cuentas de calendario del botón, la franja y la tarjeta de fecha.
//
// Para qué sirve (F10 · 6-dic-2026)
//   Dueño, 6-dic-2026: «los meses, los cierres de mes o el reporte del mes sí tiene que poder modificarse […] hay que
//   facilitar la inserción del ticket de venta en el mes que corresponde. Sí es bueno que se maneje con la fecha de
//   Texas.» LOS MESES NO SE CONGELAN: no hay «cierre de mes» que bloquee; un ticket que faltó se agrega con su fecha y
//   el informe del mes se recalcula. Este módulo solo decide QUÉ FECHA proponer, a QUÉ MES contable cae y quién ve el
//   botón; la venta la registra Nueva venta con el `sold_on` de siempre (SaleDateCard.jsx → POST /admin/pos/sales).
//
// Reglas
//   · Día y mes son siempre los de la TIENDA (America/Chicago): `todayIn(zona)` y la aritmética de ui/dates.js, nunca
//     `new Date()` del navegador.
//   · Fecha propuesta = el último día del mes mostrado; si el mes mostrado es el actual (o futuro) no hay atraso: se
//     abre una venta normal (`late: false`).
//   · Nada de esto cambia dinero, permisos ni el cuerpo de la venta.
//   · Puro y sin React: se prueba con `node --test` (lateTicket.test.mjs).
//
// Ejemplo
//   lateTicketDate("2026-11", "2026-12-06")  // { date: "2026-11-30", late: true }
//   lateTicketDate("2026-12", "2026-12-06")  // { date: "2026-12-06", late: false }
// ─────────────────────────────────────────────────────────────────────────────
// ── Mapa del módulo (F10 · 6-dic-2026) ──
// Usa: ui/dates.js
// Lo usan: AddLateTicketButton.jsx, SaleDateCard.jsx, PosSale.jsx, pos/PosDateStrip.jsx, pos/StepDone.jsx
// Regla: Los meses no se congelan (dueño, 6-dic-2026); día y mes en hora de la tienda (America/Chicago).
import { addMonthsYmd, isYmd, monthEndYmd } from "./ui/dates.js";

/** Cuántos meses hacia atrás ofrece el selector rápido de la tarjeta de fecha (incluye el actual). */
export const LATE_MONTHS = 12;
/** Más atrás que esto, una venta se da por entregada (se puede quitar). Misma cifra que SaleDateCard.jsx. */
const DELIVERED_AFTER_DAYS = 30;

const daysBack = (ymd, today) => Math.round((Date.parse(`${today}T12:00:00Z`) - Date.parse(`${ymd}T12:00:00Z`)) / 86400000);

/** «2026-11» de «2026-11-30» ("" si no es una fecha). */
export const monthOfYmd = (ymd) => (isYmd(ymd) ? ymd.slice(0, 7) : "");

/**
 * El mes que muestra un período global del panel, o "" si no es «un mes»: solo «Mes», «Mes pasado» y un rango dentro de UN mes
 * (con «Hoy», «Semana» o «Año» no hay un mes que completar).
 * @param {string} period clave de periodStore (month, lastMonth, range…) @param {string} from @param {string} to «YYYY-MM-DD»
 * @returns {string} «YYYY-MM» o ""
 */
export function periodMonth(period, from, to) {
  if (!["month", "lastMonth", "range"].includes(period) || !isYmd(from) || !isYmd(to)) return "";
  return from.slice(0, 7) === to.slice(0, 7) ? from.slice(0, 7) : "";
}

/**
 * La fecha que se propone para un ticket del mes `month` («YYYY-MM»): el último día de ese mes, o hoy si ese mes es el
 * actual o uno futuro (entonces no hay atraso y se abre una venta normal).
 * @param {string} month «YYYY-MM»
 * @param {string} today «YYYY-MM-DD» de hoy en la tienda
 * @returns {{date: string, late: boolean}} `date` vacío si `month` no es válido
 */
export function lateTicketDate(month, today) {
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month || "") || !isYmd(today)) return { date: "", late: false };
  const last = monthEndYmd(`${month}-01`);
  if (month >= today.slice(0, 7) || last >= today) return { date: today, late: false };
  return { date: last, late: true };
}

/**
 * Los meses del selector rápido: del actual hacia atrás, `LATE_MONTHS` en total. Cada uno trae el día que pone
 * (su último día; hoy para el mes actual).
 * @param {string} today «YYYY-MM-DD»
 * @param {number} [n]
 * @returns {Array<{ym: string, date: string, current: boolean}>}
 */
export function lateMonthOptions(today, n = LATE_MONTHS) {
  if (!isYmd(today)) return [];
  return Array.from({ length: n }, (_, i) => {
    const ym = monthOfYmd(addMonthsYmd(`${today.slice(0, 7)}-01`, -i));
    const { date } = lateTicketDate(ym, today);
    return { ym, date, current: i === 0 };
  });
}

/** El último día del mes pasado («Mes pasado» de la tarjeta de fecha). @param {string} today @returns {string} */
export const lastMonthEnd = (today) => (isYmd(today) ? monthEndYmd(addMonthsYmd(`${today.slice(0, 7)}-01`, -1)) : "");

/**
 * El estado de la tarjeta de fecha (SaleDateCard) para un ticket de ese día. Igual que al pulsar «Otra fecha» y elegir el
 * día: «entregada» se enciende sola si pasaron más de 30 días; el dinero se cuenta en la fecha de la venta (valor de
 * serie, no se cambia). Con hoy (o un día futuro) devuelve `null` = venta normal.
 * @param {string} date «YYYY-MM-DD»
 * @param {string} today «YYYY-MM-DD»
 * @returns {{open: boolean, date: string, time: string, note: string, moneyOn: "sale", delivered: boolean, deliveredTouched: boolean}|null}
 */
export function lateSoldOn(date, today) {
  if (!isYmd(date) || !isYmd(today) || date >= today) return null;
  return { open: true, date, time: "", note: "", moneyOn: "sale", delivered: daysBack(date, today) > DELIVERED_AFTER_DAYS, deliveredTouched: false };
}

/**
 * ¿La venta que se está escribiendo es de un día anterior a hoy? (la franja y los avisos solo salen entonces)
 * @param {{open?: boolean, date?: string}|null|undefined} soldOn estado de la tarjeta de fecha
 * @param {string} today
 */
export const isBackdated = (soldOn, today) => Boolean(soldOn?.open && isYmd(soldOn.date) && soldOn.date !== today);

/**
 * El mes contable al que entra la venta («2026-11») y si el cobro cae en otro mes (con «el cobro entra hoy» la venta es de
 * noviembre pero el cobro entra en la caja de diciembre).
 * @param {{open?: boolean, date?: string, moneyOn?: string}} soldOn
 * @param {string} today
 * @returns {{month: string, moneyMonth: string, moneyToday: boolean}}
 */
export function bookingOf(soldOn, today) {
  const month = monthOfYmd(soldOn?.open && isYmd(soldOn.date) ? soldOn.date : today);
  const moneyToday = isBackdated(soldOn, today) && soldOn.moneyOn === "today";
  return { month, moneyMonth: moneyToday ? monthOfYmd(today) : month, moneyToday };
}

/**
 * «noviembre de 2026» / «November 2026» para un mes «YYYY-MM» (calendario puro: no depende de la zona del navegador).
 * @param {string} ym @param {string} lang «es» | «en»
 */
export function monthName(ym, lang) {
  if (!/^\d{4}-\d{2}$/.test(ym || "")) return ym || "";
  return new Date(Date.UTC(Number(ym.slice(0, 4)), Number(ym.slice(5, 7)) - 1, 1)).toLocaleDateString(lang === "en" ? "en-US" : "es-US", { month: "long", year: "numeric", timeZone: "UTC" });
}

/**
 * «sábado 14 de noviembre de 2026» / «Saturday, November 14, 2026» para un día «YYYY-MM-DD» (calendario puro).
 * @param {string} ymd @param {string} lang «es» | «en»
 */
export function longDay(ymd, lang) {
  if (!isYmd(ymd)) return ymd || "";
  return new Date(`${ymd}T12:00:00Z`).toLocaleDateString(lang === "en" ? "en-US" : "es-US", { weekday: "long", day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
}

/** Solo el mes: «diciembre» / «December». */
export function monthOnly(ym, lang) {
  if (!/^\d{4}-\d{2}$/.test(ym || "")) return ym || "";
  return new Date(Date.UTC(Number(ym.slice(0, 4)), Number(ym.slice(5, 7)) - 1, 1)).toLocaleDateString(lang === "en" ? "en-US" : "es-US", { month: "long", timeZone: "UTC" });
}

/**
 * Los datos de una navegación «Agregar ticket atrasado»: lo que viaja de la pantalla de origen a Nueva venta.
 * Solo una fecha, un id de tienda y de dónde vino: nada de datos de personas (pueden ir en la URL).
 * @param {{month: string, today: string, store: string, from: {tab: string, sub?: string}}} a
 * @returns {{date: string, store: string, month: string, from: {tab: string, sub?: string}}|null} null si no hay tienda o mes
 */
export function lateTicketNav({ month, today, store, from }) {
  if (!store) return null;
  const { date } = lateTicketDate(month, today);
  if (!date) return null;
  return { date, store, month, from: from || { tab: "statement" } };
}
