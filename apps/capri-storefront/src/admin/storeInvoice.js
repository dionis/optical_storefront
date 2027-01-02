// ─────────────────────────────────────────────────────────────────────────────
// storeInvoice.js — la LÓGICA PURA del «Invoice de tienda» (F33). Sin React ni DOM: se prueba con `node --test`.
//
// De dónde sale cada cifra (nada se estima):
//   · ventas e importes: GET /admin/pos/sales (el mismo origen que «Ventas de tienda»): `list`, `discount`, `total`,
//     `paid`, `insurance`, `balance`, `status`, `created_at`, `number`, `customer_name` y la descripción de lo vendido.
//   · impuesto: `tax` de GET /admin/sales-analytics/sales; sin esa fila, total − (subtotal − descuento), la identidad
//     con la que el servidor calcula el descuento (lib/pos.ts: discount = list − (total − tax)).
//   · costo y ganancia: `waterfall.cogs` (o `cost`) y `profit` de GET /admin/sales-analytics/sales, las mismas de la
//     columna «Costo» y «Ganancia» de Ventas de tienda; `missing_cost` marca lo que no tiene costo cargado.
// Dinero SIEMPRE en centavos enteros. La versión sin costos no lleva ningún campo de costo, ganancia ni margen.
// ── Mapa del módulo (F33) ──
// Usa: periodStore.js (datesOf), ui/dates.js, ui/format.js, exportUtils.js (rowsToCsv)
// Lo usan: StoreInvoice.jsx, adminF33.test.mjs
// ─────────────────────────────────────────────────────────────────────────────
import { datesOf } from "./periodStore.js";
import { DEFAULT_STORE_TZ, isYmd, monthEndYmd, ymdIn } from "./ui/dates.js";
import { fmtDay, fmtMoney, fmtPct } from "./ui/format.js";
import { rowsToCsv } from "./exportUtils.js";

/** Máximo que entrega GET /admin/pos/sales y GET /admin/sales-analytics/sales en una llamada. */
export const PAGE_SIZE = 200;
const MAX_CALLS = 500;

export const INVOICE_PERIODS = ["lastMonth", "month", "range"];

/**
 * Desde/hasta del período, con el «hoy» de la tienda y la cuenta de meses de periodStore.js.
 * `range` devuelve lo escrito, o null si falta una fecha o están cruzadas.
 */
export function invoiceRange(kind, custom = {}, now = Date.now(), tz = DEFAULT_STORE_TZ) {
  if (kind === "range") {
    const { from, to } = custom;
    return isYmd(from) && isYmd(to) && from <= to ? { from, to } : null;
  }
  const [y, m, d] = ymdIn(now, tz).split("-").map(Number);
  return datesOf(kind, new Date(y, m - 1, d, 12));
}

/** INV-<código>-<AAAAMM> si el período es un mes entero; si no, INV-<código>-<desde>_<hasta>. */
export function invoiceNumber(code, { from, to }) {
  const full = from.endsWith("-01") && to === monthEndYmd(from);
  return `INV-${code}-${full ? from.slice(0, 7).replace("-", "") : `${from}_${to}`}`;
}

/**
 * TODAS las ventas del período. La ruta no pagina: entrega las más recientes (tope 200). Si llega llena, se vuelve a pedir
 * con `to` = el instante de la más antigua recibida (el servidor toma tal cual un valor con hora) y se quitan repetidas.
 * Si una vuelta llena no trae nada nuevo, falla: nunca un invoice incompleto.
 */
export async function fetchAllSales(fetcher, { store, from, to }) {
  const byId = new Map();
  let upTo = to;
  for (let i = 0; i < MAX_CALLS; i++) {
    const r = await fetcher("/admin/pos/sales", { store, from, to: upTo, limit: PAGE_SIZE });
    const page = r?.sales;
    if (!Array.isArray(page)) throw new Error("invoice_incomplete");
    let added = 0;
    for (const s of page) if (!byId.has(s.id)) { byId.set(s.id, s); added++; }
    if (page.length < PAGE_SIZE) return [...byId.values()];
    const oldest = Math.min(...page.map((s) => Date.parse(s.created_at)));
    if (!added || !Number.isFinite(oldest)) break;
    upTo = new Date(oldest + 1).toISOString(); // +1 ms: la fecha viaja recortada a milisegundos
  }
  throw new Error("invoice_incomplete");
}

