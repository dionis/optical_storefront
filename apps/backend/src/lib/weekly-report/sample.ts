/**
 * F20 · example inputs, for the PDF a client can look at before there is any real week (and for tests).
 * EVERY figure here is an invented illustration: the report built from it carries `sample: true` and the PDF prints the
 * watermark «MUESTRA · DATOS DE EJEMPLO». Nothing real, nothing from a database. Names, branches and labels come from the
 * tenant configuration passed in (Principle 7), so a replica never shows another client's name.
 */
import type { ReportTenant } from "./config";
import type { SiteAgg, WeeklyInputs } from "./inputs";
import type { Counted } from "./types";
import { addDays, daysOf, localMidnight, weekOf } from "./week";

/** The week the sample shows and the instant it was «emitted», fixed so the sample PDF is reproducible. */
export const SAMPLE_WEEK_START = "2026-11-30";
export const SAMPLE_NOW = new Date("2026-12-07T13:00:00Z");

/** Splits `total` into integer parts proportional to `weights` that add up to exactly `total`. */
export function split(total: number, weights: number[]): number[] {
  const sumW = weights.reduce((a, b) => a + b, 0) || 1;
  const raw = weights.map((w) => (total * w) / sumW);
  const base = raw.map(Math.floor);
  let rest = total - base.reduce((a, b) => a + b, 0);
  const order = raw.map((r, i) => ({ i, f: r - Math.floor(r) })).sort((a, b) => b.f - a.f || a.i - b.i);
  for (const o of order) {
    if (rest <= 0) break;
    base[o.i]++;
    rest--;
  }
  return base;
}

const counted = (keys: string[], events: number, visitors: number, weights: number[]): Counted[] => {
  const e = split(events, weights);
  const v = split(visitors, weights);
  return keys.map((key, i) => ({ key, events: e[i], visitors: v[i] }));
};

function siteSample(kind: "store" | "landing", week: { start: string; end: string }, cfg: ReportTenant): SiteAgg {
  const vis = kind === "store" ? [118, 131, 126, 139, 148, 201, 174] : [96, 104, 99, 112, 121, 158, 143];
  const per = kind === "store" ? 3.4 : 2.1;
  const days = daysOf(week).map((day, i) => ({ day, pageviews: Math.round(vis[i] * per), visitors: vis[i], bot_pageviews: [14, 11, 19, 12, 16, 22, 17][i] }));
  const pv = days.reduce((a, d) => a + d.pageviews, 0);
  const v = days.reduce((a, d) => a + d.visitors, 0);
  const lang = ["es", "en"];
  const base: SiteAgg = {
    days,
    device: counted(["mobile", "desktop", "tablet"], pv, v, [62, 31, 7]),
    lang: counted(lang, pv, v, [78, 22]),
    source: counted(["direct", "search", "instagram", "facebook", "other"], pv, v, [38, 31, 16, 9, 6]),
    paths: [],
    products: [],
    sections: [],
    steps: {},
    actions: [],
    searches: { total: 0, with_results: 0 },
  };
  if (kind === "store") {
    base.paths = counted(["/", "/lentes", "/lentes-de-sol", "/carrito", "/afiliados", "/contacto"], pv, v, [30, 24, 16, 9, 8, 4]).slice(0, 6);
    base.products = [
      { key: "armazon-clasico-negro", title: "Armazón clásico negro", events: 148, visitors: 121 },
      { key: "armazon-redondo-carey", title: "Armazón redondo carey", events: 117, visitors: 96 },
      { key: "lente-de-sol-aviador", title: "Lente de sol aviador", events: 93, visitors: 80 },
    ];
    base.steps = { product_view: 331, add_to_cart: 74, checkout_start: 29 };
    base.searches = { total: 41, with_results: 36 };
  } else {
    base.paths = counted(["/", "/sucursales", "/citas", "/blog"], pv, v, [58, 20, 15, 7]);
    base.sections = counted(["inicio", "servicios", "sucursales", "resenas", "contacto"], 590, 590, [30, 24, 20, 16, 10]);
    const branches = cfg.branches.length ? cfg.branches : [{ id: "b1", name: "Sucursal 1" }, { id: "b2", name: "Sucursal 2" }];
    const kinds: Array<["cta" | "lead", string, number]> = [["cta", "whatsapp", 14], ["cta", "call", 7], ["cta", "map", 9], ["cta", "book", 8], ["cta", "store", 3], ["lead", "booking", 5], ["lead", "contact", 3], ["lead", "subscribe", 2]];
    branches.forEach((b, bi) => {
      for (const [type, kind2, n] of kinds) {
        const events = Math.max(1, n - bi * 2);
        base.actions.push({ type, kind: kind2, branch: b.id, events, visitors: Math.max(1, events - 1) });
      }
    });
    base.actions.push({ type: "cta", kind: "whatsapp", branch: null, events: 4, visitors: 4 });
    base.steps = { cta: 61, lead: 16 };
  }
  return base;
}

