// ─────────────────────────────────────────────────────────────────────────────
// fiscalVectorModel.js — el modelo PURO del «Vector fiscal» (F22 · Parte P).
//
// Para qué sirve: `FiscalVector.jsx` (la ventana del Ejecutivo) y `fiscalVectorPrint.js` (el PDF) leen UNA sola respuesta del servidor
// (GET /admin/finance/fiscal-vector, lib/fiscal-vector.ts) y este archivo la ordena en un documento: ENTRADAS · IMPUESTO DE VENTA COBRADO ·
// SALIDAS (grupos y partidas) · SALDO · POR COBRAR · por tienda · mes a mes · puente a la presentación fiscal · comprobaciones.
//
// REGLA DE ORO (SPEC-F22): aquí NO se calcula contabilidad. Las cifras (centavos enteros) son del servidor; este archivo las ordena, les da
// signo y etiqueta, arma la explicación de cada cifra con SUS operandos reales (`explain.rows[id]`) y COMPRUEBA que las filas sumen su total
// (`localChecks`): si no suman, la diferencia sale a la vista, nunca se esconde. Sin dato ⇒ «sin datos» con su motivo (nunca una cifra inventada).
//
// Significado de las cifras (nunca solo color: cada fila lleva signo y etiqueta):
//   +  entrada (verde)        −  salida (rojo)        =  saldo (verde si ≥ 0, rojo si es negativo)        ○  por cobrar en la calle (ámbar, informativo)
//
// Cuándo usarlo: FiscalVector.jsx, fiscalVectorPrint.js, fiscalVectorModel.test.mjs.
// ── Mapa del módulo (F22) ──
// Usa: nada (puro; recibe `t` y los formateadores)
// Lo usan: FiscalVector.jsx, fiscalVectorPrint.js
// ─────────────────────────────────────────────────────────────────────────────
import { whyShape, monthShort, salariesNotice } from "./accountingModel.js";

/** Los grupos de SALIDAS en el orden en que se leen; un grupo que el servidor añada y aquí no se conozca va al final. */
export const GROUP_ORDER = ["cogs", "commissions", "fees", "rules", "salaries", "fixed", "manual"];
/** Tramos de antigüedad (los mismos de la pantalla de cobros). */
export const BUCKETS = ["d0_30", "d31_60", "d61_90", "d90_plus"];
/** Pestaña de la ventana de contabilidad (F21) → clave de su pestaña. */
export const TABS = ["sales", "gross", "costs", "margin", "result", "breakeven", "full"];

/** Entero o null (nunca NaN). */
const int = (v) => (v === null || v === undefined || v === "" || !Number.isFinite(Number(v)) ? null : Math.round(Number(v)));
const sum = (list) => list.reduce((a, v) => a + v, 0);

/** «fv.f.balance» (clave del servidor) → «adm.f22.f.balance» (clave del panel). */
export const panelKey = (k) => (typeof k === "string" && k.startsWith("fv.") ? `adm.f22.${k.slice(3)}` : k);

/** Texto de una clave si existe en el diccionario (con `t` que devuelve la propia clave cuando falta); si no, null. */
export function maybe(t, key) {
  if (!key) return null;
  const k = panelKey(key);
  const s = t(k);
  return s && s !== k ? s : null;
}

/** Rellena `{nombre}` con `params`; un bloque `[[ … {x} … ]]` desaparece entero si algún valor de dentro no existe. Un `{x}` suelto sin dato → «—». */
export function fill(template, params) {
  const get = (k) => (params[k] === undefined || params[k] === null || params[k] === "" ? null : String(params[k]));
  const withOpt = String(template).replace(/\[\[([\s\S]*?)\]\]/g, (_, inner) => {
    const keys = [...inner.matchAll(/\{(\w+)\}/g)].map((m) => m[1]);
    return keys.every((k) => get(k) !== null) ? inner.replace(/\{(\w+)\}/g, (__, k) => get(k)) : "";
  });
  return withOpt.replace(/\{(\w+)\}/g, (_, k) => get(k) ?? "—");
}

// ───────────────────────────── Formato de un operando ─────────────────────────────
/**
 * El valor de un operando, listo para leer: dinero ($), %, conteo, días, meses, razón, fecha o texto.
 * `tx` = { t, m (dólares → «$1,234.50»), pct }.
 */
export function operandValue(o, tx) {
  if (o.amount_cents !== undefined && o.amount_cents !== null) return tx.m(o.amount_cents / 100);
  if (o.amount !== undefined && o.amount !== null) return tx.m(o.amount);
  const v = o.value;
  if (v === null || v === undefined || v === "") return null;
  switch (o.unit) {
    case "pct": return `${Math.round(Number(v) * 10) / 10} %`;
    case "count": return String(int(v));
    case "days": return `${int(v)} ${tx.t("adm.f22.unit.days")}`;
    case "months": return String(int(v));
    case "ratio": return typeof v === "number" ? `${Math.round(v * 10000) / 100} %` : String(v);
    case "date": return String(v);
    case "text": {
      if (v === true || v === "true") return tx.t("adm.f22.yes");
      if (v === false || v === "false") return tx.t("adm.f22.no");
      return maybe(tx.t, `fv.freq.${v}`) || String(v);
    }
    default: return String(v);
  }
}

