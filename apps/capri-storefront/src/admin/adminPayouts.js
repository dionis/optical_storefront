// Dónde se usa: panel del dueño — Referidos → «Pagos» y la tarjeta «Pagos automáticos» (PayoutsTab.jsx, AutoPayoutsCard.jsx), el aviso de pagos sin
// realizar (AffiliateFailedAlert.jsx: Estado de tienda y Ejecutivo) y el bloque «Afiliados» del estado de cuenta (AffiliatesStatement.jsx). F19 (7-dic-2026).
// Contrato del servidor: SPEC-F19 · Parte S (S1, S4, S6, S7). Sin hook de idioma: devuelve datos o lanza AdminApiError (quien pinta traduce).
// Regla de oro: el IMPORTE de cada pago lo calcula SIEMPRE el servidor. Este archivo solo LEE importes (en centavos) y manda órdenes sin importe:
//   · `run { seller_ids?, confirm: true }`  — «Pagar ahora» (el servidor decide cuánto);
//   · `…/:id/retry`                        — reintento (el servidor repite el mismo importe);
//   · ajustes (días de espera, mínimo, topes, correos): son CONFIGURACIÓN del dueño, no importes de un pago.
//   · «Marcar pagado a mano» registra un pago manual con el importe del pago fallido tal como lo dio el servidor (y el dueño lo confirma).
// Formas que se SUPONEN (el servidor se escribió a la vez; todo se lee con tolerancia y lo que falta se oculta, ver INFORME-F19-frente.md):
//   GET /admin/referrals/settings → { settings: { …F18, auto_payouts_enabled, payout_hold_days, payout_min_cents, max_per_payout_cents, max_per_day_cents,
//        payout_notify_emails, stripe: { configured, mode: test|live|null, webhook_configured } } }
//   GET /admin/referrals/payouts/preview → { date, payments: [{ seller_id, seller_name, code, amount_cents, cycle, orders }], skipped: [{ seller_id, seller_name, reason, … }], total_cents }
//   GET /admin/referrals/payouts?status=&from=&to= → { payouts: [{ id, seller_id, seller_name, amount_cents, status, failure_reason, trigger, cycle, attempts,
//        paid_at, failed_at, created_at, orders_snapshot: [{ order_id, display_id, date, commission_cents }] }], count }
//   POST /admin/referrals/payouts/run { seller_ids?, confirm: true } → { results: [{ seller_id, seller_name, status, amount_cents, failure_reason }] }
//   POST /admin/referrals/payouts/:id/retry → { payout } · el estado de cuenta de la tienda en línea trae `affiliates` (ver AffiliatesStatement.jsx)
// Lee: GET /admin/referrals/settings, /admin/referrals/payouts, /admin/referrals/payouts/preview
// Escribe: PATCH /admin/referrals/settings, POST /admin/referrals/payouts/run, POST /admin/referrals/payouts/:id/retry,
//          POST /admin/referrals/payouts/:id/resolve { action: manual|discard } («pagado a mano» y «descartar»)
// Lo usan: PayoutsTab.jsx, AutoPayoutsCard.jsx, AffiliateFailedAlert.jsx, AffiliatesStatement.jsx, Referrals.jsx, ReferralDetailPanel.jsx
import { adminFetch } from "./adminApi.js";

export const fetchPayoutPreview = () => adminFetch("/admin/referrals/payouts/preview");
export const fetchPayoutList = ({ status = "", from = "", to = "" } = {}) => adminFetch("/admin/referrals/payouts", { query: { status, from, to } });
/** «Pagar ahora». Siempre con `confirm: true` (la persona ya confirmó viendo total y afiliados). Nunca lleva importes. */
export const runPayouts = (sellerIds = []) => adminFetch("/admin/referrals/payouts/run", { method: "POST", body: { ...(sellerIds.length ? { seller_ids: sellerIds } : {}), confirm: true } });
export const retryPayout = (id) => adminFetch(`/admin/referrals/payouts/${encodeURIComponent(id)}/retry`, { method: "POST", body: {} });

/** Códigos de lo que el servidor deja sin pagar (S4 `planRun`). */
export const SKIP_CODES = ["not_connected", "payouts_disabled", "below_min", "not_due", "on_hold", "inactive", "over_limit", "daily_cap", "already_paid", "already_attempted", "no_balance"];
/** Códigos cortos de un pago fallido (S4 `executeRun` + el webhook). */
export const FAIL_CODES = ["insufficient_funds", "account_restricted", "invalid_account", "rate_limited", "network", "over_limit", "reversed", "no_longer_payable", "unknown"];
export const failKey = (r) => (FAIL_CODES.includes(String(r)) ? String(r) : "unknown");
export const skipKey = (r) => (SKIP_CODES.includes(String(r)) ? String(r) : "unknown");

