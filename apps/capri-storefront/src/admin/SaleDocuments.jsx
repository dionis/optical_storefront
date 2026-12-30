// Dónde se usa: al confirmar una venta en el punto de venta y en «Ventas» —
// imprimir la ficha de laboratorio y el recibo, y enviar el recibo por email
// (documento acordado, «Recibo y ficha de laboratorio»). Los datos los da el
// servidor (GET/POST /admin/pos/sales/:id/documents); aquí solo se maquetan.
//
// Tres documentos impresos: la ficha de laboratorio (carta), el recibo de rollo
// de 80 mm (impresora térmica) y el recibo «doble» (una hoja carta apaisada con
// copia del cliente y copia de la tienda, para una impresora normal). Los tres
// llevan la foto de la montura: la del catálogo o la que trajo el cliente.
// F24 (20-dic-2026): lo primero de TODA hoja es la franja con el color de la tienda y su código en grande (print/docBand.js; también en el rollo térmico: siempre el color
// de la tienda, negro solo si no tiene; el código va en una placa blanca con texto negro y el nombre con halo); la ficha de laboratorio lleva la EDAD del paciente (o «Edad no registrada» en un recuadro que se note) y una marca
// «Garantía 12 m» junto a la montura; los recibos llevan el nombre del paciente en grande con la edad al lado y, con garantía, su renglón propio. Nunca se imprime la fecha de nacimiento: solo la edad.
// F25 (26-dic-2026): las fotos se descargan e incrustan ANTES de imprimir (print/docPhotos.js) y llevan pie según de dónde salen (catálogo,
// tienda, cliente) o el icono con «Sin foto»; con montura del cliente, TODOS los documentos llevan el recuadro del aviso
// (`doc.own_frame_notice`).
// F26: las garantías vienen del catálogo (`line.warranties[]`, `doc.warranty_notes[]`; también la forma de F24) y TODO documento de venta lleva
// la zona fija «Garantías» (contratadas con vigencia y letra pequeña, o «no contratadas»). Formatos: carta y A4 (ficha vertical, dobles apaisados) y rollo de 80 y 58 mm.
// ── Mapa del módulo (FD · 6-dic-2026) ──
// Escribe: POST /admin/pos/sales/:id/documents, POST /admin/pos/sales/:id/receipt (toda escritura invalida la caché por
//          prefijo)
// Usa: adminApi.js, adminOrders.js, icons.jsx, pricing/promo.js, storeHours.js, components/Feedback.jsx,
//      data/imageUrl.js, i18n/LanguageContext.jsx, i18n/translations.js
// Lo usan: CashClosePanel.jsx, SaleDetailPanel.jsx, pos/StepDone.jsx
import { WEEKDAYS, weekLine } from "./storeHours.js";
import { useState } from "react";
import qrcode from "qrcode-generator";
import { T } from "../i18n/translations.js";
import { useLang } from "../i18n/LanguageContext.jsx";
import { useFeedback } from "../components/Feedback.jsx";
import Icon from "./icons.jsx";
import { money } from "./adminOrders.js";
import { adminFetch } from "./adminApi.js";
import { resolveImage } from "../data/imageUrl.js";
import { promoOf } from "./pricing/promo.js";
import { BAND_CSS, bandHtml } from "./print/docBand.js";
import { docLinesOf, loadableUrl, preparePhotos } from "./print/docPhotos.js";
import { DOC_NOTES_MAX, bilingual, docLineWarranties, docWarrantyEntries, docWarrantyNotes, warrantyDate } from "./pos/warranty.js";

/** Una impresora de rollo (térmica) se reconoce por cómo la describió el dueño en el punto de venta. */
export const isThermalPrinter = (printer) => /thermal|t[ée]rmic|roll|80\s?mm|58\s?mm/i.test(String(printer ?? ""));

/** Diccionario en un idioma fijo: el del recibo o la ficha de ese punto de venta, no el del panel. */
const tIn = (lang) => (key, params) => {
  const s = T[lang]?.[key] ?? T.es[key] ?? key;
  return params ? s.replace(/\{(\w+)\}/g, (m, k) => (k in params ? String(params[k]) : m)) : s;
};

const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

// Code 128 (juego B): anchos barra/espacio de cada símbolo, 103 = start A … 106 = stop.
const C128 = "212222 222122 222221 121223 121322 131222 122213 122312 132212 221213 221312 231212 112232 122132 122231 113222 123122 123221 223211 221132 221231 213212 223112 312131 311222 321122 321221 312212 322112 322211 212123 212321 232121 111323 131123 131321 112313 132113 132311 211313 231113 231311 112133 112331 132131 113123 113321 133121 313121 211331 231131 213113 213311 213131 311123 311321 331121 312113 312311 332111 314111 221411 431111 111224 111422 121124 121421 141122 141221 112214 112412 122114 122411 142112 142211 241211 221114 413111 241112 134111 111242 121142 121241 114212 124112 124211 411212 421112 421211 212141 214121 412121 111143 111341 131141 114113 114311 411113 411311 113141 114131 311141 411131 211412 211214 211232 2331112".split(" ");

