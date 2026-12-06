// «Solicitudes sin conexión» (API real /admin/offline-requests/*). Mismo molde
// que posApi.js: sin hook de idioma, los errores viajan como CLAVES
// adm.offreq.* y traduce quien pinta; el token de la sesión lo pone adminFetch.
// Sin caché a propósito: es una cola de trabajo que cambia al marcar estados.
// ── Mapa del módulo (FD · 6-dic-2026) ──
// Lee: GET /admin/offline-requests (rutas detectadas en el código; las de lectura pasan por useAdminQuery/adminCache)
// Escribe: POST /admin/offline-requests/:id, POST /admin/offline-requests/:id/status (toda escritura invalida la caché
//          por prefijo)
// Usa: adminApi.js
// Lo usan: OfflineRequests.jsx
import { adminFetch } from "./adminApi.js";

/** Estados de una solicitud sin conexión: nueva, contactada, convertida, descartada. */
export const OFFREQ_STATUSES = ["new", "contacted", "converted", "discarded"];
/** Filas por página de la lista de solicitudes sin conexión. */
export const OFFREQ_PAGE = 20;

/** Error con clave de traducción: 403 = rol sin acceso; 404 = servidor sin la ruta todavía. */
function offErr(e) {
  const status = e && e.status;
  const key = status === 403 ? "adm.offreq.forbidden" : status === 404 ? "adm.offreq.notAvailable" : e?.message === "adm.err.sessionExpired" ? "adm.err.sessionExpired" : "adm.offreq.loadFailed";
  const err = new Error(key);
  err.status = status || null;
  return err;
}
const call = async (path, options) => {
  try { return await adminFetch(path, options); } catch (e) { throw offErr(e); }
};

/** GET /admin/offline-requests?status=&limit=&offset= → { requests, count, counts, limit, offset }. */
export function listOfflineRequests({ status = "", limit = OFFREQ_PAGE, offset = 0 } = {}) {
  const p = new URLSearchParams();
  if (status) p.set("status", status);
  p.set("limit", String(limit));
  p.set("offset", String(offset));
  return call(`/admin/offline-requests?${p.toString()}`);
}
/** GET /admin/offline-requests/:id → { request } (con la receta solo si el servidor la da). */
export const fetchOfflineRequest = (id) => call(`/admin/offline-requests/${encodeURIComponent(id)}`);
/** POST /admin/offline-requests/:id/status → { request, changed }. Nunca borra. */
export const setOfflineRequestStatus = (id, status) =>
  call(`/admin/offline-requests/${encodeURIComponent(id)}/status`, { method: "POST", body: { status } });
