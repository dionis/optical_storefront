// Dónde se usa: StoreMonthStatement.jsx (CSV e impresión). Convierte el documento que manda el servidor
// (GET /admin/store-costs/statement) en filas planas y en el HTML de la hoja carta. No calcula ninguna
// cifra contable: solo ordena, rotula y da formato lo que el servidor ya trae.
// ── Mapa del módulo (FD · 6-dic-2026) ──
// Usa: ui/format.js
// Lo usan: StoreAccounts.jsx, StoreMonthStatement.jsx
import { fmtPct, tPlural } from "./ui/format.js";

/**
 * Tipos de costo de lo vendido del estado mensual: armazón, lente, fotocromático, antirreflejo, laboratorio,
 * por venta, otros.
 */
export const COST_TYPES = ["frame", "lens", "photo", "ar", "lab", "per_sale", "other"];
const esc = (v) => String(v ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));

/** Etiqueta de un renglón de gasto variable: claves fijas del servidor, o el nombre de la regla tal cual. */
export const variableLabel = (line, t) => {
  const k = `adm.sms.var.${line.key}`;
  const s = t(k);
  return s !== k ? s : line.label;
};
/** Texto traducido de una categoría de gasto; si no hay traducción, la clave tal cual. */
export const categoryLabel = (c, t) => { const k = `adm.sms.cat.${c}`; const s = t(k); return s !== k ? s : c; };
/** Nombre de una partida o «sin descripción». */
export const itemName = (it, t) => it.description || t("adm.sms.noDesc");

/** Importe contable: negativo entre paréntesis. */
export const acc = (v, m) => (v === null || v === undefined ? "—" : Number(v) < 0 ? `(${m(Math.abs(Number(v)))})` : m(Number(v)));
/** UN solo formato de porcentaje en el panel (ui/format.js): «68.7%», sin espacio. */
export const pctText = (v) => fmtPct(v);
/** Fecha larga legible de un día ISO en el idioma activo, o «—». */
export const dayText = (iso, lang) => {
  if (!iso || !/^\d{4}-\d{2}-\d{2}/.test(iso)) return "—";
  const d = new Date(Number(iso.slice(0, 4)), Number(iso.slice(5, 7)) - 1, Number(iso.slice(8, 10)));
  return d.toLocaleDateString(lang === "en" ? "en-US" : "es-US", { month: "short", day: "numeric", year: "numeric" });
};
/** Fecha corta de un día ISO en el idioma activo, o vacío. */
export const shortDay = (iso, lang) => {
  if (!iso || !/^\d{4}-\d{2}-\d{2}/.test(iso)) return "";
  const d = new Date(Number(iso.slice(0, 4)), Number(iso.slice(5, 7)) - 1, Number(iso.slice(8, 10)));
  return d.toLocaleDateString(lang === "en" ? "en-US" : "es-US", { month: "short", day: "numeric" });
};
/** Nombre del mes de un «YYYY-MM» en el idioma activo. */
export const monthLabel = (ym, lang) => {
  if (!/^\d{4}-\d{2}$/.test(ym || "")) return ym || "";
  const s = new Date(Number(ym.slice(0, 4)), Number(ym.slice(5, 7)) - 1, 1).toLocaleDateString(lang === "en" ? "en-US" : "es-US", { month: "long", year: "numeric" });
  return s.charAt(0).toUpperCase() + s.slice(1);
};

/** Nombre del alcance: la tienda, o «Consolidado» (toda la cadena). */
export const scopeName = (d, t) => (d.meta.scope?.consolidated ? t("adm.sms.consolidated") : `${d.meta.store.code} · ${d.meta.store.name}`);
/** Período del documento: «Noviembre de 2026» o «Septiembre de 2026 – Noviembre de 2026». */
export const periodText = (d, lang) => {
  const sc = d.meta.scope;
  return !sc || sc.from === sc.to ? monthLabel(d.meta.month, lang) : `${monthLabel(sc.from, lang)} – ${monthLabel(sc.to, lang)}`;
};

/** Frecuencia + importe original: «Anual $1,956.00». */
export const originalText = (it, t, m) => t("adm.sms.freqAmount", { f: t(`adm.sms.freq.${it.frequency}`), a: m(it.original_amount) });

