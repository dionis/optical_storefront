import { readFileSync } from "node:fs";
import { join } from "node:path";
import { groupOf, loginOutcome, tokenActorId, typedEmail } from "../src/lib/access-log";
import { MAX_ATTEMPTS, reportEmail, runWeeklyCycle, pdfFilename, type CycleDeps, type ReportRow } from "../src/lib/weekly-report/deliver";
import { buildWeeklyReport } from "../src/lib/weekly-report/build";
import { reportTenantFrom } from "../src/lib/weekly-report/config";
import { parseSettingsPatch, SETTINGS_DEFAULTS, type ReportSettings } from "../src/lib/weekly-report/settings";
import { sampleInputs } from "../src/lib/weekly-report/sample";
import { parseWeek, ReportRouteError } from "../src/lib/weekly-report/route-helpers";
import { cleanEvent, makeWindowLimiter, parseBeaconBody, visitorHash, deviceOf, cleanPath, cleanMeta } from "../src/lib/site-telemetry";
import { isAllowedForRestrictedRole } from "../src/lib/staff-roles";
import { AUDIT_ACTIONS } from "../src/lib/audit";

const CFG = reportTenantFrom(
  { NODE_ENV: "production", STOREFRONT_URL: "https://s.example", LANDING_ORIGINS: "https://l.example", REPORT_BRANCHES: "a:Alfa,b:Beta" } as NodeJS.ProcessEnv,
  { name: "Cliente", timezone: "America/Chicago", currency: "usd", brand: { emailPrimary: "", emailAccent: "" } }
);
const ENV = { NODE_ENV: "production" } as NodeJS.ProcessEnv;
const REPORT = buildWeeklyReport(sampleInputs(CFG));

describe("collector", () => {
  const ctx = (origin: string | null, ua = "Mozilla/5.0 (Windows NT 10.0)") => ({ origin, userAgent: ua, cfg: CFG, env: ENV });
  it("accepts a valid beacon from the right origin", () => {
    const r = cleanEvent({ site: "store", type: "pageview", path: "/co/products/x?utm=1", ref: "https://www.google.com/search?q=a" }, ctx("https://s.example"));
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.event.source).toBe("search");
      expect(r.event.device).toBe("desktop");
      expect(JSON.stringify(r.event)).not.toContain("utm");
    }
  });
  it("refuses wrong origin, missing origin, other site's origin, bad shape and unknown types", () => {
    expect(cleanEvent({ site: "store", type: "pageview" }, ctx("https://evil.example"))).toEqual({ ok: false, reason: "origin" });
    expect(cleanEvent({ site: "store", type: "pageview" }, ctx(null))).toEqual({ ok: false, reason: "origin" });
    expect(cleanEvent({ site: "landing", type: "pageview" }, ctx("https://s.example"))).toEqual({ ok: false, reason: "origin" });
    expect(cleanEvent({ site: "nope", type: "pageview" }, ctx("https://s.example"))).toEqual({ ok: false, reason: "shape" });
    expect(cleanEvent({ site: "store", type: "hack" }, ctx("https://s.example"))).toEqual({ ok: false, reason: "shape" });
    expect(cleanEvent(null, ctx("https://s.example"))).toEqual({ ok: false, reason: "shape" });
    expect(cleanEvent({ site: "landing", type: "cta", meta: { kind: "weird" } }, ctx("https://l.example"))).toEqual({ ok: false, reason: "shape" });
  });
  it("keeps only whitelisted meta, never free text", () => {
    const m = cleanMeta("landing", "cta", { kind: "book", branch: "a", email: "x@y.com", name: "Ana" }, CFG.branches);
    expect(m).toEqual({ kind: "book", branch: "a" });
    expect(cleanMeta("landing", "cta", { kind: "book", branch: "zzz" }, CFG.branches)).toEqual({ kind: "book", branch: null });
  });
  it("strips tokens, emails and queries from paths", () => {
    expect(cleanPath("/a/ana@x.com/b")).toContain(":id");
    expect(cleanPath("/p?x=1#h")).toBe("/p");
  });
  it("classifies bots and mobiles", () => {
    expect(deviceOf("Googlebot/2.1")).toBe("bot");
    expect(deviceOf("")).toBe("bot");
    expect(deviceOf("Mozilla/5.0 (iPhone; CPU iPhone OS 17)")).toBe("mobile");
    expect(deviceOf("Mozilla/5.0 (Windows NT 10.0)", 400)).toBe("mobile");
  });
  it("parses a text/plain JSON beacon and refuses oversized or non-object bodies", () => {
    expect(parseBeaconBody('{"site":"store"}')).toEqual({ site: "store" });
    expect(parseBeaconBody(Buffer.from('{"a":1}'))).toEqual({ a: 1 });
    expect(parseBeaconBody("[1]")).toBeNull();
    expect(parseBeaconBody("x".repeat(5000))).toBeNull();
    expect(parseBeaconBody("not json")).toBeNull();
  });
  it("the visitor fingerprint is 16 hex, changes with the day's salt and does not contain the IP", () => {
    const a = visitorHash("salt1", "203.0.113.9", "UA");
    expect(a).toMatch(/^[0-9a-f]{16}$/);
    expect(a).not.toContain("203");
    expect(visitorHash("salt2", "203.0.113.9", "UA")).not.toBe(a);
    expect(visitorHash("salt1", "203.0.113.9", "UA")).toBe(a);
  });
  it("the limiter allows N per window and then refuses", () => {
    let t = 0;
    const l = makeWindowLimiter(3, 1000, () => t);
    expect([l.hit("k"), l.hit("k"), l.hit("k"), l.hit("k")]).toEqual([true, true, true, false]);
    expect(l.hit("other")).toBe(true);
    t = 2000;
    expect(l.hit("k")).toBe(true);
  });
});

