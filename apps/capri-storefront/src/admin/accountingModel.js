// ─────────────────────────────────────────────────────────────────────────────
// accountingModel.js — el modelo PURO de «Contabilidad a la vista» (F21 · Parte P).
//
// Para qué sirve: la tira de indicadores de «Reglas y comisiones», la ventana de contabilidad (PnlBreakdown.jsx), el estado completo que se
// imprime, los acordeones y las ayudas con cifras reales leen TODOS la misma cuenta: la CASCADA que manda el servidor (`waterfall`,
// lib/finance-waterfall.ts). Este archivo concentra lo que se puede probar sin React (`accountingModel.test.mjs`):
//   · periodo      meses «YYYY-MM», atajos (este mes, mes pasado, trimestre, año en curso, últimos 12), validación y consulta;
//   · tira         las tarjetas de la tira, SOLO de la cascada (`stripCards`) y la línea de cuenta bajo ella (`accountLine`);
//   · pestañas     las filas de cada pestaña de la ventana y del «Estado completo» (`buildTab`), cada una cerrando en su cifra;
//   · ayudas       el ejemplo con las cifras reales de cada indicador (`helpExample`);
//   · acordeones   «Configurado» frente a «Cargado en <período>» (`accordionView`).
//
// REGLA DE ORO (SPEC-F21): una sola cuenta. Aquí NO se calcula contabilidad: se ordenan las partes que mandó el servidor, se da formato y se
// COMPRUEBA que las filas suman su línea de la cascada, al centavo. Si no suman, la diferencia sale como una fila de «ajuste» con su
// explicación (nunca se esconde). Las únicas sumas son las de comprobar lo que se ve (subtotales de las filas listadas, centavos enteros).
// Sin cifra ⇒ «—» (null), jamás una cifra inventada.
//
// Cuándo usarlo: PnlBreakdown.jsx, RulesView.jsx, finance/Accordion.jsx, pricing/CostsSection.jsx y AccountingGuide.jsx.
// ─────────────────────────────────────────────────────────────────────────────
// ── Mapa del módulo (F21) ──
// Usa: finance/model.js (renglones fiscales), pnlBreakdownModel.js (cents)
// Lo usan: PnlBreakdown.jsx, PnlStatement.jsx, PnlPeriodPicker.jsx, pricing/RulesView.jsx, pricing/CostsSection.jsx, AccountingGuide.jsx
import { SCHEDULE_C, taxOf } from "./finance/model.js";
import { cents } from "./pnlBreakdownModel.js";

export { cents };
/** Centavos enteros → dólares. */
export const dollars = (c) => c / 100;
/** Σ de dólares en centavos enteros (sin errores de coma flotante). */
export const sumCents = (list) => list.reduce((a, v) => a + cents(v), 0);
const num = (v) => (v === null || v === undefined || v === "" ? null : Number.isFinite(Number(v)) ? Number(v) : null);

// ───────────────────────────── Período ─────────────────────────────
/** Las pestañas de la ventana: las seis de siempre + «Estado completo». */
export const WINDOW_TABS = ["sales", "gross", "costs", "margin", "result", "breakeven", "full"];
/** Atajos de período de la tira y de la ventana. */
export const PERIOD_PRESETS = ["month", "last", "quarter", "year", "last12"];
/** Meses que admite un intervalo (SPEC S2). */
export const MAX_MONTHS = 24;

const pad = (n) => String(n).padStart(2, "0");
/** «YYYY-MM» válido. */
export const isMonth = (v) => /^\d{4}-(0[1-9]|1[0-2])$/.test(String(v || ""));
/** Suma (o resta) meses a «YYYY-MM». */
export function addMonths(ym, n) {
  const [y, m] = ym.split("-").map(Number);
  const idx = y * 12 + (m - 1) + n;
  return `${Math.floor(idx / 12)}-${pad((idx % 12) + 1)}`;
}
/** Cuántos meses abarca [from, to] (1 si es uno solo). */
export function monthsCount(from, to) {
  const [fy, fm] = from.split("-").map(Number);
  const [ty, tm] = to.split("-").map(Number);
  return (ty - fy) * 12 + (tm - fm) + 1;
}
/** Los meses de un intervalo, en orden. */
export function monthList(from, to) {
  const out = [];
  for (let i = 0; i < monthsCount(from, to); i += 1) out.push(addMonths(from, i));
  return out;
}
/** El intervalo de un atajo, dado el mes en curso («YYYY-MM»). */
export function presetRange(preset, cur) {
  if (preset === "last") { const p = addMonths(cur, -1); return { from: p, to: p }; }
  if (preset === "quarter") { const m = Number(cur.slice(5)); const first = Math.floor((m - 1) / 3) * 3 + 1; return { from: `${cur.slice(0, 4)}-${pad(first)}`, to: cur }; }
  if (preset === "year") return { from: `${cur.slice(0, 4)}-01`, to: cur };
  if (preset === "last12") return { from: addMonths(cur, -11), to: cur };
  return { from: cur, to: cur };
}
/** Qué atajo es este intervalo («custom» si ninguno). */
export function presetOf(range, cur) {
  for (const p of PERIOD_PRESETS) { const r = presetRange(p, cur); if (r.from === range.from && r.to === range.to) return p; }
  return range.from === range.to ? "pick" : "range";
}
/** null si vale; si no, el motivo: bad_month · bad_range · too_long. */
export function validateRange(range) {
  if (!range || !isMonth(range.from) || !isMonth(range.to)) return "bad_month";
  if (range.from > range.to) return "bad_range";
  if (monthsCount(range.from, range.to) > MAX_MONTHS) return "too_long";
  return null;
}
/** Parámetros de la consulta: `month` (uno solo) o `from`+`to` (intervalo), como pide el servidor (SPEC S2). */
export function periodParams(range) {
  if (!range || validateRange(range)) return {};
  return range.from === range.to ? { month: range.from } : { from: range.from, to: range.to };
}
/** Misma consulta como cadena (`month=2026-12`). */
export function periodQueryString(range) {
  return Object.entries(periodParams(range)).map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join("&");
}
export const sameRange = (a, b) => Boolean(a && b && a.from === b.from && a.to === b.to);
/** El servidor entiende períodos (S2) cuando contesta con `period`. */
export const supportsPeriod = (resp) => Boolean(resp && (resp.period || resp.pnl?.period));
/** La nota de cobertura del período: «parcial hasta hoy (14 días)». */
export const isPartial = (resp) => Boolean((resp?.period || resp?.pnl?.period)?.partial);

// ───────────────────────────── Tira de indicadores ─────────────────────────────
/**
 * Las tarjetas de la tira: SOLO de la cascada (`focus.waterfall`). Sin cascada ⇒ lista vacía (la pantalla dice «—»); jamás se lee la cuenta
 * vieja (`focus.contribution_pct` / `focus.result`, que no restan las reglas por %).
 * @param {object|null} focus pnl.stores[i] o pnl.total.
 */
export function stripCards(focus) {
  const w = focus?.waterfall;
  if (!w) return [];
  const be = focus.break_even === undefined ? null : num(focus.break_even);
  const cards = [
    { k: "net_sales", value: num(w.net), tab: "sales", help: "fin.kpi.netSales" },
    { k: "gross_profit", value: num(w.gross_profit), pct: num(w.gross_profit_pct), tab: "gross", help: "fin.grossProfit" },
    { k: "fixed_total", value: num(w.fixed), tab: "costs", line: "fixed", help: "fin.fixedTotal" },
    { k: "contribution", value: num(w.contribution), pct: num(w.contribution_pct), tab: "margin", help: "fin.contributionMargin" },
    { k: "break_even", value: be, tab: "breakeven", help: "fin.breakEven" },
    { k: "result", value: num(w.result), tab: "result", help: "fin.kpi.result", tone: num(w.result) !== null && num(w.result) < 0 ? "bad" : "good" },
  ];
  // La entrega cobrada al cliente (solo la tienda online la tiene) es ingreso, ya dentro de las ventas netas: se enseña aparte.
  if (Number(focus.shipping_income)) cards.splice(1, 0, { k: "shipping_income", value: num(focus.shipping_income), tab: "sales", help: "fin.kpi.shippingIncome" });
  return cards;
}

/**
 * La línea de cuenta bajo la tira: «Ventas netas − costo de lo vendido − variables = contribución; − fijos = resultado», con las cifras
 * de la cascada. `gap` = lo que NO cuadra, en centavos (0 = cuadra a la vista); si no es 0 la pantalla enseña una fila de ajuste.
 */
