/**
 * F20 · `buildWeeklyReport(inputs)`: PURE. Facts in, the report model out. No database, no clock (the caller passes `now`),
 * no randomness, no AI: the same inputs give the same report.
 *
 * The rule behind every block (Principle 1): a number comes from a record or it is not shown. Each source carries the first day
 * it has data (`inputs.since`):
 *   · no data at all, or it began after the week  → the block is `available: false` with the reason;
 *   · it began inside the week                    → shown, `coverage.complete = false`, `since` says from when;
 *   · it covers the whole week, and the week is over → `complete = true`;
 *   · the week is still running                   → shown, `complete = false` (`partial`).
 * A comparison with the previous week is computed only when BOTH weeks are complete.
 */
import type { BranchConfig } from "./config";
import type { FigureKey, SiteAgg, WeeklyInputs } from "./inputs";
import {
  REPORT_VERSION,
  type ActionsData,
  type AreaRow,
  type AvailabilityData,
  type Block,
  type ContentData,
  type Counted,
  type Coverage,
  type DeploysData,
  type ErrorsData,
  type FunnelData,
  type FunnelStep,
  type InternalData,
  type KeyFigure,
  type LandingConversion,
  type PanelOperationData,
  type MeasureItem,
  type PanelAccessData,
  type SiteInfo,
  type VisitsData,
  type WeeklyReport,
} from "./types";
import { daysOf, localDate, localMidnight, prettyDate, weekLabel, addDays } from "./week";

// ── areas of the panel ───────────────────────────────────────────────────────

export const AREA_LABEL: Record<string, string> = {
  sale: "Ventas y descuentos",
  price: "Precios",
  cost: "Costos",
  catalog: "Catálogo y promociones",
  settings: "Configuración",
  team: "Equipo, roles y contraseñas",
  promoter: "Promotoras y afiliadas",
  payment: "Pagos y caja",
  document: "Documentos",
  tenant: "Datos del negocio",
  session: "Sesiones",
  other: "Otras acciones",
};

const PREFIX_AREA: Record<string, string> = {
  sale: "sale", discount: "sale",
  price: "price", cost: "cost",
  catalog: "catalog", assortment: "catalog", promotion: "catalog",
  settings: "settings", alert: "settings", ai_credit: "settings", ai_alert: "settings", store: "settings", stores: "settings",
  role: "team", owner: "team", privileges: "team", user: "team", profile: "team", password: "team",
  promoter: "promoter", referral: "promoter", affiliate: "promoter",
  payment: "payment", cash: "payment", insurance: "payment",
  document: "document", tenant: "tenant", session: "session",
};

/** The area an audit action belongs to (by its prefix). Pure. */
export function areaOfAction(action: string): string {
  return PREFIX_AREA[String(action).split(".")[0]] ?? "other";
}

/** Plain-Spanish name of the actions that can appear in «Cambios sensibles». */
export const SENSITIVE_ACTIONS: Record<string, string> = {
  "price.change": "Cambió un precio",
  "price.import": "Importó una lista de precios",
  "cost.change": "Cambió un costo",
  "settings.change": "Cambió un ajuste",
  "assortment.change": "Cambió el surtido de una tienda",
  "role.change": "Cambió el rol de una persona",
  "owner.transfer": "Transfirió la propiedad",
  "privileges.change": "Cambió los privilegios de una persona",
  "stores.change": "Cambió las tiendas de una persona",
  "user.deactivate": "Desactivó a un usuario",
  "user.reactivate": "Reactivó a un usuario",
  "sale.void": "Anuló una venta",
  "sale.delete": "Borró una venta",
  "payment.correct": "Corrigió el registro de un pago",
  "cash.deposit_void": "Anuló un depósito bancario",
  "catalog.delete": "Borró un elemento del catálogo",
  "promoter.delete": "Borró a una promotora",
};

// ── coverage ─────────────────────────────────────────────────────────────────

export type SourceState = "none" | "ok";

export interface CoverageResult {
  state: SourceState;
  coverage: Coverage;
  /** Why there is nothing, when state is `none`. */
  reason: string | null;
}

/**
 * Coverage of one source over the week. `strict`: a source that began on the week's first day (at some hour) is not
 * «complete» for it — used for what we start recording with F20 itself (heartbeats, counters, the access log, events).
 * Pure.
 */
