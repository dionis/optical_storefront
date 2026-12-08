import { readFileSync } from "fs";
import { join } from "path";
import {
  DEFAULT_RX_USE_SETTING,
  effectiveRxType,
  isMultifocalRx,
  normalizeRxUseSetting,
  resolveRxUse,
  rxUseSettingDenied,
  workingRx,
} from "../src/lib/rx-use";
import { lensRxProblem, lensRxProblems, type LensRxDesign } from "../src/lib/pos-lens-rules";
import { cleanDetailsPatch } from "../src/lib/pos-sale-admin";
import { settingsDenied } from "../src/lib/pos-settings";
import { toSale, toStoredRx, rxUseOfPrescriptions, lastPrescription } from "../src/lib/pos-data";

/**
 * F17 «Para qué se hacen los lentes» (SPEC-F17): receta multifocal → lentes solo de lejos o solo de cerca.
 * Los casos de workingRx están en tests/fixtures/rx-use-cases.json, que es IDÉNTICO al del panel
 * (apps/capri-storefront/src/admin/pos/rx-use-cases.json): las dos implementaciones pasan los mismos casos.
 */

type Json = Record<string, unknown>;
const fixture = JSON.parse(readFileSync(join(__dirname, "fixtures", "rx-use-cases.json"), "utf8")) as { cases: Array<{ name: string; use: string; rx: Json | null; expect: Json }> };

/** Every key of `want` must equal the same key of `got`, recursively (a partial match). */
function expectPartial(got: unknown, want: unknown, path = "$"): void {
  if (want && typeof want === "object" && !Array.isArray(want)) {
    for (const [k, v] of Object.entries(want as Json)) expectPartial((got as Json)?.[k], v, `${path}.${k}`);
  } else {
    expect({ path, value: got }).toEqual({ path, value: want });
  }
}

describe("workingRx — the casos compartidos con el panel", () => {
  it("el archivo trae al menos los casos mínimos de la especificación", () => {
    expect(fixture.cases.length).toBeGreaterThanOrEqual(12);
  });
  it.each(fixture.cases.map((c) => [c.name, c] as const))("%s", (_name, c) => {
    expectPartial(workingRx(c.rx as never, c.use as never), c.expect);
  });
});

describe("workingRx — propiedades", () => {
  const rx = { od: { sph: -2, cyl: -0.5, axis: 90, add: 2.5 }, os: { sph: -2, add: 2.5 }, pd: 62, seg_height: 18 };
  it("no modifica la receta que recibe (la receta se guarda siempre completa)", () => {
    const before = JSON.stringify(rx);
    for (const use of ["full", "distance", "near"] as const) workingRx(rx, use);
    expect(JSON.stringify(rx)).toBe(before);
  });
  it("near y distance nunca llevan adición; full la conserva", () => {
    expect(workingRx(rx, "near").od.add).toBeNull();
    expect(workingRx(rx, "distance").os.add).toBeNull();
    expect(workingRx(rx, "full").od.add).toBe(2.5);
  });
  it("sin ruido de coma flotante (dos decimales)", () => {
    expect(workingRx({ od: { sph: 0.1, add: 0.2 }, os: { sph: -0.35, add: 2.05 } }, "near").od.sph).toBe(0.3);
    expect(workingRx({ od: { sph: 0.1, add: 0.2 }, os: { sph: -0.35, add: 2.05 } }, "near").os.sph).toBe(1.7);
  });
});

describe("isMultifocalRx / effectiveRxType", () => {
  it("multifocal = adición mayor que cero en algún ojo", () => {
    expect(isMultifocalRx({ od: { add: 2 }, os: { add: null } })).toBe(true);
    expect(isMultifocalRx({ od: { add: 0 }, os: { add: "" } })).toBe(false);
    expect(isMultifocalRx(null)).toBe(false);
  });
  it("el tipo efectivo: multifocal solo con full", () => {
    const mf = { od: { add: 2 }, os: { add: 2 } };
    expect(effectiveRxType(mf, "full")).toBe("multifocal");
    expect(effectiveRxType(mf, "distance")).toBe("sv");
    expect(effectiveRxType(mf, "near")).toBe("sv");
    expect(effectiveRxType({ od: {}, os: {} }, "full")).toBe("sv");
  });
});

