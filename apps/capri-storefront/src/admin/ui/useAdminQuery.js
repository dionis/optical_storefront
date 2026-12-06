// ─────────────────────────────────────────────────────────────────────────────
// ui/useAdminQuery.js — leer una URL del panel con caché, sin repetir el patrón
// «loading / error / data / useEffect / cancelación» en cada pantalla.
//
// Para qué sirve
//   Hoy 43 archivos llaman a `adminGet` a mano (276 `useEffect` en admin/*.jsx) y
//   solo dos usan la caché con stale-while-revalidate del patrón T20
//   (adminCache.js). Este hook es la forma corta y única de hacerlo bien, con las
//   reglas permanentes del programa «Panel de premio»:
//     · SIN CEROS MIENTRAS CARGA: `loading` es true mientras no haya NADA que
//       enseñar → la pantalla pinta <Skeleton> (nunca «$0.00»).
//     · DATO ANTERIOR ATENUADO: al cambiar de período/tienda se conserva el dato
//       de la consulta anterior (`keepPrevious`) con `dim: true` hasta que llega
//       el nuevo, para que la pantalla no parpadee ni muestre ceros.
//     · ERROR CON «REINTENTAR»: `error` + `retry()`. Si ya había un dato se sigue
//       enseñando (`status: "stale"`) en vez de vaciar la pantalla.
//     · DE-DUPLICADO Y SWR: lo hace adminCache.js (dos lecturas de la misma URL
//       = una petición; `invalidate(prefijo)` tras una escritura vuelve a pedir
//       solo lo que esté en pantalla).
//
// Cuándo usarlo
//   Para toda lectura GET de una pantalla. Las escrituras siguen siendo
//   `adminFetch(..., { method })` + `invalidate("/admin/…")`.
//
// Ejemplo
//   const q = useAdminQuery("/admin/sales-analytics/insights", { params: { from, to, stores: storeId } });
//   if (q.loading) return <Skeleton kind="kpi" />;
//   if (q.status === "error") return <ErrorState error={q.error} onRetry={q.retry} />;
//   return <div className={q.dim ? "ux-dim" : ""}>{fmtMoney(q.data.totals.sales)}</div>;
//
// La lógica vive en `createQueryController` (sin React) para poder probarla con
// `node --test` (useAdminQuery.test.mjs); el hook es una envoltura fina.
// Importante: el fetcher autenticado lo registra adminApi.js con
// `configureCache`; este módulo no sabe pedir nada por sí mismo.
// ─────────────────────────────────────────────────────────────────────────────
// ── Mapa del módulo (FD · 6-dic-2026) ──
// Lee: GET /admin/sales-analytics/insights (rutas detectadas en el código; las de lectura pasan por
//      useAdminQuery/adminCache)
// Usa: adminCache.js
// Lo usan: ui/index.js, ui/useAdminQuery.test.mjs
import { useCallback, useEffect, useMemo, useRef, useSyncExternalStore } from "react";
import { cachedGet, peek, subscribe as cacheSubscribe } from "../adminCache.js";

/**
 * Arma la URL de una consulta con sus parámetros en orden alfabético (la misma
 * consulta siempre da la misma clave de caché) y sin los vacíos (`null`,
 * `undefined`, `""`). Una lista se une con comas.
 * @param {string} path ruta, p. ej. "/admin/pos/sales" (puede traer ya «?a=b»).
 * @param {Record<string, string|number|boolean|Array<string|number>|null|undefined>} [params]
 * @returns {string}
 */
