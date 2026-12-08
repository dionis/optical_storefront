// ─────────────────────────────────────────────────────────────────────────────
// ui/waterfallModel.js — el modelo PURO de la cascada contable (F4).
//
// Para qué sirve: una sola lista de líneas, con UN nombre y UN orden, para todas
// las pantallas que enseñan la cuenta del dinero (Estado mensual, Resultado por
// tienda, Rentabilidad y el Desglose del costo):
//
//   Venta bruta → Impuesto → Ingreso neto → Costo de lo vendido → Ganancia bruta
//   → Comisión de vendedores → Comisión del cobro → reglas por % (p. ej. la
//   reserva) → gastos variables manuales → Gastos variables → Margen de
//   contribución → Gastos fijos del mes → Resultado del mes.
//
// NO calcula ninguna cifra contable: lee el objeto `waterfall` que manda el
// servidor (lib/finance-waterfall.ts, en dólares) tal cual. Lo único que hace es
// ordenar, decidir qué línea se oculta (las que valen cero en TODAS las columnas)
// y dar formato. Los nombres salen de `adm.wf.*` (parts/finance-f4.js); las reglas
// por porcentaje traen su propio nombre del servidor.
//
// Cuándo usarlo: `cascadeRows(columns)` → filas para <StatementTable>; <Waterfall>
// lo hace todo. `fmtAcc` es el formato contable (negativo entre paréntesis).
//
//   const rows = cascadeRows([{ key: "est_01", w: store.waterfall }, { key: "total", w: pnl.total.waterfall }]);
//   fmtAcc(-40)        // "($40.00)"
// ─────────────────────────────────────────────────────────────────────────────
// ── Mapa del módulo (FD · 6-dic-2026) ──
// Usa: ui/format.js
// Lo usan: pnlBreakdownModel.test.mjs, ui/Waterfall.jsx, ui/index.js, ui/waterfallModel.test.mjs,
//          ui/waterfallNames.test.mjs
// Regla: Cascada canónica T18/T19/T21: venta bruta → impuesto → ingreso neto → costo de lo vendido → ganancia bruta →
//        variables → margen de contribución → fijos → resultado. La pantalla NO calcula dinero: pinta el `waterfall` del
//        servidor.
import { fmtMoney, isNum } from "./format.js";

/** Las claves de la cascada, en el orden del papel (también el de la prueba). */
export const CASCADE_ORDER = ["gross", "tax", "net", "cogs", "gross_profit", "seller_commission", "payment_fee", "rules", "manual", "variable_total", "contribution", "fixed", "result"];

/** Clave de i18n del nombre de cada línea (parts/finance-f4.js). */
export const WF_NAME = {
  gross: "adm.wf.gross",
  tax: "adm.wf.tax",
  net: "adm.wf.net",
  cogs: "adm.wf.cogs",
  gross_profit: "adm.wf.grossProfit",
  seller_commission: "adm.wf.sellerCommission",
  payment_fee: "adm.wf.paymentFee",
  manual: "adm.wf.manual",
  variable_total: "adm.wf.variable",
  contribution: "adm.wf.contribution",
  fixed: "adm.wf.fixed",
  result: "adm.wf.result",
};

const cents = (v) => Math.round((Number(v) || 0) * 100);

/**
 * Importe contable: negativo entre paréntesis, «—» si no hay dato. Un −0.004 es
 * cero (sin paréntesis). No inventa cifras: solo da formato.
 * @param {number|string|null|undefined} v Dólares.
 * @param {{lang?: string, cur?: string}} [o]
 */
export function fmtAcc(v, { lang = "es", cur = "usd" } = {}) {
  if (!isNum(v)) return fmtMoney(v, { lang, cur });
  const c = cents(v);
  return c < 0 ? `(${fmtMoney(Math.abs(c) / 100, { lang, cur })})` : fmtMoney(c / 100, { lang, cur });
}

/** El valor de una línea de la cascada en un `waterfall` (o null si no existe ahí). */
export function pick(w, key) {
  if (!w) return null;
  const v = w.variable || {};
  switch (key) {
    case "gross": return w.gross ?? null;
    case "tax": return w.tax ?? null;
    case "net": return w.net ?? null;
    case "cogs": return w.cogs ?? null;
    case "gross_profit": return w.gross_profit ?? null;
    case "seller_commission": return v.seller_commission ?? null;
    case "payment_fee": return v.payment_fee ?? null;
    case "manual": return v.manual ?? null;
    case "variable_total": return v.total ?? null;
    case "contribution": return w.contribution ?? null;
    case "fixed": return w.fixed ?? null;
    case "result": return w.result ?? null;
    default: return null;
  }
}