/** Todas las páginas de la analítica del período (con anuladas). Devuelve { access, bySale: Map<sale_id, fila> }. */
export async function fetchAllEconomics(fetcher, { store, from, to }) {
  const bySale = new Map();
  let access = null;
  for (let page = 0; page < MAX_CALLS; page++) {
    const r = await fetcher("/admin/sales-analytics/sales", { stores: store, from, to, page, limit: PAGE_SIZE, voided: 1 });
    access = r?.access || access;
    for (const row of r?.sales || []) if (row.sale_id) bySale.set(row.sale_id, row);
    if (!r?.has_more) return { access, bySale };
  }
  throw new Error("invoice_incomplete");
}

const cents = (v) => Math.round((Number(v) || 0) * 100);
const isNumber = (v) => v !== null && v !== undefined && v !== "" && Number.isFinite(Number(v));

/** «montura · lentes · tratamientos» en una línea. La montura del cliente no lleva su descripción escrita a mano. */
export function itemsLine(s, lang, t) {
  const frame = s.own_frame ? t("adm.f33.ownFrame") : [s.frame_brand, s.frame_model, s.frame_color].filter(Boolean).join(" ");
  const lens = s.lens_summary ? s.lens_summary[lang === "en" ? "en" : "es"] || "" : "";
  // Otros artículos de la venta. La línea de una montura propia se llama «own_frame» y su descripción no va en `items`.
  const extra = String(s.items || "").split(" · ").filter((x) => x && x !== "own_frame" && x !== s.frame_model);
  return [frame, lens, ...extra].filter(Boolean).join(" · ") || "—";
}

const SUMS = ["subtotal", "discount", "tax", "total", "paid", "insurance", "balance"];

/**
 * El invoice ya sumado, en centavos.
 * @returns {{ rows, voided, totals, withCost, withPatient, checks }} Sin `withCost` no existe NINGUNA clave de costo;
 *   sin `withPatient` no existe el nombre.
 */
export function buildInvoice({ sales, econ, withCost = false, withPatient = false, lang = "es", t, tz = DEFAULT_STORE_TZ }) {
  const cost = withCost && econ?.access?.profit === true;
  const checks = { taxComputed: 0, taxAdjusted: 0 };
  const sorted = [...(sales || [])].sort((a, b) => String(a.created_at).localeCompare(String(b.created_at)) || String(a.number).localeCompare(String(b.number)));
  const rows = [];
  const voided = [];
  for (const s of sorted) {
    const e = econ?.bySale?.get(s.id);
    const total = cents(s.total);
    const discount = cents(s.discount);
    let subtotal = isNumber(s.list) ? cents(s.list) : total + discount;
    let tax = total - subtotal + discount;
    const isVoid = s.status === "voided";
    if (e && isNumber(e.tax)) {
      // Venta sin precio de lista guardado: manda el impuesto registrado y el subtotal se ajusta para que la fila cuadre.
      if (cents(e.tax) !== tax) { tax = cents(e.tax); subtotal = total - tax + discount; if (!isVoid) checks.taxAdjusted++; }
    } else if (!isVoid) checks.taxComputed++;
    const row = {
      number: s.number, date: ymdIn(s.created_at, tz), items: itemsLine(s, lang, t),
      subtotal, discount, tax, total, paid: cents(s.paid), insurance: cents(s.insurance), balance: cents(s.balance),
    };
    if (withPatient) row.patient = s.customer_name || "";
    if (isVoid) { voided.push(row); continue; }
    if (cost) {
      const raw = e ? (e.waterfall ? e.waterfall.cogs : e.cost) : null;
      const missing = Boolean(e?.missing_cost);
      // Sin costo: no hay cifra, o es 0 porque falta cargarlo. Incompleto: hay una parte y falta otra.
      const state = !isNumber(raw) || (missing && cents(raw) === 0) ? "none" : missing ? "partial" : "ok";
      row.costState = state;
      row.cost = state === "none" ? null : cents(raw);
      row.profit = state === "none" || !isNumber(e.profit) ? null : cents(e.profit);
    }
    rows.push(row);
  }
  const totals = { count: rows.length };
  for (const k of SUMS) totals[k] = rows.reduce((a, r) => a + r[k], 0);
  if (cost) {
    const costed = rows.filter((r) => r.profit !== null);
    totals.cost = rows.reduce((a, r) => a + (r.cost || 0), 0);
    totals.profit = costed.length ? costed.reduce((a, r) => a + r.profit, 0) : null;
    const base = costed.reduce((a, r) => a + r.total, 0);
    // Margen como el pie de Ventas de tienda: ganancia ÷ total (solo las ventas con costo).
    totals.margin = totals.profit !== null && base > 0 ? Math.round((totals.profit / base) * 1000) / 10 : null;
    totals.noCost = rows.filter((r) => r.profit === null).length;
    totals.noCostTotal = rows.filter((r) => r.profit === null).reduce((a, r) => a + r.total, 0);
    totals.partialCost = rows.filter((r) => r.costState === "partial").length;
  }
  return { rows, voided, totals, withCost: cost, withPatient: Boolean(withPatient), checks };
}

