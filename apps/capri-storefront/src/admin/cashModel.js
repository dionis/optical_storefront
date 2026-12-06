// Dónde se usa: Caja (PosCash.jsx, CashClosePanel.jsx, CashDeposits.jsx) — F5 «Caja y cobros diarios».
// Las reglas de la caja que la pantalla necesita y que NO deben vivir dentro de un componente, para
// probarlas con `node --test` (cashModel.test.mjs):
//   · staleOpenSessions — las cajas abiertas de DÍAS ANTERIORES (el aviso «ciérrala»), la más vieja primero;
//   · closeFigures — esperado · contado · diferencia del cierre, en centavos (nunca flotantes);
//   · depositState — cuánto del efectivo contado ya se depositó (nada / parcial / completo);
//   · hasFigure / orDash — distinguir «0 real» de «sin dato» (regla del programa: jamás $0.00 por falta de dato).
// No lee ni escribe nada: el servidor decide (lib/cash.ts, lib/cash-deposit.ts); esto solo ordena lo que se ve.
// ── Mapa del módulo (FD · 6-dic-2026) ──
// Usa: ui/dates.js
// Lo usan: CashClosePanel.jsx, CashDeposits.jsx, PosCash.jsx, cashModel.test.mjs
// Regla: Diferencia de caja = contado − esperado; con diferencia que exija aprobación la sesión queda
//        `pending_approval`. Sin cifra real se muestra «—», nunca 0.
import { diffDaysYmd, todayYmd, ymdIn } from "./ui/dates.js";

/** Centavos enteros de un importe en dólares. */
export const toCents = (v) => Math.round((Number(v) || 0) * 100);

/** ¿Hay una cifra? 0 SÍ lo es; null, undefined, "" y NaN no. */
export const hasFigure = (v) => v !== null && v !== undefined && v !== "" && !Number.isNaN(Number(v));

/** La cifra formateada con `fmt`, o «—» si no hay dato (un 0 real se muestra como 0). */
export const orDash = (v, fmt) => (hasFigure(v) ? fmt(Number(v)) : "—");

/**
 * Cajas abiertas desde un día anterior a hoy (día de calendario de la tienda). Una caja abierta HOY
 * no es un aviso; una de ayer o más, sí: el dueño tiene tres abiertas desde noviembre.
 * @returns {Array<{ session: object, days: number, openedDay: string }>} la más vieja primero.
 */
export function staleOpenSessions(sessions, now = Date.now()) {
  const today = todayYmd(now);
  return (sessions || [])
    .filter((s) => s && !s.closed_at && s.status !== "closed" && s.opened_at)
    .map((s) => { const openedDay = ymdIn(s.opened_at); return { session: s, openedDay, days: diffDaysYmd(openedDay, today) }; })
    .filter((x) => Number.isFinite(x.days) && x.days >= 1)
    .sort((a, b) => b.days - a.days || (a.session.opened_at < b.session.opened_at ? -1 : 1));
}

/**
 * Esperado · contado · diferencia de un cierre. `counted` null = aún sin contar: no hay diferencia
 * (y no se pinta un 0). tone: "" (sin contar) · "ok" cuadra · "short" falta · "over" sobra.
 */
export function closeFigures(expected, counted) {
  const e = toCents(expected);
  if (!hasFigure(counted)) return { expected: e / 100, counted: null, diff: null, tone: "" };
  const c = toCents(counted);
  const d = c - e;
  return { expected: e / 100, counted: c / 100, diff: d / 100, tone: d === 0 ? "ok" : d < 0 ? "short" : "over" };
}

/** none = sin depósito · partial = parte · done = completo · over = más de lo contado (no debería pasar). */
export function depositState(countedCents, depositedCents) {
  const c = Number(countedCents) || 0;
  const d = Number(depositedCents) || 0;
  if (c <= 0) return "done";
  if (d <= 0) return "none";
  if (d < c) return "partial";
  return d === c ? "done" : "over";
}

/** Qué ruta (del servidor) lee cada figura de la pantalla de Caja. Documentado en docs-panel/CAJA.md. */
export const CASH_SOURCES = Object.freeze({
  sessions: "/admin/pos/cash-sessions",
  pending: "/admin/pos/cash-deposits/pending",
  deposits: "/admin/pos/cash-deposits",
  report: "/admin/pos/cash-deposits/report",
});

/** Mes «YYYY-MM» del día de hoy de la tienda y los n anteriores (para el selector del informe mensual). */
export function lastMonths(n = 12, now = Date.now()) {
  const [y0, m0] = todayYmd(now).split("-").map(Number);
  const out = [];
  for (let i = 0; i < n; i++) { const idx = y0 * 12 + (m0 - 1) - i; out.push(`${Math.floor(idx / 12)}-${String((idx % 12) + 1).padStart(2, "0")}`); }
  return out;
}