describe("resolveRxUse — validación y normalización", () => {
  const mf = { od: { sph: -1, add: 2 }, os: { sph: -1, add: 2 } };
  const sv = { od: { sph: -1, add: null }, os: { sph: -1, add: null } };
  it("valor desconocido → invalid_rx_use", () => {
    expect(resolveRxUse("bifocal", mf)).toEqual({ reason: "invalid_rx_use" });
    expect(resolveRxUse(7, mf)).toEqual({ reason: "invalid_rx_use" });
    expect(resolveRxUse("", mf)).toEqual({ reason: "invalid_rx_use" });
    expect(resolveRxUse("near", null)).toEqual({ use: "full" });
  });
  it("sin valor: el ajuste por defecto de la tienda (full) en multifocal; full en lo demás", () => {
    expect(resolveRxUse(undefined, mf)).toEqual({ use: "full" });
    expect(resolveRxUse(null, mf, { enabled: true, default: "distance" })).toEqual({ use: "distance" });
    expect(resolveRxUse(undefined, sv, { enabled: true, default: "distance" })).toEqual({ use: "full" });
  });
  it("multifocal: acepta distance y near", () => {
    expect(resolveRxUse("distance", mf)).toEqual({ use: "distance" });
    expect(resolveRxUse("near", mf)).toEqual({ use: "near" });
    expect(resolveRxUse("full", mf)).toEqual({ use: "full" });
  });
  it("monofocal o sin receta con distance → full (se normaliza, no es error)", () => {
    expect(resolveRxUse("distance", sv)).toEqual({ use: "full" });
    expect(resolveRxUse("distance", null)).toEqual({ use: "full" });
  });
  it("near exige adición: con receta monofocal es rx_use_near_needs_add", () => {
    expect(resolveRxUse("near", sv)).toEqual({ reason: "rx_use_near_needs_add" });
  });
  it("con el ajuste apagado el servidor fuerza full (también near sobre monofocal: no hay error que dar)", () => {
    const off = { enabled: false, default: "full" as const };
    expect(resolveRxUse("near", mf, off)).toEqual({ use: "full" });
    expect(resolveRxUse("distance", mf, off)).toEqual({ use: "full" });
    expect(resolveRxUse("near", sv, off)).toEqual({ use: "full" });
    expect(resolveRxUse("nope", mf, off)).toEqual({ reason: "invalid_rx_use" });
  });
});

describe("ajuste de la tienda", () => {
  it("por defecto: activo y toda la receta", () => {
    expect(DEFAULT_RX_USE_SETTING).toEqual({ enabled: true, default: "full" });
    expect(normalizeRxUseSetting(undefined)).toEqual({ enabled: true, default: "full" });
    expect(normalizeRxUseSetting(null)).toEqual({ enabled: true, default: "full" });
  });
  it("normaliza lo guardado y descarta lo roto", () => {
    expect(normalizeRxUseSetting({ enabled: false, default: "near" })).toEqual({ enabled: false, default: "near" });
    expect(normalizeRxUseSetting({ enabled: "yes", default: "x" })).toEqual({ enabled: true, default: "full" });
  });
  it("la edición del dueño se valida", () => {
    expect(rxUseSettingDenied({ enabled: false })).toBeNull();
    expect(rxUseSettingDenied({ default: "distance" })).toBeNull();
    expect(rxUseSettingDenied({ default: "both" })).toBe("bad_rx_use_setting");
    expect(rxUseSettingDenied({ enabled: 1 })).toBe("bad_rx_use_setting");
    expect(rxUseSettingDenied("full")).toBe("bad_rx_use_setting");
    expect(rxUseSettingDenied(null)).toBe("bad_rx_use_setting");
    expect(settingsDenied({ rx_use: { default: "?" } })).toBe("bad_rx_use_setting");
    expect(settingsDenied({ rx_use: { enabled: true, default: "near" } })).toBeNull();
  });
});