/** El nombre de un operando: el texto de los datos del dueño (descripción, regla…), su clave de traducción, la del panel o, al final, la clave. */
export function operandLabel(o, tx) {
  if (o.label) return String(o.label);
  const byKey = maybe(tx.t, o.label_key);
  if (byKey) return byKey;
  const own = maybe(tx.t, `fv.op.${o.key}`);
  if (own) return own;
  const parts = String(o.key).split(".");
  return maybe(tx.t, `fv.op.${parts[parts.length - 1]}`) || String(o.key);
}

// ───────────────────────────── El documento ─────────────────────────────
const label = (tx, row) => {
  if (row.label_key) {
    const own = maybe(tx.t, row.label_key);
    if (own) return own;
    // renglón fiscal del libro («fv.tax.rent») → el nombre que ya usa el Informe fiscal
    const m = /^fv\.tax\.(\w+)$/.exec(row.label_key);
    if (m) { const k = tx.t(`adm.fin.tax.${m[1]}`); if (k && k !== `adm.fin.tax.${m[1]}`) return k; }
  }
  if (row.label) return row.key && row.group === "fees" ? tx.methodLabel(row.label) : String(row.label);
  return String(row.key || row.id);
};

/**
 * La cifra de una fila, escrita igual en pantalla y en papel: las filas de «=» (totales y saldo) llevan su signo («−$199.74»); las de «+», «−» y «○»
 * se escriben sin signo (lo dice la columna del signo) y, si el libro trae una cifra negativa, entre paréntesis («($3.00)»: resta de lo que sumaba).
 */
export function amountText(r, m) {
  if (r.cents === null || r.cents === undefined) return "—";
  const v = r.cents / 100;
  if (r.sign === "=") return v < 0 ? `−${m(Math.abs(v))}` : m(v);
  return v < 0 ? `(${m(Math.abs(v))})` : m(v);
}

/** Una fila del documento. */
function R(id, text, cents, { sign, tone, lvl = 0, kind = "row", meta = null, items = null, hasExplain = true, provision = false } = {}) {
  return { id, label: text, cents: int(cents), sign, tone, lvl, kind, meta, items, hasExplain, provision };
}

/**
 * El documento a partir de la respuesta del servidor. `tx` = { t, m, pct, methodLabel }.
 * Devuelve secciones ya con signo, tono y la clave de su explicación; nada se suma aquí.
 */
