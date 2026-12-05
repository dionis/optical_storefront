import fs from "fs";
import path from "path";
import { LensOptionError } from "../src/lib/lens-quote";
import { assertWebBifocalPhoto, BifocalPhotoError, bifocalPhotoRefusal, loadRxById } from "../src/lib/web-photo-guard";

type Rows = Record<string, unknown[]>;
/** A knex stand-in: every query on a table answers that table's rows; records which tables were read. */
function fakePg(rows: Rows) {
  const reads: string[] = [];
  const pg = ((table: string) => {
    reads.push(table);
    const q: Record<string, unknown> = {};
    for (const m of ["whereNull", "where", "limit"]) q[m] = () => q;
    q["then"] = (res: (v: unknown[]) => unknown, rej: (e: unknown) => unknown) => Promise.resolve(rows[table] ?? []).then(res, rej);
    q["catch"] = (f: (e: unknown) => unknown) => Promise.resolve(rows[table] ?? []).catch(f);
    return q;
  }) as never;
  return { pg, reads };
}

const designs = [{ code: "bifocal", category: "bifocal" }, { code: "sv", category: "sv" }, { code: "prog-mid", category: "prog" }];
const GOOD = { od: { sph: 2, cyl: 0, add: 2.5 }, os: { sph: 2, cyl: 0, add: 2.5 } };
const BAD_CYL = { od: { sph: 2, cyl: -0.5, add: 2.5 }, os: { sph: 2, cyl: -0.5, add: 2.5 } };

describe("assertWebBifocalPhoto", () => {
  const one = (code: string) => ({ lens_design: designs.filter((d) => d.code === code) });

  it("passes a bifocal with a photochromic inside the range", async () => {
    await expect(assertWebBifocalPhoto(fakePg(one("bifocal")).pg, { design_code: "bifocal", photo_code: "photo-grey" }, GOOD)).resolves.toBeUndefined();
  });

  it("refuses it outside the range, as a LensOptionError with its own reason", async () => {
    const attempt = assertWebBifocalPhoto(fakePg(one("bifocal")).pg, { design_code: "bifocal", photo_code: "trans-x-grey" }, BAD_CYL);
    await expect(attempt).rejects.toBeInstanceOf(LensOptionError);
    await expect(attempt).rejects.toBeInstanceOf(BifocalPhotoError);
    await expect(attempt).rejects.toMatchObject({ reason: "photo_not_offered_bifocal", code: "trans-x-grey", design_code: "bifocal", category: "bifocal", rule_reason: "cyl" });
    await expect(attempt).rejects.toThrow(/is not offered/);
  });

  it("refuses it with no prescription (no_rx)", async () => {
    await expect(assertWebBifocalPhoto(fakePg(one("bifocal")).pg, { design_code: "bifocal", photo_code: "photo-grey" }, null)).rejects.toMatchObject({ rule_reason: "no_rx" });
  });

  it("does not touch single vision, progressives, frame only, or a bifocal without photochromic", async () => {
    await expect(assertWebBifocalPhoto(fakePg(one("sv")).pg, { design_code: "sv", photo_code: "photo-grey" }, BAD_CYL)).resolves.toBeUndefined();
    await expect(assertWebBifocalPhoto(fakePg(one("prog-mid")).pg, { design_code: "prog-mid", photo_code: "photo-grey" }, BAD_CYL)).resolves.toBeUndefined();
    await expect(assertWebBifocalPhoto(fakePg(one("bifocal")).pg, { design_code: "bifocal", photo_code: null }, BAD_CYL)).resolves.toBeUndefined();
    const f = fakePg({});
    await expect(assertWebBifocalPhoto(f.pg, { design_code: "frame-only", photo_code: "photo-grey" }, BAD_CYL)).resolves.toBeUndefined();
    expect(f.reads).toEqual([]);
  });

  it("an unknown design is left for the quote to report", async () => {
    await expect(assertWebBifocalPhoto(fakePg({}).pg, { design_code: "nope", photo_code: "photo-grey" }, null)).resolves.toBeUndefined();
  });

  it("loads the prescription only when a bifocal photochromic is in play", async () => {
    const load = jest.fn(async () => BAD_CYL);
    await assertWebBifocalPhoto(fakePg(one("sv")).pg, { design_code: "sv", photo_code: "photo-grey" }, load);
    expect(load).not.toHaveBeenCalled();
    await expect(assertWebBifocalPhoto(fakePg(one("bifocal")).pg, { design_code: "bifocal", photo_code: "photo-grey" }, load)).rejects.toBeInstanceOf(BifocalPhotoError);
    expect(load).toHaveBeenCalledTimes(1);
  });
});

describe("bifocalPhotoRefusal / loadRxById", () => {
  it("shapes the 400 body for the new error only", () => {
    const e = new BifocalPhotoError("photo-grey", "bifocal", "bifocal", "sph");
    expect(bifocalPhotoRefusal(e)).toEqual({ error: "photo_not_offered_bifocal: photo-grey is not offered for bifocal (bifocal)", message: "photo_not_offered_bifocal: photo-grey is not offered for bifocal (bifocal)", reason: "photo_not_offered_bifocal", rule_reason: "sph" });
    expect(bifocalPhotoRefusal(new LensOptionError("photo_unavailable", "x", "sv", "sv"))).toBeNull();
    expect(bifocalPhotoRefusal(new Error("boom"))).toBeNull();
  });
  it("reads the row a line points to; none without an id", async () => {
    expect(await loadRxById(fakePg({}).pg, null)).toBeNull();
    expect(await loadRxById(fakePg({ prescription: [{ id: "p1", od_sph: 2 }] }).pg, "p1")).toEqual({ id: "p1", od_sph: 2 });
    expect(await loadRxById(fakePg({}).pg, "missing")).toBeNull();
  });
});

describe("the till is untouched", () => {
  const src = path.join(__dirname, "..", "src");
  const read = (f: string) => fs.readFileSync(path.join(src, f), "utf8");
  const walk = (d: string): string[] => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]));

  it("only the four store routes (+ matrix, which exposes the numbers) import the rule or the guard", () => {
    const users = walk(src)
      .filter((f) => /\.tsx?$/.test(f))
      .filter((f) => /web-photo-(rule|guard)/.test(fs.readFileSync(f, "utf8")))
      .map((f) => path.relative(src, f).split(path.sep).join("/"))
      .sort();
    expect(users).toEqual([
      "api/store/carts/[id]/configured-line/route.ts",
      "api/store/carts/[id]/revalidate/route.ts",
      "api/store/lens-config/matrix/route.ts",
      "api/store/lens-config/price/route.ts",
      "api/store/lens-config/quote/route.ts",
      "lib/web-photo-guard.ts",
    ]);
  });

  it("quoteSale / computeLensBreakdown never mention the rule", () => {
    expect(read("lib/pos-data.ts")).not.toMatch(/web-photo|bifocalPhoto|BifocalPhoto/);
    expect(read("lib/lens-quote.ts")).not.toMatch(/web-photo|bifocalPhotoAllowed|assertWebBifocalPhoto/);
  });
});
