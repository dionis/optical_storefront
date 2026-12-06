// Stock vs tallado digital: el acabado del lente en el POS, en «Precios y
// costos» → Lentes y en los errores que el servidor devuelve como `reason`.
// Parte propia para que el POS y el panel de precios no choquen en pricing.js.
// ── Mapa del módulo (FD · 6-dic-2026) ──
// Contenido: 20 claves de texto (es y en llevan las mismas; lo comprueba scripts/check-i18n.mjs). Prefijos principales:
//            adm.price.* (9), adm.pos.* (7), adm.err.* (4).
// Registro: se suma al diccionario del panel desde i18n/parts/index.js → i18n/adminDict.js (solo panel; la tienda tiene
//           su propio diccionario en i18n/translations.js).
// Lo usan: pos/LensPicker.jsx, pos/StepLenses.jsx
// Ojo: no borrar claves a mano: varias se componen en código (`t(prefijo + estado)`); la lista de las posiblemente
//      dinámicas está en docs-final/PENDIENTES.md.
export default {
  es: {
    "adm.pos.lens.finish": "Acabado",
    "adm.pos.lens.finish.stock": "Stock",
    "adm.pos.lens.finish.digital": "Tallado digital",
    "adm.pos.lens.finishUnpriced": "Este acabado no tiene precio en la lista: se pone en Precios y costos → Lentes.",
    "adm.pos.lens.finishProg": "Los progresivos son siempre tallados digitales.",
    "adm.pos.lens.offlineList": "Lista de precios sin conexión",
    "adm.pos.lens.offlineListHint": "No se pudo leer la lista de lentes del servidor: se muestra la lista empaquetada. Los acabados y opciones pueden no coincidir con lo que cobra la cotización.",
    "adm.err.pos.finish_unavailable": "Ese acabado (stock o tallado digital) no tiene precio para ese material. Elige el otro o ponle precio en Precios y costos → Lentes.",
    "adm.price.lens.finish.stock": "Stock",
    "adm.price.lens.finish.digital": "Tallado digital",
    "adm.price.lens.finish.digitalOnly": "Digital",
    "adm.price.lens.finish.cost": "costo",
    "adm.price.lens.finish.costHint": "Lo que cobra el laboratorio por esta celda. Se usa como costo del lente en los márgenes; vacío = se aplican las reglas de costo.",
    "adm.price.lens.finish.unpriced": "Sin precio: el POS no lo ofrece hasta que escribas uno.",
    "adm.price.lens.finish.editCost": "Costo de {design} en {material} ({finish})",
    "adm.price.lens.finish.editCell": "Precio de {design} en {material} ({finish})",
    "adm.price.lens.finish.costMasterOnly": "El costo es único para toda la cadena: se edita sin tienda elegida.",
    "adm.err.pricing.bad_field": "El costo solo se escribe en una casilla del maestro.",
    "adm.err.pricing.finish_unavailable": "Un progresivo solo tiene celda digital.",
    "adm.err.pricing.forbidden_role": "Hace falta el permiso «Gestionar costos».",
  },
  en: {
    "adm.pos.lens.finish": "Finish",
    "adm.pos.lens.finish.stock": "Stock",
    "adm.pos.lens.finish.digital": "Digital surfaced",
    "adm.pos.lens.finishUnpriced": "This finish has no price on the list: set it in Prices and costs → Lenses.",
    "adm.pos.lens.finishProg": "Progressives are always digitally surfaced.",
    "adm.pos.lens.offlineList": "Offline price list",
    "adm.pos.lens.offlineListHint": "The lens list could not be read from the server: the bundled list is shown. Finishes and options may not match what the quote charges.",
    "adm.err.pos.finish_unavailable": "That finish (stock or digital surfaced) has no price for that material. Pick the other one or price it in Prices and costs → Lenses.",
    "adm.price.lens.finish.stock": "Stock",
    "adm.price.lens.finish.digital": "Digital surfaced",
    "adm.price.lens.finish.digitalOnly": "Digital",
    "adm.price.lens.finish.cost": "cost",
    "adm.price.lens.finish.costHint": "What the lab charges for this cell. Used as the lens cost in margins; empty = the cost rules apply.",
    "adm.price.lens.finish.unpriced": "No price: the POS will not offer it until you type one.",
    "adm.price.lens.finish.editCost": "Cost of {design} in {material} ({finish})",
    "adm.price.lens.finish.editCell": "Price of {design} in {material} ({finish})",
    "adm.price.lens.finish.costMasterOnly": "The cost is one for the whole chain: edit it with no store selected.",
    "adm.err.pricing.bad_field": "A cost is only written on a master cell.",
    "adm.err.pricing.finish_unavailable": "A progressive only has a digital cell.",
    "adm.err.pricing.forbidden_role": "The «Manage costs» privilege is required.",
  },
};
