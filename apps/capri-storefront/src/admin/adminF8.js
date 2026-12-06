// ─────────────────────────────────────────────────────────────────────────────
// adminF8.js — funciones puras del lote F8 «Administración» (sin React, sin red, sin i18n propio).
//
// Para qué sirve: lo que varias pantallas de Administración necesitan y que conviene poder probar con `node --test`
//   · Sincronización del catálogo: etiqueta y tono de CUALQUIER estado que llegue (los seis del servidor, algunos sinónimos y,
//     para lo desconocido, un respaldo legible; nunca la clave cruda «adm.sync.status.xxx»).
//   · Alertas: severidad de cada regla según el evento que vigila (solo para ordenar y pintar; no cambia qué se envía).
//   · Bitácora: pestañas antiguas (`audit`, `oplog`) → pestaña de la Bitácora, y el antes/después de un cambio fila por fila.
// Dónde se usa: CatalogSync.jsx, AlertRules.jsx, Logbook.jsx, StoreStatus.jsx (respaldo de avisos), AdminDashboard.jsx.
// Reglas: ninguna de estas funciones decide permisos ni escribe nada.
// ─────────────────────────────────────────────────────────────────────────────
// ── Mapa del módulo (FD · 6-dic-2026) ──
// Lo usan: AlertRules.jsx, AuditLog.jsx, CatalogSync.jsx, Logbook.jsx, StoreStatus.jsx, adminF8.test.mjs

/** «worker_lost» → «Worker lost»: un código del servidor que no tiene texto propio se lee como frase. */
export function humanizeCode(code) {
  const s = String(code ?? "").replace(/[_.\-]+/g, " ").trim();
  return s ? s[0].toUpperCase() + s.slice(1) : "—";
}

/** Traduce `key`; si el diccionario no la tiene, devuelve `fallback` (nunca la clave a la vista). */
export function tOr(t, key, fallback, params) {
  const s = t(key, params);
  return s === key ? fallback : s;
}

// ── Sincronización del catálogo ──────────────────────────────────────────────
/** Los estados que manda el servidor (apps/backend lib/catalog-sync.ts: ACTIVE_STATUSES + FINAL_STATUSES). */
export const SYNC_STATUSES = ["queued", "running", "succeeded", "partial", "failed", "canceled"];
const SYNC_ALIAS = { done: "succeeded", complete: "succeeded", completed: "succeeded", success: "succeeded", ok: "succeeded", error: "failed", failure: "failed", cancelled: "canceled", pending: "queued", waiting: "queued", in_progress: "running", started: "running" };

/** El estado de siempre al que corresponde `status`, o null si no se reconoce. */
export function normSyncStatus(status) {
  const k = String(status ?? "").trim().toLowerCase();
  return SYNC_STATUSES.includes(k) ? k : SYNC_ALIAS[k] || null;
}
/** Tono de la insignia (`Badge`): ok / warn / bad / info / neutral. */
export function syncStatusTone(status) {
  return { queued: "neutral", running: "info", succeeded: "ok", partial: "warn", failed: "bad", canceled: "neutral" }[normSyncStatus(status)] || "neutral";
}
/** Texto del estado en el idioma activo. Desconocido → el código en forma de frase («In progress»), jamás la clave. */
export function syncStatusLabel(t, status) {
  const n = normSyncStatus(status);
  if (n) return t(`adm.sync.status.${n}`);
  return tOr(t, `adm.sync.status.${status}`, humanizeCode(status));
}
/** Texto del motivo de fallo (`error_reason`), con respaldo legible para un código nuevo. */
export const syncReasonLabel = (t, reason) => (reason ? tOr(t, `adm.sync.reason.${reason}`, humanizeCode(reason)) : "");
/** Texto de la nota de las vistas (`views_note`), con respaldo. */
export const syncViewsNoteLabel = (t, note) => (note ? tOr(t, `adm.sync.viewsNote.${note}`, humanizeCode(note)) : "");
/** «A demanda» / «Mensual» (`trigger`), con respaldo. */
export const syncTriggerLabel = (t, trigger) => tOr(t, `adm.sync.trigger.${trigger}`, humanizeCode(trigger));
/** Fase de una corrida en curso, con respaldo. */
export const syncPhaseLabel = (t, phase) => tOr(t, `adm.sync.phase.${phase || "start"}`, humanizeCode(phase));

// ── Alertas ──────────────────────────────────────────────────────────────────
/** Qué tan urgente es cada evento: `high` = pide respuesta o toca dinero; `medium` = revisar hoy; `low` = informativo. */
export const ALERT_SEVERITY = {
  "sale.void_requested": "high", "discount.requested": "high", "cash.diff": "high", "sale.below_min": "high",
  "sale.voided": "medium", "discount.applied": "medium", "store.idle": "medium",
  "sale.created": "low", digest: "low",
};
const SEV_RANK = { high: 0, medium: 1, low: 2 };
/** Severidad (alta, media, baja) de un evento de alerta; los desconocidos cuentan como baja. */
export const alertSeverity = (event) => ALERT_SEVERITY[event] || "low";
/** Color del distintivo según la severidad de la alerta (alta = rojo, media = ámbar, baja = azul). */
export const SEVERITY_TONE = { high: "bad", medium: "warn", low: "info" };
/** Reglas activas primero, luego por severidad (alta → baja) y por nombre. No muta la lista. */
export function sortRules(rules) {
  return [...(rules || [])].sort((a, b) =>
    Number(Boolean(b.is_active)) - Number(Boolean(a.is_active))
    || SEV_RANK[alertSeverity(a.event)] - SEV_RANK[alertSeverity(b.event)]
    || String(a.name || "").localeCompare(String(b.name || "")));
}

// ── Bitácora ─────────────────────────────────────────────────────────────────
/** Pestañas antiguas que ahora son una vista de la Bitácora (`?tab=audit` y `?tab=oplog` siguen abriendo). */
export const LOGBOOK_LEGACY = { audit: "changes", oplog: "ops" };
/** Subpestañas de la Bitácora: «changes» (Cambios) y «ops» (Operaciones). */
export const LOGBOOK_VIEWS = ["changes", "ops"];
/** Subpestaña válida de la Bitácora para un valor de `?sub=`; cualquier otro cae en «changes». */
export const logbookView = (sub) => (LOGBOOK_VIEWS.includes(sub) ? sub : "changes");

const isObj = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
/** Valor de una celda del antes/después como texto. Ausente → «—»; objeto → JSON en una línea. */
export function showValue(v) {
  if (v === undefined || v === null) return "—";
  if (typeof v === "object") { try { return JSON.stringify(v); } catch { return String(v); } }
  return String(v);
}
/** Campo por campo: `[{key, before, after, changed}]` (primero los que cambiaron). Acepta null en cualquiera de los dos lados. */
export function diffRows(before, after) {
  const b = isObj(before) ? before : {};
  const a = isObj(after) ? after : {};
  const keys = [...new Set([...Object.keys(b), ...Object.keys(a)])];
  const rows = keys.map((key) => ({ key, before: b[key], after: a[key], changed: JSON.stringify(b[key]) !== JSON.stringify(a[key]) }));
  return [...rows.filter((r) => r.changed), ...rows.filter((r) => !r.changed)];
}
/** Texto plano de un evento para el buscador (acción, entidad, persona, tienda y datos). */
export const eventHaystack = (parts) => parts.filter((x) => x != null && x !== "").join(" ").toLowerCase();