describe("access log", () => {
  it("never reads the password: only the email as typed", () => {
    expect(typedEmail({ email: " Ana@Example.COM ", password: "secret" })).toBe("ana@example.com");
    expect(JSON.stringify(typedEmail({ email: "a@b.co", password: "secret" }))).not.toContain("secret");
    expect(typedEmail({})).toBeNull();
  });
  it("tells ok / fail / blocked / ignore", () => {
    const payload = Buffer.from(JSON.stringify({ actor_id: "user_1" })).toString("base64url");
    const token = `h.${payload}.s`;
    expect(tokenActorId(token)).toBe("user_1");
    expect(loginOutcome(200, { token })).toEqual({ kind: "ok", actorId: "user_1" });
    expect(loginOutcome(401, {})).toEqual({ kind: "fail" });
    expect(loginOutcome(429, {})).toEqual({ kind: "blocked" });
    expect(loginOutcome(200, { mfa_required: true })).toEqual({ kind: "ignore" });
    expect(loginOutcome(500, {})).toEqual({ kind: "ignore" });
  });
  it("groups paths without keeping them", () => {
    expect(groupOf("/admin/orders?x=1")).toBe("admin");
    expect(groupOf("/store/carts")).toBe("store");
    expect(groupOf("/hooks/stripe")).toBe("hooks");
    expect(groupOf("/zzz")).toBe("other");
  });
  it("the audit actions exist", () => {
    expect(AUDIT_ACTIONS).toContain("auth.login_ok");
    expect(AUDIT_ACTIONS).toContain("auth.login_fail");
  });
});

describe("settings", () => {
  it("is OFF with no recipients by default", () => {
    expect(SETTINGS_DEFAULTS.enabled).toBe(false);
    expect(SETTINGS_DEFAULTS.recipients).toEqual([]);
  });
  it("refuses to turn ON without recipients", () => {
    expect(parseSettingsPatch({ enabled: true })).toEqual({ reason: "recipients_required" });
  });
  it("validates emails, duplicates, the maximum of 6 and the schedule", () => {
    expect(parseSettingsPatch({ recipients: [{ email: "no" }] })).toEqual({ reason: "recipient_email_invalid" });
    expect(parseSettingsPatch({ recipients: [{ email: "a@b.co" }, { email: "A@b.co" }] })).toEqual({ reason: "recipient_duplicated" });
    expect(parseSettingsPatch({ recipients: Array.from({ length: 7 }, (_, i) => ({ email: `u${i}@b.co` })) })).toEqual({ reason: "recipients_too_many" });
    expect(parseSettingsPatch({ send_dow: 7 })).toEqual({ reason: "send_dow_invalid" });
    expect(parseSettingsPatch({ send_hour: 24 })).toEqual({ reason: "send_hour_invalid" });
    expect(parseSettingsPatch({ enabled: "yes" })).toEqual({ reason: "enabled_invalid" });
    const ok = parseSettingsPatch({ enabled: true, recipients: [{ email: "Dueno@Ejemplo.com", internal: true }], send_dow: 1, send_hour: 8 });
    expect("next" in ok && ok.next.recipients).toEqual([{ email: "dueno@ejemplo.com", internal: true }]);
  });
});

