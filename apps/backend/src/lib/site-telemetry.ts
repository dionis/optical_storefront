/**
 * F20 · the anonymous collector, the pure half: what a public beacon may say, how it is cleaned, how a visitor is
 * fingerprinted for ONE day. No database, no request. The database half is lib/site-telemetry-data.ts and the route
 * src/api/telemetry/collect/route.ts.
 *
 * Privacy rules enforced here (and tested):
 *   - no cookie, no identifier that lasts: `visitor` = sha256(day salt | ip | user-agent) cut to 16 hex. The salt lives
 *     for one day, so the same person is two different visitors on two days (unique visitors are PER DAY);
 *   - the IP is used for that hash and for the rate limit and is NEVER stored or returned;
 *   - `path` has no query and no fragment; `ref_host` is only a host; `meta` is a whitelist per event type — anything
 *     else is dropped, so a script cannot smuggle a name, a mail or a prescription through it;
 *   - the sites and branches that exist come from the tenant's configuration (lib/weekly-report/config.ts), not from here.
 */
import { createHash } from "node:crypto";
import { normalizeChannel } from "./affiliate-core";
import { normalizeOrigin } from "./storefront-origin";
import { sanitizeLandingPath, sanitizeReferrerHost } from "./referral-visits";
import type { ReportTenant } from "./weekly-report/config";

export const COLLECT_MAX_BYTES = 2048;
export const COLLECT_PER_IP_PER_MIN = 120;
export const COLLECT_PER_SITE_PER_DAY = 20_000;
export const EVENT_RETENTION_DAYS = 400;

export const PUBLIC_SITES = ["store", "landing"] as const;
export type PublicSite = (typeof PUBLIC_SITES)[number];
export const DEVICES = ["mobile", "tablet", "desktop", "bot"] as const;
export type Device = (typeof DEVICES)[number];

const COMMON_TYPES = ["pageview"] as const;
const SITE_TYPES: Record<PublicSite, readonly string[]> = {
  store: [...COMMON_TYPES, "product_view", "add_to_cart", "checkout_start", "search", "affiliate_signup_view"],
  landing: [...COMMON_TYPES, "cta", "lead", "section"],
};
export const CTA_KINDS = ["whatsapp", "call", "map", "book", "store"] as const;
export const LEAD_KINDS = ["booking", "contact", "subscribe"] as const;

export type DropReason = "origin" | "shape" | "rate" | "cap";

export interface CleanEvent {
  site: PublicSite;
  type: string;
  path: string | null;
  ref_host: string | null;
  source: string;
  device: Device;
  lang: string | null;
  meta: Record<string, string | boolean | null> | null;
}

const HANDLE_RE = /^[a-z0-9][a-z0-9_-]{0,99}$/;
const SECTION_RE = /^[a-z0-9][a-z0-9_-]{0,39}$/;

const BOT_RE = /(bot|crawl|spider|slurp|facebookexternalhit|bingpreview|headlesschrome|lighthouse|pagespeed|gtmetrix|pingdom|uptime|monitor|curl\/|wget|python-requests|go-http|okhttp\/|axios|httpclient|preview)/i;
const TABLET_RE = /(ipad|tablet|kindle|silk\/|playbook)|(android(?!.*mobile))/i;
const MOBILE_RE = /(iphone|ipod|android.*mobile|windows phone|blackberry|opera mini|mobile)/i;

/** Device class from the user-agent and the window width (only to classify, never stored). Pure. */
export function deviceOf(userAgent: unknown, width?: unknown): Device {
  const ua = typeof userAgent === "string" ? userAgent : "";
  if (!ua.trim() || BOT_RE.test(ua)) return "bot";
  if (TABLET_RE.test(ua)) return "tablet";
  if (MOBILE_RE.test(ua)) return "mobile";
  const w = Number(width);
  if (Number.isFinite(w) && w > 0 && w < 600) return "mobile";
  return "desktop";
}

const SEARCH_HOSTS = /^(google|bing|duckduckgo|yahoo|ecosia|search\.brave|baidu|yandex|startpage|qwant|ask)\b/;

