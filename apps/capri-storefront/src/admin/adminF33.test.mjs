// F33 · invoice de tienda: totales en centavos, anuladas fuera, numeración, período, lectura completa y versión sin costos.
import test from "node:test";
import assert from "node:assert/strict";
import { buildInvoice, fetchAllEconomics, fetchAllSales, footNotes, invoiceBodyHtml, invoiceCsv, invoiceCss, invoiceNumber, invoiceRange, invoiceSheets, summaryLines } from "./storeInvoice.js";
import { buildXlsx } from "./exportXlsx.js";
import PART from "../i18n/parts/f33-invoice.js";

const tr = (lang) => (k, p) => String(PART[lang][k] ?? k).replace(/\{(\w+)\}/g, (m, x) => (p && x in p ? p[x] : m));
const t = tr("es");
const sale = (n, o = {}) => ({ id: `s${n}`, number: `Op1-${String(n).padStart(6, "0")}`, created_at: `2026-12-${String(n).padStart(2, "0")}T18:00:00.000Z`, status: "completed", list: 100, discount: 0, total: 108.25, paid: 108.25, insurance: 0, balance: 0, customer_name: `Paciente Secreto ${n}`, frame_brand: "Capri", frame_model: "CP-1", frame_color: "Negro", lens_summary: { es: "Monofocal · CR-39 · AR", en: "Single vision · CR-39 · AR" }, items: "CP-1", ...o });
const row = (n, o = {}) => ({ sale_id: `s${n}`, tax: 8.25, cost: 30.1, profit: 60.2, missing_cost: false, waterfall: { cogs: 30.1 }, ...o });
const econ = (rows, profit = true) => ({ access: { profit }, bySale: new Map(rows.map((r) => [r.sale_id, r])) });
const SALES = [sale(3, { total: 0.1, list: 0.1, paid: 0.1 }), sale(1), sale(2, { total: 0.2, list: 0.2, paid: 0.2 }), sale(4, { status: "voided", total: 999, list: 999, paid: 0 })];
const ECON = econ([row(1), row(2, { tax: 0, cost: 0.07, profit: 0.13, waterfall: { cogs: 0.07 } }), row(3, { tax: 0, cost: 0.03, profit: 0.07, waterfall: { cogs: 0.03 } }), row(4)]);
const build = (o) => buildInvoice({ sales: SALES, econ: ECON, lang: "es", t, ...o });
const FORBIDDEN = /costo|\bcost\b|ganancia|profit|margen|\bmargin\b/i;
const HEAD = [["Tienda", "Op1 · Fry"], ["Número", "INV-Op1-202612"]];

test("totales en centavos enteros; anuladas fuera y aparte; orden por fecha", () => {
  const m = build({ withCost: true });
  assert.deepEqual(m.rows.map((r) => r.number), ["Op1-000001", "Op1-000002", "Op1-000003"]);
  assert.equal(m.totals.count, 3);
  assert.equal(m.totals.total, 10855);
  assert.equal(m.totals.paid, 10855);
  assert.equal(m.totals.tax, 825);
  assert.equal(m.totals.subtotal - m.totals.discount + m.totals.tax, m.totals.total);
  assert.equal(m.totals.cost, 3020);
  assert.equal(m.totals.profit, 6040);
  assert.equal(m.totals.margin, Math.round((6040 / 10855) * 1000) / 10);
  assert.equal(m.voided.length, 1);
  assert.equal(m.voided[0].total, 99900);
  assert.ok(!("cost" in m.voided[0]));
});

test("descuento, seguro y saldo: el pie cuadra", () => {
  const s = sale(1, { list: 200, discount: 20, total: 194.85, paid: 50, insurance: 100, balance: 44.85 });
  const m = buildInvoice({ sales: [s], econ: econ([row(1, { tax: 14.85 })]), t });
  assert.equal(m.totals.total, m.totals.subtotal - m.totals.discount + m.totals.tax);
  assert.equal(m.totals.total, m.totals.paid + m.totals.insurance + m.totals.balance);
  assert.ok(summaryLines(m, t).some((l) => l.key === "insurance" && l.value === 10000));
});

