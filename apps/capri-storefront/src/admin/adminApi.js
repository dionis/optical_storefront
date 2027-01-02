// Talking to the Medusa Admin API from the corporate panel.
//
// The panel used to be a client-side gate over localStorage demo data: any
// email and password got you in, and the numbers on screen were seeded fiction.
// This module replaces that with Medusa's own admin authentication — the same
// credentials that open the Medusa dashboard, verified server-side — so the
// panel shows the real store and the login is an actual security boundary.
//
// Why the base URL ignores VITE_MEDUSA_URL
// ----------------------------------------
// The Store API client (data/medusa.js) honours an absolute VITE_MEDUSA_URL and
// talks to the backend directly, which works because `storeCors` lists the
// storefront's origin. The admin and auth routes sit behind *different* CORS
// allowlists (`adminCors`, `authCors`), so pointing the browser straight at the
// backend would fail preflight on every deployment whose origin nobody
// remembered to add — including every Vercel preview URL, which are generated.
//
// So admin traffic always goes through the same-origin proxy: `/medusa/...` is
// rewritten to the backend by vercel.json in production and by the Vite dev
// proxy locally. The browser only ever calls its own origin, and there is no
// CORS to keep in sync. VITE_ADMIN_MEDUSA_URL overrides this for the unusual
// deployment that has no proxy in front of it.
// ── Mapa del módulo (FD · 6-dic-2026) ──
// Escribe: POST /auth/mfa/challenges/:id/verify, POST /auth/user/emailpass (toda escritura invalida la caché por
//          prefijo)
// Usa: adminCache.js
// Lo usan: AdminDashboard.jsx, AlertRules.jsx, AuditLog.jsx, BacklogStrip.jsx, CashReport.jsx, ExecutiveHub.jsx,
//          OmniSearch.jsx, OperationLog.jsx y 35 más
// Regla: Sesión en sessionStorage `oer_admin_session` (JWT con exp); 401 limpia la sesión; los errores del servidor
//        traen `reason` y se traducen con claves adm.err.*.

import { cachedGet, clearCache, configureCache, invalidate } from "./adminCache.js";

const env = (typeof import.meta !== "undefined" && import.meta.env) || {};

const ORIGIN =
  typeof window !== "undefined" && window.location ? window.location.origin : "";

// VITE_BACKEND_PROXY is set by scripts/vercel-build.sh from the branch (/medusa or
// /medusa-staging) and wins on Vercel, like in data/medusa.js.
export const ADMIN_API_URL = env.VITE_BACKEND_PROXY
  ? `${ORIGIN}${env.VITE_BACKEND_PROXY}`
  : (env.VITE_ADMIN_MEDUSA_URL && String(env.VITE_ADMIN_MEDUSA_URL).replace(/\/$/, "")) || `${ORIGIN}/medusa`;

// Same key and shape the panel has always used, so AdminPage.jsx keeps reading
// `session.user` without knowing the token behind it changed meaning.
const SESSION_KEY = "oer_admin_session";

/**
 * Thrown by adminFetch so callers can branch on the status instead of the copy.
 *
 * This module has no access to the language hook — it is not a component — so
 * it never produces user-facing prose. `reason` is a machine code (either ours
 * or the backend's) and `message` is either a dictionary KEY (`adm.err.*`) or,
 * for an unmapped server failure, the server's own English note. Whoever renders
 * decides the wording; see `stageErrorText` in adminOrders.js.
 */
export class AdminApiError extends Error {
  constructor(message, { status, reason, payload } = {}) {
    super(message);
    this.name = "AdminApiError";
    this.status = status;
    this.reason = reason;
    /** Full body, so callers can read extras like `next_stages`. */
    this.payload = payload ?? null;
  }
}

/* ─────────────────────────────  session  ───────────────────────────── */

/**
 * Read the expiry out of the JWT itself.
 *
 * Inventing our own "8 hours from login" would drift from whatever
 * `jwtExpiresIn` the backend is configured with: too long and the panel keeps
 * showing a logged-in shell that 401s on every click; too short and it logs the
 * owner out while the token was still perfectly good. The token knows.
 */
function jwtExpiry(token) {
  try {
    const [, payload] = String(token).split(".");
    const claims = JSON.parse(atob(payload.replace(/-/g, "+").replace(/_/g, "/")));
    return claims.exp ? claims.exp * 1000 : 0;
  } catch {
    return 0;
  }
}