/** El % que el servidor manda junto a la línea (sobre el ingreso neto), o null. */
export function pickPct(w, key) {
  if (!w) return null;
  if (key === "gross_profit") return w.gross_profit_pct ?? null;
  if (key === "contribution") return w.contribution_pct ?? null;
  return null;
}

/** Las reglas por % (reserva…) de todas las columnas, una fila por clave, en el orden en que aparecen. */
export function ruleKeys(columns) {
  const seen = new Map();
  for (const c of columns) for (const r of c.w?.variable?.percent_rules || []) if (!seen.has(r.key)) seen.set(r.key, r.label || r.key);
  return [...seen].map(([key, label]) => ({ key, label }));
}

const ruleAmount = (w, key) => (w?.variable?.percent_rules || []).find((r) => r.key === key)?.amount ?? null;
const allZero = (columns, get) => columns.every((c) => cents(get(c.w)) === 0);

/**
 * Las filas de la cascada para unas columnas.
 * @param {Array<{key: string, w: object|null}>} columns Una por columna: su `waterfall` del servidor (null = sin dato → «—»).
 * @param {{ fixed?: boolean }} [o] `fixed`: forzar (true) u ocultar (false) las líneas de gastos fijos y resultado; por defecto, solo si alguna columna las trae.
 * @returns {Array<{key: string, kind: "line"|"sub"|"total", name?: string, label?: string, cells: Record<string, {v: number|null, pct: number|null}>, openCogs?: boolean}>}
 */
export function cascadeRows(columns, { fixed } = {}) {
  const cols = columns.filter(Boolean);
  const hasFixed = fixed ?? cols.some((c) => c.w && c.w.fixed !== null && c.w.fixed !== undefined);
  const cells = (get, pctKey) => Object.fromEntries(cols.map((c) => [c.key, { v: c.w ? get(c.w) : null, pct: pctKey ? pickPct(c.w, pctKey) : null }]));
  const line = (key, kind, extra = {}) => ({ key, kind, name: WF_NAME[key], cells: cells((w) => pick(w, key), key), ...extra });
  const rows = [];
  rows.push(line("gross", "line"));
  if (!allZero(cols, (w) => w?.tax)) rows.push(line("tax", "line"));
  rows.push(line("net", "sub"));
  rows.push(line("cogs", "line", { openCogs: true }));
  rows.push(line("gross_profit", "sub"));
  if (!allZero(cols, (w) => w?.variable?.seller_commission)) rows.push(line("seller_commission", "line"));
  if (!allZero(cols, (w) => w?.variable?.payment_fee)) rows.push(line("payment_fee", "line"));
  for (const r of ruleKeys(cols)) {
    if (cols.every((c) => cents(ruleAmount(c.w, r.key)) === 0)) continue;
    rows.push({ key: `rule:${r.key}`, kind: "line", label: r.label, cells: Object.fromEntries(cols.map((c) => [c.key, { v: c.w ? ruleAmount(c.w, r.key) ?? 0 : null, pct: null }])) });
  }
  if (!allZero(cols, (w) => w?.variable?.manual)) rows.push(line("manual", "line"));
  const anyVariable = !allZero(cols, (w) => w?.variable?.total);
  if (anyVariable) rows.push(line("variable_total", "sub"));
  // Sin gastos fijos (una orden, una ventana) y sin variables, el margen de contribución es la ganancia bruta: no se repite.
  if (anyVariable || hasFixed) rows.push(line("contribution", "sub"));
  if (hasFixed) {
    rows.push(line("fixed", "line"));
    rows.push(line("result", "total"));
  }
  return rows;
}

/** ¿Cuadra la cascada de una columna consigo misma? (control visual: neto − costo = ganancia bruta, etc.). Devuelve las líneas que no suman al centavo. */
export function selfCheck(w) {
  if (!w) return [];
  const bad = [];
  const v = w.variable || {};
  if (cents(w.net) !== cents(w.gross) - cents(w.tax)) bad.push("net");
  if (cents(w.gross_profit) !== cents(w.net) - cents(w.cogs)) bad.push("gross_profit");
  const rules = (v.percent_rules || []).reduce((a, r) => a + cents(r.amount), 0);
  if (v.total !== undefined && cents(v.total) !== cents(v.seller_commission) + cents(v.payment_fee) + rules + cents(v.manual)) bad.push("variable_total");
  if (w.contribution != null && v.total !== undefined && cents(w.contribution) !== cents(w.gross_profit) - cents(v.total)) bad.push("contribution");
  if (w.result != null && w.fixed != null && cents(w.result) !== cents(w.contribution) - cents(w.fixed)) bad.push("result");
  return bad;
}
