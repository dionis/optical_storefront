// ─────────────────────────────────────────────────────────────────────────────
// ui/format.js — UNA sola forma de escribir dinero, porcentajes, variaciones y
// fechas en el panel.
//
// Para qué sirve
//   La auditoría (CODIGO.md §1) encontró 9 formateadores de dinero, 5 de % (el
//   mismo margen salía «69%», «68.7%» o «68.7 %») y 6 de fechas. Todo cifra del
//   panel pasa ahora por aquí:
//     · dinero   → `fmtMoney` (envuelve `money` de adminOrders.js: «$1,234.50» en
//                  español y en inglés, como los recibos de la tienda)
//     · %        → `fmtPct` (siempre «68.7%»: un decimal, sin espacio)
//     · variación→ `fmtDelta` (con signo: «+12.3%», «-$40.00», «+1.2 pt»)
//     · fechas   → `fmtDay`, `fmtDate`, `fmtDateTime`, `fmtRangeLabel`
//   Regla contable del programa: «0» y «sin datos» NO son lo mismo. Un valor
//   ausente (null, undefined, "", NaN) se escribe «—»; un cero real, «$0.00».
//   Los componentes `Money`, `Pct` y `Delta` son la versión en pantalla de estas
//   funciones.
//
// Cuándo usarlo
//   En CUALQUIER texto con cifras (celdas, exportaciones, títulos, tooltips).
//   No construyas `$` + toFixed(2) ni toLocaleString a mano.
//
// Ejemplo
//   fmtMoney(1234.5, { lang: "es" })            // "$1,234.50"
//   fmtMoney(null)                              // "—"
//   fmtMoney(12, { sign: true })                // "+$12.00"
//   fmtMoneyCents(12345)                        // "$123.45"
//   fmtPct(68.66)                               // "68.7%"
//   fmtDelta(-3.24, { kind: "pct" })            // "-3.2%"
//   fmtDay("2026-12-05", { lang: "en" })        // "Dec 5, 2026"
//   fmtRangeLabel("2026-11-01", "2026-12-05")   // "1 nov – 5 dic"
//
// Sin React: se prueba con `node --test` (format.test.mjs).
// ─────────────────────────────────────────────────────────────────────────────
// ── Mapa del módulo (FD · 6-dic-2026) ──
// Usa: adminOrders.js, ui/dates.js
// Lo usan: CashDeposits.jsx, Executive.jsx, FinanceReport.jsx, PosCash.jsx, Reconcile.jsx, SellerPanel.jsx, Sellers.jsx,
//          StoreMonthStatement.jsx y 9 más
// Regla: Una sola forma de escribir dinero, %, deltas y fechas en todo el panel: ausente = «—», el cero real se muestra
//        («$0.00»); % con una decimal («68.7%»).
import { money } from "../adminOrders.js";
import { getStoreTimeZone, isYmd } from "./dates.js";

/** Lo que se escribe cuando NO hay dato (distinto de cero). */
export const NA = "—";

/** @param {string} [lang] "es" | "en" @returns {string} el locale con el que se escribe el panel (es-US: «$1,234.50» también en español) */
export const localeOf = (lang) => (lang === "en" ? "en-US" : "es-US");

/** ¿Hay un número que escribir? (0 sí; null, undefined, "", NaN y texto no numérico no). */
export function isNum(v) {
  if (v == null || v === "") return false;
  return Number.isFinite(Number(v));
}

/**
 * Dinero. Envuelve `money()` de adminOrders.js (la fuente canónica) y añade lo
 * que faltaba: «sin dato» y signo explícito.
 * @param {number|string|null|undefined} v importe en dólares (no en centavos).
 * @param {object} [o]
 * @param {string} [o.cur="usd"] código de moneda.
 * @param {string} [o.lang="es"] "es" | "en".
 * @param {boolean} [o.sign=false] true → «+$12.00» para los positivos (los negativos ya llevan «-»).
 * @param {string} [o.na] texto para «sin dato»; por defecto «—».
 * @returns {string}
 */
export function fmtMoney(v, { cur = "usd", lang = "es", sign = false, na = NA } = {}) {
  if (!isNum(v)) return na;
  const n = Number(v);
  const text = money(n, cur, lang);
  return sign && n > 0 ? `+${text}` : text;
}

/**
 * Igual que `fmtMoney` pero el importe viene en CENTAVOS (como en la API: `total_cents`).
 * @param {number|string|null|undefined} cents
 * @param {object} [o] las mismas opciones que `fmtMoney`.
 * @returns {string}
 */
