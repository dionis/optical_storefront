// Pruebas de ui/waterfallModel.js. Se corren con:  node --test src/admin/ui/waterfallModel.test.mjs
// ── Mapa del módulo (FD · 6-dic-2026) ──
// Usa: ui/waterfallModel.js
import { test } from "node:test";
import assert from "node:assert/strict";
import { cascadeRows, fmtAcc, selfCheck, ruleKeys, CASCADE_ORDER, WF_NAME } from "./waterfallModel.js";

const W = (o = {}) => ({
  gross: 1000, tax: 80, net: 920, cogs: 300, gross_profit: 620, gross_profit_pct: 67.4,
  variable: { seller_commission: 40, payment_fee: 25, percent_rules: [{ key: "reserva", label: "Reserva para devoluciones", amount: 27.6 }], manual: 0, total: 92.6 },
  contribution: 527.4, contribution_pct: 57.3, fixed: 400, result: 127.4, ...o,
});

test("fmtAcc: negativo entre paréntesis, cero sin paréntesis, sin dato «—»", () => {
  assert.equal(fmtAcc(1234.5), "$1,234.50");
  assert.equal(fmtAcc(-40), "($40.00)");
  assert.equal(fmtAcc(-0.004), "$0.00");
  assert.equal(fmtAcc(0), "$0.00");
  assert.equal(fmtAcc(null), "—");
  assert.equal(fmtAcc(undefined), "—");
});

test("cascadeRows: el orden del papel y los nombres canónicos", () => {
  const rows = cascadeRows([{ key: "a", w: W() }]);
  assert.deepEqual(rows.map((r) => r.key), ["gross", "tax", "net", "cogs", "gross_profit", "seller_commission", "payment_fee", "rule:reserva", "variable_total", "contribution", "fixed", "result"]);
  assert.equal(rows.at(-1).kind, "total");
  assert.equal(rows.find((r) => r.key === "net").kind, "sub");
  for (const r of rows) if (!r.key.startsWith("rule:")) assert.equal(r.name, WF_NAME[r.key]);
  assert.equal(rows.find((r) => r.key === "rule:reserva").label, "Reserva para devoluciones");
  // El orden relativo respeta CASCADE_ORDER.
  const idx = rows.map((r) => CASCADE_ORDER.indexOf(r.key.startsWith("rule:") ? "rules" : r.key));
  assert.deepEqual(idx, [...idx].sort((a, b) => a - b));
});

test("cascadeRows: las cifras son EXACTAMENTE las del servidor (sin recalcular)", () => {
  const w = W();
  const rows = cascadeRows([{ key: "a", w }]);
  const v = (k) => rows.find((r) => r.key === k).cells.a.v;
  assert.equal(v("gross"), 1000); assert.equal(v("net"), 920); assert.equal(v("cogs"), 300); assert.equal(v("gross_profit"), 620);
  assert.equal(v("seller_commission"), 40); assert.equal(v("payment_fee"), 25); assert.equal(v("rule:reserva"), 27.6);
  assert.equal(v("variable_total"), 92.6); assert.equal(v("contribution"), 527.4); assert.equal(v("fixed"), 400); assert.equal(v("result"), 127.4);
  assert.equal(rows.find((r) => r.key === "gross_profit").cells.a.pct, 67.4);
  assert.equal(rows.find((r) => r.key === "contribution").cells.a.pct, 57.3);
});

test("cascadeRows: una línea en cero en TODAS las columnas se oculta; en una sola, se queda", () => {
  const z = W({ tax: 0, variable: { seller_commission: 0, payment_fee: 0, percent_rules: [], manual: 0, total: 0 } });
  assert.ok(!cascadeRows([{ key: "a", w: z }]).some((r) => ["tax", "seller_commission", "payment_fee", "rule:reserva"].includes(r.key)));
  const rows = cascadeRows([{ key: "a", w: z }, { key: "b", w: W() }]);
  assert.ok(rows.some((r) => r.key === "tax") && rows.some((r) => r.key === "seller_commission"));
  assert.equal(rows.find((r) => r.key === "tax").cells.a.v, 0);
});

test("cascadeRows: sin gastos fijos (orden o ventana) termina en el margen de contribución y no lo repite si no hay variables", () => {
  const w = W({ fixed: null, result: null });
  const rows = cascadeRows([{ key: "a", w }]);
  assert.equal(rows.at(-1).key, "contribution");
  assert.ok(!rows.some((r) => r.key === "fixed" || r.key === "result"));
  const none = W({ fixed: null, result: null, variable: { seller_commission: 0, payment_fee: 0, percent_rules: [], manual: 0, total: 0 } });
  assert.equal(cascadeRows([{ key: "a", w: none }]).at(-1).key, "gross_profit");
});

test("cascadeRows: una columna sin dato pinta null, nunca cero", () => {
  const rows = cascadeRows([{ key: "a", w: W() }, { key: "b", w: null }]);
  assert.equal(rows.find((r) => r.key === "gross").cells.b.v, null);
});

test("ruleKeys une las reglas de todas las columnas sin repetir", () => {
  const a = W(); const b = W({ variable: { ...W().variable, percent_rules: [{ key: "reserva", label: "x", amount: 1 }, { key: "otra", label: "Otra", amount: 2 }] } });
  assert.deepEqual(ruleKeys([{ key: "a", w: a }, { key: "b", w: b }]).map((r) => r.key), ["reserva", "otra"]);
});

test("selfCheck: una cascada que suma no marca nada; una que no, dice cuál línea", () => {
  assert.deepEqual(selfCheck(W()), []);
  assert.deepEqual(selfCheck(W({ gross_profit: 621 })).includes("gross_profit"), true);
  assert.deepEqual(selfCheck(null), []);
});