// ── Columnas (las mismas para el papel, Excel y CSV) ──────────────────────────

/** `money` = la celda es un importe en centavos. */
export function invoiceColumns(model, t, { voided = false } = {}) {
  return [
    { key: "number", header: t("adm.f33.col.number"), width: 14 },
    { key: "date", header: t("adm.f33.col.date"), width: 12, date: true },
    ...(model.withPatient ? [{ key: "patient", header: t("adm.f33.col.patient"), width: 24 }] : []),
    { key: "items", header: t("adm.f33.col.items"), width: 48 },
    { key: "subtotal", header: t("adm.f33.col.subtotal"), money: true },
    { key: "discount", header: t("adm.f33.col.discount"), money: true },
    { key: "tax", header: t("adm.f33.col.tax"), money: true },
    { key: "total", header: t("adm.f33.col.total"), money: true },
    { key: "paid", header: t("adm.f33.col.paid"), money: true },
    { key: "balance", header: t("adm.f33.col.balance"), money: true },
    ...(model.withCost && !voided ? [{ key: "cost", header: t("adm.f33.col.cost"), money: true }, { key: "profit", header: t("adm.f33.col.profit"), money: true }] : []),
  ];
}

/** El pie: pares { key, label, value (centavos | número), type }. */
export function summaryLines(model, t) {
  const x = model.totals;
  const line = (key, value, type = "money") => ({ key, label: t(`adm.f33.sum.${key}`), value, type });
  return [
    line("count", x.count, "int"), line("subtotal", x.subtotal), line("discount", x.discount), line("tax", x.tax), line("total", x.total), line("paid", x.paid),
    ...(x.insurance ? [line("insurance", x.insurance)] : []),
    line("balance", x.balance),
    ...(model.withCost ? [line("cost", x.cost), line("profit", x.profit), line("margin", x.margin, "pct")] : []),
  ];
}

/** Avisos que van impresos al pie. */
export function footNotes(model, t, lang) {
  const x = model.totals;
  const m = (v) => fmtMoney(v / 100, { lang });
  return [
    t("adm.f33.note.asOf"),
    ...(model.withCost ? [t("adm.f33.note.profit")] : []),
    ...(model.withCost && x.noCost ? [t("adm.f33.note.noCost", { n: x.noCost, v: m(x.noCostTotal) })] : []),
    ...(model.withCost && x.partialCost ? [t("adm.f33.note.partialCost", { n: x.partialCost })] : []),
  ];
}

// ── Papel ─────────────────────────────────────────────────────────────────────

const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

function cellText(c, r, t, lang) {
  if (c.key === "cost" && r.costState === "none") return t("adm.f33.noCost");
  if (c.money) {
    if (r[c.key] === null || r[c.key] === undefined) return "—";
    const text = fmtMoney(r[c.key] / 100, { lang });
    return c.key === "cost" && r.costState === "partial" ? `${text} *` : text;
  }
  if (c.date) return fmtDay(r[c.key], { lang });
  return r[c.key] || "—";
}

const td = (c, text, tag = "td", extra = "") => `<${tag} class="${c.money ? "r" : `k-${c.key}`}${extra}">${esc(text)}</${tag}>`;

