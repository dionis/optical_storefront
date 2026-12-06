// Flujo de la venta en el POS (PosSale.jsx): el total que acompaña cada paso
// (`adm.pos.flow.*`, PosRunningTotal en PosSaleSummary.jsx), las opciones
// rápidas de lentes para la montura que trae el cliente (`adm.pos.preset.*`) y
// el aviso de teléfono o correo ya registrado en el paso Cliente
// (`adm.pos.dup.*`, HU-18). Parte propia para no chocar con pos-rx.js,
// pos-frame.js ni lens-finish.js en translations.js.
// ── Mapa del módulo (FD · 6-dic-2026) ──
// Contenido: 21 claves de texto (es y en llevan las mismas; lo comprueba scripts/check-i18n.mjs). Prefijos principales:
//            adm.pos.* (21).
// Registro: se suma al diccionario del panel desde i18n/parts/index.js → i18n/adminDict.js (solo panel; la tienda tiene
//           su propio diccionario en i18n/translations.js).
// Lo usan: PosSaleSummary.jsx, pos/LensPicker.jsx, pos/StepCustomer.jsx, pos/StepPrice.jsx
// Ojo: no borrar claves a mano: varias se componen en código (`t(prefijo + estado)`); la lista de las posiblemente
//      dinámicas está en docs-final/PENDIENTES.md.
export default {
  es: {
    "adm.pos.flow.title": "Total en curso",
    "adm.pos.flow.treatments": "Tratamientos",
    "adm.pos.flow.inLenses": "incl. en lentes",
    "adm.pos.flow.subtotal": "Subtotal (lista)",
    "adm.pos.flow.updating": "actualizando…",
    "adm.pos.flow.stale": "Sin actualizar: se muestra lo último calculado.",
    "adm.pos.flow.pending": "Pendiente de calcular",
    "adm.pos.flow.lensesLater": "Se eligen en el paso Lentes",
    "adm.pos.flow.toggle": "Mostrar u ocultar el desglose",
    "adm.pos.preset.title": "Opciones rápidas para la montura del paciente",
    "adm.pos.preset.hint": "Un toque rellena diseño, material y tratamientos; abajo se puede ajustar.",
    "adm.pos.preset.sv_basic": "Monofocal básico",
    "adm.pos.preset.sv_ar": "Monofocal AR",
    "adm.pos.preset.sv_photo": "Fotocromático",
    "adm.pos.preset.bifocal": "Bifocal",
    "adm.pos.preset.prog": "Progresivo",
    "adm.pos.preset.prog_ar": "Progresivo AR",
    "adm.pos.dup.phone": "Este teléfono ya está registrado: {name}",
    "adm.pos.dup.email": "Este correo ya está registrado: {name}",
    "adm.pos.dup.use": "Usar este paciente",
    "adm.pos.dup.other": "Es otra persona",
  },
  en: {
    "adm.pos.flow.title": "Running total",
    "adm.pos.flow.treatments": "Treatments",
    "adm.pos.flow.inLenses": "incl. in lenses",
    "adm.pos.flow.subtotal": "Subtotal (list)",
    "adm.pos.flow.updating": "updating…",
    "adm.pos.flow.stale": "Not updated: showing the last figures calculated.",
    "adm.pos.flow.pending": "Not calculated yet",
    "adm.pos.flow.lensesLater": "Chosen in the Lenses step",
    "adm.pos.flow.toggle": "Show or hide the breakdown",
    "adm.pos.preset.title": "Quick lens options for the patient's own frame",
    "adm.pos.preset.hint": "One tap fills design, material and treatments; adjust below if needed.",
    "adm.pos.preset.sv_basic": "Basic single vision",
    "adm.pos.preset.sv_ar": "Single vision + AR",
    "adm.pos.preset.sv_photo": "Photochromic",
    "adm.pos.preset.bifocal": "Bifocal",
    "adm.pos.preset.prog": "Progressive",
    "adm.pos.preset.prog_ar": "Progressive + AR",
    "adm.pos.dup.phone": "This phone is already registered: {name}",
    "adm.pos.dup.email": "This email is already registered: {name}",
    "adm.pos.dup.use": "Use this customer",
    "adm.pos.dup.other": "It's someone else",
  },
};
