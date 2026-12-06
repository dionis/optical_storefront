// Real orders for the corporate panel, straight from the Medusa Admin API.
//
// This replaces the localStorage layer the Orders tab used to read
// (analytics.js `allOrders` / `updateOrderStatus`), which was seeded demo data
// that no real checkout ever wrote to — moving a row there changed nothing for
// anybody. Everything here is server state.
//
// The vocabulary is deliberately the backend's: `stage` is what
// `deriveOrderProgress` computed, `next_stages` is what the server will actually
// accept. The panel renders those and nothing else, so a button can never offer
// a transition the API will refuse.
// ── Mapa del módulo (FD · 6-dic-2026) ──
// Lee: GET /admin/order-board, /admin/prescriptions/:id (rutas detectadas en el código; las de lectura pasan por
//      useAdminQuery/adminCache)
// Escribe: POST /admin/order-board/:id/note, POST /admin/order-board/:id/stage, POST /admin/order-board/:id/tracking
//          (toda escritura invalida la caché por prefijo)
// Usa: adminApi.js
// Lo usan: AccountingGuide.jsx, AdminFrameCard.jsx, BacklogStrip.jsx, CashClosePanel.jsx, CashDeposits.jsx,
//          CashMovementPanel.jsx, CashReport.jsx, CatalogSync.jsx y 59 más

import { adminFetch } from "./adminApi.js";

/**
 * Stage presentation. Keys and order MUST match ORDER_STAGES in
 * apps/backend/src/lib/order-status.ts and STEPS in TrackingTimeline.jsx — the
 * three are one timeline seen from three places, and the icons are shared with
 * the customer's view on purpose so the owner reads the same picture.
 *
 * `label` and `action` are dictionary KEYS, not words: this module has no
 * language hook, so it carries the icon and the colours (which are the same in
 * every language) and leaves the wording to whoever renders. `action` is the
 * promise the owner is making to the customer by clicking the button.
 */
export const STAGES = [
  { key: "confirmed", icon: "🧾", label: "adm.stage.confirmed", action: "adm.stage.act.confirmed", color: "#5b3fe0", bg: "#efeaff" },
  { key: "in_lab", icon: "🔬", label: "adm.stage.in_lab", action: "adm.stage.act.in_lab", color: "#8f5600", bg: "#fff3e0" },
  { key: "shipped", icon: "🏷️", label: "adm.stage.shipped", action: "adm.stage.act.shipped", color: "#0b6bcb", bg: "#e7f1ff" },
  { key: "in_transit", icon: "🚚", label: "adm.stage.in_transit", action: "adm.stage.act.in_transit", color: "#0b6bcb", bg: "#e7f1ff" },
  { key: "delivered", icon: "✅", label: "adm.stage.delivered", action: "adm.stage.act.delivered", color: "#2e7d46", bg: "#e9f5ee" },
];

/** Etapas del pedido indexadas por clave. */
export const STAGE_BY_KEY = Object.fromEntries(STAGES.map((s) => [s.key, s]));

/** States that end the timeline instead of advancing it. */
export const TERMINALS = [
  { key: "payment_pending", icon: "⏳", label: "adm.term.payment_pending", color: "#8a6d00", bg: "#fff8e1" },
  { key: "canceled", icon: "⚠️", label: "adm.term.canceled", color: "#b3261e", bg: "#fdecea" },
  { key: "refunded", icon: "↩️", label: "adm.term.refunded", color: "#b3261e", bg: "#fdecea" },
];

/** Estados terminales del pedido indexados por clave. */
export const TERMINAL_BY_KEY = Object.fromEntries(TERMINALS.map((s) => [s.key, s]));

/**
 * Turn a failed admin call into text in the owner's language.
 *
 * The backend answers with a `reason` code precisely so it never has to guess
 * which language the panel is in. When the code is one we know, the dictionary
 * wins. When it is not — an unexpected 500, a bug — the server's own English
 * note is shown verbatim rather than swallowed behind a generic phrase that
 * would leave nobody anything to debug with.
 */
export function stageErrorText(t, error, fallbackKey = "adm.ord.moveFailed") {
  const key = error?.reason ? `adm.err.stage.${error.reason}` : null;
  if (key) {
    const text = t(key);
    if (text !== key) return text;
  }
  // adminApi throws dictionary keys for its own failures (offline, expired).
  if (typeof error?.message === "string" && error.message.startsWith("adm.")) {
    return t(error.message);
  }
  return error?.message || t(fallbackKey);
}

/**
 * One page of the board.
 *
 * Note that `count` is the number of matches **within the window the server
 * scanned**, not the number of orders in the database. Stage is derived rather
 * than stored, so it cannot be filtered in SQL; the server reads a bounded slice
 * of recent orders and filters those. `truncated` says when that slice was full,
 * and the UI has to surface it — silently paginating over a partial answer is
 * how an owner concludes an order "disappeared".
 */
