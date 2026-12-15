// ─────────────────────────────────────────────────────────────────────────────
// fiscalVectorPrint.js — el PDF del «Vector fiscal» (F22 · Parte P): HTML + CSS puros para `printHtml` (impresión aislada en un iframe, tamaño
// carta, como el Informe fiscal). Función pura: `fiscalVectorHtml({ fv, view, tx, header, ... })` → { html, css, title }.
//
// Para qué sirve: en papel no se puede hacer clic, así que cada fila lleva un número de nota junto a su cifra ([12]); el número es un enlace
// interno a su nota en el anexo «Cómo se calcula cada cifra» (fórmula con las cifras reales del servidor) y cada nota enlaza de vuelta a su fila.
// Colores con significado (entradas verde, salidas rojo, saldo rojo si es negativo, por cobrar ámbar) conservados con `print-color-adjust: exact`,
// y además legible en blanco y negro: cada fila lleva su signo (+ − = ○) y su etiqueta; nunca solo color.
// Pie en cada página: «Página n de N» y «Presentación de gestión; la declaración la prepara el contador».
// Sin nombres de pacientes salvo `withPeople` (la casilla explícita del dueño) y solo si el servidor los entregó.
// ── Mapa del módulo (F22) ──
// Usa: fiscalVectorModel.js
// Lo usan: FiscalVector.jsx (botón «Imprimir / guardar PDF»)
// ─────────────────────────────────────────────────────────────────────────────
import { amountText, checkLabel, explainOf, BUCKETS } from "./fiscalVectorModel.js";

