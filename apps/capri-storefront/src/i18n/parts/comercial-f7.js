// Textos nuevos de F7 «Comercial» (6-dic-2026): Productos y precios (admin/PricingPanel.jsx), Promociones, Vendedores, Referidos y Punto de venta.
// Solo del panel: se registra en parts/admin.js. es y en llevan las mismas claves.
// ── Mapa del módulo (FD · 6-dic-2026) ──
// Contenido: 25 claves de texto (es y en llevan las mismas; lo comprueba scripts/check-i18n.mjs). Prefijos principales:
//            adm.f7.* (25).
// Registro: se suma al diccionario del panel desde i18n/parts/index.js → i18n/adminDict.js (solo panel; la tienda tiene
//           su propio diccionario en i18n/translations.js).
// Lo usan: PricingPanel.jsx, Promotions.jsx, Sellers.jsx, PosConfig.jsx, Referrals.jsx
// Ojo: no borrar claves a mano: varias se componen en código (`t(prefijo + estado)`); la lista de las posiblemente
//      dinámicas está en docs-final/PENDIENTES.md.
export default {
  es: {
    "adm.f7.pm.subtitle": "Precios de venta y costos de cada artículo, por tienda.",
    "adm.f7.pm.tabsLabel": "Vistas de productos y precios",
    "adm.f7.pm.helpTitle": "Cómo se leen los precios y los costos",
    "adm.f7.pm.h.priceT": "Precio",
    "adm.f7.pm.h.price": "Lo que paga el paciente en esa tienda. La píldora debajo dice de dónde sale: exacto (fijado a mano), marca, regla, banda o maestro.",
    "adm.f7.pm.h.costT": "Costo",
    "adm.f7.pm.h.cost": "Lo que le cuesta a la óptica el artículo (proveedor o laboratorio). No lo ve el paciente; con él se calcula la ganancia.",
    "adm.f7.pm.h.masterT": "Maestro y variación de la tienda",
    "adm.f7.pm.h.master": "El maestro vale para todas las tiendas. Una tienda puede tener su propia variación; si no la tiene, hereda el maestro. La etiqueta de arriba dice cuál estás editando.",
    "adm.f7.pm.h.chargeT": "Se cobra",
    "adm.f7.pm.h.charge": "En «Reglas y comisiones», el interruptor «Se cobra» decide si un costo por venta se carga en la tienda elegida. Apagado, esa tienda no lo paga en sus ventas.",
    "adm.f7.pm.h.treatT": "Antirreflejo y fotocromático",
    "adm.f7.pm.h.treat": "Su costo sale de la pestaña «Tratamientos». La regla de costo por venta con ese nombre es solo un respaldo, por si el tratamiento no tiene costo.",
    "adm.f7.pm.h.frameCostT": "Costo de la montura",
    "adm.f7.pm.h.frameCost": "Si lo apagas en una tienda, la montura deja de contarse como costo de esa tienda (por ejemplo, cuando la pone la clínica o el cliente).",
    "adm.f7.promo.preview": "Vista previa del efecto",
    "adm.f7.promo.previewDates": "Del {from} al {to}",
    "adm.f7.promo.vsTitle": "Promoción o descuento: cuál es la diferencia",
    "adm.f7.promo.validity": "Vigencia",
    "adm.f7.sel.pct": "Comisión {pct} %",
    "adm.f7.sel.pctTitle": "Porcentaje de comisión de esta persona",
    "adm.f7.sel.links": "Enlaces y redes",
    "adm.f7.moreActions": "Más acciones",
    "adm.f7.pos.subtitle": "Puntos de venta, formas de pago, límites y reclamos a aseguradoras.",
    "adm.f7.pos.saveAll": "Un solo botón guarda los límites de descuento, el daño óptico y la fecha retroactiva.",
  },
  en: {
    "adm.f7.pm.subtitle": "Selling prices and costs of every item, by store.",
    "adm.f7.pm.tabsLabel": "Products and prices views",
    "adm.f7.pm.helpTitle": "How to read prices and costs",
    "adm.f7.pm.h.priceT": "Price",
    "adm.f7.pm.h.price": "What the patient pays in that store. The tag below says where it comes from: exact (set by hand), brand, rule, band or master.",
    "adm.f7.pm.h.costT": "Cost",
    "adm.f7.pm.h.cost": "What the item costs the shop (supplier or lab). The patient never sees it; profit is calculated from it.",
    "adm.f7.pm.h.masterT": "Master and store variation",
    "adm.f7.pm.h.master": "The master applies to every store. A store can have its own variation; without one it inherits the master. The tag above says which one you are editing.",
    "adm.f7.pm.h.chargeT": "Charged",
    "adm.f7.pm.h.charge": "In «Rules and commissions», the «Charged» switch decides whether a per-sale cost applies in the chosen store. Off, that store does not carry it on its sales.",
    "adm.f7.pm.h.treatT": "Anti-reflective and photochromic",
    "adm.f7.pm.h.treat": "Their cost comes from the «Treatments» tab. The per-sale cost rule with that name is only a fallback, in case the treatment has no cost.",
    "adm.f7.pm.h.frameCostT": "Frame cost",
    "adm.f7.pm.h.frameCost": "If you turn it off in a store, the frame stops counting as a cost of that store (for example, when the clinic or the patient supplies it).",
    "adm.f7.promo.preview": "Effect preview",
    "adm.f7.promo.previewDates": "From {from} to {to}",
    "adm.f7.promo.vsTitle": "Promotion or discount: what is the difference",
    "adm.f7.promo.validity": "Valid",
    "adm.f7.sel.pct": "Commission {pct} %",
    "adm.f7.sel.pctTitle": "This person's commission percentage",
    "adm.f7.sel.links": "Links and social networks",
    "adm.f7.moreActions": "More actions",
    "adm.f7.pos.subtitle": "Points of sale, payment methods, limits and insurer claims.",
    "adm.f7.pos.saveAll": "One button saves the discount limits, the optical-change thresholds and the back-dating limits.",
  },
};