/** Código de barras Code 128-B como SVG: lo que lee el escáner de cualquier tienda (HU-103). */
export function code128Svg(text, height = 46) {
  const values = [...String(text)].map((ch) => Math.max(0, Math.min(94, ch.charCodeAt(0) - 32)));
  const check = (104 + values.reduce((s, v, i) => s + v * (i + 1), 0)) % 103;
  const symbols = [104, ...values, check, 106];
  let x = 10;
  let bars = "";
  for (const sym of symbols) {
    const widths = C128[sym];
    for (let i = 0; i < widths.length; i++) {
      const w = Number(widths[i]);
      if (i % 2 === 0) bars += `<rect x="${x}" y="0" width="${w}" height="${height}"/>`;
      x += w;
    }
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${x + 10} ${height}" width="${(x + 10) * 1.4}" height="${height}" fill="#000">${bars}</svg>`;
}

function qrSvg(url) {
  const qr = qrcode(0, "M");
  qr.addData(url);
  qr.make();
  return qr.createSvgTag({ cellSize: 3, margin: 0, scalable: true });
}

// Lines are printed at LIST price so they add up to the subtotal; the discount
// and the tax appear once, below (same rule as the e-mailed receipt,
// backend lib/email/pos-emails.ts). The total does not change.
const fmtDate = (v, lang) => (v ? new Date(v).toLocaleString(lang === "en" ? "en-US" : "es-US", { dateStyle: "medium", timeStyle: "short" }) : "—");
const fmtDay = (v, lang) => (v ? new Date(v).toLocaleDateString(lang === "en" ? "en-US" : "es-US", { dateStyle: "short" }) : "—");
/** F27: «Corregido el FECHA» de una venta cuyos artículos se corrigieron (`doc.correction`), o "". */
export const correctedText = (doc, lang, t) => (doc?.correction?.last_at ? t("adm.f27.doc.corrected", { date: fmtDay(doc.correction.last_at, lang) }) : "");
const fmtRx = (v, digits = 2, sign = true) => (v === null || v === undefined ? "—" : `${sign && Number(v) > 0 ? "+" : ""}${Number(v).toFixed(digits)}`);
const bi = (o, lang) => (o ? o[lang] || o.es || "" : "");

/** Icono de montura para la caja de foto cuando no hay imagen (no es copy: es un dibujo). */
const FRAME_ICON = `<svg class="ico" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="#9a9a9a" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><circle cx="6.5" cy="14.5" r="4"/><circle cx="17.5" cy="14.5" r="4"/><path d="M10.5 14.5h3M2.5 13.5l2.5-6.5h3M21.5 13.5l-2.5-6.5h-3"/></svg>`;

/** De dónde sale la foto («catalog» | «store_photo» | «customer_photo»); un servidor anterior a F25 no lo dice y se deduce de la línea. */
export const photoSource = (l) => l?.image_source || (l?.kind === "own_frame" ? "customer_photo" : l?.frame?.off_catalog ? "store_photo" : "catalog");
const SOURCE_KEY = { catalog: "adm.f25.doc.srcCatalog", store_photo: "adm.f25.doc.srcStore", customer_photo: "adm.f25.doc.srcCustomer" };

/**
 * Caja con la foto de la montura (ya incrustada por preparePhotos) y su pie, o el icono de montura con «Sin foto»: nunca una imagen rota
 * ni un hueco. El tamaño impreso lo fija la clase CSS de cada documento (`object-fit: contain`: no se deforma).
 */
export function photoBox(line, t) {
  const url = line?.image_url ? resolveImage(line.image_url) : "";
  const ok = loadableUrl(url);
  const source = photoSource(line);
  return `<div class="phw" data-photo="${ok ? source : "none"}">`
    + (ok ? `<div class="ph"><img src="${esc(url)}" alt="${esc(t(SOURCE_KEY[source] || SOURCE_KEY.catalog))}"/></div><div class="phc">${esc(t(SOURCE_KEY[source] || SOURCE_KEY.catalog))}</div>`
      : `<div class="ph none">${FRAME_ICON}<span>${esc(t("adm.doc.rcpt.noPhoto"))}</span></div>`)
    + `</div>`;
}

/**
 * Hoja de estilos incrustada en los documentos de venta que se imprimen o se guardan en PDF (recibo, factura,
 * orden de laboratorio). Va inline porque se abre en una ventana nueva sin los estilos del panel.
 */
export const PRINT_CSS = `${BAND_CSS}
  *{box-sizing:border-box} body{font-family:Arial,Helvetica,sans-serif;color:#111;margin:0}
  .job{width:100%;max-width:7.6in;margin:0 auto;padding:.25in;page-break-after:always}
  .kv tr.hl-photo td{background:#ffd84d!important;color:#111;border-color:#c99a00;-webkit-print-color-adjust:exact;print-color-adjust:exact}
  .kv tr.hl-photo td:first-child{font-weight:800}
  .job:last-child{page-break-after:auto}
  .jh{display:flex;justify-content:space-between;gap:12px;border-bottom:2px solid #111;padding-bottom:6px}
  .jh b{font-size:16px} .jh small{display:block;color:#333}
  .ids{display:flex;gap:16px;font-size:13px;margin:6px 0} .ids b{font-size:15px}
  .reprint{border:2px solid #b00;color:#b00;font-weight:800;padding:2px 8px;display:inline-block;margin:4px 0}
  .pt{font-size:23px;font-weight:800;margin:8px 0}
  table{border-collapse:collapse;width:100%;font-size:12.5px} th,td{border:1px solid #999;padding:4px 6px;text-align:left}
  th{background:#eee} h4{margin:10px 0 4px;font-size:13px;text-transform:uppercase;letter-spacing:.04em}
  .kv td:first-child{width:38%;color:#333;background:#f6f6f6}
  .grid2{display:grid;grid-template-columns:1fr 1fr;gap:12px}
  .fold{margin-top:16px;border-top:2px dashed #111;padding-top:8px;display:flex;align-items:center;justify-content:space-between;gap:12px}
  .fold .big{font-size:34px;font-weight:900;letter-spacing:.02em}
  .muted{color:#555;font-size:11px}
  .rxuse{border:2px solid #111;padding:4px 8px;margin:6px 0;text-align:center;font-size:14px;letter-spacing:.03em}
  .rxuse small{display:block;font-size:10px;font-weight:400;letter-spacing:0;color:#333}
  .rxuse-distance,.rxuse-near{background:#111;color:#fff} .rxuse-distance small,.rxuse-near small{color:#ddd}
  .rxuse-full{border-style:dashed;font-size:11px}
  .promo s{color:#777}
  .ph{display:flex;align-items:center;justify-content:center;border:1px solid #bbb;background:#fff;overflow:hidden;flex:0 0 auto}
  .ph img{display:block;width:100%;height:100%;object-fit:contain}
  .ph .ico{width:55%;height:55%}
  .ph.none{flex-direction:column;gap:.5mm}
  .ph.none .ico{width:auto;height:55%}
  .ph.none span{font-size:8pt;font-weight:700;color:#444;line-height:1}
  .phc{font-size:7pt;line-height:1.15;color:#444;text-align:center;margin-top:.5mm}
  .job .phw{width:58mm;margin:4px 0 6px}
  .job .ph{width:58mm;height:30mm}
  .rcpt{width:72mm;margin:0 auto;padding:4mm 2mm;font-size:12px}
  .rcpt .c{text-align:center} .rcpt h2{font-size:15px;margin:2px 0}
  .rcpt table{font-size:11.5px} .rcpt td{border:0;padding:2px 0;vertical-align:top} .rcpt .r{text-align:right;white-space:nowrap} .rcpt td:first-child{white-space:nowrap;padding-right:6px} .rcpt td.r.wrap{white-space:normal;overflow-wrap:anywhere}
  .rcpt .tot td{font-weight:800;font-size:13px;border-top:1px solid #111}
  .rcpt hr{border:0;border-top:1px dashed #111;margin:6px 0}
  .rcpt .qr svg{width:28mm;height:28mm}
  .rcpt .lp{width:31mm;padding-right:2mm} .rcpt td.lp{white-space:normal} .rcpt .ph{width:29mm;height:15.5mm} .rcpt .phw{width:29mm}
  .rcpt .ph img{-webkit-filter:grayscale(1) contrast(1.25);filter:grayscale(1) contrast(1.25)}
  .rcpt table{width:100%} .rcpt td{overflow-wrap:anywhere} .rcpt td.r{overflow-wrap:normal} .rcpt table.sums td:first-child{white-space:normal} .rcpt .wrow td:first-child{white-space:normal;overflow-wrap:normal}
  .rcpt .bc svg{max-width:100%;height:auto}
  .rcpt.w58{width:50mm;padding:3mm 1mm;font-size:11px} .rcpt.w58 table{font-size:10.5px}
  .rcpt.w58 td:first-child{white-space:normal;overflow-wrap:break-word;padding-right:3px}
  .rcpt.w58 td.lp{width:auto;padding:2px 0 0} .rcpt.w58 .phw{width:32mm;margin:0 auto} .rcpt.w58 .ph{width:32mm;height:17mm}
  .duo{display:flex;width:100%;height:190mm;overflow:hidden;font-size:10.5px;line-height:1.3}
  .duo .half{flex:1 1 0;min-width:0;height:100%;overflow:hidden;padding:0 4mm;display:flex;flex-direction:column}
  .duo .cut{flex:0 0 0;border-left:1.2px dashed #777;position:relative;margin:0 1mm}
  .duo .cut span{position:absolute;top:2mm;left:-6.5px;font-size:13px;line-height:1;color:#555;background:#fff;transform:rotate(90deg)}
  .duo .cut small{position:absolute;bottom:2mm;left:-4px;transform:rotate(-90deg);transform-origin:left top;white-space:nowrap;font-size:8px;color:#777;background:#fff}
  .duo .dh{display:flex;justify-content:space-between;gap:8px;border-bottom:1.5px solid #111;padding-bottom:3px}
  .duo .dh b{font-size:13px} .duo .dh small{display:block;color:#333;font-size:9.5px}
  .duo .dh .no{font-size:16px;font-weight:900;letter-spacing:.02em}
  .duo .reprint{font-size:10px;padding:1px 6px;margin:3px 0}
  .duo .who{display:flex;justify-content:space-between;gap:8px;margin:4px 0;font-size:10.5px}
  .duo table{font-size:10px} .duo th,.duo td{border:0;border-bottom:1px solid #ddd;padding:2px 3px;vertical-align:top}
  .duo th{background:#f0f0f0;font-size:9px;text-transform:uppercase;letter-spacing:.03em}
  .duo .r{text-align:right;white-space:nowrap} .duo .c{text-align:center}
  .duo .lp{width:35mm} .duo .ph{width:33mm;height:18.5mm} .duo .phw{width:33mm}
  .duo .wrow td{font-size:9px;padding-top:1px;padding-bottom:1px}
  .duo .sum{display:flex;gap:5mm;margin-top:3px;align-items:flex-start}
  .duo .sum>div{flex:1 1 0;min-width:0} .duo .sum table td{border-bottom:1px dotted #ccc}
  .duo .tot td{font-weight:800;font-size:11.5px;border-top:1px solid #111;border-bottom:0}
  .duo .due td{font-weight:900;font-size:12px;border:0}
  .duo .foot{margin-top:auto;padding-top:3px;border-top:1px solid #999;flex:0 0 auto}
  .duo .foot>.ownbox{margin-bottom:1.2mm;font-size:7pt;line-height:1.16}
  .duo .pline{justify-content:flex-start}
  /* F26: la zona de garantías tiene su alto reservado (dos garantías con nota de 240 caracteres). */
  .duo .wzone{min-height:22mm;margin-bottom:1.2mm;font-size:7.2pt;line-height:1.16}
  .duo .codes{display:flex;align-items:flex-end;justify-content:space-between;gap:4mm}
  .duo .codes .bc{flex:0 0 auto} .duo .codes .bc svg{display:block;height:9mm;width:auto}
  .duo .codes .mid{flex:1 1 0;min-width:0;text-align:center}
  .duo .codes .muted{font-size:8px;line-height:1.2}
  .duo .codes .qr{flex:0 0 auto;width:22mm} .duo .codes .qr svg{width:15mm;height:15mm}
  .duo .copy{font-size:10px;font-weight:800;text-transform:uppercase;letter-spacing:.06em;text-align:center;margin-top:1mm}
  .duo .note{font-size:8.5px;line-height:1.25;color:#333;margin-top:3px}
  /* La letra secundaria (SKU, lente, fechas de pago) nunca más grande que la principal. */
  .duo .muted{font-size:9px}
  .duo .flags{display:flex;gap:4px;flex-wrap:wrap}
  /* Si una venta muy larga no cabe en la media hoja, fitDocument aprieta el texto (nunca las fotos ni la letra pequeña de 7 pt). */
  .duo .half.fit1 .muted{font-size:8.8px} .duo .half.fit1 table{font-size:9.3px} .duo .half.fit1 th,.duo .half.fit1 td{padding-top:1px;padding-bottom:1px}
  .duo .half.fit1 .note{font-size:8px;line-height:1.18} .duo .half.fit1 .who{margin:2px 0;font-size:9.8px}
  .duo .half.fit1 .dh small{font-size:8.8px} .duo .half.fit1 .reprint{margin:1px 0} .duo .half.fit1 .wfine,.duo .half.fit1 .wz-head,.duo .half.fit1 .ownbox{font-size:calc(7pt / var(--z, 1));line-height:1.14}
  .duo .half.fit2 table{font-size:8.8px;line-height:1.16} .duo .half.fit2 .note{font-size:7.5px;line-height:1.12}
  .duo .half.fit2 .muted{font-size:8.5px} .duo .half.fit2>.sband{height:10.5mm;margin-bottom:1mm} .duo .half.fit2>.sband .sb-code{font-size:20pt;padding:.6mm 2.2mm}
  /* F26: con dos líneas, aviso y dos garantías, primero se juntan márgenes y códigos; la letra legal nunca baja de 7 pt. */
  .duo .half.fit2 th,.duo .half.fit2 td{padding-top:0;padding-bottom:0}
  .duo .half.fit2 .dh{padding-bottom:1px} .duo .half.fit2 .reprint{font-size:8.5px;padding:0 5px;margin:.5px 0;line-height:1.3}
  .duo .half.fit2 .who{margin:1px 0;line-height:1.2} .duo .half.fit2 .pline{margin:.4mm 0} .duo .half.fit2 .sum{margin-top:1px;gap:4mm}
  .duo .half.fit2 .sum>div:first-child{flex:1.35 1 0}
  .duo .half.fit2 .ownbox{padding:.6mm 1.4mm;margin-bottom:.8mm} .duo .half.fit2 .ownbox b{display:inline;margin-right:1.5mm}
  .duo .half.fit2 .wzone{padding:.5mm 1.4mm;margin-bottom:.8mm;line-height:1.12} .duo .half.fit2 .wz-list{gap:.2mm 3mm;margin-top:0}
  .duo .half.fit2 .codes .bc svg{height:7.5mm} .duo .half.fit2 .codes .qr{width:21mm} .duo .half.fit2 .codes .qr svg{width:12mm;height:12mm}
  .duo .half.fit2 .foot{padding-top:1px} .duo .half.fit2 .copy{margin-top:0} .duo .half.fit2 .note{margin-top:1px}
  .duo .half.zoomed .wzone,.duo .half.zoomed .wfine,.duo .half.zoomed .wz-head,.duo .half.zoomed .wz-more,.duo .half.zoomed .ownbox{font-size:calc(7pt / var(--z, 1))}
  .duo .half.zoomed .pname{font-size:calc(13.4pt / var(--z, 1))}
  .duo .half.zoomed .lp{width:calc(35mm / var(--z, 1))} .duo .half.zoomed .phw{width:calc(33mm / var(--z, 1))} .duo .half.zoomed .ph{width:calc(33mm / var(--z, 1));height:calc(18.5mm / var(--z, 1))}
  .jobduo{display:flex;width:100%;height:190mm;overflow:hidden;page-break-after:always}
  .jobduo:last-child{page-break-after:auto}
  .jobduo .half{flex:1 1 0;min-width:0;height:100%;overflow:hidden}
  .jobduo .job{zoom:.66;max-width:none;padding:0 .12in;page-break-after:auto}
  .jobduo .cut{flex:0 0 0;border-left:1.2px dashed #777;position:relative;margin:0 1mm}
  .jobduo .cut span{position:absolute;top:2mm;left:-6.5px;font-size:13px;line-height:1;color:#555;background:#fff;transform:rotate(90deg)}
  .jobduo .cut small{position:absolute;bottom:2mm;left:-4px;transform:rotate(-90deg);transform-origin:left top;white-space:nowrap;font-size:8px;color:#777;background:#fff}
  /* F26: si la ficha no cabe en su media hoja (nombre, aviso y garantías al máximo) se juntan renglones y márgenes (fitDocument). */
  .jobduo .half.fit1 .job table{font-size:11.5px} .jobduo .half.fit1 .job th,.jobduo .half.fit1 .job td{padding-top:1px;padding-bottom:1px}
  .jobduo .half.fit1 .job h4{margin:4px 0 2px} .jobduo .half.fit1 .job .fold{margin-top:6px;padding-top:4px} .jobduo .half.fit1 .job .copy{margin-top:3px}
  .jobduo .half.fit1 .job .rxuse{margin:3px 0;padding:2px 8px} .jobduo .half.fit1 .job .ownbox,.jobduo .half.fit1 .job .wzone{margin-top:3px} .jobduo .half.fit1 .job .muted{margin:2px 0}
  .job .copy{font-size:13px;font-weight:800;text-transform:uppercase;letter-spacing:.06em;text-align:center;margin-top:10px}
  .job>.sband{margin:-.25in -.25in 3mm;width:calc(100% + .5in)}
  .pt{display:flex;align-items:center;justify-content:space-between;gap:12px}
  .pt .nm{min-width:0;overflow-wrap:anywhere}
  .age{flex:0 0 auto;font-size:18px;font-weight:800;border:2px solid #111;border-radius:4px;padding:2px 10px;white-space:nowrap}
  .age.none{border:2px dashed #b00;color:#b00;padding:2px 10px}
  .wmark{display:inline-block;margin-left:6px;padding:0 5px;border:1px solid #111;font-size:12px;font-weight:700;letter-spacing:0;text-transform:none;vertical-align:middle;white-space:nowrap}
  .wrow td{font-size:.92em}
  .wfine{font-size:7pt;line-height:1.18;color:#333}
  .wzone{box-sizing:border-box;border:.25mm solid #777;border-radius:1.2mm;padding:.9mm 1.6mm;font-size:7.5pt;line-height:1.2;color:#111;overflow-wrap:break-word;break-inside:avoid}
  .wzone .wz-title{display:block;text-transform:uppercase;letter-spacing:.05em}
  .wz-list{display:grid;grid-template-columns:repeat(auto-fit,minmax(48mm,1fr));gap:.8mm 4mm;margin-top:.4mm}
  .wz-ico{width:1.15em;height:1.15em;vertical-align:-.2em;margin-right:.35em;flex:none}
  .wz-head{font-weight:700} .wz-item.wide{grid-column:1/-1} .wz-extra{margin-top:.5mm} .wz-more{margin-top:.6mm;font-size:7pt;font-style:italic}
  .wzone.compact{display:flex;flex-wrap:wrap;align-items:baseline;gap:1mm 4mm;margin-top:6px}
  .wzone.compact .wz-list{display:contents}
  .pline{display:flex;align-items:center;justify-content:space-between;gap:1mm 3mm;margin:1.2mm 0}
  .pname{flex:0 1 auto;font-weight:800;font-size:14pt;line-height:1.1;min-width:0;overflow-wrap:anywhere;color:#000}
  .pline .age{font-size:11pt;padding:.4mm 2mm;border-width:.4mm}
  .ownbox{border:.3mm solid #000;border-radius:1.2mm;padding:1mm 1.6mm;font-size:7.5pt;line-height:1.2;color:#111;overflow-wrap:break-word;break-inside:avoid}
  .ownbox b{display:block;text-transform:uppercase;letter-spacing:.04em}
  .rcpt .ownbox{margin-top:4px;text-align:left}
  .job .ownbox{margin-top:6px}
  .rcpt .sband{margin:-4mm -2mm 2.5mm;width:calc(100% + 4mm)}
  .rcpt.w58 .sband{margin:-3mm -1mm 2mm;width:calc(100% + 2mm);gap:2mm;padding:0 2mm}
  .rcpt.w58 .sband .sb-code{font-size:23pt;padding:.8mm 1.6mm} .rcpt.w58 .sband .sb-name{font-size:8.5pt}
  .rcpt .wzone{margin-top:4px;text-align:left}
  .rcpt .wz-list{display:block} .rcpt .wz-item+.wz-item{margin-top:1.2mm}
  .rcpt .pline{justify-content:center;text-align:center;flex-direction:column;gap:1mm;margin:2mm 0 1mm}
  .rcpt .pname{display:block;width:100%;font-size:14pt;text-align:center}
  .duo .sband{margin:0 -4mm 2mm;width:calc(100% + 8mm)}
  .jobduo .half>.sband{margin:0 0 2mm}
  .jobduo .job .phw{width:86mm} .jobduo .job .ph{width:86mm;height:44mm}
  .jobduo .job .pt{font-size:22pt;line-height:1.1;margin:2px 0} .jobduo .job .age{font-size:18pt}
  .jobduo .wzone.compact{font-size:11.4pt}
  .jobduo .ownbox{font-size:11.4pt} .jobduo .phc{font-size:10.6pt} .jobduo .ph.none span{font-size:12pt}
  @page{margin:6mm 10mm 10mm}
  @media print{.noprint{display:none}}
`;

/**
 * Hoja apaisada para el recibo doble; se añade después del CSS común, así que su @page gana. Sin tamaño de papel fijo: vale carta y A4
 * (la media hoja mide 196 mm de alto, lo que cabe en las dos).
 */
/**
 * Márgenes que ninguna impresora de oficina se come (dueño, 29-dic-2026: «le está comiendo un pedazo»): las de tinta no imprimen
 * hasta ~13 mm del borde por donde sale la hoja y ~6 mm en los otros. En apaisado ese borde es un lado: 12 mm a los lados y 8 mm
 * arriba y abajo. La hoja doble mide 194 mm de alto: cabe en carta (215,9 − 16) y en A4 (210 − 16) sin depender de la escala.
 */
// 30-dic-2026: la impresora de la tienda cortaba el lado derecho de la hoja doble: 20 mm a la derecha.
// Mismo día: también cortaba arriba: 14 mm arriba. La hoja baja a 188 mm para caber en carta (215,9 − 22) y A4 (210 − 22).
// Foto del ticket impreso (30-dic): el borde cortado era el IZQUIERDO de la hoja apaisada (el de arriba al salir de la
// impresora). 20 mm a ambos lados y 10 mm arriba y abajo; hoja de 190 mm: carta (215,9 − 20) y A4 (210 − 20).
const SAFE_LANDSCAPE_MARGIN = "10mm 20mm";
/**
 * El papel va escrito en el documento (30-dic-2026): con solo «landscape» Chrome usaba el papel por defecto del controlador, y
 * una impresora dejada en A4 con hojas carta corre todo 18 mm y corta un lado. «letter» por defecto (EE. UU.); otra clínica lo
 * cambia con VITE_PRINT_PAPER=A4 sin tocar código.
 */
export const PRINT_PAPER = /^a4$/i.test(String(import.meta.env?.VITE_PRINT_PAPER ?? "")) ? "A4" : "letter";
export const DUO_PAGE_CSS = `@page{size:${PRINT_PAPER} landscape;margin:${SAFE_LANDSCAPE_MARGIN}} html,body{width:100%;height:100%} body{overflow:hidden}`;
/** La ficha doble puede ocupar varias hojas (una por línea con lentes): sin recortar el cuerpo. */
const JOB_DUO_PAGE_CSS = `@page{size:${PRINT_PAPER} landscape;margin:${SAFE_LANDSCAPE_MARGIN}}`;
/** El rollo de una impresora térmica va sin márgenes de página (con 8 mm, el recibo de 72 mm no cabía en el papel). */
export const ROLL_PAGE_CSS = `@page{margin:0}`;
/** Ancho del rollo según cómo describió el dueño la impresora: 58 mm si lo dice; si no, 80 mm. */
export const rollWidth = (printer) => (/58\s?mm/i.test(String(printer ?? "")) ? 58 : 80);

/**
 * F17: el aviso grande «LENTES SOLO PARA LEJOS / CERCA» (o «receta completa» si es multifocal) y, en la ficha de
 * laboratorio, la graduación a fabricar. Con uso «completa» y receta monofocal no sale nada (todo como antes).
 */
const rxUseBanner = (use, multi, t) => (use === "distance" || use === "near"
  ? `<div class="rxuse rxuse-${use}" data-use="${use}"><b>${esc(t(`adm.f17.print.${use}`))}</b><small>${esc(t("adm.f17.print.kept"))}</small></div>`
  : multi ? `<div class="rxuse rxuse-full" data-use="full"><b>${esc(t("adm.f17.print.full"))}</b></div>` : "");

/** La tabla «Graduación a fabricar» de la ficha: esfera, cilindro, eje y DP por ojo, sin adición ni altura de segmento. */
const workingTableHtml = (w, t) => {
  if (!w) return "";
  return `<h4>${esc(t("adm.f17.print.make"))}</h4>
    <table class="rxuse-make"><thead><tr><th></th><th>SPH</th><th>CYL</th><th>${esc(t("adm.doc.job.axis"))}</th><th>${esc(t("adm.doc.job.pd"))}</th></tr></thead><tbody>
      ${["od", "os"].map((eye) => `<tr><th>${eye.toUpperCase()}</th><td>${fmtRx(w[eye]?.sph)}</td><td>${w[eye]?.cyl ? fmtRx(w[eye].cyl) : "—"}</td><td>${w[eye]?.axis ?? "—"}</td><td>${fmtRx(w[`pd_${eye}`], 1, false)}</td></tr>`).join("")}
    </tbody></table>
    <p class="muted">${esc(t("adm.f17.print.noAdd"))}${w.pd_note ? ` · ${esc(t("adm.f17.pdNote"))}` : ""}</p>`;
};

/** F24: la edad del paciente como recuadro de la ficha de laboratorio («Edad: 47 años»), o «Edad: no registrada» en un recuadro rojo discontinuo que se note. */
const ageBoxHtml = (doc, t) => {
  const n = doc.customer?.age;
  if (Number.isInteger(n)) return `<div class="age" data-age="${n}">${esc(t(n === 1 ? "adm.f24.doc.age1" : "adm.f24.doc.age", { n }))}</div>`;
  // `null` = el paciente no tiene fecha de nacimiento; un documento de un servidor anterior a F24 no trae el campo y no se afirma nada.
  return n === null ? `<div class="age none" data-age="none">${esc(t("adm.f24.doc.ageMissing"))}</div>` : "";
};
const centsOf = (v) => Math.round(Number(v || 0) * 100);
/** F26: la línea SIN sus garantías (la lista de la línea las trae dentro; cada una sale como renglón propio). Centavos enteros. */
const listWithout = (l) => {
  const w = docLineWarranties(l);
  return w.length ? (centsOf(l.list) - w.reduce((s, x) => s + centsOf(x.price), 0)) / 100 : l.list;
};
/** «12 meses» / «1 mes». */
const monthsLabel = (n, t) => t(n === 1 ? "adm.f26.doc.month1" : "adm.f26.doc.months", { n });
/** Los renglones de garantía de una línea (uno por garantía); `cells(label, price)` pone las celdas de cada documento. */
const warrantyRows = (l, t, lang, m, cells) => docLineWarranties(l).filter((w) => !w.included) // las incluidas no hacen renglón de precio
  .map((w) => `<tr class="wrow" data-warranty-row="${esc(w.applies_to)}">${cells(esc(`${bilingual(w.name, lang)} · ${monthsLabel(w.months, t)}`), m(w.price))}</tr>`).join("");

/**
 * F26 · P3: la zona fija «Garantías» de todos los documentos de venta. SIEMPRE está. Primero las incluidas («Incluida · …»), luego las
 * contratadas («✓ Nombre · N meses · vigente hasta FECHA») y su letra pequeña (hasta `DOC_NOTES_MAX` notas, antes las de pago; las
 * demás se resumen en un renglón); si se ofrecía una de pago y no se tomó, lo dice; sin ninguna, «no contratadas» o «Sin garantías».
 * `compact` (ficha de laboratorio): solo nombres y vigencia.
 */
/**
 * Un icono por tipo de garantía, de trazo negro (sale igual en térmica): escudo = del fabricante (montura de catálogo), gafas =
 * montura, destello = antirreflejo, lente = lentes; triángulo = aviso de montura del cliente. Mide lo que la letra que acompaña.
 */
const WZ_ICON_PATHS = {
  catalog_frame: '<path d="M12 3l7 3v5c0 4.6-3 8.4-7 10-4-1.6-7-5.400-7-10V6z"/><path d="M9 12l2.200 2.200L15.200 10"/>',
  frame: '<circle cx="7" cy="13" r="3.600"/><circle cx="17" cy="13" r="3.600"/><path d="M10.600 13h2.800M3.400 12l1.200-4M20.600 12l-1.200-4"/>',
  ar: '<path d="M12 3v4M12 17v4M3 12h4M17 12h4M6 6l2.500 2.500M15.500 15.500L18 18M18 6l-2.500 2.500M8.500 15.500L6 18"/><circle cx="12" cy="12" r="2.200"/>',
  lenses: '<circle cx="12" cy="12" r="8"/><path d="M8 12a4 4 0 014-4"/>',
  notice: '<path d="M12 4l9 16H3z"/><path d="M12 10v4.500M12 17.200v.300"/>',
};
export const warrantyIconHtml = (kind) => `<svg class="wz-ico" data-warranty-icon="${esc(kind in WZ_ICON_PATHS ? kind : "frame")}" viewBox="0 0 24 24" fill="none" stroke="#000" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${WZ_ICON_PATHS[kind] ?? WZ_ICON_PATHS.frame}</svg>`;

export function warrantyZoneHtml(doc, lines, lang, t, { compact = false } = {}) {
  const entries = docWarrantyEntries(lines, docWarrantyNotes(doc));
  const paid = entries.filter((e) => !e.included);
  const state = paid.length ? "taken" : entries.length ? "included" : doc.warranty_offered === true ? "none" : "nooffer";
  const open = `<div class="wzone${compact ? " compact" : ""}" data-warranty-zone data-state="${state}">`;
  if (!entries.length) return `${open}<b class="wz-title">${esc(t(state === "none" ? "adm.f26.doc.notTaken" : "adm.f26.doc.noWarranties"))}</b></div>`;
  const head = (e) => {
    const parts = [e.included ? t("adm.f26.doc.included") : "", bilingual(e.name, lang), monthsLabel(e.months, t),
      e.expires_on ? t(e.included ? "adm.f26.doc.through" : "adm.f26.doc.until", { date: warrantyDate(e.expires_on, lang) }) : ""];
    return `<div class="wz-head" data-warranty-entry="${esc(e.applies_to)}"${e.included ? " data-included" : ""}>${warrantyIconHtml(e.applies_to)}${e.included ? "" : "✓ "}${esc(parts.filter(Boolean).join(" · "))}${e.count > 1 ? ` (×${e.count})` : ""}</div>`;
  };
  const noted = new Set([...paid, ...entries.filter((e) => e.included)].filter((e) => e.note).slice(0, DOC_NOTES_MAX));
  // Las que no llevan letra ocupan un renglón entero; las que sí, van en columnas.
  const item = (e) => `<div class="wz-item${!compact && noted.has(e) ? "" : " wide"}">${head(e)}${!compact && noted.has(e) ? `<div class="wfine" data-warranty-fine="${esc(e.applies_to)}">${esc(bilingual(e.note, lang))}</div>` : ""}</div>`;
  const more = entries.filter((e) => e.note && !noted.has(e)).length;
  return `${open}<b class="wz-title">${esc(t("adm.f26.doc.zone"))}</b><div class="wz-list">${entries.map(item).join("")}</div>`
    + (!compact && more > 0 ? `<div class="wz-more" data-warranty-more="${more}">${esc(t(more === 1 ? "adm.f26.doc.more1" : "adm.f26.doc.more", { n: more }))}</div>` : "")
    + (!paid.length && doc.warranty_offered === true ? `<div class="wz-extra">${esc(t("adm.f26.doc.extraNotTaken"))}</div>` : "")
    + `</div>`;
}

/** El nombre del paciente en grande con su edad al lado (dueño, 26-dic-2026: «como en la orden de laboratorio»). */
const patientHtml = (doc, t) => (doc.customer.name
  ? `<div class="pline"><span class="pname" data-patient-name>${esc(doc.customer.name)}</span>${ageBoxHtml(doc, t)}</div>`
  : "");

/**
 * F25 · el aviso de montura del cliente: recuadro fino con su título. El texto es el del ajuste (`doc.own_frame_notice`, el servidor solo
 * lo manda si alguna línea es montura del cliente); si ya empieza por el título («Montura del cliente: …») no se repite.
 */
const ownNoticeHtml = (doc, lang, t) => {
  const raw = bi(doc.own_frame_notice, lang).trim();
  if (!raw) return "";
  const title = t("adm.f25.doc.ownTitle");
  const rest = raw.toLowerCase().startsWith(`${title.toLowerCase()}:`) ? raw.slice(title.length + 1).trim() : raw;
  return `<div class="ownbox" data-own-notice><b>${warrantyIconHtml("notice")}${esc(title)}</b>${esc(rest.charAt(0).toUpperCase() + rest.slice(1))}</div>`;
};

/**
 * Ficha de laboratorio: una por línea con lentes. Sin precios ni pagos.
 * `copyKey` (opcional) pone al pie de qué copia se trata: la ficha se imprime
 * doble, como el recibo (jobDuoHtml). `band: false` la deja sin la franja de color
 * (la ficha doble pone la suya, a tamaño de media hoja, fuera de la hoja reducida).
 */
export function jobHtml(doc, copyKey = null, { band = true } = {}) {
  const lang = doc.terminal.ticket_locale === "es" ? "es" : "en";
  const t = tIn(lang);
  // El nombre de la tienda ya sale en la franja: no se repite aquí (F24).
  const head = (tk) => `
    <div class="jh">
      <div><b>${esc(doc.business.name)}</b>
        <small>${esc([doc.store.address, doc.store.phone].filter(Boolean).join(" · "))}</small></div>
      <div style="text-align:right"><small>${esc(t("adm.doc.job.pos"))} <b>${esc(doc.terminal.code || "—")}</b></small>
        <small>${esc(t("adm.doc.job.invoice"))} <b>${esc(doc.sale.number)}</b>${correctedText(doc, lang, t) ? ` · <span data-corrected>${esc(correctedText(doc, lang, t))}</span>` : ""}</small></div>
    </div>
    ${doc.print.reprint ? `<div class="reprint">${esc(t("adm.doc.reprint", { date: fmtDate(new Date().toISOString(), lang) }))}</div>` : ""}
    ${doc.sale.status === "voided" ? `<div class="reprint">${esc(t("adm.doc.voided"))}</div>` : ""}
    <div class="pt"><span class="nm" data-patient-name>${esc(doc.customer.name || "—")}</span>${ageBoxHtml(doc, t)}</div>
    ${rxUseBanner(tk.rx_use || "full", doc.sale.rx_multifocal, t)}
    <table class="kv"><tbody>
      <tr><td>${esc(t("adm.doc.job.ordered"))}</td><td>${esc(fmtDate(doc.sale.created_at, lang))}</td></tr>
      <tr><td>${esc(t("adm.doc.job.submitted"))}</td><td>${esc([doc.sale.seller_code, doc.terminal.code].filter(Boolean).join(" · ") || "—")}</td></tr>
      <tr><td>${esc(t("adm.doc.job.updated"))}</td><td>${esc(fmtDate(doc.sale.updated_at, lang))}</td></tr>
      <tr><td>${esc(t("adm.doc.job.promised"))}</td><td>${esc(doc.sale.promised_on || "—")}</td></tr>
    </tbody></table>
    ${tk.rx_use === "distance" || tk.rx_use === "near" ? workingTableHtml(tk.working_rx, t) : ""}
    <h4>${esc(tk.rx_use === "distance" || tk.rx_use === "near" ? t("adm.f17.rxRef") : t("adm.doc.job.rx"))}</h4>
    <table><thead><tr><th></th><th>SPH</th><th>CYL</th><th>${esc(t("adm.doc.job.axis"))}</th><th>ADD</th><th>${esc(t("adm.doc.job.prism"))}</th><th>${esc(t("adm.doc.job.seg"))}</th><th>${esc(t("adm.doc.job.pd"))}</th></tr></thead><tbody>
      ${["od", "os"].map((eye) => {
        const e = tk.rx?.[eye] || {};
        return `<tr><th>${eye.toUpperCase()}</th><td>${fmtRx(e.sph)}</td><td>${fmtRx(e.cyl)}</td><td>${e.axis ?? "—"}</td><td>${fmtRx(e.add)}</td>
          <td>${e.prism == null ? "—" : `${fmtRx(e.prism, 2, false)}${e.base ? ` ${esc(e.base)}` : ""}`}</td>
          <td>${fmtRx(tk.rx?.seg_height, 2, false)}</td><td>${fmtRx(tk.rx?.[`pd_${eye}`], 2, false)}</td></tr>`;
      }).join("")}
    </tbody></table>
    ${tk.rx?.clinical?.dominant_eye ? `<p class="muted"><b>${esc(t("adm.va.dominant"))}:</b> ${esc(t(`adm.va.eye.${tk.rx.clinical.dominant_eye}`))}</p>` : ""}`;
  return doc.tickets.map((tk) => {
    const l = tk.line;
    const handling = l.handling === "patient_own_frame" ? t("adm.doc.job.handling.own") : t("adm.doc.job.handling.supplied");
    return `<section class="job">
      ${band ? bandHtml({ color: doc.store.color, store: doc.store, size: "letter" }) : ""}
      ${head(tk)}
      <div class="grid2">
        <div><h4>${esc(t("adm.doc.job.overview"))}</h4><table class="kv"><tbody>
          <tr><td>${esc(t("adm.doc.job.jobType"))}</td><td>${esc(t(`adm.doc.job.type.${tk.job_type}`))}${promoOf(l) ? ` <span class="muted">· ${esc(t("adm.pm.promoTag", { pct: promoOf(l).pct }))}</span>` : ""}</td></tr>
          <tr><td>Rx #</td><td>${esc(tk.rx?.rx_number || "—")}</td></tr>
          <tr><td>${esc(t("adm.doc.job.tray"))}</td><td><b>${esc(doc.sale.tray || "—")}</b></td></tr>
          <tr><td>${esc(t("adm.doc.job.invoice"))}</td><td>${esc(doc.sale.number)}${correctedText(doc, lang, t) ? `<br><small data-corrected>${esc(correctedText(doc, lang, t))}</small>` : ""}</td></tr>
        </tbody></table>
        <h4>${esc(t("adm.doc.job.lens"))}</h4><table class="kv"><tbody>
          <tr><td>${esc(t("adm.doc.job.material"))}</td><td>${esc(bi(l.lens?.material, lang) || "—")}</td></tr>
          <tr><td>${esc(t("adm.doc.job.style"))}</td><td>${esc(bi(l.lens?.design, lang) || "—")}</td></tr>
          ${/* Fotocromático = recuadro con color para que salte a la vista; en blanco cuando no lleva (dueño, 15-nov-2026). */ ""}
          <tr class="${l.lens?.photo ? "hl-photo" : ""}"><td>${esc(t("adm.doc.job.intrinsic"))}</td><td>${l.lens?.photo ? `<b>${esc(bi(l.lens.photo, lang))}</b>` : "—"}</td></tr>
          <tr><td>${esc(t("adm.doc.job.coating"))}</td><td>${esc(bi(l.lens?.ar, lang) || "—")}${docLineWarranties(l).filter((w) => w.applies_to === "ar" && !w.included).map((w) => `<span class="wmark" data-ar-mark>${esc(t("adm.f25.job.arWarranty", { m: w.months }))}</span>`).join("")}</td></tr>
        </tbody></table></div>
        <div><h4>${esc(t("adm.doc.job.frame"))}${docLineWarranties(l).filter((w) => w.applies_to === "frame" && !w.included).map((w) => `<span class="wmark" data-warranty-mark>${esc(t("adm.f24.job.warranty", { m: w.months }))}</span>`).join("")}</h4>
        ${photoBox(l, t)}
        <table class="kv"><tbody>
          <tr><td>${esc(t("adm.doc.job.handling"))}</td><td><b>${esc(handling)}</b></td></tr>
          ${l.own_frame
            ? `${l.own_frame.brand || l.own_frame.model || l.own_frame.eye_size != null
                ? `<tr><td>${esc(t("adm.doc.job.maker"))}</td><td>${esc(l.own_frame.brand || "—")}</td></tr>
                   <tr><td>${esc(t("adm.doc.job.model"))}</td><td>${esc([l.own_frame.model, l.own_frame.color].filter(Boolean).join(" · ") || "—")}</td></tr>
                   <tr><td>${esc(t("adm.doc.job.eye"))}</td><td>${esc(l.own_frame.eye_size ?? "—")}</td></tr>
                   <tr><td>${esc(t("adm.doc.job.bridge"))}</td><td>${esc(l.own_frame.bridge ?? "—")}</td></tr>
                   <tr><td>${esc(t("adm.doc.job.temple"))}</td><td>${esc(l.own_frame.temple ?? "—")}</td></tr>`
                : ""}
               <tr><td>${esc(t("adm.doc.job.ownDesc"))}</td><td>${esc(l.own_frame.description || "—")}</td></tr>
               ${loadableUrl(l.image_url) ? "" : `<tr><td>${esc(t("adm.doc.job.photo"))}</td><td>${esc(l.own_frame.has_photo ? t("adm.doc.job.photoYes") : t("adm.doc.job.photoNo"))}</td></tr>`}`
            : l.frame?.off_catalog
            ? `<tr><td>${esc(t("adm.doc.job.frameSource"))}</td><td><b>${esc(t("adm.pos.store.tag"))}</b></td></tr>
               <tr><td>${esc(t("adm.doc.job.maker"))}</td><td>${esc(l.frame.brand || "—")}</td></tr>
               <tr><td>${esc(t("adm.doc.job.model"))}</td><td>${esc([l.frame.model, l.frame.color].filter(Boolean).join(" · ") || "—")}</td></tr>
               <tr><td>${esc(t("adm.doc.job.eye"))}</td><td>${esc(l.frame.eye_size ?? "—")}</td></tr>
               <tr><td>${esc(t("adm.doc.job.bridge"))}</td><td>${esc(l.frame.bridge ?? "—")}</td></tr>
               <tr><td>${esc(t("adm.doc.job.temple"))}</td><td>${esc(l.frame.temple ?? "—")}</td></tr>`
            : `<tr><td>${esc(t("adm.doc.job.maker"))}</td><td>${esc(l.frame?.brand || "—")}</td></tr>
               <tr><td>${esc(t("adm.doc.job.model"))}</td><td>${esc([l.frame?.model, l.variant_title].filter(Boolean).join(" · ") || "—")}</td></tr>
               <tr><td>${esc(t("adm.doc.job.frameMaterial"))}</td><td>${esc(l.frame?.material || "—")}</td></tr>
               <tr><td>${esc(t("adm.doc.job.eye"))}</td><td>${esc(l.frame?.eye_size ?? "—")}</td></tr>
               <tr><td>${esc(t("adm.doc.job.bridge"))}</td><td>${esc(l.frame?.bridge ?? "—")}</td></tr>`}
        </tbody></table>
        </div>
      </div>
      ${l.kind === "own_frame" ? ownNoticeHtml(doc, lang, t) : ""}
      ${warrantyZoneHtml(doc, [l], lang, t, { compact: true })}
      <div class="fold">
        <div><div class="big">${esc(doc.store.code)} · ${esc(String(doc.sale.tray || "").split("-").pop() || "—")}</div>
          <div class="muted">${esc(t("adm.doc.job.fold"))} · ${esc(doc.sale.number)}</div></div>
        <div>${code128Svg(doc.sale.number)}</div>
      </div>
      ${copyKey ? `<div class="copy">${esc(t(copyKey))}</div>` : ""}
    </section>`;
  }).join("");
}

/**
 * Ficha de laboratorio DOBLE (decisión del dueño, 9-nov-2026), como el recibo:
 * carta apaisada, la copia del laboratorio a la izquierda y la de la tienda a
 * la derecha, con la línea de corte en medio. Una hoja por línea con lentes.
 */
export function jobDuoHtml(doc) {
  const lang = doc.terminal.ticket_locale === "es" ? "es" : "en";
  const t = tIn(lang);
  return doc.tickets.map((tk) => {
    const one = { ...doc, tickets: [tk] };
    const band = bandHtml({ color: doc.store.color, store: doc.store, size: "half" });
    return `<section class="jobduo">
      <div class="half">${band}${jobHtml(one, "adm.doc.job.labCopy", { band: false })}</div>
      <div class="cut"><span>✂</span><small>${esc(t("adm.doc.duo.cut"))}</small></div>
      <div class="half">${band}${jobHtml(one, "adm.doc.job.storeCopy", { band: false })}</div>
    </section>`;
  }).join("");
}

/** Lo que se lee de una línea en los recibos: nombre, resumen de lentes (o «solo montura») y forma de pago. */
const lineName = (l, t) => (l.kind === "own_frame" ? `${t("adm.pos.own.tag")}${l.title ? ` (${l.title})` : ""}` : [l.title, l.variant_title].filter(Boolean).join(" · "));
const lineLens = (l, t, lang) =>
  l.lens ? [bi(l.lens.design, lang), bi(l.lens.material, lang), bi(l.lens.photo, lang), bi(l.lens.ar, lang)].filter(Boolean).join(" · ") : l.design_code === "frame-only" ? t("adm.doc.rcpt.frameOnly") : "";
/**
 * «Precio antes $X · Promoción −Y %» under a line that carries the owner's item
 * promotion (`line.promo`, docs/PRICE-MATRIX.md). The line's price is already the
 * discounted one; the old price is struck through. Empty when there is no promo.
 */
const promoHtml = (l, t, m, tag = "div") => {
  const p = promoOf(l);
  if (!p) return "";
  const mark = "\u0001";
  const text = esc(t("adm.pm.promo", { before: mark, pct: p.pct })).replace(mark, `<s>${esc(m(p.before))}</s>`);
  return `<${tag} class="muted promo">${text}</${tag}>`;
};
const payMethod = (p, t, lang) => (p.method ? bi(p.method, lang) : t(`adm.pos.method.${p.method_code}`));
const payKindKey = (p) => (p.kind === "refund" ? "adm.doc.rcpt.refund" : p.method_code === "insurance" ? "adm.doc.rcpt.insurance" : p.kind === "balance" ? "adm.doc.rcpt.balancePaid" : "adm.doc.rcpt.deposit");

/** Recibo del cliente: rollo de 80 mm. Sin valores de receta (dato de salud). */
export function receiptHtml(doc, { width = rollWidth(doc.terminal?.printer) } = {}) {
  const lang = doc.terminal.receipt_locale === "en" ? "en" : "es";
  const t = tIn(lang);
  const m = (v) => money(v, "usd", lang);
  const tot = doc.totals;
  const method = (p) => payMethod(p, t, lang);
  const kindKey = payKindKey;
  const narrow = width === 58;
  return `<section class="rcpt${narrow ? " w58" : ""}" data-roll="${narrow ? 58 : 80}">
    ${bandHtml({ thermal: true, color: doc.store.color, store: doc.store })}
    <div class="c"><h2>${esc(doc.business.name)}</h2>
      <div>${esc([doc.store.address, doc.store.phone, doc.terminal.code].filter(Boolean).join(" · "))}</div></div>
    ${doc.print.reprint ? `<div class="c reprint">${esc(t("adm.doc.reprint", { date: fmtDate(new Date().toISOString(), lang) }))}</div>` : ""}
    ${doc.sale.status === "voided" ? `<div class="c reprint">${esc(t("adm.doc.voided"))}</div>` : ""}
    <hr/>
    <table><tbody>
      <tr><td>${esc(t("adm.doc.rcpt.sale"))}</td><td class="r"><b>${esc(doc.sale.number)}</b>${correctedText(doc, lang, t) ? `<br><small data-corrected>${esc(correctedText(doc, lang, t))}</small>` : ""}</td></tr>
      <tr><td>${esc(t("adm.doc.rcpt.date"))}</td><td class="r">${esc(fmtDate(doc.sale.created_at, lang))}</td></tr>
      ${doc.sale.seller_code ? `<tr><td>${esc(t("adm.doc.rcpt.served"))}</td><td class="r">${esc(doc.sale.seller_code)}</td></tr>` : ""}
    </tbody></table>
    ${patientHtml(doc, t)}
    ${rxUseBanner(doc.sale.rx_use || "full", doc.sale.rx_multifocal, t)}
    <hr/>
    <table><tbody>
      ${doc.lines.map((l) => {
        const lens = lineLens(l, t, lang);
        const qty = l.quantity > 1 ? ` ×${l.quantity}` : "";
        const name = `${esc(lineName(l, t))}${qty}${l.sku ? `<br/><span class="muted">${esc(l.sku)}</span>` : ""}${lens ? `<br/><span class="muted">${esc(lens)}</span>` : ""}${promoHtml(l, t, m)}`;
        // En 58 mm la foto va sola en su renglón: al lado no quedaría sitio para el nombre.
        const item = narrow
          ? `<tr><td class="lp" colspan="2">${photoBox(l, t)}</td></tr><tr><td>${name}</td><td class="r">${m(listWithout(l))}</td></tr>`
          : `<tr><td class="lp">${photoBox(l, t)}</td><td>${name}</td><td class="r">${m(listWithout(l))}</td></tr>`;
        return item + warrantyRows(l, t, lang, m, (label, price) => `<td${narrow ? "" : ' colspan="2"'}>${label}</td><td class="r">${price}</td>`);
      }).join("")}
    </tbody></table>
    <table class="sums"><tbody>
      ${tot.discount > 0 || tot.tax > 0 ? `<tr><td>${esc(t("adm.doc.rcpt.subtotal"))}</td><td class="r">${m(tot.list)}</td></tr>` : ""}
      ${discountRows(doc, t, m)}
      ${tot.tax > 0 ? `<tr><td>${esc(t("adm.doc.rcpt.tax"))}</td><td class="r">${m(tot.tax)}</td></tr>` : ""}
      <tr class="tot"><td>${esc(t("adm.doc.rcpt.total"))}</td><td class="r">${m(tot.total)}</td></tr>
      ${doc.payments.map((p) => `<tr><td>${esc(t(kindKey(p)))} (${esc(method(p))})</td><td class="r">${m(p.amount)}</td></tr>`).join("")}
      <tr class="tot"><td>${esc(t("adm.doc.rcpt.balance"))}</td><td class="r">${m(tot.balance)}</td></tr>
    </tbody></table>
    <hr/>
    <table><tbody>
      ${doc.sale.promised_on ? `<tr><td>${esc(t("adm.doc.rcpt.promised"))}</td><td class="r">${esc(doc.sale.promised_on)}</td></tr>` : ""}
      ${doc.sale.tray ? `<tr><td>${esc(t("adm.doc.rcpt.tray"))}</td><td class="r"><b>${esc(doc.sale.tray)}</b></td></tr>` : ""}
    </tbody></table>
    <div class="c bc">${code128Svg(doc.sale.number, 36)}</div>
    <div class="c qr">${qrSvg(doc.tracking_url)}<div class="muted">${esc(doc.sale.number)} · ${esc(t("adm.doc.rcpt.scan"))}</div></div>
    ${hoursHtml(doc, t, "muted")}
    ${doc.store.receipt_note ? `<hr/><div class="muted">${esc(doc.store.receipt_note)}</div>` : ""}
    ${ownNoticeHtml(doc, lang, t)}
    ${warrantyZoneHtml(doc, doc.lines, lang, t)}
    <div class="muted c">${esc(t("adm.doc.rcpt.noRx"))}</div>
  </section>`;
}

/** Una copia del recibo doble: media hoja carta, densa, con todo lo de la venta. `copyKey` es el pie (cliente / tienda). */
/**
 * El descuento y la promoción, cada uno con su nombre (nunca se suman: la
 * venta usó el mayor; backend lib/promotions.ts). Una promoción sin dinero
 * (examen gratis, regalo) sale como «Incluye: …».
 */
function discountRows(doc, t, m) {
  const tot = doc.totals;
  const pr = doc.sale.promotion;
  const rows = [];
  if (tot.discount > 0) {
    const label = pr && pr.priced ? t("adm.doc.rcpt.promotion", { name: pr.name, n: tot.discount_pct }) : t("adm.doc.rcpt.discount", { n: tot.discount_pct });
    rows.push(`<tr><td>${esc(label)}${pr && pr.priced && pr.ref ? `<br/><span class="muted">${esc(t("adm.doc.rcpt.promoRef", { ref: pr.ref }))}</span>` : ""}</td><td class="r">−${m(tot.discount)}</td></tr>`);
  }
  if (pr && !pr.pct) rows.push(`<tr><td>${esc(t("adm.doc.rcpt.included", { name: pr.name }))}</td><td class="r">${pr.value_cents ? `<s>${m(pr.value_cents / 100)}</s> ${esc(t("adm.doc.rcpt.free"))}` : esc(t("adm.doc.rcpt.free"))}</td></tr>`);
  return rows.join("");
}

/** La semana de la tienda en una línea (Tiendas → Horario); nada si no tiene horario. */
function hoursHtml(doc, t, cls) {
  const line = weekLine(doc.store.hours, WEEKDAYS.map((d) => t(`adm.hours.short.${d}`)), t("adm.hours.closedWord"));
  return line ? `<div class="${cls}">${esc(t("adm.doc.rcpt.hours", { hours: line }))}</div>` : "";
}

function duoCopyHtml(doc, t, lang, copyKey) {
  const m = (v) => money(v, "usd", lang);
  const tot = doc.totals;
  const method = (p) => payMethod(p, t, lang);
  const kv = (k, v) => (v ? `<tr><td>${esc(k)}</td><td class="r">${v}</td></tr>` : "");
  return `<div class="half">
    ${bandHtml({ color: doc.store.color, store: doc.store, size: "half" })}
    <div class="dh">
      <div><b>${esc(doc.business.name)}</b>
        <small>${esc([doc.store.address, doc.store.phone].filter(Boolean).join(" · "))}</small></div>
      <div style="text-align:right"><div class="no">${esc(doc.sale.number)}</div>
        <small>${esc(fmtDate(doc.sale.created_at, lang))}${correctedText(doc, lang, t) ? ` · <span data-corrected>${esc(correctedText(doc, lang, t))}</span>` : ""}</small>
        <small>${esc([doc.sale.seller_code ? `${t("adm.doc.rcpt.served")}: ${doc.sale.seller_code}` : "", doc.terminal.code ? `${t("adm.doc.job.pos")}: ${doc.terminal.code}` : ""].filter(Boolean).join(" · "))}</small></div>
    </div>
    ${doc.print.reprint ? `<div class="reprint">${esc(t("adm.doc.reprint", { date: fmtDate(new Date().toISOString(), lang) }))}</div>` : ""}
    ${doc.sale.status === "voided" ? `<div class="reprint">${esc(t("adm.doc.voided"))}</div>` : ""}
    ${rxUseBanner(doc.sale.rx_use || "full", doc.sale.rx_multifocal, t)}
    ${patientHtml(doc, t)}
    <div class="who">
      <div>${doc.customer.phone ? `${esc(t("adm.doc.rcpt.phone"))} ${esc(doc.customer.phone)}` : ""}</div>
      <div><b>${esc(t("adm.doc.rcpt.delivery"))}:</b> ${esc(t(doc.sale.delivery === "ship" ? "adm.pos.pay.ship" : "adm.pos.pay.pickup"))}</div>
    </div>
    <table><thead><tr><th class="lp"></th><th>${esc(t("adm.doc.rcpt.item"))}</th><th class="c">${esc(t("adm.doc.rcpt.qty"))}</th><th class="r">${esc(t("adm.doc.rcpt.price"))}</th></tr></thead><tbody>
      ${doc.lines.map((l) => {
        // The product title usually starts with the brand already ("Di Caprio 407"): do not print it twice.
        const brand = l.frame?.brand && !String(l.title || "").toLowerCase().startsWith(String(l.frame.brand).toLowerCase()) ? l.frame.brand : "";
        const specs = [brand, l.title, l.variant_title].filter(Boolean).join(" · ");
        const lens = lineLens(l, t, lang);
        return `<tr><td class="lp">${photoBox(l, t)}</td>
          <td><b>${esc(l.kind === "own_frame" ? lineName(l, t) : specs || lineName(l, t))}</b>${l.sku ? ` <span class="muted">${esc(l.sku)}</span>` : ""}${lens ? `<div class="muted">${esc(lens)}</div>` : ""}${promoHtml(l, t, m)}</td>
          <td class="c">${l.quantity}</td><td class="r">${m(listWithout(l))}</td></tr>${warrantyRows(l, t, lang, m, (label, price) => `<td></td><td>${label}</td><td></td><td class="r">${price}</td>`)}`;
      }).join("")}
    </tbody></table>
    <div class="sum">
      <div><table><tbody>
        <tr><th colspan="2">${esc(t("adm.doc.rcpt.payments"))}</th></tr>
        ${doc.payments.map((p) => `<tr><td>${esc(t(payKindKey(p)))} · ${esc(method(p))}${p.reference ? ` <span class="muted">${esc(t("adm.doc.rcpt.ref"))} ${esc(p.reference)}</span>` : ""} <span class="muted">· ${esc(fmtDay(p.created_at, lang))}</span></td><td class="r">${m(p.amount)}</td></tr>`).join("")}
        ${kv(t("adm.doc.rcpt.paid"), m(tot.paid))}
        ${tot.insurance > 0 ? kv(t("adm.doc.rcpt.insurance"), m(tot.insurance)) : ""}
        ${kv(t("adm.doc.rcpt.promised"), esc(doc.sale.promised_on || ""))}
        ${kv(t("adm.doc.rcpt.tray"), doc.sale.tray ? `<b>${esc(doc.sale.tray)}</b>` : "")}
      </tbody></table></div>
      <div><table><tbody>
        <tr><td>${esc(t("adm.doc.rcpt.subtotal"))}</td><td class="r">${m(tot.list)}</td></tr>
        ${discountRows(doc, t, m)}
        ${tot.tax > 0 ? `<tr><td>${esc(t("adm.doc.rcpt.tax"))}</td><td class="r">${m(tot.tax)}</td></tr>` : ""}
        <tr class="tot"><td>${esc(t("adm.doc.rcpt.total"))}</td><td class="r">${m(tot.total)}</td></tr>
        <tr class="due"><td>${esc(t("adm.doc.rcpt.balance"))}</td><td class="r">${m(tot.balance)}</td></tr>
      </tbody></table>
        ${hoursHtml(doc, t, "note")}
        ${doc.store.receipt_note ? `<div class="note">${esc(doc.store.receipt_note)}</div>` : ""}
      </div>
    </div>
    ${(() => {
      return `<div class="foot">${ownNoticeHtml(doc, lang, t)}${warrantyZoneHtml(doc, doc.lines, lang, t)}
      <div class="codes">
        <div class="bc">${code128Svg(doc.sale.number, 30)}</div>
        <div class="mid"><div class="muted">${esc(t("adm.doc.rcpt.noRx"))}</div><div class="copy">${esc(t(copyKey))}</div></div>
        <div class="qr c">${qrSvg(doc.tracking_url)}<div class="muted">${esc(t("adm.doc.rcpt.scan"))}</div></div>
      </div>
    </div>`;
    })()}
  </div>`;
}

/**
 * Recibo «doble»: UNA hoja carta apaisada con dos copias iguales — cliente a la
 * izquierda, tienda (archivo) a la derecha — y una línea de corte entre las dos.
 * Para puntos de venta con impresora normal; el rollo sigue para las térmicas.
 */
export function receiptDuoHtml(doc) {
  const lang = doc.terminal.receipt_locale === "en" ? "en" : "es";
  const t = tIn(lang);
  return `<section class="duo">
    ${duoCopyHtml(doc, t, lang, "adm.doc.duo.customerCopy")}
    <div class="cut"><span>✂</span><small>${esc(t("adm.doc.duo.cut"))}</small></div>
    ${duoCopyHtml(doc, t, lang, "adm.doc.duo.storeCopy")}
  </section>`;
}

/** Espera a que carguen y se decodifiquen (o fallen) las imágenes del documento, con un tope. Ya van incrustadas: es casi inmediato. */
function imagesSettled(doc, timeoutMs = 4000) {
  return Promise.race([
    Promise.all([...doc.images].map((img) => img.decode().catch(() => {}))),
    new Promise((resolve) => setTimeout(resolve, timeoutMs)),
  ]);
}

/**
 * Red de seguridad del recibo doble: si una venta muy larga no cabe en la media hoja, se aprieta el texto por pasos (nunca las fotos);
 * como último recurso se reduce la media hoja entera. Nada se corta. Autocontenida: las pruebas la ejecutan dentro de la página.
 */
export function fitDocument(d) {
  d.querySelectorAll(".jobduo .half").forEach((half) => {
    const over = () => half.scrollHeight > half.clientHeight + 1;
    if (over()) half.classList.add("fit1");
    for (let z = 0.64; over() && z >= 0.56; z -= 0.02) half.querySelector(".job").style.zoom = String(z);
  });
  // F26: en el rollo el nombre del paciente va lo más grande que quepa en un renglón (de 15 a 12 pt; dueño, 29-dic-2026: «un poquitico más pequeño»); si ni así, en dos renglones a 14 pt.
  d.querySelectorAll(".rcpt .pname").forEach((el) => {
    el.style.whiteSpace = "nowrap";
    el.style.overflow = "hidden";
    let pt = 15;
    el.style.fontSize = `${pt}pt`;
    while (el.scrollWidth > el.clientWidth && pt > 12) { pt -= 0.5; el.style.fontSize = `${pt}pt`; }
    if (el.scrollWidth > el.clientWidth) {
      el.style.whiteSpace = "normal";
      pt = 14;
      el.style.fontSize = `${pt}pt`;
      const lines = () => el.offsetHeight / (pt * (96 / 72) * 1.1);
      while (lines() > 2.3 && pt > 11) { pt -= 0.5; el.style.fontSize = `${pt}pt`; }
    }
    el.style.overflow = "";
  });
  // La altura no se toca al reducir: con `zoom`, el 100 % ya es el alto de la hoja (agrandarlo recortaba los códigos del pie).
  d.querySelectorAll(".duo .half").forEach((half) => {
    const over = () => half.scrollHeight > half.clientHeight + 1;
    for (const level of ["fit1", "fit2"]) { if (over()) half.classList.add(level); }
    for (let z = 0.96; over() && z >= 0.7; z -= 0.02) { half.classList.add("zoomed"); half.style.setProperty("--z", String(z)); half.style.zoom = String(z); }
  });
}

/**
 * Imprime en un iframe fuera de la vista: funciona aunque haya habido una petición antes (sin bloqueo de ventanas). No llama a print()
 * hasta que las fotos están decodificadas. El iframe mide como una hoja carta apaisada para poder comprobar que todo cabe.
 * `extraCss` va después del CSS común (p. ej. el @page apaisado del recibo doble).
 */
/** La página completa que se imprime (el mismo texto que usan las pruebas de Playwright para sacar el PDF de cada documento). */
export function documentPageHtml(title, body, extraCss = "") {
  return `<!doctype html><html><head><meta charset="utf-8"><title>${esc(title)}</title><style>${PRINT_CSS}${extraCss}</style></head><body>${body}</body></html>`;
}
/** El CSS de página de cada documento: ficha doble y recibo doble en carta apaisada; el rollo, el de siempre. */
export const PAGE_CSS_BY_KIND = { job: JOB_DUO_PAGE_CSS, receipt_duo: DUO_PAGE_CSS, receipt: "" };
async function printHtml(title, body, extraCss = "") {
  const frame = document.createElement("iframe");
  frame.setAttribute("aria-hidden", "true");
  frame.style.cssText = "position:fixed;left:-400mm;top:0;width:239mm;height:190mm;border:0;pointer-events:none";
  document.body.appendChild(frame);
  const d = frame.contentDocument;
  d.open();
  d.write(documentPageHtml(title, body, extraCss));
  d.close();
  await imagesSettled(d);
  fitDocument(d);
  await new Promise((resolve) => setTimeout(resolve, 100));
  frame.contentWindow.focus();
  frame.contentWindow.print();
  setTimeout(() => frame.remove(), 60000);
}

/**
 * `printer`: cómo describió el dueño la impresora del punto de venta (campo
 * `printer` del terminal). Con una térmica, el recibo principal es el rollo; con
 * cualquier otra (o sin dato), el recibo doble en carta, y el rollo queda como
 * botón secundario.
 */
/**
 * Recién cobrada la venta, la pantalla todavía tiene la foto que se tomó de la
 * montura escrita a mano (del paciente o fuera de catálogo). Si el servidor no
 * la devolvió (no la pudo guardar), se pone esa en su lugar: el recibo y el
 * ticket de laboratorio llevan foto igual que con una montura del catálogo.
 * `localPhotos` va en el orden de las líneas de la venta; una venta lleva una
 * sola montura (`MAX_LINES`), así que se emparejan por orden entre las escritas.
 */
function withLocalPhotos(doc, localPhotos) {
  const photos = (localPhotos || []).filter(Boolean);
  if (!photos.length) return doc;
  const typed = (l) => l && (l.kind === "own_frame" || l.frame?.off_catalog);
  const fill = (list) => {
    let i = 0;
    return list.map((l) => {
      if (!typed(l)) return l;
      const photo = photos[i++];
      if (l.image_url || !photo) return l;
      return { ...l, image_url: photo, image_source: l.kind === "own_frame" ? "customer_photo" : "store_photo", ...(l.own_frame ? { own_frame: { ...l.own_frame, has_photo: true } } : {}) };
    });
  };
  return {
    ...doc,
    ...(doc.lines ? { lines: fill(doc.lines) } : {}),
    ...(doc.tickets ? { tickets: (() => { const lines = fill(doc.tickets.map((tk) => tk.line)); return doc.tickets.map((tk, k) => ({ ...tk, line: lines[k] })); })() } : {}),
  };
}

/**
 * Componente React `SaleDocuments`. Props: saleId, compact, printer, localPhotos, rxPending. El contexto, los
 * datos y las reglas están en la cabecera de este archivo.
 */
export default function SaleDocuments({ saleId, compact = false, printer = null, localPhotos = null, rxPending = false }) {
  const { t } = useLang();
  const { toast } = useFeedback();
  const [busy, setBusy] = useState("");
  const [preparing, setPreparing] = useState(false);
  const [photo, setPhoto] = useState(null);
  const [emailDetail, setEmailDetail] = useState(false);
  const thermal = isThermalPrinter(printer);

  const print = async (kind) => {
    setBusy(kind);
    try {
      const { document: served } = await adminFetch(`/admin/pos/sales/${encodeURIComponent(saleId)}/documents`, { method: "POST", body: { kind } });
      const local = withLocalPhotos(served, localPhotos);
      if (kind === "job") {
        if (!local.tickets?.length) { toast({ tone: "info", title: t("adm.doc.noLenses") }); return; }
        const own = local.tickets.find((tk) => tk.line.own_frame?.photo_url);
        setPhoto(own ? own.line.own_frame.photo_url : null);
      }
      // F25: las fotos se descargan e incrustan antes de abrir el diálogo (hasta 8 s; la que falle sale como «Sin foto»).
      setPreparing(docLinesOf(local).some((l) => l.image_url));
      const doc = await preparePhotos(local);
      setPreparing(false);
      if (kind === "job") {
        await printHtml(`${doc.sale.number} · job`, jobDuoHtml(doc), PAGE_CSS_BY_KIND.job);
      } else if (kind === "receipt_duo") {
        await printHtml(`${doc.sale.number} · receipt`, receiptDuoHtml(doc), PAGE_CSS_BY_KIND.receipt_duo);
      } else {
        const how = printer || doc.terminal?.printer;
        await printHtml(`${doc.sale.number} · receipt`, receiptHtml(doc, { width: rollWidth(how) }), isThermalPrinter(how) ? ROLL_PAGE_CSS : "");
      }
    } catch (e) {
      toast({ tone: "error", title: t(e.reason ? `adm.err.pos.${e.reason}` : "adm.err.pos.generic") });
    } finally { setBusy(""); setPreparing(false); }
  };

  const receiptButtons = thermal
    ? [["receipt", "adm.doc.printReceipt"], ["receipt_duo", "adm.doc.printReceiptDuo"]]
    : [["receipt_duo", "adm.doc.printReceiptDuo"], ["receipt", "adm.doc.printReceiptRoll"]];

  const send = async () => {
    setBusy("email");
    try {
      const r = await adminFetch(`/admin/pos/sales/${encodeURIComponent(saleId)}/receipt`, { method: "POST", body: { receipt_detail: emailDetail } });
      setEmailDetail(false);
      toast({ tone: "success", title: t(r.detailed ? "adm.doc.sentDetail" : "adm.doc.sent", { to: r.to }) });
    } catch (e) {
      toast({ tone: "error", title: t(e.reason ? `adm.err.pos.${e.reason}` : "adm.err.pos.generic") });
    } finally { setBusy(""); }
  };

  return (
    <div className={`pos-docs ${compact ? "compact" : ""}`}>
      {/* Sin graduación la orden de laboratorio no sale (backend lib/rx-pending.ts): se dice por qué. */}
      <button type="button" className="btn-sm" disabled={Boolean(busy) || rxPending} title={rxPending ? t("adm.doc.jobRxPending") : undefined} onClick={() => print("job")}><Icon name="printer" size={14} /> {busy === "job" ? "…" : t("adm.doc.printJob")}</button>
      {receiptButtons.map(([kind, label]) => (
        <button key={kind} type="button" className="btn-sm" disabled={Boolean(busy)} onClick={() => print(kind)}><Icon name="receipt" size={14} /> {busy === kind ? "…" : t(label)}</button>
      ))}
      <button type="button" className="btn-sm" disabled={Boolean(busy)} onClick={send}><Icon name="mail" size={14} /> {busy === "email" ? "…" : t("adm.doc.emailReceipt")}</button>
      <label className="pos-check" title={t("adm.pos.pay.notifyDetailOn")}><input type="checkbox" checked={emailDetail} disabled={Boolean(busy)} onChange={(e) => setEmailDetail(e.target.checked)} /> {t("adm.doc.emailDetail")}</label>
      {preparing && <small className="pos-docs-note" role="status" data-testid="photos-preparing">{t("adm.f25.photos.preparing")}</small>}
      {rxPending && <small className="pos-docs-note">{t("adm.doc.jobRxPending")}</small>}
      {photo && <a className="btn-sm" href={photo} target="_blank" rel="noreferrer"><Icon name="camera" size={14} /> {t("adm.doc.ownPhoto")}</a>}
    </div>
  );
}