/** Filas del bloque 1 (estado de resultados) en el orden del papel. `kind`: section | line | item | group | sub | total | key. */
export function resultRows(d, t, m) {
  const rows = [];
  const A = (kind, label, a, extra = {}) => rows.push({ kind, label, a, ...extra });
  const line = (kind, label, x, extra = {}) => A(kind, label, x.amount, { pct: x.pct, prev: x.prev, variation: x.variation, ...extra });
  A("section", t("adm.sms.sec.income"));
  line("line", t("adm.sms.r.gross"), d.income.gross);
  line("line", t("adm.sms.r.tax"), d.income.sales_tax);
  line("sub", t("adm.sms.r.net"), d.income.net, { note: tPlural(t, "adm.sms.r.netNote", d.income.sales_count.value, { t: d.income.avg_ticket.value === null ? "—" : m(d.income.avg_ticket.value) }) });
  A("section", t("adm.sms.sec.cogs"));
  for (const l of d.cogs.lines) line("line", t(`adm.sms.type.${l.type}`), l, { share: l.share_pct, note: l.units ? t("adm.sms.units", { n: l.units, a: l.avg_cost === null ? "—" : m(l.avg_cost) }) : "", type: l.type });
  if (d.cogs.manual_adjustment) line("line", t("adm.sms.r.manualAdj"), d.cogs.manual_adjustment);
  line("sub", t("adm.sms.r.cogsTotal"), d.cogs.total, { cogs: true });
  line("sub", t("adm.sms.r.grossProfit"), d.gross_profit);
  A("section", t("adm.sms.sec.variable"));
  for (const l of d.variable.lines) {
    if (!l.amount && !l.prev) continue;
    line("line", variableLabel(l, t), l);
    for (const it of l.items || []) A("item", `${itemName(it, t)}${it.vendor ? ` · ${it.vendor}` : ""}`, it.amount);
  }
  line("sub", t("adm.sms.r.variableTotal"), d.variable.total);
  line("sub", t("adm.sms.r.contribution"), d.contribution);
  A("section", t("adm.sms.sec.fixed"));
  for (const g of d.fixed.groups) {
    line("group", categoryLabel(g.category, t), g.subtotal, { key: g.category });
    for (const it of g.items) {
      const bits = [originalText(it, t, m)];
      if (it.period) bits.push(t("adm.sms.monthNofN", it.period));
      if (it.shared) bits.push(it.shared.share_pct == null ? t("adm.sms.sharedAll") : t("adm.sms.sharedPart", { p: pctText(it.shared.share_pct), a: m(it.shared.item_month_total) }));
      line("item", `${itemName(it, t)}${it.vendor ? ` · ${it.vendor}` : ""}`, it, { note: bits.join(" · "), group: g.category });
    }
  }
  line("total", t("adm.sms.r.fixedTotal"), d.fixed.total);
  line("key", t("adm.sms.r.result"), d.result);
  line("key", t("adm.sms.r.totalCost"), d.total_cost, { note: t("adm.sms.r.totalCostParts", { a: m(d.cogs.total.amount), b: m(d.variable.total.amount), c: m(d.fixed.total.amount) }) });
  return rows;
}

/** CSV plano del documento: una fila por línea de cada bloque (separador de bloque = fila de sección). */
export function csvOf(d, t, m, lang) {
  const out = [[t("adm.sms.exp.title"), scopeName(d, t), periodText(d, lang), d.meta.generated_local]];
  out.push([]);
  out.push([t("adm.sms.b1.title")]);
  out.push([t("adm.sms.col.concept"), t("adm.sms.col.amount"), t("adm.sms.col.pct"), t("adm.sms.col.prev"), t("adm.sms.col.var"), ""]);
  for (const r of resultRows(d, t, m)) out.push([r.label, r.a ?? "", r.pct ?? "", r.prev ?? "", r.variation ?? "", r.note || ""]);
  out.push([]);
  out.push([t("adm.sms.b2.title")]);
  out.push([t("adm.sms.col.concept"), t("adm.sms.pay.when"), t("adm.sms.col.amount"), t("adm.sms.pay.accrued", { a: "" }).trim(), t("adm.sms.pay.diff", { d: "" }).trim(), ""]);
  for (const r of d.payments.items) out.push([`${itemName(r, t)}${r.vendor ? ` · ${r.vendor}` : ""}`, r.dates.join(" "), r.to_pay, r.accrued, r.difference, t(`adm.sms.freq.${r.frequency}`)]);
  out.push([t("adm.sms.pay.total"), "", d.payments.total_to_pay, d.payments.accrued_items, d.payments.difference, ""]);
  out.push([]);
  out.push([t("adm.sms.b3.title")]);
  out.push([t("adm.sms.col.concept"), t("adm.sms.s.total"), t("adm.sms.s.installment"), t("adm.sms.s.accrued"), t("adm.sms.s.balance"), t("adm.sms.s.next")]);
  for (const s of d.schedule) out.push([`${itemName(s, t)} (${t(`adm.sms.freq.${s.frequency}`)}${s.position ? `, ${t("adm.sms.monthNofN", s.position)}` : ""})`, s.total, s.installment, s.accrued_to_date ?? "", s.balance ?? "", s.next_payment || ""]);
  out.push([]);
  out.push([d.ok_reconciles ? t("adm.sms.recon.ok") : t("adm.sms.recon.bad", { n: d.reconciliation.differences.length })]);
  return out;
}

