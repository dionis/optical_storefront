// Documentos impresos del punto de venta (SaleDocuments.jsx): recibo carta a dos
// copias («imprimir doble»), foto de la montura en el papel y botones de impresión.
// ── Mapa del módulo (FD · 6-dic-2026) ──
// Contenido: 18 claves de texto (es y en llevan las mismas; lo comprueba scripts/check-i18n.mjs). Prefijos principales:
//            adm.doc.* (18).
// Registro: se suma al diccionario del panel desde i18n/parts/index.js → i18n/adminDict.js (solo panel; la tienda tiene
//           su propio diccionario en i18n/translations.js).
// Lo usan: SaleDocuments.jsx, CashClosePanel.jsx
// Ojo: no borrar claves a mano: varias se componen en código (`t(prefijo + estado)`); la lista de las posiblemente
//      dinámicas está en docs-final/PENDIENTES.md.
export default {
  es: {
    "adm.doc.printReceiptDuo": "Imprimir recibo (2 copias, carta)",
    "adm.doc.printReceiptRoll": "Recibo (rollo)",
    "adm.doc.duo.customerCopy": "Copia del paciente",
    "adm.doc.duo.storeCopy": "Copia de la tienda (archivo)",
    "adm.doc.duo.cut": "Cortar por la línea",
    "adm.doc.job.labCopy": "Copia del laboratorio",
    "adm.doc.job.storeCopy": "Copia de la tienda (archivo)",
    "adm.doc.rcpt.phone": "Tel.",
    "adm.doc.rcpt.item": "Artículo",
    "adm.doc.rcpt.qty": "Cant.",
    "adm.doc.rcpt.price": "Precio",
    "adm.doc.rcpt.subtotal": "Subtotal",
    "adm.doc.rcpt.payments": "Pagos",
    "adm.doc.rcpt.paid": "Pagado",
    "adm.doc.rcpt.ref": "Ref.",
    "adm.doc.rcpt.delivery": "Entrega",
    "adm.doc.rcpt.frameOnly": "Solo montura",
    "adm.doc.rcpt.noPhoto": "Sin foto",
  },
  en: {
    "adm.doc.printReceiptDuo": "Print receipt (2 copies, letter)",
    "adm.doc.printReceiptRoll": "Receipt (roll)",
    "adm.doc.duo.customerCopy": "Customer copy",
    "adm.doc.duo.storeCopy": "Store copy (file)",
    "adm.doc.duo.cut": "Cut along the line",
    "adm.doc.job.labCopy": "Lab copy",
    "adm.doc.job.storeCopy": "Store copy (file)",
    "adm.doc.rcpt.phone": "Phone",
    "adm.doc.rcpt.item": "Item",
    "adm.doc.rcpt.qty": "Qty",
    "adm.doc.rcpt.price": "Price",
    "adm.doc.rcpt.subtotal": "Subtotal",
    "adm.doc.rcpt.payments": "Payments",
    "adm.doc.rcpt.paid": "Paid",
    "adm.doc.rcpt.ref": "Ref.",
    "adm.doc.rcpt.delivery": "Delivery",
    "adm.doc.rcpt.frameOnly": "Frame only",
    "adm.doc.rcpt.noPhoto": "No photo",
  },
};
