import { BIFOCAL_PHOTO_RULE, bifocalPhotoAllowed, isBifocalDesign } from "../src/lib/web-photo-rule";

const ok = { allowed: true, reason: null };
const nested = (od: Record<string, unknown>, os: Record<string, unknown> = od) => ({ od, os });

describe("BIFOCAL_PHOTO_RULE", () => {
  it("carries the owner's numbers", () => {
    expect(BIFOCAL_PHOTO_RULE).toEqual({ sph_min: 0, sph_max: 3, add_max: 3 });
  });
});

describe("bifocalPhotoAllowed — inside the factory range", () => {
  it("allows sph +2.00 / no cyl / add +2.50 in both eyes (nested, numbers)", () => {
    expect(bifocalPhotoAllowed(nested({ sph: 2, cyl: 0, add: 2.5 }))).toEqual(ok);
  });
  it("allows the bounds themselves: sph 1.00 and 3.00, add 3.00, add 0.25", () => {
    expect(bifocalPhotoAllowed(nested({ sph: 1, cyl: 0, add: 3 }))).toEqual(ok);
    expect(bifocalPhotoAllowed(nested({ sph: 3, cyl: null, add: 0.25 }))).toEqual(ok);
  });
  it("tolerates strings: «+1.00», «1», «2,50», «» for the cylinder, spaces", () => {
    expect(bifocalPhotoAllowed(nested({ sph: "+1.00", cyl: "", add: "+2.50" }))).toEqual(ok);
    expect(bifocalPhotoAllowed(nested({ sph: "1", cyl: " 0 ", add: "2,50" }))).toEqual(ok);
    expect(bifocalPhotoAllowed(nested({ sph: "3.00", cyl: "-0.00", add: "3" }))).toEqual(ok);
  });
  it("reads the flat shape the prescription table stores (od_sph … os_add)", () => {
    expect(bifocalPhotoAllowed({ od_sph: 2, od_cyl: 0, od_add: 2.5, os_sph: 1.75 + 0.25, os_cyl: null, os_add: 2.5 })).toEqual(ok);
  });
  it("reads the wizard's flat shape with ONE addition for both eyes", () => {
    expect(bifocalPhotoAllowed({ od_sph: "2.00", od_cyl: "0", os_sph: "2.00", os_cyl: "0", add: "2.50" })).toEqual(ok);
  });
  it("an eye that is not asked for (no sphere and no cylinder) does not count", () => {
    expect(bifocalPhotoAllowed({ od: { sph: 2, cyl: 0, add: 1.5 }, os: { sph: null, cyl: null, add: null } })).toEqual(ok);
    expect(bifocalPhotoAllowed({ od: null, os: { sph: "2.25", cyl: "", add: "1.00" } })).toEqual(ok);
  });
  it("compares in hundredths: 2.9999999999 and 0.1+0.2-style floats do not flip a bound", () => {
    expect(bifocalPhotoAllowed(nested({ sph: 0.1 * 3 * 10, cyl: 0, add: 1 }))).toEqual(ok); // 3.0000000000000004
    expect(bifocalPhotoAllowed(nested({ sph: 2.9999999999, cyl: 0, add: 2.9999999999 }))).toEqual(ok);
  });
});

