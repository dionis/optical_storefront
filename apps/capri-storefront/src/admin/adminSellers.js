// Dónde se usa: pestaña Vendedores de /admin — alta, edición, enlaces de
// referido y ventas por vendedor (backend: /admin/sellers*). Sin hook de idioma:
// devuelve datos o lanza AdminApiError con `reason` (el panel traduce).
// ── Mapa del módulo (FD · 6-dic-2026) ──
// Lee: GET /admin/sellers/stats (rutas detectadas en el código; las de lectura pasan por useAdminQuery/adminCache)
// Escribe: DELETE /admin/sellers/:id, PATCH /admin/sellers/:id, POST /admin/sellers, POST /admin/sellers/:id/rotate-link
//          (toda escritura invalida la caché por prefijo)
// Usa: adminApi.js
// Lo usan: AdminDashboard.jsx, ExecutiveHub.jsx, Referrals.jsx, Sellers.jsx, Team.jsx, adminReferrals.js,
//          sellerShared.jsx, pages/SellerDashboard.jsx
import { adminFetch } from "./adminApi.js";

/**
 * Llama a `POST /admin/sellers`. Al ser una escritura, quien la llama debe invalidar la caché de lo que
 * cambia.
 */
export const fetchSellers = ({ kind = "" } = {}) => adminFetch("/admin/sellers", kind ? { query: { kind } } : undefined);
/**
 * Llama a `POST /admin/sellers`. Al ser una escritura, quien la llama debe invalidar la caché de lo que
 * cambia.
 */
export const createSeller = (body) => adminFetch("/admin/sellers", { method: "POST", body });
/**
 * Llama a `PATCH /admin/sellers/:id`. Al ser una escritura, quien la llama debe invalidar la caché de lo que
 * cambia.
 */
export const updateSeller = (id, body) => adminFetch(`/admin/sellers/${encodeURIComponent(id)}`, { method: "PATCH", body });
/**
 * Llama a `DELETE /admin/sellers/:id`. Al ser una escritura, quien la llama debe invalidar la caché de lo que
 * cambia.
 */
export const deleteSeller = (id) => adminFetch(`/admin/sellers/${encodeURIComponent(id)}`, { method: "DELETE" });
/**
 * Llama a `POST /admin/sellers/:id/rotate-link`. Al ser una escritura, quien la llama debe invalidar la caché
 * de lo que cambia.
 */
export const rotateSellerLink = (id) => adminFetch(`/admin/sellers/${encodeURIComponent(id)}/rotate-link`, { method: "POST" });
/** Llama a `GET /admin/sellers/stats`. */
export const fetchSellerStats = ({ from = "", to = "", kind = "" } = {}) => adminFetch("/admin/sellers/stats", { query: { from, to, ...(kind ? { kind } : {}) } });

/**
 * Los enlaces del vendedor (referido, redes, panel) apuntan a la tienda desde
 * la que se abre esta página, no al STOREFRONT_URL del backend: un backend sin
 * esa variable (staging) los devuelve con http://localhost:5198. Se conserva la
 * ruta y la consulta (?ref=, ?t=), que es lo que firma y atribuye el servidor.
 */
export function onThisOrigin(seller) {
  if (!seller || typeof window === "undefined") return seller;
  const fix = (url) => {
    try { const u = new URL(url); return `${window.location.origin}${u.pathname}${u.search}${u.hash}`; } catch { return url; }
  };
  const social = seller.social_links ? Object.fromEntries(Object.entries(seller.social_links).map(([k, v]) => [k, fix(v)])) : seller.social_links;
  return {
    ...seller,
    ...(seller.referral_url ? { referral_url: fix(seller.referral_url) } : {}),
    ...(seller.dashboard_url ? { dashboard_url: fix(seller.dashboard_url) } : {}),
    social_links: social,
  };
}

/** Enlaces para compartir el referido en cada red (el texto va en el idioma del panel). */
export function shareLinks(url, text) {
  const u = encodeURIComponent(url);
  const tx = encodeURIComponent(`${text} ${url}`);
  return {
    whatsapp: `https://wa.me/?text=${tx}`,
    facebook: `https://www.facebook.com/sharer/sharer.php?u=${u}`,
    telegram: `https://t.me/share/url?url=${u}&text=${encodeURIComponent(text)}`,
    x: `https://twitter.com/intent/tweet?text=${tx}`,
    mail: `mailto:?subject=${encodeURIComponent(text)}&body=${tx}`,
  };
}

/** Copia un texto al portapapeles; devuelve true si se pudo. */
export async function copyText(text) {
  try { await navigator.clipboard.writeText(text); return true; } catch { return false; }
}