export function buildView(fv, tx) {
  const t = tx.t;
  const exp = fv.explain?.rows || {};
  const has = (id) => Boolean(exp[id]);
  const row = (id, text, cents, o = {}) => R(id, text, cents, { hasExplain: has(id), ...o });

  // ENTRADAS
  const inflows = {
    id: "inflows",
    rows: fv.inflows.rows.map((r) => row(r.id, label(tx, r), r.amount_cents, { sign: "+", tone: "in", lvl: 1, meta: r.sales_count !== null && r.sales_count !== undefined ? t("adm.f22.salesN", { n: r.sales_count }) : null })),
    total: row("inflow.total", t("adm.f22.inflows.total"), fv.inflows.total_cents, { sign: "=", tone: "in", kind: "total" }),
    channelSplit: fv.inflows.channel_split,
  };

  // IMPUESTO DE VENTA COBRADO (no es ingreso: se remite al estado)
  const pt = fv.pass_through;
  const tax = {
    id: "tax",
    total: row("tax.total", t("adm.f22.tax.total"), pt.sales_tax_cents, { sign: "−", tone: "out", kind: "total" }),
    taxable: row("tax.taxable", t("adm.f22.tax.taxable"), pt.taxable_sales_cents, { sign: "·", tone: "memo", lvl: 1 }),
    exempt: row("tax.exempt", t("adm.f22.tax.exempt"), pt.exempt_sales_cents, { sign: "·", tone: "memo", lvl: 1 }),
    byMonth: pt.by_month.map((x) => ({ month: x.month, cents: x.amount_cents })),
  };

  // SALIDAS
  const groups = [...fv.outflows.groups].sort((a, b) => {
    const ia = GROUP_ORDER.indexOf(a.key), ib = GROUP_ORDER.indexOf(b.key);
    return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib);
  }).map((g) => {
    const isFixed = g.key === "fixed" || g.key === "salaries";
    const rows = g.rows.map((r) => {
      const rr = { ...r, group: g.key };
      const items = Array.isArray(r.items) ? r.items.map((it) => row(`out.${g.key === "salaries" ? "salaries" : g.key === "manual" ? "manual" : "fixed"}.item.${it.id}`, it.description || it.id, it.amount_cents, {
        sign: "−", tone: "out", lvl: 3, meta: it.shared ? t("adm.f22.item.shared", { pct: it.share_pct ?? "—" }) : it.owner_store || null,
      })) : null;
      return row(r.id, label(tx, rr), r.amount_cents, {
        sign: "−", tone: "out", lvl: 2, items,
        provision: Boolean(r.provision), meta: r.pct !== undefined && r.pct !== null ? `${Math.round(Number(r.pct) * 10) / 10} %` : null,
      });
    });
    return {
      id: g.id, key: g.key, label: maybe(t, g.label_key) || String(g.key), tab: g.tab || "costs", provision: Boolean(g.provision), always: g.key === "salaries",
      registered: g.registered !== false, missingMonths: g.missing_months || [], warningKey: g.warning_key || null,
      notice: g.key === "salaries" && g.registered === false ? salariesNotice(fv.salaries, g, tx) : null,
      rows, subtotal: row(g.id, maybe(t, g.label_key) || String(g.key), g.subtotal_cents, { sign: "−", tone: "out", kind: "group" }),
      isFixed,
    };
  });
  const outflows = { id: "outflows", groups, total: row("out.total", t("adm.f22.outflows.total"), fv.outflows.total_cents, { sign: "=", tone: "out", kind: "total" }) };

  // SALDO
  const neg = fv.balance.negative === true || fv.balance.amount_cents < 0;
  const balance = {
    ...row("balance", neg ? t("adm.f22.balance.neg") : t("adm.f22.balance.pos"), fv.balance.amount_cents, { sign: "=", tone: neg ? "neg" : "pos", kind: "balance" }),
    negative: neg, marginPct: fv.balance.margin_pct,
    margin: row("balance.margin", t("adm.f22.balance.margin"), null, { sign: "·", tone: "memo", lvl: 1 }),
    breakEven: fv.balance.break_even,
  };

  // POR COBRAR (ámbar)
  const rv = fv.receivables;
  let receivables;
  if (!rv || rv.available === false) {
    receivables = { available: false, reason: rv?.reason || "not_read" };
  } else {
    receivables = {
      available: true, asof: rv.asof,
      period: row("rec.period", t("adm.f22.rec.period"), rv.period.total_cents, { sign: "○", tone: "rec", kind: "total", meta: t("adm.f22.salesN", { n: rv.period.count }) }),
      street: row("rec.street", t("adm.f22.rec.street"), rv.street.total_cents, { sign: "○", tone: "rec", kind: "total", meta: t("adm.f22.salesN", { n: rv.street.count }) }),
      buckets: rv.period.buckets.map((b) => row(`rec.period.${b.key}`, t(`adm.f4.ag.b.${b.key}`), b.cents, { sign: "○", tone: "rec", lvl: 1, meta: t("adm.f22.salesN", { n: b.count }) })),
      streetBuckets: rv.street.buckets.map((b) => ({ key: b.key, label: t(`adm.f4.ag.b.${b.key}`), cents: b.cents, count: b.count })),
      stores: rv.period.by_store.map((s) => row(`rec.store.${s.store_id}`, [s.code, s.name].filter(Boolean).join(" · "), s.total_cents, { sign: "○", tone: "rec", lvl: 1, meta: t("adm.f22.salesN", { n: s.count }) })),
      collected: row("rec.collected", t("adm.f22.rec.collected"), rv.collected.amount_cents, { sign: "·", tone: "memo", lvl: 1 }),
      collectedAvailable: rv.collected.available, collectedReason: rv.collected.reason,
      relation: rv.relation, relationRow: row("rec.relation", t("adm.f22.rec.relation"), rv.relation.receivable_cents, { sign: "○", tone: "rec", kind: "total" }),
      insurers: rv.insurers.available ? { available: true, rows: rv.insurers.rows.map((x) => row(`rec.insurer.${x.key}`, x.payer || x.key, x.total_cents, { sign: "○", tone: "rec", lvl: 1, meta: t("adm.f22.claimsN", { n: x.count }), hasExplain: false })), total: row("rec.insurers", t("adm.f22.rec.insurers"), rv.insurers.street.total_cents, { sign: "○", tone: "rec", kind: "total" }) } : { available: false, reason: rv.insurers.reason },
      people: rv.people && rv.people.rows.length ? rv.people : null,
      check: rv.check,
    };
  }

  // Por tienda y mes a mes
  const stores = fv.by_store ? fv.by_store.map((s) => ({ ...s, ex: has(`store.${s.id}`), name: [s.code, s.name].filter(Boolean).join(" · ") })) : null;
  const months = fv.by_month.map((m) => ({ ...m, ex: has(`month.${m.month}`) }));

  // Puente
  const br = fv.bridge;
  const bridge = {
    start: row("bridge.start", t("adm.f22.bridge.start"), br.start.balance_cents, { sign: "=", tone: br.start.balance_cents < 0 ? "neg" : "pos", kind: "total" }),
    steps: br.steps.map((s) => row(s.id, maybe(t, s.label_key) || s.key, s.delta_cents, { sign: "+", tone: "adj", lvl: 1 })),
    end: row("bridge.end", t("adm.f22.bridge.end"), br.end.net_income_cents, { sign: "=", tone: br.end.net_income_cents < 0 ? "neg" : "pos", kind: "total" }),
    fiscal: br.fiscal, diff: br.diff_cents,
  };

  const view = { inflows, tax, outflows, balance, receivables, stores, months, bridge, salaries: fv.salaries, disclaimer: maybe(t, fv.disclaimer_key) || t("adm.f22.disclaimer") };
  view.checks = allChecks(fv, view);
  view.notes = noteNumbers(view);
  return view;
}

