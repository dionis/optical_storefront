// Dónde se usa: main.jsx (al cargar /admin) y pages/AdminPage.jsx (al tener sesión).
// Arranque del panel EN PARALELO: antes, cada cosa esperaba a la anterior —
// bajar el trozo del panel, esperar a `version` y a `team/me`, y SOLO entonces
// el Ejecutivo pedía sus cifras (1.ª llamada a la API a los 8 s en producción).
// Aquí las lecturas salen en cuanto hay sesión, mientras los trozos todavía
// bajan, y con las mismas claves de caché que usan las pantallas: cuando la
// pantalla las pide, ya están hechas o en vuelo (una sola petición).
//
// Qué se adelanta y a quién:
//  · versión del backend y «quién soy»: a todos (van en la caché de 5 min).
//  · lo del Ejecutivo (cifras del período guardado, ventas, etapas, caja, tira
//    de pendientes y referencias): solo a dueño y superadmin, y solo si el panel
//    va a abrir en el Ejecutivo (sin `?tab=` o `?tab=exec`). Un vendedor nunca
//    dispara lecturas que su rol no puede ver. Se sabe el rol por la pista
//    guardada la última vez (`adm_role_hint`, solo ayuda a adelantarse: el
//    servidor sigue decidiendo) y, si no hay pista, en cuanto llega `team/me`.
// ── Mapa del módulo (FD · 6-dic-2026) ──
// Lee: GET /admin/team/me (rutas detectadas en el código; las de lectura pasan por useAdminQuery/adminCache)
// Usa: ExecutiveHub.jsx, adminApi.js, adminAuth.js, adminTeam.js, backendFeatures.js, bootQueries.js, periodStore.js
// Lo usan: main.jsx, pages/AdminPage.jsx
import { adminGet, getSession } from "./adminApi.js";
import { isDemoLogin } from "./adminAuth.js";
import { fetchMe } from "./adminTeam.js";
import { fetchBackendFeatures } from "./backendFeatures.js";
import { execBootReads } from "./bootQueries.js";
import { previousRangeOf, readPeriod } from "./periodStore.js";

const HINT_KEY = "adm_role_hint";
const ACTIVE_KEY = "adm_active_store";
const POS_KEY = "pos_store";
const lsGet = (k) => { try { return localStorage.getItem(k) || ""; } catch { return ""; } };

/** Pista del rol de esta cuenta en este navegador: { u: correo, owner: bool }. */
export function readRoleHint(user) {
  try {
    const h = JSON.parse(lsGet(HINT_KEY) || "null");
    return h && h.u && h.u === user ? h : null;
  } catch { return null; }
}
/**
 * Recuerda en localStorage si la última persona era dueño o no, para que el arranque pida primero las lecturas
 * correctas (solo una pista de rendimiento: el servidor decide los permisos).
 */
export function saveRoleHint(user, me) {
  try { localStorage.setItem(HINT_KEY, JSON.stringify({ u: user, owner: Boolean(me && me.is_admin !== false) })); } catch { /* noop */ }
}

/** La tienda con la que abrirá el panel (la misma regla de useStoreTheme: la elegida o la última del POS). */
const activeStore = () => lsGet(ACTIVE_KEY) || lsGet(POS_KEY) || "all";

/** ¿Abre el panel en el Ejecutivo? (`?tab=` ausente, `exec`, o los alias que llevan a él) */
function opensOnExec() {
  try {
    const tab = new URLSearchParams(window.location.search).get("tab");
    return !tab || tab === "exec";
  } catch { return false; }
}

let started = null;
function prefetchExec() {
  const { period, from, to } = readPeriod();
  const reads = execBootReads({ period, from, to, prevRange: previousRangeOf(period, { from, to }), storeId: activeStore() });
  for (const r of reads) adminGet(r.path, { query: r.query, ttl: r.ttl }).catch(() => {});
  // El trozo de código del Ejecutivo baja ya, sin esperar a que React lo pida.
  import("./ExecutiveHub.jsx").catch(() => {});
}

/** Idempotente por sesión: llamarlo dos veces (main.jsx y AdminPage) no repite nada. */
export function bootPrefetch() {
  const session = getSession();
  if (!session || isDemoLogin()) return;
  const key = `${session.user}|${session.exp || 0}`;
  if (started === key) return;
  started = key;
  fetchBackendFeatures().catch(() => {});
  const exec = opensOnExec();
  const hint = readRoleHint(session.user);
  if (exec && hint?.owner) prefetchExec();
  fetchMe()
    .then((me) => {
      saveRoleHint(session.user, me);
      if (exec && !hint && me && me.is_admin !== false) prefetchExec();
    })
    .catch(() => {});
}
