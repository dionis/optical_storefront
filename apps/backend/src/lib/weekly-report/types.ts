/**
 * F20 · the model of the weekly report. Plain JSON, stored in `weekly_report.data`, served by the admin route and drawn by
 * render-pdf.ts. Every block says how well it is covered (`coverage`) and, when it has no source, `available: false` with a
 * `reason` — a number is never made up to fill a block.
 */
export const REPORT_VERSION = 1;

export interface Coverage {
  from: string;
  to: string;
  /** The whole week is inside the period this source has been measured, and the week is over. */
  complete: boolean;
  /** First day this source has data, when that falls inside the week («se mide desde…»). */
  since?: string | null;
  note?: string | null;
}

export interface Block<T> {
  available: boolean;
  reason?: string;
  coverage: Coverage;
  data: T | null;
}

export interface Counted {
  key: string;
  label?: string;
  events: number;
  visitors: number;
}

export interface DayPoint {
  day: string;
  pageviews: number;
  visitors: number;
}

export interface VisitsData {
  pageviews: number;
  /** Σ of each day's unique visitors (a person who came on 3 days counts 3). Bots excluded. */
  visitors: number;
  bot_pageviews: number;
  by_day: DayPoint[];
  by_device: Counted[];
  by_lang: Counted[];
  by_source: Counted[];
}

export interface ContentData {
  top_pages: Counted[];
  top_products?: Array<Counted & { title?: string | null }>;
  sections?: Counted[];
}

export interface FunnelStep {
  key: string;
  label: string;
  value: number | null;
  /** Share of the previous step; null for the first or when a step is not measured. */
  rate_pct: number | null;
  /** Day this step began to be measured, when after the week's start. */
  since?: string | null;
}

export interface FunnelData {
  steps: FunnelStep[];
  note: string;
}

export interface WebSalesData {
  orders: number;
  amount_cents: number;
  avg_ticket_cents: number | null;
  canceled_orders: number;
  canceled_amount_cents: number;
  refunds_note: string;
}

export interface OfflineData {
  received: number;
  resolved: number;
}

export interface AffiliatesData {
  clicks: number;
  unique_clicks: number;
  new_applications: number;
  attributed_orders: number;
  attributed_amount_cents: number;
  commission_cents: number;
}

export interface SecurityCounts {
  affiliate_login_fail: number;
  affiliate_locked: number;
  affiliate_honeypot: number;
  rate_limited_store: number;
  telemetry_dropped: number;
}

export interface BranchRow {
  branch: string;
  name: string;
  /** Per kind (`whatsapp`, `call`… / `booking`, `contact`, `subscribe`). */
  by_kind: Record<string, number>;
  total: number;
}

export interface ActionsData {
  rows: BranchRow[];
  /** Events without a (known) branch, by kind. */
  unassigned: Record<string, number>;
  total: number;
  visitors_who_acted: number;
}

export interface LandingConversion {
  visitors: number;
  acted: number;
  leads: number;
  acted_pct: number | null;
  leads_pct: number | null;
}

export interface PersonAccess {
  user_id: string;
  name: string;
  role: string | null;
  logins: number;
  active_days: number;
  last_login: string | null;
}

export interface FailedAttempt {
  email: string;
  attempts: number;
  last: string | null;
}

export interface PanelAccessData {
  people: PersonAccess[];
  total_logins: number;
  failed_total: number;
  failed_by_email: FailedAttempt[];
  blocked: number;
  sessions_revoked: number;
  passwords_reset: number;
}

export interface AreaRow {
  area: string;
  label: string;
  events: number;
  people: number;
}

export interface StoreCount {
  store: string;
  name: string;
  sales: number;
  amount_cents: number;
}

export interface PanelOperationData {
  counter_sales: StoreCount[];
  late_tickets: number;
  void_requested: number;
  voided: number;
  discounts_approved: number;
  discounts_rejected: number;
}

export interface SensitiveChange {
  at: string;
  person: string;
  what: string;
  entity: string;
}

export interface Downtime {
  from: string;
  to: string;
  minutes: number;
}

export interface AvailabilityData {
  uptime_pct: number | null;
  measured_minutes: number;
  down_minutes: number;
  outages: Downtime[];
  expected_beats: number;
  received_beats: number;
  note: string;
}

export interface ErrorsData {
  by_day: Array<{ day: string; total: number; admin: number; store: number; hooks: number; other: number }>;
  total: number;
  by_group: Record<"admin" | "store" | "hooks" | "other", number>;
  rate_limited: number;
}

export interface DeploysData {
  current_commit: string | null;
  changes: Array<{ at: string; from: string | null; to: string }>;
}

export interface AiUsageRow {
  provider: string;
  activity: string;
  calls: number;
  cost_usd: number;
}

export interface InternalData {
  ai_usage: Block<{ rows: AiUsageRow[]; total_calls: number; total_cost_usd: number }>;
  telemetry_rows: Block<{ total: number; store: number; landing: number; bots: number }>;
}

export interface KeyFigure {
  key: string;
  label: string;
  unit: "count" | "usd" | "pct";
  value: number | null;
  previous: number | null;
  /** Percent change vs the previous week; only when BOTH weeks are complete. */
  delta_pct: number | null;
  note?: string | null;
}

export interface MeasureItem {
  key: string;
  title: string;
  definition: string;
  since: string | null;
}

export interface SiteInfo {
  key: "store" | "landing" | "panel";
  label: string;
  purpose: string;
}

export interface WeeklyReport {
  version: number;
  sample: boolean;
  /** The week is not over yet. */
  partial: boolean;
  tenant: { name: string; timezone: string; currency: string; provider: string; colors: { primary: string; accent: string } };
  week: { start: string; end: string; label: string };
  generated_at: string;
  server: { commit: string | null; migrations: "ok" | "failed" | "unknown" };
  sites: SiteInfo[];
  summary: { figures: KeyFigure[] };
  store: {
    visits: Block<VisitsData>;
    content: Block<ContentData>;
    funnel: Block<FunnelData>;
    sales: Block<WebSalesData>;
    offline: Block<OfflineData>;
    affiliates: Block<AffiliatesData>;
    security: Block<SecurityCounts>;
  };
  landing: {
    visits: Block<VisitsData>;
    content: Block<ContentData>;
    actions: Block<ActionsData>;
    leads: Block<ActionsData>;
    conversion: Block<LandingConversion>;
  };
  panel: {
    access: Block<PanelAccessData>;
    activity: Block<{ areas: AreaRow[] }>;
    operation: Block<PanelOperationData>;
    sensitive: Block<{ items: SensitiveChange[]; total: number }>;
  };
  security: {
    availability: Block<AvailabilityData>;
    errors: Block<ErrorsData>;
    deploys: Block<DeploysData>;
  };
  /** Only in the internal copy. `null` in the client's. */
  internal: InternalData | null;
  measure: MeasureItem[];
}
