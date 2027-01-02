// F25 «Foto en los tickets y aviso de montura del cliente» (dueño, 26-dic-2026): textos de los documentos
// impresos, del paso Montura de Nueva venta y de la tarjeta del aviso en Punto de venta. Las garantías viven en f26-warranties.js.
// Principio 7 (replicable en otras ópticas): ningún texto nombra al cliente; los precios, meses y textos legales salen del ajuste del servidor.
// ── Mapa del módulo (F25) ──
// Prefijo: adm.f25.* (es y en llevan las mismas claves: scripts/check-i18n.mjs), más `adm.err.pos.warranty_price_required`, `bad_own_frame_notice`…
// Lo usan: SaleDocuments.jsx (tIn: el idioma del ticket), pos/LensPicker.jsx, pos/WarrantyOffer.jsx, pos/StepFrame.jsx, pos/StepPrice.jsx,
//          PosSaleSummary.jsx, SaleDetailPanel.jsx, WarrantyConfig.jsx
export default {
  es: {
    // ── Documentos impresos ──
    "adm.f25.doc.srcCatalog": "Foto de catálogo",
    "adm.f25.doc.srcStore": "Foto tomada en la tienda",
    "adm.f25.doc.srcCustomer": "Montura del cliente · foto tomada en la tienda",
    "adm.f25.doc.ownTitle": "Montura del cliente",
    "adm.f25.job.arWarranty": "Garantía AR {m} m",
    "adm.f25.photos.preparing": "Preparando fotos…",
    // ── Nueva venta ──
    "adm.f25.pos.ownNoticeHint": "Léale este aviso al cliente. Sale impreso en todos sus documentos.",
    "adm.err.pos.warranty_price_required": "Ponga un precio mayor que $0 para activar la garantía.",
    "adm.err.pos.bad_own_frame_notice": "El texto del aviso de montura del cliente no es válido.",
    // ── Detalle de venta ──
    // ── Ajustes: tarjeta del aviso ──
    "adm.f25.cfg.notice": "Aviso de montura del cliente",
    "adm.f25.cfg.noticeSub": "Sale en todos los documentos de una venta con montura del cliente, y el vendedor lo ve al elegirla.",
    "adm.f25.cfg.noticeText.es": "Texto del aviso (español)",
    "adm.f25.cfg.noticeText.en": "Texto del aviso (inglés)",
    "adm.f25.cfg.noticeErr": "Escriba el texto (hasta {max} caracteres).",
    "adm.f25.cfg.saveNotice": "Guardar aviso",
  },
  en: {
    "adm.f25.doc.srcCatalog": "Catalog photo",
    "adm.f25.doc.srcStore": "Photo taken in store",
    "adm.f25.doc.srcCustomer": "Customer's frame · photo taken in store",
    "adm.f25.doc.ownTitle": "Customer's own frame",
    "adm.f25.job.arWarranty": "AR warranty {m} mo",
    "adm.f25.photos.preparing": "Preparing photos…",
    "adm.f25.pos.ownNoticeHint": "Read this notice to the customer. It is printed on all their documents.",
    "adm.err.pos.warranty_price_required": "Set a price above $0 to turn the warranty on.",
    "adm.err.pos.bad_own_frame_notice": "The text of the customer's frame notice is not valid.",
    "adm.f25.cfg.notice": "Customer's frame notice",
    "adm.f25.cfg.noticeSub": "Printed on every document of a sale with the customer's own frame; the seller sees it when choosing it.",
    "adm.f25.cfg.noticeText.es": "Notice text (Spanish)",
    "adm.f25.cfg.noticeText.en": "Notice text (English)",
    "adm.f25.cfg.noticeErr": "Write the text (up to {max} characters).",
    "adm.f25.cfg.saveNotice": "Save notice",
  },
};
