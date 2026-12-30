// Por qué una sección de «Editar pedido» está bloqueada para quien mira (clave i18n), o null si puede usarla.
// Una sola regla para la ventana (EditSaleWindow.jsx) y para los accesos directos de la ficha (SaleDetailPanel.jsx, F32).
export function editTabBlock(key, { canData = false, canLines = false, canCost = false, rxAllowed = false } = {}) {
  if (key === "data") return canData ? null : "adm.f27.why.data";
  if (key === "frame") return canLines ? null : "adm.f27.why.lines";
  if (key === "cost") return canCost || canLines ? null : "adm.f27.why.cost";
  if (key === "rx") return canData && rxAllowed ? null : rxAllowed ? "adm.f27.why.data" : "adm.f27.why.rx";
  return canLines ? null : "adm.f27.why.pay";
}
