/**
 * F20 · `loadWeeklyInputs(container, weekStart)`: reads the database into the aggregates `buildWeeklyReport` takes.
 * Every read is independent and fails alone: a source that cannot be read becomes `null` (the block says «no se pudo leer»),
 * never an invented zero. Read-only; no personal data of customers or patients is selected — only counts, days, the
 * staff's own names and the emails typed in failed panel sign-ins.
 */
import type { Logger, MedusaContainer } from "@medusajs/framework/types";
import { ContainerRegistrationKeys } from "@medusajs/framework/utils";
import type { Knex } from "@mikro-orm/knex";
import { getStaffScope } from "../staff-scope";
import { sellerStats } from "../sellers";
import { reportTenant, safeZone, type ReportTenant } from "./config";
import { buildWeeklyReport, figuresForComparison, SENSITIVE_ACTIONS } from "./build";
import type { Since, SiteAgg, WeeklyInputs } from "./inputs";
import type { Counted } from "./types";
import { addDays, localMidnight, weekOf } from "./week";

const num = (v: unknown) => Number(v ?? 0) || 0;
type Rows<T> = { rows: T[] };

async function safe<T>(container: MedusaContainer, what: string, fn: () => Promise<T>): Promise<T | null> {
  try {
    return await fn();
  } catch (e) {
    try {
      container.resolve<Logger>(ContainerRegistrationKeys.LOGGER).warn(`[weekly-report] could not read ${what}: ${(e as Error).message}`);
    } catch {
      /* no logger */
    }
    return null;
  }
}

/** A tenant-local date from a timestamp column, in SQL. */
const LOCAL = (col: string) => `to_char(${col} AT TIME ZONE ?, 'YYYY-MM-DD')`;

async function siteAgg(pg: Knex, site: "store" | "landing", w: { start: string; end: string }): Promise<SiteAgg> {
  const base = `FROM site_event WHERE site = ? AND day BETWEEN ? AND ? AND deleted_at IS NULL`;
  const args = [site, w.start, w.end];
  const dim = async (col: string, extra = ""): Promise<Counted[]> => {
    const r = (await pg.raw(
      `SELECT key, SUM(pv)::int AS events, SUM(v)::int AS visitors FROM (
         SELECT day, COALESCE(NULLIF(${col}, ''), '—') AS key, COUNT(*) AS pv, COUNT(DISTINCT visitor) AS v
         ${base} AND type = 'pageview' AND device <> 'bot' ${extra} GROUP BY day, 2) t GROUP BY key ORDER BY events DESC, key LIMIT 30`,
      args
    )) as Rows<{ key: string; events: number; visitors: number }>;
    return r.rows.map((x) => ({ key: x.key, events: num(x.events), visitors: num(x.visitors) }));
  };
  const days = (await pg.raw(
    `SELECT day,
            COUNT(*) FILTER (WHERE type = 'pageview' AND device <> 'bot')::int AS pageviews,
            COUNT(DISTINCT visitor) FILTER (WHERE type = 'pageview' AND device <> 'bot')::int AS visitors,
            COUNT(*) FILTER (WHERE type = 'pageview' AND device = 'bot')::int AS bot_pageviews
       ${base} GROUP BY day ORDER BY day`,
    args
  )) as Rows<{ day: string; pageviews: number; visitors: number; bot_pageviews: number }>;
  const metaCount = async (type: string, field: string): Promise<Counted[]> => {
    const r = (await pg.raw(
      `SELECT key, SUM(n)::int AS events, SUM(v)::int AS visitors FROM (
         SELECT day, meta->>'${field}' AS key, COUNT(*) AS n, COUNT(DISTINCT visitor) AS v
         ${base} AND type = ? AND device <> 'bot' AND meta->>'${field}' IS NOT NULL GROUP BY day, 2) t GROUP BY key ORDER BY events DESC, key LIMIT 30`,
      [...args, type]
    )) as Rows<{ key: string; events: number; visitors: number }>;
    return r.rows.map((x) => ({ key: x.key, events: num(x.events), visitors: num(x.visitors) }));
  };
  const steps = (await pg.raw(
    `SELECT type, SUM(v)::int AS n FROM (SELECT day, type, COUNT(DISTINCT visitor) AS v ${base} AND type <> 'pageview' AND device <> 'bot' GROUP BY day, type) t GROUP BY type`,
    args
  )) as Rows<{ type: string; n: number }>;
  const actions = (await pg.raw(
    `SELECT type, kind, branch, SUM(n)::int AS events, SUM(v)::int AS visitors FROM (
       SELECT day, type, meta->>'kind' AS kind, meta->>'branch' AS branch, COUNT(*) AS n, COUNT(DISTINCT visitor) AS v
       ${base} AND type IN ('cta', 'lead') AND device <> 'bot' GROUP BY day, 2, 3, 4) t GROUP BY type, kind, branch`,
    args
  )) as Rows<{ type: "cta" | "lead"; kind: string; branch: string | null; events: number; visitors: number }>;
  const search = (await pg.raw(
    `SELECT COUNT(*)::int AS total, COUNT(*) FILTER (WHERE meta->>'has_results' = 'true')::int AS with_results ${base} AND type = 'search' AND device <> 'bot'`,
    args
  )) as Rows<{ total: number; with_results: number }>;
  const products = site === "store" ? await metaCount("product_view", "handle") : [];
  return {
    days: days.rows.map((d) => ({ day: d.day, pageviews: num(d.pageviews), visitors: num(d.visitors), bot_pageviews: num(d.bot_pageviews) })),
    device: await dim("device"),
    lang: await dim("lang"),
    source: await dim("source"),
    paths: await dim("path"),
    products: products.map((p) => ({ key: p.key, events: p.events, visitors: p.visitors })),
    sections: site === "landing" ? await metaCount("section", "id") : [],
    steps: Object.fromEntries(steps.rows.map((s) => [s.type, num(s.n)])),
    actions: actions.rows.map((a) => ({ type: a.type, kind: String(a.kind ?? ""), branch: a.branch ?? null, events: num(a.events), visitors: num(a.visitors) })),
    searches: { total: num(search.rows[0]?.total), with_results: num(search.rows[0]?.with_results) },
  };
}