export function accountLine(w) {
  if (!w) return null;
  const v = num(w.variable?.total);
  const parts = [
    { k: "net", sign: "", value: num(w.net) },
    { k: "cogs", sign: "−", value: num(w.cogs) },
    { k: "variable", sign: "−", value: v },
    { k: "contribution", sign: "=", value: num(w.contribution) },
    { k: "fixed", sign: "−", value: num(w.fixed) },
    { k: "result", sign: "=", value: num(w.result) },
  ];
  const known = parts.every((p) => p.value !== null);
  const gapContribution = known ? cents(w.net) - cents(w.cogs) - cents(v) - cents(w.contribution) : 0;
  const gapResult = known ? cents(w.contribution) - cents(w.fixed) - cents(w.result) : 0;
  return { parts, known, gapContribution, gapResult, gap: gapContribution + gapResult };
}

// ───────────────────────────── Operandos reales y ayudas ─────────────────────────────
/**
 * Los operandos REALES de cada fórmula, en dólares: los de `explain` del servidor (S3) o, con el servidor de hoy, los de la cascada. Nunca
 * inventa: lo que no haya queda en null.
 * @param {object|null} source `b` (respuesta del desglose) o un `pnl.stores[i]` / `pnl.total` con `waterfall`.
 */
export function operandsOf(source) {
  const w = source?.waterfall;
  if (!w) return null;
  const ex = source.explain || {};
  const be = ex.break_even || {};
  const bd = source.break_even && typeof source.break_even === "object" ? source.break_even : {}; // F21: el equilibrio en detalle (desglose); en la tira es un número
  const fixedTotal = ex.fixed_total || {};
  // El desglose trae `totals`; la tira trae los campos en la propia fila.
  const T = source.totals || source;
  return {
    gross: num(ex.net_sales?.gross ?? w.gross), tax: num(ex.net_sales?.tax ?? w.tax), net: num(w.net), cogs: num(w.cogs), grossProfit: num(w.gross_profit), grossPct: num(w.gross_profit_pct),
    commission: num(w.variable?.seller_commission), fee: num(w.variable?.payment_fee), rules: (w.variable?.percent_rules || []).map((r) => ({ key: r.key, label: r.label, amount: num(r.amount) })), manual: num(w.variable?.manual), variable: num(w.variable?.total),
    contribution: num(w.contribution), contributionPct: num(w.contribution_pct), fixed: num(w.fixed), fixedOwn: num(fixedTotal.own ?? T.fixed), fixedShared: num(fixedTotal.shared ?? T.shared), result: num(w.result),
    breakEven: num(be.value ?? bd.value ?? (typeof source.break_even === "object" ? null : source.break_even) ?? T.break_even),
    // El % exacto (2 decimales) solo lo da `explain`; con el servidor de hoy se muestra el de la cascada (1 decimal) y se avisa.
    marginExact: num(be.margin), explained: Boolean(source.explain),
    missing: bd.gap === undefined || bd.gap === null ? null : Math.max(0, -num(bd.gap)), perDay: num(bd.per_day_left),
    // Los salarios del período (S): solo lo que el servidor registró; sin la lista, no se sabe (null), nunca se estima.
    salaries: source.salaries ? num(source.salaries.total) : null, salariesRegistered: salariesRegistered(source.salaries), salariesRaw: source.salaries || null,
  };
}

/** ¿Hay salarios registrados? El servidor lo dice (`registered`); si aún no, por la cuenta de partidas. null = no se sabe (servidor viejo). */
export function salariesRegistered(sal) {
  if (!sal || typeof sal !== "object") return null;
  if (typeof sal.registered === "boolean") return sal.registered;
  return Number(sal.count) > 0;
}
const NEG = (v) => v !== null && v < 0;
/**
 * El ejemplo con las cifras reales de un indicador, ya escrito: `{ formula, example, real }`. `real:false` ⇒ no hay cifras: quien llama debe
 * rotular el ejemplo genérico como «Ejemplo ilustrativo». `tx`: { t, m, pct }.
 * @param {string} topic fin.kpi.netSales · fin.grossProfit · fin.fixedTotal · fin.contributionMargin · fin.contribution · fin.breakEven · fin.kpi.result
 * @param {object|null} o operandos (`operandsOf`).
 * @param {{ t: Function, m: (v:number)=>string, pct: (v:number)=>string }} tx
 * @param {string} label «Op2, diciembre de 2026».
 */
export function helpExample(topic, o, tx, label) {
  const { t, m, pct } = tx;
  const none = { real: false, example: "" };
  if (!o) return none;
  const head = t("adm.f21.help.withYours", { label });
  const wrap = (body) => ({ real: true, example: `${head}\n${body}` });
  switch (topic) {
    case "fin.kpi.netSales":
      return o.gross === null || o.tax === null || o.net === null ? none : wrap(t("adm.f21.ex.netSales", { gross: m(o.gross), tax: m(o.tax), net: m(o.net) }));
    case "fin.grossProfit":
      return o.net === null || o.cogs === null || o.grossProfit === null ? none : wrap(t("adm.f21.ex.grossProfit", { net: m(o.net), cogs: m(o.cogs), gp: m(o.grossProfit) }));
    case "fin.fixedTotal":
      return o.fixed === null ? none : o.fixedOwn === null || o.fixedShared === null ? wrap(t("adm.f21.ex.fixedOnly", { fixed: m(o.fixed) })) : wrap(t("adm.f21.ex.fixedTotal", { own: m(o.fixedOwn), shared: m(o.fixedShared), fixed: m(o.fixed) }));
    case "fin.contribution":
      return o.net === null || o.cogs === null || o.variable === null || o.contribution === null ? none
        : wrap(t("adm.f21.ex.contribution", { net: m(o.net), cogs: m(o.cogs), variable: m(o.variable), value: m(o.contribution), parts: variableParts(o, tx) }));
    case "fin.contributionMargin": {
      if (o.net === null || o.contribution === null) return none;
      const p = o.marginExact ?? o.contributionPct;
      if (p === null) return none;
      return wrap(t("adm.f21.ex.margin", { contribution: m(o.contribution), net: m(o.net), pct: o.marginExact !== null ? `${o.marginExact.toFixed(2)} %` : pct(p) }));
    }
    case "fin.breakEven": {
      if (o.fixed === null || o.contribution === null || o.net === null || o.breakEven === null) return { real: o.fixed !== null, example: o.fixed === null ? "" : `${head}\n${t("adm.f21.ex.breakEvenNone", { fixed: m(o.fixed), contribution: m(o.contribution ?? 0), net: m(o.net ?? 0) })}` };
      const exact = o.marginExact !== null;
      const p = exact ? `${o.marginExact.toFixed(2)} %` : pct(o.contributionPct);
      return wrap(t(exact ? "adm.f21.ex.breakEven" : "adm.f21.ex.breakEvenRounded", { fixed: m(o.fixed), contribution: m(o.contribution), net: m(o.net), pct: p, value: m(o.breakEven) }));
    }
    case "fin.kpi.result":
      if (o.contribution === null || o.fixed === null || o.result === null) return none;
      return wrap(`${t(NEG(o.result) ? "adm.f21.ex.resultLoss" : "adm.f21.ex.result", { contribution: m(o.contribution), fixed: m(o.fixed), value: m(Math.abs(o.result)) })} ${o.salariesRegistered === false
        // Sin sueldos en TODAS o sólo en ALGUNAS tiendas: se dice cuáles (y, si otras sí los tienen, cuánto se descontó), nunca «no hay salarios» a secas cuando sí se descontaron.
        ? [o.salaries ? t("adm.f21.ex.resultSalaries", { salaries: m(o.salaries) }) : "", salariesNotice(o.salariesRaw, null, tx) || t("adm.f21.ex.resultNoSalaries")].filter(Boolean).join(" ")
        : o.salaries !== null ? t("adm.f21.ex.resultSalaries", { salaries: m(o.salaries) }) : ""}`.trim());
    default:
      return none;
  }
}
/** «comisión $203.93 + cargos de cobro $129.96 + Reserva… $126.47 + manuales $226.07» para el ejemplo de la contribución. */
function variableParts(o, { t, m }) {
  const bits = [];
  if (o.commission !== null) bits.push(`${t("adm.wf.sellerCommission").toLowerCase()} ${m(o.commission)}`);
  if (o.fee !== null) bits.push(`${t("adm.wf.paymentFee").toLowerCase()} ${m(o.fee)}`);
  for (const r of o.rules) if (r.amount !== null) bits.push(`${r.label || r.key} ${m(r.amount)}`);
  if (o.manual !== null && cents(o.manual) !== 0) bits.push(`${t("adm.wf.manual").toLowerCase()} ${m(o.manual)}`);
  return bits.join(" + ");
}