/** Hoja carta (una tienda por documento), con cabecera, pie y numeración de páginas. */
export function printDoc(d, { t, m, lang, brand }) {
  const rows = resultRows(d, t, m);
  const num = (v) => esc(acc(v, m));
  const tr = (r) => {
    const cls = `k-${r.kind}`;
    if (r.kind === "section") return `<tr class="${cls}"><th colspan="5">${esc(r.label)}</th></tr>`;
    const v = r.variation === undefined || r.variation === null ? "" : `${r.variation > 0 ? "+" : r.variation < 0 ? "−" : ""}${esc(m(Math.abs(r.variation)))}`;
    return `<tr class="${cls}"><td>${esc(r.label)}${r.note ? `<small>${esc(r.note)}</small>` : ""}</td><td class="n">${num(r.a)}</td><td class="n">${r.kind === "item" ? "" : esc(pctText(r.pct))}</td><td class="n">${r.kind === "item" || r.prev === undefined ? "" : num(r.prev)}</td><td class="n">${v}</td></tr>`;
  };
  const pay = d.payments.items.map((r) => `<tr><td>${esc(r.dates[0] ? dayText(r.dates[0], lang) : t("adm.sms.pay.during"))}</td><td>${esc(itemName(r, t))}${r.vendor ? `<small>${esc(r.vendor)}</small>` : ""}</td><td>${esc(t(`adm.sms.freq.${r.frequency}`))}</td><td class="n">${num(r.to_pay)}</td><td class="n">${num(r.accrued)}</td><td class="n">${num(r.difference)}</td></tr>`).join("");
  const sch = d.schedule.map((s) => `<tr><td>${esc(itemName(s, t))}<small>${esc(t(`adm.sms.freq.${s.frequency}`))}${s.position ? ` · ${esc(t("adm.sms.monthNofN", s.position))}` : ""}</small></td><td class="n">${num(s.total)}</td><td class="n">${num(s.installment)}</td><td class="n">${s.accrued_to_date === null ? "—" : num(s.accrued_to_date)}</td><td class="n">${s.balance === null ? "—" : num(s.balance)}</td><td>${esc(dayText(s.next_payment, lang))}</td></tr>`).join("");
  const notes = d.notes.map((n) => `<li>${esc(n.text)}</li>`).join("");
  const css = `
  @page { size: letter; margin: 18mm 14mm 18mm; @top-left { content: "${esc(brand)} — ${esc(d.meta.scope?.consolidated ? t("adm.sms.consolidated") : d.meta.store.code)} · ${esc(periodText(d, lang))}"; font: 8pt Inter, Arial, sans-serif; color: #5b6472; } @bottom-left { content: "${esc(t("adm.sms.exp.prepared"))}"; font: 7pt Inter, Arial, sans-serif; color: #5b6472; } @bottom-right { content: "${esc(t("adm.sms.exp.page"))} " counter(page) " ${esc(t("adm.sms.exp.of"))} " counter(pages); font: 8pt Inter, Arial, sans-serif; color: #5b6472; } }
  * { box-sizing: border-box; } body { margin: 0; font: 9.5pt/1.35 Inter, Arial, sans-serif; color: #17191f; }
  h1 { font: 700 17pt Georgia, serif; margin: 0 0 1mm; } h2 { font: 700 11pt Inter, Arial, sans-serif; margin: 6mm 0 1.5mm; padding-bottom: 1mm; border-bottom: 1.5pt solid #17191f; break-after: avoid; }
  .meta { color: #5b6472; font-size: 8.5pt; margin: 0 0 3mm; } .meta b { color: #17191f; }
  table { width: 100%; border-collapse: collapse; } th, td { padding: 1.1mm 1.5mm; vertical-align: top; text-align: left; border-bottom: .4pt solid #cfd3da; } thead th { font-size: 8pt; border-bottom: 1pt solid #17191f; color: #5b6472; }
  td.n, thead th.n { text-align: right; font-variant-numeric: tabular-nums; white-space: nowrap; } small { display: block; color: #5b6472; font-size: 7.5pt; }
  tr { break-inside: avoid; } .k-section th { padding-top: 3mm; font-size: 8.5pt; color: #5b6472; border-bottom: .8pt solid #17191f; }
  .k-item td { color: #3b4350; padding-left: 5mm; font-size: 8.5pt; } .k-group td { font-weight: 600; background: #f3f4f6; }
  .k-sub td { font-weight: 700; border-top: 1pt solid #17191f; } .k-total td { font-weight: 700; border-top: 1pt solid #17191f; border-bottom: 2.5pt double #17191f; }
  .k-key td { font-weight: 800; font-size: 10.5pt; background: #eef0f3; border-top: 1pt solid #17191f; border-bottom: 2.5pt double #17191f; }
  .sum td { font-weight: 700; } ul { margin: 1mm 0; padding-left: 5mm; font-size: 8.5pt; } .ok { font-weight: 700; margin-top: 3mm; }`;
  const cards = [["adm.sms.card.net", d.income.net.amount], ["adm.sms.card.cogs", d.cogs.total.amount], ["adm.sms.card.gross", d.gross_profit.amount], ["adm.sms.card.variable", d.variable.total.amount], ["adm.sms.card.fixed", d.fixed.total.amount], ["adm.sms.card.total", d.total_cost.amount], ["adm.sms.card.result", d.result.amount], ["adm.sms.card.pay", d.payments.total_to_pay]];
  const head = (k, cls = "") => `<th class="${cls}">${esc(t(k))}</th>`;
  const html = `<h1>${esc(brand)}</h1><p class="meta"><b>${esc(t("adm.sms.exp.title"))}</b> · ${esc(scopeName(d, t))} · ${esc(periodText(d, lang))} · ${esc(t("adm.sms.issued"))} ${esc(d.meta.generated_local)} (${esc(d.meta.timezone)}) · ${esc(d.meta.currency)}</p>
  <table><tbody>${[0, 4].map((i) => `<tr>${cards.slice(i, i + 4).map(([k, v]) => `<td><small>${esc(t(k))}</small><b>${num(v)}</b></td>`).join("")}</tr>`).join("")}</tbody></table>
  <h2>${esc(t("adm.sms.b1.title"))}</h2><table><thead><tr>${head("adm.sms.col.concept")}${head("adm.sms.col.amount", "n")}${head("adm.sms.col.pct", "n")}${head("adm.sms.col.prev", "n")}${head("adm.sms.col.var", "n")}</tr></thead><tbody>${rows.map(tr).join("")}</tbody></table>
  <h2>${esc(t("adm.sms.b2.title"))}</h2><table><thead><tr>${head("adm.sms.pay.when")}${head("adm.sms.col.concept")}<th></th>${head("adm.sms.col.amount", "n")}<th class="n">${esc(t("adm.sms.pay.accrued", { a: "" }).trim())}</th><th class="n">${esc(t("adm.sms.pay.diff", { d: "" }).trim())}</th></tr></thead><tbody>${pay || `<tr><td colspan="6">${esc(t("adm.sms.pay.none"))}</td></tr>`}<tr class="sum k-total"><td colspan="3">${esc(t("adm.sms.pay.total"))}</td><td class="n">${num(d.payments.total_to_pay)}</td><td class="n">${num(d.payments.accrued_items)}</td><td class="n">${num(d.payments.difference)}</td></tr></tbody></table>
  <p class="meta">${esc(t("adm.sms.pay.recon", { a: m(d.payments.reconciliation.accrued_items), b: m(d.payments.reconciliation.paid), c: acc(d.payments.reconciliation.difference, m) }))}<br>${esc(t("adm.sms.pay.unavailable"))}</p>
  <h2>${esc(t("adm.sms.b3.title"))}</h2><table><thead><tr>${head("adm.sms.col.concept")}${head("adm.sms.s.total", "n")}${head("adm.sms.s.installment", "n")}${head("adm.sms.s.accrued", "n")}${head("adm.sms.s.balance", "n")}${head("adm.sms.s.next")}</tr></thead><tbody>${sch || `<tr><td colspan="6">${esc(t("adm.sms.s.empty"))}</td></tr>`}</tbody></table>
  <h2>${esc(t("adm.sms.notes"))}</h2><ul>${notes}</ul><p class="ok">${esc(d.ok_reconciles ? t("adm.sms.recon.ok") : t("adm.sms.recon.bad", { n: d.reconciliation.differences.length }))}</p>`;
  return { html, css };
}