/** `direct`, `search`, a social channel (lib/affiliate-core.ts normalizeChannel) or `other`. Pure. */
export function sourceOf(refHost: string | null): string {
  if (!refHost) return "direct";
  const h = refHost.replace(/^(www|m|l|lm)\./, "");
  if (SEARCH_HOSTS.test(h)) return "search";
  const channel = normalizeChannel(undefined, refHost);
  return channel === "link" ? "other" : channel;
}

/** Path without ids that look like tokens (long opaque segments, anything with an `@`), ≤ 200 chars. Pure. */
export function cleanPath(value: unknown): string | null {
  const p = sanitizeLandingPath(value);
  if (!p) return null;
  return p
    .split("/")
    .map((seg) => (seg.includes("@") || /^[A-Za-z0-9_-]{28,}$/.test(seg) || /^\d{6,}$/.test(seg) ? ":id" : seg))
    .join("/")
    .slice(0, 200);
}

const pick = <T extends string>(v: unknown, list: readonly T[]): T | null => (typeof v === "string" && (list as readonly string[]).includes(v) ? (v as T) : null);

/** The branch id when it is one of the tenant's; otherwise null. Pure. */
export function cleanBranch(v: unknown, branches: ReadonlyArray<{ id: string }>): string | null {
  const id = typeof v === "string" ? v.trim().toLowerCase() : "";
  return id && branches.some((b) => b.id === id) ? id : null;
}

/** The whitelisted meta of an event of this site and type, or null when it has none / is malformed. Pure. */
export function cleanMeta(site: PublicSite, type: string, meta: unknown, branches: ReadonlyArray<{ id: string }>): Record<string, string | boolean | null> | null {
  const m = meta && typeof meta === "object" && !Array.isArray(meta) ? (meta as Record<string, unknown>) : {};
  if (site === "store") {
    if (type === "product_view" || type === "add_to_cart") {
      const handle = typeof m.handle === "string" ? m.handle.trim().toLowerCase() : "";
      return HANDLE_RE.test(handle) ? { handle } : null;
    }
    if (type === "search") return { has_results: m.has_results === true };
    return null;
  }
  if (type === "cta") {
    const kind = pick(m.kind, CTA_KINDS);
    return kind ? { kind, branch: cleanBranch(m.branch, branches) } : null;
  }
  if (type === "lead") {
    const kind = pick(m.kind, LEAD_KINDS);
    return kind ? { kind, branch: cleanBranch(m.branch, branches) } : null;
  }
  if (type === "section") {
    const id = typeof m.id === "string" ? m.id.trim().toLowerCase() : "";
    return SECTION_RE.test(id) ? { id } : null;
  }
  return null;
}

/** Events that cannot work without their meta. */
const NEEDS_META = new Set(["product_view", "add_to_cart", "cta", "lead", "section"]);

/** Whether `origin` may send events of `site` for this tenant (dev: localhost outside production). Pure. */
export function originAllowed(site: PublicSite, origin: string | null, cfg: Pick<ReportTenant, "storeOrigins" | "landingOrigins">, env: NodeJS.ProcessEnv = process.env): boolean {
  if (!origin) return false;
  const list = site === "store" ? cfg.storeOrigins : cfg.landingOrigins;
  if (list.includes(origin)) return true;
  if (env.NODE_ENV === "production") return false;
  try {
    const h = new URL(origin).hostname;
    return h === "localhost" || h === "127.0.0.1";
  } catch {
    return false;
  }
}

/** The origin a request claims: `Origin`, else the origin of `Referer`. Pure. */
export function requestOrigin(headers: Record<string, unknown>): string | null {
  const one = (v: unknown) => (Array.isArray(v) ? String(v[0] ?? "") : String(v ?? ""));
  return normalizeOrigin(one(headers["origin"])) ?? normalizeOrigin(one(headers["referer"]));
}