export async function fetchOrders({
  q = "",
  from = "",
  to = "",
  stage = "",
  terminal = "",
  hasPrescription = "",
  seller = "",
  store = "",
  limit = 20,
  offset = 0,
} = {}) {
  return adminFetch("/admin/order-board", {
    query: {
      q: q.trim(),
      from,
      to,
      stage,
      terminal,
      has_prescription: hasPrescription,
      seller,
      // "" = todas; "web" = la tienda online; un id = las ventas de esa tienda.
      store,
      limit,
      offset,
    },
  });
}

/**
 * Guía del courier sin cambiar la etapa (la hoja de Google permite lo mismo en
 * su columna "Guía (tracking)"; aquí es el mismo dato, y se replica a la hoja).
 */
export async function setOrderTracking(id, { trackingNumber = "", trackingUrl = "" } = {}) {
  const data = await adminFetch(`/admin/order-board/${encodeURIComponent(id)}/tracking`, {
    method: "POST",
    body: { tracking_number: trackingNumber, tracking_url: trackingUrl || undefined },
  });
  return data?.order ?? null;
}

/** Nota interna del dueño sobre el pedido (va a Notas en la hoja). Vacía = borrar. */
export async function setOrderNote(id, note) {
  const data = await adminFetch(`/admin/order-board/${encodeURIComponent(id)}/note`, {
    method: "POST",
    body: { note: String(note ?? "") },
  });
  return data?.order ?? null;
}

/**
 * CSV con lo que el dueño ve en pantalla (misma vista que la hoja de Google),
 * para abrirlo en Excel sin pasar por Drive. `cols` = [[cabecera, fn(order)]].
 */
export function ordersToCsv(orders, cols) {
  const esc = (v) => {
    const s = v == null ? "" : String(v);
    return /[",\n;]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const lines = [cols.map(([h]) => esc(h)).join(",")];
  for (const o of orders) lines.push(cols.map(([, fn]) => esc(fn(o))).join(","));
  return "\ufeff" + lines.join("\n");
}

/** Descarga un texto como archivo (CSV por defecto) creando un enlace temporal. */
export function downloadText(filename, text, mime = "text/csv;charset=utf-8") {
  const blob = new Blob([text], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url; a.download = filename; document.body.appendChild(a); a.click();
  setTimeout(() => { URL.revokeObjectURL(url); a.remove(); }, 0);
}

/**
 * Move one order to `stage`.
 *
 * The server does the translation into Medusa's actual operations (metadata
 * note, fulfillment, shipment, delivery) and answers with the re-read order, so
 * the caller repaints from the truth rather than from what it hoped happened.
 */
export async function setOrderStage(id, stage, { trackingNumber = "", trackingUrl = "", noNotification = false } = {}) {
  const data = await adminFetch(`/admin/order-board/${encodeURIComponent(id)}/stage`, {
    method: "POST",
    body: {
      stage,
      tracking_number: trackingNumber || undefined,
      tracking_url: trackingUrl || undefined,
      no_notification: noNotification || undefined,
    },
  });
  // `notified` dice si el email al cliente salió: el panel lo muestra como
  // confirmación de que el aviso automático del cambio de etapa se envió.
  return data?.order ? { ...data.order, __notified: data.notified === true } : null;
}

/**
 * Un registro de receta con enlaces firmados de sus imágenes, para el panel.
 *
 * `/admin/prescriptions/:id` sirve la receta + `file_download_url` (foto subida) y
 * `tryon_download_url` (render del probador), ambos presigned de corta duración.
 * El dueño abre las imágenes desde aquí; los valores viajan solo dentro del panel
 * autenticado.
 */
export async function fetchPrescription(id) {
  if (!id) return null;
  return adminFetch(`/admin/prescriptions/${encodeURIComponent(id)}`);
}

/**
 * Money, formatted for the language the owner picked.
 *
 * The locale is a parameter rather than a constant because number and currency
 * conventions are part of the interface: "1.234,56 US$" and "$1,234.56" are the
 * same amount, and a panel that stays Spanish-formatted after switching to
 * English is only half translated.
 */
export function money(amount, currency = "usd", lang = "es") {
  const value = Number(amount || 0);
  try {
    // The business is in the US: in Spanish too the amount reads "$1,234.50", as on
    // the paper forms and the receipts, never "1234,50 US$".
    return new Intl.NumberFormat(lang === "en" ? "en-US" : "es-US", {
      style: "currency",
      currency: String(currency || "usd").toUpperCase(),
    }).format(value);
  } catch {
    return `${value.toFixed(2)} ${String(currency).toUpperCase()}`;
  }
}

/** Dates follow the language for the same reason money does. */
export function shortDate(value, lang = "es") {
  if (!value) return "—";
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? "—" : d.toLocaleDateString(lang === "en" ? "en-US" : "es");
}

/** `#1042` when Medusa assigned a display id, the opaque id otherwise. */
export function orderLabel(order) {
  return order?.display_id ? `#${order.display_id}` : String(order?.id ?? "").slice(-8);
}