const esc = (s) => String(s ?? "").replace(/[<>&"]/g, (c) => ({ "<": "&lt;", ">": "&gt;", "&": "&amp;", '"': "&quot;" }[c]));
/** «Página {n} de {total}» → contenido CSS con los contadores de página. */
const pageContent = (tpl) => {
  const out = [];
  String(tpl).split(/(\{n\}|\{total\})/).forEach((p) => {
    if (p === "{n}") out.push("counter(page)");
    else if (p === "{total}") out.push("counter(pages)");
    else if (p) out.push(`"${p.replace(/["\\]/g, "\\$&")}"`);
  });
  return out.join(" ");
};

const cssStr = (x) => `"${String(x).replace(/["\\]/g, "\\$&").replace(/\r?\n/g, "\\A ")}"`;
export const PRINT_CSS = (pageTpl, footText = "") => `@page{size:Letter portrait;margin:13mm 12mm 17mm;${footText ? `@bottom-left{content:${cssStr(footText)};white-space:pre-wrap;width:68%;font:7.5pt/1.3 -apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif;color:#4B5563;vertical-align:top;padding-top:3mm}` : ""}@bottom-right{content:${pageContent(pageTpl)};font:8.5pt -apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif;color:#374151}}
*{box-sizing:border-box;-webkit-print-color-adjust:exact;print-color-adjust:exact}
body{margin:0;font:9.5pt/1.38 -apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif;color:#111827;font-variant-numeric:tabular-nums}
.lh{display:flex;justify-content:space-between;gap:14pt;border-bottom:2.5pt solid #1F2A44;padding-bottom:7pt}
.lh h1{margin:0;font-size:17pt;color:#1F2A44;letter-spacing:.01em}.lh h2{margin:1pt 0 0;font-size:11.5pt;font-weight:600;color:#374151}
.meta{margin:0;padding:0;list-style:none;font-size:8.5pt;color:#374151;text-align:right}.meta b{color:#111827}
.legend{margin:6pt 0 0;font-size:8.2pt;color:#374151}
.sum{display:grid;grid-template-columns:repeat(5,1fr);gap:5pt;margin:8pt 0 4pt}
.sum div{border:1pt solid #9CA3AF;border-radius:3pt;padding:4pt 6pt}.sum small{display:block;font-size:7.4pt;text-transform:uppercase;letter-spacing:.05em;font-weight:700}
.sum b{display:block;font-size:11pt;white-space:nowrap}
.sum .in{border-color:#0B6B3A;background:#E6F4EA;color:#0B5A32}.sum .out{border-color:#B3261E;background:#FDECEA;color:#8F1F18}
.sum .bal-pos{border:1.5pt solid #0B6B3A;background:#E6F4EA;color:#0B5A32}.sum .bal-neg{border:1.5pt solid #B3261E;background:#FDECEA;color:#8F1F18}
.sum .rec{border-color:#B7791F;background:#FFF4D6;color:#6B4200}
h3.band{margin:11pt 0 0;padding:3.5pt 7pt;font-size:9.5pt;text-transform:uppercase;letter-spacing:.06em;border-left:5pt solid;break-after:avoid}
h3.band small{display:block;font-size:8pt;text-transform:none;letter-spacing:0;font-weight:400}
h3.band.in{background:#E6F4EA;border-color:#0B6B3A;color:#0B5A32}h3.band.out{background:#FDECEA;border-color:#B3261E;color:#8F1F18}
h3.band.rec{background:#FFF4D6;border-color:#B7791F;color:#6B4200}h3.band.neutral{background:#EEF1F7;border-color:#1F2A44;color:#1F2A44}
table{width:100%;border-collapse:collapse}tr{break-inside:avoid;page-break-inside:avoid}thead{display:table-header-group}
td,th{padding:2.2pt 4pt;border-bottom:.5pt solid #D1D5DB;vertical-align:top;text-align:left;font-weight:400}
th.h{font-size:7.6pt;text-transform:uppercase;color:#374151;border-bottom:1pt solid #111827;text-align:right}th.h:first-child{text-align:left}
td.sg{width:13pt;text-align:center;font-weight:800}td.n{width:34pt;text-align:right;white-space:nowrap}td.a{text-align:right;white-space:nowrap;font-weight:600;width:84pt}
td.l1{padding-left:12pt}td.l2{padding-left:24pt}td.l3{padding-left:38pt;font-size:8.6pt;color:#374151}
tr.group td{background:#F3F4F6;font-weight:700;border-top:.8pt solid #6B7280}tr.total td{font-weight:800;border-top:1.3pt solid #111827;border-bottom:1.3pt solid #111827;background:#F3F4F6}
small.m{display:block;color:#4B5563;font-size:7.8pt;font-weight:400}
.in .a,.in .sg,td.in{color:#0B6B3A}.out .a,.out .sg,td.out{color:#B3261E}.rec .a,.rec .sg,td.rec{color:#7A4B00}.memo .a,.memo .sg{color:#4B5563}
tr.total.in td{background:#E6F4EA}tr.total.out td{background:#FDECEA}tr.total.rec td{background:#FFF4D6}
.nr{font-size:7.4pt;color:#1D4ED8;text-decoration:none;border:.5pt solid #93A5D6;border-radius:2pt;padding:0 2pt;white-space:nowrap}
.warn{margin:5pt 0;padding:4pt 7pt;border:1pt solid #B7791F;border-left:5pt solid #B7791F;background:#FFF4D6;color:#5A3A00;font-weight:600;font-size:8.8pt}
.balbox{margin:10pt 0 0;padding:8pt 10pt;border:2.5pt solid;border-radius:4pt;break-inside:avoid}
.balbox.pos{border-color:#0B6B3A;background:#E6F4EA;color:#0B5A32}.balbox.neg{border-color:#B3261E;background:#FDECEA;color:#8F1F18}
.balbox .k{display:flex;justify-content:space-between;align-items:baseline;gap:8pt}.balbox .k b{font-size:11pt;text-transform:uppercase;letter-spacing:.05em}.balbox .big{font-size:21pt;font-weight:800;white-space:nowrap}
.balbox p{margin:3pt 0 0;font-size:8.8pt;color:#111827}
.recbox{margin:0;padding:0}.note{margin:3pt 0;font-size:8.4pt;color:#374151}
.annex{break-before:page}.annex h3.band{margin-top:0}
.an{margin:6pt 0 0;padding:4pt 0;border-bottom:.5pt solid #D1D5DB;break-inside:avoid}.an h4{margin:0;font-size:9pt;display:flex;gap:6pt;align-items:baseline}
.an h4 .num{border:.8pt solid #1D4ED8;color:#1D4ED8;border-radius:2pt;padding:0 3pt;font-size:8pt}.an h4 .v{margin-left:auto;white-space:nowrap}
.an p{margin:2pt 0;font-size:8.6pt}.an table{margin-top:2pt;width:82%}.an td{font-size:8.1pt;padding:1pt 4pt}.an td.a{width:76pt}.an a.back{font-size:7.6pt;color:#1D4ED8}
.chk td{font-size:8pt}.chk td.s{width:50pt;font-weight:700}.chk .bad{color:#B3261E}.chk .wn{color:#7A4B00}
.conf{margin:6pt 0;font-weight:700;color:#8F1F18;font-size:8.8pt}
.cols td.a{width:auto}`;

/**
 * El documento. `ctx`:
 *  - fv: la respuesta del servidor, view: buildView(fv, tx), tx: { t, m, pct, methodLabel }.
 *  - header: { business, scope, period, tz, issued, issuer, partial }.
 *  - withPeople: incluir el detalle por persona (solo si view.receivables.people y el dueño lo pidió).
 *  - tabLabel(tab), storeLabel(id), range: para nombrar la ventana de contabilidad donde se ve cada cifra.
 */
export function fiscalVectorHtml({ fv, view, tx, header, withPeople = false, range, storeName = "" }) {
  const { t, m } = tx;
  const N = view.notes;
  const A = (r) => esc(amountText(r, m));
  const note = (id) => (N[id] ? `<a class="nr" href="#n${N[id]}" title="${esc(t("adm.f22.sec.annex"))}">${N[id]}</a>` : "");
  const anchor = (id) => (N[id] ? ` id="r${N[id]}"` : "");
  const tr = (r, cls = "", extraLabel = "") => `<tr class="${cls} ${r.tone || ""} ${r.kind === "total" || r.kind === "balance" ? "total" : ""}"${anchor(r.id)}><td class="sg">${esc(r.sign || "")}</td><td class="l${r.lvl || 0}">${esc(r.label)}${r.meta ? `<small class="m">${esc(r.meta)}</small>` : ""}${extraLabel}</td><td class="n">${note(r.id)}</td><td class="a">${A(r)}</td></tr>`;
  const head = (cls, title, sub) => `<h3 class="band ${cls}">${esc(title)}${sub ? `<small>${esc(sub)}</small>` : ""}</h3>`;
  const S = (k) => t(`adm.f22.sec.${k}`);

  // ── Encabezado y resumen ──
  const sumBox = (cls, label, r) => `<div class="${cls}"><small>${esc(label)}</small><b>${esc(r)}</b></div>`;
  const rec = view.receivables;
  const bal = view.balance;
  const top = `<header class="lh"><div><h1>${esc(header.business)}</h1><h2>${esc(t("adm.f22.print.title"))}</h2></div><ul class="meta">${header.items.map(([k, v]) => `<li><b>${esc(k)}:</b> ${esc(v)}</li>`).join("")}</ul></header>
<p class="legend"><b>${esc(t("adm.f22.legend"))}:</b> ${esc(t("adm.f22.legend.text"))}</p>
<div class="sum">${sumBox("in", `+ ${S("inflows")}`, amountText(view.inflows.total, m))}${sumBox("out", `− ${S("tax")}`, amountText(view.tax.total, m))}${sumBox("out", `− ${S("outflows")}`, amountText(view.outflows.total, m))}${sumBox(bal.negative ? "bal-neg" : "bal-pos", `= ${bal.label}`, amountText(bal, m))}${sumBox("rec", `○ ${S("receivables")}`, rec.available ? amountText(rec.period, m) : t("adm.f22.noData"))}</div>`;

  // ── Entradas / impuesto ──
  const inflows = `${head("in", `+ ${S("inflows")}`, t("adm.f22.sec.inflows.note"))}<table>${view.inflows.rows.map((r) => tr(r)).join("")}${tr(view.inflows.total)}</table>`;
  const tax = `${head("out", `− ${S("tax")}`, t("adm.f22.sec.tax.note"))}<table>${tr(view.tax.total)}${tr(view.tax.taxable)}${tr(view.tax.exempt)}</table>`;

  // ── Salidas ──
  const outflows = `${head("out", `− ${S("outflows")}`, t("adm.f22.sec.outflows.note"))}<table>${view.outflows.groups.map((g) => {
    const warn = g.key === "salaries" && !g.registered ? `<tr><td colspan="4"><div class="warn">${esc(t("adm.f22.salaries.not_registered", { months: g.missingMonths.join(", ") }))}</div></td></tr>` : "";
    const prov = g.provision ? `<tr><td></td><td colspan="3" class="note">${esc(t("adm.f22.rules.provision"))}</td></tr>` : "";
    const rows = g.rows.length ? g.rows.map((r) => tr(r) + (r.items || []).map((i) => tr(i)).join("")).join("") : `<tr><td></td><td colspan="3" class="note">${esc(t("adm.f22.noMovement"))}</td></tr>`;
    return `<tr class="group out"${anchor(g.subtotal.id)}><td class="sg">−</td><td>${esc(g.label)}</td><td class="n">${note(g.subtotal.id)}</td><td class="a">${A(g.subtotal)}</td></tr>${warn}${prov}${rows}`;
  }).join("")}${tr(view.outflows.total)}</table>`;

  // ── Saldo ──
  const eq = t("adm.f22.balance.eq", { a: amountText(view.inflows.total, m), b: amountText(view.tax.total, m), c: amountText(view.outflows.total, m), d: amountText(bal, m) });
  const be = view.balance.breakEven;
  const balance = `<div class="balbox ${bal.negative ? "neg" : "pos"}"${anchor(bal.id)}><div class="k"><b>= ${esc(bal.label)} ${note(bal.id)}</b><span class="big">${A(bal)}</span></div><p>${esc(eq)}</p><p><b>${esc(bal.negative ? t("adm.f22.balance.negBanner") : t("adm.f22.balance.posBanner"))}</b>${bal.marginPct !== null && bal.marginPct !== undefined ? ` <span${anchor("balance.margin")}>${esc(t("adm.f22.balance.margin"))}: ${esc(`${bal.marginPct} %`)}</span> ${note("balance.margin")}` : ""}${be && be.value !== null && be.value !== undefined ? ` · <span${anchor("balance.break_even")}>${esc(t("adm.f22.balance.breakEven"))}: ${esc(m(be.value))}</span> ${note("balance.break_even")}` : ""}</p></div>`;

  // ── Por cobrar ──
  let receivables;
  if (!rec.available) {
    receivables = `${head("rec", `○ ${S("receivables")}`, t("adm.f22.receivables.not_subtracted"))}<p class="warn">${esc(t("adm.f22.rec.noDataTitle"))}: ${esc(t(`adm.f22.reason.${rec.reason}`) === `adm.f22.reason.${rec.reason}` ? rec.reason : t(`adm.f22.reason.${rec.reason}`))}</p>`;
  } else {
    const rel = rec.relation;
    const relText = rel.available
      ? t("adm.f22.rec.relationText", { gross: m(rel.sales_gross_cents / 100), collected: m(rel.collected_cents / 100), receivable: m(rel.receivable_cents / 100) })
      : t("adm.f22.rec.relationNoCollected", { gross: m(rel.sales_gross_cents / 100), receivable: m(rel.receivable_cents / 100), reason: t(`adm.f22.reason.${rec.collectedReason}`) });
    const people = withPeople && rec.people
      ? `<p class="conf">${esc(t("adm.f22.people.confidential"))}</p><table class="cols"><thead><tr><th class="h">${esc(t("adm.f22.people.name"))}</th><th class="h">${esc(t("adm.f22.people.sales"))}</th><th class="h">${esc(t("adm.f22.people.oldest"))}</th>${BUCKETS.map((b) => `<th class="h">${esc(t(`adm.f4.ag.b.${b}`))}</th>`).join("")}<th class="h">${esc(t("adm.f22.total"))}</th></tr></thead><tbody>${rec.people.rows.map((p) => `<tr><td>${esc(p.name || p.key)}</td><td class="a">${p.count}</td><td class="a">${p.oldest_days}</td>${p.buckets.map((b) => `<td class="a">${esc(m(b.cents / 100))}</td>`).join("")}<td class="a">${esc(m(p.total_cents / 100))}</td></tr>`).join("")}</tbody></table>${rec.people.truncated ? `<p class="note">${esc(t("adm.f22.people.truncated"))}</p>` : ""}`
      : "";
    receivables = `${head("rec", `○ ${S("receivables")}`, t("adm.f22.receivables.not_subtracted"))}<p class="note">${esc(t("adm.f22.rec.asof", { d: rec.asof }))} · ${esc(t("adm.f22.receivables.def_period"))}</p>
<table>${tr(rec.period)}${rec.buckets.map((r) => tr(r)).join("")}${rec.stores.length > 1 ? rec.stores.map((r) => tr(r)).join("") : ""}${tr(rec.street)}${tr({ ...rec.collected, label: `${rec.collected.label}` })}${tr(rec.relationRow)}${rec.insurers.available ? rec.insurers.rows.map((r) => tr(r)).join("") + tr(rec.insurers.total) : ""}</table>
<p class="note"><b>${esc(relText)}</b> ${esc(t("adm.f22.notSubtracted"))}</p>${people}`;
  }

  // ── Por tienda / mes a mes ──
  const th = (k, first) => `<th class="h">${esc(t(first ? `adm.f22.col.${k}` : `adm.f22.col.${k}`))}</th>`;
  const byStore = view.stores
    ? `${head("neutral", S("stores"))}<table class="cols"><thead><tr>${th("store")}${th("inflows")}${th("tax")}${th("outflows")}${th("salaries")}${th("balance")}${th("receivable")}</tr></thead><tbody>${view.stores.map((s) => `<tr${anchor(`store.${s.id}`)}><td>${esc(s.name)} ${note(`store.${s.id}`)}</td><td class="a in">${esc(m(s.inflows_cents / 100))}</td><td class="a out">${esc(m(s.tax_cents / 100))}</td><td class="a out">${esc(m(s.outflows_cents / 100))}</td><td class="a">${esc(m(s.salaries_cents / 100))}</td><td class="a ${s.negative ? "out" : "in"}">${esc(s.balance_cents < 0 ? `−${m(Math.abs(s.balance_cents) / 100)}` : m(s.balance_cents / 100))}</td><td class="a rec">${s.receivable_cents === null ? "—" : esc(m(s.receivable_cents / 100))}</td></tr>`).join("")}<tr class="total"><td>${esc(t("adm.f22.total"))}</td><td class="a">${A(view.inflows.total)}</td><td class="a">${A(view.tax.total)}</td><td class="a">${A(view.outflows.total)}</td><td class="a">${esc(m((view.salaries?.total_cents ?? 0) / 100))}</td><td class="a">${A(bal)}</td><td class="a">${rec.available ? A(rec.period) : "—"}</td></tr></tbody></table>`
    : "";
  const byMonth = `${head("neutral", S("months"))}<table class="cols"><thead><tr>${th("month")}${th("sales")}${th("inflows")}${th("tax")}${th("outflows")}${th("balance")}</tr></thead><tbody>${view.months.map((x) => `<tr${anchor(`month.${x.month}`)}><td>${esc(x.month)} ${note(`month.${x.month}`)}</td><td class="a">${x.sales_count}</td><td class="a in">${esc(m(x.inflows_cents / 100))}</td><td class="a out">${esc(m(x.tax_cents / 100))}</td><td class="a out">${esc(m(x.outflows_cents / 100))}</td><td class="a ${x.negative ? "out" : "in"}">${esc(x.balance_cents < 0 ? `−${m(Math.abs(x.balance_cents) / 100)}` : m(x.balance_cents / 100))}</td></tr>`).join("")}<tr class="total"><td>${esc(t("adm.f22.total"))}</td><td class="a">${view.months.reduce((a, x) => a + (x.sales_count || 0), 0)}</td><td class="a">${A(view.inflows.total)}</td><td class="a">${A(view.tax.total)}</td><td class="a">${A(view.outflows.total)}</td><td class="a">${A(bal)}</td></tr></tbody></table>`;

  // ── Puente ──
  const bridge = `${head("neutral", S("bridge"), t("adm.f22.bridge.note"))}<table>${tr(view.bridge.start)}${view.bridge.steps.map((s) => tr(s)).join("")}${tr(view.bridge.end)}</table><p class="note">${esc(t("adm.f22.bridge.fiscal"))}: <b>${esc(m(view.bridge.fiscal.net_income_cents / 100))}</b> · ${esc(view.bridge.diff === 0 ? t("adm.f22.bridge.diffOk") : t("adm.f22.bridge.diffBad", { v: m(view.bridge.diff / 100) }))}</p>`;

  // ── Comprobaciones ──
  const ck = view.checks;
  const checks = `${head("neutral", S("checks"))}<p class="note"><b>${esc(ck.ok ? t("adm.f22.check.ok", { n: ck.count }) : t("adm.f22.check.bad", { n: ck.failed.length, total: ck.count }))}</b>${ck.warnings.length ? ` ${esc(t("adm.f22.check.warn", { n: ck.warnings.length }))}` : ""}</p>
<table class="chk"><tbody>${ck.list.filter((c) => !c.ok).concat(ck.list.filter((c) => c.ok)).map((c) => `<tr><td class="s ${c.ok ? "" : c.kind === "data" ? "wn" : "bad"}">${esc(c.ok ? t("adm.f22.check.good") : c.kind === "data" ? t("adm.f22.check.warnTag") : t("adm.f22.check.fail"))}</td><td>${esc(checkLabel(c, t))}</td><td class="a">${esc(m(c.actual_cents / 100))} / ${esc(m(c.expected_cents / 100))} / ${esc(m(c.diff_cents / 100))}</td></tr>`).join("")}</tbody></table>
<p class="note">${esc(t("adm.f22.check.cols"))}</p>`;

  // ── Anexo: cómo se calcula cada cifra ──
  const ids = Object.keys(N).sort((a, b) => N[a] - N[b]);
  const labelOf = (id) => {
    const f = [];
    f.push(...view.inflows.rows, view.inflows.total, view.tax.total, view.tax.taxable, view.tax.exempt, view.outflows.total, bal, bal.margin);
    view.outflows.groups.forEach((g) => { f.push(g.subtotal, ...g.rows); g.rows.forEach((r) => f.push(...(r.items || []))); });
    if (rec.available) f.push(rec.period, rec.street, rec.collected, rec.relationRow, ...rec.buckets, ...rec.stores, ...(rec.insurers.available ? [rec.insurers.total] : []));
    f.push(view.bridge.start, view.bridge.end, ...view.bridge.steps);
    const r = f.find((x) => x && x.id === id);
    if (r) return { label: r.label, text: r.cents === null ? "—" : amountText(r, m) };
    const s = (view.stores || []).find((x) => `store.${x.id}` === id);
    if (s) return { label: s.name, text: amountText({ sign: "=", cents: s.balance_cents }, m) };
    const mo = view.months.find((x) => `month.${x.month}` === id);
    if (mo) return { label: mo.month, text: amountText({ sign: "=", cents: mo.balance_cents }, m) };
    return { label: id, text: "" };
  };
  const annex = `<section class="annex">${head("neutral", S("annex"))}${ids.map((id) => {
    const e = explainOf(fv, id, tx);
    const l = labelOf(id);
    const ops = e.operands.length ? `<table>${e.operands.map((o) => `<tr><td>${esc(o.label)}</td><td class="a">${esc(o.value ?? "—")}</td></tr>`).join("")}</table>` : "";
    const where = e.ref ? ` ${esc(t("adm.f22.ex.open"))}: ${esc(t(`adm.f22.ex.tab.${e.ref.tab}`) === `adm.f22.ex.tab.${e.ref.tab}` ? e.ref.tab : t(`adm.f22.ex.tab.${e.ref.tab}`))}, ${esc(e.ref.from === e.ref.to ? e.ref.from : `${e.ref.from} → ${e.ref.to}`)}.` : "";
    return `<div class="an" id="n${N[id]}"><h4><span class="num">${N[id]}</span><span>${esc(l.label)}</span><span class="v">${esc(l.text)}</span></h4><p>${e.missing ? esc(t("adm.f22.ex.missing")) : e.sentence ? esc(e.sentence) : esc(t("adm.f22.ex.noSentence"))}${where}</p>${e.sentence && ops ? ops : !e.sentence && ops ? ops : ""} <a class="back" href="#r${N[id]}">↑ ${esc(l.label)}</a></div>`;
  }).join("")}</section>`;

  const footText = `${header.business} · ${header.scope} · ${header.period}\n${view.disclaimer}`;
  const html = `${top}${inflows}${tax}${outflows}${balance}${receivables}${byStore}${byMonth}${bridge}${checks}${annex}`;
  void range; void storeName;
  return { html, css: PRINT_CSS(t("adm.f22.print.page", { n: "{n}", total: "{total}" }), footText), title: `${t("adm.f22.print.title")} · ${header.period}` };
}