// ───────────────────────────── Notas numeradas (PDF) ─────────────────────────────
/** Todas las filas con cifra del documento (planas), para buscar por id. */
function allRows(view) {
  const out = [view.inflows.total, ...view.inflows.rows, view.tax.total, view.tax.taxable, view.tax.exempt];
  for (const g of view.outflows.groups) out.push(g.subtotal, ...g.rows, ...g.rows.flatMap((r) => r.items || []));
  out.push(view.outflows.total, view.balance, view.balance.margin, view.bridge.start, ...view.bridge.steps, view.bridge.end);
  if (view.receivables.available) {
    const r = view.receivables;
    out.push(r.period, r.street, r.collected, r.relationRow, ...r.buckets, ...r.stores, ...(r.insurers.available ? [r.insurers.total, ...r.insurers.rows] : []));
  }
  return out.filter(Boolean);
}

/**
 * (F23) El plan del anexo «Cómo se calcula cada cifra», COMPACTO: una nota por total, subtotal y grupo; las filas hoja (las que componen un total) van
 * agrupadas en una tabla bajo la nota de su grupo, cada una con su explicación de una línea. Solo cifras REALES del servidor (`explain.rows`).
 * Devuelve { sections, noteOf, owner }:
 *   · sections: [{ n, id, title, value, tone, sign, e (explainOf de la cabecera o null), intro, hideOperands, leaves: [{ id, label, value, lvl, e }] }]
 *   · noteOf: id de fila → n de la nota que la explica (una hoja apunta a la nota de su grupo)
 *   · owner: id de fila → true si ESA fila es la cabecera de su nota (lleva el ancla del enlace de vuelta)
 */
export function annexPlan(fv, view, tx) {
  const t = tx.t, m = tx.m;
  const sections = [], noteOf = {}, owner = {};
  const rows = new Map(allRows(view).map((r) => [r.id, r]));
  const has = (id) => Boolean(fv.explain?.rows?.[id]);
  const val = (r) => (r && r.cents !== null && r.cents !== undefined ? amountText(r, m) : "—");
  const add = ({ id, title, headRow = null, intro = null, leafRows = [], tone = "none", sign = "", value = null }) => {
    const e = has(id) ? explainOf(fv, id, tx) : null;
    const leaves = leafRows.filter((r) => r && has(r.id)).map((r) => ({ id: r.id, label: r.label, value: val(r), lvl: r.lvl || 0, e: explainOf(fv, r.id, tx) }));
    if (!e && !leaves.length) return;
    const n = sections.length + 1;
    const sec = { n, id, title, value: value ?? val(headRow), tone: headRow?.tone || tone, sign: headRow?.sign || sign, e, intro, leaves, hideOperands: Boolean(e && e.formulaKey === "fv.f.sum_rows" && leaves.length >= e.operands.length) };
    sections.push(sec);
    if (e) { noteOf[id] = n; owner[id] = true; }
    leaves.forEach((l) => { noteOf[l.id] = n; });
  };
  const R = (id) => rows.get(id);
  add({ id: "inflow.total", title: t("adm.f22.sec.inflows"), headRow: view.inflows.total, leafRows: view.inflows.rows });
  add({ id: "tax.total", title: t("adm.f22.sec.tax"), headRow: view.tax.total, leafRows: [view.tax.taxable, view.tax.exempt] });
  for (const g of view.outflows.groups) {
    const leaf = [];
    g.rows.forEach((r) => { leaf.push(r); (r.items || []).forEach((i) => leaf.push(i)); });
    add({ id: g.id, title: g.label, headRow: g.subtotal, leafRows: leaf });
  }
  add({ id: "out.total", title: t("adm.f22.sec.outflows"), headRow: view.outflows.total });
  add({ id: "balance", title: view.balance.label, headRow: view.balance, leafRows: [view.balance.margin, R("balance.break_even") || { id: "balance.break_even", label: t("adm.f22.balance.breakEven"), cents: view.balance.breakEven?.value_cents ?? null, sign: "·", lvl: 1 }] });
  if (view.receivables.available) {
    const r = view.receivables;
    add({ id: "rec.period", title: t("adm.f22.rec.period"), headRow: r.period, leafRows: [...r.buckets, ...r.stores] });
    add({ id: "rec.collected", title: t("adm.f22.rec.collected"), headRow: r.collected });
    add({ id: "rec.street", title: t("adm.f22.rec.street"), headRow: r.street });
    add({ id: "rec.relation", title: t("adm.f22.rec.relation"), headRow: r.relationRow });
    if (r.insurers.available) add({ id: "rec.insurers", title: t("adm.f22.rec.insurers"), headRow: r.insurers.total, leafRows: r.insurers.rows });
  }
  const mk = (id, label, cents, negative) => ({ id, label, cents, sign: "=", lvl: 1, tone: negative ? "neg" : "pos" });
  if (view.stores) add({ id: "section.stores", title: t("adm.f22.sec.stores"), intro: t("adm.f23.annex.stores"), value: "", leafRows: view.stores.filter((s) => s.ex).map((s) => mk(`store.${s.id}`, s.name, s.balance_cents, s.negative)) });
  add({ id: "section.months", title: t("adm.f22.sec.months"), intro: t("adm.f23.annex.months"), value: "", leafRows: view.months.filter((x) => x.ex).map((x) => mk(`month.${x.month}`, x.month, x.balance_cents, x.negative)) });
  add({ id: "bridge.end", title: t("adm.f22.sec.bridge"), headRow: view.bridge.end, leafRows: [view.bridge.start, ...view.bridge.steps] });
  return { sections, noteOf, owner };
}