export function buildQueryUrl(path, params) {
  const pairs = Object.entries(params || {})
    .filter(([, v]) => v !== null && v !== undefined && v !== "" && !(Array.isArray(v) && v.length === 0))
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(Array.isArray(v) ? v.join(",") : String(v))}`);
  if (!pairs.length) return path;
  return `${path}${path.includes("?") ? "&" : "?"}${pairs.join("&")}`;
}

/**
 * El estado visible de una consulta, en una palabra.
 *   idle        sin URL (consulta apagada con `enabled: false`)
 *   loading     primera carga: no hay nada que enseñar → <Skeleton>
 *   refreshing  hay dato y se está pidiendo otro → dato atenuado
 *   ready       dato al día
 *   stale       hay dato pero la última lectura falló → enseñar el dato + aviso y «Reintentar»
 *   error       falló y no hay nada que enseñar → <ErrorState>
 * @param {{url: string|null, data: unknown, error: unknown, fetching: boolean, placeholder: boolean}} s
 * @returns {"idle"|"loading"|"refreshing"|"ready"|"stale"|"error"}
 */
export function deriveStatus(s) {
  if (!s.url) return "idle";
  const has = s.data !== undefined;
  if (s.error) return has ? "stale" : "error";
  if (!has) return "loading";
  return s.fetching || s.placeholder ? "refreshing" : "ready";
}

/**
 * Controlador de UNA consulta (sin React). El hook crea uno por URL.
 * @param {string|null} url ya armada con `buildQueryUrl`; null = apagada.
 * @param {object} [o]
 * @param {number} [o.ttl=60000] milisegundos que el dato se considera fresco.
 * @param {(url: string) => Promise<any>} [o.fetcher] sustituye al global (pruebas).
 * @param {any} [o.previous] dato de la consulta anterior para enseñarlo atenuado mientras llega el nuevo.
 * @param {boolean} [o.fresh=false] F5 · regla T20: NUNCA servir lo guardado; cada montaje pide a la red (caja, cobros, aprobaciones).
 */
export function createQueryController(url, { ttl = 60_000, fetcher, previous, fresh = false } = {}) {
  const hit = url && !fresh ? peek(url) : undefined;
  let state = url
    ? { url, data: hit !== undefined ? hit : previous, error: null, fetching: hit === undefined, placeholder: hit === undefined && previous !== undefined }
    : { url: null, data: undefined, error: null, fetching: false, placeholder: false };
  const listeners = new Set();
  let alive = false;
  let offCache = null;

  const set = (patch) => {
    state = { ...state, ...patch };
    for (const l of [...listeners]) l(state);
  };
  const onData = (data) => {
    if (!alive) return;
    if (state.data === data && !state.fetching && !state.error && !state.placeholder) return; // nada que repintar
    set({ data, error: null, fetching: false, placeholder: false });
  };
  const onError = (error) => { if (alive) set({ error, fetching: false }); };

  return {
    /** El estado actual `{ url, data, error, fetching, placeholder }`. */
    getState: () => state,
    /** Avisa de cada cambio de estado; devuelve la baja. */
    subscribe(cb) { listeners.add(cb); return () => { listeners.delete(cb); }; },
    /** Empieza a leer (y a escuchar la caché: una `invalidate` de esa URL la vuelve a pedir sola). */
    start() {
      if (!url || alive) return;
      alive = true;
      offCache = cacheSubscribe(url, ({ data, error }) => (error ? onError(error) : onData(data)));
      cachedGet(url, { ttl, fetcher, swr: true, force: fresh }).then(onData, onError);
    },
    /** Deja de escuchar (al desmontar o cambiar de URL). */
    stop() { alive = false; if (offCache) { offCache(); offCache = null; } },
    /** Vuelve a pedir saltando la caché: el dato actual queda atenuado hasta que llegue. */
    refresh() {
      if (!url || !alive) return Promise.resolve();
      set({ fetching: true, error: null });
      return cachedGet(url, { force: true, fetcher }).then(onData, onError);
    },
  };
}

/**
 * Hook de lectura con caché y estados cuidados.
 * @param {string|null|undefined} path ruta de la API; vacía = consulta apagada.
 * @param {object} [o]
 * @param {Record<string, any>} [o.params] parámetros de la consulta (ver `buildQueryUrl`).
 * @param {number} [o.ttl=60000] frescura en ms.
 * @param {boolean} [o.enabled=true] false = no pide nada (p. ej. hasta tener el contexto).
 * @param {boolean} [o.keepPrevious=true] al cambiar de consulta, enseñar (atenuado) el dato anterior mientras llega el nuevo.
 * @param {boolean} [o.fresh=false] lecturas que NO se cachean entre escrituras (caja y cobros, regla T20 de F5): nunca se enseña lo guardado, siempre se pide.
 * @param {(data: any) => any} [o.select] transforma el dato (memoizado; pásala estable con useCallback o fuera del componente).
 * @param {(url: string) => Promise<any>} [o.fetcher] sustituye al global (pruebas).
 * @returns {{
 *   data: any, status: "idle"|"loading"|"refreshing"|"ready"|"stale"|"error",
 *   loading: boolean, refreshing: boolean, dim: boolean, stale: boolean,
 *   error: any, retry: () => Promise<void>, refresh: () => Promise<void>, url: string|null
 * }}
 *  `loading` = no hay NADA que enseñar (pinta <Skeleton>); `dim` = atenuar lo que se ve
 *  (dato de la consulta anterior o refresco en curso); `stale` = dato + última lectura fallida.
 */
export function useAdminQuery(path, { params, ttl = 60_000, enabled = true, keepPrevious = true, select, fetcher, fresh = false } = {}) {
  const url = enabled && path ? buildQueryUrl(path, params) : null;
  const lastData = useRef(undefined);
  const fetcherRef = useRef(fetcher);
  fetcherRef.current = fetcher;
  // El controlador se crea con la URL (y el dato anterior); en el primer render ya trae lo cacheado → sin parpadeo.
  const ctrl = useMemo(
    () => createQueryController(url, { ttl, fresh, previous: keepPrevious ? lastData.current : undefined, fetcher: fetcherRef.current ? (u) => fetcherRef.current(u) : undefined }),
    [url, ttl, keepPrevious, fresh], // eslint-disable-line react-hooks/exhaustive-deps
  );
  // useSyncExternalStore: el render siempre lee el estado MÁS NUEVO del controlador (sin desfases al cambiar de URL).
  const current = useSyncExternalStore(ctrl.subscribe, ctrl.getState, ctrl.getState);
  useEffect(() => {
    ctrl.start();
    return () => ctrl.stop();
  }, [ctrl]);
  if (current.data !== undefined && !current.placeholder) lastData.current = current.data;
  const data = useMemo(() => (current.data !== undefined && typeof select === "function" ? select(current.data) : current.data), [current.data, select]);
  const status = deriveStatus(current);
  const refresh = useCallback(() => ctrl.refresh(), [ctrl]);
  return {
    data,
    status,
    loading: status === "loading",
    refreshing: status === "refreshing",
    dim: status === "refreshing" || current.placeholder,
    stale: status === "stale",
    error: current.error,
    retry: refresh,
    refresh,
    url,
  };
}
