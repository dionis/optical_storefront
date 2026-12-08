// Pruebas de ui/format.js. Se corren con:  node --test src/admin/ui/format.test.mjs
// ── Mapa del módulo (FD · 6-dic-2026) ──
// Usa: adminOrders.js, ui/format.js
import { test } from "node:test";
import assert from "node:assert/strict";
import { money } from "../adminOrders.js";
import { NA, isNum, localeOf, fmtMoney, fmtMoneyCents, fmtInt, fmtPct, fmtRatio, fmtDelta, deltaTone, fmtDay, fmtDate, fmtDateTime, fmtRangeLabel } from "./format.js";

test("fmtMoney envuelve money(): mismo texto que la fuente canónica en es y en", () => {
  for (const v of [0, 1, 12.5, 1234.5, -5, 1e6, 0.005, -0.01]) {
    assert.equal(fmtMoney(v, { lang: "es" }), money(v, "usd", "es"));
    assert.equal(fmtMoney(v, { lang: "en" }), money(v, "usd", "en"));
  }
  assert.equal(fmtMoney(1234.5), "$1,234.50");
  assert.equal(fmtMoney(1234.5, { lang: "en" }), "$1,234.50");
  assert.equal(fmtMoney("12.3"), "$12.30");
});

test("cero y «sin dato» NO son lo mismo", () => {
  assert.equal(fmtMoney(0), "$0.00");
  assert.equal(fmtMoney(null), NA);
  assert.equal(fmtMoney(undefined), NA);
  assert.equal(fmtMoney(""), NA);
  assert.equal(fmtMoney(NaN), NA);
  assert.equal(fmtMoney("abc"), NA);
  assert.equal(fmtMoney(null, { na: "n/d" }), "n/d");
  assert.equal(fmtPct(0), "0.0%");
  assert.equal(fmtPct(null), NA);
  assert.equal(fmtInt(0), "0");
  assert.equal(fmtInt(undefined), NA);
  assert.ok(isNum(0) && !isNum(null) && !isNum("") && !isNum(NaN));
});

test("signo explícito en dinero", () => {
  assert.equal(fmtMoney(12, { sign: true }), "+$12.00");
  assert.equal(fmtMoney(-12, { sign: true }), "-$12.00");
  assert.equal(fmtMoney(0, { sign: true }), "$0.00");
});

test("fmtMoneyCents redondea al centavo y respeta «sin dato»", () => {
  assert.equal(fmtMoneyCents(12345), "$123.45");
  assert.equal(fmtMoneyCents(5), "$0.05");
  assert.equal(fmtMoneyCents(0), "$0.00");
  assert.equal(fmtMoneyCents(null), NA);
  assert.equal(fmtMoneyCents(12345.4), "$123.45");
});

test("un solo formato de porcentaje: un decimal, sin espacio (antes 69% / 68.7% / 68.7 %)", () => {
  assert.equal(fmtPct(68.66), "68.7%");
  assert.equal(fmtPct(69), "69.0%");
  assert.equal(fmtPct(68.7, { digits: 0 }), "69%");
  assert.equal(fmtPct(-3.24), "-3.2%");
  assert.equal(fmtPct(3.24, { sign: true }), "+3.2%");
  assert.equal(fmtPct(1234.5), "1,234.5%");
  assert.equal(fmtRatio(0.687), "68.7%");
  assert.equal(fmtRatio(null), NA);
  assert.ok(!/\s/.test(fmtPct(68.7)), "sin espacio antes del %");
});

test("fmtDelta por tipo", () => {
  assert.equal(fmtDelta(12.34), "+12.3%");
  assert.equal(fmtDelta(-3.24, { kind: "pct" }), "-3.2%");
  assert.equal(fmtDelta(0), "0.0%");
  assert.equal(fmtDelta(40, { kind: "money" }), "+$40.00");
  assert.equal(fmtDelta(-40, { kind: "money" }), "-$40.00");
  assert.equal(fmtDelta(1.24, { kind: "pt" }), "+1.2 pt");
  assert.equal(fmtDelta(-0.5, { kind: "pt" }), "-0.5 pt");
  assert.equal(fmtDelta(3, { kind: "int" }), "+3");
  assert.equal(fmtDelta(0, { kind: "int" }), "0");
  assert.equal(fmtDelta(null), NA);
});