/** El número de nota de cada fila (hojas → la nota de su grupo). Se conserva para la columna de nota del Excel y las pruebas. */
export function noteNumbers(view, fv = null, tx = null) {
  if (fv && tx) return annexPlan(fv, view, tx).noteOf;
  const order = [];
  const add = (r) => { if (r && r.hasExplain && !order.includes(r.id)) order.push(r.id); };
  view.inflows.rows.forEach(add); add(view.inflows.total);
  add(view.tax.total); add(view.tax.taxable); add(view.tax.exempt);
  for (const g of view.outflows.groups) { g.rows.forEach((r) => { add(r); (r.items || []).forEach(add); }); add(g.subtotal); }
  add(view.outflows.total); add(view.balance); add(view.balance.margin);
  const out = {};
  order.forEach((id, i) => { out[id] = i + 1; });
  return out;
}

// ───────────────────────────── Resúmenes de las secciones (F23) ─────────────────────────────
/** «12.4 %» de a sobre b (presentación; null si no hay base). */
const pctOf = (a, b) => (b ? `${Math.round((Number(a) / Number(b)) * 1000) / 10} %` : null);
/** Pastilla de resumen (la del acordeón): { label?, value, tone?, strong? }. */
const pill = (value, tone, strong = false, label = "") => ({ label, value, tone, strong });
const plural = (t, base, n) => t(`${base}.${n === 1 ? "one" : "other"}`, { n });

/**
 * El RESUMEN de cada sección del documento (cabecera del acordeón y línea bajo la banda del PDF): total con signo y color, cuántas filas y una frase
 * corta. Todo sale de las cifras que el servidor ya entregó; los porcentajes son de presentación (nunca un total nuevo).
 * Devuelve { inflows, tax, outflows, groups: {id}, receivables, stores, months, bridge, checks }, cada uno { pills: [...], text }.
 */
