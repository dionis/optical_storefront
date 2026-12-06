// Dónde se usa: adminApi.js (`adminGet`), posApi.js (lecturas del POS),
// useStoreTheme.js (tiendas y contexto), AdminShell.jsx (`prefetchTab`) y toda
// pantalla que lea con `useCached`. Caché de LECTURAS del panel para que
// cambiar de pestaña no vuelva a esperar al servidor: lo que ya se leyó se
// pinta al instante y se refresca por detrás.
//
// Qué hace, en cuatro reglas:
//  · Una URL = una entrada { data, at }. En memoria (Map) y en sessionStorage
//    (`adm.cache:<url>`), así sobrevive a recargar la pestaña del navegador
//    pero muere con la sesión, como el token (adminApi.js).
//  · Dos lecturas de la misma URL a la vez = UNA petición (`inflight`).
//  · Stale-while-revalidate: con dato guardado se devuelve YA; si es más viejo
//    que `ttl`, se vuelve a pedir por detrás y se avisa a quien esté suscrito
//    (`useCached` se vuelve a pintar con el dato nuevo).
//  · `invalidate(prefix)` tras una mutación (cobro, etapa, cierre de caja,
//    aprobación): borra las entradas que empiezan por ese prefijo y vuelve a
//    pedir las que alguien tenga en pantalla.
//
//   const data = await cachedGet("/admin/pos/context", { ttl: 300_000 });
//   const { data, loading, error, refresh } = useCached("/admin/pos/sales?store=…", { ttl: 60_000 });
//   invalidate("/admin/pos/sales");       // tras cobrar
//   prefetch("/admin/sales-analytics/insights?from=…");
//
// El módulo no sabe pedir nada por sí mismo: adminApi.js le da el `fetcher`
// (la llamada autenticada) con `configureCache`. Así no hay import circular.
//
// Garantías (T20, regla de oro: la caché nunca enseña datos de otra persona ni
// datos viejos tras una escritura):
//  · `scope` (la persona de la sesión): cada entrada lleva el suyo y una lectura
//    con otro scope cuenta como «no hay nada».
//  · Una lectura que SALIÓ antes de una `invalidate` / `clearCache` y vuelve
//    después NO se guarda (época): si no, pisaría con el dato viejo lo que la
//    escritura acababa de borrar. Quien la esperaba sí recibe su respuesta.
//  · `invalidate` suelta también las peticiones en vuelo de esas URL: la
//    relectura que dispara es una petición NUEVA, no la vieja.
// ── Mapa del módulo (FD · 6-dic-2026) ──
// Lee: GET /admin/pos/context (rutas detectadas en el código; las de lectura pasan por useAdminQuery/adminCache)
// Lo usan: OmniSearch.jsx, StoreAccounts.jsx, StoreMonthStatement.jsx, StoreOrders.jsx, adminApi.js,
//          adminCache.test.mjs, backendFeatures.js, posApi.js y 4 más
// Regla: Se cachea solo lectura (GET) y por ruta+consulta; datos de personas (patient, customer, offline-requests,
//        order-board, start-map/detail (F13), ventas, y desde F10 el estado mensual, cuyo rastro «Entradas posteriores al mes» lleva notas de texto libre) van SOLO en memoria (MEMORY_ONLY), nunca en sessionStorage/localStorage.
// Regla: Toda escritura invalida por prefijo (invalidate([...]) con UNA llamada); las lecturas de caja y cobros usan
//        `fresh: true` (T20).
import { useCallback, useEffect, useRef, useState } from "react";

const LS_PREFIX = "adm.cache:";
const DEFAULT_TTL = 60_000;
/** Por encima de esto una entrada no se guarda en sessionStorage (cuota ~5 MB por origen). */
const MAX_PERSIST_BYTES = 400_000;

const mem = new Map(); // url → { data, at }
const inflight = new Map(); // url → Promise
const subs = new Map(); // url → Set<(entry) => void>
let fetcher = null;
let enabled = true;
/** Quién es la persona de la sesión: `() => string`. Sin función no hay scope (pruebas). */
let scopeFn = () => "";
/** Sube en cada invalidación o vaciado: una lectura anterior a ella no se guarda. */
let epoch = 0;

/** adminApi.js registra aquí la llamada autenticada: `(url) => Promise<data>`. */
export function configureCache({ fetcher: fn, enabled: on = true, scope } = {}) {
  if (typeof fn === "function") fetcher = fn;
  if (typeof scope === "function") scopeFn = scope;
  enabled = on;
}
const scopeNow = () => { try { return String(scopeFn() || ""); } catch { return ""; } };

