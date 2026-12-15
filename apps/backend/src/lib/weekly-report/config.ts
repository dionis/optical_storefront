/**
 * F20 · everything about THE CLIENT the weekly report and the collector need, in one place and pure.
 *
 * Principle 7 of the spec: nothing of the client is written in the code. Everything here comes from the tenant's
 * configuration — the owner's profile / env that `tenant()` already reads (name, time zone, currency, brand colours)
 * and these variables, all with NEUTRAL defaults:
 *
 *   REPORT_TIMEZONE         IANA zone of the weeks and days           (default: GSHEET_TIMEZONE, else UTC)
 *   REPORT_STORE_LABEL      how the PDF calls the web shop            (default: its host, from STOREFRONT_URL)
 *   REPORT_LANDING_LABEL    how the PDF calls the business page       (default: the host of LANDING_ORIGINS[0])
 *   LANDING_ORIGINS         comma list of origins of the business page (no default: no page, no collection)
 *   REPORT_BRANCHES         branches: `id:Name,id2:Name 2` or JSON [{"id","name"}]  (default: none)
 *   REPORT_COLOR_PRIMARY    #rrggbb of the PDF band / headings        (default: the tenant's brand, else #0e2a4d)
 *   REPORT_COLOR_ACCENT     #rrggbb of the thin rule                  (default: the tenant's brand, else #c9a24a)
 *   REPORT_PROVIDER_NAME    footer, who runs the service              (default: D3E IT Consulting)
 *   REPORT_PANEL_LABEL      how the PDF calls the back office          (default: «Panel administrativo»)
 *
 * The web shop's own origins are STOREFRONT_URL / STOREFRONT_URLS (lib/storefront-origin.ts), as for the rest.
 */
import { defaultStorefrontOrigin, normalizeOrigin, storefrontOrigins } from "../storefront-origin";
import { tenant } from "../tenant";

export interface BranchConfig {
  id: string;
  name: string;
}

export interface ReportTenant {
  name: string;
  timezone: string;
  currency: string;
  /** Origins that may send `store` events (the shop's domains). */
  storeOrigins: string[];
  /** Origins that may send `landing` events (the business page's domains). */
  landingOrigins: string[];
  storeLabel: string;
  landingLabel: string;
  panelLabel: string;
  branches: BranchConfig[];
  colorPrimary: string;
  colorAccent: string;
  providerName: string;
}

const HEX = /^#[0-9a-f]{6}$/i;
const hexOr = (v: unknown, fallback: string): string => (typeof v === "string" && HEX.test(v.trim()) ? v.trim().toLowerCase() : fallback);

export const BRANCH_ID_RE = /^[a-z0-9][a-z0-9_-]{0,23}$/;

/** `katy:Katy, houston:Houston` or `[{"id":"katy","name":"Katy"}]` → the list; bad entries are dropped, ids de-duplicated. Pure. */
export function parseBranches(raw: unknown): BranchConfig[] {
  const out: BranchConfig[] = [];
  const add = (id: unknown, name: unknown) => {
    const i = String(id ?? "").trim().toLowerCase();
    const n = String(name ?? "").trim().slice(0, 60);
    if (BRANCH_ID_RE.test(i) && !out.some((b) => b.id === i)) out.push({ id: i, name: n || i });
  };
  const text = String(raw ?? "").trim();
  if (!text) return out;
  if (text.startsWith("[")) {
    try {
      for (const b of JSON.parse(text) as Array<{ id?: unknown; name?: unknown }>) add(b?.id, b?.name);
    } catch {
      /* not JSON: nothing */
    }
    return out;
  }
  for (const part of text.split(",")) {
    const [id, ...rest] = part.split(":");
    add(id, rest.join(":"));
  }
  return out;
}

const hostOf = (origin: string | undefined): string => {
  try {
    return origin ? new URL(origin).host : "";
  } catch {
    return "";
  }
};

/** The configuration of the report. `base` carries what `tenant()` knows (name, zone, currency, brand). Pure. */
export function reportTenantFrom(
  env: NodeJS.ProcessEnv,
  base: { name: string; timezone: string; currency: string; brand: { emailPrimary: string; emailAccent: string } }
): ReportTenant {
  const storeOrigins = storefrontOrigins(env);
  const landingOrigins = [
    ...new Set(
      String(env.LANDING_ORIGINS ?? "")
        .split(",")
        .map(normalizeOrigin)
        .filter((v): v is string => Boolean(v))
    ),
  ];
  const label = (v: unknown, fallback: string) => (typeof v === "string" && v.trim() ? v.trim().slice(0, 60) : fallback);
  return {
    name: base.name,
    timezone: label(env.REPORT_TIMEZONE, base.timezone || "UTC"),
    currency: base.currency || "usd",
    storeOrigins,
    landingOrigins,
    storeLabel: label(env.REPORT_STORE_LABEL, hostOf(defaultStorefrontOrigin(env)) || "Tienda en línea"),
    landingLabel: label(env.REPORT_LANDING_LABEL, hostOf(landingOrigins[0]) || "Página del negocio"),
    panelLabel: label(env.REPORT_PANEL_LABEL, "Panel administrativo"),
    branches: parseBranches(env.REPORT_BRANCHES),
    colorPrimary: hexOr(env.REPORT_COLOR_PRIMARY, hexOr(base.brand.emailPrimary, "#0e2a4d")),
    colorAccent: hexOr(env.REPORT_COLOR_ACCENT, hexOr(base.brand.emailAccent, "#c9a24a")),
    providerName: label(env.REPORT_PROVIDER_NAME, "D3E IT Consulting"),
  };
}

/** The configuration of THIS deployment. */
export function reportTenant(env: NodeJS.ProcessEnv = process.env): ReportTenant {
  const t = tenant();
  return reportTenantFrom(env, { name: t.name, timezone: t.timezone, currency: t.currency, brand: t.brand });
}

/** A time zone the runtime knows; otherwise UTC. */
export function safeZone(tz: string): string {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: tz });
    return tz;
  } catch {
    return "UTC";
  }
}