describe("lentes que casan con el uso (el tipo efectivo)", () => {
  const sv: LensRxDesign = { code: "sv-basic", category: "sv", requires_add: false };
  const prog: LensRxDesign = { code: "prog-high", category: "prog", requires_add: true };
  const bif: LensRxDesign = { code: "bif-ft", category: "bifocal", requires_add: true };
  const mf = { od: { add: 2.25 }, os: { add: 2.25 } };
  it("full: multifocal sí, visión sencilla no (como siempre)", () => {
    expect(lensRxProblem(prog, mf)).toBeNull();
    expect(lensRxProblem(sv, mf)?.reason).toBe("design_no_add");
    expect(lensRxProblem(prog, mf, "full")).toBeNull();
  });
  it("distance y near: visión sencilla permitida; bifocal y progresivo no", () => {
    for (const use of ["distance", "near"] as const) {
      expect(lensRxProblem(sv, mf, use)).toBeNull();
      expect(lensRxProblem(prog, mf, use)?.reason).toBe("design_not_for_rx_use");
      expect(lensRxProblem(bif, mf, use)?.details).toMatchObject({ design_code: "bif-ft", rx_use: use });
    }
  });
  it("sin lente (solo montura) nunca es problema", () => {
    expect(lensRxProblem({ code: "frame-only", category: null, requires_add: false }, mf, "near")).toBeNull();
  });
  it("lensRxProblems pasa el uso a cada diseño", () => {
    expect(lensRxProblems([sv], mf, "near")).toBeNull();
    expect(lensRxProblems([sv, prog], mf, "near")?.reason).toBe("design_not_for_rx_use");
  });
  it("con una receta sin adición el uso no cambia nada (ya llega normalizado a full)", () => {
    expect(lensRxProblem(sv, { od: { add: null }, os: { add: null } }, "near")).toBeNull();
  });
});

describe("corregir la venta (cleanDetailsPatch)", () => {
  it("acepta rx_use válido y rechaza el desconocido con invalid_rx_use", () => {
    expect(cleanDetailsPatch({ rx_use: "near" })).toEqual({ patch: { rx_use: "near" } });
    expect(cleanDetailsPatch({ rx_use: "full" })).toEqual({ patch: { rx_use: "full" } });
    expect(cleanDetailsPatch({ rx_use: "mitad" })).toEqual({ reason: "invalid_rx_use" });
    expect(cleanDetailsPatch({ rx_use: null })).toEqual({ reason: "invalid_rx_use" });
  });
});

