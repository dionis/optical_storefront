// Ojito de los campos de contraseña (components/PasswordInput.jsx), tienda y panel.
// ── Mapa del módulo (FD · 6-dic-2026) ──
// Contenido: 2 claves de texto (es y en llevan las mismas; lo comprueba scripts/check-i18n.mjs). Prefijos principales:
//            pw.show.* (1), pw.hide.* (1).
// Registro: se suma al diccionario del panel desde i18n/parts/index.js → i18n/adminDict.js (solo panel; la tienda tiene
//           su propio diccionario en i18n/translations.js).
// Lo usan: components/PasswordInput.jsx
// Ojo: no borrar claves a mano: varias se componen en código (`t(prefijo + estado)`); la lista de las posiblemente
//      dinámicas está en docs-final/PENDIENTES.md.
export default {
  es: {
    "pw.show": "Mostrar contraseña",
    "pw.hide": "Ocultar contraseña",
  },
  en: {
    "pw.show": "Show password",
    "pw.hide": "Hide password",
  },
};