/** Un importe en centavos enteros: `<k>_cents` o `<k>` en dólares. Ausente → null (nunca un cero inventado). */
export function centsOf(o, k) {
  if (!o || typeof o !== "object") return null;
  const c = o[`${k}_cents`];
  if (c !== undefined && c !== null && Number.isFinite(Number(c))) return Math.round(Number(c));
  const d = o[k];
  if (d !== undefined && d !== null && Number.isFinite(Number(d))) return Math.round(Number(d) * 100);
  return null;
}

/** El estado visible de un pago. Solo `paid` es pagado. */
export function stateOf(status) {
  const s = String(status || "");
  return s === "paid" ? "paid" : s === "processing" || s === "pending" ? "processing" : s === "failed" ? "failed" : s === "voided" ? "voided" : "unknown";
}

/** Una compra del desglose de un pago: `{ id, label, date, cents }`. */
function readOrder(o, i) {
  const display = o.display_id ?? o.number ?? null;
  return {
    id: String(o.order_id ?? o.id ?? `o${i}`),
    label: display ? `#${String(display).replace(/^#/, "")}` : String(o.order_id ?? o.id ?? "—"),
    date: o.date || o.created_at || o.sold_at || null,
    cents: o.covered_cents !== undefined && o.covered_cents !== null ? Math.round(Number(o.covered_cents)) : centsOf(o, "commission"),
    clawback: centsOf(o, "clawback") || 0,
  };
}

/** Un pago como lo pinta la pantalla. `orders` es `null` cuando el servidor no manda desglose (la ventana lo dice con su motivo). */
export function readPayout(r) {
  const snap = Array.isArray(r?.orders_snapshot) ? r.orders_snapshot : Array.isArray(r?.orders) ? r.orders : null;
  return {
    id: String(r?.id ?? ""),
    sellerId: String(r?.seller_id ?? ""),
    name: String(r?.seller_name ?? r?.name ?? r?.seller?.name ?? "—"),
    code: String(r?.seller_code ?? r?.code ?? r?.seller?.code ?? ""),
    cents: centsOf(r, "amount"),
    status: stateOf(r?.status),
    rawStatus: String(r?.status ?? ""),
    reason: r?.failure_reason ?? r?.reason ?? null,
    trigger: ["auto", "manual", "retry"].includes(r?.trigger) ? r.trigger : "",
    provider: String(r?.provider ?? ""),
    cycle: r?.cycle ?? null,
    attempts: Number.isFinite(Number(r?.attempts)) ? Number(r.attempts) : null,
    paidAt: r?.paid_at || null,
    failedAt: r?.failed_at || null,
    createdAt: r?.created_at || null,
    bankFailedAt: r?.bank_failed_at || r?.notes_bank_failed_at || null,
    orders: snap ? snap.map(readOrder) : null,
    clawbackCents: centsOf(r, "clawback"),
  };
}

export function readPayoutList(res) {
  const rows = (Array.isArray(res?.payouts) ? res.payouts : Array.isArray(res) ? res : []).map(readPayout);
  return { rows, count: Number.isFinite(Number(res?.count)) ? Number(res.count) : rows.length };
}

/** La vista previa de «Próxima corrida»: a quién se pagaría hoy y a quién no (y por qué). El total es el del servidor. */
export function readPreview(res) {
  if (!res || typeof res !== "object") return null;
  const pays = (Array.isArray(res.will_pay) ? res.will_pay : Array.isArray(res.payments) ? res.payments : Array.isArray(res.pay) ? res.pay : []).map((p) => {
    const snap = Array.isArray(p.orders) ? p.orders : null;
    return { sellerId: String(p.seller_id ?? ""), name: String(p.seller_name ?? p.name ?? "—"), code: String(p.seller_code ?? p.code ?? ""), cents: centsOf(p, "amount"), cycle: p.cycle ?? null, orders: snap ? snap.map(readOrder) : null };
  });
  const skipped = (Array.isArray(res.skipped) ? res.skipped : Array.isArray(res.omitted) ? res.omitted : []).map((p) => ({
    sellerId: String(p.seller_id ?? ""), name: String(p.seller_name ?? p.name ?? "—"), code: String(p.seller_code ?? p.code ?? ""), reason: skipKey(p.reason), cents: centsOf(p, "available") ?? centsOf(p, "amount"),
  }));
  const sum = pays.reduce((a, p) => a + (p.cents || 0), 0);
  const total = res.totals && Number.isFinite(Number(res.totals.cents)) ? Math.round(Number(res.totals.cents)) : centsOf(res, "total");
  const over = (Array.isArray(res.over_limit) ? res.over_limit : []).map((p) => ({ sellerId: String(p.seller_id ?? ""), name: String(p.seller_name ?? "—"), cents: centsOf(p, "amount") }));
  return { over, date: res.today || res.date || null, pays, skipped, totalCents: total ?? sum, totalFromServer: total != null, enabled: res.auto_payouts_enabled !== false };
}