test("sin costo registrado: nunca 0 inventado; incompleto se marca; los dos se avisan", () => {
  const m = buildInvoice({ sales: [sale(1), sale(2), sale(3), sale(5)], econ: econ([row(1), row(2, { missing_cost: true, cost: 0, waterfall: { cogs: 0 } }), row(3, { missing_cost: true, cost: 12, waterfall: { cogs: 12 } })]), withCost: true, t });
  const by = Object.fromEntries(m.rows.map((r) => [r.number.slice(-1), r]));
  assert.equal(by[2].cost, null);
  assert.equal(by[5].cost, null);
  assert.equal(by[2].profit, null);
  assert.equal(by[3].cost, 1200);
  assert.equal(m.totals.cost, 4210);
  assert.equal(m.totals.profit, 12040);
  assert.equal(m.totals.noCost, 2);
  assert.equal(m.totals.partialCost, 1);
  assert.equal(m.checks.taxComputed, 1);
  const html = invoiceBodyHtml(m, { t, lang: "es" });
  assert.equal(html.split(">sin costo registrado<").length - 1, 2);
  assert.ok(footNotes(m, t, "es").some((n) => n.includes("2 venta(s) sin costo registrado")));
});

test("subtotal que no cuadra con el impuesto registrado: manda el impuesto y se avisa", () => {
  const m = buildInvoice({ sales: [sale(1, { list: 108.25, total: 108.25 })], econ: econ([row(1)]), t });
  assert.equal(m.rows[0].tax, 825);
  assert.equal(m.rows[0].subtotal, 10000);
  assert.equal(m.checks.taxAdjusted, 1);
});

test("sin permiso de costos no hay versión con costos aunque se pida", () => {
  const m = build({ withCost: true, econ: econ([...ECON.bySale.values()], false) });
  assert.equal(m.withCost, false);
  assert.ok(m.rows.every((r) => !("cost" in r) && !("profit" in r)));
});

test("la versión sin costos no lleva ningún campo de costo: modelo, HTML, Excel y CSV", () => {
  for (const lang of ["es", "en"]) {
    const tl = tr(lang);
    const m = buildInvoice({ sales: SALES, econ: ECON, lang, t: tl });
    assert.doesNotMatch(Object.keys(m.totals).join(" "), FORBIDDEN);
    assert.ok(m.rows.every((r) => !("cost" in r) && !("profit" in r) && !("costState" in r)));
    assert.doesNotMatch(invoiceBodyHtml(m, { t: tl, lang }), FORBIDDEN);
    assert.doesNotMatch(invoiceCsv(m, HEAD, tl, lang), FORBIDDEN);
    const xlsx = new TextDecoder().decode(buildXlsx(invoiceSheets(m, HEAD, tl, lang)));
    const cells = [...xlsx.matchAll(/<t xml:space="preserve">([^<]*)<\/t>/g)].map((x) => x[1]).join("\n");
    assert.doesNotMatch(cells, FORBIDDEN);
    assert.ok(cells.includes("Op1-000001"));
  }
});

test("con costos: las columnas y el pie salen en HTML, Excel y CSV", () => {
  const m = build({ withCost: true });
  for (const out of [invoiceBodyHtml(m, { t, lang: "es" }), invoiceCsv(m, HEAD, t, "es"), new TextDecoder().decode(buildXlsx(invoiceSheets(m, HEAD, t, "es")))]) {
    for (const word of ["Costo", "Ganancia", "Margen %", "Anuladas"]) assert.ok(out.includes(word), word);
  }
});

test("el nombre del paciente solo sale con la casilla", () => {
  const out = (m) => JSON.stringify(m) + invoiceBodyHtml(m, { t, lang: "es" }) + invoiceCsv(m, HEAD, t, "es") + new TextDecoder().decode(buildXlsx(invoiceSheets(m, HEAD, t, "es")));
  assert.doesNotMatch(out(build({ withCost: true })), /Secreto/);
  assert.match(out(build({ withPatient: true })), /Paciente Secreto 1/);
});