const now = () => Date.now();
const readLs = (url) => {
  try {
    const raw = sessionStorage.getItem(LS_PREFIX + url);
    if (!raw) return null;
    const e = JSON.parse(raw);
    return e && typeof e.at === "number" ? e : null;
  } catch { return null; }
};
/** ¿La entrada es de la persona de ahora? (las anteriores a `scope` no llevan marca: se descartan si hay scope). */
const mine = (e) => (e.s || "") === scopeNow();
/**
 * Datos de personas (pacientes, recetas, clientes, nóminas, ventas y pedidos con nombre y teléfono) NUNCA se
 * guardan en sessionStorage: solo en memoria, y se van al recargar. Lo demás (cifras agregadas, catálogos de
 * referencia) sí puede persistir dentro de la pestaña.
 */
const MEMORY_ONLY = /patient|customer|prescription|payroll|payout|\/pos\/sales|order-board|start-map\/detail|\/sales-analytics\/sales|offline-requests|store-costs\/statement|\/team|\/sellers|cash/i;
const writeLs = (url, entry) => {
  if (MEMORY_ONLY.test(url)) return;
  try {
    const raw = JSON.stringify(entry);
    if (raw.length > MAX_PERSIST_BYTES) return;
    sessionStorage.setItem(LS_PREFIX + url, raw);
  } catch { /* cuota llena o navegación privada: queda solo en memoria */ }
};
const dropLs = (url) => { try { sessionStorage.removeItem(LS_PREFIX + url); } catch { /* noop */ } };

/** La entrada de una URL (memoria primero, sessionStorage después) o null. */
function entryOf(url) {
  const e = mem.get(url);
  if (e) {
    if (mine(e)) return e;
    mem.delete(url); dropLs(url);
    return null;
  }
  const ls = readLs(url);
  if (!ls) return null;
  if (!mine(ls)) { dropLs(url); return null; }
  mem.set(url, ls);
  return ls;
}

/** El dato guardado de una URL, sin pedir nada (undefined si no hay). */
export const peek = (url) => entryOf(url)?.data;

function notify(url, payload) {
  const set = subs.get(url);
  if (!set) return;
  for (const cb of [...set]) { try { cb(payload); } catch { /* un suscriptor roto no para a los demás */ } }
}

/** Pide (o reutiliza la petición en vuelo) y guarda. */
function load(url, fn) {
  const cur = inflight.get(url);
  if (cur) return cur;
  const startedAt = epoch;
  const sc = scopeNow();
  const p = Promise.resolve()
    .then(() => (fn || fetcher)(url))
    .then((data) => {
      if (inflight.get(url) === p) inflight.delete(url);
      // Salió antes de una escritura o de un cambio de sesión: se entrega a quien
      // la pidió, pero no se guarda ni se avisa (el dato puede ser el de antes).
      if (startedAt !== epoch || sc !== scopeNow()) return data;
      const entry = { data, at: now(), s: sc };
      mem.set(url, entry);
      writeLs(url, entry);
      notify(url, { data, error: null });
      return data;
    })
    .catch((err) => {
      if (inflight.get(url) === p) inflight.delete(url);
      if (startedAt === epoch) notify(url, { error: err });
      throw err;
    });
  inflight.set(url, p);
  return p;
}

/**
 * Lee una URL con caché. Con dato fresco (más joven que `ttl`) resuelve con
 * él sin pedir nada. Con dato pasado de TTL:
 *  · si quien llama puede repintarse solo (`swr: true` o `onFresh`), resuelve
 *    con él YA y refresca por detrás: al terminar llama a `onFresh(dato)` para
 *    que la pantalla se actualice (stale-while-revalidate);
 *  · si no, es como no tener nada: espera a la red. Una pantalla que no se
 *    entera del refresco no puede quedarse con un dato de hace horas.
 * Sin dato, pide y espera. `force` salta la caché (pero no la de-duplicación).
 * `fetcher` sustituye al global para esa llamada.
 */
export function cachedGet(url, { ttl = DEFAULT_TTL, force = false, fetcher: fn, swr = false, onFresh } = {}) {
  if (!enabled) return (fn || fetcher)(url);
  const e = force ? null : entryOf(url);
  if (!e) return load(url, fn);
  if (now() - e.at > ttl) {
    if (!swr && typeof onFresh !== "function") return load(url, fn);
    load(url, fn).then((d) => { if (typeof onFresh === "function") { try { onFresh(d); } catch { /* noop */ } } }, () => {});
  }
  return Promise.resolve(e.data);
}

/** Lee por adelantado (hover sobre una pestaña): nunca falla hacia fuera. */
export function prefetch(url, opts) {
  return cachedGet(url, opts).catch(() => undefined);
}

/**
 * Olvida las entradas cuya URL empieza por `prefix` ("" = todas) y vuelve a
 * pedir las que tengan a alguien suscrito, para que la pantalla abierta se
 * actualice sola tras la mutación.
 */
