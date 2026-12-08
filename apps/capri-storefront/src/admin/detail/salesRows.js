// ─────────────────────────────────────────────────────────────────────────────
// detail/salesRows.js — lógica PURA de los desgloses «ventas con descuento / con impuesto» (F15). Sin React; se prueba con `node --test`.
//
// Qué resuelve: «Descuentos dados» (Panel de ventas) e «Impuesto cobrado» (Estado de resultados) se desglosan con las ventas del filtro,
// leídas por páginas de `GET /admin/sales-analytics/sales` (contrato F16: cada fila trae `discount` y `tax`; la respuesta trae `totals`
// del filtro ENTERO). Para que la ventana no pinte miles de filas, las ventas con importe se ordenan de mayor a menor y, pasado un
// tope (500), las demás se juntan en UNA fila «Resto (n ventas)» que completa el total al centavo. Nunca un desglose aproximado:
// `breakdown` devuelve `ok: false` (con su porqué) si el total del servidor, la suma de las filas y la cifra de la tarjeta no coinciden.
// ── Mapa del módulo (F15 · 6-dic-2026) ──
// Lo usan: detail/bodies/ScreenBodies.jsx (SalesFieldBody), detail/salesRows.test.mjs
// ─────────────────────────────────────────────────────────────────────────────

/** Tope de ventas que se listan una a una (el resto se junta en una fila). */
export const MAX_LISTED = 500;

/** Dólares → centavos enteros (evita sumar decimales binarios). */
export const toCents = (v) => Math.round((Number(v) || 0) * 100);

/**
 * Las ventas con importe distinto de cero en `field`, de mayor a menor importe (desempate estable por número de venta), limitadas a
 * `max`; el resto se resume en `rest` = { n, cents }.
 * @param {Array<object>} sales Ventas vivas (sin anuladas).
 * @param {string} field "discount" | "tax".
 * @param {number} [max]
 * @returns {{ listed: Array<object>, rest: { n: number, cents: number } | null, count: number }} `count` = ventas con importe.
 */
export function topWithRest(sales, field, max = MAX_LISTED) {
  const withAmount = (sales || []).filter((s) => toCents(s?.[field]) !== 0)
    .map((s, i) => ({ s, i }))
    .sort((a, b) => Math.abs(toCents(b.s[field])) - Math.abs(toCents(a.s[field])) || a.i - b.i)
    .map((x) => x.s);
  if (withAmount.length <= max) return { listed: withAmount, rest: null, count: withAmount.length };
  const rest = withAmount.slice(max);
  return { listed: withAmount.slice(0, max), rest: { n: rest.length, cents: rest.reduce((a, s) => a + toCents(s[field]), 0) }, count: withAmount.length };
}

/**
 * ¿Se puede desglosar `field` al centavo? Exige (1) que el servidor mande `totals[field]` del filtro entero, (2) que sea la cifra de
 * la tarjeta (`raw`) y (3) que la suma de TODAS las filas leídas sea ese total. Devuelve las filas a pintar (con «Resto» si hay más
 * del tope) o `{ ok: false, reason }` con el motivo: "noTotals" (servidor sin el contrato F16), "figure" (el total no es la cifra de
 * la tarjeta: otra definición, filtro o período) o "sum" (las filas no suman el total).
 * @param {{ sales: Array<object>, totals: object|null|undefined, field: string, raw: number, complete: boolean }} p `complete`: se leyeron todas las páginas.
 * @returns {{ ok: true, listed: Array<object>, rest: {n:number,cents:number}|null, sumCents: number, count: number } | { ok: false, reason: "noTotals"|"figure"|"sum"|"partial" }}
 */
export function breakdown({ sales, totals, field, raw, complete = true }) {
  if (!totals || totals[field] == null) return { ok: false, reason: "noTotals" };
  if (!complete || totals.truncated === true) return { ok: false, reason: "partial" };
  if (toCents(totals[field]) !== toCents(raw)) return { ok: false, reason: "figure" };
  const sumCents = (sales || []).reduce((a, s) => a + toCents(s?.[field]), 0); // cada importe a centavos antes de sumar (contrato F16)
  if (sumCents !== toCents(totals[field])) return { ok: false, reason: "sum" };
  const { listed, rest, count } = topWithRest(sales, field);
  return { ok: true, listed, rest, sumCents, count };
}