describe("route helpers", () => {
  const NOW = new Date("2026-12-09T15:00:00Z"); // Wednesday
  it("defaults to the previous week, accepts any day of a past week, allows the current week, refuses the future", () => {
    expect(parseWeek(undefined, "America/Chicago", NOW)).toBe("2026-11-30");
    expect(parseWeek("2026-11-18", "America/Chicago", NOW)).toBe("2026-11-16");
    expect(parseWeek("2026-12-09", "America/Chicago", NOW)).toBe("2026-12-07");
    expect(() => parseWeek("2026-12-14", "America/Chicago", NOW)).toThrow(ReportRouteError);
    expect(() => parseWeek("garbage", "America/Chicago", NOW)).toThrow(ReportRouteError);
  });
});

describe("permissions", () => {
  it("restricted roles (even with every privilege) never reach the weekly report routes", () => {
    for (const p of ["/admin/reports/weekly", "/admin/reports/weekly/pdf", "/admin/reports/weekly/history", "/admin/reports/weekly/settings", "/admin/reports/weekly/test", "/admin/reports/weekly/sample.pdf"]) {
      expect(isAllowedForRestrictedRole("GET", p, [])).toBe(false);
      expect(isAllowedForRestrictedRole("POST", p, ["discounts", "prices", "alerts", "reports"])).toBe(false);
      expect(isAllowedForRestrictedRole("PATCH", p, ["discounts", "prices", "alerts", "reports"])).toBe(false);
    }
  });
  it("the routes re-check the admin role themselves", () => {
    const src = readFileSync(join(__dirname, "../src/lib/weekly-report/route-helpers.ts"), "utf8");
    expect(src).toContain("is_admin");
    for (const f of ["route.ts", "pdf/route.ts", "history/route.ts", "settings/route.ts", "test/route.ts", "sample.pdf/route.ts"]) {
      expect(readFileSync(join(__dirname, "../src/api/admin/reports/weekly", f), "utf8")).toContain("reportActor(req)");
    }
  });
});

describe("email", () => {
  it("names the week and the tenant, and the attachment is Reporte-semanal-AAAA-MM-DD.pdf", () => {
    const m = reportEmail(REPORT);
    expect(m.subject).toContain("Cliente");
    expect(m.subject).toContain("[MUESTRA]");
    expect(m.text).toContain("PDF adjunto");
    expect(pdfFilename("2026-11-30")).toBe("Reporte-semanal-2026-11-30.pdf");
    expect(reportEmail(REPORT, { test: true }).subject.startsWith("[PRUEBA]")).toBe(true);
  });
});