// ───────────────────────────── Acordeones ─────────────────────────────
/** Los ids de los acordeones de la pantalla en el contrato (S3 `accordions`). */
export const ACCORDION_IDS = ["fixed", "variable", "shared", "per_sale", "taxes", "commissions"];
/** El id del acordeón de la pantalla (perSale) → el del contrato (per_sale). */
export const accId = (id) => (id === "perSale" ? "per_sale" : id);
/** Qué línea de la cascada recibe cada acordeón y qué pestaña de la ventana la explica. */
/** La línea de la cascada que dice el servidor («variable.manual», «cogs.per_sale+per_order»…) → la clave corta de la pantalla. */
export const lineKey = (l) => ({ fixed: "fixed", "variable.manual": "manual", "variable.seller_commission": "seller_commission", "variable.payment_fee": "payment_fee", "variable.percent_rules": "rules" })[l] || (String(l || "").startsWith("cogs") ? "cogs" : l || null);
export const LINE_TAB = { fixed: "costs", manual: "costs", cogs: "costs", seller_commission: "costs", payment_fee: "costs", rules: "costs" };

/**
 * La cabecera de un acordeón: lo CONFIGURADO y lo CARGADO en el período, para la(s) tienda(s) en vista. Con el servidor nuevo salen de
 * `accordions`; con el de hoy, lo cargado de cada partida (`item.charged`) cuando todas las partidas del acordeón están en la lista; si no se
 * puede saber, null (la pantalla dice «—» con su motivo, nunca una suma de importes unitarios con la etiqueta «mensual»).
 * @returns {{configured:number|null, unit:string, charged:number|null, line:string|null, source:'server'|'items'|'none', reason?:string}}
 */
export function accordionView(id, { accordions = null, items = [], scopeStore = null } = {}) {
  const key = accId(id);
  const a = Array.isArray(accordions) ? accordions.find((x) => x.id === key) : null;
  if (a) return { configured: num(a.configured), unit: a.configured_unit === "sale" ? "sale" : "month", charged: num(a.charged), line: lineKey(a.line), source: "server" };
  if (key === "per_sale" || key === "commissions") return { configured: null, unit: key === "per_sale" ? "sale" : "month", charged: null, line: null, source: "none", reason: key === "per_sale" ? "rules" : "pct" };
  const mine = items.filter((it) => it.active !== false && {
    fixed: !it.per_sale && it.establishment_id && it.kind === "fixed" && taxOf(it) !== "taxes_licenses" && taxOf(it) !== "payroll_taxes",
    variable: !it.per_sale && it.establishment_id && it.kind === "variable",
    shared: !it.per_sale && !it.establishment_id,
    taxes: !it.per_sale && (taxOf(it) === "taxes_licenses" || taxOf(it) === "payroll_taxes"),
  }[key]);
  const charged = sumCents(mine.flatMap((it) => (it.charged || []).filter((c) => !scopeStore || c.establishment_id === scopeStore).map((c) => c.amount)));
  return { configured: null, unit: "month", charged: dollars(charged), line: key === "variable" ? "manual" : "fixed", source: "items" };
}

// ───────────────────────────── Filas de la ventana ─────────────────────────────
const FREQ_FACTOR = { daily: "365 ÷ 12", weekly: "52 ÷ 12", biweekly: "26 ÷ 12", monthly: null, quarterly: "1 ÷ 3", annual: "1 ÷ 12" };

/** ¿Es un sueldo? (categoría «sueldos» o categoría fiscal nómina). */
export const isSalary = (it) => it?.category === "salaries" || taxOf(it) === "payroll";
/** Renglón fiscal (Schedule C) de una partida, para «dónde cae». */
export const lineOf = (it) => SCHEDULE_C[taxOf(it)] || "27a";

/** Una fila. `value` en dólares o null («—»). */
const row = (id, kind, label, value, extra = {}) => ({ id, kind, label, value: value === null || value === undefined ? null : Number(value), src: null, sign: "", lvl: kind === "head" || kind === "total" ? 0 : 1, ...extra });

/**
 * Fila de «ajuste» cuando las filas listadas no suman su línea. `parts` = filas con valor que se comparan con `total`. Devuelve [] si
 * cuadra (centavos) o si falta la línea.
 */
export function adjustRows(id, total, parts, tx, srcKey) {
  if (total === null || total === undefined) return [];
  const diff = cents(total) - sumCents(parts);
  if (diff === 0) return [];
  return [row(id, "adjust", tx.t("adm.f21.adjust"), diff / 100, { src: tx.t(srcKey || "adm.f21.adjustSrc"), lvl: 1 })];
}
/** «$1,200 al mes», «$50 × 52 ÷ 12», «$3 × 41 ventas», «38 % de $600 (por ventas)». */
export function howOf(it, tx) {
  const { t, m, pct } = tx;
  const parts = [];
  if (it.per_sale) parts.push(t("adm.brk.how.perSale", { amount: m(it.amount), n: it.sales_count ?? 0 }));
  else if (it.frequency === "one_time") parts.push(it.amortize_months > 1 ? t("adm.brk.how.amortized", { amount: m(it.amount), n: it.amortize_months }) : t("adm.brk.how.once", { amount: m(it.amount) }));
  else if (FREQ_FACTOR[it.frequency]) parts.push(t("adm.brk.how.freq", { amount: m(it.amount), freq: t(`adm.costs2.freq.${it.frequency}`), factor: FREQ_FACTOR[it.frequency], monthly: m(it.month_total) }));
  else parts.push(t("adm.brk.how.monthly", { amount: m(it.amount) }));
  if (it.months_charged > 1 && !it.per_sale) parts.push(t("adm.f21.item.months", { n: it.months_charged }));
  if (it.share_pct !== null && it.share_pct !== undefined && it.share_pct < 100) parts.push(t(it.allocation_method === "percent" ? "adm.brk.how.sharePct" : "adm.brk.how.shareSales", { pct: pct(it.share_pct), total: m(it.month_total) }));
  return parts.join(" · ");
}
const itemName = (it, tx) => it.description || (it.category ? tx.t(`adm.costs2.cat.${it.category}`) : tx.t("adm.brk.unnamed"));

/** Partidas de un tramo de la cuenta ya ordenadas en filas (con el nombre de la tienda dueña). */
const itemRow = (it, tx, lvl = 1) => row(`item:${it.id}`, "item", `${itemName(it, tx)}${it.owner_store ? ` · ${it.owner_store}` : ""}`, it.charged, { src: howOf(it, tx), lvl, line: lineOf(it) });

// ── Ventas ──
export function salesRows(b, tx) {
  const { t, m } = tx;
  const w = b.waterfall; const s = b.sales || {};
  const rows = [];
  rows.push(row("gross", "head", t("adm.wf.gross"), w.gross, { src: t("adm.brk.sales.grossSrc", { n: s.count ?? 0 }) }));
  rows.push(row("tax", "head", t("adm.wf.tax"), w.tax, { src: t("adm.brk.sales.taxSrc"), sign: "− " }));
  rows.push(...adjustRows("sales-adjust", w.net, [w.gross, -Number(w.tax)], tx).map((r) => ({ ...r, lvl: 0 })));
  rows.push(row("net", "total", t("adm.wf.net"), w.net, { sign: "= ", tab: "sales" }));
  const bc = s.by_channel && !Array.isArray(s.by_channel) ? s.by_channel : null; // { pos, web } (SaleFigures)
  const channels = bc && bc.pos?.count && bc.web?.count ? [{ channel: "pos", net: bc.pos.net, count: bc.pos.count }, { channel: "web", net: bc.web.net, count: bc.web.count }] : (s.web_net > 0 ? [{ channel: "pos", net: s.pos_net, count: null }, { channel: "web", net: s.web_net, count: null }] : []);
  for (const c of channels) rows.push(row(`channel:${c.channel}`, "info", t(c.channel === "web" ? "adm.brk.sales.web" : "adm.brk.sales.pos"), c.net, { src: c.count != null ? t("adm.f21.sales.count", { n: c.count }) : null }));
  if (s.shipping_income > 0) rows.push(row("shipping", "info", t("adm.brk.sales.shipping"), s.shipping_income, { src: t("adm.brk.sales.shippingSrc"), sign: "+ " }));
  if (s.taxable_net !== undefined) rows.push(row("taxable", "info", t("adm.brk.sales.taxable"), s.taxable_net, { src: t("adm.brk.sales.taxableSrc") }));
  if (s.exempt_net !== undefined) rows.push(row("exempt", "info", t("adm.brk.sales.exempt"), s.exempt_net, { src: t("adm.brk.sales.exemptSrc") }));
  void m;
  return rows;
}

