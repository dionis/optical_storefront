// Dónde se usa: /afiliados (registro: «¿Cómo quieres cobrar?») y /promotor («Mis pagos»). F19 (7-dic-2026): pagos automáticos a afiliadas con Stripe.
// Contrato del servidor: SPEC-F19 · Parte S (S3). Reglas de seguridad de este archivo:
//   · el frente NUNCA calcula ni envía el importe de un pago: solo manda la PREFERENCIA de cobro (día, día de la semana o umbral);
//   · nunca se piden ni se muestran datos bancarios: la conexión ocurre en la página alojada por Stripe (el servidor da la dirección);
//   · el token (el mismo del enlace del panel) va en la dirección como en el resto de `/store/promoter/*`; la contraseña no interviene aquí.
// Lee: GET /store/promoter/stripe/status · Escribe: POST /store/promoter/stripe/connect, POST /store/promoter/stripe/dashboard,
//      PATCH /store/promoter/payout-pref, y `payout_pref` dentro de POST /store/affiliates/apply.
// Lo usan: components/PayoutPrefPicker.jsx, pages/Affiliates.jsx, pages/PromoterPayouts.jsx, pages/PromoterPortal.jsx
import { call } from "./referral.js";

const withToken = (path, token) => `${path}?${new URLSearchParams({ token }).toString()}`;

/** `POST /store/promoter/stripe/connect?token=` → `{ url }` (Account Link de Stripe; caduca, no se guarda). */
export const connectStripe = (token) => call(withToken("/store/promoter/stripe/connect", token), { method: "POST", body: {} });
/** `GET /store/promoter/stripe/status?token=` → `{ status: not_started|pending|complete, payouts_enabled, requirements_due }`. */
export const fetchStripeStatus = (token) => call(withToken("/store/promoter/stripe/status", token));
/** `POST /store/promoter/stripe/dashboard?token=` → `{ url }` (Login Link de Stripe Express para ver sus depósitos). */
export const openStripeDashboard = (token) => call(withToken("/store/promoter/stripe/dashboard", token), { method: "POST", body: {} });
/** `PATCH /store/promoter/payout-pref?token= { schedule, day? | weekday? | threshold_cents? }`. */
export const savePayoutPref = (token, body) => call(withToken("/store/promoter/payout-pref", token), { method: "PATCH", body });

/** Solo se sigue una dirección https (la de Stripe). Nunca una `javascript:` ni una relativa que alguien haya colado en la respuesta. */
export function safeStripeUrl(u) {
  try {
    const x = new URL(String(u || ""));
    return x.protocol === "https:" ? x.toString() : "";
  } catch { return ""; }
}

export const SCHEDULES = ["monthly", "weekly", "threshold"];
/** Valor inicial que usa el servidor: mensual, día 1. */
export const DEFAULT_PREF = Object.freeze({ schedule: "monthly", day: 1 });
export const DAYS = Array.from({ length: 28 }, (_, i) => i + 1);
export const WEEKDAYS = [1, 2, 3, 4, 5, 6, 7]; // lunes = 1

/** Lee la preferencia que manda el servidor; algo ilegible → null (la pantalla enseña la de serie, sin inventar). */
export function readPref(raw) {
  if (!raw || typeof raw !== "object") return null;
  const schedule = SCHEDULES.includes(raw.schedule) ? raw.schedule : null;
  if (!schedule) return null;
  const day = Number(raw.day), weekday = Number(raw.weekday), thr = Number(raw.threshold_cents ?? (raw.threshold != null ? Number(raw.threshold) * 100 : NaN));
  return {
    schedule,
    day: Number.isInteger(day) && day >= 1 && day <= 28 ? day : 1,
    weekday: Number.isInteger(weekday) && weekday >= 1 && weekday <= 7 ? weekday : 1,
    threshold_cents: Number.isFinite(thr) && thr > 0 ? Math.round(thr) : null,
  };
}

/** El estado del formulario (valores como texto) a partir de lo guardado o lo de serie. */
export function prefToForm(pref) {
  const p = readPref(pref) || { ...DEFAULT_PREF, day: 1, weekday: 1, threshold_cents: null };
  return { schedule: p.schedule, day: String(p.day ?? 1), weekday: String(p.weekday ?? 1), threshold: p.threshold_cents ? (p.threshold_cents / 100).toFixed(2).replace(/\.00$/, "") : "" };
}

