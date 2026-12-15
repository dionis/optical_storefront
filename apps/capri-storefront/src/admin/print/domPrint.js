// ─────────────────────────────────────────────────────────────────────────────
// print/domPrint.js — imprime el CONTENIDO DESPLEGADO de una ventana de detalle con el membrete estándar (F23).
//
// Para qué sirve: el botón «PDF / Imprimir» de <DetailModal> usa esto cuando la ventana no trae su propio documento imprimible: toma lo que la
// ventana muestra (cifra grande, «Cómo se calcula» y los acordeones con sus resúmenes, ya abiertos), lo limpia (sin botones, sin indicios de
// «ver detalle», con los campos escritos como texto) y lo manda a la impresión aislada con el membrete de print/letterhead.js. Nada se calcula aquí.
// ── Mapa del módulo (F23) ──
// Usa: print/letterhead.js, exportUtils.js
// Lo usan: ui/DetailModal.jsx
// ─────────────────────────────────────────────────────────────────────────────
import { printHtml } from "../exportUtils.js";
import { BASE_CSS, buildLetterhead, esc, pageRule } from "./letterhead.js";

/** Estilos del contenido clonado de una ventana (tablas, acordeones, pastillas). Solo papel: sin tokens del panel. */
export const GENERIC_DOC_CSS = `.gd-fig{display:flex;justify-content:space-between;align-items:baseline;gap:12pt;margin:8pt 0 4pt;padding:6pt 10pt;border:1.5pt solid #1F2A44;border-radius:4pt;background:#F3F4F6;break-inside:avoid}
.gd-fig span{font-size:9.5pt;font-weight:700;text-transform:uppercase;letter-spacing:.05em;color:#1F2A44}.gd-fig b{font-size:19pt;white-space:nowrap}
.gd-fig.tone-neg b{color:#8F1F18}.gd-fig.tone-pos b{color:#0B5A32}.gd-fig.tone-warn b{color:#6B4200}
.gd-ctx{margin:0 0 6pt;font-size:8.6pt;color:#374151}
.ux-dhow{margin:4pt 0 8pt;padding:4pt 8pt;border-left:3pt solid #9CA3AF;background:#F9FAFB;font-size:8.8pt}.ux-dhow b{color:#111827}
.ux-dbody{display:block}.ux-dbody>*{margin:0 0 7pt}
details.adm-acc{border:.8pt solid #9CA3AF;border-radius:3pt;margin:0 0 7pt;overflow:visible}
details.adm-acc>summary{display:flex;flex-wrap:wrap;align-items:center;gap:3pt 10pt;list-style:none;padding:3.5pt 7pt;background:#EEF1F7;border-bottom:.8pt solid #9CA3AF;break-after:avoid}
details.adm-acc>summary::-webkit-details-marker{display:none}.acc-title{font-weight:800;font-size:9.6pt;color:#1F2A44;text-transform:uppercase;letter-spacing:.04em}
.acc-pills{display:flex;flex-wrap:wrap;gap:3pt 8pt;margin-left:auto}.acc-pill{font-size:8.4pt}.acc-pill small{color:#4B5563;margin-right:3pt}.acc-pill b{font-weight:800}
.acc-pill.good b{color:#0B5A32}.acc-pill.bad b{color:#8F1F18}.acc-pill.warn b{color:#6B4200}
.acc-body{padding:3pt 7pt 5pt}
table{width:100%;border-collapse:collapse;margin:2pt 0}tr{break-inside:avoid;page-break-inside:avoid}thead{display:table-header-group}
th,td{padding:2.2pt 4pt;border-bottom:.5pt solid #D1D5DB;text-align:left;vertical-align:top;font-weight:400;font-size:8.8pt}
thead th{font-size:7.8pt;text-transform:uppercase;color:#374151;border-bottom:1pt solid #111827;font-weight:700}
td.r,th.r,.num,td.num{text-align:right;white-space:nowrap}tfoot td,tfoot th{font-weight:800;border-top:1.3pt solid #111827;background:#F3F4F6}
small,.muted{color:#4B5563;font-size:7.8pt}.ux-dtotline{font-weight:700}
.neg{color:#8F1F18}.pos{color:#0B5A32}`;

/** Copia limpia del contenido: sin botones ni indicios interactivos, con los campos como texto y las imágenes con su alto de papel. */
export function cleanClone(root) {
  const clone = root.cloneNode(true);
  clone.querySelectorAll(".adm-noprint, .ux-dpager, .ux-open-hint, .acc-arrow, .acc-right, .ux-skel, script, style, [data-noprint]").forEach((n) => n.remove());
  // los campos se escriben como texto (lo que había elegido o escrito)
  const src = root.querySelectorAll("input, select, textarea");
  const dst = clone.querySelectorAll("input, select, textarea");
  src.forEach((s, i) => {
    const d = dst[i]; if (!d) return;
    if (s.type === "checkbox" || s.type === "radio") { d.replaceWith(document.createTextNode(s.checked ? "☑ " : "☐ ")); return; }
    const txt = s.tagName === "SELECT" ? (s.selectedOptions?.[0]?.textContent || s.value) : s.value;
    const span = document.createElement("span"); span.textContent = txt; d.replaceWith(span);
  });
  // los botones pasan a texto (su etiqueta); los que solo tienen icono se quitan
  clone.querySelectorAll("button").forEach((b) => {
    const label = b.textContent.replace(/\s+/g, " ").trim();
    if (label) { const sp = document.createElement("span"); sp.innerHTML = b.innerHTML; sp.querySelectorAll("svg").forEach((x) => x.remove()); b.replaceWith(...sp.childNodes); } else b.remove();
  });
  clone.querySelectorAll("svg.adm-ico, .adm-ico").forEach((n) => n.remove());
  clone.querySelectorAll("details").forEach((d) => d.setAttribute("open", ""));
  clone.querySelectorAll("[hidden]").forEach((n) => n.remove());
  clone.querySelectorAll("[id]").forEach((n) => n.removeAttribute("id"));
  return clone;
}

/**
 * Imprime el contenido de una ventana con el membrete. `root` es el cuerpo de la ventana (ya con todos los acordeones abiertos).
 * @param {object} p
 * @param {Element} p.root
 * @param {string} p.title Título de la ventana (el de la tarjeta).
 * @param {string} [p.figure] La cifra grande tal como se ve.
 * @param {string} [p.tone] "pos" | "neg" | "warn" | "none"
 * @param {string} [p.context] Línea de contexto (tienda · período · fechas).
 * @param {(k:string,p?:object)=>string} p.t
 * @param {string} p.lang
 * @param {string} [p.tz]
 * @param {object} [p.me]
 */
export async function printWindowContent({ root, title, figure = "", tone = "none", context = "", t, lang, tz = "", me = null }) {
  if (!root) return;
  const lh = await buildLetterhead({ t, lang, title, subtitle: "", storeId: false, tz, me, items: context ? [[t("adm.f23.lh.scope"), context]] : [] });
  const clone = cleanClone(root);
  const note = t("adm.f23.lh.note");
  const foot = `${lh.business.name} · ${title}\n${note}`;
  const html = `${lh.html}${figure ? `<div class="gd-fig tone-${esc(tone)}"><span>${esc(title)}</span><b>${esc(figure)}</b></div>` : ""}${clone.innerHTML}`;
  printHtml({ html, css: `${BASE_CSS}${lh.css}${GENERIC_DOC_CSS}${pageRule(t("adm.f23.lh.page", { n: "{n}", total: "{total}" }), foot)}`, title: `${title} · ${lh.business.name}`, lang });
}
