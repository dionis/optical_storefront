// Dónde se usa: toda la tienda pública (rubilens.com), menos /admin*. F20 (10-dic-2026): medición de visitas SIN rastreo personal para el reporte semanal.
// Qué hace: `track(tipo, meta)` manda un evento anónimo a `POST {MEDUSA}/telemetry/collect` (contrato: SPEC-F20 Parte S, S2).
// Reglas (todas probadas en telemetry.test.mjs y en harness/panel-mock/f20-reporte.mjs):
//   · SIN cookies ni almacenamiento (ni localStorage, ni sessionStorage, ni IndexedDB): no hay identificador en el navegador. El «visitante único» lo
//     calcula el servidor cada día con una huella que NO guarda la IP.
//   · Respeta «No rastrear» (navigator.doNotTrack === "1", y también window.doNotTrack, «yes» y Global Privacy Control): con cualquiera, no sale nada.
//   · Nunca en /admin* (ni /admin_stores) ni en el portal de la promotora/vendedor (/vendedor, /promotor) ni en /dev; nunca en localhost salvo bandera
//     (`window.__OER_TELEMETRY_DEV__ = true` o VITE_TELEMETRY_DEV=true).
//   · NUNCA lanza ni retrasa nada: todo va en try/catch, con sendBeacon (o fetch keepalive) y sin esperar respuesta.
//   · La ruta va SIN query ni fragmento (y los códigos de enlaces de referido /r/CODIGO se reducen a «/r»); `ref` es solo el host del sitio de origen y solo
//     en la primera página de la visita; el cuerpo lleva una lista blanca de campos: jamás receta, nombre, correo, teléfono ni texto de formularios o de búsqueda.
// Lee: nada. Escribe: POST /telemetry/collect (fuera de /store: no pide clave publicable).
// Usa: data/medusa.js (solo la dirección base)
// Lo usan: App.jsx (Telemetry), components/CartContext.jsx, pages/ProductDetail.jsx, pages/CaseDetail.jsx, pages/Catalog.jsx, pages/MedusaCheckout.jsx,
//          pages/Affiliates.jsx
import { MEDUSA_URL } from "./medusa.js";

/** Tipos que la tienda manda y su lista blanca de `meta` (el servidor aplica la suya también). */
export const STORE_TYPES = {
  pageview: [],
  product_view: ["handle"],
  add_to_cart: ["handle"],
  checkout_start: [],
  search: ["has_results"],
  affiliate_signup_view: [],
};

const MAX_PATH = 200;
const MAX_HOST = 120;
const MAX_HANDLE = 120;
const HANDLE_OK = /^[a-z0-9][a-z0-9._~-]*$/i;
/** Rutas donde no se mide (el panel y los portales de personal). */
const SKIP_PATH = /^\/(admin|admin_stores|vendedor|promotor|dev)(\/|$)/;
const LOCAL_HOST = /^(localhost|127\.\d+\.\d+\.\d+|\[::1\]|::1|0\.0\.0\.0|.*\.local|.*\.localhost)$/i;

