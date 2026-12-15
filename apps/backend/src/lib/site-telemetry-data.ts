/**
 * F20 · the collector's database half: events, the day's salt, counters, the heartbeat and the retention.
 * Every function here is best-effort and never throws: measuring must never break or slow the thing it measures.
 *
 * The statements start with an EMPTY operation-log tag (the constant NO_TAG: base64url of `{}`): without it
 * lib/operation-log-context.ts would put the caller's IP in a comment in front of the INSERT. The tables are
 * excluded from the operation log anyway (migration CreateSiteTelemetry1); this keeps the IP out of the statement text
 * too (database logs, pg_stat_statements).
 */
import { randomBytes } from "node:crypto";
import type { Logger, MedusaContainer } from "@medusajs/framework/types";
import { ContainerRegistrationKeys, generateEntityId } from "@medusajs/framework/utils";
import type { Knex } from "@mikro-orm/knex";
import { COLLECT_PER_SITE_PER_DAY, EVENT_RETENTION_DAYS, visitorHash, type CleanEvent } from "./site-telemetry";
import { reportTenant } from "./weekly-report/config";
import { addDays, localDate } from "./weekly-report/week";

const NO_TAG = "/*oplog:e30*/ ";
const pgOf = (c: MedusaContainer) => c.resolve<Knex>(ContainerRegistrationKeys.PG_CONNECTION);
const logOf = (c: MedusaContainer) => c.resolve<Logger>(ContainerRegistrationKeys.LOGGER);

/** Counter keys written by the server (`:group` suffixes are listed in the report's «Cómo se mide»). */
export const COUNTER_KEYS = [
  "http_5xx",
  "rate_limited",
  "auth_ok_panel",
  "auth_fail_panel",
  "auth_blocked_panel",
  "telemetry_dropped",
  "affiliate_login_fail",
  "affiliate_locked",
  "affiliate_honeypot",
] as const;

/** Adds `n` to a day's counter, atomically. false when it could not. */
export async function bumpCounter(container: MedusaContainer, key: string, n = 1, day?: string, tz = "UTC"): Promise<boolean> {
  try {
    const d = day ?? localDate(new Date(), tz);
    await pgOf(container).raw(
      `${NO_TAG}INSERT INTO site_counter_day (id, day, key, count) VALUES (?, ?, ?, ?)
       ON CONFLICT (day, key) DO UPDATE SET count = site_counter_day.count + EXCLUDED.count, updated_at = NOW()`,
      [generateEntityId("", "scd"), d, key.slice(0, 60), n]
    );
    return true;
  } catch (e) {
    try {
      logOf(container).warn(`[telemetry] counter ${key} not written: ${(e as Error).message}`);
    } catch {
      /* no logger */
    }
    return false;
  }
}

// ── the day's salt ──────────────────────────────────────────────────────────

const saltCache = new Map<string, string>();

/** The salt of `day`: from memory, else the table, else created. The previous days are forgotten from memory. */
export async function daySalt(container: MedusaContainer, day: string): Promise<string> {
  const hit = saltCache.get(day);
  if (hit) return hit;
  for (const k of saltCache.keys()) if (k !== day) saltCache.delete(k);
  const pg = pgOf(container);
  const fresh = randomBytes(16).toString("hex");
  await pg.raw(`${NO_TAG}INSERT INTO site_day_salt (id, day, salt) VALUES (?, ?, ?) ON CONFLICT (day) DO NOTHING`, [generateEntityId("", "ssl"), day, fresh]);
  const r = (await pg.raw(`SELECT salt FROM site_day_salt WHERE day = ? LIMIT 1`, [day])) as { rows: Array<{ salt: string }> };
  const salt = r.rows[0]?.salt ?? fresh;
  saltCache.set(day, salt);
  return salt;
}

/** Test hook. */
export function resetTelemetryMemory(): void {
  saltCache.clear();
  dayCounts.clear();
}

// ── the daily ceiling per site ──────────────────────────────────────────────

const dayCounts = new Map<string, number>();

