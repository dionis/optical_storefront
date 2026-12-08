import crypto from "crypto";
import type { Knex } from "@mikro-orm/knex";
import type { MedusaContainer } from "@medusajs/framework/types";
import { ContainerRegistrationKeys } from "@medusajs/framework/utils";
import { normalizeSellerSourceLoose } from "./order-board";
import { tenant } from "./tenant";

/**
 * Referral access / visit tracking (`referral_visit` table).
 * Pure sanitization/aggregation helpers first, Knex queries after.
 */

const SESSION_RE = /^[A-Za-z0-9_-]{8,80}$/;

function visitSecret(): string {
  return (
    process.env.SELLER_LINK_SECRET ||
    process.env.ORDER_ACCESS_SECRET ||
    process.env.JWT_SECRET ||
    process.env.COOKIE_SECRET ||
    "referral-visit-fallback"
  );
}

/**
 * Daily salted HMAC of IP + User-Agent so unique visitor counts do not store
 * raw IPs in the database. Pure given `dayISO` and `secret`.
 */
export function hashVisitor(
  ip: string,
  userAgent: string,
  dayISO = new Date().toISOString().slice(0, 10),
  secret = visitSecret()
): string {
  return crypto
    .createHmac("sha256", secret)
    .update(`${dayISO}|${ip.trim()}|${userAgent.trim().slice(0, 200)}`)
    .digest("hex")
    .slice(0, 32);
}

export function sanitizeSessionKey(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const v = value.trim();
  return SESSION_RE.test(v) ? v : null;
}

export function sanitizeLandingPath(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const raw = value.trim();
  if (!raw) return null;
  const withoutQuery = raw.split("?")[0].split("#")[0].trim();
  if (!withoutQuery) return "/";
  const path = withoutQuery.startsWith("/") ? withoutQuery : `/${withoutQuery}`;
  return path.slice(0, 200);
}

export function sanitizeReferrerHost(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const raw = value.trim();
  if (!raw) return null;
  try {
    const u = raw.includes("://") ? new URL(raw) : new URL(`https://${raw}`);
    const host = u.hostname.toLowerCase().slice(0, 120);
    return host || null;
  } catch {
    const clean = raw.toLowerCase().replace(/[^a-z0-9.-]/g, "").slice(0, 120);
    return clean || null;
  }
}

export function conversionRatePct(orders: number, uniqueVisitors: number): number {
  if (!uniqueVisitors || uniqueVisitors <= 0) return 0;
  return Math.round((orders / uniqueVisitors) * 1000) / 10;
}

export interface VisitSourceSummary {
  source: string;
  visits: number;
  unique_visitors: number;
}

export interface SellerVisitSummary {
  visits: number;
  unique_visitors: number;
  visits_by_source: VisitSourceSummary[];
}

export interface VisitRow {
  id: string;
  seller_id: string;
  seller_code: string;
  source: string;
  landing_path: string | null;
  storefront_origin: string | null;
  referrer_host: string | null;
  converted_order_id: string | null;
  visited_at: string;
}

export interface RecordVisitInput {
  sellerId: string;
  sellerCode: string;
  source: string | null;
  landingPath: string | null;
  storefrontOrigin: string | null;
  referrerHost: string | null;
  sessionKey: string;
  visitorHash: string;
  now?: Date;
}

/**
 * Inserts one visit row idempotently per `(seller_code, session_key)`.
 * Matches the partial unique index `IDX_referral_visit_session (seller_code, session_key) WHERE deleted_at IS NULL`.
 */
export async function recordReferralVisit(container: MedusaContainer, input: RecordVisitInput): Promise<{ recorded: boolean }> {
  const pg = container.resolve<Knex>(ContainerRegistrationKeys.PG_CONNECTION);
  const now = input.now ?? new Date();
  const id = `rvis_${crypto.randomBytes(10).toString("hex")}`;
  const source = normalizeSellerSourceLoose(input.source) ?? "link";
  const result = await pg.raw<{ rows?: Array<{ id: string }> }>(
    `INSERT INTO referral_visit (
       id, seller_id, seller_code, source, landing_path, storefront_origin,
       referrer_host, session_key, visitor_hash, converted_order_id,
       visited_at, created_at, updated_at, deleted_at
     ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, ?, ?, NULL)
     ON CONFLICT (seller_code, session_key) WHERE deleted_at IS NULL DO NOTHING
     RETURNING id`,
    [
      id,
      input.sellerId,
      input.sellerCode.toUpperCase(),
      source,
      input.landingPath,
      input.storefrontOrigin,
      input.referrerHost,
      input.sessionKey,
      input.visitorHash,
      now,
      now,
      now,
    ]
  );
  return { recorded: (result.rows?.length ?? 0) > 0 };
}

/** Links a completed web order back to the visit session that brought the buyer (best-effort). */
export async function markVisitConverted(
  container: MedusaContainer,
  sessionKey: string,
  sellerCode: string,
  orderId: string
): Promise<void> {
  const cleanKey = sanitizeSessionKey(sessionKey);
  if (!cleanKey || !sellerCode || !orderId) return;
  const pg = container.resolve<Knex>(ContainerRegistrationKeys.PG_CONNECTION);
  await pg("referral_visit")
    .whereNull("deleted_at")
    .whereNull("converted_order_id")
    .where({ seller_code: sellerCode.trim().toUpperCase(), session_key: cleanKey })
    .update({ converted_order_id: orderId, updated_at: new Date() });
}