test("montura propia: sin la descripción escrita a mano; texto que parece fórmula se neutraliza", () => {
  const s = sale(1, { own_frame: true, frame_brand: null, frame_model: "la de la señora Pérez", items: "own_frame", customer_name: "=HYPERLINK(1)" });
  const m = buildInvoice({ sales: [s], econ: econ([row(1)]), t, withPatient: true });
  assert.equal(m.rows[0].items, "Montura propia · Monofocal · CR-39 · AR");
  assert.ok(invoiceCsv(m, HEAD, t, "es").includes("'=HYPERLINK(1)"));
});

test("numeración: mes completo o rango", () => {
  assert.equal(invoiceNumber("Op1", { from: "2026-12-01", to: "2026-12-31" }), "INV-Op1-202612");
  assert.equal(invoiceNumber("Op1", { from: "2028-02-01", to: "2028-02-29" }), "INV-Op1-202802");
  assert.equal(invoiceNumber("Op1", { from: "2027-01-01", to: "2027-01-02" }), "INV-Op1-2027-01-01_2027-01-02");
  assert.equal(invoiceNumber("Op1", { from: "2026-11-01", to: "2026-12-31" }), "INV-Op1-2026-11-01_2026-12-31");
});

test("período: «hoy» es el de la tienda (no el UTC) y el rango cruzado no vale", () => {
  // 1-ene-2027 03:00 UTC = 31-dic-2026 21:00 en Chicago.
  const now = Date.parse("2027-01-01T03:00:00Z");
  assert.deepEqual(invoiceRange("lastMonth", {}, now, "America/Chicago"), { from: "2026-11-01", to: "2026-11-30" });
  assert.deepEqual(invoiceRange("month", {}, now, "America/Chicago"), { from: "2026-12-01", to: "2026-12-31" });
  assert.deepEqual(invoiceRange("lastMonth", {}, Date.parse("2027-01-02T18:00:00Z"), "America/Chicago"), { from: "2026-12-01", to: "2026-12-31" });
  assert.equal(invoiceRange("range", { from: "2026-12-02", to: "2026-12-01" }), null);
});

test("las ventas se leen enteras: más de 200 se piden por tramos sin repetir ni perder", async () => {
  const all = Array.from({ length: 450 }, (_, i) => ({ id: `s${i}`, created_at: new Date(Date.parse("2026-12-31T20:00:00Z") - Math.floor(i / 2) * 60000).toISOString() }));
  const calls = [];
  const got = await fetchAllSales(async (path, q) => {
    calls.push(q);
    const upTo = q.to.length === 10 ? Infinity : Date.parse(q.to);
    return { sales: all.filter((s) => Date.parse(s.created_at) <= upTo).slice(0, q.limit) };
  }, { store: "x", from: "2026-12-01", to: "2026-12-31" });
  assert.equal(got.length, 450);
  assert.equal(new Set(got.map((s) => s.id)).size, 450);
  assert.ok(calls.length >= 3);
  await assert.rejects(fetchAllSales(async () => ({ sales: all.slice(0, 200) }), { store: "x", from: "a", to: "b" }), /invoice_incomplete/);
});

test("la analítica se lee por páginas, con anuladas", async () => {
  const seen = [];
  const r = await fetchAllEconomics(async (path, q) => { seen.push(q); return { access: { profit: true }, sales: [{ sale_id: `s${q.page}` }], has_more: q.page < 2 }; }, { store: "x", from: "a", to: "b" });
  assert.equal(r.bySale.size, 3);
  assert.ok(seen.every((q) => q.voided === 1 && q.stores === "x"));
});

test("@page con tamaño escrito y márgenes de 12 mm", () => {
  assert.match(invoiceCss("letter", "Página {n} de {total}"), /@page\{size:letter portrait;margin:12mm/);
  assert.match(invoiceCss("A4", ""), /size:A4 portrait/);
});