async function underCap(container: MedusaContainer, site: string, day: string): Promise<boolean> {
  const key = `${site}|${day}`;
  if (!dayCounts.has(key)) {
    for (const k of dayCounts.keys()) if (!k.endsWith(`|${day}`)) dayCounts.delete(k);
    const r = (await pgOf(container).raw(`SELECT COUNT(*)::int AS n FROM site_event WHERE site = ? AND day = ? AND deleted_at IS NULL`, [site, day])) as { rows: Array<{ n: number }> };
    dayCounts.set(key, Number(r.rows[0]?.n ?? 0));
  }
  const n = dayCounts.get(key) ?? 0;
  if (n >= COLLECT_PER_SITE_PER_DAY) return false;
  dayCounts.set(key, n + 1);
  return true;
}

/**
 * Stores one clean event. `ip` is hashed and dropped. Returns "ok", or "cap" when the site reached its daily ceiling
 * (the caller counts it as dropped). A database error is swallowed (logged) and answers "error".
 */
export async function recordSiteEvent(
  container: MedusaContainer,
  event: CleanEvent,
  who: { ip: string; userAgent: string },
  tz: string,
  now: Date = new Date()
): Promise<"ok" | "cap" | "error"> {
  try {
    const day = localDate(now, tz);
    if (!(await underCap(container, event.site, day))) return "cap";
    const salt = await daySalt(container, day);
    await pgOf(container).raw(
      `${NO_TAG}INSERT INTO site_event (id, site, type, path, ref_host, source, device, lang, visitor, meta, day)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?::jsonb, ?)`,
      [
        generateEntityId("", "sev"),
        event.site,
        event.type,
        event.path,
        event.ref_host,
        event.source,
        event.device,
        event.lang,
        visitorHash(salt, who.ip, who.userAgent),
        event.meta ? JSON.stringify(event.meta) : null,
        day,
      ]
    );
    return "ok";
  } catch (e) {
    logOf(container).warn(`[telemetry] event not written: ${(e as Error).message}`);
    return "error";
  }
}

// ── heartbeat and retention ─────────────────────────────────────────────────

/** One «the server is alive» row, with the deployed commit; also forgets the salts of past days. */
export async function writeHeartbeat(container: MedusaContainer, tz: string, now: Date = new Date(), commit: string | null = process.env.SOURCE_COMMIT || null): Promise<void> {
  try {
    const pg = pgOf(container);
    await pg.raw(`${NO_TAG}INSERT INTO site_heartbeat (id, at, commit) VALUES (?, ?, ?)`, [generateEntityId("", "shb"), now.toISOString(), commit ? commit.slice(0, 40) : null]);
    await pg.raw(`${NO_TAG}DELETE FROM site_day_salt WHERE day < ?`, [localDate(now, tz)]);
  } catch (e) {
    logOf(container).warn(`[telemetry] heartbeat not written: ${(e as Error).message}`);
  }
}

/** Weekly cleanup: events past 400 days, heartbeats past 60, counters past 400. Small batches. Returns the rows removed. */
export async function pruneTelemetry(container: MedusaContainer, tz: string, now: Date = new Date()): Promise<{ events: number; heartbeats: number; counters: number }> {
  const out = { events: 0, heartbeats: 0, counters: 0 };
  try {
    const pg = pgOf(container);
    const cutoff = addDays(localDate(now, tz), -EVENT_RETENTION_DAYS);
    for (let i = 0; i < 200; i++) {
      const r = (await pg.raw(`${NO_TAG}DELETE FROM site_event WHERE id IN (SELECT id FROM site_event WHERE day < ? LIMIT 5000)`, [cutoff])) as { rowCount?: number };
      out.events += r.rowCount ?? 0;
      if (!r.rowCount) break;
    }
    const hb = (await pg.raw(`${NO_TAG}DELETE FROM site_heartbeat WHERE at < ?`, [new Date(now.getTime() - 60 * 86_400_000).toISOString()])) as { rowCount?: number };
    out.heartbeats = hb.rowCount ?? 0;
    const c = (await pg.raw(`${NO_TAG}DELETE FROM site_counter_day WHERE day < ?`, [cutoff])) as { rowCount?: number };
    out.counters = c.rowCount ?? 0;
  } catch (e) {
    logOf(container).warn(`[telemetry] prune failed: ${(e as Error).message}`);
  }
  return out;
}

/** Fire-and-forget day counter in the tenant's time zone; never throws, never waits. */
export function countServer(container: MedusaContainer, key: string): void {
  try {
    void bumpCounter(container, key, 1, undefined, reportTenant().timezone).catch(() => undefined);
  } catch {
    /* counting never matters more than the request */
  }
}
