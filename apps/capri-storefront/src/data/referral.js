// Dónde se usa: App.jsx (captura `?ref=CODIGO` o `/r/CODIGO`), ReferralBanner.jsx,
// MedusaCheckout.jsx (`cart.metadata.seller_code` + `seller_source` + `referral_session_key`)
// y la página pública /promotor (y /vendedor).
//
// La ventana de atribución la define el servidor por promotor (por defecto 30 días,
// o `null` para duración indefinida sin vencimiento).
import { MEDUSA_URL, MEDUSA_PUBLISHABLE_KEY } from "./medusa.js";

const KEY = "rl_ref";
const SESSION_KEY = "rl_ref_sid";
const DISC_KEY = "rl_ref_disc";
const DEFAULT_TTL_MS = 30 * 864e5;
export const REFERRAL_EVENT = "rl:referral-updated";

// F18 · Canales canónicos del enlace único (`/r/CODIGO/<canal>`). Sin canal = «link». Espejo de `normalizeChannel` del servidor.
export const CHANNELS = ["facebook", "instagram", "tiktok", "youtube", "whatsapp", "x", "telegram", "email", "other"];
const CHANNEL_ALIASES = { fb: "facebook", ig: "instagram", tt: "tiktok", yt: "youtube", wa: "whatsapp", tw: "x", twitter: "x", tg: "telegram", mail: "email" };
const HOST_CHANNEL = {
  "facebook.com": "facebook", "www.facebook.com": "facebook", "m.facebook.com": "facebook", "l.facebook.com": "facebook",
  "instagram.com": "instagram", "www.instagram.com": "instagram", "l.instagram.com": "instagram",
  "tiktok.com": "tiktok", "www.tiktok.com": "tiktok", "youtube.com": "youtube", "www.youtube.com": "youtube", "m.youtube.com": "youtube", "youtu.be": "youtube",
  "t.co": "x", "x.com": "x", "twitter.com": "x", "wa.me": "whatsapp", "web.whatsapp.com": "whatsapp", "t.me": "telegram",
};

/** Canal canónico de un texto de enlace (`tiktok`, `TT`, `yt`…) o de la página de origen. Sin canal → «link»; un canal desconocido → «other». */
export function normalizeChannel(raw, referrerHost = null) {
  const v = String(raw ?? "").trim().toLowerCase().replace(/[^a-z0-9]/g, "").slice(0, 20);
  if (v && v !== "link") {
    const c = CHANNEL_ALIASES[v] || v;
    return CHANNELS.includes(c) ? c : "other";
  }
  const h = String(referrerHost || "").trim().toLowerCase();
  return HOST_CHANNEL[h] || "link";
}

function randomSessionKey() {
  try {
    if (typeof crypto !== "undefined" && crypto.randomUUID) return crypto.randomUUID();
  } catch { /* noop */ }
  return `rs_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 12)}`;
}

export function getReferralSessionKey() {
  try {
    const saved = readRaw()?.session_key;
    if (saved) return saved;
    let k = sessionStorage.getItem(SESSION_KEY);
    if (!k) {
      k = randomSessionKey();
      sessionStorage.setItem(SESSION_KEY, k);
    }
    return k;
  } catch {
    return randomSessionKey();
  }
}

function readRaw() {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) || "null");
    if (!raw || !raw.code) return null;
    // Backward compatibility: legacy entries without `expires_at` used 30-day `at`.
    if (raw.expires_at === undefined) {
      if (Date.now() - (raw.at || 0) > DEFAULT_TTL_MS) {
        localStorage.removeItem(KEY);
        return null;
      }
      return raw;
    }
    // `expires_at === null` means indefinite attribution (never expires).
    if (raw.expires_at !== null && Date.now() > raw.expires_at) {
      localStorage.removeItem(KEY);
      return null;
    }
    return raw;
  } catch {
    return null;
  }
}

function notifyUpdated() {
  try { window.dispatchEvent(new CustomEvent(REFERRAL_EVENT)); } catch { /* noop */ }
}

const trackedInTab = new Set();

export function captureReferral(search, opts = {}) {
  try {
    const q = new URLSearchParams(search || "");
    const rawCode = opts.codeOverride || q.get("ref") || "";
    const code = String(rawCode).trim().toUpperCase();
    if (!/^[A-Z0-9]{3,12}$/.test(code)) return null;
    const rawSrc = opts.channel || q.get("src") || q.get("utm_source") || "";
    const refHost = (() => {
      try { return document.referrer ? new URL(document.referrer).hostname : null; } catch { return null; }
    })();
    const src = normalizeChannel(rawSrc, refHost);
    const prev = readRaw();
    const same = prev && prev.code === code && prev.src === src;
    const sessionKey = (same && prev.session_key) || getReferralSessionKey();
    const entry = {
      code,
      src,
      session_key: sessionKey,
      at: Date.now(),
      expires_at: same ? prev.expires_at : Date.now() + DEFAULT_TTL_MS,
      name: same ? prev.name || null : null,
      photo_url: same ? prev.photo_url || null : null,
      discount_pct: same ? prev.discount_pct ?? null : null,
      dismissed: same ? Boolean(prev.dismissed) : false,
    };
    localStorage.setItem(KEY, JSON.stringify(entry));
    notifyUpdated();
    const dedup = `${code}:${src}:${sessionKey}`;
    if (!trackedInTab.has(dedup)) {
      trackedInTab.add(dedup);
      trackReferralVisit({
        code,
        src: src === "link" ? "" : src,
        path: opts.pathname || (typeof window !== "undefined" ? window.location.pathname : "/"),
        session_key: sessionKey,
        referrer_host: refHost,
      }).then((res) => {
        const s = res?.seller;
        if (!s) return;
        const cur = readRaw();
        if (!cur || cur.code !== s.code) return;
        const days = s.attribution_days;
        const expires_at = days === null ? null : Date.now() + Math.max(1, Number(days) || 30) * 864e5;
        localStorage.setItem(KEY, JSON.stringify({
          ...cur,
          name: s.name || cur.name || null,
          photo_url: s.photo_url || cur.photo_url || null,
          // F18: el porcentaje lo decide el servidor; aquí solo se guarda para anunciarlo (el carrito lo recibe del servidor).
          discount_pct: pctOf(res?.discount_pct ?? s.discount_pct ?? s.customer_discount_pct),
          attribution_days: days,
          expires_at,
        }));
        notifyUpdated();
      }).catch(() => {});
    }
    return code;
  } catch {
    return null;
  }
}

