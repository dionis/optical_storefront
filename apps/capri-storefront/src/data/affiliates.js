// Dónde se usa: /afiliados (registro), /afiliados/clave (nueva contraseña) y /promotor (acceso y panel de la promotora).
// Habla con las rutas públicas de F18 (`/store/affiliates/*`, `/store/promoter/password`). Reglas de seguridad:
//   · la contraseña viaja SOLO en el cuerpo de un POST: nunca en la URL, nunca en un log y nunca se guarda en el navegador;
//   · el token de acceso (el mismo del enlace del panel) se guarda en `sessionStorage` —no en `localStorage`— y se borra al salir;
//   · el cliente no manda porcentajes de comisión ni de descuento: los decide el servidor.
import { call } from "./referral.js";

const TOKEN_KEY = "rl_aff_token";

/** Token de la sesión de la promotora (solo esta pestaña). */
export function getAffiliateToken() {
  try { return sessionStorage.getItem(TOKEN_KEY) || ""; } catch { return ""; }
}
export function setAffiliateToken(token) {
  try { if (token) sessionStorage.setItem(TOKEN_KEY, token); else sessionStorage.removeItem(TOKEN_KEY); } catch { /* sin almacenamiento */ }
}
export function clearAffiliateToken() { setAffiliateToken(""); }

/** `GET /store/affiliates/config` → `{ signup_enabled, payout_methods, channels }`. */
export const fetchAffiliateConfig = () => call("/store/affiliates/config");

/**
 * `POST /store/affiliates/apply`. `website` es el campo trampa: va siempre en el cuerpo (vacío si es una persona).
 * Respuesta de éxito (también con email repetido): `{ ok: true, status: "received" }`.
 */
export const applyAffiliate = (body) => call("/store/affiliates/apply", { method: "POST", body });

/** `POST /store/affiliates/login { email, password }` → `{ token, name }`; 401 invalid · 403 pending/inactive · 429 locked (`e.reason`). */
export const loginAffiliate = (email, password) => call("/store/affiliates/login", { method: "POST", body: { email, password } });

/** `POST /store/affiliates/password/forgot { email }` → siempre `{ ok: true }`. */
export const forgotAffiliatePassword = (email) => call("/store/affiliates/password/forgot", { method: "POST", body: { email } });

/** `POST /store/affiliates/password/reset { token, password }` (el token del correo va en el cuerpo, no en la URL del POST). */
export const resetAffiliatePassword = (token, password) => call("/store/affiliates/password/reset", { method: "POST", body: { token, password } });

/** `POST /store/promoter/password?token=T { current?, password }`: poner o cambiar la contraseña desde el panel. */
export const changeAffiliatePassword = (token, body) => call(`/store/promoter/password?${new URLSearchParams({ token }).toString()}`, { method: "POST", body });

/** Medidor simple de contraseña: 0 (vacía) a 4. Solo orientativo; la regla real (10–128, ≠ email/nombre) la aplica el servidor. */
export function passwordStrength(pw) {
  const v = String(pw || "");
  if (!v) return 0;
  let n = 0;
  if (v.length >= 10) n += 1;
  if (v.length >= 14) n += 1;
  if (/[a-z]/.test(v) && /[A-Z]/.test(v)) n += 1;
  if (/\d/.test(v) && /[^A-Za-z0-9]/.test(v)) n += 1;
  return Math.max(1, Math.min(4, n));
}

/** Problema local de una contraseña nueva (clave de texto o null). El servidor revalida. */
export function passwordProblem(pw, { email = "", name = "" } = {}) {
  const v = String(pw || "");
  if (v.length < 10) return "aff.err.pwShort";
  if (v.length > 128) return "aff.err.pwLong";
  const low = v.trim().toLowerCase();
  if (low === String(email).trim().toLowerCase() || low === String(name).trim().toLowerCase()) return "aff.err.pwSame";
  return null;
}
