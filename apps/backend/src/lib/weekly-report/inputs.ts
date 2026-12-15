/**
 * F20 · what `buildWeeklyReport` needs: facts already read from the database, as plain aggregates. The loader
 * (load.ts) fills it from SQL; the sample (sample.ts) fills it with invented-but-declared example figures; tests fill it by hand.
 * A source that does not exist is `null` — never an empty list standing for «zero».
 */
import type { ReportTenant } from "./config";
import type { Counted } from "./types";
import type { WeekRange } from "./week";

export type FigureKey =
  | "store_visitors"
  | "store_orders"
  | "store_sales"
  | "landing_visitors"
  | "landing_leads"
  | "panel_logins"
  | "panel_actions"
  | "uptime_pct";

export interface SiteAgg {
  days: Array<{ day: string; pageviews: number; visitors: number; bot_pageviews: number }>;
  device: Counted[];
  lang: Counted[];
  source: Counted[];
  paths: Counted[];
  products: Array<{ key: string; title?: string | null; events: number; visitors: number }>;
  sections: Counted[];
  /** Σ of each day's unique visitors that did this type of event, by type. */
  steps: Record<string, number>;
  actions: Array<{ type: "cta" | "lead"; kind: string; branch: string | null; events: number; visitors: number }>;
  searches: { total: number; with_results: number };
}

export interface Since {
  /** First day with an event of each public site (any week). */
  store: string | null;
  landing: string | null;
  /** First day each store funnel step was seen. */
  storeSteps: Record<string, string | null>;
  /** First day of sale_fact. */
  sales: string | null;
  /** First day of the audit log. */
  audit: string | null;
  /** First day of the server-side measurements (the first heartbeat): counters, access log, availability. */
  server: string | null;
  /** First day of AI usage rows. */
  ai: string | null;
  /** First heartbeat instant (ISO). */
  firstBeat: string | null;
}

export interface PersonRow {
  user_id: string;
  logins: number;
  active_days: number;
  last_login: string | null;
}

export interface WeeklyInputs {
  week: WeekRange;
  now: Date;
  cfg: ReportTenant;
  sample?: boolean;
  server: { commit: string | null; migrations: "ok" | "failed" | "unknown" };
  since: Since;
  store: SiteAgg | null;
  landing: SiteAgg | null;
  sales: { orders: number; amount_cents: number; canceled_orders: number; canceled_amount_cents: number } | null;
  offline: { received: number; resolved: number } | null;
  affiliates: { clicks: number; unique_clicks: number; new_applications: number; attributed_orders: number; attributed_amount_cents: number; commission_cents: number } | null;
  /** Day → key → count, for the week. */
  counters: Record<string, Record<string, number>>;
  panel: {
    logins: PersonRow[];
    users: Record<string, { name: string; role: string | null }>;
    failed: Array<{ email: string; attempts: number; last: string | null }>;
    failed_total: number;
    /** Audit events of the week grouped by action and person (`actor` null = the system), every action except the `auth.*` ones. */
    actions: Array<{ action: string; actor: string | null; events: number }>;
    sessions_revoked: number;
    passwords_reset: number;
    counter_sales: Array<{ store: string; name: string; sales: number; amount_cents: number }>;
    late_tickets: number | null;
    void_requested: number;
    voided: number;
    discounts_approved: number;
    discounts_rejected: number;
    sensitive: Array<{ at: string; person: string; action: string; entity: string }>;
    sensitive_total: number;
  } | null;
  /** Heartbeat instants (ISO, ascending) from a day before the week to a day after, and the commit seen at each. */
  beats: Array<{ at: string; commit: string | null }>;
  internal: {
    ai: Array<{ provider: string; activity: string; calls: number; cost_usd: number }> | null;
    telemetry: { total: number; store: number; landing: number; bots: number } | null;
  } | null;
  /** The previous week's headline figures, each with whether that week was fully covered. */
  prev: Partial<Record<FigureKey, { value: number | null; complete: boolean }>>;
}
