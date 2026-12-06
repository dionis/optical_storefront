// Textos nuevos de F6 «Venta y pedidos» (6-dic-2026): Pedidos (admin/OrdersTab.jsx) y Pacientes (admin/Patients.jsx).
// Solo del panel: se registra en parts/admin.js. es y en llevan las mismas claves.
// ── Mapa del módulo (FD · 6-dic-2026) ──
// Contenido: 10 claves de texto (es y en llevan las mismas; lo comprueba scripts/check-i18n.mjs). Prefijos principales:
//            adm.f6.* (10).
// Registro: se suma al diccionario del panel desde i18n/parts/index.js → i18n/adminDict.js (solo panel; la tienda tiene
//           su propio diccionario en i18n/translations.js).
// Lo usan: OrdersTab.jsx, Patients.jsx
// Ojo: no borrar claves a mano: varias se componen en código (`t(prefijo + estado)`); la lista de las posiblemente
//      dinámicas está en docs-final/PENDIENTES.md.
export default {
  es: {
    "adm.f6.ord.sub": "Pedidos de la tienda y de la web. La tienda y el período son los de la barra de arriba.",
    "adm.f6.ord.allDates": "Sin límite de fechas",
    "adm.f6.ord.allDatesNote": "Se muestran los pedidos de todas las fechas (abriste un pedido concreto o «todos»).",
    "adm.f6.ord.useBar": "Usar el período de la barra",
    "adm.f6.ord.pageTotal": "Total de esta página · {n} pedidos",
    "adm.f6.ord.viewSheet": "Ver ficha de venta",
    "adm.f6.ord.close": "Cerrar",
    "adm.f6.ord.searchLbl": "Buscar",
    "adm.f6.pt.searchLbl": "Buscar paciente",
    "adm.f6.pt.tierCol": "Categoría",
  },
  en: {
    "adm.f6.ord.sub": "Store and web orders. Store and period come from the bar above.",
    "adm.f6.ord.allDates": "No date limit",
    "adm.f6.ord.allDatesNote": "Showing orders from all dates (you opened a specific order or «all»).",
    "adm.f6.ord.useBar": "Use the bar's period",
    "adm.f6.ord.pageTotal": "Total of this page · {n} orders",
    "adm.f6.ord.viewSheet": "View sale record",
    "adm.f6.ord.close": "Close",
    "adm.f6.ord.searchLbl": "Search",
    "adm.f6.pt.searchLbl": "Search patient",
    "adm.f6.pt.tierCol": "Category",
  },
};