function tableHtml(cols, rows, { t, lang, totals = null, cls = "" }) {
  const head = `<thead><tr>${cols.map((c) => td(c, c.header, "th")).join("")}</tr></thead>`;
  const body = rows.map((r) => `<tr>${cols.map((c) => td(c, cellText(c, r, t, lang), "td", c.key === "cost" && r.costState === "none" ? " nc" : "")).join("")}</tr>`).join("");
  // Los totales van en su propio tbody y no en <tfoot>: un tfoot se repetiría en cada página.
  let foot = "";
  if (totals) {
    const first = cols.findIndex((c) => c.money);
    foot = `<tbody class="inv-total"><tr><td colspan="${first}">${esc(t("adm.f33.totals"))} (${totals.count})</td>${cols.slice(first).map((c) => td(c, totals[c.key] === null || totals[c.key] === undefined ? "—" : fmtMoney(totals[c.key] / 100, { lang }))).join("")}</tr></tbody>`;
  }
  return `<table class="inv-table ${cls}">${head}<tbody>${body}</tbody>${foot}</table>`;
}

/** El cuerpo del documento (debajo del membrete). */
export function invoiceBodyHtml(model, { t, lang }) {
  const main = model.rows.length
    ? tableHtml(invoiceColumns(model, t), model.rows, { t, lang, totals: model.totals, cls: "inv-main" })
    : `<p class="inv-empty">${esc(t("adm.f33.empty"))}</p>`;
  const value = (l) => (l.value === null || l.value === undefined ? "—" : l.type === "money" ? fmtMoney(l.value / 100, { lang }) : l.type === "pct" ? fmtPct(l.value) : String(l.value));
  const summary = `<dl class="inv-sum">${summaryLines(model, t).map((l) => `<div data-k="${l.key}"><dt>${esc(l.label)}</dt><dd>${esc(value(l))}</dd></div>`).join("")}</dl>`;
  const notes = `<ul class="inv-notes">${footNotes(model, t, lang).map((n) => `<li>${esc(n)}</li>`).join("")}</ul>`;
  const voided = model.voided.length
    ? `<section class="inv-void"><h3>${esc(t("adm.f33.voided"))}</h3>${tableHtml(invoiceColumns(model, t, { voided: true }), model.voided, { t, lang })}</section>`
    : "";
  return `${main}${summary}${notes}${voided}`;
}

/** Carta vertical con márgenes de 12 mm; legible en blanco y negro. `paper` = PRINT_PAPER de SaleDocuments.jsx. */
export function invoiceCss(paper, pageLabel) {
  const content = String(pageLabel || "").split(/(\{n\}|\{total\})/).filter(Boolean)
    .map((p) => (p === "{n}" ? "counter(page)" : p === "{total}" ? "counter(pages)" : `"${p.replace(/["\\]/g, "\\$&")}"`)).join(" ");
  return `@page{size:${paper} portrait;margin:12mm;@bottom-right{content:${content || '""'};font:7.5pt Arial,Helvetica,sans-serif;color:#374151}}
.inv-table{width:100%;border-collapse:collapse;margin:8pt 0 0;font-size:7.4pt;line-height:1.25}
.inv-table thead{display:table-header-group}
.inv-table tr{break-inside:avoid;page-break-inside:avoid}
.inv-table th,.inv-table td{padding:2.4pt 2.2pt;border-bottom:.5pt solid #9CA3AF;text-align:left;vertical-align:top}
.inv-table th{font-size:6.6pt;text-transform:uppercase;color:#111827;border-bottom:1.2pt solid #111827;vertical-align:bottom}
.inv-table .r{text-align:right;white-space:nowrap}
.inv-table th.r{white-space:normal}
.inv-table td.r.nc{white-space:normal}
.inv-table .k-number,.inv-table .k-date{white-space:nowrap}
.inv-table .k-items,.inv-table .k-patient{overflow-wrap:anywhere}
.inv-table th.k-items{width:24%}
.inv-total td{font-weight:800;border-top:1.4pt solid #111827;border-bottom:1.4pt solid #111827}
.inv-sum{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:1pt 18pt;margin:9pt 0 0;padding:6pt 8pt;border:1.2pt solid #111827;break-inside:avoid;font-size:8.6pt}
.inv-sum div{display:flex;justify-content:space-between;gap:8pt;border-bottom:.4pt solid #D1D5DB}
.inv-sum dt{margin:0}.inv-sum dd{margin:0;font-weight:800;white-space:nowrap}
.inv-notes{margin:5pt 0 0;padding:0 0 0 11pt;font-size:7.4pt;color:#374151}
.inv-void{margin:12pt 0 0}.inv-void h3{margin:0;font-size:9pt;text-transform:uppercase;break-after:avoid}
.inv-void .inv-table{margin-top:3pt;color:#4B5563}
.inv-empty{margin:10pt 0;font-size:9pt}`;
}