/** Dólares escritos por la persona («25», «25.5») → centavos enteros. Vacío o inválido → null. Es el UMBRAL que ELIGE la afiliada, no un pago. */
export function dollarsToCents(v) {
  const s = String(v ?? "").trim().replace(",", ".");
  if (!/^\d+(\.\d{1,2})?$/.test(s)) return null;
  const c = Math.round(Number(s) * 100);
  return Number.isSafeInteger(c) ? c : null;
}

/**
 * El problema del formulario (clave de texto `aff.pay.err.*`) o null. El servidor revalida: umbral ≥ mínimo por pago y ≤ tope por pago.
 * @param {{schedule:string, day:string, weekday:string, threshold:string}} f
 * @param {{ minCents?: number|null, maxCents?: number|null }} [lim]
 */
export function prefProblem(f, { minCents = null, maxCents = null } = {}) {
  if (!SCHEDULES.includes(f?.schedule)) return "aff.pay.err.schedule";
  if (f.schedule === "monthly") { const d = Number(f.day); return Number.isInteger(d) && d >= 1 && d <= 28 ? null : "aff.pay.err.day"; }
  if (f.schedule === "weekly") { const d = Number(f.weekday); return Number.isInteger(d) && d >= 1 && d <= 7 ? null : "aff.pay.err.weekday"; }
  const c = dollarsToCents(f.threshold);
  if (c == null || c <= 0) return "aff.pay.err.threshold";
  if (minCents != null && c < minCents) return "aff.pay.err.thresholdMin";
  if (maxCents != null && c > maxCents) return "aff.pay.err.thresholdMax";
  return null;
}

/** El cuerpo que se manda al servidor: solo la preferencia, con los campos de ESA opción (nunca importes de pago). */
export function prefBody(f) {
  if (f.schedule === "weekly") return { schedule: "weekly", weekday: Number(f.weekday) };
  if (f.schedule === "threshold") return { schedule: "threshold", threshold_cents: dollarsToCents(f.threshold) };
  return { schedule: "monthly", day: Number(f.day) };
}

/** Tres pasos de la conexión con Stripe: 0 Conectar · 1 En revisión · 2 Lista para cobrar. */
export function stripeStep(stripe) {
  const st = String(stripe?.status ?? stripe?.stripe_onboarding_status ?? "not_started");
  const enabled = stripe?.payouts_enabled === true;
  if (st === "complete" && enabled) return 2;
  if (st === "pending" || st === "complete") return 1;
  return 0;
}

/** ¿El servidor ya trae lo de F19 en el panel de la afiliada? Si no, la tarjeta «Mis pagos» no se ofrece (no se promete lo que se ignoraría). */
export function hasPayoutsApi(data) {
  return Boolean(data) && (data.stripe !== undefined || data.payout_pref !== undefined || data.next_payout !== undefined || data.available_cents !== undefined || data.available !== undefined);
}

/** Lo disponible para cobrar, en centavos. El servidor manda `available_cents` o `available` (dólares); nada más se calcula aquí. */
export function availableCents(data) {
  if (Number.isFinite(Number(data?.available_cents)) && data.available_cents !== null) return Math.round(Number(data.available_cents));
  if (data?.available !== undefined && data.available !== null && Number.isFinite(Number(data.available))) return Math.round(Number(data.available) * 100);
  return null;
}

/** El importe de una fila de pago, en centavos (`amount_cents` o `amount` en dólares). */
export function payoutCents(p) {
  if (Number.isFinite(Number(p?.amount_cents)) && p.amount_cents !== null) return Math.round(Number(p.amount_cents));
  return Math.round((Number(p?.amount) || 0) * 100);
}

/** Estado visible de un pago: SOLO `paid` es «Pagado»; `failed` jamás se pinta como pagado; lo desconocido es «sin confirmar». */
export function payoutState(status) {
  const s = String(status || "");
  if (s === "paid") return "paid";
  if (s === "processing" || s === "pending") return "processing";
  if (s === "failed") return "failed";
  if (s === "voided") return "voided";
  return "unknown";
}

export const FAIL_CODES = ["insufficient_funds", "account_restricted", "invalid_account", "rate_limited", "network", "over_limit", "reversed", "unknown"];
/** Código corto de fallo → el de nuestro diccionario (lo que el servidor no conozca cae en `unknown`). */
export const failCode = (r) => (FAIL_CODES.includes(String(r)) ? String(r) : "unknown");
