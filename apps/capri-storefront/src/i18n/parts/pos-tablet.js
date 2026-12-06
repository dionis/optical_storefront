// Punto de venta en tablet (7-nov-2026): captura con la cámara (receta y
// montura del cliente), pasos con su número y avisos de la hoja inferior.
// Español primero; inglés con las mismas claves.
// ── Mapa del módulo (FD · 6-dic-2026) ──
// Contenido: 8 claves de texto (es y en llevan las mismas; lo comprueba scripts/check-i18n.mjs). Prefijos principales:
//            adm.pos.* (8).
// Registro: se suma al diccionario del panel desde i18n/parts/index.js → i18n/adminDict.js (solo panel; la tienda tiene
//           su propio diccionario en i18n/translations.js).
// Lo usan: PosCapture.jsx, pos/PosStepper.jsx, pos/StepRx.jsx
// Ojo: no borrar claves a mano: varias se componen en código (`t(prefijo + estado)`); la lista de las posiblemente
//      dinámicas está en docs-final/PENDIENTES.md.
export default {
  es: {
    "adm.pos.cap.camera": "Tomar foto",
    "adm.pos.cap.gallery": "Elegir de la galería",
    "adm.pos.cap.retake": "Repetir foto",
    "adm.pos.cap.remove": "Quitar",
    "adm.pos.cap.preview": "Foto de la receta",
    "adm.pos.cap.pdf": "PDF adjunto",
    "adm.pos.steps.label": "Pasos de la venta",
    "adm.pos.steps.of": "Paso {n} de {total}",
  },
  en: {
    "adm.pos.cap.camera": "Take photo",
    "adm.pos.cap.gallery": "Choose from gallery",
    "adm.pos.cap.retake": "Retake photo",
    "adm.pos.cap.remove": "Remove",
    "adm.pos.cap.preview": "Prescription photo",
    "adm.pos.cap.pdf": "PDF attached",
    "adm.pos.steps.label": "Sale steps",
    "adm.pos.steps.of": "Step {n} of {total}",
  },
};