export function buildSummaries(fv, view, tx) {
  const { t, m } = tx;
  const signed = (r) => `${r.sign} ${amountText(r, m)}`;
  const net = fv.balance?.cascade?.net_cents ?? null;
  const out = {};
  const mkS = (pills) => ({ pills, text: pills.map((p) => `${p.label ? `${p.label} ` : ""}${p.value}`).join(" · ") });
  // ENTRADAS
  const inRows = view.inflows.rows;
  const salesN = inRows.reduce((a, r) => a + (Number(fv.inflows.rows.find((x) => x.id === r.id)?.sales_count) || 0), 0);
  const parts = inRows.filter((r) => r.cents).map((r) => `${r.label} ${pctOf(r.cents, view.inflows.total.cents)}`);
  out.inflows = mkS([pill(signed(view.inflows.total), "good", true), pill(plural(t, "adm.f23.sum.rows", inRows.length)), pill([salesN ? plural(t, "adm.f23.sum.sales", salesN) : null, parts.length ? parts.join(" · ") : null].filter(Boolean).join(" · ") || t("adm.f23.sum.none"), "muted")]);
  // IMPUESTO
  out.tax = mkS([pill(signed(view.tax.total), "bad", true), pill(plural(t, "adm.f23.sum.rows", 2)), pill(t("adm.f23.sum.tax", { a: amountText(view.tax.taxable, m), b: amountText(view.tax.exempt, m) }), "muted")]);
  // SALIDAS
  const groups = view.outflows.groups;
  const big = groups.slice().sort((a, b) => (b.subtotal.cents || 0) - (a.subtotal.cents || 0))[0];
  out.outflows = mkS([pill(signed(view.outflows.total), "bad", true), pill(plural(t, "adm.f23.sum.groups", groups.length)), ...(big && big.subtotal.cents ? [pill(t("adm.f23.sum.biggest", { label: big.label, pct: pctOf(big.subtotal.cents, view.outflows.total.cents) }), "muted")] : [])]);
  out.groups = {};
  for (const g of groups) {
    const n = g.rows.length;
    const itemsN = g.rows.reduce((a, r) => a + (r.items ? r.items.length : 0), 0);
    const ofNet = net ? pctOf(g.subtotal.cents, net) : null;
    const ofOut = pctOf(g.subtotal.cents, view.outflows.total.cents);
    let phrase;
    if (g.key === "commissions") phrase = t("adm.f23.sum.g.commissions", { n, pct: ofNet || "—" });
    else if (g.key === "cogs") phrase = t("adm.f23.sum.g.cogs", { n, pct: ofNet || "—" });
    else if (g.key === "fees") phrase = t("adm.f23.sum.g.fees", { n, pct: ofNet || "—" });
    else if (g.key === "rules") phrase = t("adm.f23.sum.g.rules", { n, pct: ofNet || "—" });
    else if (g.key === "salaries") {
      // Con sueldos sólo en ALGUNAS tiendas se dice lo descontado y en cuáles faltan; «sin salarios registrados» a secas sólo cuando el subtotal es cero.
      const lack = (Array.isArray(fv.salaries?.by_store) ? fv.salaries.by_store : []).filter((x) => x && x.registered === false).map((x) => x.code || x.id).filter(Boolean);
      const some = t("adm.f23.sum.g.salaries", { n: itemsN || n, pct: ofOut || "—" });
      phrase = g.registered ? some : (g.subtotal.cents || 0) > 0 ? `${some} · ${lack.length ? t("adm.f23b.sum.g.salariesLack", { stores: lack.join(", ") }) : t("adm.f23b.sum.g.salariesLackSome")}` : t("adm.f23.sum.g.salariesNone");
    }
    else if (g.key === "fixed") phrase = t("adm.f23.sum.g.fixed", { n, pct: ofOut || "—" });
    else if (g.key === "manual") phrase = t("adm.f23.sum.g.manual", { n, pct: ofOut || "—" });
    else phrase = t("adm.f23.sum.g.other", { n, pct: ofOut || "—" });
    out.groups[g.id] = mkS([pill(signed(g.subtotal), "bad", true), pill(plural(t, "adm.f23.sum.rows", n)), pill(phrase, "muted")]);
  }
  // POR COBRAR
  const rec = view.receivables;
  const relPct = rec.available && rec.relation && rec.relation.receivable_pct !== undefined && rec.relation.receivable_pct !== null ? `${rec.relation.receivable_pct} %` : null;
  out.receivables = rec.available
    ? mkS([pill(signed(rec.period), "warn", true), pill(plural(t, "adm.f23.sum.sales", Number(fv.receivables?.period?.count) || 0)), pill(relPct ? t("adm.f23.sum.rec", { pct: relPct }) : t("adm.f23.sum.recNoPct"), "muted")])
    : mkS([pill(t("adm.f22.noData"), "warn", true), pill((() => { const k = `adm.f22.reason.${rec.reason}`; const x = t(k); return x === k ? String(rec.reason) : x; })(), "muted")]);
  // POR TIENDA / MES A MES
  const negN = (list) => list.filter((x) => x.negative).length;
  const balPill = pill(`= ${amountText({ sign: "=", cents: view.balance.cents }, m)}`, view.balance.negative ? "bad" : "good", true);
  if (view.stores) out.stores = mkS([balPill, pill(plural(t, "adm.f23.sum.stores", view.stores.length)), pill(negN(view.stores) ? t("adm.f23.sum.negN", { n: negN(view.stores) }) : t("adm.f23.sum.allPos"), "muted")]);
  out.months = mkS([balPill, pill(plural(t, "adm.f23.sum.months", view.months.length)), pill(negN(view.months) ? t("adm.f23.sum.negN", { n: negN(view.months) }) : t("adm.f23.sum.allPos"), "muted")]);
  // PUENTE
  out.bridge = mkS([pill(signed(view.bridge.end), view.bridge.end.cents < 0 ? "bad" : "good", true), pill(plural(t, "adm.f23.sum.steps", view.bridge.steps.length)), pill(view.bridge.diff === 0 ? t("adm.f23.sum.bridgeOk", { v: m(view.bridge.fiscal.net_income_cents / 100) }) : t("adm.f22.bridge.diffBad", { v: m(view.bridge.diff / 100) }), view.bridge.diff === 0 ? "muted" : "bad")]);
  // COMPROBACIONES
  const ck = view.checks;
  out.checks = mkS([pill(ck.ok ? t("adm.f23.sum.checksOk") : t("adm.f22.check.bad", { n: ck.failed.length, total: ck.count }), ck.ok ? "good" : "bad", true), pill(plural(t, "adm.f23.sum.checks", ck.count)), ...(ck.warnings.length ? [pill(t("adm.f22.check.warn", { n: ck.warnings.length }), "warn")] : [])]);
  return out;
}

// ───────────────────────────── La explicación de una cifra ─────────────────────────────
/**
 * La explicación de la fila `id`: la fórmula en palabras con las cifras REALES (de `explain.rows[id].operands`), los operandos uno a uno y la
 * ventana de contabilidad (F21) donde se ve. Sin entrada del servidor ⇒ `missing: true` (nada genérico).
 */
export function explainOf(fv, id, tx) {
  const e = fv.explain?.rows?.[id];
  if (!e) return { id, missing: true, sentence: null, operands: [], ref: null, resultCents: null };
  const params = {};
  for (const o of e.operands) {
    const v = operandValue(o, tx);
    if (v !== null) params[o.key] = v;
  }
  params.result = e.result_cents === null || e.result_cents === undefined ? null : tx.m(e.result_cents / 100);
  params.rows = e.operands.filter((o) => o.amount_cents !== undefined && o.amount_cents !== null).length;
  const template = maybe(tx.t, e.formula_key);
  const sentence = template ? fill(template, params) : null;
  return {
    id, missing: false, formulaKey: e.formula_key, sentence,
    operands: e.operands.map((o) => ({ key: o.key, label: operandLabel(o, tx), value: operandValue(o, tx), cents: o.amount_cents ?? null, money: o.amount_cents !== undefined && o.amount_cents !== null })),
    ref: e.rows_ref || null, resultCents: e.result_cents ?? null,
  };
}