/**
 * F13b · Las partes que SUMAN cada tarjeta de cifras del estado mensual (para su ventana de detalle). Salen del mismo documento
 * del servidor que pinta el estado de resultados de abajo, así que cuadran al centavo por construcción; la ventana lo comprueba
 * igual (`exactly`) y, si algún día no cuadrara, dice «sin desglose» en lugar de pintar una lista aproximada.
 * Pura. `kind`: net | cogs | gross | variable | fixed | total | result | pay.
 * @returns {{ raw: number, lines: Array<{ id: string, label: string, note?: string, amount: number }> }}
 */
export function cardLines(d, kind, t, m = (v) => `$${(Number(v) || 0).toFixed(2)}`) {
  const n = (v) => Number(v) || 0;
  const L = (id, label, amount, note) => ({ id, label, amount: n(amount), ...(note ? { note } : {}) });
  const cogs = n(d.cogs.total.amount), variable = n(d.variable.total.amount), fixed = n(d.fixed.total.amount), net = n(d.income.net.amount);
  switch (kind) {
    case "net": return { raw: net, lines: [L("gross", t("adm.sms.r.gross"), d.income.gross.amount), L("tax", t("adm.sms.r.tax"), -n(d.income.sales_tax.amount))] };
    case "cogs": return {
      raw: cogs,
      lines: [
        ...d.cogs.lines.map((l) => L(l.type, t(`adm.sms.type.${l.type}`), l.amount, l.units ? t("adm.sms.units", { n: l.units, a: l.avg_cost === null ? "—" : m(l.avg_cost) }) : "")),
        ...(d.cogs.manual_adjustment ? [L("manual", t("adm.sms.r.manualAdj"), d.cogs.manual_adjustment.amount)] : []),
      ],
    };
    case "gross": return { raw: n(d.gross_profit.amount), lines: [L("net", t("adm.sms.r.net"), net), L("cogs", t("adm.sms.r.cogsTotal"), -cogs)] };
    case "variable": return { raw: variable, lines: d.variable.lines.filter((l) => n(l.amount) !== 0).map((l) => L(l.key, variableLabel(l, t), l.amount)) };
    case "fixed": return { raw: fixed, lines: d.fixed.groups.map((g) => L(g.category, categoryLabel(g.category, t), g.subtotal.amount)) };
    case "total": return { raw: n(d.total_cost.amount), lines: [L("cogs", t("adm.sms.r.cogsTotal"), cogs), L("variable", t("adm.sms.r.variableTotal"), variable), L("fixed", t("adm.sms.r.fixedTotal"), fixed)] };
    case "result": return { raw: n(d.result.amount), lines: [L("net", t("adm.sms.r.net"), net), L("cogs", t("adm.sms.r.cogsTotal"), -cogs), L("variable", t("adm.sms.r.variableTotal"), -variable), L("fixed", t("adm.sms.r.fixedTotal"), -fixed)] };
    case "pay": return { raw: n(d.payments.total_to_pay), lines: d.payments.items.filter((r) => n(r.to_pay) > 0).map((r) => L(r.item_id, itemName(r, t), r.to_pay, r.vendor || categoryLabel(r.category, t))) };
    default: return { raw: 0, lines: [] };
  }
}