export function fmtMoneyCents(cents, o) {
  return fmtMoney(isNum(cents) ? Math.round(Number(cents)) / 100 : cents, o);
}

/**
 * Número entero con separador de miles del idioma.
 * @param {number|string|null|undefined} v @param {object} [o] @param {string} [o.lang] @param {string} [o.na]
 * @returns {string}
 */
export function fmtInt(v, { lang = "es", na = NA } = {}) {
  return isNum(v) ? Math.round(Number(v)).toLocaleString(localeOf(lang)) : na;
}

/**
 * Porcentaje. `v` está en PUNTOS (68.7 = 68.7 %), como lo entrega el servidor
 * (`margin_pct`). Un decimal fijo y sin espacio: «68.7%», «69.0%».
 * @param {number|string|null|undefined} v
 * @param {object} [o]
 * @param {number} [o.digits=1] decimales.
 * @param {string} [o.lang="es"]
 * @param {boolean} [o.sign=false] «+» explícito en los positivos.
 * @param {string} [o.na]
 * @returns {string}
 */
export function fmtPct(v, { digits = 1, lang = "es", sign = false, na = NA } = {}) {
  if (!isNum(v)) return na;
  const n = Number(v);
  const text = n.toLocaleString(localeOf(lang), { minimumFractionDigits: digits, maximumFractionDigits: digits, ...(sign ? { signDisplay: "exceptZero" } : {}) });
  return `${text}%`;
}

/** Como `fmtPct` pero `r` es una razón (0.687 = 68.7 %). @param {number|string|null|undefined} r @param {object} [o] @returns {string} */
export const fmtRatio = (r, o) => fmtPct(isNum(r) ? Number(r) * 100 : r, o);

/**
 * Variación con signo.
 *   kind "money" → «+$40.00» / «-$40.00»
 *   kind "pct"   → «+12.3%»  (variación relativa, en puntos de porcentaje: 12.3 = 12.3 %)
 *   kind "pt"    → «+1.2 pt» (diferencia entre dos porcentajes, en puntos)
 *   kind "int"   → «+3»
 * Un cambio exactamente cero se escribe sin signo («$0.00», «0.0%»).
 * @param {number|string|null|undefined} v
 * @param {object} [o]
 * @param {"money"|"pct"|"pt"|"int"} [o.kind="pct"]
 * @param {string} [o.lang="es"] @param {string} [o.cur="usd"] @param {number} [o.digits=1] @param {string} [o.na]
 * @returns {string}
 */
export function fmtDelta(v, { kind = "pct", lang = "es", cur = "usd", digits = 1, na = NA } = {}) {
  if (!isNum(v)) return na;
  const n = Number(v);
  if (kind === "money") return fmtMoney(n, { cur, lang, sign: true, na });
  if (kind === "int") return n.toLocaleString(localeOf(lang), { maximumFractionDigits: 0, signDisplay: "exceptZero" });
  if (kind === "pt") return `${n.toLocaleString(localeOf(lang), { minimumFractionDigits: digits, maximumFractionDigits: digits, signDisplay: "exceptZero" })} pt`;
  return fmtPct(n, { digits, lang, sign: true, na });
}

/**
 * ¿La variación es buena, mala o neutra? Lo usan `Delta` y `Money` para el color.
 * `inverse` para lo que es mejor cuando BAJA (costos, atrasos, descuentos).
 * @param {number|string|null|undefined} v
 * @param {{inverse?: boolean}} [o]
 * @returns {"pos"|"neg"|"flat"}
 */
export function deltaTone(v, { inverse = false } = {}) {
  if (!isNum(v)) return "flat";
  const n = Number(v);
  if (n === 0) return "flat";
  return (n > 0) !== Boolean(inverse) ? "pos" : "neg";
}

// ── Fechas ───────────────────────────────────────────────────────────────────

const DATE_STYLES = {
  short: { month: "numeric", day: "numeric", year: "numeric" },
  medium: { month: "short", day: "numeric", year: "numeric" },
  long: { weekday: "long", month: "long", day: "numeric", year: "numeric" },
  dayMonth: { month: "short", day: "numeric" },
};