export function coverageOf(input: { start: string; end: string; today: string; since: string | null; strict: boolean; what: string }): CoverageResult {
  const { start, end, today, since, strict, what } = input;
  const to = end < today ? end : today;
  const over = end < today;
  const base: Coverage = { from: start, to, complete: false, since: null, note: null };
  if (!since) {
    return { state: "none", coverage: base, reason: `Todavía no hay ningún registro de ${what}.` };
  }
  if (since > end) {
    return { state: "none", coverage: { ...base, since }, reason: `${what[0].toUpperCase()}${what.slice(1)} se mide desde el ${prettyDate(since)}, después de esta semana.` };
  }
  const startedInside = strict ? since >= start : since > start;
  const notes: string[] = [];
  if (!over) notes.push(`Semana en curso: cifras hasta el ${prettyDate(to)}.`);
  if (startedInside) notes.push(`Se mide desde el ${prettyDate(since)}: los días anteriores de la semana no tienen datos.`);
  return {
    state: "ok",
    coverage: { from: start, to, complete: over && !startedInside, since: startedInside ? since : null, note: notes.length ? notes.join(" ") : null },
    reason: null,
  };
}

function block<T>(cov: CoverageResult, data: () => T): Block<T> {
  if (cov.state === "none") return { available: false, reason: cov.reason ?? "Sin datos.", coverage: cov.coverage, data: null };
  return { available: true, coverage: cov.coverage, data: data() };
}

const miss = (c: CoverageResult, msg: string): string => (c.state === "none" ? c.reason ?? msg : msg);

const none = <T>(coverage: Coverage, reason: string): Block<T> => ({ available: false, reason, coverage, data: null });

// ── visits ───────────────────────────────────────────────────────────────────

const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);
const byEvents = (a: Counted, b: Counted) => b.events - a.events || b.visitors - a.visitors || a.key.localeCompare(b.key);

export function visitsOf(agg: SiteAgg, week: { start: string }): VisitsData {
  const days = daysOf({ start: week.start, end: addDays(week.start, 6) });
  const byDay = new Map(agg.days.map((d) => [d.day, d]));
  const by_day = days.map((day) => ({ day, pageviews: byDay.get(day)?.pageviews ?? 0, visitors: byDay.get(day)?.visitors ?? 0 }));
  return {
    pageviews: sum(by_day.map((d) => d.pageviews)),
    visitors: sum(by_day.map((d) => d.visitors)),
    bot_pageviews: sum(agg.days.map((d) => d.bot_pageviews)),
    by_day,
    by_device: [...agg.device].sort(byEvents),
    by_lang: [...agg.lang].sort(byEvents),
    by_source: [...agg.source].sort(byEvents),
  };
}

const top = <T extends { events: number; visitors: number; key: string }>(xs: T[], n = 10): T[] =>
  [...xs].sort((a, b) => b.events - a.events || b.visitors - a.visitors || a.key.localeCompare(b.key)).slice(0, n);

// ── landing actions ──────────────────────────────────────────────────────────

export function actionsOf(agg: SiteAgg, type: "cta" | "lead", branches: BranchConfig[]): ActionsData {
  const rows = branches.map((b) => ({ branch: b.id, name: b.name, by_kind: {} as Record<string, number>, total: 0 }));
  const unassigned: Record<string, number> = {};
  let total = 0;
  for (const a of agg.actions.filter((x) => x.type === type)) {
    total += a.events;
    const row = a.branch ? rows.find((r) => r.branch === a.branch) : undefined;
    const target = row ? row.by_kind : unassigned;
    target[a.kind] = (target[a.kind] ?? 0) + a.events;
    if (row) row.total += a.events;
  }
  return { rows, unassigned, total, visitors_who_acted: agg.steps[type] ?? 0 };
}

// ── availability, errors, deploys ────────────────────────────────────────────

export const BEAT_EVERY_MIN = 5;
export const OUTAGE_GAP_MIN = 12;