// ── Costo de lo vendido ──
export function cogsRows(b, tx, { head = true } = {}) {
  const { t, m } = tx;
  const w = b.waterfall; const c = b.cogs || {};
  const rows = [];
  if (head) rows.push(row("cogs", "head", t("adm.wf.cogs"), w.cogs, { src: t("adm.brk.costs.cogsSrc"), sign: "− ", line: "cogs" }));
  if (Array.isArray(c.lines) && c.lines.length) {
    // F21: el costo por concepto (marca de montura, diseño de lente, «Laboratorio», cada costo por venta…): Σ + ajuste = costo de lo vendido.
    for (const l of c.lines) rows.push(row(`cogs:line:${l.key}`, "line", l.label || l.key, l.amount, { src: l.qty ? t("adm.f21.cogs.lineHow", { qty: l.qty, orders: l.orders ?? l.qty }) : null }));
    const ex = c.per_sale_exempt || {};
    if (ex.own_frame || ex.no_frame) rows.push(row("cogs:exempt", "note", t("adm.f21.cogs.exemptTitle"), null, { src: [ex.own_frame ? t("adm.f21.cogs.exemptOwn", { n: ex.own_frame }) : null, ex.no_frame ? t("adm.f21.cogs.exemptNone", { n: ex.no_frame }) : null].filter(Boolean).join(" · "), lvl: 1 }));
    if (cents(c.adjust) !== 0) rows.push(row("cogs:adjust", "adjust", t("adm.brk.cogs.adjust"), c.adjust, { src: t("adm.brk.cogs.adjustSrc"), lvl: 1 }));
    const det = rows.filter((r) => r.id.startsWith("cogs:line:") || r.id === "cogs:adjust").map((r) => r.value);
    rows.push(...adjustRows("cogs:residual", w.cogs, det, tx));
    if (c.frame_skipped?.amount > 0) rows.push(row("cogs:frame_skipped", "note", t("adm.f21.cogs.frameSkipped"), c.frame_skipped.amount, { src: t("adm.f21.cogs.frameSkippedSrc", { n: c.frame_skipped.sales }), lvl: 1 }));
    return rows;
  }
  const parts = [["frames", "adm.brk.costs.frames"], ["lenses", "adm.brk.costs.lenses"], ["treatments", "adm.brk.costs.treatments"], ["per_order", "adm.brk.costs.perOrder", "adm.brk.costs.perOrderSrc"]];
  for (const [k, key, src] of parts) if (c[k] !== undefined) rows.push(row(`cogs:${k}`, "line", t(key), c[k], { src: src ? t(src) : null }));
  if (num(c.per_sale) !== null && (cents(c.per_sale) !== 0 || (c.per_sale_items || []).length)) {
    rows.push(row("cogs:per_sale", "line", t("adm.brk.costs.perSale"), c.per_sale, { src: t("adm.brk.costs.perSaleSrc") }));
    for (const it of c.per_sale_items || []) {
      if (it.unit_amount !== undefined) { rows.push(row(`cogs:per_sale:${it.item_id}`, "sub", it.description || t("adm.brk.unnamed"), it.amount, { src: t("adm.f21.cogs.perSaleHow", { unit: m(it.unit_amount), n: it.sales }), lvl: 2 })); continue; }
      const exempt = [it.exempt_own_frame ? t("adm.f21.cogs.exemptOwn", { n: it.exempt_own_frame }) : null, it.exempt_no_frame ? t("adm.f21.cogs.exemptNone", { n: it.exempt_no_frame }) : null].filter(Boolean).join(" · ");
      rows.push(row(`cogs:per_sale:${it.id}`, "sub", it.description || t("adm.brk.unnamed"), it.amount, { src: [t("adm.f21.cogs.perSaleHow", { unit: m(it.unit), n: it.sales_charged }), exempt].filter(Boolean).join(" · "), lvl: 2 }));
    }
  }
  if (cents(c.adjust) !== 0) rows.push(row("cogs:adjust", "adjust", t("adm.brk.cogs.adjust"), c.adjust, { src: t("adm.brk.cogs.adjustSrc"), lvl: 1 }));
  const detail = rows.filter((r) => r.kind === "line" || r.id === "cogs:adjust").map((r) => r.value);
  rows.push(...adjustRows("cogs:residual", w.cogs, detail, tx));
  if (c.frame_skipped?.amount > 0) rows.push(row("cogs:frame_skipped", "note", t("adm.f21.cogs.frameSkipped"), c.frame_skipped.amount, { src: t("adm.f21.cogs.frameSkippedSrc", { n: c.frame_skipped.sales }), lvl: 1 }));
  return rows;
}

// ── Comisión de vendedores ──
export function commissionRows(b, tx, { head = true } = {}) {
  const { t, m } = tx;
  const w = b.waterfall; const v = w.variable || {};
  const rows = [];
  if (head) rows.push(row("seller_commission", "head", t("adm.wf.sellerCommission"), v.seller_commission, { src: t("adm.brk.costs.commSrc"), sign: "− ", line: "seller_commission" }));
  for (const [i, x] of (b.commissions?.sellers || []).entries()) rows.push(row(`seller:${x.seller_code || i}`, "line", x.seller_code || t("adm.brk.noSeller"), x.commission, { src: t("adm.brk.costs.commHow", { net: m(x.net_sales), pct: x.pct ?? 0 }) }));
  if (cents(b.commissions?.adjust) !== 0 && b.commissions) rows.push(row("seller:adjust", "adjust", t("adm.brk.comm.adjust"), b.commissions.adjust, { src: t("adm.brk.comm.adjustSrc"), lvl: 1 }));
  const detail = rows.filter((r) => r.kind === "line" || r.id === "seller:adjust").map((r) => r.value);
  if (b.commissions) rows.push(...adjustRows("seller:residual", v.seller_commission, detail, tx));
  return rows;
}

// ── Comisión del cobro (por método) ──
export function feeRows(b, tx, { head = true, methodLabel = (c) => c } = {}) {
  const { t } = tx;
  const w = b.waterfall; const v = w.variable || {};
  const rows = [];
  if (head) rows.push(row("payment_fee", "head", t("adm.wf.paymentFee"), v.payment_fee, { src: t("adm.brk.costs.feesSrc"), sign: "− ", line: "payment_fee" }));
  for (const f of b.fees?.by_method || []) rows.push(row(`fee:${f.method_code}`, "line", methodLabel(f.method_code), f.amount ?? f.fee, { src: t("adm.brk.costs.feeCount", { n: f.count ?? 0 }) }));
  if (b.fees?.web > 0) rows.push(row("fee:web", "line", t("adm.brk.costs.webFee"), b.fees.web));
  if (cents(b.fees?.adjust) !== 0 && b.fees) rows.push(row("fee:adjust", "adjust", t("adm.brk.fees.adjust"), b.fees.adjust, { src: t("adm.brk.fees.adjustSrc"), lvl: 1 }));
  const detail = rows.filter((r) => r.kind === "line" || r.id === "fee:adjust").map((r) => r.value);
  if (b.fees) rows.push(...adjustRows("fee:residual", v.payment_fee, detail, tx));
  return rows;
}

// ── Reglas por % del dueño ──
export function ruleRows(b, tx) {
  const { t, m, pct } = tx;
  const rows = [];
  const detail = b.rules || b.variable?.percent_rules || [];
  for (const r of b.waterfall.variable?.percent_rules || []) {
    const d = detail.find((x) => x.key === r.key);
    const src = d && d.base != null && d.pct != null ? t("adm.f21.rule.how", { base: m(d.base), pct: pct(d.pct), amount: m(r.amount) }) : t("adm.brk.rules.src");
    rows.push(row(`rule:${r.key}`, "head", r.label || r.key, r.amount, { src, sign: "− ", line: "rules" }));
  }
  return rows;
}