/** Los ajustes de pagos automáticos (con las dos grafías de cada clave). `supported` = el servidor ya conoce F19 (si no, no se ofrece nada). */
export function readPayoutSettings(res) {
  const s = res && typeof res === "object" ? (res.settings && typeof res.settings === "object" ? res.settings : res) : null;
  if (!s) return null;
  const pick = (...ks) => { for (const k of ks) if (s[k] !== undefined) return s[k]; return undefined; };
  const auto = pick("auto_payouts_enabled", "affiliate_auto_payouts_enabled");
  const st = pick("stripe") ?? res?.stripe;
  const stripe = st && typeof st === "object" ? { configured: st.configured === true, mode: st.mode === "live" ? "live" : st.mode === "test" ? "test" : null, webhook: st.webhook_configured === true } : null;
  const n = (v, d) => (v !== undefined && v !== null && Number.isFinite(Number(v)) ? Number(v) : d);
  return {
    supported: auto !== undefined || stripe !== null,
    auto: auto === true,
    holdDays: n(pick("payout_hold_days", "affiliate_payout_hold_days"), 30),
    minCents: n(pick("payout_min_cents", "affiliate_payout_min_cents"), null),
    maxPerPayoutCents: n(pick("max_per_payout_cents", "affiliate_max_per_payout_cents"), null),
    maxPerDayCents: n(pick("max_per_day_cents", "affiliate_max_per_day_cents"), null),
    emails: String(pick("payout_notify_emails", "affiliate_payout_notify_emails") ?? ""),
    stripe: stripe || { configured: false, mode: null, webhook: false },
  };
}

/** Dólares escritos por el dueño → centavos enteros (configuración de un tope o mínimo). Vacío/ inválido → null. */
export function dollarsToCents(v) {
  const s = String(v ?? "").trim().replace(",", ".");
  if (!/^\d+(\.\d{1,2})?$/.test(s)) return null;
  const c = Math.round(Number(s) * 100);
  return Number.isSafeInteger(c) ? c : null;
}

/** Estado de la conexión de una afiliada, tal como lo manda el panel del dueño (`stripe` o `stripe_status` + `payouts_enabled`). */
export function readStripeOf(p) {
  const raw = p?.stripe && typeof p.stripe === "object" ? p.stripe : null;
  const status = raw?.status ?? raw?.onboarding_status ?? p?.stripe_onboarding_status ?? p?.stripe_status ?? null;
  const enabled = raw?.payouts_enabled ?? p?.payouts_enabled;
  if (status == null && enabled == null) return null;
  const st = String(status || "not_started");
  return { status: st, enabled: enabled === true, bankFailed: raw?.bank_payout_failed === true || p?.bank_payout_failed === true, step: st === "complete" && enabled === true ? 2 : st === "pending" || st === "complete" ? 1 : 0 };
}

/** Los pagos sin realizar (`status=failed`): n, importe y filas. Si el servidor no tiene la ruta → null (el aviso simplemente no aparece). */
export function readFailed(res) {
  if (!res) return null;
  const { rows } = readPayoutList(res);
  const failed = rows.filter((r) => r.status === "failed");
  return { n: failed.length, cents: failed.reduce((a, r) => a + (r.cents || 0), 0), rows: failed };
}

/** Cierra un pago fallido a mano (ruta del servidor `POST /admin/referrals/payouts/:id/resolve`): el servidor registra el pago manual del MISMO importe y anula el fallido. */
export const resolvePayout = (id, body) => adminFetch(`/admin/referrals/payouts/${encodeURIComponent(id)}/resolve`, { method: "POST", body });
/** «Marcar pagado a mano»: `{ action: "manual", reference }`. El importe NO viaja: lo toma el servidor del pago fallido. */
export const markPaidByHand = (p, { reference = "", note = "" } = {}) => resolvePayout(p.id, { action: "manual", ...(reference ? { reference } : {}), ...(note ? { notes: note } : {}) });
/** Descartar un pago fallido: `{ action: "discard" }` (no se manda dinero; el ciclo no se vuelve a pagar). */
export const discardPayout = (p) => resolvePayout(p.id, { action: "discard" });