/** Every origin that may send anything (for CORS): the shop's and the business page's. Pure. */
export function allowedCorsOrigin(origin: string | null, cfg: Pick<ReportTenant, "storeOrigins" | "landingOrigins">, env: NodeJS.ProcessEnv = process.env): string | null {
  return origin && (originAllowed("store", origin, cfg, env) || originAllowed("landing", origin, cfg, env)) ? origin : null;
}

/** The body of the beacon as an object: JSON in a string (text/plain) or already parsed; null when it is neither or too big. Pure. */
export function parseBeaconBody(raw: unknown): Record<string, unknown> | null {
  if (raw && typeof raw === "object" && !Buffer.isBuffer(raw)) return raw as Record<string, unknown>;
  const text = Buffer.isBuffer(raw) ? raw.toString("utf8") : typeof raw === "string" ? raw : "";
  if (!text || Buffer.byteLength(text) > COLLECT_MAX_BYTES) return null;
  try {
    const v = JSON.parse(text) as unknown;
    return v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

export type CleanResult = { ok: true; event: CleanEvent } | { ok: false; reason: DropReason };

/** Validates and cleans one beacon. `ownHosts` are the hosts of the site itself (a visit from itself is not a referrer). Pure. */
export function cleanEvent(
  body: Record<string, unknown> | null,
  ctx: { origin: string | null; userAgent: string; cfg: Pick<ReportTenant, "storeOrigins" | "landingOrigins" | "branches">; env?: NodeJS.ProcessEnv }
): CleanResult {
  if (!body) return { ok: false, reason: "shape" };
  const site = pick(body.site, PUBLIC_SITES);
  if (!site) return { ok: false, reason: "shape" };
  if (!originAllowed(site, ctx.origin, ctx.cfg, ctx.env ?? process.env)) return { ok: false, reason: "origin" };
  const type = typeof body.type === "string" ? body.type : "";
  if (!SITE_TYPES[site].includes(type)) return { ok: false, reason: "shape" };
  const meta = cleanMeta(site, type, body.meta, ctx.cfg.branches);
  if (NEEDS_META.has(type) && !meta) return { ok: false, reason: "shape" };
  let refHost = sanitizeReferrerHost(body.ref);
  const own = new Set([...ctx.cfg.storeOrigins, ...ctx.cfg.landingOrigins].map((o) => new URL(o).hostname.replace(/^www\./, "")));
  if (refHost && own.has(refHost.replace(/^www\./, ""))) refHost = null;
  const lang = typeof body.lang === "string" && /^[a-z]{2}/i.test(body.lang.trim()) ? body.lang.trim().slice(0, 2).toLowerCase() : null;
  return {
    ok: true,
    event: {
      site,
      type,
      path: cleanPath(body.path),
      ref_host: refHost,
      source: sourceOf(refHost),
      device: deviceOf(ctx.userAgent, body.w),
      lang,
      meta,
    },
  };
}

/** The day's visitor fingerprint: 16 hex of sha256(salt|ip|user-agent). The IP goes in and is not kept. Pure. */
export function visitorHash(salt: string, ip: string, userAgent: string): string {
  return createHash("sha256").update(`${salt}|${ip.trim()}|${userAgent.trim().slice(0, 200)}`).digest("hex").slice(0, 16);
}

/** Fixed-window counter per key (the collector answers 204 even when it refuses, so it cannot use the 429 limiter). */
export function makeWindowLimiter(max: number, windowMs: number, now: () => number = Date.now) {
  const hits = new Map<string, number[]>();
  let lastSweep = 0;
  return {
    /** true = allowed (and counted). */
    hit(key: string): boolean {
      const t = now();
      if (t - lastSweep > windowMs) {
        for (const [k, list] of hits) {
          const live = list.filter((x) => t - x < windowMs);
          if (live.length) hits.set(k, live);
          else hits.delete(k);
        }
        lastSweep = t;
      }
      const live = (hits.get(key) ?? []).filter((x) => t - x < windowMs);
      if (live.length >= max) {
        hits.set(key, live);
        return false;
      }
      live.push(t);
      hits.set(key, live);
      return true;
    },
    reset(): void {
      hits.clear();
      lastSweep = 0;
    },
  };
}
