// ─────────────────────────────────────────────────────────────────────────────
// ui/dates.js — el DÍA de una venta, siempre el día de la TIENDA.
//
// Para qué sirve
//   El servidor corta los días en la zona de la tienda (`tenant().timezone`,
//   America/Chicago; ver bk/apps/backend/src/lib/board-dates.ts y
//   `sale_fact.sold_date_local`): una venta hecha a las 7 pm en Texas es de ESE
//   día aunque en UTC ya sea el siguiente. El panel tenía ocho `ymd()` sueltas y
//   dos de ellas (AdminDashboard, Costs) usaban `toISOString()`, es decir UTC:
//   pasadas las 19:00 (18:00 en horario de invierno) pedían «desde mañana» y la
//   venta del día desaparecía de Pedidos y de Rentabilidad. Aquí vive la única
//   definición.
//
// Cuándo usarlo
//   · Para convertir un INSTANTE (ISO de la API, Date.now()) en el día de la
//     tienda → `ymdIn(instante)`, `todayYmd()`, `daysAgoYmd(n)`.
//   · Para aritmética de calendario sobre «YYYY-MM-DD» (sumar días/meses, listar
//     días, límites de mes) → `addDaysYmd`, `addMonthsYmd`, `monthStartYmd`…
//     Todo es aritmética UTC sobre el texto, así que NO se mueve con el horario
//     de verano ni con la zona del navegador.
//   · Para pedir al servidor un día completo (el mismo corte que
//     `parseBoardDate`) → `dayBoundsIso`.
//   · `ymdLocal(date)` es SOLO para un `Date` construido con campos locales
//     (`new Date(y, m, d)`), como hace periodStore.js; no lo uses con instantes.
//
// Ejemplo
//   import { todayYmd, daysAgoYmd, ymdIn } from "./ui/dates.js";
//   const from = daysAgoYmd(30);                 // «hoy en la tienda» − 30 días de calendario
//   const day  = ymdIn("2026-12-05T01:30:00Z");  // "2026-12-04" (7:30 pm del 4 en Texas)
//
// Zona: por defecto America/Chicago. Si algún día una tienda lleva otra, la
// pantalla puede llamar `setStoreTimeZone(ctx.timezone)` una vez.
// Sin dependencias del panel: se prueba con `node --test` (dates.test.mjs).
// ─────────────────────────────────────────────────────────────────────────────
// ── Mapa del módulo (FD · 6-dic-2026) ──
// Lo usan: CashDeposits.jsx, MySales.jsx, OrdersTab.jsx, PendingBalances.jsx, StoreStatement.jsx, analytics.js,
//          cashModel.js, cashModel.test.mjs y 4 más
// Regla: Día de la tienda en su zona horaria (America/Chicago, la del servidor), NO en UTC: una venta después de las
//        19:00 no cambia de día (corrige las `ymd` UTC de FC-4). Espeja board-dates.ts del servidor.

/** Zona de la tienda por defecto: la misma que `tenant().timezone` del servidor. */
export const DEFAULT_STORE_TZ = "America/Chicago";

let storeTz = DEFAULT_STORE_TZ;
const fmtCache = new Map();

const YMD_RE = /^\d{4}-\d{2}-\d{2}$/;

/** @returns {string} la zona IANA con la que se cortan los días. */
export const getStoreTimeZone = () => storeTz;

/**
 * Cambia la zona de la tienda (p. ej. con `ctx.timezone` del POS). Una zona que
 * el navegador no conoce se ignora y se queda la anterior.
 * @param {string} tz zona IANA, p. ej. "America/New_York".
 * @returns {string} la zona vigente.
 */
export function setStoreTimeZone(tz) {
  try {
    if (tz) { new Intl.DateTimeFormat("en-US", { timeZone: tz }); storeTz = String(tz); }
  } catch { /* zona desconocida: se conserva la actual */ }
  return storeTz;
}

const pad = (n) => String(n).padStart(2, "0");

