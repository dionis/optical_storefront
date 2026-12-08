// F19 · pruebas de las funciones puras del panel de pagos a afiliadas (lectura tolerante del servidor). Uso: node --test src/admin/adminPayouts.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { centsOf, dollarsToCents, failKey, readFailed, readPayout, readPayoutList, readPayoutSettings, readPreview, readStripeOf, skipKey, stateOf } from "./adminPayouts.js";

test("centsOf: `_cents` o dólares; ausente es null, nunca cero", () => {
  assert.equal(centsOf({ amount_cents: 1275 }, "amount"), 1275);
  assert.equal(centsOf({ amount: 12.75 }, "amount"), 1275);
  assert.equal(centsOf({ amount: 0.1 + 0.2 }, "amount"), 30);
  assert.equal(centsOf({}, "amount"), null);
  assert.equal(centsOf(null, "amount"), null);
});

test("stateOf: solo `paid` es pagado", () => {
  assert.equal(stateOf("paid"), "paid");
  assert.equal(stateOf("failed"), "failed");
  assert.equal(stateOf("processing"), "processing");
  assert.equal(stateOf("???"), "unknown");
});

test("readPayout: desglose de compras o null (sin desglose)", () => {
  const p = readPayout({ id: "po_1", seller_id: "sl_1", seller_name: "Ana", amount_cents: 1000, status: "failed", failure_reason: "reversed", orders_snapshot: [{ order_id: "o1", display_id: 10, commission_cents: 600 }, { order_id: "o2", commission_cents: 400 }] });
  assert.equal(p.status, "failed");
  assert.equal(p.cents, 1000);
  assert.deepEqual(p.orders.map((o) => o.cents), [600, 400]);
  assert.equal(p.orders[0].label, "#10");
  assert.equal(readPayout({ id: "po_2", amount_cents: 5, status: "paid" }).orders, null);
});

test("readFailed: cuenta e importe solo de los fallidos", () => {
  const f = readFailed({ payouts: [{ id: "a", status: "failed", amount_cents: 1275 }, { id: "b", status: "failed", amount_cents: 3000 }, { id: "c", status: "paid", amount_cents: 999 }, { id: "d", status: "processing", amount_cents: 1 }] });
  assert.equal(f.n, 2);
  assert.equal(f.cents, 4275);
  assert.equal(readFailed(null), null);
  assert.equal(readPayoutList({ payouts: [] }).rows.length, 0);
});

test("readPreview: el total es el del servidor; si no lo manda se suma solo para mostrar", () => {
  const a = readPreview({ payments: [{ seller_id: "a", amount_cents: 3120 }, { seller_id: "b", amount_cents: 4580 }], skipped: [{ seller_id: "c", seller_name: "C", reason: "inactive" }], total_cents: 7700 });
  assert.equal(a.totalCents, 7700);
  assert.equal(a.totalFromServer, true);
  assert.equal(a.skipped[0].reason, "inactive");
  const b = readPreview({ payments: [{ seller_id: "a", amount_cents: 100 }, { seller_id: "b", amount_cents: 250 }] });
  assert.equal(b.totalCents, 350);
  assert.equal(b.totalFromServer, false);
  assert.equal(readPreview(null), null);
});

test("readPayoutSettings: sin los campos de F19 el servidor no es compatible (no se ofrece nada)", () => {
  assert.equal(readPayoutSettings({ settings: { affiliate_signup_enabled: true } }).supported, false);
  const s = readPayoutSettings({ settings: { auto_payouts_enabled: true, payout_hold_days: 14, payout_min_cents: 3000, stripe: { configured: true, mode: "live", webhook_configured: false } } });
  assert.equal(s.supported, true);
  assert.equal(s.auto, true);
  assert.equal(s.holdDays, 14);
  assert.equal(s.minCents, 3000);
  assert.deepEqual(s.stripe, { configured: true, mode: "live", webhook: false });
  assert.equal(readPayoutSettings(null), null);
});

test("readStripeOf, failKey, skipKey, dollarsToCents", () => {
  assert.equal(readStripeOf({ name: "x" }), null);
  assert.equal(readStripeOf({ stripe: { status: "complete", payouts_enabled: true } }).step, 2);
  assert.equal(readStripeOf({ stripe: { status: "pending", payouts_enabled: false } }).step, 1);
  assert.equal(readStripeOf({ stripe: { status: "not_started", payouts_enabled: false, bank_payout_failed: true } }).bankFailed, true);
  assert.equal(failKey("network"), "network");
  assert.equal(failKey("zzz"), "unknown");
  assert.equal(skipKey("below_min"), "below_min");
  assert.equal(skipKey("zzz"), "unknown");
  assert.equal(dollarsToCents("400"), 40000);
  assert.equal(dollarsToCents("4x"), null);
});
