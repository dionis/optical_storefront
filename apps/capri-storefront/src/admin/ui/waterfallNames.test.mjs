// Una cifra, un nombre: los textos canónicos de la cascada (`adm.wf.*`) son los mismos que usa el Estado mensual
// (`adm.sms.r.*`, `adm.sms.var.*`) y el diccionario trae las dos lenguas. Se corre con:  node --test src/admin/ui/waterfallNames.test.mjs
// ── Mapa del módulo (FD · 6-dic-2026) ──
// Usa: ui/waterfallModel.js, i18n/parts/finance-f4.js, i18n/parts/store-month-statement.js
import { test } from "node:test";
import assert from "node:assert/strict";
import f4 from "../../i18n/parts/finance-f4.js";
import sms from "../../i18n/parts/store-month-statement.js";
import { WF_NAME } from "./waterfallModel.js";

const PAIRS = [
  ["adm.wf.gross", "adm.sms.r.gross"], ["adm.wf.tax", "adm.sms.r.tax"], ["adm.wf.net", "adm.sms.r.net"],
  ["adm.wf.cogs", "adm.sms.r.cogsTotal"], ["adm.wf.grossProfit", "adm.sms.r.grossProfit"],
  ["adm.wf.sellerCommission", "adm.sms.var.seller_commission"], ["adm.wf.paymentFee", "adm.sms.var.payment_fee"],
  ["adm.wf.manual", "adm.sms.var.manual"], ["adm.wf.variable", "adm.sms.r.variableTotal"],
  ["adm.wf.contribution", "adm.sms.r.contribution"], ["adm.wf.fixed", "adm.sms.r.fixedTotal"], ["adm.wf.result", "adm.sms.r.result"],
];
for (const lang of ["es", "en"]) {
  test(`los nombres canónicos de la cascada son los del Estado mensual (${lang})`, () => {
    for (const [wf, sm] of PAIRS) assert.equal(f4[lang][wf], sms[lang][sm], `${wf} ≠ ${sm}`);
  });
}
test("cada línea de la cascada tiene nombre en es y en", () => {
  for (const key of Object.values(WF_NAME)) { assert.ok(f4.es[key], key); assert.ok(f4.en[key], key); }
});
test("las tarjetas del Estado mensual usan los mismos nombres que la cascada", () => {
  for (const lang of ["es", "en"]) {
    assert.equal(sms[lang]["adm.sms.card.cogs"], f4[lang]["adm.wf.cogs"]);
    assert.equal(sms[lang]["adm.sms.card.gross"], f4[lang]["adm.wf.grossProfit"]);
    assert.equal(sms[lang]["adm.sms.card.variable"], f4[lang]["adm.wf.variable"]);
    assert.equal(sms[lang]["adm.sms.card.fixed"], f4[lang]["adm.wf.fixed"]);
    assert.equal(sms[lang]["adm.sms.card.result"], f4[lang]["adm.wf.result"]);
  }
});
test("es y en tienen las mismas claves en finance-f4", () => {
  assert.deepEqual(Object.keys(f4.es).sort(), Object.keys(f4.en).sort());
});