// ── Variables manuales ──
export function manualRows(b, tx) {
  const { t } = tx;
  const v = b.waterfall.variable || {};
  const rows = [row("manual", "head", t("adm.wf.manual"), v.manual, { src: t("adm.brk.costs.varSrc"), sign: "− ", line: "manual" })];
  // Las partidas «por venta» van dentro del costo de lo vendido, no aquí.
  const mine = (b.items || []).filter((i) => i.bucket === "variable" && !i.per_sale);
  for (const it of mine) rows.push(itemRow(it, tx));
  rows.push(...adjustRows("manual:residual", v.manual, mine.map((i) => i.charged), tx));
  return rows;
}

// ── Gastos fijos: Salarios (sueldos y, aparte, impuestos sobre nómina) + demás fijos propios + su parte de los compartidos ──
const isPayrollTax = (it) => taxOf(it) === "payroll_taxes";
/** Las partidas del grupo «Salarios»: sueldos (categoría sueldos / nómina o `group:"salaries"`) e impuestos sobre nómina, aparte. */
const salaryGroups = (own) => ({
  wages: own.filter((i) => (i.group === "salaries" || isSalary(i)) && !isPayrollTax(i)),
  taxes: own.filter(isPayrollTax),
});
/**
 * Cómo se abren los fijos de lo que se ve (centavos): Salarios (sueldos + impuestos de nómina) + demás fijos propios + su parte de los compartidos,
 * de las partidas del desglose. `ok` = suman los fijos de la cascada. `registered`: false si el servidor dice que no hay salarios registrados
 * (nunca se estima uno); null = el servidor aún no lo dice. Sin partidas (servidor viejo) → null.
 */
export function fixedSplit(b) {
  const w = b?.waterfall;
  if (!w || !Array.isArray(b.items)) return null;
  const own = b.items.filter((i) => i.bucket === "fixed");
  const shared = b.items.filter((i) => i.bucket === "shared");
  const g = salaryGroups(own);
  const hiddenSal = salariesHidden(b) ? cents(b.salaries.total) : 0;
  const wages = sumCents(g.wages.map((i) => i.charged)) + (salariesHidden(b) ? hiddenSal : 0);
  const ptax = sumCents(g.taxes.map((i) => i.charged));
  const others = sumCents(own.filter((i) => !g.wages.includes(i) && !g.taxes.includes(i)).map((i) => i.charged));
  const sh = sumCents(shared.map((i) => i.charged));
  const total = wages + ptax + others + sh;
  const sal = b.salaries && typeof b.salaries === "object" ? b.salaries : null;
  return { salaries: wages + ptax, wages, payrollTaxes: ptax, others, shared: sh, total, ok: total === cents(w.fixed), registered: salariesRegistered(sal), missing: Array.isArray(sal?.missing_months) ? sal.missing_months : [] };
}
/** Los sueldos llegan solo como subtotal (quien no ve el detalle o `salaryLines:false`). */
const salariesHidden = (b) => Boolean(b?.salaries && Number(b.salaries.count) > 0 && Array.isArray(b.salaries.item_ids) && b.salaries.item_ids.length === 0 && !(b.items || []).some((i) => i.group === "salaries"));

export function fixedRows(b, tx) {
  const { t } = tx;
  const w = b.waterfall; const T = b.totals || {};
  const rows = [row("fixed", "head", t("adm.wf.fixed"), w.fixed, { src: t("adm.brk.costs.fixedSrc"), sign: "− ", line: "fixed" })];
  const own = (b.items || []).filter((i) => i.bucket === "fixed");
  const shared = (b.items || []).filter((i) => i.bucket === "shared");
  const g = salaryGroups(own);
  const hidden = salariesHidden(b);
  const others = own.filter((i) => !g.wages.includes(i) && !g.taxes.includes(i));
  const reg = salariesRegistered(b.salaries);
  if (reg === false) {
    rows.push(row("salaries:none", "warn", salariesNotice(b.salaries, null, tx) || t("adm.f21.salaries.none", { period: tx.period || "" }), null, { src: null, lvl: 1, line: "fixed", action: "fixed-accordion" }));
  }
  // Los sueldos que SÍ están registrados se listan siempre, también cuando faltan en otras tiendas (el aviso de arriba dice en cuáles): nunca quedan fuera de la vista.
  if (g.wages.length || g.taxes.length || hidden) {
    const wagesC = sumCents(g.wages.map((i) => i.charged)) + (hidden ? cents(b.salaries.total) : 0);
    const taxC = sumCents(g.taxes.map((i) => i.charged));
    rows.push(row("salaries", "group", t("adm.f21.salaries"), dollars(wagesC + taxC), { src: hidden ? t("adm.f21.salaries.hidden") : t("adm.f21.salaries.src", { n: g.wages.length + g.taxes.length }), lvl: 1, hidden }));
    if (!hidden) {
      rows.push(row("salaries:wages", "group", t("adm.f21.salaries.wages"), dollars(wagesC), { lvl: 2 }));
      for (const it of g.wages) rows.push(itemRow(it, tx, 3));
      if (g.taxes.length) { rows.push(row("salaries:payroll_taxes", "group", t("adm.f21.salaries.payrollTaxes"), dollars(taxC), { lvl: 2, src: t("adm.f21.salaries.payrollTaxesSrc") })); for (const it of g.taxes) rows.push(itemRow(it, tx, 3)); }
    }
  }
  for (const it of others) rows.push(itemRow(it, tx, 1));
  // lo propio listado debe sumar lo propio de la cuenta
  const ownListed = own.map((i) => i.charged).concat(hidden ? [b.salaries.total] : []);
  if (T.fixed !== undefined && T.fixed !== null) rows.push(...adjustRows("fixed:own-adjust", T.fixed, ownListed, tx, "adm.f21.adjustOwnSrc"));
  if (shared.length || cents(T.shared) !== 0) {
    rows.push(row("shared", "group", t("adm.f21.shared"), T.shared ?? dollars(sumCents(shared.map((i) => i.charged))), { src: t("adm.f21.shared.src"), lvl: 1 }));
    for (const it of shared) rows.push(itemRow(it, tx, 2));
    if (T.shared !== undefined && T.shared !== null) rows.push(...adjustRows("fixed:shared-adjust", T.shared, shared.map((i) => i.charged), tx, "adm.f21.adjustSharedSrc").map((r) => ({ ...r, lvl: 2 })));
  }
  // y todo junto, lo que dice la cascada
  const own1 = T.fixed ?? dollars(sumCents(ownListed));
  const sh1 = T.shared ?? dollars(sumCents(shared.map((i) => i.charged)));
  rows.push(...adjustRows("fixed:residual", w.fixed, [own1, sh1], tx));
  return rows;
}

// ───────────────────────────── «Por qué es negativo» (F23b) ─────────────────────────────
/** «62.5 %» de a sobre b (presentación: ni suma ni resta cifras del libro). null si no hay base. */
export const pctOf = (a, b) => (b ? `${Math.round((a / b) * 1000) / 10} %` : null);

/**
 * LA forma del «por qué es negativo» que usan el Vector fiscal (`fiscalVectorModel.whyNegative`) y la contabilidad F21: las salidas de MAYOR a
 * MENOR con su importe y su % de la base (las ventas netas sin impuesto), y lo que falta para el punto de equilibrio. Todo en centavos; sólo ordena
 * lo que el servidor ya entregó (nada contable nuevo).
 * @param {{ base: number|null, outs: Array<{key:string,label:string,cents:number}>, breakEven?: {gapCents:number|null, valueCents:number|null, perDay?:number|null}|null }} p
 * @returns {{ base: number|null, reasons: Array<{key:string,label:string,cents:number,pct:string|null}>, gap: {cents:number, breakEven:number|null, perDay:number|null}|null, noBreakEven: boolean }}
 */
export function whyShape({ base, outs, breakEven = null }) {
  const reasons = outs.filter((o) => (o.cents || 0) > 0).map((o) => ({ key: o.key, label: o.label, cents: o.cents, pct: base ? pctOf(o.cents, base) : null })).sort((a, b) => b.cents - a.cents);
  const be = breakEven;
  const hasValue = be && be.valueCents !== null && be.valueCents !== undefined;
  const gap = be && hasValue && be.gapCents !== null && be.gapCents !== undefined && be.gapCents < 0 ? { cents: -be.gapCents, breakEven: be.valueCents, perDay: be.perDay ?? null } : null;
  // Con una contribución ≤ 0 el servidor no da punto de equilibrio (value = null): se dice con palabras.
  const noBreakEven = Boolean(be) && !hasValue;
  return { base, reasons, gap, noBreakEven };
}

