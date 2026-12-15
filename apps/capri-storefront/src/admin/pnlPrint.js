// ─────────────────────────────────────────────────────────────────────────────
// pnlPrint.js — el PDF de la ventana de contabilidad (F21 · F23): «Estado completo» con todas las secciones desplegadas, el resumen de cada
// sección, el membrete único (print/letterhead.js) y el anexo «Cómo se calcula cada cifra» a dos columnas con las cifras reales.
// Función asíncrona: arma el HTML (las tablas mes a mes y de ventas se pintan con los mismos componentes de la ventana). No suma nada: sólo
// ordena lo que ya trae `buildTab("full")` (cifras del servidor).
// ── Mapa del módulo (F23) ──
// Usa: print/letterhead.js, PnlStatement.jsx (tablas), accountingModel.js (filas)
// Lo usa: PnlBreakdown.jsx (botón «PDF / Imprimir» de la ventana)
// ─────────────────────────────────────────────────────────────────────────────
import { createElement as h } from "react";
import { BASE_CSS, LETTERHEAD_CSS, esc, pageRule } from "./print/letterhead.js";
import { MonthTableView, OrdersList } from "./PnlStatement.jsx";

const PNL_CSS = `table{width:100%;border-collapse:collapse}td,th{padding:1.6pt 4pt;border-bottom:.5pt solid #D1D5DB;text-align:left;font-weight:400;vertical-align:top}
td.num,th.num{text-align:right;white-space:nowrap;font-variant-numeric:tabular-nums}td.neg{color:#B3261E}
tr.k-section th{background:#EEF1F6;border-left:4pt solid #1F2A44;text-transform:uppercase;letter-spacing:.05em;font-size:9pt;font-weight:700;padding:3.5pt 6pt}
tr.k-total th,tr.k-total td,tr.k-subtotal th,tr.k-subtotal td{font-weight:700;border-top:1pt solid #111827}tr.k-total td{font-size:10.5pt}
tr.l1 th{padding-left:14pt}tr.l2 th{padding-left:26pt}th small{display:none}
.ssum{margin:1pt 0 2pt;font-size:8pt;color:#374151;font-weight:600;padding:0 6pt}
.nr{font-size:7.4pt;color:#1D4ED8;text-decoration:none;border:.5pt solid #93A5D6;border-radius:2pt;padding:0 2pt;margin-left:4pt;white-space:nowrap}
.acc-block{margin-top:10pt;break-inside:auto}.acc-block h4{margin:0 0 3pt;font-size:10pt;text-transform:uppercase;letter-spacing:.05em}
.acc-block th,.acc-block td{font-size:8pt}.acc-block thead th{font-size:7.6pt;text-transform:uppercase;color:#374151;border-bottom:1pt solid #111827}.acc-chip{border:.5pt solid #B7791F;padding:0 3pt;font-size:7pt}.acc-note{font-size:8pt;color:#4B5563}
.annex{break-before:page}.annex h3{margin:0 0 4pt;padding:3.5pt 7pt;font-size:9.5pt;text-transform:uppercase;letter-spacing:.06em;border-left:5pt solid #1F2A44;background:#EEF1F6}
.an-lead{font-size:8.2pt;color:#374151;margin:0 0 5pt}.an-cols{column-count:2;column-gap:14pt;column-rule:.5pt solid #D1D5DB}
.an{margin:0 0 4pt;padding:2pt 0 3pt;border-bottom:.5pt solid #D1D5DB;break-inside:avoid;font-size:7.6pt;line-height:1.28}.an h4{margin:0;font-size:8.2pt;display:flex;gap:4pt;align-items:baseline}
.an h4 .num{border:.8pt solid #1D4ED8;color:#1D4ED8;border-radius:2pt;padding:0 2.5pt;font-size:7.4pt}.an h4 .v{margin-left:auto;white-space:nowrap}.an p{margin:1.5pt 0}.an p.why{color:#8F1F18;font-weight:600}
.an a.back{font-size:7pt;color:#1D4ED8}`;

/**
 * @param {{ rows: any[], b: any, m: (v:any)=>string, t: Function, lh: {html:string,css:string}, annex?: boolean, title: string, lang: string, foot?: string }} p
 */
export async function pnlHtml({ rows, b, m, t, lh, annex = true, title, lang, foot = "" }) {
  const { renderToStaticMarkup } = await import("react-dom/server");
  const val = (r) => (r.value === null || r.value === undefined ? "—" : `${r.sign || ""}${m(r.value)}`);
  // notas: una por fila con «src» (cómo se calcula) o por total/subtotal
  const noted = rows.filter((r) => r.kind !== "section" && r.kind !== "warn" && (r.src || r.kind === "total" || r.kind === "subtotal"));
  const noteOf = new Map(noted.map((r, i) => [r.id, i + 1]));
  // resumen por sección: filas y la cifra de cierre que ya trae el servidor
  const secs = [];
  let cur = null;
  for (const r of rows) { if (r.kind === "section") { cur = { head: r, items: [] }; secs.push(cur); } else if (cur) cur.items.push(r); }
  const tbl = [];
  for (const s of secs) {
    const lines = s.items.filter((r) => r.kind !== "warn");
    const closing = [...lines].reverse().find((r) => r.kind === "total" || r.kind === "subtotal");
    const txt = `${t(lines.length === 1 ? "adm.f23.sum.rows.one" : "adm.f23.sum.rows.other", { n: lines.length })}${closing ? ` · ${closing.label}: ${val(closing)}` : ""}`;
    tbl.push(`<table><tbody><tr class="k-section"><th colspan="2">${esc(s.head.label)}</th></tr></tbody></table><p class="ssum">${esc(txt)}</p><table><tbody>${s.items.map((r) => `<tr class="k-${esc(r.kind)} l${r.lvl ?? 0}" id="r-${esc(r.id)}"><th scope="row">${esc(r.label)}${noteOf.has(r.id) ? `<a class="nr" href="#n-${esc(r.id)}">${noteOf.get(r.id)}</a>` : ""}</th>${r.kind === "warn" ? "<td></td>" : `<td class="num${r.value !== null && r.value < 0 ? " neg" : ""}">${esc(val(r))}</td>`}</tr>`).join("")}</tbody></table>`);
  }
  const extra = renderToStaticMarkup(h("div", null, h(MonthTableView, { b, m, t, withId: false }), h(OrdersList, { b, m, t, offset: 0, paged: false })));
  let ann = "";
  if (annex) {
    ann = `<section class="annex"><h3>${esc(t("adm.f22.sec.annex"))}</h3><p class="an-lead">${esc(t("adm.f23.annex.lead"))}</p><div class="an-cols">${noted.map((r) => `<div class="an" id="n-${esc(r.id)}"><h4><span class="num">${noteOf.get(r.id)}</span><span>${esc(r.label)}</span><span class="v">${esc(val(r))}</span></h4>${r.src ? `<p>${esc(r.src)}</p>` : ""}<a class="back" href="#r-${esc(r.id)}">↑ ${esc(r.label)}</a></div>`).join("")}</div></section>`;
  }
  const html = `${lh.html}${tbl.join("")}${extra}${ann}`;
  return { html, css: BASE_CSS + LETTERHEAD_CSS + PNL_CSS + lh.css + pageRule(t("adm.f22.print.page", { n: "{n}", total: "{total}" }), foot), title, lang };
}
