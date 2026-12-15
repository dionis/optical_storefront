// Dónde se usa: pestaña «Reporte semanal» (/admin?tab=weeklyreport, grupo Administración; solo dueño y administrador) — WeeklyReport.jsx. F20 (10-dic-2026).
// Qué hace: las llamadas al servidor y las funciones PURAS de la pantalla (semana de Texas, lectura de cifras del modelo, validación de correos).
// Regla de oro: la pantalla NO calcula ni inventa cifras. Una cifra que el modelo no trae es «sin datos» (null), nunca 0; un bloque con
//   `available:false` se pinta «sin datos» con su `reason`. Los nombres de la marca, de cada sitio y de cada sucursal salen del modelo
//   (`report.tenant`, `report.sites.*`, `report.branches`), nunca de literales (principio 7: replicable en otras ópticas).
// Lee: GET /admin/reports/weekly?week=, /admin/reports/weekly/history, /admin/reports/weekly/settings, GET …/pdf y …/sample.pdf (binarios)
// Escribe: PATCH /admin/reports/weekly/settings, POST /admin/reports/weekly/test
// Usa: adminApi.js, ui/dates.js
// Lo usan: WeeklyReport.jsx, adminWeeklyReport.test.mjs
import { adminFetch, adminFetchBlob } from "./adminApi.js";
import { addDaysYmd, todayYmd } from "./ui/dates.js";

const BASE = "/admin/reports/weekly";
export const MAX_RECIPIENTS = 6;
export const fetchWeeklySettings = () => adminFetch(`${BASE}/settings`);
/** Cambia los ajustes (interruptor, día/hora, destinatarios). Al ser una escritura vacía la caché de lecturas. */
export const saveWeeklySettings = (body) => adminFetch(`${BASE}/settings`, { method: "PATCH", body });
/** Envía el PDF de la semana SOLO al correo dado (asunto «[PRUEBA]»); no marca la semana como enviada. */
export const sendWeeklyTest = ({ email, week, audience }) => adminFetch(`${BASE}/test`, { method: "POST", body: { email, ...(week ? { week } : {}), ...(audience ? { audience } : {}) } });
export const weeklyPdfPath = ({ week, audience }) => `${BASE}/pdf?week=${encodeURIComponent(week)}&audience=${audience === "internal" ? "internal" : "client"}`;
export const fetchWeeklyPdf = (opts) => adminFetchBlob(weeklyPdfPath(opts));
export const fetchSamplePdf = () => adminFetchBlob(`${BASE}/sample.pdf`);

/** Lunes (AAAA-MM-DD) de la semana de Texas que contiene `now`. */
export function currentWeekStart(now = Date.now()) {
  const ymd = todayYmd(now);
  const dow = new Date(`${ymd}T12:00:00Z`).getUTCDay(); // 0 = domingo
  return addDaysYmd(ymd, -((dow + 6) % 7));
}
export const previousWeekStart = (now = Date.now()) => addDaysYmd(currentWeekStart(now), -7);

const EMAIL = /^[^\s@,;]+@[^\s@,;]+\.[^\s@,;]{2,}$/;
export const isEmail = (v) => EMAIL.test(String(v || "").trim());
/** Lista de destinatarios limpia: correo en minúsculas, sin repetidos. */
export function cleanRecipients(list) {
  const seen = new Set();
  const out = [];
  for (const r of Array.isArray(list) ? list : []) {
    const email = String(r?.email || "").trim().toLowerCase();
    if (!email || seen.has(email)) continue;
    seen.add(email);
    out.push({ email, internal: Boolean(r?.internal) });
  }
  return out;
}
/** ¿Se puede añadir `email` a `list`? → null (sí) o la clave del motivo. */
export function recipientProblem(list, email) {
  const e = String(email || "").trim().toLowerCase();
  if (!isEmail(e)) return "adm.f20.err.email";
  if ((list || []).some((r) => String(r.email).toLowerCase() === e)) return "adm.f20.err.dup";
  if ((list || []).length >= MAX_RECIPIENTS) return "adm.f20.err.max";
  return null;
}

/**
 * Cifras clave de cada plataforma: de qué bloque del modelo salen (`block`) y qué campo de su `data` (`path`). Contrato real del servidor
 * (INFORME-F20-servidor.md): `report.<plataforma>.<bloque> = { available, reason?, coverage, data }`. Si el servidor mueve algo, se cambia AQUÍ.
 * `unit`: count · money_cents · pct · len (cuenta los elementos de una lista).
 */