/** La ventana de contabilidad (F21) a la que lleva una explicación: pestaña, tienda y período. Pestañas desconocidas → «full». */
export function accountingTarget(ref, range) {
  if (!ref) return null;
  return { tab: TABS.includes(ref.tab) ? ref.tab : "full", store: ref.store ?? null, range: { from: ref.from || range.from, to: ref.to || range.to } };
}

/** Las filas que componen una cifra, para la lista «Lo que la compone» de la explicación (id de fila → hijas con su cifra). */
export function partsOf(view, id) {
  const pick = (rows) => rows.filter(Boolean).map((r) => ({ id: r.id, label: r.label, cents: r.cents, sign: r.sign, tone: r.tone, hasExplain: r.hasExplain }));
  if (id === "inflow.total") return pick(view.inflows.rows);
  if (id === "out.total") return pick(view.outflows.groups.map((g) => g.subtotal));
  // En el saldo cada parte lleva el signo con que ENTRA en la resta (entradas +, impuesto −, salidas −), no el «=» de su propio total.
  if (id === "balance") return pick([view.inflows.total, view.tax.total, view.outflows.total]).map((p, i) => ({ ...p, sign: i === 0 ? "+" : "−" }));
  for (const g of view.outflows.groups) {
    if (g.id === id) return pick(g.rows);
    for (const r of g.rows) if (r.id === id && r.items) return pick(r.items);
  }
  if (id === "rec.period") return pick(view.receivables.buckets || []);
  if (id === "bridge.end") return pick([view.bridge.start, ...view.bridge.steps]);
  return [];
}

// ───────────────────────────── Comprobaciones ─────────────────────────────
/**
 * Las comprobaciones DE ESTA PANTALLA: que las filas que se ven sumen su total (centavos enteros). Las identidades contra la cascada, el estado y las
 * demás ventanas las evalúa el servidor (`explain.checks`); aquí solo se vigila que lo pintado sea lo que se recibió.
 */
export function localChecks(view) {
  const out = [];
  const add = (id, labelKey, expected, actual) => out.push({ id, label_key: labelKey, kind: "screen", expected_cents: expected, actual_cents: actual, diff_cents: actual - expected, ok: actual === expected });
  add("screen.inflows", "adm.f22.check.screen.inflows", view.inflows.total.cents, sum(view.inflows.rows.map((r) => r.cents ?? 0)));
  for (const g of view.outflows.groups) add(`screen.group.${g.key}`, "adm.f22.check.screen.group", g.subtotal.cents, sum(g.rows.map((r) => r.cents ?? 0)));
  add("screen.outflows", "adm.f22.check.screen.outflows", view.outflows.total.cents, sum(view.outflows.groups.map((g) => g.subtotal.cents ?? 0)));
  add("screen.balance", "adm.f22.check.screen.balance", view.balance.cents, view.inflows.total.cents - view.tax.total.cents - view.outflows.total.cents);
  if (view.stores) {
    add("screen.stores.balance", "adm.f22.check.screen.stores", view.balance.cents, sum(view.stores.map((s) => s.balance_cents)));
  }
  add("screen.months.balance", "adm.f22.check.screen.months", view.balance.cents, sum(view.months.map((m) => m.balance_cents)));
  if (view.receivables.available) add("screen.rec.buckets", "adm.f22.check.screen.rec", view.receivables.period.cents, sum(view.receivables.buckets.map((b) => b.cents ?? 0)));
  add("screen.bridge", "adm.f22.check.screen.bridge", view.bridge.end.cents, view.bridge.start.cents + sum(view.bridge.steps.map((s) => s.cents ?? 0)));
  return out;
}

function allChecks(fv, view) {
  const server = (Array.isArray(fv.explain?.checks) ? fv.explain.checks : []).map((c) => ({ ...c, kind: c.kind || "identity" }));
  const local = localChecks(view);
  const list = [...server, ...local];
  // `data` (cobros contra ventas) depende de datos de fuera del libro: si no cuadra es un AVISO, no un error del sistema.
  const failed = list.filter((c) => !c.ok && c.kind !== "data");
  const warnings = list.filter((c) => !c.ok && c.kind === "data");
  return { list, failed, warnings, ok: failed.length === 0, count: list.length, serverCount: server.length };
}

/** El nombre legible de una comprobación (el renglón fiscal de «tax_line.<k>» se añade). */
export function checkLabel(c, t) {
  const base = maybe(t, c.label_key) || c.label_key || c.id;
  const m = /^tax_line\.(\w+)$/.exec(c.id);
  if (!m) return base;
  const k = t(`adm.fin.tax.${m[1]}`);
  return `${base} — ${k && k !== `adm.fin.tax.${m[1]}` ? k : m[1]}`;
}