async function resolveProductTitles(pg: Knex, agg: SiteAgg): Promise<void> {
  const handles = agg.products.map((p) => p.key);
  if (!handles.length) return;
  const r = (await pg.raw(`SELECT handle, title FROM product WHERE handle = ANY(?) AND deleted_at IS NULL`, [handles])) as Rows<{ handle: string; title: string }>;
  const titles = new Map(r.rows.map((x) => [x.handle, x.title]));
  for (const p of agg.products) p.title = titles.get(p.key) ?? null;
}

async function sinceOf(pg: Knex, tz: string): Promise<Since> {
  const one = async (sql: string, args: string[] = []): Promise<string | null> => {
    try {
      const r = (await pg.raw(sql, args)) as Rows<{ d: string | null }>;
      return r.rows[0]?.d ?? null;
    } catch {
      return null;
    }
  };
  const stepRows = await (async () => {
    try {
      return ((await pg.raw(`SELECT type, MIN(day) AS d FROM site_event WHERE site = 'store' AND deleted_at IS NULL GROUP BY type`)) as Rows<{ type: string; d: string }>).rows;
    } catch {
      return [];
    }
  })();
  const firstBeat = await (async () => {
    try {
      return ((await pg.raw(`SELECT MIN(at) AS at FROM site_heartbeat WHERE deleted_at IS NULL`)) as Rows<{ at: Date | string | null }>).rows[0]?.at ?? null;
    } catch {
      return null;
    }
  })();
  return {
    store: await one(`SELECT MIN(day) AS d FROM site_event WHERE site = 'store' AND deleted_at IS NULL`),
    landing: await one(`SELECT MIN(day) AS d FROM site_event WHERE site = 'landing' AND deleted_at IS NULL`),
    storeSteps: Object.fromEntries(stepRows.map((r) => [r.type, r.d])),
    sales: await one(`SELECT MIN(sold_date_local) AS d FROM sale_fact WHERE deleted_at IS NULL`),
    audit: await one(`SELECT MIN(${LOCAL("created_at")}) AS d FROM audit_event WHERE deleted_at IS NULL`, [tz]),
    server: firstBeat ? await one(`SELECT ${LOCAL("?::timestamptz")} AS d`, [new Date(firstBeat).toISOString(), tz]) : null,
    ai: await one(`SELECT MIN(${LOCAL("created_at")}) AS d FROM ai_usage_event WHERE deleted_at IS NULL`, [tz]),
    firstBeat: firstBeat ? new Date(firstBeat).toISOString() : null,
  };
}

