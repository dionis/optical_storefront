// Dónde se usa: pestaña Referidos / Promotores (/admin?tab=referrals) y portal
// público del promotor (/promotor). Sin hook de idioma: devuelve datos o lanza
// AdminApiError con `reason` (quien pinta traduce).
// ── Mapa del módulo (FD · 6-dic-2026) ──
// Lee: GET /admin/referrals/stats (rutas detectadas en el código; las de lectura pasan por useAdminQuery/adminCache)
// Escribe: DELETE /admin/referrals/:id, PATCH /admin/referrals/:id, POST /admin/referrals, POST /admin/referrals/:id,
//          POST /admin/referrals/:id/activity, POST /admin/referrals/:id/payouts, POST
//          /admin/referrals/:id/payouts/:id/void, POST /admin/referrals/:id/rotate-link y 1 más (toda escritura invalida
//          la caché por prefijo)
// Usa: adminApi.js, adminSellers.js, lib/imagePrep.js
// Lo usan: ReferralDetailPanel.jsx, Referrals.jsx, pages/SellerDashboard.jsx
import qrcode from "qrcode-generator";
import { adminFetch, adminUpload } from "./adminApi.js";
import { onThisOrigin } from "./adminSellers.js";
import { withSniffedType } from "../lib/imagePrep.js";

/**
 * Llama a `POST /admin/referrals`. Al ser una escritura, quien la llama debe invalidar la caché de lo que
 * cambia.
 */
export const fetchReferrals = () => adminFetch("/admin/referrals");
/**
 * Llama a `POST /admin/referrals/:id`. Al ser una escritura, quien la llama debe invalidar la caché de lo que
 * cambia.
 */
export const fetchReferral = (id) => adminFetch(`/admin/referrals/${encodeURIComponent(id)}`);
/**
 * Llama a `POST /admin/referrals`. Al ser una escritura, quien la llama debe invalidar la caché de lo que
 * cambia.
 */
export const createReferral = (body) => adminFetch("/admin/referrals", { method: "POST", body });
/**
 * Llama a `PATCH /admin/referrals/:id`. Al ser una escritura, quien la llama debe invalidar la caché de lo que
 * cambia.
 */
export const updateReferral = (id, body) => adminFetch(`/admin/referrals/${encodeURIComponent(id)}`, { method: "PATCH", body });
/**
 * Llama a `DELETE /admin/referrals/:id`. Al ser una escritura, quien la llama debe invalidar la caché de lo
 * que cambia.
 */
export const deleteReferral = (id) => adminFetch(`/admin/referrals/${encodeURIComponent(id)}`, { method: "DELETE" });
/**
 * Llama a `POST /admin/referrals/:id/rotate-link`. Al ser una escritura, quien la llama debe invalidar la
 * caché de lo que cambia.
 */
export const rotateReferralLink = (id) => adminFetch(`/admin/referrals/${encodeURIComponent(id)}/rotate-link`, { method: "POST" });
/**
 * Llama a `POST /admin/referrals/stats`. Al ser una escritura, quien la llama debe invalidar la caché de lo
 * que cambia.
 */
export const fetchReferralStats = ({ from = "", to = "" } = {}) => adminFetch("/admin/referrals/stats", { query: { from, to } });
/**
 * Llama a `POST /admin/referrals/:id/activity`. Al ser una escritura, quien la llama debe invalidar la caché
 * de lo que cambia.
 */
export const fetchReferralActivity = (id, { from = "", to = "", limit = 100 } = {}) =>
  adminFetch(`/admin/referrals/${encodeURIComponent(id)}/activity`, { query: { from, to, limit: String(limit) } });
/**
 * Llama a `POST /admin/referrals/:id/payouts`. Al ser una escritura, quien la llama debe invalidar la caché de
 * lo que cambia.
 */
export const fetchReferralPayouts = (id) => adminFetch(`/admin/referrals/${encodeURIComponent(id)}/payouts`);
/**
 * Llama a `POST /admin/referrals/:id/payouts`. Al ser una escritura, quien la llama debe invalidar la caché de
 * lo que cambia.
 */
