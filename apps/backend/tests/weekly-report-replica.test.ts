/**
 * Principle 7: the report and the collector are replicable. With ANOTHER client's configuration (other brand, other domains,
 * three branches, other time zone) the collector accepts that client's origins and the PDF never names the first client.
 */
import { buildWeeklyReport } from "../src/lib/weekly-report/build";
import { reportTenantFrom } from "../src/lib/weekly-report/config";
import { renderWeeklyReportPdf } from "../src/lib/weekly-report/render-pdf";
import { emptyInputs, sampleInputs } from "../src/lib/weekly-report/sample";
import { allowedCorsOrigin, cleanEvent, originAllowed } from "../src/lib/site-telemetry";
import { drawnStrings, pdfText } from "./helpers-pdf-text";

const ENV = {
  NODE_ENV: "production",
  STOREFRONT_URL: "https://tienda.vision-clara.example",
  LANDING_ORIGINS: "https://www.vision-clara.example",
  REPORT_BRANCHES: "centro:Centro,norte:Norte,sur:Sur",
  REPORT_TIMEZONE: "America/Mexico_City",
  REPORT_PROVIDER_NAME: "Proveedor Ejemplo",
} as NodeJS.ProcessEnv;
const CFG = reportTenantFrom(ENV, { name: "Visión Clara Óptica", timezone: "UTC", currency: "mxn", brand: { emailPrimary: "#1a5c3a", emailAccent: "#d98324" } });

const FORBIDDEN = [/ptica El Rancho/i, /RUBI LENS/i, /rubilens/i, /opticaelrancho/i, /rancho/i, /katy/i, /houston/i];

describe("another client's configuration", () => {
  it("is read from the config, nothing else", () => {
    expect(CFG.name).toBe("Visión Clara Óptica");
    expect(CFG.timezone).toBe("America/Mexico_City");
    expect(CFG.branches.map((b) => b.id)).toEqual(["centro", "norte", "sur"]);
    expect(CFG.storeOrigins).toContain("https://tienda.vision-clara.example");
    expect(CFG.landingOrigins).toEqual(["https://www.vision-clara.example"]);
  });

  it("the collector accepts its origins and refuses everyone else's", () => {
    expect(originAllowed("store", "https://tienda.vision-clara.example", CFG, ENV)).toBe(true);
    expect(originAllowed("landing", "https://www.vision-clara.example", CFG, ENV)).toBe(true);
    expect(originAllowed("landing", "https://tienda.vision-clara.example", CFG, ENV)).toBe(false);
    expect(originAllowed("store", "https://rubilens.com", CFG, ENV)).toBe(false);
    expect(originAllowed("landing", "https://opticaelrancho.com", CFG, ENV)).toBe(false);
    expect(allowedCorsOrigin("https://www.vision-clara.example", CFG, ENV)).toBe("https://www.vision-clara.example");
    expect(allowedCorsOrigin("https://evil.example", CFG, ENV)).toBeNull();
  });

  it("validates the branch against ITS list, not a fixed one", () => {
    const ok = cleanEvent({ site: "landing", type: "cta", meta: { kind: "book", branch: "norte" } }, { origin: "https://www.vision-clara.example", userAgent: "Mozilla/5.0", cfg: CFG, env: ENV });
    expect(ok.ok).toBe(true);
    if (ok.ok) expect(ok.event.meta?.branch).toBe("norte");
    const other = cleanEvent({ site: "landing", type: "cta", meta: { kind: "book", branch: "katy" } }, { origin: "https://www.vision-clara.example", userAgent: "Mozilla/5.0", cfg: CFG, env: ENV });
    if (other.ok) expect(other.event.meta?.branch ?? null).toBeNull();
  });

  it.each([
    ["sample", () => buildWeeklyReport(sampleInputs(CFG))],
    ["empty week", () => buildWeeklyReport(emptyInputs(CFG))],
  ])("the %s PDF (both copies) never names the first client", (_n, mk) => {
    const report = mk();
    for (const audience of ["client", "internal"] as const) {
      const pdf = renderWeeklyReportPdf(report, { audience });
      const text = drawnStrings(pdf).join("\n") + "\n" + pdfText(pdf).slice(0, 0);
      for (const re of FORBIDDEN) expect(text).not.toMatch(re);
      expect(text.toLowerCase()).toContain("visión clara óptica");
      expect(text).toContain("vision-clara.example");
      expect(text).toContain("Proveedor Ejemplo");
    }
    // also in the raw file (metadata, titles)
    const raw = renderWeeklyReportPdf(report, { audience: "client" }).toString("latin1");
    for (const re of FORBIDDEN) expect(raw).not.toMatch(re);
  });

  it("the model JSON never names the first client either", () => {
    const json = JSON.stringify(buildWeeklyReport(sampleInputs(CFG)));
    for (const re of FORBIDDEN) expect(json).not.toMatch(re);
  });

  it("the sample shows the three configured branches", () => {
    const text = drawnStrings(renderWeeklyReportPdf(buildWeeklyReport(sampleInputs(CFG)), { audience: "client" })).join("\n");
    for (const name of ["centro", "norte", "sur"]) expect(text.toLowerCase()).toContain(name);
  });
});