/** Formateador cacheado: crear un Intl.DateTimeFormat es caro y esto se llama por fila. */
function formatterFor(tz) {
  let f = fmtCache.get(tz);
  if (!f) {
    f = new Intl.DateTimeFormat("en-US", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
    fmtCache.set(tz, f);
  }
  return f;
}

/** Instante → milisegundos (acepta Date, número o texto ISO); NaN si no es una fecha. */
function toMs(v) {
  if (v instanceof Date) return v.getTime();
  if (typeof v === "number") return v;
  if (typeof v === "string" && v) return Date.parse(v);
  return NaN;
}

/** Año, mes, día, hora y minuto de la pared del reloj de `tz` en ese instante. */
function wallParts(ms, tz) {
  const o = {};
  for (const p of formatterFor(tz).formatToParts(new Date(ms))) o[p.type] = p.value;
  return { y: Number(o.year), m: Number(o.month), d: Number(o.day), h: Number(o.hour) % 24, mi: Number(o.minute) };
}

/**
 * ¿Es un día de calendario real en formato «YYYY-MM-DD»? («2026-02-30» no lo es).
 * @param {unknown} s
 * @returns {boolean}
 */
export function isYmd(s) {
  if (typeof s !== "string" || !YMD_RE.test(s)) return false;
  const [y, m, d] = s.split("-").map(Number);
  const t = new Date(Date.UTC(y, m - 1, d));
  return t.getUTCFullYear() === y && t.getUTCMonth() === m - 1 && t.getUTCDate() === d;
}

/**
 * El DÍA DE LA TIENDA de un instante.
 * Un texto que ya es «YYYY-MM-DD» se devuelve tal cual (ya es un día, no un
 * instante: reinterpretarlo como medianoche UTC lo movería al día anterior).
 * @param {Date|number|string} instant Date, milisegundos o ISO («2026-12-05T01:30:00Z»).
 * @param {string} [tz] zona; por defecto la de la tienda.
 * @returns {string} «YYYY-MM-DD», o "" si no es una fecha válida.
 */
export function ymdIn(instant, tz = storeTz) {
  if (typeof instant === "string" && YMD_RE.test(instant)) return instant;
  const ms = toMs(instant);
  if (!Number.isFinite(ms)) return "";
  const p = wallParts(ms, tz);
  return `${p.y}-${pad(p.m)}-${pad(p.d)}`;
}

/**
 * Hoy en la tienda.
 * @param {Date|number} [now] instante de referencia (para pruebas); por defecto ahora.
 * @param {string} [tz]
 * @returns {string} «YYYY-MM-DD»
 */
export const todayYmd = (now = Date.now(), tz = storeTz) => ymdIn(now, tz);

/**
 * Suma `n` días de CALENDARIO a un día (n negativo resta). Aritmética sobre el
 * texto: los días de 23 o 25 horas del cambio de horario no cuentan.
 * @param {string} ymd «YYYY-MM-DD»
 * @param {number} n
 * @returns {string} «YYYY-MM-DD» ("" si `ymd` no es válido)
 */
export function addDaysYmd(ymd, n) {
  if (!isYmd(ymd)) return "";
  const [y, m, d] = ymd.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + Math.trunc(n))).toISOString().slice(0, 10);
}

/**
 * El día de hace `n` días en la tienda. Sustituye a `ymd(Date.now() - n * 864e5)`,
 * que restaba 24 h exactas (y en UTC).
 * @param {number} n días de calendario hacia atrás
 * @param {Date|number} [now]
 * @param {string} [tz]
 * @returns {string} «YYYY-MM-DD»
 */
export const daysAgoYmd = (n, now = Date.now(), tz = storeTz) => addDaysYmd(todayYmd(now, tz), -n);

/**
 * «YYYY-MM-DD» con los campos LOCALES del navegador de un `Date` armado con
 * `new Date(año, mes, día)`. Es la `ymd` que ya tenía periodStore.js, con otro
 * nombre; no es válida para instantes de la API (usa `ymdIn`).
 * @param {Date} d
 * @returns {string}
 */
export const ymdLocal = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

/** Primer día del mes de `ymd`. @param {string} ymd @returns {string} */
export const monthStartYmd = (ymd) => (isYmd(ymd) ? `${ymd.slice(0, 7)}-01` : "");