export const createReferralPayout = (id, body) => adminFetch(`/admin/referrals/${encodeURIComponent(id)}/payouts`, { method: "POST", body });
/**
 * Llama a `POST /admin/referrals/:id/payouts/:payoutId/void`. Al ser una escritura, quien la llama debe
 * invalidar la caché de lo que cambia.
 */
export const voidReferralPayout = (id, payoutId, reason = "") =>
  adminFetch(`/admin/referrals/${encodeURIComponent(id)}/payouts/${encodeURIComponent(payoutId)}/void`, { method: "POST", body: { reason } });

/**
 * F18 · Ajustes del programa de afiliados. `GET /admin/referrals/settings` (se lee con o sin envoltorio `settings`) y
 * `PATCH /admin/referrals/settings` con las claves planas: affiliate_signup_enabled, affiliate_auto_approve,
 * affiliate_default_commission_pct, affiliate_default_discount_pct.
 */
export const fetchAffiliateSettings = () => adminFetch("/admin/referrals/settings");
export const saveAffiliateSettings = (body) => adminFetch("/admin/referrals/settings", { method: "PATCH", body });
/** `POST /admin/referrals/:id/approve { commission_pct?, customer_discount_pct? }` → aprobado y activo. */
export const approveReferral = (id, body = {}) => adminFetch(`/admin/referrals/${encodeURIComponent(id)}/approve`, { method: "POST", body });
/** `POST /admin/referrals/:id/reject` → rechazado e inactivo. */
export const rejectReferral = (id) => adminFetch(`/admin/referrals/${encodeURIComponent(id)}/reject`, { method: "POST", body: {} });

/** Canales canónicos del enlace único `/r/CODIGO/<canal>` (el mismo orden que el servidor). */
export const CHANNELS = ["facebook", "instagram", "tiktok", "youtube", "whatsapp", "x", "telegram", "email", "other"];

/** Lectura tolerante de los ajustes: con o sin envoltorio `settings`. */
export function readAffiliateSettings(res) {
  const s = res && typeof res === "object" ? (res.settings && typeof res.settings === "object" ? res.settings : res) : null;
  if (!s) return null;
  return {
    signup_enabled: s.affiliate_signup_enabled !== false,
    auto_approve: s.affiliate_auto_approve === true,
    default_commission_pct: Number(s.affiliate_default_commission_pct ?? 10),
    default_discount_pct: Number(s.affiliate_default_discount_pct ?? 0),
    discount_enabled: s.affiliate_discount_enabled === false ? false : s.affiliate_discount_enabled === true ? true : undefined,
  };
}

/**
 * El enlace de un promotor y el de cada canal. Usa lo que manda el servidor (`link`, `links_by_channel`) y, si falta (servidor sin
 * redesplegar), lo arma con la misma regla: `<origen>/r/CODIGO` y `<origen>/r/CODIGO/<canal>`.
 */
export function promoterLinks(p, origins = []) {
  if (!p) return { link: "", byChannel: {} };
  const origin = String(p.storefront_origin || shortOrigin(origins) || (typeof window !== "undefined" ? window.location.origin : "")).replace(/\/$/, "");
  const link = p.link || `${origin}/r/${p.code}`;
  const given = p.links_by_channel && typeof p.links_by_channel === "object" ? p.links_by_channel : {};
  const byChannel = Object.fromEntries(CHANNELS.map((c) => [c, given[c] || `${link.replace(/\/$/, "")}/${c}`]));
  return { link, byChannel };
}

/** Origen público de la tienda para el enlace de afiliados (`<origen>/afiliados`). */
export function affiliatesUrl(origins = []) {
  const origin = String(shortOrigin(origins) || (typeof window !== "undefined" ? window.location.origin : "")).replace(/\/$/, "");
  return `${origin}/afiliados`;
}

/**
 * El origen más corto de la tienda: si la lista trae `https://www.x` y también `https://x`, gana el segundo (enlaces sencillos,
 * la misma regla que aplica el servidor a los enlaces de cada promotor).
 */
export function shortOrigin(origins = []) {
  const first = String(origins[0] || "");
  const bare = first.replace(/^(https?:\/\/)www\./i, "$1");
  return bare !== first && origins.includes(bare) ? bare : first;
}

