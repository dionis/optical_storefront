// Textos nuevos de F11 · «Menos desplazamiento» (6-dic-2026): lista compacta del teléfono, pestañas y secciones de las pantallas
// que se partieron, y la barra de acciones. Solo del panel: se registra en parts/admin.js. es y en llevan las mismas claves.
// ── Mapa del módulo (F11 · 6-dic-2026) ──
// Prefijo: adm.f11.sc.* (y adm.f11.more / adm.f11.less). Registro: se suma al diccionario del panel desde i18n/parts/admin.js → i18n/adminDict.js.
// Lo usan: DataTable.jsx y las pantallas partidas en pestañas o secciones (ver INFORME-F11.md).
// Ojo: no borrar claves a mano: la lista de las posiblemente dinámicas está en docs-final/PENDIENTES.md.
export default {
  es: {
    "adm.f11.more": "+{n}",
    "adm.f11.moreLabel": "Ver {n} datos más de esta fila",
    "adm.f11.less": "Menos",
    "adm.f11.sc.pos.limits": "Límites y recargos",
    "adm.f11.sc.sync.state": "Estado y ejecución",
    "adm.f11.sc.ai.balances": "Saldos y alertas",
    "adm.f11.sc.ai.usage": "Consumo",
    "adm.f11.sc.unsaved": "Hay cambios sin guardar",
  },
  en: {
    "adm.f11.more": "+{n}",
    "adm.f11.moreLabel": "Show {n} more fields of this row",
    "adm.f11.less": "Less",
    "adm.f11.sc.pos.limits": "Limits and surcharges",
    "adm.f11.sc.sync.state": "Status and run",
    "adm.f11.sc.ai.balances": "Balances and alerts",
    "adm.f11.sc.ai.usage": "Usage",
    "adm.f11.sc.unsaved": "You have unsaved changes",
  },
};