/** Uptime from heartbeats between two instants: a silence longer than 12 minutes is an outage. Pure. */
export function availabilityOf(beats: string[], from: Date, to: Date): AvailabilityData {
  const a = from.getTime();
  const b = to.getTime();
  const inRange = beats.map((x) => Date.parse(x)).filter((t) => Number.isFinite(t) && t >= a && t <= b).sort((x, y) => x - y);
  const measured = Math.max(0, (b - a) / 60_000);
  const pts = [a, ...inRange, b];
  const outages: AvailabilityData["outages"] = [];
  for (let i = 1; i < pts.length; i++) {
    const gap = (pts[i] - pts[i - 1]) / 60_000;
    if (gap > OUTAGE_GAP_MIN) outages.push({ from: new Date(pts[i - 1]).toISOString(), to: new Date(pts[i]).toISOString(), minutes: Math.round(gap) });
  }
  const down = sum(outages.map((o) => o.minutes));
  return {
    uptime_pct: measured > 0 ? Math.round(Math.max(0, 1 - down / measured) * 10000) / 100 : null,
    measured_minutes: Math.round(measured),
    down_minutes: down,
    outages,
    expected_beats: Math.floor(measured / BEAT_EVERY_MIN),
    received_beats: inRange.length,
    note: "Mide si el servidor estuvo encendido y respondiendo (un latido cada 5 minutos; un silencio de más de 12 minutos cuenta como caída). No mide la red ni el equipo de quien visita.",
  };
}

function errorsOf(counters: WeeklyInputs["counters"], week: { start: string }): ErrorsData {
  const by_group = { admin: 0, store: 0, hooks: 0, other: 0 };
  const by_day = daysOf({ start: week.start, end: addDays(week.start, 6) }).map((day) => {
    const c = counters[day] ?? {};
    const row = { day, total: c["http_5xx"] ?? 0, admin: c["http_5xx:admin"] ?? 0, store: c["http_5xx:store"] ?? 0, hooks: c["http_5xx:hooks"] ?? 0, other: c["http_5xx:other"] ?? 0 };
    for (const g of ["admin", "store", "hooks", "other"] as const) by_group[g] += row[g];
    return row;
  });
  return {
    by_day,
    total: sum(by_day.map((d) => d.total)),
    by_group,
    rate_limited: sum(Object.values(counters).map((c) => c["rate_limited"] ?? 0)),
  };
}

const weekCounter = (counters: WeeklyInputs["counters"], key: string) => sum(Object.values(counters).map((c) => c[key] ?? 0));

function deploysOf(beats: WeeklyInputs["beats"], start: Date, end: Date, current: string | null): DeploysData {
  const changes: DeploysData["changes"] = [];
  let last: string | null = null;
  for (const b of beats) {
    if (!b.commit) continue;
    const t = Date.parse(b.at);
    if (last !== null && b.commit !== last && t >= start.getTime() && t <= end.getTime()) changes.push({ at: b.at, from: last, to: b.commit });
    last = b.commit;
  }
  return { current_commit: current, changes };
}

// ── funnel ───────────────────────────────────────────────────────────────────

const pct = (n: number, d: number): number | null => (d > 0 ? Math.round((n / d) * 1000) / 10 : null);

function funnelOf(store: SiteAgg, orders: number | null, since: WeeklyInputs["since"], week: { start: string }): FunnelData {
  const visitors = sum(store.days.map((d) => d.visitors));
  const stepDefs: Array<[string, string, number | null, string | null]> = [
    ["visitors", "Visitantes", visitors, null],
    ["product_view", "Vieron un producto", store.steps["product_view"] ?? 0, since.storeSteps["product_view"] ?? null],
    ["add_to_cart", "Agregaron al carrito", store.steps["add_to_cart"] ?? 0, since.storeSteps["add_to_cart"] ?? null],
    ["checkout_start", "Iniciaron el pago", store.steps["checkout_start"] ?? 0, since.storeSteps["checkout_start"] ?? null],
    ["orders", "Pedidos web", orders, null],
  ];
  const steps: FunnelStep[] = [];
  let prev: number | null = null;
  for (const [key, label, raw, first] of stepDefs) {
    // A step that never produced an event is not measured yet: that is «sin datos», not zero.
    const measured = key === "visitors" || key === "orders" ? raw !== null : first !== null;
    const value = measured ? raw : null;
    let rate = prev !== null && value !== null ? pct(value, prev) : null;
    if (rate !== null && rate > 100) rate = null;
    steps.push({ key, label, value, rate_pct: rate, since: first && first > week.start ? first : null });
    if (value !== null) prev = value;
  }
  return {
    steps,
    note: "Cada paso cuenta personas distintas por día (una persona que vuelve otro día cuenta otra vez). Los pasos por evento se miden desde que se publicó la medición; «Pedidos web» sale de las ventas registradas.",
  };
}

// ── the report ───────────────────────────────────────────────────────────────

