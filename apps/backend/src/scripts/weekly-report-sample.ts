/**
 * F20 · writes the sample PDF and the «empty week» PDF to a folder, with no server and no database:
 *
 *   npx ts-node --transpile-only src/scripts/weekly-report-sample.ts <output folder>
 *
 * Produces `muestra.pdf` (invented figures, watermark «MUESTRA · DATOS DE EJEMPLO») and `semana-vacia.pdf` (nothing recorded
 * anywhere: every block must say «Sin datos esta semana» and show no number). Also `muestra-interno.pdf`, the internal copy.
 *
 * The client below is an EXAMPLE CONFIGURATION (the first client this was built for), passed as values, exactly as a
 * deployment would set them through its environment (lib/weekly-report/config.ts). Replace them to preview another client.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { buildWeeklyReport } from "../lib/weekly-report/build";
import { reportTenantFrom } from "../lib/weekly-report/config";
import { renderWeeklyReportPdf } from "../lib/weekly-report/render-pdf";
import { emptyInputs, sampleInputs } from "../lib/weekly-report/sample";

const out = process.argv[2] || ".";
mkdirSync(out, { recursive: true });

const cfg = reportTenantFrom(
  {
    STOREFRONT_URL: "https://rubilens.com",
    LANDING_ORIGINS: "https://opticaelrancho.com",
    REPORT_TIMEZONE: "America/Chicago",
    REPORT_BRANCHES: "katy:Katy,houston:Houston",
    REPORT_STORE_LABEL: "rubilens.com",
    REPORT_LANDING_LABEL: "opticaelrancho.com",
    REPORT_PANEL_LABEL: "Panel administrativo",
  } as NodeJS.ProcessEnv,
  { name: "Óptica El Rancho", timezone: "America/Chicago", currency: "usd", brand: { emailPrimary: "#0e2a4d", emailAccent: "#c9a24a" } }
);

const sample = buildWeeklyReport(sampleInputs(cfg));
const empty = buildWeeklyReport(emptyInputs(cfg));
writeFileSync(join(out, "muestra.pdf"), renderWeeklyReportPdf(sample, { audience: "client" }));
writeFileSync(join(out, "muestra-interno.pdf"), renderWeeklyReportPdf(sample, { audience: "internal" }));
writeFileSync(join(out, "semana-vacia.pdf"), renderWeeklyReportPdf(empty, { audience: "client" }));
console.log(`wrote muestra.pdf, muestra-interno.pdf and semana-vacia.pdf in ${out}`);