/**
 * Un DÍA de calendario («YYYY-MM-DD») escrito en el idioma. No pasa por zonas
 * horarias (se formatea como UTC al mediodía), así que «2026-12-05» es siempre
 * 5 de diciembre — `new Date("2026-12-05")` en Texas daba el 4.
 * @param {string} ymd
 * @param {object} [o]
 * @param {string} [o.lang="es"]
 * @param {"short"|"medium"|"long"|"dayMonth"} [o.style="medium"]
 * @param {string} [o.na]
 * @returns {string} p. ej. «5 dic 2026» / «Dec 5, 2026»
 */
export function fmtDay(ymd, { lang = "es", style = "medium", na = NA } = {}) {
  if (!isYmd(ymd)) return na;
  const d = new Date(`${ymd}T12:00:00Z`);
  return d.toLocaleDateString(localeOf(lang), { ...(DATE_STYLES[style] || DATE_STYLES.medium), timeZone: "UTC" }).replace(/\.(?=\s|$)/g, "");
}

/**
 * Un INSTANTE (ISO de la API) como fecha del día de la TIENDA.
 * Un «YYYY-MM-DD» se trata como día (`fmtDay`).
 * @param {Date|number|string|null|undefined} v
 * @param {object} [o] @param {string} [o.lang] @param {"short"|"medium"|"long"|"dayMonth"} [o.style] @param {string} [o.tz] @param {string} [o.na]
 * @returns {string}
 */
export function fmtDate(v, { lang = "es", style = "medium", tz = getStoreTimeZone(), na = NA } = {}) {
  if (typeof v === "string" && isYmd(v)) return fmtDay(v, { lang, style, na });
  const ms = v instanceof Date ? v.getTime() : typeof v === "number" ? v : typeof v === "string" ? Date.parse(v) : NaN;
  if (!Number.isFinite(ms)) return na;
  return new Date(ms).toLocaleDateString(localeOf(lang), { ...(DATE_STYLES[style] || DATE_STYLES.medium), timeZone: tz }).replace(/\.(?=\s|$)/g, "");
}

/**
 * Fecha y hora de un instante, en la hora de la tienda.
 * @param {Date|number|string|null|undefined} v @param {object} [o] @param {string} [o.lang] @param {string} [o.tz] @param {string} [o.na]
 * @returns {string} p. ej. «5 dic 2026, 7:00 p. m.»
 */
export function fmtDateTime(v, { lang = "es", tz = getStoreTimeZone(), na = NA } = {}) {
  const ms = v instanceof Date ? v.getTime() : typeof v === "number" ? v : typeof v === "string" ? Date.parse(v) : NaN;
  if (!Number.isFinite(ms)) return na;
  return new Date(ms).toLocaleString(localeOf(lang), { ...DATE_STYLES.medium, hour: "numeric", minute: "2-digit", timeZone: tz });
}

/**
 * Un período en corto: «1 nov – 5 dic». El año se escribe solo si el período cruza años o no es el año en curso.
 * @param {string} from «YYYY-MM-DD» @param {string} to «YYYY-MM-DD»
 * @param {object} [o] @param {string} [o.lang] @param {string} [o.na]
 * @returns {string}
 */
export function fmtRangeLabel(from, to, { lang = "es", na = NA } = {}) {
  if (!isYmd(from) || !isYmd(to)) return na;
  const sameYear = from.slice(0, 4) === to.slice(0, 4);
  const thisYear = String(new Date().getFullYear()) === to.slice(0, 4);
  const a = fmtDay(from, { lang, style: sameYear ? "dayMonth" : "medium" });
  const b = fmtDay(to, { lang, style: sameYear && thisYear ? "dayMonth" : "medium" });
  return from === to ? b : `${a} – ${b}`;
}

// ── Plurales (F4) ───────────────────────────────────────────────────────────

/**
 * Texto con contador que concuerda: «1 partida» / «3 partidas». Usa la clave `${key}.one` cuando n es 1 y existe;
 * si no, la clave normal. (Antes salía «1 partidas», «1 ventas».)
 * @param {(key: string, params?: object) => string} t El `t()` de useLang.
 * @param {string} key Clave en plural (la que lleva `{n}`).
 * @param {number|string} n
 * @param {object} [params] Más valores para la frase.
 * @returns {string}
 */
export function tPlural(t, key, n, params = {}) {
  const p = { ...params, n: params.nText ?? n }; // nText: el número ya formateado (miles) para mostrar
  if (Number(n) === 1) {
    const one = t(`${key}.one`, p);
    if (one !== `${key}.one`) return one;
  }
  return t(key, p);
}
