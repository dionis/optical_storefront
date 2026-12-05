// node src/lib/bifocalPhotoRule.test.mjs
import assert from "node:assert/strict";
import { bifocalPhotoAllowed as ok, ruleParams, ruleNumbers, isBifocalPhotoRefusal } from "./bifocalPhotoRule.js";

const rx = (o = {}) => ({ od_sph: "2.00", od_cyl: "0", os_sph: "2.00", os_cyl: "0", add: "2.50", ...o });
assert.deepEqual(ok(rx()), { allowed: true, reason: null });
assert.deepEqual(ok(rx({ od_cyl: "", os_cyl: "" })), { allowed: true, reason: null });
assert.deepEqual(ok(rx({ od_sph: "1.00", os_sph: "+3.00", add: "3.00" })), { allowed: true, reason: null });
assert.equal(ok(rx({ os_cyl: "-0.50" })).reason, "cyl");
assert.equal(ok(rx({ od_cyl: "+0.25" })).reason, "cyl");
assert.equal(ok(rx({ od_sph: "-1.00", os_sph: "-1.00" })).reason, "sph");
assert.equal(ok(rx({ os_sph: "3.25" })).reason, "sph");
assert.equal(ok(rx({ od_sph: "", os_sph: "" })).allowed, true); // se envía como 0: plano con adición, dentro del rango
assert.equal(ok(rx({ add: "3.25" })).reason, "add");
assert.equal(ok(rx({ add: "" })).reason, "add");
assert.equal(ok(rx({ add: "0" })).reason, "add");
assert.equal(ok(null).reason, "no_rx");
assert.equal(ok(rx({ add: "3.25" }), { sph_min: 1, sph_max: 3, add_max: 3.5 }).allowed, true); // los números del servidor mandan
assert.deepEqual(ruleNumbers(undefined), { sph_min: 0, sph_max: 3, add_max: 3 });
assert.deepEqual(ruleNumbers({ sph_min: "x" }), { sph_min: 0, sph_max: 3, add_max: 3 });
assert.deepEqual(ruleParams(null), { sphMin: "0.00", sphMax: "+3.00", addMax: "+3.00" });
assert.equal(isBifocalPhotoRefusal({ message: "photo_not_offered_bifocal: x is not offered for bifocal (bifocal)" }), true);
assert.equal(isBifocalPhotoRefusal({ message: "Bad Request" }), false);
console.log("bifocalPhotoRule: ok");