/** The sample: a plausible week, all of it invented. */
export function sampleInputs(cfg: ReportTenant, opts: { weekStart?: string; now?: Date } = {}): WeeklyInputs {
  const week = weekOf(opts.weekStart ?? SAMPLE_WEEK_START);
  const now = opts.now ?? SAMPLE_NOW;
  const people = [
    { id: "usr_ej_1", name: "Ana Ejemplo", role: "owner", logins: 9, days: 5 },
    { id: "usr_ej_2", name: "Luis Muestra", role: "manager", logins: 12, days: 6 },
    { id: "usr_ej_3", name: "María Demo", role: "seller", logins: 7, days: 4 },
  ];
  const start = localMidnight(week.start, cfg.timezone).getTime();
  const end = localMidnight(addDays(week.end, 1), cfg.timezone).getTime();
  const beats: WeeklyInputs["beats"] = [];
  const outageFrom = start + 2 * 86_400_000 + 9 * 3_600_000;
  const outageTo = outageFrom + 37 * 60_000;
  const deployAt = start + 3 * 86_400_000 + 15 * 3_600_000;
  for (let t = start - 86_400_000; t < end; t += 300_000) {
    if (t > outageFrom && t < outageTo) continue;
    beats.push({ at: new Date(t).toISOString(), commit: t < deployAt ? "a1b2c3d" : "e4f5a6b" });
  }
  const counters: WeeklyInputs["counters"] = {};
  daysOf(week).forEach((day, i) => {
    counters[day] = { "http_5xx": [0, 1, 3, 0, 0, 2, 0][i], "http_5xx:admin": [0, 0, 1, 0, 0, 0, 0][i], "http_5xx:store": [0, 1, 2, 0, 0, 2, 0][i], "rate_limited": [2, 0, 5, 1, 0, 3, 1][i], "rate_limited:store": [2, 0, 4, 1, 0, 3, 1][i], "affiliate_login_fail": [1, 0, 2, 0, 0, 0, 1][i], "affiliate_locked": i === 2 ? 1 : 0, "affiliate_honeypot": i === 5 ? 2 : 0, "telemetry_dropped": [3, 1, 6, 2, 2, 4, 1][i], "auth_blocked_panel": i === 2 ? 1 : 0 };
  });
  return {
    week,
    now,
    cfg,
    sample: true,
    server: { commit: "e4f5a6b", migrations: "ok" },
    since: { store: "2026-11-02", landing: "2026-11-02", storeSteps: { product_view: "2026-11-02", add_to_cart: "2026-11-02", checkout_start: "2026-11-02" }, sales: "2026-01-05", audit: "2026-01-05", server: "2026-11-02", ai: "2026-03-01", firstBeat: "2026-11-02T08:00:00.000Z" },
    store: siteSample("store", week, cfg),
    landing: siteSample("landing", week, cfg),
    sales: { orders: 7, amount_cents: 124_850, canceled_orders: 1, canceled_amount_cents: 18_900 },
    offline: { received: 3, resolved: 2 },
    affiliates: { clicks: 214, unique_clicks: 187, new_applications: 2, attributed_orders: 3, attributed_amount_cents: 31_200, commission_cents: 3_120 },
    counters,
    panel: {
      logins: people.map((p, i) => ({ user_id: p.id, logins: p.logins, active_days: p.days, last_login: new Date(start + (5 - i) * 86_400_000 + 16 * 3_600_000).toISOString() })),
      users: Object.fromEntries(people.map((p) => [p.id, { name: p.name, role: p.role }])),
      failed: [{ email: "persona.ejemplo@correo.test", attempts: 3, last: new Date(start + 2 * 86_400_000 + 3_600_000).toISOString() }, { email: "otra.persona@correo.test", attempts: 1, last: new Date(start + 4 * 86_400_000).toISOString() }],
      failed_total: 4,
      actions: [
        { action: "sale.edit", actor: "usr_ej_2", events: 11 }, { action: "sale.edit", actor: "usr_ej_3", events: 6 }, { action: "price.change", actor: "usr_ej_1", events: 4 },
        { action: "cost.change", actor: "usr_ej_1", events: 2 }, { action: "document.print", actor: "usr_ej_3", events: 9 }, { action: "settings.change", actor: "usr_ej_1", events: 3 },
        { action: "payment.collect", actor: "usr_ej_2", events: 14 }, { action: "session.revoke", actor: "usr_ej_1", events: 1 },
      ],
      sessions_revoked: 1,
      passwords_reset: 1,
      counter_sales: cfg.branches.length ? cfg.branches.map((b, i) => ({ store: b.id, name: b.name, sales: 18 - i * 5, amount_cents: (18 - i * 5) * 21_500 })) : [{ store: "b1", name: "Sucursal 1", sales: 18, amount_cents: 387_000 }, { store: "b2", name: "Sucursal 2", sales: 13, amount_cents: 279_500 }],
      late_tickets: 2,
      void_requested: 2,
      voided: 1,
      discounts_approved: 4,
      discounts_rejected: 1,
      sensitive: [
        { at: new Date(start + 4 * 86_400_000 + 14 * 3_600_000).toISOString(), person: "Ana Ejemplo", action: "price.change", entity: "price" },
        { at: new Date(start + 3 * 86_400_000 + 10 * 3_600_000).toISOString(), person: "Ana Ejemplo", action: "cost.change", entity: "cost" },
        { at: new Date(start + 2 * 86_400_000 + 17 * 3_600_000).toISOString(), person: "Luis Muestra", action: "sale.void", entity: "sale" },
        { at: new Date(start + 86_400_000 + 11 * 3_600_000).toISOString(), person: "Ana Ejemplo", action: "role.change", entity: "user" },
      ],
      sensitive_total: 4,
    },
    beats,
    internal: {
      ai: [{ provider: "proveedor-ejemplo", activity: "ocr", calls: 12, cost_usd: 0.84 }, { provider: "proveedor-ejemplo", activity: "traducción", calls: 40, cost_usd: 0.31 }],
      telemetry: { total: 4_870, store: 2_960, landing: 1_910, bots: 213 },
    },
    prev: {
      store_visitors: { value: 905, complete: true },
      store_orders: { value: 6, complete: true },
      store_sales: { value: 1_021.4, complete: true },
      landing_visitors: { value: 802, complete: true },
      landing_leads: { value: 18, complete: true },
      panel_logins: { value: 24, complete: true },
      panel_actions: { value: 41, complete: true },
      uptime_pct: { value: 99.91, complete: true },
    },
  };
}

/** A week in which NOTHING was recorded anywhere: every block must say «sin datos». */
export function emptyInputs(cfg: ReportTenant, opts: { weekStart?: string; now?: Date } = {}): WeeklyInputs {
  return {
    week: weekOf(opts.weekStart ?? SAMPLE_WEEK_START),
    now: opts.now ?? SAMPLE_NOW,
    cfg,
    server: { commit: null, migrations: "unknown" },
    since: { store: null, landing: null, storeSteps: {}, sales: null, audit: null, server: null, ai: null, firstBeat: null },
    store: null,
    landing: null,
    sales: null,
    offline: null,
    affiliates: null,
    counters: {},
    panel: null,
    beats: [],
    internal: { ai: null, telemetry: null },
    prev: {},
  };
}