function saveSession(user, token) {
  // A new login never inherits what the previous account had read.
  clearCache();
  const session = { user, token, exp: jwtExpiry(token) };
  try {
    sessionStorage.setItem(SESSION_KEY, JSON.stringify(session));
  } catch {
    /* private browsing — the session just won't survive a reload */
  }
  return session;
}

/**
 * Sesión del panel guardada en sessionStorage (`oer_admin_session`), o null si no hay o ya venció (el JWT
 * lleva `exp`).
 */
export function getSession() {
  try {
    const session = JSON.parse(sessionStorage.getItem(SESSION_KEY) || "null");
    if (!session || !session.token) return null;
    if (session.exp && Date.now() > session.exp) {
      clearSession();
      return null;
    }
    return session;
  } catch {
    return null;
  }
}

/**
 * Name of the window event the panel listens to (pages/AdminPage.jsx) when the
 * session stops being usable: `detail.kind` is "cleared" (a 401: the token was
 * revoked or expired, the storage is already empty) or "inactive" (a 403
 * `inactive`: the account was deactivated while this tab was open). Without it
 * the shell stayed painted — with the OWNER's menu, since `me` never loaded —
 * on top of requests that all failed (QA roles 5-nov-2026).
 */
export const SESSION_EVENT = "oer:admin-session";

function announce(kind) {
  if (typeof window === "undefined" || typeof window.dispatchEvent !== "function") return;
  try {
    window.dispatchEvent(new CustomEvent(SESSION_EVENT, { detail: { kind } }));
  } catch {
    /* noop */
  }
}

/** Borra la sesión guardada en sessionStorage (sin avisar al servidor; `logout` es la que lo hace todo). */
export function clearSession() {
  try {
    sessionStorage.removeItem(SESSION_KEY);
  } catch {
    /* noop */
  }
  // Token gastado o sesión cerrada: lo leído con él no debe verse desde la siguiente.
  clearCache();
  announce("cleared");
}

/* ─────────────────────────────  requests  ───────────────────────────── */

