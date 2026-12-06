// F5 · P1 (6-dic-2026): el desglose de «Resultado por tienda» habla la cascada (PnlBreakdown.jsx). Textos nuevos de las
// seis pestañas (Ingreso neto, Ganancia bruta, Costos, Margen de contribución, Resultado, Punto de equilibrio) y de las
// filas de «ajuste». Va DESPUÉS de pnl-breakdown.js y finance-f4.js: pisa los rótulos viejos. Las mismas claves en es y en.
// ── Mapa del módulo (FD · 6-dic-2026) ──
// Contenido: 23 claves de texto (es y en llevan las mismas; lo comprueba scripts/check-i18n.mjs). Prefijos principales:
//            adm.brk.* (19), adm.f4.* (4).
// Registro: se suma al diccionario del panel desde i18n/parts/index.js → i18n/adminDict.js (solo panel; la tienda tiene
//           su propio diccionario en i18n/translations.js).
// Lo usan: PnlBreakdown.jsx
// Ojo: no borrar claves a mano: varias se componen en código (`t(prefijo + estado)`); la lista de las posiblemente
//      dinámicas está en docs-final/PENDIENTES.md.
const es = {
  "adm.brk.tab.sales": "Ingreso neto",
  "adm.brk.tab.gross": "Ganancia bruta",
  "adm.brk.tab.costs": "Costos del mes",
  "adm.brk.tab.margin": "Margen de contribución",
  "adm.brk.tab.result": "Resultado del mes",
  "adm.brk.tab.breakeven": "Punto de equilibrio",
  "adm.brk.gross.lead": "Lo que queda de lo vendido después de pagar lo que costó el material (monturas, lentes y tratamientos).",
  "adm.brk.gross.pct": "{pct} del ingreso neto",
  "adm.brk.gross.where": "Es la misma «Ganancia bruta» de la tabla y del Estado mensual. Aún no resta comisiones, reserva ni gastos fijos.",
  "adm.brk.costs.perSale": "Artículos «por venta» (estuche, limpiador…)",
  "adm.brk.costs.perSaleSrc": "Lo que se carga en cada venta según la ficha de costos de la tienda",
  "adm.brk.cogs.adjust": "Costo de material anotado a mano",
  "adm.brk.cogs.adjustSrc": "Pedidos en los que el dueño escribió el costo del material: la diferencia con lo que calcularon las reglas",
  "adm.brk.comm.adjust": "Ajuste de comisiones",
  "adm.brk.comm.adjustSrc": "Diferencia de redondeo entre la suma por vendedor y la comisión de la cuenta",
  "adm.brk.fees.adjust": "Cobros registrados en otro mes",
  "adm.brk.fees.adjustSrc": "La comisión se cuenta en el mes de la venta; aquí el detalle va por fecha de cobro",
  "adm.brk.rules.src": "% del ingreso neto de cada venta (regla del dueño)",
  "adm.brk.margin.lead": "El margen de contribución: qué parte de cada dólar vendido queda después de los costos que dependen de vender (lo vendido, comisiones, la reserva y los variables).",
  "adm.f4.sc.tab.gross": "Ganancia bruta",
  "adm.f4.sc.tab.margin": "Margen de contribución",
  "adm.f4.sc.tab.result": "Resultado del mes",
  "adm.f4.sc.tab.costs": "Costos del mes",
};
const en = {
  "adm.brk.tab.sales": "Net income",
  "adm.brk.tab.gross": "Gross profit",
  "adm.brk.tab.costs": "Costs of the month",
  "adm.brk.tab.margin": "Contribution margin",
  "adm.brk.tab.result": "Result of the month",
  "adm.brk.tab.breakeven": "Break-even",
  "adm.brk.gross.lead": "What is left of what was sold after paying for the material (frames, lenses and treatments).",
  "adm.brk.gross.pct": "{pct} of net income",
  "adm.brk.gross.where": "It is the same «Gross profit» as the table and the Monthly statement. It does not yet subtract commissions, the reserve or fixed expenses.",
  "adm.brk.costs.perSale": "«Per sale» items (case, cleaner…)",
  "adm.brk.costs.perSaleSrc": "Charged on every sale according to the store's cost sheet",
  "adm.brk.cogs.adjust": "Material cost typed by hand",
  "adm.brk.cogs.adjustSrc": "Orders where the owner typed the material cost: the difference with what the rules computed",
  "adm.brk.comm.adjust": "Commission adjustment",
  "adm.brk.comm.adjustSrc": "Rounding difference between the sum by seller and the account's commission",
  "adm.brk.fees.adjust": "Payments recorded in another month",
  "adm.brk.fees.adjustSrc": "The fee counts in the month of the sale; the detail here goes by payment date",
  "adm.brk.rules.src": "% of each sale's net income (owner's rule)",
  "adm.brk.margin.lead": "The contribution margin: what part of every dollar sold is left after the costs that depend on selling (goods, commissions, the reserve and the variables).",
  "adm.f4.sc.tab.gross": "Gross profit",
  "adm.f4.sc.tab.margin": "Contribution margin",
  "adm.f4.sc.tab.result": "Result of the month",
  "adm.f4.sc.tab.costs": "Costs of the month",
};
export default { es, en };
