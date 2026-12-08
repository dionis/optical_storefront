// Tema por tienda del panel (useStoreTheme.js, AdminShell.jsx): la píldora de
// la barra superior que dice siempre en qué tienda se está, el selector de
// tienda compartido (StoreFilter.jsx) y el botón de modo claro / oscuro /
// sistema que va junto al idioma.
// ── Mapa del módulo (FD · 6-dic-2026) ──
// Contenido: 17 claves de texto (es y en llevan las mismas; lo comprueba scripts/check-i18n.mjs). Prefijos principales:
//            adm.bar.* (7), adm.theme.* (6), adm.mode.* (4).
// Registro: se suma al diccionario del panel desde i18n/parts/index.js → i18n/adminDict.js (solo panel; la tienda tiene
//           su propio diccionario en i18n/translations.js).
// Lo usan: GlobalFilterBar.jsx, StoreFilter.jsx, AdminShell.jsx, ui/FilterBar.jsx, DiscountsVoids.jsx, Journal.jsx
// Ojo: no borrar claves a mano: varias se componen en código (`t(prefijo + estado)`); la lista de las posiblemente
//      dinámicas está en docs-final/PENDIENTES.md.
export default {
  es: {
    "adm.theme.current": "Tienda actual",
    "adm.theme.allStores": "Todas las tiendas",
    "adm.theme.online": "Tienda online",
    "adm.theme.pick": "Elegir tienda",
    "adm.theme.search": "Buscar tienda…",
    "adm.theme.noMatch": "Ninguna tienda coincide",
    "adm.mode.light": "Modo claro",
    "adm.mode.dark": "Modo oscuro",
    "adm.mode.system": "Modo del sistema",
    "adm.mode.next": "Pulsa para: {mode}",
    // Barra de filtros global (GlobalFilterBar.jsx): tienda · período · rango · exportar.
    "adm.bar.aria": "Filtros del panel",
    "adm.bar.period": "Período",
    "adm.bar.range": "Rango de fechas",
    "adm.bar.rangeHint": "Pulsa para elegir las fechas",
    "adm.bar.export": "Exportar",
    "adm.bar.export.none": "Esta pantalla no tiene nada que exportar",
    "adm.bar.export.noFormat": "{format}: no disponible en esta pantalla",
  },
  en: {
    "adm.theme.current": "Current store",
    "adm.theme.allStores": "All stores",
    "adm.theme.online": "Online store",
    "adm.theme.pick": "Choose store",
    "adm.theme.search": "Search store…",
    "adm.theme.noMatch": "No store matches",
    "adm.mode.light": "Light mode",
    "adm.mode.dark": "Dark mode",
    "adm.mode.system": "System mode",
    "adm.mode.next": "Click for: {mode}",
    "adm.bar.aria": "Panel filters",
    "adm.bar.period": "Period",
    "adm.bar.range": "Date range",
    "adm.bar.rangeHint": "Click to pick the dates",
    "adm.bar.export": "Export",
    "adm.bar.export.none": "Nothing to export on this screen",
    "adm.bar.export.noFormat": "{format}: not available on this screen",
  },
};