describe("weekly cycle", () => {
  // Monday 2026-12-07 08:00 Chicago = 14:00Z
  const MON = new Date("2026-12-07T14:00:00Z");
  const settings = (o: Partial<ReportSettings> = {}): ReportSettings => ({ ...SETTINGS_DEFAULTS, enabled: true, recipients: [{ email: "a@x.co", internal: false }, { email: "b@x.co", internal: true }], send_dow: 1, send_hour: 7, ...o });
  function harness(over: Partial<CycleDeps> = {}) {
    const rows = new Map<string, ReportRow>();
    const sent: Array<{ to: string; internal: boolean }> = [];
    let generated = 0;
    const deps: CycleDeps = {
      now: MON,
      cfg: { timezone: "America/Chicago" },
      settings: settings(),
      providerReady: true,
      getRow: async (w) => (rows.get(w) ? structuredClone(rows.get(w)!) : null),
      saveRow: async (r) => void rows.set(r.week_start, structuredClone(r)),
      generate: async () => {
        generated++;
        return REPORT;
      },
      send: async (to) => void sent.push({ to: to.email, internal: to.internal }),
      ...over,
    };
    return { deps, rows, sent, generated: () => generated };
  }

  it("does nothing on another weekday or before the hour", async () => {
    const h = harness({ now: new Date("2026-12-08T14:00:00Z") });
    expect((await runWeeklyCycle(h.deps)).action).toBe("not_due");
    const early = harness({ now: new Date("2026-12-07T12:00:00Z") });
    expect((await runWeeklyCycle(early.deps)).action).toBe("not_due");
    expect(h.sent).toHaveLength(0);
    expect(h.rows.size).toBe(0);
  });

  it("OFF by default: generates, records `skipped` and sends nothing", async () => {
    const h = harness({ settings: SETTINGS_DEFAULTS });
    const r = await runWeeklyCycle(h.deps);
    expect(r).toMatchObject({ action: "skipped", week_start: "2026-11-30", reason: "weekly_mail_off" });
    expect(h.sent).toHaveLength(0);
    expect(h.rows.get("2026-11-30")?.status).toBe("skipped");
  });

  it("enabled without recipients is skipped too", async () => {
    const h = harness({ settings: settings({ recipients: [] }) });
    expect(await runWeeklyCycle(h.deps)).toMatchObject({ action: "skipped", reason: "no_recipients" });
  });

  it("sends the previous week once to each recipient, internal copy only to the internal one", async () => {
    const h = harness();
    expect(await runWeeklyCycle(h.deps)).toMatchObject({ action: "sent", week_start: "2026-11-30", sent: 2 });
    expect(h.sent).toEqual([{ to: "a@x.co", internal: false }, { to: "b@x.co", internal: true }]);
    expect(h.rows.get("2026-11-30")).toMatchObject({ status: "sent", sent_to: ["a@x.co", "b@x.co"] });
    // second hourly run: no duplicates
    h.deps.now = new Date("2026-12-07T15:00:00Z");
    expect((await runWeeklyCycle(h.deps)).action).toBe("already_sent");
    expect(h.sent).toHaveLength(2);
    expect(h.generated()).toBe(1);
  });

  it("no email provider: failed with the reason, retried, and at most 3 attempts", async () => {
    const h = harness({ providerReady: false });
    for (let i = 0; i < 5; i++) {
      h.deps.now = new Date(MON.getTime() + i * 3_600_000);
      await runWeeklyCycle(h.deps);
    }
    const row = h.rows.get("2026-11-30")!;
    expect(row.status).toBe("failed");
    expect(row.error).toBe("no_email_provider");
    expect(row.attempts).toBe(MAX_ATTEMPTS);
    expect(h.sent).toHaveLength(0);
  });

  it("a failing recipient does not block the other, and a retry sends only to the one missing", async () => {
    let fail = true;
    const h = harness();
    h.deps.send = async (to) => {
      if (to.email === "a@x.co" && fail) throw new Error("boom");
      h.sent.push({ to: to.email, internal: to.internal });
    };
    expect(await runWeeklyCycle(h.deps)).toMatchObject({ action: "failed" });
    expect(h.sent.map((s) => s.to)).toEqual(["b@x.co"]);
    fail = false;
    h.deps.now = new Date("2026-12-08T10:00:00Z"); // a failed row is retried even outside the usual hour
    expect(await runWeeklyCycle(h.deps)).toMatchObject({ action: "sent" });
    expect(h.sent.map((s) => s.to)).toEqual(["b@x.co", "a@x.co"]);
    expect(h.rows.get("2026-11-30")?.attempts).toBe(2);
  });
});

describe("migration", () => {
  const sql = readFileSync(join(__dirname, "../src/modules/site-telemetry/migrations/CreateSiteTelemetry1.ts"), "utf8");
  it("is additive and keeps the new tables out of the operation log", () => {
    for (const t of ["site_event", "site_day_salt", "site_heartbeat", "site_counter_day", "weekly_report", "weekly_report_setting"]) expect(sql).toContain(t);
    for (const t of ["site_event", "site_day_salt", "site_heartbeat", "site_counter_day", "weekly_report"]) expect(sql).toMatch(new RegExp(`'${t}'`));
    expect(sql).not.toMatch(/(^|[\s;`])TRUNCATE\s+(TABLE\s+)?[a-z_"]/);
    expect(sql).toContain("down");
  });
  it("the module is registered", () => {
    expect(readFileSync(join(__dirname, "../medusa-config.ts"), "utf8")).toContain("site-telemetry");
  });
});