describe("bifocalPhotoAllowed — outside the factory range", () => {
  it("cylinder -0.50 in one eye → cyl", () => {
    expect(bifocalPhotoAllowed({ od: { sph: 2, cyl: 0, add: 2 }, os: { sph: 2, cyl: -0.5, add: 2 } })).toEqual({ allowed: false, reason: "cyl" });
    expect(bifocalPhotoAllowed(nested({ sph: 2, cyl: "+0.25", add: 2 }))).toEqual({ allowed: false, reason: "cyl" });
  });
  it("sphere -1.00, -0.25 or 3.25 → sph (in either eye)", () => {
    expect(bifocalPhotoAllowed(nested({ sph: -1, cyl: 0, add: 2 }))).toEqual({ allowed: false, reason: "sph" });
    expect(bifocalPhotoAllowed(nested({ sph: -0.25, cyl: 0, add: 2 }))).toEqual({ allowed: false, reason: "sph" });
    expect(bifocalPhotoAllowed(nested({ sph: 3.25, cyl: 0, add: 2 }))).toEqual({ allowed: false, reason: "sph" });
    expect(bifocalPhotoAllowed({ od: { sph: 2, cyl: 0, add: 2 }, os: { sph: -0.5, cyl: 0, add: 2 } })).toEqual({ allowed: false, reason: "sph" });
  });
  it("sphere empty in an eye that has a cylinder or an add → sph", () => {
    expect(bifocalPhotoAllowed(nested({ sph: "", cyl: 0, add: 2 }))).toEqual({ allowed: false, reason: "sph" });
  });
  it("add +3.25, 0, negative or empty → add", () => {
    expect(bifocalPhotoAllowed(nested({ sph: 2, cyl: 0, add: 3.25 }))).toEqual({ allowed: false, reason: "add" });
    expect(bifocalPhotoAllowed(nested({ sph: 2, cyl: 0, add: 0 }))).toEqual({ allowed: false, reason: "add" });
    expect(bifocalPhotoAllowed(nested({ sph: 2, cyl: 0, add: -1 }))).toEqual({ allowed: false, reason: "add" });
    expect(bifocalPhotoAllowed(nested({ sph: 2, cyl: 0, add: "" }))).toEqual({ allowed: false, reason: "add" });
  });
  it("names the first failing part: cyl before sph before add", () => {
    expect(bifocalPhotoAllowed(nested({ sph: -4, cyl: -1, add: 5 }))).toEqual({ allowed: false, reason: "cyl" });
    expect(bifocalPhotoAllowed(nested({ sph: -4, cyl: 0, add: 5 }))).toEqual({ allowed: false, reason: "sph" });
  });
  it("garbage and non-step numbers are never allowed", () => {
    expect(bifocalPhotoAllowed(nested({ sph: "abc", cyl: 0, add: 2 })).allowed).toBe(false);
    expect(bifocalPhotoAllowed(nested({ sph: 2, cyl: "x", add: 2 })).reason).toBe("cyl");
    expect(bifocalPhotoAllowed(nested({ sph: 2.005, cyl: 0, add: 2 })).reason).toBe("sph");
    expect(bifocalPhotoAllowed(nested({ sph: NaN, cyl: 0, add: 2 })).reason).toBe("sph");
  });
  it("no prescription yet → no_rx", () => {
    for (const rx of [null, undefined, {}, { od: null, os: null }, { od: {}, os: {} }, { od: { sph: "", cyl: "" }, os: { sph: null, cyl: null } }, "x"]) {
      expect(bifocalPhotoAllowed(rx as never)).toEqual({ allowed: false, reason: "no_rx" });
    }
  });
});

describe("isBifocalDesign", () => {
  it("decides by the design's category, not by its code", () => {
    expect(isBifocalDesign({ category: "bifocal" })).toBe(true);
    expect(isBifocalDesign("bifocal")).toBe(true);
    expect(isBifocalDesign({ category: "sv" })).toBe(false);
    expect(isBifocalDesign({ category: "prog" })).toBe(false);
    expect(isBifocalDesign(null)).toBe(false);
    expect(isBifocalDesign(undefined)).toBe(false);
    expect(isBifocalDesign({})).toBe(false);
  });
});

describe("bifocalPhotoAllowed — sphere 0.00 is inside the range (owner, 5 Dec 2026)", () => {
  it("plano with an addition, and 0.75, are offered", () => {
    expect(bifocalPhotoAllowed({ od: { sph: 0, cyl: 0, add: 3 }, os: { sph: 0, cyl: 0, add: 3 } }).allowed).toBe(true);
    expect(bifocalPhotoAllowed({ od: { sph: 0.75, cyl: 0, add: 2 }, os: { sph: 0, cyl: 0, add: 2 } }).allowed).toBe(true);
  });
});