/** Channel stored on the visit of this session (what the click arrived through), or null when there is none. */
export async function visitSourceOfSession(container: MedusaContainer, sessionKey: string, sellerCode: string): Promise<string | null> {
  const cleanKey = sanitizeSessionKey(sessionKey);
  if (!cleanKey || !sellerCode) return null;
  const pg = container.resolve<Knex>(ContainerRegistrationKeys.PG_CONNECTION);
  const row = (await pg("referral_visit")
    .whereNull("deleted_at")
    .where({ seller_code: sellerCode.trim().toUpperCase(), session_key: cleanKey })
    .first("source")) as { source?: string | null } | undefined;
  return row?.source ? String(row.source) : null;
}

function applyLocalVisitDateRange(q: Knex.QueryBuilder, pg: Knex, from?: string | null, to?: string | null): void {
  const tz = tenant().timezone || "UTC";
  if (from) {
    const fromDay = from.slice(0, 10);
    if (/^\d{4}-\d{2}-\d{2}$/.test(fromDay)) {
      q.whereRaw("(visited_at AT TIME ZONE ?)::date >= ?", [tz, fromDay]);
    } else {
      q.where("visited_at", ">=", from);
    }
  }
  if (to) {
    const toDay = to.slice(0, 10);
    if (/^\d{4}-\d{2}-\d{2}$/.test(toDay)) {
      q.whereRaw("(visited_at AT TIME ZONE ?)::date <= ?", [tz, toDay]);
    } else {
      q.where("visited_at", "<=", to);
    }
  }
}

export async function visitStatsBySeller(
  container: MedusaContainer,
  opts: { from?: string | null; to?: string | null; sellerIds?: string[] }
): Promise<Map<string, SellerVisitSummary>> {
  const pg = container.resolve<Knex>(ContainerRegistrationKeys.PG_CONNECTION);
  const q = pg("referral_visit").whereNull("deleted_at");
  if (opts.sellerIds?.length) q.whereIn("seller_id", opts.sellerIds);
  applyLocalVisitDateRange(q, pg, opts.from, opts.to);

  const [totals, bySrc] = (await Promise.all([
    q
      .clone()
      .select("seller_id")
      .select(pg.raw("COUNT(*)::int AS visits"))
      .select(pg.raw("COUNT(DISTINCT visitor_hash)::int AS unique_visitors"))
      .groupBy("seller_id"),
    q
      .clone()
      .select("seller_id", "source")
      .select(pg.raw("COUNT(*)::int AS visits"))
      .select(pg.raw("COUNT(DISTINCT visitor_hash)::int AS unique_visitors"))
      .groupBy("seller_id", "source"),
  ])) as [
    Array<{ seller_id: string; visits: number; unique_visitors: number }>,
    Array<{ seller_id: string; source: string; visits: number; unique_visitors: number }>,
  ];

  const srcMap = new Map<string, VisitSourceSummary[]>();
  for (const r of bySrc) {
    const list = srcMap.get(r.seller_id) ?? [];
    list.push({
      source: r.source || "link",
      visits: Number(r.visits) || 0,
      unique_visitors: Number(r.unique_visitors) || 0,
    });
    srcMap.set(r.seller_id, list);
  }

  const out = new Map<string, SellerVisitSummary>();
  for (const r of totals) {
    const list = (srcMap.get(r.seller_id) ?? []).sort((a, b) => b.visits - a.visits || a.source.localeCompare(b.source));
    out.set(r.seller_id, {
      visits: Number(r.visits) || 0,
      unique_visitors: Number(r.unique_visitors) || 0,
      visits_by_source: list,
    });
  }
  return out;
}

export async function listSellerVisits(
  container: MedusaContainer,
  sellerId: string,
  opts: { from?: string | null; to?: string | null; limit?: number } = {}
): Promise<VisitRow[]> {
  const pg = container.resolve<Knex>(ContainerRegistrationKeys.PG_CONNECTION);
  const q = pg("referral_visit").whereNull("deleted_at").where({ seller_id: sellerId });
  applyLocalVisitDateRange(q, pg, opts.from, opts.to);
  const rows = (await q
    .orderBy("visited_at", "desc")
    .limit(Math.min(200, Math.max(1, opts.limit ?? 100)))
    .select("id", "seller_id", "seller_code", "source", "landing_path", "storefront_origin", "referrer_host", "converted_order_id", "visited_at")) as Array<
    Record<string, unknown>
  >;
  return rows.map((r) => ({
    id: String(r["id"]),
    seller_id: String(r["seller_id"]),
    seller_code: String(r["seller_code"]),
    source: String(r["source"] || "link"),
    landing_path: (r["landing_path"] as string | null) ?? null,
    storefront_origin: (r["storefront_origin"] as string | null) ?? null,
    referrer_host: (r["referrer_host"] as string | null) ?? null,
    converted_order_id: (r["converted_order_id"] as string | null) ?? null,
    visited_at: r["visited_at"] instanceof Date ? r["visited_at"].toISOString() : String(r["visited_at"]),
  }));
}