/** Mensaje para enviar el enlace al promotor: `wa.me` (a su celular) y `mailto:` (a su correo). */
export function promoterShareLinks(p, link, text) {
  const digits = String(p?.phone || "").replace(/\D/g, "");
  const wa = digits ? `https://wa.me/${digits.length === 10 ? `1${digits}` : digits}?text=${encodeURIComponent(`${text} ${link}`)}` : null;
  const mail = p?.email ? `mailto:${encodeURIComponent(p.email)}?subject=${encodeURIComponent(text)}&body=${encodeURIComponent(`${text}\n${link}`)}` : null;
  return { wa, mail };
}

export { onThisOrigin };

/**
 * Preserves explicit `storefront_origin` on promoter links; only rewrites
 * `localhost` URLs (unconfigured staging) to `window.location.origin`.
 */
export function fixPromoterOrigin(p) {
  if (!p || typeof window === "undefined") return p;
  if (p.storefront_origin) return p;
  const fixLocal = (url) => {
    try {
      const u = new URL(url);
      if (u.hostname === "localhost" || u.hostname === "127.0.0.1") {
        return `${window.location.origin}${u.pathname}${u.search}${u.hash}`;
      }
      return url;
    } catch {
      return url;
    }
  };
  const social = p.social_links
    ? Object.fromEntries(Object.entries(p.social_links).map(([k, v]) => [k, fixLocal(v)]))
    : p.social_links;
  return {
    ...p,
    ...(p.referral_url ? { referral_url: fixLocal(p.referral_url) } : {}),
    ...(p.short_url ? { short_url: fixLocal(p.short_url) } : {}),
    ...(p.dashboard_url ? { dashboard_url: fixLocal(p.dashboard_url) } : {}),
    ...(p.promoter_dashboard_url ? { promoter_dashboard_url: fixLocal(p.promoter_dashboard_url) } : {}),
    social_links: social,
  };
}

/**
 * Downscales and re-encodes a profile photo in the browser (JPEG <= 512px) so
 * phone camera photos (HEIC/10MB+) upload reliably as small avatars.
 * Uses `withSniffedType` first for typeless mobile camera captures.
 */
export async function prepareProfilePhoto(rawFile) {
  if (!rawFile) return rawFile;
  const file = await withSniffedType(rawFile);
  if (["image/jpeg", "image/png", "image/webp"].includes(file.type) && file.size <= 350 * 1024) {
    return file;
  }
  try {
    const bmp = typeof createImageBitmap === "function"
      ? await createImageBitmap(file, { imageOrientation: "from-image" }).catch(() => createImageBitmap(file))
      : null;
    if (!bmp) return file;
    const maxEdge = 512;
    const scale = Math.min(1, maxEdge / Math.max(bmp.width, bmp.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(bmp.width * scale));
    canvas.height = Math.max(1, Math.round(bmp.height * scale));
    const ctx = canvas.getContext("2d");
    if (!ctx) return file;
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(bmp, 0, 0, canvas.width, canvas.height);
    bmp.close?.();
    const blob = await new Promise((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.86));
    if (!blob) return file;
    const name = file.name ? file.name.replace(/\.[^.]+$/, "") + ".jpg" : "avatar.jpg";
    return new File([blob], name, { type: "image/jpeg", lastModified: Date.now() });
  } catch {
    return file;
  }
}

/** Llama a `GET /admin/referrals/photo`. */
export async function uploadReferralPhoto(rawFile) {
  const file = await prepareProfilePhoto(rawFile);
  const fd = new FormData();
  fd.append("file", file, file.name || "avatar.jpg");
  return adminUpload("/admin/referrals/photo", fd);
}

/** Pure SVG QR tag using `qrcode-generator` (already in package.json). */
export function qrSvgMarkup(url, cellSize = 6) {
  const qr = qrcode(0, "M");
  qr.addData(String(url || ""));
  qr.make();
  return qr.createSvgTag({ cellSize, margin: 2, scalable: true });
}

/** Descarga el código QR de un enlace de referido como archivo SVG. */
export function downloadQrSvg(url, filename = "referral-qr.svg") {
  const svg = qrSvgMarkup(url, 8);
  const blob = new Blob([svg], { type: "image/svg+xml;charset=utf-8" });
  const href = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = href;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(href);
}
