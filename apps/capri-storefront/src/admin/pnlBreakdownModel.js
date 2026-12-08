// ─────────────────────────────────────────────────────────────────────────────
// pnlBreakdownModel.js — el modelo PURO del desglose «de dónde sale» de Resultado por tienda (F5 · P1).
//
// Para qué sirve: PnlBreakdown.jsx pinta las seis pestañas del desglose (Ingreso neto, Ganancia bruta, Costos,
// Margen de contribución, Resultado y Punto de equilibrio) leyendo `GET /admin/store-costs/breakdown`. Desde F5 ese
// desglose habla la CASCADA (T18/T19/T21): trae `waterfall` — el mismo objeto que la tabla de la pantalla y que el
// Estado mensual — y esta pantalla no calcula dinero: ordena, nombra y deja constancia de las diferencias.
// Este archivo concentra lo que se puede probar sin React (`pnlBreakdownModel.test.mjs`):
//   · `tabOfRow(key)`    qué pestaña abre cada fila de la cascada (para que TODA fila de la tabla tenga su desglose),
//   · `costLines(b)`     las líneas de la pestaña «Costos» en centavos, y su total (= ingreso neto − resultado),
//   · `partsGap(b)`      lo que el detalle (por método, por vendedor, por tipo de costo) NO suma de su línea de la cascada.
//
// Cuándo usarlo: PnlBreakdown.jsx y StoreCosts.jsx (qué abre cada celda). Nada más.
// ─────────────────────────────────────────────────────────────────────────────
// ── Mapa del módulo (FD · 6-dic-2026) ──
// Lo usan: PnlBreakdown.jsx, StoreCosts.jsx, pnlBreakdownModel.test.mjs

/** Las pestañas del desglose, en el orden de la cascada. */
export const BREAKDOWN_TABS = ["sales", "gross", "costs", "margin", "result", "breakeven"];

/** Qué pestaña abre cada línea de la cascada (`cascadeRows`) y las que Resultado por tienda añade debajo. */
const ROW_TAB = {
  gross: "sales",
  tax: "sales",
  net: "sales",
  gross_profit: "gross",
  seller_commission: "costs",
  payment_fee: "costs",
  manual: "costs",
  variable_total: "costs",
  contribution: "margin",
  fixed: "costs",
  fixed_own: "costs",
  fixed_shared: "costs",
  result: "result",
  break_even: "breakeven",
};

/**
 * La pestaña del desglose que explica una fila de la tabla de la cascada. El costo de lo vendido (`cogs`) NO está
 * aquí: abre su propio «Desglose del costo» (CostBreakdown), que es por pedido.
 * @param {string} key Clave de la fila (`net`, `rule:reserva_devoluciones`, `fixed_own`…).
 * @returns {string|null}
 */
export function tabOfRow(key) {
  if (typeof key !== "string") return null;
  if (key.startsWith("rule:")) return "costs";
  return ROW_TAB[key] ?? null;
}

/** Dólares → centavos enteros (nunca se compara con flotantes). */
export const cents = (v) => Math.round((Number(v) || 0) * 100);

/**
 * Las líneas de «Costos del mes» en centavos, todas de la cascada: costo de lo vendido, comisión de vendedores,
 * comisión del cobro, cada regla por % (la reserva…), variables manuales y gastos fijos del mes.
 * `total` = suma de las líneas = ingreso neto − resultado (la prueba lo comprueba).
 * @param {object} b Respuesta de /admin/store-costs/breakdown.
 */
export function costLines(b) {
  const w = b?.waterfall;
  if (!w) return null;
  const v = w.variable || {};
  const rules = (v.percent_rules || []).map((r) => ({ key: r.key, label: r.label || r.key, cents: cents(r.amount) }));
  const lines = {
    cogs: cents(w.cogs),
    seller: cents(v.seller_commission),
    fee: cents(v.payment_fee),
    rules,
    manual: cents(v.manual),
    fixed: cents(w.fixed),
  };
  const total = lines.cogs + lines.seller + lines.fee + rules.reduce((a, r) => a + r.cents, 0) + lines.manual + lines.fixed;
  return { ...lines, total };
}

/**
 * Cuánto NO suma el detalle de cada línea con su línea de la cascada, en centavos (el servidor lo manda ya como
 * `adjust`): costo de material anotado a mano por el dueño, cobros de ventas registrados en otro mes, redondeo de
 * comisiones. Cero = el detalle suma exacto y no se enseña ninguna fila de ajuste.
 */
export function partsGap(b) {
  return {
    cogs: cents(b?.cogs?.adjust),
    fee: cents(b?.fees?.adjust),
    seller: cents(b?.commissions?.adjust),
  };
}
