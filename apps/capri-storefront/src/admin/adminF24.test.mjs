// F24 · pruebas de las funciones puras: contraste de la franja, nacimiento obligatorio con lentes, garantía (ajuste, texto, reparto de la cotización), edad.
import test from "node:test";
import assert from "node:assert/strict";
import { ordersView } from "./accountingModel.js";
import { normalizeColor, contrastRatio, bestInk, bandHtml, thinBandHtml, haloColor, bandStyle, PLATE_BG, PLATE_INK } from "./print/docBand.js";
import { birthRule, customerProblems } from "../data/fieldRules.js";
import { saleNeedsBirth } from "./pos/posSaleRules.js";
import { lineAllows, fillWarrantyText, warrantyDate, warrantyStatus, splitQuote, DEFAULT_WARRANTY_TEXT } from "./pos/warranty.js";
import { patientAge, ageOrMissing, birthWithAge } from "./pos/age.js";

test("normalizeColor: #RRGGBB en mayúsculas, 3 dígitos se expanden, lo demás es null", () => {
  assert.equal(normalizeColor("#ffd84d"), "#FFD84D");
  assert.equal(normalizeColor("1b2a4a"), "#1B2A4A");
  assert.equal(normalizeColor("#fc0"), "#FFCC00");
  for (const bad of [null, undefined, "", "red", "#12345", "#GGGGGG", "javascript:1"]) assert.equal(normalizeColor(bad), null);
});
test("bestInk: negro sobre amarillo claro, blanco sobre azul marino, y ≥ 4.5 en los colores de tienda del panel", () => {
  assert.equal(bestInk("#FFD84D"), "#000000");
  assert.equal(bestInk("#1B2A4A"), "#FFFFFF");
  for (const c of ["#2563EB", "#DC2626", "#16A34A", "#7C3AED", "#EA580C", "#DB2777", "#0891B2", "#854D0E", "#65A30D", "#475569", "#1B7F4C", "#B5651D", "#C2185B", "#0E5AD0", "#FFD84D", "#1B2A4A", "#FFFFFF", "#000000"]) {
    assert.ok(contrastRatio(c, bestInk(c)) >= 4.5, `${c}: ${contrastRatio(c, bestInk(c)).toFixed(2)}`);
  }
  assert.ok(Math.abs(contrastRatio("#000000", "#FFFFFF") - 21) < 1e-9);
});
test("bandHtml: color de la tienda (también en térmica), sin color = negra; el color nunca se inyecta sin validar", () => {
  const h = bandHtml({ color: "#ffd84d", store: { code: "Op1", name: "Fry" } });
  assert.match(h, /--bc:#FFD84D/); assert.match(h, /--bi:#000000/); assert.match(h, /Op1/); assert.match(h, /<svg/);
  assert.match(bandHtml({ color: "#1B2A4A", store: { code: "Op2" }, thermal: true }), /--bc:#1B2A4A;--bi:#FFFFFF/);
  assert.match(bandHtml({ color: null, store: { code: "Op1" } }), /--bc:#000000;--bi:#FFFFFF/);
  assert.doesNotMatch(bandHtml({ color: "red;}</style><script>", store: { code: "<b>" } }), /<script|<b>/);
  assert.equal(thinBandHtml(null), ""); assert.match(thinBandHtml("#16a34a"), /#16A34A/);
});
test("saleNeedsBirth: solo montura no la pide; con lentes (o un lente quitado) sí", () => {
  assert.equal(saleNeedsBirth([]), false);
  assert.equal(saleNeedsBirth([{ selection: { design_code: "frame-only" } }]), false);
  assert.equal(saleNeedsBirth([{ selection: { design_code: "sv" } }]), true);
  assert.equal(saleNeedsBirth([{ selection: { design_code: "" } }]), true);
});
test("birthRule / customerProblems: obligatoria con lentes (mensaje propio), opcional sin ellas, imposible sigue siendo error", () => {
  assert.equal(birthRule("", true), "val.birthLens");
  assert.equal(birthRule("", false), null);
  assert.equal(birthRule("1979-03-12", true), null);
  assert.equal(birthRule("2999-01-01", true), "val.birth");
  const c = { first_name: "Ana", last_name: "Pérez", phone: "3055550123", email: "", birth_date: "" };
  assert.equal(customerProblems(c, { lenient: true }).birth_date, undefined);
  assert.equal(customerProblems(c, { lenient: true, requireBirth: true }).birth_date, "val.birthLens");
  assert.equal(customerProblems({ ...c, birth_date: "1979-03-12" }, { lenient: true, requireBirth: true }).birth_date, undefined);
});
test("garantía de montura: montura de catálogo y de tienda sí; la del cliente y un estuche no", () => {
  assert.equal(lineAllows("frame", { kind: "frame" }), true); assert.equal(lineAllows("frame", { kind: "store_frame" }), true);
  assert.equal(lineAllows("frame", { kind: "own_frame" }), false); assert.equal(lineAllows("frame", { kind: "frame", is_case: true }), false); assert.equal(lineAllows("frame", null), false);
});
test("fillWarrantyText / warrantyDate: marcadores, fechas es/en y llaves desconocidas intactas", () => {
  const v = { months: 12, price_cents: 3000, expires_on: "2027-12-20" };
  assert.equal(warrantyDate("2027-12-20", "es"), "20 dic 2027"); assert.equal(warrantyDate("2027-12-20", "en"), "Dec 20, 2027"); assert.equal(warrantyDate("mal", "es"), "mal");
  assert.equal(fillWarrantyText("{months} m · {price} · {expires} · {otro}", v, "es"), "12 m · $30.00 · 20 dic 2027 · {otro}");
  assert.match(fillWarrantyText(DEFAULT_WARRANTY_TEXT.en, v, "en"), /^12-month frame warranty, paid \(\$30\.00\)\. Valid until Dec 20, 2027\./);
  assert.equal(fillWarrantyText(undefined, v, "es"), "");
});
test("warrantyStatus: vigente hasta el día de vencimiento incluido", () => {
  assert.equal(warrantyStatus("2027-12-20", "2027-12-20"), "active"); assert.equal(warrantyStatus("2027-12-20", "2027-12-21"), "expired"); assert.equal(warrantyStatus(null, "2027-12-20"), null);
});
test("splitQuote: separa la garantía de la lista sin recalcular; el descuento sigue medido sobre montura + lentes", () => {
  // montura 120 + lentes 165 = 285 de lista; 10 % → 256.50; garantía 30 sin descuento; total 286.50
  const quote = { list_cents: 31500, discount_cents: 2850, tax_cents: 0, total_cents: 28650, total: 286.5, warranty_cents: 3000,
    lines: [{ list: 315, frame: 108, lenses: 148.5, tax_amount: 0, unit_price: 286.5, warranty: { months: 12, price_cents: 3000, tax_cents: 0 } }] };
  const s = splitQuote(quote);
  assert.equal(s.warrantyCents, 3000); assert.equal(s.rows[0].months, 12); assert.equal(s.listWithoutCents, 28500);
  assert.equal(s.lines[0].listCents, 28500); assert.equal(s.lines[0].totalCents, 25650);
  // la suma de lo que se muestra = el total
  assert.equal(s.lines[0].totalCents + s.lines[0].priceCents + s.lines[0].taxCents, 28650);
  assert.equal(quote.list_cents - quote.discount_cents, quote.total_cents - quote.tax_cents);
  // con impuesto en la garantía
  const t = splitQuote({ list_cents: 31500, tax_cents: 248, lines: [{ list: 315, tax_amount: 2.48, unit_price: 317.48, warranty: { months: 12, price_cents: 3000, tax_cents: 248 } }] });
  assert.equal(t.lines[0].taxAmountCents, 0); assert.equal(t.lines[0].totalCents, 28500); assert.equal(t.taxCents, 248);
  // sin garantía todo queda igual y no falla con una cotización vieja
  const n = splitQuote({ list_cents: 5097, tax_cents: 0, lines: [{ list: 50.97, tax_amount: 0, unit_price: 50.97 }] });
  assert.equal(n.warrantyCents, 0); assert.equal(n.listWithoutCents, 5097); assert.equal(n.lines[0].totalCents, 5097);
  assert.equal(splitQuote(null).warrantyCents, 0);
});
test("edad: años cumplidos, «Edad no registrada» sin fecha, fecha futura o ilegible", () => {
  const today = new Date("2026-12-20T12:00:00");
  assert.equal(patientAge("1979-03-12", today), 47); assert.equal(patientAge("1979-12-20", today), 47); assert.equal(patientAge("1979-12-21", today), 46);
  assert.equal(patientAge("2999-01-01", today), null); assert.equal(patientAge("", today), null); assert.equal(patientAge("nada", today), null);
  const t = (k, p) => ({ "adm.f24.pt.age": `${p?.n} años`, "adm.f24.pt.age1": "1 año", "adm.f24.pt.ageMissing": "Edad no registrada" })[k];
  assert.equal(ageOrMissing(t, "1979-03-12", today), "47 años"); assert.equal(ageOrMissing(t, null, today), "Edad no registrada"); assert.equal(ageOrMissing(t, "2025-12-20", today), "1 año");
  assert.equal(birthWithAge(t, "1979-03-12", () => "12 mar 1979", today), "12 mar 1979 · 47 años"); assert.equal(birthWithAge(t, "", () => "x", today), "Edad no registrada");
});

test("placa del código y halo del nombre: negro sobre blanco ≥ 7:1 y halo opuesto a la tinta, con cualquier color de tienda", () => {
  assert.equal(haloColor("#FFFFFF"), "#000000");
  assert.equal(haloColor("#000000"), "#FFFFFF");
  for (const c of ["#808080", "#111111", "#F5F5F5", "#EA580C", "#FFD84D", "#1B2A4A", null]) {
    const st = bandStyle({ color: c });
    assert.ok(contrastRatio(st.plate, st.plateInk) >= 7, `${c}: placa ${contrastRatio(st.plate, st.plateInk).toFixed(1)}`);
    assert.equal(st.plate, PLATE_BG); assert.equal(st.plateInk, PLATE_INK);
    assert.equal(st.halo, haloColor(st.ink)); assert.notEqual(st.halo, st.ink);
    const html = bandHtml({ color: c, store: { code: "Op1", name: "Tienda" } });
    assert.ok(html.includes(`--bh:${st.halo}`), "la franja lleva el color del halo");
  }
  assert.equal(bestInk("#808080"), "#000000");
});

test("ordersView: la columna «Garantías» solo sale si alguna venta la trae y la lista sigue cerrando al centavo", () => {
  const row = (n, w) => ({ number: n, date: "2026-12-01", gross: 100, shipping: 0, tax: 0, net: 100, cogs: 10, warranty: w });
  const mk = (rows, tw) => ({ sales: { orders: { rows, truncated: false, totals: { count: rows.length, gross: rows.length * 100, shipping: 0, tax: 0, net: rows.length * 100, cogs: rows.length * 10, warranty: tw }, omitted: { gross: 0, shipping: 0, tax: 0, net: 0, cogs: 0, warranty: 0 } } } });
  const con = ordersView(mk([row("A", 30), row("B", 0)], 30));
  assert.deepEqual(con.cols, ["gross", "shipping", "tax", "net", "cogs", "warranty"]);
  assert.equal(con.shown.warranty, 3000);
  assert.equal(con.ok, true);
  const sin = ordersView(mk([row("A", 0)], 0));
  assert.deepEqual(sin.cols, ["gross", "shipping", "tax", "net", "cogs"]);
});