async function staffNames(container: MedusaContainer, pg: Knex, ids: string[]): Promise<Record<string, { name: string; role: string | null }>> {
  const out: Record<string, { name: string; role: string | null }> = {};
  const list = [...new Set(ids.filter(Boolean))];
  if (!list.length) return out;
  const users = (await pg.raw(
    `SELECT u.id, u.email, u.first_name, u.last_name, p.display_name FROM "user" u LEFT JOIN staff_profile p ON p.user_id = u.id AND p.deleted_at IS NULL WHERE u.id = ANY(?)`,
    [list]
  )) as Rows<{ id: string; email: string | null; first_name: string | null; last_name: string | null; display_name: string | null }>;
  for (const u of users.rows) {
    const full = `${u.first_name ?? ""} ${u.last_name ?? ""}`.trim();
    out[u.id] = { name: u.display_name?.trim() || full || u.email || "Usuario", role: null };
  }
  for (const id of list) {
    try {
      const scope = await getStaffScope(container, id);
      out[id] = { name: out[id]?.name ?? "Usuario", role: scope.role };
    } catch {
      /* the role stays unknown */
    }
  }
  return out;
}

export interface LoadOptions {
  /** Also read the previous week to compare headline figures (default true). */
  withPrevious?: boolean;
  cfg?: ReportTenant;
}

