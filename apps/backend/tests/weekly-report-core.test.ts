import { buildWeeklyReport, forAudience } from "../src/lib/weekly-report/build";
import { reportTenantFrom, parseBranches } from "../src/lib/weekly-report/config";
import { emptyInputs, sampleInputs } from "../src/lib/weekly-report/sample";
import { addDays, localDate, mondayOf, previousWeekStart, weekOf } from "../src/lib/weekly-report/week";
import { PdfDoc, textWidth, toWinAnsi, wrapText } from "../src/lib/pdf-lite";
import { renderWeeklyReportPdf } from "../src/lib/weekly-report/render-pdf";
import { drawnStrings } from "./helpers-pdf-text";

const CFG_A = reportTenantFrom(
  { STOREFRONT_URL: "https://shop-a.example", LANDING_ORIGINS: "https://a.example", REPORT_BRANCHES: "n1:Norte,s1:Sur", REPORT_TIMEZONE: "America/Chicago" } as NodeJS.ProcessEnv,
  { name: "Cliente A", timezone: "America/Chicago", currency: "usd", brand: { emailPrimary: "#112233", emailAccent: "#aa8800" } }
);

const blocksOf = (r: ReturnType<typeof buildWeeklyReport>) => {
  const all: Array<{ available: boolean; reason?: string | null }> = [];
  for (const g of [r.store, r.landing, r.panel, r.security] as Array<Record<string, { available: boolean; reason?: string | null }>>) for (const b of Object.values(g)) all.push(b);
  return all;
};

describe("week helpers", () => {
  it("moves any day to its Monday and the previous week", () => {
    expect(mondayOf("2026-12-09")).toBe("2026-12-07");
    expect(addDays("2026-12-07", -7)).toBe("2026-11-30");
    expect(weekOf("2026-11-30").end).toBe("2026-12-06");
  });
  it("uses the tenant time zone for the local day", () => {
    const d = new Date("2026-12-07T03:00:00Z"); // still Sunday night in Chicago
    expect(localDate(d, "America/Chicago")).toBe("2026-12-06");
    expect(previousWeekStart(d, "America/Chicago")).toBe("2026-11-23");
    expect(previousWeekStart(d, "UTC")).toBe("2026-11-30");
  });
});

describe("pure model", () => {
  it("a week with nothing recorded has every block unavailable with a reason, and no invented number", () => {
    const r = buildWeeklyReport(emptyInputs(CFG_A));
    for (const b of blocksOf(r)) expect(b.available).toBe(false);
    for (const b of blocksOf(r)) expect(typeof b.reason).toBe("string");
    for (const f of r.summary.figures) expect(f.value).toBeNull();
  });
  it("the sample is flagged as sample and has available blocks", () => {
    const r = buildWeeklyReport(sampleInputs(CFG_A));
    expect(r.sample).toBe(true);
    expect(blocksOf(r).some((b) => b.available)).toBe(true);
  });
  it("the client copy has no internal data; the internal copy keeps it", () => {
    const r = buildWeeklyReport(sampleInputs(CFG_A));
    expect(forAudience(r, "client").internal).toBeNull();
    expect(forAudience(r, "internal").internal).not.toBeNull();
  });
  it("is deterministic", () => {
    expect(JSON.stringify(buildWeeklyReport(sampleInputs(CFG_A)))).toBe(JSON.stringify(buildWeeklyReport(sampleInputs(CFG_A))));
  });
  it("never carries patient, prescription or customer personal data keys", () => {
    const json = JSON.stringify(buildWeeklyReport(sampleInputs(CFG_A))).toLowerCase();
    for (const k of ['"patient', '"prescription', '"customer_name', '"customer_email', '"phone"', '"ip"']) expect(json).not.toContain(k);
  });
});

describe("config", () => {
  it("parses branches as CSV or JSON, validates ids", () => {
    expect(parseBranches("katy:Katy, houston:Houston")).toEqual([{ id: "katy", name: "Katy" }, { id: "houston", name: "Houston" }]);
    expect(parseBranches('[{"id":"a","name":"A"},{"id":"BAD ID"}]')).toEqual([{ id: "a", name: "A" }]);
    expect(parseBranches("")).toEqual([]);
  });
  it("has neutral defaults: no client in them", () => {
    const c = reportTenantFrom({} as NodeJS.ProcessEnv, { name: "X", timezone: "", currency: "", brand: { emailPrimary: "", emailAccent: "" } });
    expect(c.branches).toEqual([]);
    expect(c.landingOrigins).toEqual([]);
    expect(c.timezone).toBe("UTC");
    expect(JSON.stringify(c).toLowerCase()).not.toMatch(/rancho|rubi/);
  });
});

describe("pdf-lite", () => {
  it("writes a valid-looking PDF with xref and EOF, accents in WinAnsi, and breaks into pages", () => {
    const doc = new PdfDoc({ title: "Prueba ñ", created: new Date("2026-12-07T00:00:00Z") });
    const p = doc.addPage();
    p.text("Año Óptica áéíóú", 40, 60, { size: 12 });
    doc.addPage().text("Segunda", 40, 60, { size: 12 });
    const buf = doc.render();
    const s = buf.toString("latin1");
    expect(s.startsWith("%PDF-1.")).toBe(true);
    expect(s).toContain("xref");
    expect(s.trimEnd().endsWith("%%EOF")).toBe(true);
    expect((s.match(/\/Type \/Page\b/g) ?? []).length).toBe(2);
    expect(drawnStrings(buf).join("|")).toContain("Año Óptica áéíóú");
  });
  it("measures and wraps text", () => {
    expect(textWidth("iiii", "regular", 10)).toBeLessThan(textWidth("WWWW", "regular", 10));
    const lines = wrapText("una frase bastante larga que debe partirse en varias líneas", "regular", 10, 80);
    expect(lines.length).toBeGreaterThan(1);
    for (const l of lines) expect(textWidth(l, "regular", 10)).toBeLessThanOrEqual(80 + 1);
    expect(toWinAnsi("ñ").charCodeAt(0)).toBe(0xf1);
  });
  it("is deterministic", () => {
    const mk = () => {
      const d = new PdfDoc({ title: "t", created: new Date("2026-12-07T00:00:00Z") });
      d.addPage().text("hola", 10, 20, { size: 10 });
      return d.render().toString("latin1");
    };
    expect(mk()).toBe(mk());
  });
});

describe("render", () => {
  it("the sample carries the watermark; the empty week says Sin datos and shows no sample mark", () => {
    const sample = drawnStrings(renderWeeklyReportPdf(buildWeeklyReport(sampleInputs(CFG_A)), { audience: "client" })).join("\n");
    expect(sample).toContain("MUESTRA");
    const empty = drawnStrings(renderWeeklyReportPdf(buildWeeklyReport(emptyInputs(CFG_A)), { audience: "client" })).join("\n");
    expect(empty).toContain("Sin datos");
    expect(empty).not.toContain("MUESTRA");
  });
  it("the internal page only exists in the internal copy", () => {
    const r = buildWeeklyReport(sampleInputs(CFG_A));
    const client = renderWeeklyReportPdf(r, { audience: "client" });
    const internal = renderWeeklyReportPdf(r, { audience: "internal" });
    expect((internal.toString("latin1").match(/\/Type \/Page\b/g) ?? []).length).toBeGreaterThan((client.toString("latin1").match(/\/Type \/Page\b/g) ?? []).length);
  });
});