/**
 * «Por qué es negativo» de la cascada del servidor (`waterfall`, en dólares) de una tienda o del total: las salidas que más pesan y el punto de equilibrio.
 * @param {object|null} w `waterfall` del servidor.
 * @param {number|{value:number|null,gap?:number|null,per_day_left?:number|null}|null} breakEven El equilibrio: el objeto del desglose (`break_even`: value, gap, per_day_left)
 *   o, en la tira de «Resultado por tienda», sólo la cifra (el faltante sale entonces de la diferencia de las dos cifras que la pantalla ya muestra). `null` = el servidor dice que
 *   no hay equilibrio; `undefined` = no se sabe (no se dice nada).
 * @param {{ t: Function }} tx
 * @param {{ level?: "result"|"contribution" }} [o] `contribution`: sólo las salidas variables (lo que resta hasta el margen); `result`: también los fijos.
 * @returns {ReturnType<typeof whyShape>|null} null si la cifra no es negativa o no hay cascada.
 */
export function whyNegativeFromWaterfall(w, breakEven, tx, { level = "result" } = {}) {
  if (!w) return null;
  const target = level === "contribution" ? num(w.contribution) : num(w.result);
  if (target === null || !(cents(target) < 0)) return null;
  const v = w.variable || {};
  const t = tx.t;
  const outs = [
    { key: "cogs", label: t("adm.wf.cogs"), cents: cents(w.cogs) },
    { key: "seller_commission", label: t("adm.wf.sellerCommission"), cents: cents(v.seller_commission) },
    { key: "payment_fee", label: t("adm.wf.paymentFee"), cents: cents(v.payment_fee) },
    ...(v.percent_rules || []).map((r) => ({ key: `rule.${r.key}`, label: r.label || r.key, cents: cents(r.amount) })),
    { key: "manual", label: t("adm.wf.manual"), cents: cents(v.manual) },
  ];
  if (level !== "contribution") outs.push({ key: "fixed", label: t("adm.wf.fixed"), cents: cents(w.fixed) });
  let be = null;
  if (level !== "contribution") {
    if (breakEven && typeof breakEven === "object") {
      const value = num(breakEven.value);
      const gap = num(breakEven.gap);
      be = { valueCents: value === null ? null : cents(value), gapCents: gap === null ? (value === null ? null : cents(w.net) - cents(value)) : cents(gap), perDay: num(breakEven.per_day_left) === null ? null : cents(breakEven.per_day_left) };
    } else if (breakEven !== undefined) {
      const value = num(breakEven);
      be = { valueCents: value === null ? null : cents(value), gapCents: value === null ? null : cents(w.net) - cents(value), perDay: null };
    }
  } else {
    be = { valueCents: null, gapCents: null, perDay: null }; // contribución ≤ 0: no hay punto de equilibrio (se dice con palabras)
  }
  return { ...whyShape({ base: cents(w.net) > 0 ? cents(w.net) : null, outs, breakEven: be }), level };
}

/** El bloque «Por qué es negativo» listo para <ExplainBody>: título, base, razones (con %) y lo que falta (o por qué no hay equilibrio). `m` formatea dólares. */
export function whyBlockOf(w, t, m) {
  return {
    title: t("adm.f23.why.title"),
    base: w.base ? t("adm.f23.why.base", { v: m(w.base / 100) }) : null,
    reasons: w.reasons.map((r) => ({ label: r.label, value: m(r.cents / 100), pct: r.pct })),
    gap: w.gap ? t("adm.f23.why.gap", { v: m(w.gap.cents / 100), be: w.gap.breakEven !== null && w.gap.breakEven !== undefined ? m(w.gap.breakEven / 100) : "—" }) : w.noBreakEven ? t(w.base ? "adm.f23b.why.noBe" : "adm.f23b.why.noSales") : null,
  };
}

// ───────────────────────────── Aviso de salarios (F23b) ─────────────────────────────
/** «nov 2026» de «2026-11». */
export function monthShort(ym, lang) {
  const m = /^(\d{4})-(\d{2})$/.exec(String(ym || ""));
  if (!m) return String(ym || "");
  try { return new Intl.DateTimeFormat(lang === "en" ? "en-US" : "es-US", { month: "short", year: "numeric", timeZone: "UTC" }).format(new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, 1))).replace(/\./g, ""); } catch { return String(ym); }
}
const listOf = (items, lang) => { try { return new Intl.ListFormat(lang === "en" ? "en" : "es", { style: "long", type: "conjunction" }).format(items); } catch { return items.join(", "); } };

/**
 * El aviso «sin salarios» SIN listas vacías. El servidor real manda el agregado así: `registered:false` = «alguna tienda sin sueldos» y `missing_months:[]`
 * cuando sólo faltan en algunas tiendas; el detalle va en `by_store` (code, registered, missing_months). Por eso se nombran las tiendas y sus meses.
 * Devuelve el texto, o null si no hay nada que avisar. Nunca «en :» ni una lista vacía.
 * @param {{registered?:boolean, missing_months?:string[], by_store?:Array<{code?:string,id?:string,registered?:boolean,missing_months?:string[]}>}|null|undefined} sal `fv.salaries` (o el de un desglose).
 * @param {{registered?:boolean, missing_months?:string[], missingMonths?:string[]}|null} [group] La partida «Salarios» (respaldo si no hay `by_store`).
 * @param {{t:Function, lang?:string}} tx
 */
export function salariesNotice(sal, group, tx) {
  const t = tx.t, lang = tx.lang || "es";
  const lack = (Array.isArray(sal?.by_store) ? sal.by_store : []).filter((s) => s && s.registered === false);
  const all = Array.isArray(sal?.by_store) ? sal.by_store : [];
  const monthsOf = (list) => [...new Set(list.flat().filter(Boolean))].sort().map((x) => monthShort(x, lang));
  const own = group?.missingMonths || group?.missing_months || sal?.missing_months || [];
  if (lack.length && lack.length < all.length) {
    const months = monthsOf(lack.map((s) => s.missing_months || []));
    const stores = listOf(lack.map((s) => s.code || s.id).filter(Boolean), lang);
    if (!stores) return null;
    return months.length ? t("adm.f23b.sal.some", { stores, months: listOf(months, lang) }) : t("adm.f23b.sal.someNoMonths", { stores });
  }
  const months = monthsOf([lack.length ? lack.flatMap((s) => s.missing_months || []) : [], own]);
  if (months.length) return t("adm.f21.salaries.none", { period: listOf(months, lang) });
  return tx.period ? t("adm.f21.salaries.none", { period: tx.period }) : t("adm.f23b.sal.all");
}

// ───────────────────────────── Cifras explicables de «Resultado por tienda» (F23b) ─────────────────────────────
/** Las filas de la cascada por tienda que son explicables, y su clave de texto. */
export const STORE_CELL_ROWS = ["net", "contribution", "fixed", "result", "break_even"];

/**
 * La explicación de una celda de «Resultado por tienda» (una tienda o el total): frase, fórmula con las cifras reales de ESA columna (su `waterfall`
 * y su fila del resultado `p`) y, si es negativa, «Por qué es negativo». Nada se calcula: las cifras son las del servidor; la fórmula sólo se escribe
 * cuando las partes que el servidor dio suman la cifra al centavo (si no, queda la frase).
 * @param {string} rowKey net · contribution · fixed · result · break_even
 * @param {{ w: object|null, p: object|null, who: string }} col `w` = waterfall, `p` = pnl.stores[i] / pnl.total (`fixed`, `shared`, `break_even`).
 * @param {{ t: Function, m: (v:number)=>string }} tx
 * @returns {{ figure: number|null, tone: "neg"|"none", sentence: string, formula: string|null, why: object|null }|null}
 */