async function call(path, { method = "GET", body, token, query } = {}) {
  const url = new URL(`${ADMIN_API_URL}${path}`, ORIGIN || undefined);
  for (const [key, value] of Object.entries(query || {})) {
    if (value !== undefined && value !== null && value !== "") {
      url.searchParams.set(key, String(value));
    }
  }

  const headers = { "Content-Type": "application/json" };
  if (token) headers.Authorization = `Bearer ${token}`;

  let res;
  try {
    res = await fetch(url.toString(), {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    // Distinguishable from a 4xx so the UI can say "no connection" rather than
    // "wrong password" when the backend is simply down.
    throw new AdminApiError("adm.err.offline", { reason: "offline" });
  }

  let payload = null;
  try {
    payload = await res.json();
  } catch {
    payload = null;
  }

  if (!res.ok) {
    // A deactivated account: every /admin call answers this from now on, so the
    // page switches to the «access deactivated» card instead of erroring tab by tab.
    if (res.status === 403 && payload?.reason === "inactive" && token) announce("inactive");
    // `message` is the server's English developer note; `reason` is the code the
    // UI turns into translated copy. Callers should prefer the reason.
    throw new AdminApiError(payload?.message || `HTTP ${res.status}`, {
      status: res.status,
      reason: payload?.reason,
      payload,
    });
  }
  return payload;
}

/**
 * Authenticated call against `/admin/*`.
 *
 * A 401 means the token is spent, so the session is dropped here rather than
 * left for every caller to remember — otherwise the panel loops on failing
 * requests behind a shell that still looks logged in.
 */
/**
 * Authenticated GET of a binary resource (an image only the backend may read,
 * e.g. the photo of the patient wearing the frame). Returns a Blob; never
 * cached by the browser (the route answers `no-store`).
 */
export async function adminFetchBlob(path) {
  const session = getSession();
  if (!session) throw new AdminApiError("adm.err.sessionExpired", { status: 401 });
  let res;
  try {
    res = await fetch(new URL(`${ADMIN_API_URL}${path}`, ORIGIN || undefined).toString(), {
      headers: { Authorization: `Bearer ${session.token}` },
      cache: "no-store",
    });
  } catch {
    throw new AdminApiError("adm.err.offline", { reason: "offline" });
  }
  if (!res.ok) {
    let payload = null;
    try { payload = await res.json(); } catch { payload = null; }
    if (res.status === 401) clearSession();
    throw new AdminApiError(payload?.message || `HTTP ${res.status}`, { status: res.status, reason: payload?.reason, payload });
  }
  return res.blob();
}

/**
 * Authenticated multipart upload (a prescription photo for the OCR reader).
 * No Content-Type header: the browser sets the multipart boundary itself.
 */
export async function adminUpload(path, formData) {
  const session = getSession();
  if (!session) throw new AdminApiError("adm.err.sessionExpired", { status: 401 });
  let res;
  try {
    res = await fetch(new URL(`${ADMIN_API_URL}${path}`, ORIGIN || undefined).toString(), {
      method: "POST",
      headers: { Authorization: `Bearer ${session.token}` },
      body: formData,
    });
  } catch {
    throw new AdminApiError("adm.err.offline", { reason: "offline" });
  }
  let payload = null;
  try { payload = await res.json(); } catch { payload = null; }
  if (!res.ok) {
    if (res.status === 401) clearSession();
    throw new AdminApiError(payload?.message || `HTTP ${res.status}`, {
      status: res.status,
      reason: payload?.reason || payload?.error_code,
      payload,
    });
  }
  invalidate("");
  return payload;
}

async function adminFetchRaw(path, options = {}) {
  const session = getSession();
  if (!session) throw new AdminApiError("adm.err.sessionExpired", { status: 401 });
  try {
    return await call(path, { ...options, token: session.token });
  } catch (error) {
    if (error.status === 401) clearSession();
    throw error;
  }
}

/* ─────────────────────────────  read policy (T20)  ───────────────────────────── */

const MIN = 60_000;
/**
 * Qué GET guarda `adminFetch` por sí solo y cuánto tiempo vale lo guardado
 * (ruta EXACTA, sin consulta). Son datos de REFERENCIA: casi nunca cambian y las
 * pantallas los piden una y otra vez (la tienda activa, quién soy, el contexto
 * del punto de venta). Pasado el TTL se vuelve a pedir y se espera. Cualquier
 * escritura (adminFetch con POST/PUT/PATCH/DELETE) vacía TODO lo guardado.
 *
 * NO están aquí, a propósito (ante la duda no se cachea): caja y cierres
 * (/admin/pos/cash-sessions…), cobros y ventas sueltas (/admin/pos/sales/:id),
 * pedidos sueltos, interruptores y reglas editables (finanzas, precios,
 * costos, comisiones, impuestos, promociones, alertas, seguridad, equipo),
 * auditoría y registro, y todo lo que lleva fecha o búsqueda. Las listas de
 * TRABAJO (ventas, pedidos, insights, caja del Ejecutivo) las leen con
 * `adminGet` / `useCached` / posApi, que saltan la caché al pulsar «actualizar».
 */
export const READ_TTL = new Map([
  ["/admin/team/me", 5 * MIN],
  ["/admin/tenant/setup", 5 * MIN],
  ["/admin/establishments", 5 * MIN],
  ["/admin/sellers", 5 * MIN],
  ["/admin/costing/rules", 5 * MIN],
  ["/admin/pos/context", 5 * MIN],
  ["/admin/ai-usage/status", 5 * MIN],
  ["/admin/catalog/brands", 5 * MIN],
]);
const ttlOf = (path) => READ_TTL.get(String(path).split("?")[0]) || 0;
/** POST que solo calcula (no escribe nada): no vacía la caché. */
const READ_ONLY_POST = /^\/admin\/pos\/(quote|sales\/[^/?]+\/lines\/preview)(\?|$)/;

/**
 * Llamada autenticada contra `/admin/*` (misma firma de siempre).
 *  · GET de la tabla READ_TTL: caché + una sola petición por URL a la vez.
 *    `{ cache: false }` salta la caché (botones «actualizar») y guarda lo nuevo.
 *    `{ raw: true }` la ignora del todo (es lo que usan los `fetcher` de la propia
 *    caché; sin esto la caché se esperaría a sí misma).
 *  · Cualquier otro GET: directo, como antes.
 *  · POST/PUT/PATCH/DELETE: tras terminar (bien o mal) se vacía la caché
 *    entera; una escritura a medias no puede dejar datos viejos a la vista.
 */
export function adminFetch(path, options = {}) {
  const method = String(options.method || "GET").toUpperCase();
  if (method === "GET") {
    const ttl = options.raw || options.body !== undefined ? 0 : ttlOf(path);
    if (!ttl) return adminFetchRaw(path, options);
    return cachedGet(queryKey(path, options.query), { ttl, force: options.cache === false, fetcher: (key) => adminFetchRaw(key) });
  }
  const settle = () => { if (!READ_ONLY_POST.test(path)) invalidate(""); };
  return adminFetchRaw(path, options).then(
    (r) => { settle(); return r; },
    (e) => { settle(); throw e; }
  );
}

/* ─────────────────────────────  cached reads  ───────────────────────────── */

/**
 * `path` + `query` as one canonical string (sorted keys, empty values out):
 * the cache key, so two screens asking the same thing share one entry.
 */
export function queryKey(path, query) {
  const entries = Object.entries(query || {})
    .filter(([, v]) => v !== undefined && v !== null && v !== "")
    .map(([k, v]) => [k, String(v)])
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  if (!entries.length) return path;
  const qs = new URLSearchParams(entries).toString();
  return `${path}${path.includes("?") ? "&" : "?"}${qs}`;
}

// The cache only knows how to call us back: one authenticated GET per key
// (the raw call: going through adminFetch would ask the cache about itself).
// `scope` = who is signed in; an entry written for someone else never shows.
configureCache({ fetcher: (key) => adminFetchRaw(key), scope: () => getSession()?.user || "" });

/**
 * Cached GET (adminCache.js): what was read before is returned at once while
 * younger than `ttl`; older, it is returned at once ONLY when the caller passes
 * `onFresh(data)` (called when the background refresh lands, so the screen can
 * repaint) and otherwise the network is awaited. Identical concurrent
 * reads become one request. Mutations keep using `adminFetch` and call
 * `invalidate(prefix)` afterwards. `force` skips the cache.
 */
export function adminGet(path, { query, ttl, force, onFresh } = {}) {
  return cachedGet(queryKey(path, query), { ttl, force, onFresh });
}
export { invalidate as invalidateCache };

/* ─────────────────────────────  login  ───────────────────────────── */

// Held between the password step and the code step. Never persisted: it is a
// half-authenticated token that must not survive a reload.
let pendingMfa = null;

/**
 * Step one: email + password against Medusa.
 *
 * Returns `{ ok: true }` on a complete login, or `{ ok: true, mfa: true }` when
 * the backend wants a second factor — which the login form already renders a
 * step for, it was just never real before.
 */
export async function login(email, password) {
  const user = String(email || "").trim();
  if (!user || !password) {
    return { ok: false, error: "adm.err.needBoth" };
  }

  let data;
  try {
    data = await call("/auth/user/emailpass", {
      method: "POST",
      body: { email: user, password },
    });
  } catch (error) {
    if (error.reason === "offline") {
      return { ok: false, error: "adm.err.offline" };
    }
    // Medusa answers 401 for both "no such user" and "wrong password", and so
    // do we — telling them apart is how you enumerate accounts.
    if (error.status === 401 || error.status === 400) {
      return { ok: false, error: "adm.err.badCredentials" };
    }
    // The login rate limit (src/lib/security.ts): say so, or the person keeps
    // retrying a password that was right all along.
    if (error.status === 429) {
      return { ok: false, error: "adm.auth.tooMany" };
    }
    return { ok: false, error: "adm.err.auth" };
  }

  if (data?.mfa_required) {
    pendingMfa = {
      user,
      token: data.token,
      challengeId: data.mfa_challenge?.id,
      method: data.mfa_challenge?.methods?.[0] || "totp",
    };
    return { ok: true, mfa: true };
  }

  if (!data?.token) {
    return { ok: false, error: "adm.err.noSession" };
  }

  saveSession(user, data.token);
  return { ok: true };
}

/** Step two: the one-time code, when the backend asked for one. */
export async function verifyMfa(code) {
  if (!pendingMfa) return { ok: false, error: "adm.err.relogin" };
  const value = String(code || "").trim();
  if (!value) return { ok: false, error: "adm.err.needCode" };

  try {
    const data = await call(
      `/auth/mfa/challenges/${encodeURIComponent(pendingMfa.challengeId)}/verify`,
      {
        method: "POST",
        token: pendingMfa.token,
        body: { method: pendingMfa.method, code: value },
      }
    );
    if (!data?.token) return { ok: false, error: "adm.err.badCode" };
    saveSession(pendingMfa.user, data.token);
    pendingMfa = null;
    return { ok: true };
  } catch (error) {
    if (error.reason === "offline") {
      return { ok: false, error: "adm.err.offline" };
    }
    return { ok: false, error: "adm.err.badCode" };
  }
}

/** Cierra la sesión: borra la guardada, descarta un MFA pendiente y vacía la caché del panel. */
export function logout() {
  pendingMfa = null;
  clearSession();
  clearCache();
}
