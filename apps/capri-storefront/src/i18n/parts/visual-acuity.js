// Agudeza visual sin/con lentes y ojo dominante (VisualAcuityCard.jsx,
// visualAcuity.js; backend lib/visual-acuity.ts). Dueño, 18-nov-2026.
// ── Mapa del módulo (FD · 6-dic-2026) ──
// Contenido: 19 claves de texto (es y en llevan las mismas; lo comprueba scripts/check-i18n.mjs). Prefijos principales:
//            adm.va.* (17), adm.err.* (2).
// Registro: se suma al diccionario del panel desde i18n/parts/index.js → i18n/adminDict.js (solo panel; la tienda tiene
//           su propio diccionario en i18n/translations.js).
// Lo usan: VisualAcuityCard.jsx, PosSale.jsx, SaleDetailPanel.jsx, SaleDocuments.jsx
// Ojo: no borrar claves a mano: varias se componen en código (`t(prefijo + estado)`); la lista de las posiblemente
//      dinámicas está en docs-final/PENDIENTES.md.
export default {
  es: {
    "adm.va.title": "Agudeza visual (lejos)",
    "adm.va.sc": "Sin lentes (sc)",
    "adm.va.cc": "Con lentes (cc)",
    "adm.va.eye.od": "OD",
    "adm.va.eye.os": "OI",
    "adm.va.eye.ou": "AO",
    "adm.va.bad": "Escribe una línea de la tabla de Snellen (20/20, 20/40, 20/100-2…) o CD, MM, PL, NPL.",
    "adm.va.badLong": "Hay una agudeza visual que no es válida. Usa la notación de Snellen (20/20, 20/100-2), 6/x, decimal (0.5) o CD (cuenta dedos), MM (movimiento de manos), PL (percibe luz), NPL (no percibe luz).",
    "adm.va.gain": "Mejora con lentes:",
    "adm.va.gainShort": "Líneas",
    "adm.va.lines": "{n} líneas",
    "adm.va.dominant": "Ojo dominante",
    "adm.va.dominantHint": "Toca otra vez para quitarlo",
    "adm.va.code.CF": "CD (cuenta dedos)",
    "adm.va.code.HM": "MM (mov. de manos)",
    "adm.va.code.LP": "PL (percibe luz)",
    "adm.va.code.NLP": "NPL (no percibe luz)",
    "adm.err.pos.va_invalid": "Hay una agudeza visual que no es válida.",
    "adm.err.pos.dominant_eye_invalid": "El ojo dominante debe ser OD u OI.",
  },
  en: {
    "adm.va.title": "Visual acuity (distance)",
    "adm.va.sc": "Without glasses (sc)",
    "adm.va.cc": "With glasses (cc)",
    "adm.va.eye.od": "OD",
    "adm.va.eye.os": "OS",
    "adm.va.eye.ou": "OU",
    "adm.va.bad": "Type a Snellen line (20/20, 20/40, 20/100-2…) or CF, HM, LP, NLP.",
    "adm.va.badLong": "A visual acuity is not valid. Use Snellen notation (20/20, 20/100-2), 6/x, decimal (0.5) or CF (counts fingers), HM (hand motion), LP (light perception), NLP (no light perception).",
    "adm.va.gain": "Gain with glasses:",
    "adm.va.gainShort": "Lines",
    "adm.va.lines": "{n} lines",
    "adm.va.dominant": "Dominant eye",
    "adm.va.dominantHint": "Tap again to clear it",
    "adm.va.code.CF": "CF (counts fingers)",
    "adm.va.code.HM": "HM (hand motion)",
    "adm.va.code.LP": "LP (light perception)",
    "adm.va.code.NLP": "NLP (no light perception)",
    "adm.err.pos.va_invalid": "A visual acuity is not valid.",
    "adm.err.pos.dominant_eye_invalid": "The dominant eye must be OD or OS.",
  },
};