// ── Excel y CSV ───────────────────────────────────────────────────────────────

/** Un texto que empieza como fórmula se escribe como texto en la hoja de cálculo. */
const safe = (v) => (typeof v === "string" && /^[=+\-@\t\r]/.test(v) ? `'${v}` : v);

function sheetCols(model, t, voided = false) {
  const cols = invoiceColumns(model, t, { voided }).map((c) => ({
    header: c.header, key: c.key, width: c.width || 13, type: c.money ? "money" : "text",
    get: (r) => {
      if (c.key === "cost" && r.costState === "none") return t("adm.f33.noCost");
      if (c.money) return r[c.key] === null || r[c.key] === undefined ? "" : r[c.key] / 100;
      return safe(r[c.key] ?? "");
    },
  }));
  if (model.withCost && !voided) cols.push({ header: t("adm.f33.col.note"), key: "costState", width: 20, type: "text", get: (r) => (r.costState === "partial" ? t("adm.f33.partialCost") : "") });
  return cols;
}

const totalsValues = (model, t) => Object.fromEntries(invoiceColumns(model, t).filter((c) => c.money && isNumber(model.totals[c.key])).map((c) => [c.key, model.totals[c.key] / 100]));

const summaryValue = (l) => (l.value === null || l.value === undefined ? "" : l.type === "money" ? l.value / 100 : l.value);

/** `head` = pares [etiqueta, valor] del encabezado (tienda, período, número, emisión). */
export function invoiceSheets(model, head, t, lang) {
  const info = [
    ...head.map(([label, value]) => ({ label, value: safe(value) })),
    ...summaryLines(model, t).map((l) => ({ label: l.label, value: summaryValue(l), money: l.type === "money" })),
    ...footNotes(model, t, lang).map((n) => ({ label: t("adm.f33.col.note"), value: n })),
  ];
  // Los importes van como número con dos decimales; el tipo es por columna, así que cada clase va en la suya.
  const infoCols = [
    { header: t("adm.f33.col.item"), key: "label", width: 28 },
    { header: t("adm.f33.col.amount"), key: "amount", type: "money", width: 16, get: (r) => (r.money ? r.value : "") },
    { header: t("adm.f33.col.value"), key: "value", width: 40, get: (r) => (r.money ? "" : String(r.value)) },
  ];
  return [
    { name: "Invoice", cols: sheetCols(model, t), rows: model.rows, totals: totalsValues(model, t), totalsLabel: t("adm.f33.totals") },
    { name: t("adm.f33.sheet.summary"), cols: infoCols, rows: info },
    ...(model.voided.length ? [{ name: t("adm.f33.sheet.voided"), cols: sheetCols(model, t, true), rows: model.voided }] : []),
  ];
}

export function invoiceCsv(model, head, t, lang) {
  const block = (cols, rows) => rowsToCsv(cols, rows).replace(/^﻿/, "");
  const tableCols = (cols) => cols.map((c) => [c.header, c.get]);
  const main = sheetCols(model, t);
  const values = totalsValues(model, t);
  const totalRow = main.map((c, i) => (i === 0 ? t("adm.f33.totals") : values[c.key] ?? ""));
  const parts = [
    block([["Invoice", (r) => r[0]], ["", (r) => safe(r[1])]], head),
    block(tableCols(main), model.rows) + "\n" + block(totalRow.map((v) => [v, () => ""]), []),
    block([[t("adm.f33.col.item"), (r) => r.label], [t("adm.f33.col.value"), (r) => summaryValue(r)]], summaryLines(model, t)),
    block([[t("adm.f33.col.note"), (r) => r]], footNotes(model, t, lang)),
    ...(model.voided.length ? [block([[t("adm.f33.voided"), () => ""]], []) + "\n" + block(tableCols(sheetCols(model, t, true)), model.voided)] : []),
  ];
  return "﻿" + parts.join("\n\n");
}