/** Último día del mes de `ymd` (29 de febrero incluido). @param {string} ymd @returns {string} */
export function monthEndYmd(ymd) {
  if (!isYmd(ymd)) return "";
  const [y, m] = ymd.split("-").map(Number);
  return new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
}

/**
 * Suma meses sin salirse del mes destino: 31-ene + 1 mes = 28/29-feb.
 * @param {string} ymd
 * @param {number} n meses (negativo = hacia atrás)
 * @returns {string}
 */
export function addMonthsYmd(ymd, n) {
  if (!isYmd(ymd)) return "";
  const [y, m, d] = ymd.split("-").map(Number);
  const first = new Date(Date.UTC(y, m - 1 + Math.trunc(n), 1));
  const last = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0)).getUTCDate();
  return `${first.getUTCFullYear()}-${pad(first.getUTCMonth() + 1)}-${pad(Math.min(d, last))}`;
}

/** Días de calendario entre dos días (b − a). @param {string} a @param {string} b @returns {number} NaN si alguno no es válido */
export function diffDaysYmd(a, b) {
  if (!isYmd(a) || !isYmd(b)) return NaN;
  const t = (s) => { const [y, m, d] = s.split("-").map(Number); return Date.UTC(y, m - 1, d); };
  return Math.round((t(b) - t(a)) / 86400000);
}

/**
 * Todos los días de `from` a `to` (incluidos). Con un rango invertido o
 * absurdo (más de `max`) devuelve [] en vez de colgar la pantalla.
 * @param {string} from @param {string} to @param {number} [max]
 * @returns {string[]}
 */
export function eachDayYmd(from, to, max = 3660) {
  const n = diffDaysYmd(from, to);
  if (!Number.isFinite(n) || n < 0 || n >= max) return [];
  return Array.from({ length: n + 1 }, (_, i) => addDaysYmd(from, i));
}

/**
 * El instante en que el reloj de `tz` marca `ymd` `time` (horario de verano
 * incluido). Es la misma cuenta que `zonedInstant` del servidor: se supone el
 * instante como UTC, se mira qué hora marca la zona entonces y se corrige por
 * la diferencia (dos veces, por el día en que cambia el reloj).
 * @param {string} ymd @param {string} [time] «HH:MM» @param {string} [tz]
 * @returns {Date}
 */
export function zonedInstant(ymd, time = "00:00", tz = storeTz) {
  const [y, mo, d] = ymd.split("-").map(Number);
  const [h, mi] = time.split(":").map(Number);
  const wanted = Date.UTC(y, mo - 1, d, h, mi);
  let at = wanted;
  for (let i = 0; i < 2; i++) {
    const p = wallParts(at, tz);
    at += wanted - Date.UTC(p.y, p.m - 1, p.d, p.h, p.mi);
  }
  return new Date(at);
}

/**
 * Los límites de un día de la tienda como ISO: `start` = su primera hora y
 * `end` = su último milisegundo (justo antes de la medianoche siguiente, así un
 * día de 23 o 25 horas sale entero). Igual que `parseBoardDate` del servidor.
 * @param {string} ymd
 * @param {string} [tz]
 * @returns {{start: string, end: string}|null} null si `ymd` no es un día real
 */
export function dayBoundsIso(ymd, tz = storeTz) {
  if (!isYmd(ymd)) return null;
  const start = zonedInstant(ymd, "00:00", tz);
  const next = zonedInstant(addDaysYmd(ymd, 1), "00:00", tz);
  return { start: start.toISOString(), end: new Date(next.getTime() - 1).toISOString() };
}

/**
 * Rango «los últimos N días contando hoy» en la tienda (N = 7 → hoy y los 6
 * anteriores), el mismo que ofrece periodStore para «7d» y «30d».
 * @param {number} n @param {Date|number} [now] @returns {{from: string, to: string}}
 */
export function lastDaysRange(n, now = Date.now()) {
  const to = todayYmd(now);
  return { from: addDaysYmd(to, -(Math.max(1, n) - 1)), to };
}

/**
 * Del día 1 del mes en curso a hoy, en la tienda.
 * @param {Date|number} [now] @returns {{from: string, to: string}}
 */
export function monthToDateRange(now = Date.now()) {
  const to = todayYmd(now);
  return { from: monthStartYmd(to), to };
}