export function storeCellExplain(rowKey, { w, p, who }, tx) {
  if (!w || !STORE_CELL_ROWS.includes(rowKey)) return null;
  const { t, m } = tx;
  const v = w.variable || {};
  const figure = rowKey === "net" ? num(w.net) : rowKey === "contribution" ? num(w.contribution) : rowKey === "fixed" ? num(w.fixed) : rowKey === "result" ? num(w.result) : num(p?.break_even);
  let formula = null;
  if (rowKey === "net" && num(w.gross) !== null && num(w.tax) !== null && cents(w.gross) - cents(w.tax) === cents(w.net)) formula = t("adm.f23b.sc.f.net", { gross: m(w.gross), tax: m(w.tax), v: m(w.net) });
  if (rowKey === "contribution" && num(v.total) !== null && cents(w.net) - cents(w.cogs) - cents(v.total) === cents(w.contribution)) formula = t("adm.f23b.sc.f.contribution", { net: m(w.net), cogs: m(w.cogs), variable: m(v.total), v: m(w.contribution) });
  if (rowKey === "fixed" && num(p?.fixed) !== null && num(p?.shared) !== null && cents(p.fixed) + cents(p.shared) === cents(w.fixed)) formula = t("adm.f23b.sc.f.fixed", { own: m(p.fixed), shared: m(p.shared), v: m(w.fixed) });
  if (rowKey === "result" && num(w.contribution) !== null && num(w.fixed) !== null && cents(w.contribution) - cents(w.fixed) === cents(w.result)) formula = t("adm.f23b.sc.f.result", { c: m(w.contribution), fixed: m(w.fixed), v: m(w.result) });
  if (rowKey === "break_even") formula = figure === null ? t("adm.f23b.sc.f.noBe") : num(w.contribution_pct) !== null ? t("adm.f23b.sc.f.break_even", { fixed: m(w.fixed), pct: tx.pct ? tx.pct(w.contribution_pct) : `${w.contribution_pct} %`, v: m(figure) }) : null;
  const level = rowKey === "contribution" ? "contribution" : rowKey === "result" ? "result" : null;
  const why = level ? whyNegativeFromWaterfall(w, p?.break_even === undefined ? undefined : p.break_even, tx, { level }) : null;
  return { figure, tone: figure !== null && cents(figure) < 0 ? "neg" : "none", sentence: t(`adm.f23b.sc.${rowKey}`, { who, v: figure === null ? "—" : m(figure) }), formula, why };
}

// ── Sumas de las cabeceras ──
/** Las líneas de «Costos» en centavos (cogs, comisión, cobro, reglas %, manuales, fijos) y su total = ingreso neto − resultado. */
export function costTotals(w) {
  if (!w) return null;
  const v = w.variable || {};
  const rules = (v.percent_rules || []).reduce((a, r) => a + cents(r.amount), 0);
  const total = cents(w.cogs) + cents(v.seller_commission) + cents(v.payment_fee) + rules + cents(v.manual) + cents(w.fixed);
  return { total, cogs: cents(w.cogs), commission: cents(v.seller_commission), fee: cents(v.payment_fee), rules, manual: cents(v.manual), fixed: cents(w.fixed), expected: w.result === null || w.result === undefined ? null : cents(w.net) - cents(w.result) };
}

// ── Relación con los acordeones (pestaña Costos) ──
/**
 * `accordions` + `not_in_accordions` en filas: lo configurado, lo cargado en el período y la línea de la cascada. Sin ellos (servidor de
 * hoy) → null: la pantalla lo oculta. `gap` = lo que los acordeones y lo que no está en ninguno NO suman de los costos (centavos).
 */
export function accordionTable(b) {
  if (!Array.isArray(b?.accordions)) return null;
  const rows = b.accordions.map((a) => ({ id: a.id, configured: num(a.configured), unit: a.configured_unit === "sale" ? "sale" : "month", charged: num(a.charged), line: lineKey(a.line), noteKey: a.note_key || null }));
  const out = (b.not_in_accordions || []).map((a) => ({ id: a.id, amount: num(a.charged ?? a.amount), line: lineKey(a.line) }));
  const sum = sumCents(rows.map((r) => r.charged ?? 0)) + sumCents(out.map((r) => r.amount ?? 0));
  const costs = costTotals(b.waterfall);
  return { rows, out, sum: dollars(sum), costs: costs ? dollars(costs.total) : null, gap: costs ? costs.total - sum : 0 };
}

// ── Pestañas ──
/** Pestaña → qué cifra de la cabecera es la suya. */
export function figureOf(tab, b) {
  const w = b?.waterfall;
  if (!w) return undefined;
  const T = b.totals || {};
  switch (tab) {
    case "sales": return w.net;
    case "gross": return w.gross_profit;
    case "costs": { const c = costTotals(w); return c ? dollars(c.total) : null; }
    case "margin": return w.contribution;
    case "result": case "full": return w.result;
    case "breakeven": return num(b.explain?.break_even?.value ?? T.break_even);
    default: return undefined;
  }
}

/**
 * Las filas de una pestaña de la ventana: `{ rows, total:{label,value}, checks }`. `checks` = comprobaciones (cada una `ok` si suma al
 * centavo). Puro: `tx` = { t, m, pct, methodLabel }.
 */
export function buildTab(tab, b, tx) {
  const { t } = tx;
  const w = b.waterfall; const v = w.variable || {};
  const T = b.totals || {};
  const checks = [];
  const check = (id, parts, total) => { if (total === null || total === undefined) return; const diff = cents(total) - sumCents(parts); checks.push({ id, ok: diff === 0, diff }); };
  let rows = [];
  let total = null;
  if (tab === "sales") {
    rows = salesRows(b, tx);
    total = { label: t("adm.wf.net"), value: w.net };
    check("net", [w.gross, -Number(w.tax)], w.net);
  } else if (tab === "gross") {
    rows = [row("net", "head", t("adm.wf.net"), w.net), row("cogs", "head", t("adm.wf.cogs"), w.cogs, { src: t("adm.brk.costs.cogsSrc"), sign: "− " }), ...cogsRows(b, tx, { head: false }),
      row("gross_profit", "total", t("adm.wf.grossProfit"), w.gross_profit, { sign: "= ", src: w.gross_profit_pct == null ? null : t("adm.brk.gross.pct", { pct: tx.pct(w.gross_profit_pct) }) })];
    total = { label: t("adm.wf.grossProfit"), value: w.gross_profit };
    check("gross_profit", [w.net, -Number(w.cogs)], w.gross_profit);
  } else if (tab === "costs") {
    rows = [...cogsRows(b, tx), ...commissionRows(b, tx), ...feeRows(b, tx, tx), ...ruleRows(b, tx), ...manualRows(b, tx), ...fixedRows(b, tx)];
    const c = costTotals(w);
    total = { label: t("adm.scr.sc.costs"), value: dollars(c.total) };
    if (c.expected !== null) checks.push({ id: "costs", ok: c.total === c.expected, diff: c.expected - c.total });
    rows.push(row("costs-total", "total", t("adm.scr.sc.costs"), dollars(c.total), { sign: "= " }));
  } else if (tab === "margin") {
    rows = [row("net", "head", t("adm.wf.net"), w.net), row("cogs", "head", t("adm.wf.cogs"), w.cogs, { sign: "− " }), row("gross_profit", "head", t("adm.wf.grossProfit"), w.gross_profit, { sign: "= " }),
      row("seller_commission", "head", t("adm.wf.sellerCommission"), v.seller_commission, { sign: "− " }), row("payment_fee", "head", t("adm.wf.paymentFee"), v.payment_fee, { sign: "− " }),
      ...(v.percent_rules || []).map((r) => row(`rule:${r.key}`, "head", r.label || r.key, r.amount, { sign: "− " })),
      ...(cents(v.manual) !== 0 ? [row("manual", "head", t("adm.wf.manual"), v.manual, { sign: "− " })] : []),
      row("contribution", "total", t("adm.wf.contribution"), w.contribution, { sign: "= ", src: t("adm.brk.result.contribSrc") })];
    total = { label: t("adm.wf.contribution"), value: w.contribution };
    check("contribution", [w.gross_profit, -Number(v.seller_commission), -Number(v.payment_fee), ...(v.percent_rules || []).map((r) => -Number(r.amount)), -Number(v.manual)], w.contribution);
  } else if (tab === "result") {
    const fs = fixedSplit(b);
    const fixedParts = fs
      ? [row("fixed_salaries", "head", t("adm.f21.salaries"), dollars(fs.salaries), { sign: "− ", src: fs.registered === false && !(fs.salaries > 0) ? t("adm.f21.salaries.noneShort") : t("adm.f21.salaries.resultSrc") }),
        ...(fs.payrollTaxes ? [row("fixed_salaries_tax", "line", t("adm.f21.salaries.payrollTaxes"), dollars(fs.payrollTaxes), { lvl: 2 })] : []),
        row("fixed_others", "head", t("adm.f21.fixed.others"), dollars(fs.others), { sign: "− " }),
        row("fixed_shared", "head", t("adm.wf.fixedShared"), dollars(fs.shared), { sign: "− " })]
      : [row("fixed_own", "head", t("adm.wf.fixedOwn"), T.fixed ?? null, { sign: "− " }), row("fixed_shared", "head", t("adm.wf.fixedShared"), T.shared ?? null, { sign: "− " })];
    if (fs && fs.registered === false) fixedParts.unshift(row("salaries:none", "warn", salariesNotice(b.salaries, null, tx) || t("adm.f21.salaries.none", { period: tx.period || "" }), null, { lvl: 1, action: "fixed-accordion", line: "fixed" }));
    if (fs && !fs.ok) fixedParts.push(...adjustRows("fixed:residual", w.fixed, [dollars(fs.total)], tx));
    rows = [row("contribution", "head", t("adm.wf.contribution"), w.contribution), ...fixedParts, row("result", "total", t("adm.wf.result"), w.result, { sign: "= ", neg: w.result < 0 })];
    total = { label: t("adm.wf.result"), value: w.result };
    check("result", [w.contribution, -Number(w.fixed)], w.result);
    if (T.fixed !== undefined && T.fixed !== null && T.shared !== undefined && T.shared !== null) check("fixed", [T.fixed, T.shared], w.fixed);
  } else if (tab === "breakeven") {
    const be = num(b.explain?.break_even?.value ?? T.break_even);
    rows = [row("fixed_own", "head", t("adm.wf.fixedOwn"), T.fixed ?? null), row("fixed_shared", "head", t("adm.wf.fixedShared"), T.shared ?? null, { sign: "+ " }), row("fixed", "head", t("adm.brk.be.fixed"), w.fixed, { sign: "= " }),
      row("contribution", "head", t("adm.wf.contribution"), w.contribution), row("net", "head", t("adm.wf.net"), w.net, { src: t("adm.f21.be.revenueSrc") }),
      row("break_even", "total", t("adm.wf.breakEven"), be, { sign: "= " })];
    total = { label: t("adm.wf.breakEven"), value: be };
    if (T.fixed !== undefined && T.fixed !== null && T.shared !== undefined && T.shared !== null) check("fixed", [T.fixed, T.shared], w.fixed);
  } else if (tab === "full") {
    rows = fullRows(b, tx);
    total = { label: t("adm.wf.result"), value: w.result };
    check("result", [w.contribution, -Number(w.fixed)], w.result);
    check("contribution", [w.net, -Number(w.cogs), -Number(v.total)], w.contribution);
  }
  return { rows, total, checks, figure: figureOf(tab, b) };
}