export const FIGURES = {
  store: [
    { key: "visitors", block: "visits", path: "visitors", unit: "count" },
    { key: "pageviews", block: "visits", path: "pageviews", unit: "count" },
    { key: "orders", block: "sales", path: "orders", unit: "count" },
    { key: "sales", block: "sales", path: "amount_cents", unit: "money_cents" },
  ],
  landing: [
    { key: "visitors", block: "visits", path: "visitors", unit: "count" },
    { key: "pageviews", block: "visits", path: "pageviews", unit: "count" },
    { key: "actions", block: "actions", path: "total", unit: "count" },
    { key: "leads", block: "leads", path: "total", unit: "count" },
  ],
  panel: [
    { key: "people", block: "access", path: "people", unit: "len" },
    { key: "logins", block: "access", path: "total_logins", unit: "count" },
    { key: "failed", block: "access", path: "failed_total", unit: "count", bad: true },
    { key: "changes", block: "sensitive", path: "total", unit: "count" },
  ],
  security: [
    { key: "uptime", block: "availability", path: "uptime_pct", unit: "pct" },
    { key: "outages", block: "availability", path: "outages", unit: "len" },
    { key: "errors", block: "errors", path: "total", unit: "count", bad: true },
    { key: "limited", block: "errors", path: "rate_limited", unit: "count" },
  ],
};
/** El bloque que da la cobertura que se enseña en el encabezado de cada plataforma. */
export const PRIMARY_BLOCK = { store: "visits", landing: "visits", panel: "access", security: "availability" };
export const PLATFORMS = ["store", "landing", "panel", "security"];

const dig = (o, path) => path.split(".").reduce((a, k) => (a && typeof a === "object" ? a[k] : undefined), o);
const isBlock = (b) => Boolean(b) && typeof b === "object" && "available" in b;
/** Valor de una cifra: número, o null si el bloque no está disponible o no lo trae (⇒ «sin datos», nunca 0). El cero real se respeta. */
export function readFigure(platformObj, def) {
  const b = platformObj?.[def.block];
  if (!isBlock(b) || b.available === false || !b.data) return null;
  const v = dig(b.data, def.path);
  if (def.unit === "len") return Array.isArray(v) ? v.length : null;
  return typeof v === "number" && Number.isFinite(v) ? v : null;
}
/** Los bloques de una plataforma que no se pudieron medir, con su motivo: `[{ block, reason }]`. */
export function missingBlocks(platformObj) {
  return Object.entries(platformObj || {}).filter(([, b]) => isBlock(b) && b.available === false).map(([block, b]) => ({ block, reason: b.reason || "" }));
}
/** «ok» (algún bloque con datos), «off» (todos `available:false`: se pinta «sin datos» + motivos) o «missing» (el servidor ni trae la plataforma). */
export function platformState(platformObj) {
  const bs = Object.values(platformObj || {}).filter(isBlock);
  if (!bs.length) return "missing";
  return bs.some((b) => b.available !== false) ? "ok" : "off";
}
/** Cobertura que se enseña de una plataforma: la de su bloque principal (o la del primero que tenga). */
export function platformCoverage(platformObj, platform) {
  const bs = Object.values(platformObj || {}).filter(isBlock);
  return (isBlock(platformObj?.[PRIMARY_BLOCK[platform]]) ? platformObj[PRIMARY_BLOCK[platform]] : bs[0])?.coverage || null;
}

/** Nombre de la plataforma: el `label` de `report.sites[]` (nombre o host que configuró el cliente); null si no lo trae (la pantalla usa una palabra genérica). */
export function siteName(report, key) {
  const s = (Array.isArray(report?.sites) ? report.sites : []).find((x) => x?.key === key);
  return (s && s.label) || null;
}
/** Sucursales de la página del negocio con sus nombres, tal como las manda el servidor en `actions.data.rows` / `leads.data.rows`. */
export function branchRows(landing) {
  const seen = new Map();
  for (const blk of [landing?.actions, landing?.leads]) {
    if (!isBlock(blk) || blk.available === false) continue;
    for (const r of Array.isArray(blk.data?.rows) ? blk.data.rows : []) if (r?.branch && !seen.has(r.branch)) seen.set(r.branch, r.name || r.branch);
  }
  return [...seen].map(([id, name]) => ({ id, name }));
}
/** Un conteo por tipo de una sucursal en un bloque (`actions` o `leads`); null si no hay dato. */
export function branchCount(block, id, kind) {
  if (!isBlock(block) || block.available === false) return null;
  const row = (Array.isArray(block.data?.rows) ? block.data.rows : []).find((r) => r?.branch === id);
  const v = row?.by_kind?.[kind];
  return typeof v === "number" ? v : row ? 0 : null;
}