export function buildWeeklyReport(i: WeeklyInputs): WeeklyReport {
  const { week, cfg, now } = i;
  const today = localDate(now, cfg.timezone);
  const cov = (since: string | null, what: string, strict: boolean) => coverageOf({ start: week.start, end: week.end, today, since, strict, what });
  const partial = week.end >= today;

  const covStore = cov(i.since.store, "la actividad de la tienda en línea", true);
  const covLanding = cov(i.since.landing, "la actividad de la página del negocio", true);
  const covSales = cov(i.since.sales, "las ventas", false);
  const covAudit = cov(i.since.audit, "la actividad del panel", false);
  const covServer = cov(i.since.server, "los registros del servidor", true);
  const covAvail = cov(i.since.server, "los latidos del servidor", true);
  const storeAgg = i.store;
  const landingAgg = i.landing;

  // The web sales source: sale_fact. Its absence is «sin datos», its zero is a real zero.
  const sales = block(covSales, () => {
    const s = i.sales ?? { orders: 0, amount_cents: 0, canceled_orders: 0, canceled_amount_cents: 0 };
    return {
      orders: s.orders,
      amount_cents: s.amount_cents,
      avg_ticket_cents: s.orders > 0 ? Math.round(s.amount_cents / s.orders) : null,
      canceled_orders: s.canceled_orders,
      canceled_amount_cents: s.canceled_amount_cents,
      refunds_note: "Los reembolsos parciales no se registran por separado: solo se cuentan los pedidos cancelados.",
    };
  });
  if (i.sales === null && sales.available) {
    sales.available = false;
    sales.reason = "No se pudo leer el registro de ventas.";
    sales.data = null;
  }

  const storeVisits: Block<VisitsData> = storeAgg ? block(covStore, () => visitsOf(storeAgg, week)) : none(covStore.coverage, covStore.reason ?? "Sin datos.");
  const landingVisits: Block<VisitsData> = landingAgg ? block(covLanding, () => visitsOf(landingAgg, week)) : none(covLanding.coverage, covLanding.reason ?? "Sin datos.");

  const contentOf = (agg: SiteAgg, withProducts: boolean): ContentData => ({
    top_pages: top(agg.paths),
    ...(withProducts ? { top_products: top(agg.products) } : { sections: top(agg.sections) }),
  });

  const storeFunnel: Block<FunnelData> = storeAgg
    ? block(covStore, () => funnelOf(storeAgg, sales.available ? sales.data!.orders : null, i.since, week))
    : none(covStore.coverage, covStore.reason ?? "Sin datos.");

  const offline = i.offline
    ? block(covSales, () => ({ received: i.offline!.received, resolved: i.offline!.resolved }))
    : none<{ received: number; resolved: number }>(covSales.coverage, miss(covSales, "No se pudo leer el registro de solicitudes sin conexión."));
  const affiliates = i.affiliates
    ? block(covSales, () => i.affiliates!)
    : none<NonNullable<WeeklyInputs["affiliates"]>>(covSales.coverage, miss(covSales, "No se pudo leer el registro del programa de afiliadas."));

  const security = block(covServer, () => ({
    affiliate_login_fail: weekCounter(i.counters, "affiliate_login_fail"),
    affiliate_locked: weekCounter(i.counters, "affiliate_locked"),
    affiliate_honeypot: weekCounter(i.counters, "affiliate_honeypot"),
    rate_limited_store: weekCounter(i.counters, "rate_limited:store"),
    telemetry_dropped: weekCounter(i.counters, "telemetry_dropped"),
  }));

  // Landing.
  const actions: Block<ActionsData> = landingAgg ? block(covLanding, () => actionsOf(landingAgg, "cta", cfg.branches)) : none(covLanding.coverage, covLanding.reason ?? "Sin datos.");
  const leads: Block<ActionsData> = landingAgg ? block(covLanding, () => actionsOf(landingAgg, "lead", cfg.branches)) : none(covLanding.coverage, covLanding.reason ?? "Sin datos.");
  const conversion = landingAgg
    ? block(covLanding, () => {
        const visitors = sum(landingAgg.days.map((d) => d.visitors));
        const acted = landingAgg.steps["cta"] ?? 0;
        const l = landingAgg.steps["lead"] ?? 0;
        return { visitors, acted, leads: l, acted_pct: pct(acted, visitors), leads_pct: pct(l, visitors) };
      })
    : none<LandingConversion>(covLanding.coverage, covLanding.reason ?? "Sin datos.");

  // Panel.
  const p = i.panel;
  const access = p
    ? block<PanelAccessData>(covServer, () => ({
        people: p.logins
          .map((r) => ({ user_id: r.user_id, name: p.users[r.user_id]?.name ?? "Usuario ya no existe", role: p.users[r.user_id]?.role ?? null, logins: r.logins, active_days: r.active_days, last_login: r.last_login }))
          .sort((a, b) => b.logins - a.logins || a.name.localeCompare(b.name)),
        total_logins: sum(p.logins.map((r) => r.logins)),
        failed_total: p.failed_total,
        failed_by_email: [...p.failed].sort((a, b) => b.attempts - a.attempts || a.email.localeCompare(b.email)).slice(0, 10),
        blocked: weekCounter(i.counters, "auth_blocked_panel"),
        sessions_revoked: p.sessions_revoked,
        passwords_reset: p.passwords_reset,
      }))
    : none<PanelAccessData>(covServer.coverage, miss(covServer, "No se pudo leer el registro de accesos."));

  const activity = p
    ? block(covAudit, () => {
        const areas = new Map<string, { events: number; people: Set<string> }>();
        for (const a of p.actions) {
          const k = areaOfAction(a.action);
          const cur = areas.get(k) ?? { events: 0, people: new Set<string>() };
          cur.events += a.events;
          if (a.actor) cur.people.add(a.actor);
          areas.set(k, cur);
        }
        const rows: AreaRow[] = [...areas].map(([area, v]) => ({ area, label: AREA_LABEL[area] ?? area, events: v.events, people: v.people.size })).sort((a, b) => b.events - a.events || a.label.localeCompare(b.label));
        return { areas: rows };
      })
    : none<{ areas: AreaRow[] }>(covAudit.coverage, miss(covAudit, "No se pudo leer el registro de actividad."));

  const operation = p
    ? block(covSales, () => ({
        counter_sales: p.counter_sales,
        late_tickets: p.late_tickets ?? 0,
        void_requested: p.void_requested,
        voided: p.voided,
        discounts_approved: p.discounts_approved,
        discounts_rejected: p.discounts_rejected,
      }))
    : none<PanelOperationData>(covSales.coverage, miss(covSales, "No se pudo leer la operación de las tiendas."));
  if (p && p.late_tickets === null && operation.data) operation.coverage.note = [operation.coverage.note, "Los tickets atrasados no se pudieron leer."].filter(Boolean).join(" ");

  const sensitive = p
    ? block(covAudit, () => ({
        items: [...p.sensitive].sort((a, b) => b.at.localeCompare(a.at)).slice(0, 25).map((s) => ({ at: s.at, person: s.person, what: SENSITIVE_ACTIONS[s.action] ?? s.action, entity: s.entity })),
        total: p.sensitive_total,
      }))
    : none<{ items: Array<{ at: string; person: string; what: string; entity: string }>; total: number }>(covAudit.coverage, miss(covAudit, "No se pudo leer el registro de cambios."));

  // Availability and errors.
  const startInstant = localMidnight(week.start, cfg.timezone);
  const endInstant = localMidnight(addDays(week.end, 1), cfg.timezone);
  const availability: Block<AvailabilityData> = block(covAvail, () => {
    const firstBeat = i.since.firstBeat ? new Date(i.since.firstBeat) : startInstant;
    const from = firstBeat > startInstant ? firstBeat : startInstant;
    const to = endInstant > now ? now : endInstant;
    return availabilityOf(i.beats.map((b) => b.at), from, to);
  });
  const errors = block(covServer, () => errorsOf(i.counters, week));
  const deploys = block(covAvail, () => deploysOf(i.beats, startInstant, endInstant, i.server.commit));

  // Internal copy.
  const internal: InternalData | null = i.internal
    ? {
        ai_usage: i.internal.ai
          ? block(cov(i.since.ai, "el consumo de IA", false), () => ({
              rows: [...i.internal!.ai!].sort((a, b) => b.cost_usd - a.cost_usd || a.provider.localeCompare(b.provider)),
              total_calls: sum(i.internal!.ai!.map((r) => r.calls)),
              total_cost_usd: Math.round(sum(i.internal!.ai!.map((r) => r.cost_usd)) * 100) / 100,
            }))
          : none(covSales.coverage, miss(covSales, "No se pudo leer el consumo de IA.")),
        telemetry_rows: i.internal.telemetry ? block(cov(i.since.store ?? i.since.landing, "la medición de los sitios", true), () => i.internal!.telemetry!) : none(covStore.coverage, miss(covStore, "No se pudo contar la telemetría.")),
      }
    : null;

  // Headline figures.
  const prevOf = (key: FigureKey) => i.prev[key];
  const fig = (key: FigureKey, label: string, unit: KeyFigure["unit"], value: number | null, complete: boolean, note?: string): KeyFigure => {
    const pr = prevOf(key);
    const previous = pr && pr.complete ? pr.value : null;
    const delta = complete && value !== null && previous !== null && previous > 0 ? Math.round(((value - previous) / previous) * 1000) / 10 : null;
    return { key, label, unit, value, previous, delta_pct: delta, note: note ?? null };
  };
  const storeV = storeVisits.available ? storeVisits.data!.visitors : null;
  const landingV = landingVisits.available ? landingVisits.data!.visitors : null;
  const leadTotal = leads.available ? leads.data!.total : null;
  const logins = access.available ? access.data!.total_logins : null;
  const actionTotal = activity.available ? sum(activity.data!.areas.map((a) => a.events)) : null;
  const figures: KeyFigure[] = [
    fig("store_visitors", `Visitantes · ${cfg.storeLabel}`, "count", storeV, storeVisits.coverage.complete),
    fig("store_orders", "Pedidos web", "count", sales.available ? sales.data!.orders : null, sales.coverage.complete),
    fig("store_sales", "Ventas web", "usd", sales.available ? sales.data!.amount_cents / 100 : null, sales.coverage.complete),
    fig("landing_visitors", `Visitantes · ${cfg.landingLabel}`, "count", landingV, landingVisits.coverage.complete),
    fig("landing_leads", "Contactos generados", "count", leadTotal, leads.coverage.complete),
    fig("panel_logins", "Accesos al panel", "count", logins, access.coverage.complete),
    fig("panel_actions", "Acciones en el panel", "count", actionTotal, activity.coverage.complete),
    fig("uptime_pct", "Disponibilidad del servidor", "pct", availability.available ? availability.data!.uptime_pct : null, availability.coverage.complete),
  ];

  const sites: SiteInfo[] = [
    { key: "store", label: cfg.storeLabel, purpose: "Vender en línea" },
    { key: "landing", label: cfg.landingLabel, purpose: "Traer clientes a las tiendas" },
    { key: "panel", label: cfg.panelLabel, purpose: "Operar el negocio" },
  ];

  return {
    version: REPORT_VERSION,
    sample: i.sample === true,
    partial,
    tenant: { name: cfg.name, timezone: cfg.timezone, currency: cfg.currency, provider: cfg.providerName, colors: { primary: cfg.colorPrimary, accent: cfg.colorAccent } },
    week: { start: week.start, end: week.end, label: weekLabel(week) },
    generated_at: now.toISOString(),
    server: i.server,
    sites,
    summary: { figures },
    store: {
      visits: storeVisits,
      content: storeAgg ? block(covStore, () => ({ ...contentOf(storeAgg, true) })) : none(covStore.coverage, covStore.reason ?? "Sin datos."),
      funnel: storeFunnel,
      sales,
      offline,
      affiliates,
      security,
    },
    landing: {
      visits: landingVisits,
      content: landingAgg ? block(covLanding, () => ({ ...contentOf(landingAgg, false) })) : none(covLanding.coverage, covLanding.reason ?? "Sin datos."),
      actions,
      leads,
      conversion,
    },
    panel: { access, activity, operation, sensitive },
    security: { availability, errors, deploys },
    internal,
    measure: measureItems(i),
  };
}

