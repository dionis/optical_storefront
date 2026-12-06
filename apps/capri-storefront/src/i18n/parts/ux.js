// Textos de los componentes compartidos del panel (src/admin/ui/*.jsx, F2 del
// programa «Panel de premio»): estados de carga/error/vacío, paginación y
// densidad de DataTable, menú de exportar, barra de filtros, variaciones.
// Claves adm.ux.*; es y en SIEMPRE con las mismas claves (se comprueba en el
// harness `harness/ui.html?lang=en`). Los nombres de los períodos y de la tienda
// siguen en exec.js / admin-theme.js y se reutilizan.
// ── Mapa del módulo (FD · 6-dic-2026) ──
// Contenido: 34 claves de texto (es y en llevan las mismas; lo comprueba scripts/check-i18n.mjs). Prefijos principales:
//            adm.ux.* (34).
// Registro: se suma al diccionario del panel desde i18n/parts/index.js → i18n/adminDict.js (solo panel; la tienda tiene
//           su propio diccionario en i18n/translations.js).
// Lo usan: DataTable.jsx, ui/ErrorState.jsx, ui/FilterBar.jsx, DiscountsVoids.jsx, ReceivablesAging.jsx, ui/Delta.jsx
// Ojo: no borrar claves a mano: varias se componen en código (`t(prefijo + estado)`); la lista de las posiblemente
//      dinámicas está en docs-final/PENDIENTES.md.
export default {
  es: {
    "adm.ux.retry": "Reintentar",
    "adm.ux.loading": "Cargando…",
    "adm.ux.refreshing": "Actualizando…",
    "adm.ux.errorTitle": "No se pudo cargar",
    "adm.ux.errorHint": "Revisa tu conexión e inténtalo de nuevo.",
    "adm.ux.staleTitle": "No se pudo actualizar",
    "adm.ux.staleHint": "Estás viendo los últimos datos guardados.",
    "adm.ux.emptyTitle": "Nada que mostrar",
    "adm.ux.noData": "Sin datos",
    "adm.ux.close": "Cerrar",
    "adm.ux.back": "Volver",
    "adm.ux.seeMore": "Ver {n} más",
    "adm.ux.seeLess": "Ver menos",
    "adm.ux.export": "Exportar",
    "adm.ux.exportNone": "No hay nada que exportar todavía",
    "adm.ux.search": "Buscar…",
    "adm.ux.store": "Tienda",
    "adm.ux.period": "Período",
    "adm.ux.storeLocked": "Tienda fijada",
    "adm.ux.required": "obligatorio",
    "adm.ux.up": "Sube {v}",
    "adm.ux.down": "Baja {v}",
    "adm.ux.flat": "Sin cambio",
    "adm.ux.vsPrev": "vs período anterior",
    "adm.ux.prev": "Anterior",
    "adm.ux.next": "Siguiente",
    "adm.ux.pageRange": "{from}–{to} de {total}",
    "adm.ux.rowsPerPage": "Filas por página",
    "adm.ux.density": "Densidad de la tabla",
    "adm.ux.densityCompact": "Compacta",
    "adm.ux.densityComfort": "Cómoda",
    "adm.ux.sections": "Secciones",
    "adm.ux.toggleSection": "Mostrar u ocultar la sección",
    "adm.ux.range": "Rango de fechas",
  },
  en: {
    "adm.ux.retry": "Retry",
    "adm.ux.loading": "Loading…",
    "adm.ux.refreshing": "Updating…",
    "adm.ux.errorTitle": "Couldn't load this",
    "adm.ux.errorHint": "Check your connection and try again.",
    "adm.ux.staleTitle": "Couldn't update",
    "adm.ux.staleHint": "You're seeing the last saved data.",
    "adm.ux.emptyTitle": "Nothing to show",
    "adm.ux.noData": "No data",
    "adm.ux.close": "Close",
    "adm.ux.back": "Back",
    "adm.ux.seeMore": "Show {n} more",
    "adm.ux.seeLess": "Show less",
    "adm.ux.export": "Export",
    "adm.ux.exportNone": "Nothing to export yet",
    "adm.ux.search": "Search…",
    "adm.ux.store": "Store",
    "adm.ux.period": "Period",
    "adm.ux.storeLocked": "Store locked",
    "adm.ux.required": "required",
    "adm.ux.up": "Up {v}",
    "adm.ux.down": "Down {v}",
    "adm.ux.flat": "No change",
    "adm.ux.vsPrev": "vs previous period",
    "adm.ux.prev": "Previous",
    "adm.ux.next": "Next",
    "adm.ux.pageRange": "{from}–{to} of {total}",
    "adm.ux.rowsPerPage": "Rows per page",
    "adm.ux.density": "Table density",
    "adm.ux.densityCompact": "Compact",
    "adm.ux.densityComfort": "Comfortable",
    "adm.ux.sections": "Sections",
    "adm.ux.toggleSection": "Show or hide the section",
    "adm.ux.range": "Date range",
  },
};