test("deltaTone: sube = bien, salvo `inverse` (costos)", () => {
  assert.equal(deltaTone(5), "pos");
  assert.equal(deltaTone(-5), "neg");
  assert.equal(deltaTone(0), "flat");
  assert.equal(deltaTone(null), "flat");
  assert.equal(deltaTone(5, { inverse: true }), "neg");
  assert.equal(deltaTone(-5, { inverse: true }), "pos");
});

test("fmtInt usa separador de miles", () => {
  assert.equal(fmtInt(1234567), "1,234,567");
  assert.equal(fmtInt(12.6), "13");
  assert.equal(localeOf("en"), "en-US");
  assert.equal(localeOf("es"), "es-US");
});

test("fmtDay: un día de calendario no se mueve (new Date('2026-12-05') en Texas daba el 4)", () => {
  assert.equal(fmtDay("2026-12-05", { lang: "en" }), "Dec 5, 2026");
  assert.match(fmtDay("2026-12-05", { lang: "es" }), /^5 dic\.? 2026$|^5 dic 2026$/);
  assert.equal(fmtDay("2026-01-01", { lang: "en", style: "dayMonth" }), "Jan 1");
  assert.equal(fmtDay("2026-02-30"), NA);
  assert.equal(fmtDay(null), NA);
  assert.equal(fmtDay("2026-12-05", { lang: "en", style: "short" }), "12/5/2026");
});

test("fmtDate lee el INSTANTE en el día de la tienda", () => {
  // 19:00 CST del 5-dic = 01:00Z del 6: la tienda lo escribe como 5 de diciembre.
  assert.equal(fmtDate("2026-12-06T01:00:00Z", { lang: "en" }), "Dec 5, 2026");
  assert.equal(fmtDate("2026-12-06T06:00:00Z", { lang: "en" }), "Dec 6, 2026");
  assert.equal(fmtDate("2026-12-05", { lang: "en" }), "Dec 5, 2026", "un día ya escrito no se reinterpreta");
  assert.equal(fmtDate("nope"), NA);
  assert.equal(fmtDate(undefined), NA);
});

test("fmtDateTime en la hora de la tienda", () => {
  const s = fmtDateTime("2026-12-06T01:00:00Z", { lang: "en" });
  assert.match(s, /Dec 5, 2026/);
  assert.match(s, /7:00\s?PM/);
  assert.equal(fmtDateTime(null), NA);
});

test("fmtRangeLabel", () => {
  assert.equal(fmtRangeLabel("2026-11-01", "2026-12-05", { lang: "en" }).replace(/\s/g, " "), "Nov 1 – Dec 5");
  assert.equal(fmtRangeLabel("2026-12-05", "2026-12-05", { lang: "en" }).includes("–"), false);
  assert.equal(fmtRangeLabel("2025-12-20", "2026-01-05", { lang: "en" }).replace(/\s/g, " "), "Dec 20, 2025 – Jan 5, 2026");
  assert.equal(fmtRangeLabel("x", "2026-12-05"), NA);
});

import { tPlural } from "./format.js";
test("tPlural: «1 partida» en singular, «3 partidas» en plural, y la clave normal si no hay singular", () => {
  const dict = { "a.parts": "{n} partidas", "a.parts.one": "{n} partida", "a.other": "{n} cosas" };
  const t = (k, p = {}) => (dict[k] ?? k).replace(/\{(\w+)\}/g, (m, x) => (x in p ? p[x] : m));
  assert.equal(tPlural(t, "a.parts", 1), "1 partida");
  assert.equal(tPlural(t, "a.parts", "1"), "1 partida");
  assert.equal(tPlural(t, "a.parts", 0), "0 partidas");
  assert.equal(tPlural(t, "a.parts", 3), "3 partidas");
  assert.equal(tPlural(t, "a.other", 1), "1 cosas");
});