/** The report as the client gets it: the internal block is removed, not hidden. Pure. */
export function forAudience(report: WeeklyReport, audience: "client" | "internal"): WeeklyReport {
  return audience === "internal" ? report : { ...report, internal: null };
}

// ── «Cómo se mide» ───────────────────────────────────────────────────────────

function measureItems(i: WeeklyInputs): MeasureItem[] {
  const { cfg } = i;
  const s = i.since;
  const item = (key: string, title: string, definition: string, since: string | null): MeasureItem => ({ key, title, definition, since });
  return [
    item("week", "La semana", `De lunes 00:00 a domingo 23:59, hora de ${cfg.timezone}. Todas las cifras se cortan por día en esa zona horaria.`, null),
    item("visitors", "Visitante único", "Una huella anónima del día: se calcula con la dirección de red y el navegador mezclados con una clave que cambia cada día, y la dirección no se guarda. Como la clave cambia, el mismo visitante en dos días cuenta dos veces: las cifras semanales son la suma de los únicos de cada día, no personas distintas de la semana. No se usan cookies.", s.store),
    item("pageviews", "Páginas vistas", "Cada vez que se abre o se cambia de página dentro del sitio. Se excluyen las visitas de robots conocidos, que se cuentan aparte.", s.store),
    item("device", "Dispositivo, idioma y origen", "El dispositivo sale del navegador y el ancho de la ventana; el idioma, del que declara el sitio; el origen, de la página de la que venía la persona (directo, buscador, red social u otro). La suma de las filas puede superar al total de visitantes porque una huella puede aparecer en más de una fila.", s.store),
    item("funnel", `Embudo de ${cfg.storeLabel}`, "Visitantes → vieron un producto → agregaron al carrito → iniciaron el pago → pedidos web. Los primeros pasos son eventos medidos desde su publicación; los pedidos web salen de las ventas registradas.", s.storeSteps["product_view"] ?? s.store),
    item("sales", "Ventas web", "Pedidos de la tienda en línea registrados en el sistema de ventas, por día de la tienda. Los cancelados se cuentan aparte; los reembolsos parciales no se registran por separado.", s.sales),
    item("affiliates", "Afiliadas", "Clics: entradas por enlace de afiliada (una por sesión). Ventas atribuidas y comisión devengada: las mismas cifras que calcula el programa de afiliadas.", s.sales),
    item("landing", `Acciones y contactos de ${cfg.landingLabel}`, "Acciones: clics en WhatsApp, llamar, cómo llegar, reservar y ver la tienda, por sucursal. Contactos: citas, mensajes y suscripciones confirmados por el servidor, sin ningún dato de la persona.", s.landing),
    item("access", "Accesos al panel", "Cada inicio de sesión del personal y cada intento fallido (con el correo tal como se tecleó; nunca la contraseña). Sin segundo factor completado no cuenta como acceso.", s.server),
    item("activity", "Actividad por área", "Las acciones que el panel deja en su bitácora, agrupadas por tipo, con la cantidad de personas distintas que las hicieron.", s.audit),
    item("sensitive", "Cambios sensibles", "Cambios de precio, costo, ajustes, roles y usuarios, anulaciones y borrados: fecha, persona y qué se hizo. No se muestran valores de recetas ni datos de pacientes.", s.audit),
    item("uptime", "Disponibilidad", "Un latido del servidor cada 5 minutos; un silencio de más de 12 minutos cuenta como caída. Mide el servidor, no la red ni el equipo de quien visita.", s.server),
    item("errors", "Errores y límites", "Respuestas 5xx del servidor por día y por grupo de ruta, y rechazos por exceso de peticiones. Solo se cuenta; no se guarda ninguna dirección ni cuerpo.", s.server),
    item("deploys", "Despliegues", "Se observan por el cambio de versión en los latidos del servidor.", s.server),
    item("privacy", "Privacidad", `Este informe no contiene datos de pacientes, recetas ni nombres o correos de clientes. El personal del panel aparece por nombre porque es información de ${cfg.name}.`, null),
    item("compare", "Comparaciones", "La variación frente a la semana anterior solo aparece cuando las dos semanas tienen datos completos.", null),
  ];
}

/** The headline figures of a built report with whether each is fully covered: what the NEXT week compares against. Pure. */
export function figuresForComparison(r: WeeklyReport): WeeklyInputs["prev"] {
  const complete: Record<FigureKey, boolean> = {
    store_visitors: r.store.visits.coverage.complete,
    store_orders: r.store.sales.coverage.complete,
    store_sales: r.store.sales.coverage.complete,
    landing_visitors: r.landing.visits.coverage.complete,
    landing_leads: r.landing.leads.coverage.complete,
    panel_logins: r.panel.access.coverage.complete,
    panel_actions: r.panel.activity.coverage.complete,
    uptime_pct: r.security.availability.coverage.complete,
  };
  const out: WeeklyInputs["prev"] = {};
  for (const f of r.summary.figures) out[f.key as FigureKey] = { value: f.value, complete: complete[f.key as FigureKey] === true };
  return out;
}
