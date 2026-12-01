// Dónde se usa: App.jsx (captura `?ref=CODIGO` o `/r/CODIGO`), ReferralBanner.jsx,
// MedusaCheckout.jsx (`cart.metadata.seller_code` + `seller_source` + `referral_session_key`)
// y la página pública /promotor (y /vendedor).
//
// La ventana de atribución la define el servidor por promotor (por defecto 30 días,
// o `null` para duración indefinida sin vencimiento).
import { MEDUSA_URL, MEDUSA_PUBLISHABLE_KEY } from "./medusa.js";

const KEY = "rl_ref";
const SESSION_KEY = "rl_ref_sid";
const DEFAULT_TTL_MS = 30 * 864e5;
export const REFERRAL_EVENT = "rl:referral-updated";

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
    const rawSrc = q.get("src") || q.get("utm_source") || "";
    const src = String(rawSrc).trim().toLowerCase().replace(/[^a-z0-9]/g, "").slice(0, 20) || "link";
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
      dismissed: same ? Boolean(prev.dismissed) : false,
    };
    localStorage.setItem(KEY, JSON.stringify(entry));
    notifyUpdated();
    const dedup = `${code}:${src}:${sessionKey}`;
    if (!trackedInTab.has(dedup)) {
      trackedInTab.add(dedup);
      const refHost = (() => {
        try { return document.referrer ? new URL(document.referrer).hostname : null; } catch { return null; }
      })();
      trackReferralVisit({
        code,
        src,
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

async function call(path, init = {}) {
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