/** «Estado completo»: la cascada entera, con todas las filas de cada línea, de arriba abajo. */
export function fullRows(b, tx) {
  const { t } = tx;
  const w = b.waterfall; const v = w.variable || {};
  const be = num(b.explain?.break_even?.value ?? b.totals?.break_even);
  const sec = (id, label) => row(`sec:${id}`, "section", label, null, { lvl: 0 });
  return [
    sec("income", t("adm.f21.sec.income")),
    ...salesRows(b, tx),
    sec("cogs", t("adm.f21.sec.cogs")),
    ...cogsRows(b, tx),
    row("gross_profit", "total", t("adm.wf.grossProfit"), w.gross_profit, { sign: "= ", src: w.gross_profit_pct == null ? null : t("adm.brk.gross.pct", { pct: tx.pct(w.gross_profit_pct) }), tab: "gross" }),
    sec("variable", t("adm.f21.sec.variable")),
    ...commissionRows(b, tx), ...feeRows(b, tx, tx), ...ruleRows(b, tx), ...manualRows(b, tx),
    row("variable_total", "total", t("adm.wf.variable"), v.total, { sign: "= ", tab: "costs" }),
    row("contribution", "total", t("adm.wf.contribution"), w.contribution, { sign: "= ", src: w.contribution_pct == null ? null : t("adm.brk.gross.pct", { pct: tx.pct(w.contribution_pct) }), tab: "margin" }),
    sec("fixed", t("adm.f21.sec.fixed")),
    ...fixedRows(b, tx),
    row("result", "total", t("adm.wf.result"), w.result, { sign: "= ", tab: "result" }),
    row("break_even", "info", t("adm.wf.breakEven"), be, { src: t("adm.f21.be.shortSrc"), tab: "breakeven" }),
  ];
}

// ───────────────────────────── Tabla mes a mes ─────────────────────────────
/** Columnas de la tabla mes a mes (todas de `by_month[].waterfall`). */
export const MONTH_COLS = [["net", "adm.wf.net", (w) => w.net], ["cogs", "adm.wf.cogs", (w) => w.cogs], ["variable", "adm.wf.variable", (w) => w.variable?.total], ["contribution", "adm.wf.contribution", (w) => w.contribution], ["fixed", "adm.wf.fixed", (w) => w.fixed], ["result", "adm.wf.result", (w) => w.result]];
/**
 * La tabla mes a mes de un intervalo: una fila por mes y la fila de total (= la cascada del período). `gap[col]` = lo que los meses NO suman
 * del total (centavos). Sin `by_month` o con un solo mes → null.
 */
export function monthTable(b) {
  const list = b?.by_month;
  if (!Array.isArray(list) || list.length < 2 || !b.waterfall) return null;
  const cols = MONTH_COLS.map(([k, label, pick]) => ({ k, label, pick }));
  const rows = list.map((r) => ({ month: r.month, cells: Object.fromEntries(cols.map((c) => [c.k, num(c.pick(r.waterfall))])), breakEven: num(r.break_even), count: r.sales_count ?? null }));
  const totalRow = Object.fromEntries(cols.map((c) => [c.k, num(c.pick(b.waterfall))]));
  const gap = Object.fromEntries(cols.map((c) => [c.k, totalRow[c.k] === null ? 0 : cents(totalRow[c.k]) - sumCents(rows.map((r) => r.cells[c.k] ?? 0))]));
  return { cols, rows, total: totalRow, breakEven: num(b.explain?.break_even?.value ?? b.totals?.break_even), gap, ok: Object.values(gap).every((x) => x === 0) };
}

// ───────────────────────────── Ventas una a una ─────────────────────────────
/** Filas por página de la lista de ventas (la misma que las demás ventanas: 50). */
export const ORDERS_PAGE = 50;
/**
 * La lista de ventas del período: la página pedida, el total de las filas listadas y el «resto» si la lista viene cortada (`truncated`) o no
 * suma el total (centavos). Sin lista (servidor de hoy) → null: la ventana lo oculta.
 */
export function ordersView(b, offset = 0, pageSize = ORDERS_PAGE) {
  const o = b?.sales?.orders;
  if (!o || !Array.isArray(o.rows)) return null;
  const rows = o.rows.map((r, i) => ({ ...r, id: r.id ?? `${r.number ?? "s"}:${i}` })); // el servidor no manda id: la fila es su número
  const cols = ["gross", "shipping", "tax", "net", "cogs"];
  const shown = Object.fromEntries(cols.map((k) => [k, sumCents(rows.map((r) => r[k] ?? 0))]));
  const totals = o.totals ? Object.fromEntries(cols.map((k) => [k, cents(o.totals[k] ?? 0)])) : null;
  // el servidor dice cuánto no listó (`omitted`); sin él, total − listado
  const rest = o.omitted ? Object.fromEntries(cols.map((k) => [k, cents(o.omitted[k] ?? 0)])) : totals ? Object.fromEntries(cols.map((k) => [k, totals[k] - shown[k]])) : null;
  const total = o.totals?.count ?? rows.length;
  const restN = Math.max(0, total - rows.length);
  // lo listado + lo omitido debe ser el total del servidor
  const closes = !totals || !rest || cols.every((k) => shown[k] + rest[k] === totals[k]);
  return { page: rows.slice(offset, offset + pageSize), all: rows, count: total, offset, truncated: Boolean(o.truncated), voided: b.sales?.reversals?.count || null, totals, shown, rest, restN, ok: closes && (!rest || !o.truncated || restN > 0) && (!rest || o.truncated || Object.values(rest).every((x) => x === 0)), cols };
}
