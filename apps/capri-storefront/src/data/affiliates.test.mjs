// F18 · pruebas de las funciones puras de afiliados (canal, contraseña). Uso: node --test src/data/affiliates.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { passwordProblem, passwordStrength } from "./affiliates.js";
import { normalizeChannel } from "./referral.js";

test("normalizeChannel: canales, alias y desconocidos", () => {
  assert.equal(normalizeChannel("instagram"), "instagram");
  assert.equal(normalizeChannel("ig"), "instagram");
  assert.equal(normalizeChannel("TT"), "tiktok");
  assert.equal(normalizeChannel("fb"), "facebook");
  assert.equal(normalizeChannel("snapchat"), "other");
  assert.equal(normalizeChannel(""), "link");
});
test("passwordProblem: 10 a 128, distinta del correo y del nombre", () => {
  assert.equal(passwordProblem("corta"), "aff.err.pwShort");
  assert.equal(passwordProblem("x".repeat(129)), "aff.err.pwLong");
  assert.equal(passwordProblem("amalia@mail.com", { email: "AMALIA@mail.com" }), "aff.err.pwSame");
  assert.equal(passwordProblem("Amalia Torres", { name: "amalia torres" }), "aff.err.pwSame");
  assert.equal(passwordProblem("UnaClaveLarga#1"), null);
});
test("passwordStrength: 0 vacía, de 1 a 4", () => {
  assert.equal(passwordStrength(""), 0);
  assert.ok(passwordStrength("abc") >= 1);
  assert.equal(passwordStrength("UnaClaveMuyLarga#2026"), 4);
});