// ───────────────────────────── Período y consulta ─────────────────────────────
/** Meses «YYYY-MM» de dos fechas «YYYY-MM-DD» (o ya meses), acotados a `max` meses hacia atrás desde el final. */
export function monthsOfDates(from, to, max = 24) {
  const f = String(from || "").slice(0, 7), e = String(to || "").slice(0, 7);
  if (!/^\d{4}-\d{2}$/.test(f) || !/^\d{4}-\d{2}$/.test(e) || f > e) return null;
  const [fy, fm] = f.split("-").map(Number), [ey, em] = e.split("-").map(Number);
  const n = (ey - fy) * 12 + (em - fm) + 1;
  if (n <= max) return { from: f, to: e };
  const idx = ey * 12 + (em - 1) - (max - 1);
  return { from: `${Math.floor(idx / 12)}-${String((idx % 12) + 1).padStart(2, "0")}`, to: e };
}

/** ¿Es la respuesta de un servidor que ya habla F22? */
export const isFiscalVector = (fv) => Boolean(fv && fv.inflows && fv.outflows && fv.balance && fv.explain && Array.isArray(fv.by_month));

/** Las filas planas para exportar (Excel / CSV): una por cifra con su signo, en el orden del papel. */
export function flatRows(view, tx) {
  const t = tx.t;
  const out = [];
  const push = (r, section, extra = {}) => { if (r) out.push({ section, label: r.label, sign: r.sign, value: r.cents === null ? null : r.cents / 100, note: view.notes[r.id] || "", ...extra }); };
  const S = (k) => t(`adm.f22.sec.${k}`);
  view.inflows.rows.forEach((r) => push(r, S("inflows"))); push(view.inflows.total, S("inflows"));
  push(view.tax.total, S("tax")); push(view.tax.taxable, S("tax")); push(view.tax.exempt, S("tax"));
  for (const g of view.outflows.groups) {
    g.rows.forEach((r) => { push(r, S("outflows")); (r.items || []).forEach((i) => push(i, S("outflows"))); });
    push({ ...g.subtotal, label: `${t("adm.f22.subtotal")} ${g.label}` }, S("outflows"));
  }
  push(view.outflows.total, S("outflows"));
  push(view.balance, S("balance"));
  if (view.receivables.available) {
    push(view.receivables.period, S("receivables")); view.receivables.buckets.forEach((r) => push(r, S("receivables")));
    view.receivables.stores.forEach((r) => push(r, S("receivables"))); push(view.receivables.street, S("receivables")); push(view.receivables.collected, S("receivables"));
  }
  return out;
}

// ───────────────────────────── «Por qué es negativo» (F23) ─────────────────────────────
/**
 * Por qué una cifra es negativa, con cifras que el servidor YA entrega (nada contable nuevo: se ordenan y se les pone un porcentaje de presentación).
 *  - id «balance» / «balance.margin» / «balance.break_even»: los grupos de salidas de mayor a menor, cada uno con su % de las entradas netas
 *    (`balance.cascade.net_cents`), y lo que falta para el punto de equilibrio (`break_even.gap_cents`, `value_cents`).
 *  - id «store.<id>» / «month.<mes>»: el costo de lo vendido, los variables y los fijos de su `explain` (operandos), de mayor a menor.
 * Devuelve null si la cifra no es negativa o el servidor no trae con qué explicarlo.
 * @returns {{ base: number|null, reasons: Array<{key:string,label:string,cents:number,pct:string|null}>, gap: {cents:number, breakEven:number|null}|null }|null}
 */
export function whyNegative(fv, view, id, tx) {
  if (id === "balance" || id === "balance.margin" || id === "balance.break_even") {
    if (!(fv.balance.amount_cents < 0)) return null;
    const base = fv.balance.cascade?.net_cents ?? null;
    const be = fv.balance.break_even;
    return whyShape({
      base, outs: view.outflows.groups.map((g) => ({ key: g.id, label: g.label, cents: g.subtotal.cents })),
      breakEven: be ? { gapCents: be.gap_cents ?? null, valueCents: be.value_cents ?? null, perDay: be.per_day_left ?? null } : null,
    });
  }
  if (/^(store|month)\./.test(id)) {
    const e = fv.explain?.rows?.[id];
    if (!e || !(Number(e.result_cents) < 0)) return null;
    const op = (k) => e.operands.find((o) => o.key === k)?.amount_cents;
    const inflows = op("inflows"), tax = op("sales_tax");
    const base = inflows !== undefined && tax !== undefined ? inflows - tax : null;
    // El punto de equilibrio de una tienda o mes sólo se muestra si el servidor lo entrega entre sus operandos (`break_even` y `gap`); si no, no se calcula:
    // queda el enlace a la ventana de contabilidad, que sí lo trae.
    const beV = op("break_even"), beGap = op("gap");
    return whyShape({ base, outs: ["cogs", "variable", "fixed"].map((k) => ({ key: k, label: tx.t(`adm.f23.why.op.${k}`), cents: op(k) || 0 })), breakEven: beV !== undefined && beGap !== undefined ? { valueCents: beV, gapCents: beGap, perDay: null } : null });
  }
  return null;
}

export { monthShort, salariesNotice };