export function invalidate(prefix = "") {
  // F5: acepta VARIOS prefijos en una sola llamada (`after([...])` de posApi.js). Con una llamada por prefijo, la segunda
  // subía la época y descartaba las lecturas que la primera acababa de lanzar para la pantalla abierta: la caja se quedaba
  // con la cifra de antes de la escritura hasta el siguiente refresco.
  const prefixes = Array.isArray(prefix) ? prefix : [prefix];
  const hit = (k) => prefixes.some((p) => k.startsWith(p));
  epoch += 1;
  const keys = new Set();
  for (const k of mem.keys()) if (hit(k)) keys.add(k);
  try {
    for (let i = 0; i < sessionStorage.length; i++) {
      const k = sessionStorage.key(i);
      if (k && k.startsWith(LS_PREFIX) && hit(k.slice(LS_PREFIX.length))) keys.add(k.slice(LS_PREFIX.length));
    }
  } catch { /* noop */ }
  for (const k of keys) { mem.delete(k); dropLs(k); }
  // Las lecturas en vuelo de esas URL son anteriores a la escritura: se sueltan
  // (siguen para quien ya las espera, pero no se reutilizan ni se guardan).
  for (const k of [...inflight.keys()]) if (hit(k)) inflight.delete(k);
  for (const [k, set] of subs) if (hit(k) && set.size && fetcher) load(k).catch(() => {});
  return keys.size;
}

/** Al cerrar sesión: nada de una cuenta debe verse desde la siguiente. */
export function clearCache() {
  epoch += 1;
  mem.clear();
  inflight.clear();
  try {
    const dead = [];
    for (let i = 0; i < sessionStorage.length; i++) { const k = sessionStorage.key(i); if (k && k.startsWith(LS_PREFIX)) dead.push(k); }
    dead.forEach((k) => sessionStorage.removeItem(k));
  } catch { /* noop */ }
}

/** Suscribe a los cambios de una URL; devuelve la baja. */
export function subscribe(url, cb) {
  if (!subs.has(url)) subs.set(url, new Set());
  subs.get(url).add(cb);
  return () => { const set = subs.get(url); if (set) { set.delete(cb); if (!set.size) subs.delete(url); } };
}

/** Cuántas entradas hay en memoria (para medir en el banco de pruebas). */
export const cacheSize = () => mem.size;

/**
 * Hook: { data, loading, error, refresh }. `data` es lo guardado desde el
 * primer pintado (sin parpadeo al volver a una pestaña); `loading` solo es
 * true mientras no hay NADA que enseñar. `enabled: false` no pide (p. ej.
 * hasta tener el contexto). `refresh()` vuelve a pedir saltando la caché.
 */
export function useCached(url, { ttl = DEFAULT_TTL, enabled: on = true, fetcher: fn } = {}) {
  const key = on && url ? url : null;
  const [state, setState] = useState(() => {
    const e = key ? entryOf(key) : null;
    return { data: e ? e.data : undefined, error: null, loading: Boolean(key) && !e, url: key };
  });
  const fnRef = useRef(fn);
  fnRef.current = fn;
  useEffect(() => {
    if (!key) { setState((s) => (s.url === null && !s.loading ? s : { data: undefined, error: null, loading: false, url: null })); return undefined; }
    let alive = true;
    const e = entryOf(key);
    setState((s) => (s.url === key && s.data === e?.data && !s.loading === Boolean(e) ? s : { data: e ? e.data : undefined, error: null, loading: !e, url: key }));
    const off = subscribe(key, ({ data, error }) => {
      if (!alive) return;
      if (error) setState((s) => ({ ...s, error, loading: false }));
      else setState({ data, error: null, loading: false, url: key });
    });
    cachedGet(key, { ttl, fetcher: fnRef.current, swr: true })
      .then((data) => { if (alive) setState((s) => (s.data === data && !s.loading ? s : { data, error: null, loading: false, url: key })); })
      .catch((error) => { if (alive) setState((s) => ({ ...s, error, loading: false })); });
    return () => { alive = false; off(); };
  }, [key, ttl]);
  const refresh = useCallback(() => (key ? cachedGet(key, { force: true, fetcher: fnRef.current }).catch(() => undefined) : Promise.resolve()), [key]);
  return { data: state.data, loading: state.loading, error: state.error, refresh };
}

/**
 * Para pantallas que leen con `adminGet(..., { onFresh })`: `[rev, bump]`.
 * `bump` (de `onFresh`) sube `rev` UNA vez aunque lleguen varias lecturas a la
 * vez; `rev` va en las dependencias del efecto de lectura, que se repite y lee
 * ya lo nuevo de la caché. `isSilent(rev)` dice si esa repetición es por eso
 * (hay que cambiar las cifras sin vaciar ni atenuar la pantalla).
 */
export function useRefreshBump() {
  const [rev, setRev] = useState(0);
  const seen = useRef(0);
  const timer = useRef(0);
  const bump = useCallback(() => {
    if (timer.current) return;
    timer.current = setTimeout(() => { timer.current = 0; setRev((n) => n + 1); }, 40);
  }, []);
  useEffect(() => () => { if (timer.current) clearTimeout(timer.current); }, []);
  const isSilent = useCallback((r) => { const silent = seen.current !== r; seen.current = r; return silent; }, []);
  return [rev, bump, isSilent];
}