/** Ruta sin query ni fragmento, recortada; los enlaces `/r/CODIGO[/canal]` quedan en `/r` (el código identifica a una persona). */
export function cleanPath(pathname) {
  let p = String(pathname || "/").split(/[?#]/)[0] || "/";
  if (!p.startsWith("/")) p = `/${p}`;
  if (/^\/r(\/|$)/.test(p)) p = "/r";
  return p.slice(0, MAX_PATH);
}

/** Solo el host del sitio de origen (sin ruta ni query), vacío si es el propio sitio o no es una URL. */
export function refHost(referrer, ownHost = "") {
  try {
    if (!referrer) return "";
    const h = new URL(referrer).hostname.toLowerCase();
    if (!h || h === String(ownHost).toLowerCase()) return "";
    return h.slice(0, MAX_HOST);
  } catch { return ""; }
}

/** Idioma de 2 letras en minúscula, o "es". */
export function cleanLang(lang) {
  const l = String(lang || "").slice(0, 2).toLowerCase();
  return /^[a-z]{2}$/.test(l) ? l : "es";
}

/** `meta` según la lista blanca del tipo: solo `handle` (texto corto sin espacios) y `has_results` (booleano). Cualquier otra cosa se descarta. */
export function cleanMeta(type, meta) {
  const allowed = STORE_TYPES[type] || [];
  const out = {};
  const m = meta && typeof meta === "object" ? meta : {};
  for (const k of allowed) {
    const v = m[k];
    if (k === "handle" && typeof v === "string" && v.length <= MAX_HANDLE && HANDLE_OK.test(v)) out.handle = v;
    if (k === "has_results" && typeof v === "boolean") out.has_results = v;
  }
  return out;
}

/**
 * Arma el cuerpo del evento (o null si el tipo no es de la tienda). Puro: no toca el navegador.
 * @param {string} type
 * @param {object} [meta]
 * @param {{ pathname?: string, referrer?: string, ownHost?: string, lang?: string, width?: number }} [ctx]
 */
export function buildBody(type, meta, ctx = {}) {
  if (!Object.prototype.hasOwnProperty.call(STORE_TYPES, type)) return null;
  const body = { site: "store", type, path: cleanPath(ctx.pathname), lang: cleanLang(ctx.lang) };
  const ref = refHost(ctx.referrer, ctx.ownHost);
  if (ref) body.ref = ref;
  const w = Math.round(Number(ctx.width));
  if (Number.isFinite(w) && w > 0 && w < 20000) body.w = w;
  const m = cleanMeta(type, meta);
  if (Object.keys(m).length) body.meta = m;
  return body;
}

/** ¿La persona pidió no ser medida? («No rastrear» o Global Privacy Control). */
export function doNotTrack(nav, win) {
  try {
    const v = [nav?.doNotTrack, win?.doNotTrack, nav?.msDoNotTrack];
    if (v.some((x) => x === "1" || x === 1 || x === "yes")) return true;
    return nav?.globalPrivacyControl === true;
  } catch { return false; }
}

/** ¿Se debe medir aquí? false en /admin*, portales de personal, localhost (sin bandera) y con «No rastrear». */
export function shouldTrack(env) {
  try {
    const { pathname = "/", hostname = "", dev = false, nav, win } = env || {};
    if (SKIP_PATH.test(pathname)) return false;
    if (LOCAL_HOST.test(hostname) && !dev) return false;
    if (doNotTrack(nav, win)) return false;
    return true;
  } catch { return false; }
}

let firstPage = true;
let appLang = "";
/** La pieza `Telemetry` de App.jsx le dice el idioma elegido en la tienda. */
export function setTelemetryLang(lang) { appLang = lang; }
/** Solo para pruebas: vuelve a «primera página de la visita». */
export function _resetTelemetry() { firstPage = true; appLang = ""; }

function liveEnv() {
  const w = typeof window !== "undefined" ? window : null;
  if (!w || !w.location) return null;
  const nav = typeof navigator !== "undefined" ? navigator : null;
  const viteDev = (() => { try { return import.meta.env?.VITE_TELEMETRY_DEV === "true"; } catch { return false; } })();
  return { pathname: w.location.pathname, hostname: w.location.hostname, dev: w.__OER_TELEMETRY_DEV__ === true || viteDev, nav, win: w };
}

/**
 * Manda un evento. Nunca lanza, no espera respuesta y no guarda nada en el navegador.
 * @param {string} type  pageview | product_view | add_to_cart | checkout_start | search | affiliate_signup_view
 * @param {object} [meta]  `{handle}` o `{has_results}` (lo demás se descarta)
 * @returns {boolean} true si se entregó al navegador para enviar
 */
export function track(type, meta) {
  try {
    const env = liveEnv();
    if (!env || !shouldTrack(env)) return false;
    const doc = typeof document !== "undefined" ? document : null;
    const isFirst = type === "pageview" && firstPage;
    const body = buildBody(type, meta, {
      pathname: env.pathname,
      // El referente solo cuenta en la primera página de la visita; en las siguientes sería el mismo y se contaría de más.
      referrer: isFirst ? doc?.referrer : "",
      ownHost: env.hostname,
      lang: appLang || doc?.documentElement?.lang || env.nav?.language,
      width: env.win.innerWidth,
    });
    if (!body) return false;
    if (type === "pageview") firstPage = false;
    const url = `${MEDUSA_URL}/telemetry/collect`;
    const data = JSON.stringify(body);
    // text/plain: es un tipo «simple» de CORS, no hace falta una consulta previa. El servidor acepta también application/json.
    if (env.nav && typeof env.nav.sendBeacon === "function") {
      try { if (env.nav.sendBeacon(url, new Blob([data], { type: "text/plain;charset=UTF-8" }))) return true; } catch { /* cae a fetch */ }
    }
    if (typeof fetch === "function") {
      fetch(url, { method: "POST", body: data, headers: { "content-type": "text/plain;charset=UTF-8" }, keepalive: true, credentials: "omit", mode: "cors", cache: "no-store" }).catch(() => {});
      return true;
    }
    return false;
  } catch { return false; }
}