function pctOf(v) {
  const n = Number(v);
  return Number.isFinite(n) && n > 0 && n <= 100 ? n : null;
}

export function getReferral() {
  return readRaw()?.code ?? null;
}

export function getReferralMeta() {
  return readRaw();
}

export function dismissReferralBanner() {
  try {
    const raw = readRaw();
    if (!raw) return;
    localStorage.setItem(KEY, JSON.stringify({ ...raw, dismissed: true }));
    notifyUpdated();
  } catch { /* noop */ }
}

/** Red social que trajo al cliente (va con el código en el carrito). */
export function getReferralSource() {
  return readRaw()?.src || null;
}

/**
 * Metadata del carrito para atribuir la compra: código, canal y sesión. `seller_source` se conserva por compatibilidad con
 * el servidor anterior; `referral_source` es el canal canónico de F18. Sin referido activo, nada.
 */
export function referralMetadata() {
  const code = getReferral();
  if (!code) return {};
  const src = getReferralSource() || "link";
  return { seller_code: code, seller_source: src, referral_source: src, referral_session_key: getReferralSessionKey() };
}

/**
 * Descuento del enlace: pide al servidor que lo aplique al carrito (`POST /store/affiliates/discount { cart_id }`). El cliente
 * NUNCA manda el porcentaje. Mejor esfuerzo: si falla o el servidor aún no tiene la ruta, la compra sigue igual. Una vez por
 * carrito, código y canal (se recuerda en sessionStorage).
 * @returns {Promise<object|null>} la respuesta del servidor o null.
 */
export async function applyReferralDiscount(cartId, { force = false } = {}) {
  const m = readRaw();
  if (!m?.code || !cartId || m.discount_pct === 0) return null;
  const sig = `${cartId}:${m.code}:${m.src || "link"}`;
  try { if (!force && sessionStorage.getItem(DISC_KEY) === sig) return null; } catch { /* sin almacenamiento */ }
  try {
    const res = await call("/store/affiliates/discount", { method: "POST", body: { cart_id: cartId } });
    try { sessionStorage.setItem(DISC_KEY, sig); } catch { /* sin almacenamiento */ }
    const pct = pctOf(res?.discount_pct ?? res?.applied_pct);
    if (pct !== null && pct !== m.discount_pct) {
      try { localStorage.setItem(KEY, JSON.stringify({ ...readRaw(), discount_pct: pct })); notifyUpdated(); } catch { /* noop */ }
    }
    return res;
  } catch {
    return null;
  }
}

export async function call(path, init = {}) {
  const headers = { ...(init.headers || {}) };
  if (MEDUSA_PUBLISHABLE_KEY) headers["x-publishable-api-key"] = MEDUSA_PUBLISHABLE_KEY;
  if (init.body && !(init.body instanceof FormData) && !headers["Content-Type"]) {
    headers["Content-Type"] = "application/json";
  }
  const res = await fetch(`${MEDUSA_URL}${path}`, {
    ...init,
    headers,
    body: init.body && !(init.body instanceof FormData) && typeof init.body !== "string" ? JSON.stringify(init.body) : init.body,
  });
  let payload = null;
  try { payload = await res.json(); } catch { payload = null; }
  if (!res.ok) {
    const e = new Error(payload?.message || `HTTP ${res.status}`);
    e.status = res.status;
    e.reason = payload?.reason;
    e.payload = payload;
    throw e;
  }
  return payload;
}

export function trackReferralVisit(body) {
  return call("/store/referrals/track", { method: "POST", body });
}

/** Panel del vendedor/promotor: accesos, ventas atribuidas y pagos. */
export function fetchSellerDashboard(token, { from = "", to = "" } = {}) {
  const q = new URLSearchParams({ token });
  if (from) q.set("from", from);
  if (to) q.set("to", to);
  return call(`/store/seller-dashboard?${q.toString()}`);
}

export function updatePromoterProfile(token, body) {
  const q = new URLSearchParams({ token });
  return call(`/store/promoter/profile?${q.toString()}`, { method: "PATCH", body });
}

export function uploadPromoterPhoto(token, file) {
  const q = new URLSearchParams({ token });
  const fd = new FormData();
  fd.append("file", file);
  return call(`/store/promoter/photo?${q.toString()}`, { method: "POST", body: fd });
}
