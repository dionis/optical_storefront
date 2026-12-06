// Pedidos y etapas (StoreOrders.jsx): atrasados frente a la fecha prometida
// (HU-33) y lo que se añadió después del diccionario del Ejecutivo (exec.js).
// Claves adm.so.*. Parte propia para no pisar exec.js desde otra tarea.
// ── Mapa del módulo (FD · 6-dic-2026) ──
// Contenido: 8 claves de texto (es y en llevan las mismas; lo comprueba scripts/check-i18n.mjs). Prefijos principales:
//            adm.so.* (8).
// Registro: se suma al diccionario del panel desde i18n/parts/index.js → i18n/adminDict.js (solo panel; la tienda tiene
//           su propio diccionario en i18n/translations.js).
// Lo usan: StoreOrders.jsx, StoreAssortment.jsx
// Ojo: no borrar claves a mano: varias se componen en código (`t(prefijo + estado)`); la lista de las posiblemente
//      dinámicas está en docs-final/PENDIENTES.md.
export default {
  es: {
    "adm.so.late": "Atrasados",
    "adm.so.lateHint": "Pedidos sin entregar cuya fecha prometida al paciente ya pasó, deban o no saldo. La fecha es la que imprime el recibo de la venta.",
    "adm.so.lateDays": "{n} d",
    "adm.so.lateDaysHint": "Prometido para el {date}: lleva {n} día(s) de atraso",
    "adm.so.lateAlert": "{n} pasaron la fecha prometida sin entregarse",
    "adm.so.flt.lateOn": "Sí",
    "adm.so.stgCountsOnly": "Solo la cantidad por etapa: el importe lo ve únicamente el administrador.",
    "adm.so.col.sku": "SKU",
  },
  en: {
    "adm.so.late": "Late",
    "adm.so.lateHint": "Undelivered orders whose promised date has passed, whether or not a balance is owed. The date is the one printed on the sale's receipt.",
    "adm.so.lateDays": "{n} d",
    "adm.so.lateDaysHint": "Promised for {date}: {n} day(s) late",
    "adm.so.lateAlert": "{n} passed their promised date undelivered",
    "adm.so.flt.lateOn": "Yes",
    "adm.so.stgCountsOnly": "Counts per stage only: the amount is visible to the administrator alone.",
    "adm.so.col.sku": "SKU",
  },
};
