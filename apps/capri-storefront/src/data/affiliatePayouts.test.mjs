// F19 · pruebas de las funciones puras de «Mis pagos» y de la preferencia de cobro. Uso: node --test src/data/affiliatePayouts.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { availableCents, dollarsToCents, failCode, hasPayoutsApi, payoutCents, payoutState, prefBody, prefProblem, prefToForm, readPref, safeStripeUrl, stripeStep } from "./affiliatePayouts.js";

test("dollarsToCents: solo dólares bien escritos", () => {
  assert.equal(dollarsToCents("25"), 2500);
  assert.equal(dollarsToCents("25.5"), 2550);
  assert.equal(dollarsToCents("25,50"), 2550);
  assert.equal(dollarsToCents("0.1"), 10);
  assert.equal(dollarsToCents("1.005"), null);
  assert.equal(dollarsToCents(""), null);
  assert.equal(dollarsToCents("abc"), null);
  assert.equal(dollarsToCents("-5"), null);
});

test("prefBody: solo los campos de la opción elegida, nunca importes de pago", () => {
  assert.deepEqual(prefBody({ schedule: "monthly", day: "12", weekday: "3", threshold: "40" }), { schedule: "monthly", day: 12 });
  assert.deepEqual(prefBody({ schedule: "weekly", day: "12", weekday: "3", threshold: "40" }), { schedule: "weekly", weekday: 3 });
  assert.deepEqual(prefBody({ schedule: "threshold", day: "1", weekday: "1", threshold: "40" }), { schedule: "threshold", threshold_cents: 4000 });
});

test("prefProblem: día 1–28, día de semana 1–7 y umbral dentro del mínimo y el tope del servidor", () => {
  assert.equal(prefProblem({ schedule: "monthly", day: "28" }), null);
  assert.equal(prefProblem({ schedule: "monthly", day: "29" }), "aff.pay.err.day");
  assert.equal(prefProblem({ schedule: "weekly", weekday: "7" }), null);
  assert.equal(prefProblem({ schedule: "weekly", weekday: "0" }), "aff.pay.err.weekday");
  assert.equal(prefProblem({ schedule: "threshold", threshold: "" }), "aff.pay.err.threshold");
  assert.equal(prefProblem({ schedule: "threshold", threshold: "10" }, { minCents: 2500 }), "aff.pay.err.thresholdMin");
  assert.equal(prefProblem({ schedule: "threshold", threshold: "600" }, { minCents: 2500, maxCents: 50000 }), "aff.pay.err.thresholdMax");
  assert.equal(prefProblem({ schedule: "threshold", threshold: "25" }, { minCents: 2500, maxCents: 50000 }), null);
  assert.equal(prefProblem({ schedule: "raro" }), "aff.pay.err.schedule");
});

test("readPref / prefToForm: lo ilegible no se inventa", () => {
  assert.equal(readPref(null), null);
  assert.equal(readPref({ schedule: "x" }), null);
  assert.deepEqual(readPref({ schedule: "weekly", weekday: 2 }), { schedule: "weekly", day: 1, weekday: 2, threshold_cents: null });
  assert.equal(readPref({ schedule: "threshold", threshold_cents: 5000 }).threshold_cents, 5000);
  assert.equal(prefToForm(null).schedule, "monthly");
  assert.equal(prefToForm({ schedule: "threshold", threshold_cents: 5050 }).threshold, "50.50");
});

test("stripeStep: 0 conectar · 1 en revisión · 2 lista (solo con pagos habilitados)", () => {
  assert.equal(stripeStep(null), 0);
  assert.equal(stripeStep({ status: "not_started" }), 0);
  assert.equal(stripeStep({ status: "pending" }), 1);
  assert.equal(stripeStep({ status: "complete", payouts_enabled: false }), 1);
  assert.equal(stripeStep({ status: "complete", payouts_enabled: true }), 2);
});

test("payoutState: solo `paid` es pagado; un fallo o algo desconocido jamás", () => {
  assert.equal(payoutState("paid"), "paid");
  assert.equal(payoutState("processing"), "processing");
  assert.equal(payoutState("failed"), "failed");
  assert.equal(payoutState("voided"), "voided");
  assert.equal(payoutState("raro"), "unknown");
  assert.equal(payoutState(undefined), "unknown");
  assert.notEqual(payoutState("failed"), "paid");
});

test("failCode, availableCents, payoutCents, hasPayoutsApi, safeStripeUrl", () => {
  assert.equal(failCode("insufficient_funds"), "insufficient_funds");
  assert.equal(failCode("lo-que-sea"), "unknown");
  assert.equal(availableCents({ available_cents: 7815 }), 7815);
  assert.equal(availableCents({ available: 78.15 }), 7815);
  assert.equal(availableCents({}), null);
  assert.equal(payoutCents({ amount_cents: 1275 }), 1275);
  assert.equal(payoutCents({ amount: 12.75 }), 1275);
  assert.equal(hasPayoutsApi({ balance: {} }), false);
  assert.equal(hasPayoutsApi({ stripe: {} }), true);
  assert.equal(safeStripeUrl("https://connect.stripe.com/x"), "https://connect.stripe.com/x");
  assert.equal(safeStripeUrl("http://connect.stripe.com/x"), "");
  assert.equal(safeStripeUrl("javascript:alert(1)"), "");
});