/** Reads everything one week's report needs. `now` is the emission time. */
export async function loadWeeklyInputs(container: MedusaContainer, weekStart: string, now: Date = new Date(), opts: LoadOptions = {}): Promise<WeeklyInputs> {
  const cfg = opts.cfg ?? reportTenant();
  const tz = safeZone(cfg.timezone);
  const week = weekOf(weekStart);
  const pg = container.resolve<Knex>(ContainerRegistrationKeys.PG_CONNECTION);
  const S = <T>(what: string, fn: () => Promise<T>) => safe(container, what, fn);
  const range = [week.start, week.end];
  const auditRange = `${LOCAL("created_at")} BETWEEN ? AND ?`;
  const aArgs = [tz, ...range];
  const startInstant = localMidnight(week.start, tz);
  const endInstant = localMidnight(addDays(week.end, 1), tz);

  const since = (await S("the first dates of each source", () => sinceOf(pg, tz))) ?? ({ store: null, landing: null, storeSteps: {}, sales: null, audit: null, server: null, ai: null, firstBeat: null } as Since);

  const store = since.store ? await S("the shop's visits", async () => {
    const a = await siteAgg(pg, "store", week);
    await resolveProductTitles(pg, a).catch(() => undefined);
    return a;
  }) : null;
  const landing = since.landing ? await S("the business page's visits", () => siteAgg(pg, "landing", week)) : null;

  const sales = await S("web sales", async () => {
    const r = (await pg.raw(
      `SELECT COUNT(DISTINCT order_id) FILTER (WHERE status = 'active')::int AS orders,
              COALESCE(SUM(total_cents) FILTER (WHERE status = 'active'), 0)::bigint AS cents,
              COUNT(DISTINCT order_id) FILTER (WHERE status = 'voided')::int AS canceled,
              COALESCE(SUM(total_cents) FILTER (WHERE status = 'voided'), 0)::bigint AS canceled_cents
         FROM sale_fact WHERE deleted_at IS NULL AND channel = 'web' AND sold_date_local BETWEEN ? AND ?`,
      range
    )) as Rows<{ orders: number; cents: string; canceled: number; canceled_cents: string }>;
    const x = r.rows[0];
    return { orders: num(x?.orders), amount_cents: num(x?.cents), canceled_orders: num(x?.canceled), canceled_amount_cents: num(x?.canceled_cents) };
  });

  const offline = await S("offline requests", async () => {
    const r = (await pg.raw(
      `SELECT COUNT(*) FILTER (WHERE ${LOCAL("created_at")} BETWEEN ? AND ?)::int AS received,
              COUNT(*) FILTER (WHERE handled_at IS NOT NULL AND status <> 'new' AND ${LOCAL("handled_at")} BETWEEN ? AND ?)::int AS resolved
         FROM offline_request WHERE deleted_at IS NULL`,
      [tz, ...range, tz, ...range]
    )) as Rows<{ received: number; resolved: number }>;
    return { received: num(r.rows[0]?.received), resolved: num(r.rows[0]?.resolved) };
  });

  const affiliates = await S("affiliates", async () => {
    const clicks = (await pg.raw(
      `SELECT COALESCE(SUM(n), 0)::int AS clicks, COALESCE(SUM(v), 0)::int AS uniq FROM (
         SELECT ${LOCAL("visited_at")} AS day, COUNT(*) AS n, COUNT(DISTINCT visitor_hash) AS v FROM referral_visit
          WHERE deleted_at IS NULL AND ${LOCAL("visited_at")} BETWEEN ? AND ? GROUP BY 1) t`,
      [tz, tz, ...range]
    )) as Rows<{ clicks: number; uniq: number }>;
    const apps = (await pg.raw(`SELECT COUNT(*)::int AS n FROM seller WHERE kind = 'promoter' AND deleted_at IS NULL AND applied_at IS NOT NULL AND ${LOCAL("applied_at")} BETWEEN ? AND ?`, aArgs)) as Rows<{ n: number }>;
    const stats = await sellerStats(container, { from: week.start, to: week.end, store: "web", kind: "promoter" });
    const mine = stats.sellers.filter((s) => s.orders > 0 || s.commission > 0);
    return {
      clicks: num(clicks.rows[0]?.clicks),
      unique_clicks: num(clicks.rows[0]?.uniq),
      new_applications: num(apps.rows[0]?.n),
      attributed_orders: mine.reduce((a, s) => a + s.orders, 0),
      attributed_amount_cents: Math.round(mine.reduce((a, s) => a + s.revenue, 0) * 100),
      commission_cents: Math.round(mine.reduce((a, s) => a + s.commission, 0) * 100),
    };
  });

  const counters = (await S("daily counters", async () => {
    const r = (await pg.raw(`SELECT day, key, count FROM site_counter_day WHERE day BETWEEN ? AND ? AND deleted_at IS NULL`, range)) as Rows<{ day: string; key: string; count: number }>;
    const out: Record<string, Record<string, number>> = {};
    for (const x of r.rows) (out[x.day] ??= {})[x.key] = num(x.count);
    return out;
  })) ?? {};

  const panel = await S("the panel's activity", async () => {
    const logins = (await pg.raw(
      `SELECT actor_user_id AS user_id, COUNT(*)::int AS logins, COUNT(DISTINCT ${LOCAL("created_at")})::int AS active_days, MAX(created_at) AS last_login
         FROM audit_event WHERE deleted_at IS NULL AND action = 'auth.login_ok' AND actor_user_id IS NOT NULL AND ${auditRange} GROUP BY actor_user_id`,
      [tz, ...aArgs]
    )) as Rows<{ user_id: string; logins: number; active_days: number; last_login: Date | string | null }>;
    const failed = (await pg.raw(
      `SELECT lower(after->>'email') AS email, COUNT(*)::int AS attempts, MAX(created_at) AS last FROM audit_event
        WHERE deleted_at IS NULL AND action = 'auth.login_fail' AND ${auditRange} GROUP BY 1 ORDER BY attempts DESC LIMIT 10`,
      aArgs
    )) as Rows<{ email: string | null; attempts: number; last: Date | string | null }>;
    const failedTotal = (await pg.raw(`SELECT COUNT(*)::int AS n FROM audit_event WHERE deleted_at IS NULL AND action = 'auth.login_fail' AND ${auditRange}`, aArgs)) as Rows<{ n: number }>;
    const actions = (await pg.raw(
      `SELECT action, actor_user_id AS actor, COUNT(*)::int AS events FROM audit_event
        WHERE deleted_at IS NULL AND action NOT LIKE 'auth.%' AND ${auditRange} GROUP BY 1, 2`,
      aArgs
    )) as Rows<{ action: string; actor: string | null; events: number }>;
    const misc = (await pg.raw(
      `SELECT COUNT(*) FILTER (WHERE action = 'session.revoke')::int AS revoked,
              COUNT(*) FILTER (WHERE action = 'password.reset' OR (action = 'session.revoke' AND after->>'reason' = 'password_recovered'))::int AS resets,
              COUNT(*) FILTER (WHERE action = 'sale.void_request')::int AS void_req,
              COUNT(*) FILTER (WHERE action = 'sale.void')::int AS voided,
              COUNT(*) FILTER (WHERE action = 'discount.approve')::int AS disc_ok,
              COUNT(*) FILTER (WHERE action = 'discount.reject')::int AS disc_no
         FROM audit_event WHERE deleted_at IS NULL AND ${auditRange}`,
      aArgs
    )) as Rows<Record<string, number>>;
    const sensitiveActions = Object.keys(SENSITIVE_ACTIONS);
    const sens = (await pg.raw(
      `SELECT created_at AS at, actor_user_id AS actor, action, entity FROM audit_event
        WHERE deleted_at IS NULL AND action = ANY(?) AND ${auditRange} ORDER BY created_at DESC LIMIT 25`,
      [sensitiveActions, ...aArgs]
    )) as Rows<{ at: Date | string; actor: string | null; action: string; entity: string }>;
    const sensTotal = (await pg.raw(`SELECT COUNT(*)::int AS n FROM audit_event WHERE deleted_at IS NULL AND action = ANY(?) AND ${auditRange}`, [sensitiveActions, ...aArgs])) as Rows<{ n: number }>;
    const stores = (await pg.raw(
      `SELECT sf.establishment_id AS store, COALESCE(e.name, sf.establishment_id, '—') AS name, COUNT(DISTINCT sf.order_id)::int AS sales, COALESCE(SUM(sf.total_cents), 0)::bigint AS cents
         FROM sale_fact sf LEFT JOIN establishment e ON e.id = sf.establishment_id
        WHERE sf.deleted_at IS NULL AND sf.channel = 'pos' AND sf.status = 'active' AND sf.sold_date_local BETWEEN ? AND ?
        GROUP BY 1, 2 ORDER BY name`,
      range
    )) as Rows<{ store: string | null; name: string; sales: number; cents: string }>;
    const late = await S("late tickets", async () => {
      const r = (await pg.raw(
        `SELECT COUNT(*)::int AS n FROM pos_sale WHERE deleted_at IS NULL AND status = 'completed' AND promised_on BETWEEN ? AND ?
            AND (delivered_at IS NULL OR ${LOCAL("delivered_at")} > promised_on)`,
        [...range, tz]
      )) as Rows<{ n: number }>;
      return num(r.rows[0]?.n);
    });
    const ids = [...logins.rows.map((r) => r.user_id), ...sens.rows.map((r) => r.actor ?? "")];
    const users = await staffNames(container, pg, ids);
    const m = misc.rows[0] ?? {};
    return {
      logins: logins.rows.map((r) => ({ user_id: r.user_id, logins: num(r.logins), active_days: num(r.active_days), last_login: r.last_login ? new Date(r.last_login).toISOString() : null })),
      users,
      failed: failed.rows.filter((r) => r.email).map((r) => ({ email: String(r.email), attempts: num(r.attempts), last: r.last ? new Date(r.last).toISOString() : null })),
      failed_total: num(failedTotal.rows[0]?.n),
      actions: actions.rows.map((r) => ({ action: r.action, actor: r.actor, events: num(r.events) })),
      sessions_revoked: num(m.revoked),
      passwords_reset: num(m.resets),
      counter_sales: stores.rows.map((r) => ({ store: String(r.store ?? ""), name: r.name, sales: num(r.sales), amount_cents: num(r.cents) })),
      late_tickets: late,
      void_requested: num(m.void_req),
      voided: num(m.voided),
      discounts_approved: num(m.disc_ok),
      discounts_rejected: num(m.disc_no),
      sensitive: sens.rows.map((r) => ({ at: new Date(r.at).toISOString(), person: r.actor ? users[r.actor]?.name ?? "Usuario ya no existe" : "Sistema", action: r.action, entity: r.entity })),
      sensitive_total: num(sensTotal.rows[0]?.n),
    };
  });

  const beats = (await S("heartbeats", async () => {
    const lo = new Date(startInstant.getTime() - 86_400_000).toISOString();
    const hi = new Date(endInstant.getTime() + 86_400_000).toISOString();
    const r = (await pg.raw(`SELECT at, commit FROM site_heartbeat WHERE deleted_at IS NULL AND at BETWEEN ? AND ? ORDER BY at`, [lo, hi])) as Rows<{ at: Date | string; commit: string | null }>;
    const before = (await pg.raw(`SELECT at, commit FROM site_heartbeat WHERE deleted_at IS NULL AND at < ? AND commit IS NOT NULL ORDER BY at DESC LIMIT 1`, [lo])) as Rows<{ at: Date | string; commit: string | null }>;
    return [...before.rows, ...r.rows].map((x) => ({ at: new Date(x.at).toISOString(), commit: x.commit }));
  })) ?? [];

  const internal = await S("the internal block", async () => {
    const ai = await S("AI usage", async () => {
      const r = (await pg.raw(
        `SELECT provider, activity, COUNT(*) FILTER (WHERE status = 'ok')::int AS calls, COALESCE(SUM(cost_usd) FILTER (WHERE status = 'ok'), 0)::float AS cost
           FROM ai_usage_event WHERE deleted_at IS NULL AND ${auditRange} GROUP BY 1, 2`,
        aArgs
      )) as Rows<{ provider: string; activity: string; calls: number; cost: number }>;
      return r.rows.map((x) => ({ provider: x.provider, activity: x.activity, calls: num(x.calls), cost_usd: num(x.cost) }));
    });
    const telemetry = await S("telemetry rows", async () => {
      const r = (await pg.raw(
        `SELECT COUNT(*)::int AS total, COUNT(*) FILTER (WHERE site = 'store')::int AS store, COUNT(*) FILTER (WHERE site = 'landing')::int AS landing, COUNT(*) FILTER (WHERE device = 'bot')::int AS bots
           FROM site_event WHERE deleted_at IS NULL AND day BETWEEN ? AND ?`,
        range
      )) as Rows<{ total: number; store: number; landing: number; bots: number }>;
      const x = r.rows[0];
      return { total: num(x?.total), store: num(x?.store), landing: num(x?.landing), bots: num(x?.bots) };
    });
    return { ai, telemetry };
  });

  let prev: WeeklyInputs["prev"] = {};
  if (opts.withPrevious !== false) {
    const prevInputs = await loadWeeklyInputs(container, addDays(weekStart, -7), now, { ...opts, withPrevious: false, cfg });
    prev = figuresForComparison(buildWeeklyReport(prevInputs));
  }

  return {
    week,
    now,
    cfg,
    server: { commit: process.env.SOURCE_COMMIT || null, migrations: process.env.MEDUSA_MIGRATE_STATUS === "failed" ? "failed" : process.env.MEDUSA_MIGRATE_STATUS ? "ok" : "unknown" },
    since,
    store,
    landing,
    sales,
    offline,
    affiliates,
    counters,
    panel,
    beats,
    internal,
    prev,
  };
}

/** Loads and builds one week's report. */
export async function generateWeeklyReport(container: MedusaContainer, weekStart: string, now: Date = new Date(), opts: LoadOptions = {}) {
  return buildWeeklyReport(await loadWeeklyInputs(container, weekStart, now, opts));
}
