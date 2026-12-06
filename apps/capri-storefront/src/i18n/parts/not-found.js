// Página «no encontrada» (404) de la tienda: pages/NotFound.jsx, ruta `*`.
// ── Mapa del módulo (FD · 6-dic-2026) ──
// Contenido: 7 claves de texto (es y en llevan las mismas; lo comprueba scripts/check-i18n.mjs). Prefijos principales:
//            nf.code.* (1), nf.title.* (1), nf.text.* (1), nf.catalog.* (1), nf.home.* (1).
// Registro: se suma al diccionario del panel desde i18n/parts/index.js → i18n/adminDict.js (solo panel; la tienda tiene
//           su propio diccionario en i18n/translations.js).
// Lo usan: pages/NotFound.jsx
// Ojo: no borrar claves a mano: varias se componen en código (`t(prefijo + estado)`); la lista de las posiblemente
//      dinámicas está en docs-final/PENDIENTES.md.
export default {
  es: {
    "nf.code": "404",
    "nf.title": "Esta página no existe",
    "nf.text": "La dirección que buscas no existe o ya no está disponible. Puedes volver al catálogo o escribirnos si necesitas ayuda.",
    "nf.catalog": "Ver el catálogo",
    "nf.home": "Ir al inicio",
    "nf.contact": "Contacto",
    "nf.docTitle": "Página no encontrada",
  },
  en: {
    "nf.code": "404",
    "nf.title": "This page doesn't exist",
    "nf.text": "The address you are looking for doesn't exist or is no longer available. You can go back to the catalog or write to us if you need help.",
    "nf.catalog": "Browse the catalog",
    "nf.home": "Go to home",
    "nf.contact": "Contact",
    "nf.docTitle": "Page not found",
  },
};