describe("lecturas: rx_use y working_rx se añaden, lo demás no cambia", () => {
  const saleRow = (over: Json = {}) => ({ id: "poss_1", number: "A-000001", establishment_id: "est_1", total_cents: 1000, status: "completed", created_at: "2026-12-07T10:00:00Z", ...over });
  it("la venta trae rx_use (full si la columna falta o viene rota)", () => {
    expect(toSale(saleRow({ rx_use: "near" }), []).rx_use).toBe("near");
    expect(toSale(saleRow({ rx_use: "distance" }), []).rx_use).toBe("distance");
    expect(toSale(saleRow(), []).rx_use).toBe("full");
    expect(toSale(saleRow({ rx_use: "otra" }), []).rx_use).toBe("full");
  });
  it("toStoredRx: la receta completa tal cual + rx_use full + working_rx", () => {
    const stored = toStoredRx({ id: "rx_1", kind: "new", created_at: "2026-12-07T10:00:00Z", od_sph: "-2.00", od_cyl: "-0.50", od_axis: 90, od_add: "2.50", os_sph: "-2.00", os_add: "2.50", pd_od: "31.5", pd_os: "31.5", seg_height: "18.0" });
    expect(stored.od).toMatchObject({ sph: -2, cyl: -0.5, axis: 90, add: 2.5 });
    expect(stored.rx_use).toBe("full");
    expect(stored.working_rx.od).toMatchObject({ sph: -2, add: 2.5 });
  });

  /** A fake of the knex handle: `pg("prescription")…` returns the rows, `pg.raw` the sale links. */
  const fakeContainer = (rxRows: Json[], links: Array<{ rid: string; rx_use: string }>, rawFails = false) => {
    const chain: Json = {};
    for (const m of ["whereNull", "where", "orderBy"]) chain[m] = () => chain;
    chain.limit = async () => rxRows;
    const pg = Object.assign(() => chain, { raw: async () => { if (rawFails) throw new Error("no table"); return { rows: links }; } });
    return { resolve: () => pg } as never;
  };
  const rxRow = { id: "rx_1", kind: "new", created_at: "2026-12-07T10:00:00Z", od_sph: -2, od_cyl: -0.5, od_axis: 90, od_add: 2.5, os_sph: -2, os_add: 2.5, pd_od: 31.5, pd_os: 31.5, seg_height: 18 };

  it("historial del paciente: una receta hecha «solo cerca» sigue completa y trae working_rx de cerca", async () => {
    const last = await lastPrescription(fakeContainer([rxRow], [{ rid: "rx_1", rx_use: "near" }]), "cus_1");
    expect(last?.rx_use).toBe("near");
    expect(last?.od).toMatchObject({ sph: -2, add: 2.5 }); // guardada completa
    expect(last?.seg_height).toBe(18);
    expect(last?.working_rx.od).toMatchObject({ sph: 0.5, cyl: -0.5, axis: 90, add: null });
    expect(last?.working_rx.pd_note).toBe("far_pd_for_near");
  });
  it("una receta sin venta con uso (o web) queda en full", async () => {
    const last = await lastPrescription(fakeContainer([rxRow], []), "cus_1");
    expect(last?.rx_use).toBe("full");
    expect(last?.working_rx.od.add).toBe(2.5);
  });
  it("si el vínculo no se puede leer, no es un error: full", async () => {
    const last = await lastPrescription(fakeContainer([rxRow], [], true), "cus_1");
    expect(last?.rx_use).toBe("full");
    expect((await rxUseOfPrescriptions(fakeContainer([], [], true), ["rx_1"])).size).toBe(0);
  });
});

describe("migraciones F17: solo aditivas, con down", () => {
  const read = (f: string) => readFileSync(join(__dirname, "..", "src", "modules", "pos", "migrations", f), "utf8");
  const up = (src: string) => src.replace(/\/\*[\s\S]*?\*\//g, "").split(/async\s+down\s*\(/)[0];
  const down = (src: string) => src.replace(/\/\*[\s\S]*?\*\//g, "").split(/async\s+down\s*\(/)[1] ?? "";
  it("CreatePos12: ADD COLUMN con DEFAULT 'full' NOT NULL y nada destructivo", () => {
    const src = read("CreatePos12.ts");
    expect(up(src)).toMatch(/ALTER TABLE pos_sale ADD COLUMN IF NOT EXISTS rx_use TEXT NOT NULL DEFAULT 'full'/);
    expect(up(src)).not.toMatch(/DROP|TRUNCATE|DELETE|RENAME|ALTER COLUMN|UPDATE/i);
    expect(down(src)).toMatch(/DROP COLUMN IF EXISTS rx_use/);
  });
  it("CreatePos2RxUse: la columna del ajuste, nullable, tras CreatePos2 por nombre", () => {
    const src = read("CreatePos2RxUse.ts");
    expect(up(src)).toMatch(/ALTER TABLE pos_setting ADD COLUMN IF NOT EXISTS rx_use JSONB;/);
    expect(up(src)).not.toMatch(/DROP|TRUNCATE|DELETE|RENAME|ALTER COLUMN|UPDATE|NOT NULL/i);
    expect(down(src)).toMatch(/DROP COLUMN IF EXISTS rx_use/);
    expect("CreatePos2RxUse.ts" > "CreatePos2.ts").toBe(true);
  });
  it("el modelo declara las dos columnas", () => {
    expect(readFileSync(join(__dirname, "..", "src", "modules", "pos", "models", "sale.ts"), "utf8")).toMatch(/rx_use: model\.text\(\)\.default\("full"\)/);
    expect(readFileSync(join(__dirname, "..", "src", "modules", "pos", "models", "setting.ts"), "utf8")).toMatch(/rx_use: model\.json\(\)\.nullable\(\)/);
  });
});
