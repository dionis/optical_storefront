// Textos nuevos de F11 · parte 0 (6-dic-2026): interruptores inmediatos y «Costo de la montura» a la vista.
// Pantallas: Productos y precios → Monturas (cabecera de cada tienda) y → Reglas y comisiones (tarjeta «Qué cuenta como
// costo en cada tienda»); el aviso «Reintentar» de cualquier interruptor que no se pudo guardar (ui/toastRetry.jsx).
// Solo del panel: se registra en parts/admin.js. es y en llevan las mismas claves.
// ── Mapa del módulo (F11 · 6-dic-2026) ──
// Contenido: 17 claves de texto por idioma (es y en llevan las mismas; lo comprueba scripts/check-i18n.mjs). Prefijo: adm.f11.*
// Registro: se suma al diccionario del panel desde i18n/parts/admin.js → i18n/adminDict.js.
// Lo usan: ui/toastRetry.jsx, pricing/FrameCostSwitch.jsx, pricing/PriceMatrix.jsx, pricing/RulesView.jsx
// Ojo: no borrar claves a mano: la lista de las posiblemente dinámicas está en docs-final/PENDIENTES.md.
export default {
  es: {
    "adm.f11.retry": "Reintentar",
    "adm.f11.fc.counted": "Costo de montura: se cuenta",
    "adm.f11.fc.notCounted": "Costo de montura: no se cuenta",
    "adm.f11.fc.label": "Costo de montura:",
    "adm.f11.fc.yes": "se cuenta",
    "adm.f11.fc.no": "no se cuenta",
    "adm.f11.fc.aria": "Costo de la montura en {store}",
    "adm.f11.fc.helpTitle": "Costo de la montura en esta tienda",
    "adm.f11.fc.help": "Apagado = en esta tienda la montura no es costo de la óptica (la pone el cliente o la clínica). No cambia precios ni lo que se cobra al cliente; solo el costo de lo vendido y la ganancia.",
    "adm.f11.fc.reading": "Leyendo el estado de esta tienda…",
    "adm.f11.fc.readFailed": "No se pudo leer el costo de montura de esta tienda",
    "adm.f11.fc.warn": "En esta tienda no se vende ninguna montura, pero su costo se está contando",
    "adm.f11.fc.warnShort": "Sin monturas a la venta",
    "adm.f11.fc.dontCount": "No contar",
    "adm.f11.fc.turnedOff": "El costo de la montura ya no se cuenta en {store}",
    "adm.f11.card.title": "Qué cuenta como costo en cada tienda",
    "adm.f11.card.sub": "Apaga una fila en una tienda cuando ese costo no es de la óptica ahí. No cambia precios ni lo que paga el cliente.",
    "adm.f11.card.frame": "Costo de la montura",
    "adm.f11.card.loading": "Leyendo las tiendas…",
    "adm.f11.card.readOnly": "Solo lectura: no tienes permiso para cambiarlo.",
  },
  en: {
    "adm.f11.retry": "Retry",
    "adm.f11.fc.counted": "Frame cost: counted",
    "adm.f11.fc.notCounted": "Frame cost: not counted",
    "adm.f11.fc.label": "Frame cost:",
    "adm.f11.fc.yes": "counted",
    "adm.f11.fc.no": "not counted",
    "adm.f11.fc.aria": "Frame cost in {store}",
    "adm.f11.fc.helpTitle": "Frame cost in this store",
    "adm.f11.fc.help": "Off = in this store the frame is not a cost of the shop (the patient or the clinic supplies it). It changes no prices and nothing charged to the patient; only the cost of goods sold and the profit.",
    "adm.f11.fc.reading": "Reading this store's setting…",
    "adm.f11.fc.readFailed": "Could not read the frame cost of this store",
    "adm.f11.fc.warn": "No frame is sold in this store, but its cost is being counted",
    "adm.f11.fc.warnShort": "No frames for sale",
    "adm.f11.fc.dontCount": "Stop counting",
    "adm.f11.fc.turnedOff": "Frame cost is no longer counted in {store}",
    "adm.f11.card.title": "What counts as a cost in each store",
    "adm.f11.card.sub": "Turn a row off in a store when that cost is not the shop's there. It changes no prices and nothing the patient pays.",
    "adm.f11.card.frame": "Frame cost",
    "adm.f11.card.loading": "Reading the stores…",
    "adm.f11.card.readOnly": "Read only: you do not have permission to change it.",
  },
};
