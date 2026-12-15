// F20 «Reporte semanal»: API simulada del servidor (panel del dueño + recolector de la tienda), con ESTADO, sin servidores reales ni correo real.
// Contrato REAL: INFORME-F20-servidor.md y apps/backend/src/lib/weekly-report/types.ts (forma `{available,reason,coverage,data}` por bloque).
// Los cuerpos de las escrituras se leen de globalThis.__body (lo pone install() justo antes de responder). `s20.log` guarda cada escritura.
// Se APAGA por defecto (= servidor sin F20: f9, f12 y f19 siguen igual). Se enciende con s20.mode.on = true o con MOCK_F20=1.
// SEGUNDA CONFIGURACIÓN (principio 7: replicable): MOCK_F20_TENANT=b sirve otra óptica (otra marca, otros dominios, TRES sucursales). Ningún nombre del
// cliente de ejemplo aparece en ella: la pantalla los lee del modelo (`report.sites[].label`, `rows[].name` de las sucursales), no de literales.
//   · s20.mode.tenant = "a" | "b"
//   · s20.mode.mail = true|false         → el servidor tiene proveedor de correo (si no, la pantalla avisa)
//   · s20.mode.empty = true             → una semana «vacía»: todos los bloques available:false con su motivo
//   · s20.mode.failReport = true        → el modelo responde 500
//   · s20.mode.failTest = true          → «Enviar prueba» responde 502 (sin proveedor de correo)
//   · s20.mode.failToggle = true        → PATCH de ajustes responde 500
//   · s20.mode.landingSince = "2026-12-10" → el sitio de la página del negocio solo se mide desde esa fecha (semana parcial)
// «Hoy» de este simulador (jueves). El guion fija el reloj de la página a ese día (hora de Texas) para que «semana en curso» coincida.
export const TODAY = process.env.MOCK_F20_TODAY || "2026-12-10";
const j = (b, s = 200) => ({ status: s, contentType: "application/json", body: JSON.stringify(b) });
const body = () => { try { return JSON.parse(globalThis.__body || "{}"); } catch { return {}; } };

/** Configuración del inquilino que el servidor mandaría. «a» = el cliente actual; «b» = otra óptica, sin nada en común. */
export const TENANTS = {
  a: {
    tenant: { name: "Óptica El Rancho", timezone: "America/Chicago", currency: "usd" },
    sites: [{ key: "store", label: "RUBI LENS", purpose: "Tienda en línea" }, { key: "landing", label: "Óptica El Rancho", purpose: "Página del negocio" }, { key: "panel", label: "Panel administrativo", purpose: "Panel" }],
    branches: [{ id: "katy", name: "Katy" }, { id: "houston", name: "Houston" }],
  },
  b: {
    tenant: { name: "Visión Norte Clínica Óptica", timezone: "America/Denver", currency: "usd" },
    sites: [{ key: "store", label: "Norte Lentes", purpose: "Tienda en línea" }, { key: "landing", label: "Visión Norte", purpose: "Página del negocio" }, { key: "panel", label: "Administración Visión Norte", purpose: "Panel" }],
    branches: [{ id: "central", name: "Sede Central" }, { id: "sur", name: "Sucursal Sur" }, { id: "oeste", name: "Sucursal Oeste" }],
  },
};
/** Todo lo que identifica al cliente «a»: la prueba de la segunda configuración comprueba que NADA de esto aparece con «b». */
export const CLIENT_A_WORDS = ["rancho", "rubi", "rubilens", "opticaelrancho", "katy", "houston"];

const mondayOf = (ymd) => { const d = new Date(`${ymd}T12:00:00Z`); const k = (d.getUTCDay() + 6) % 7; d.setUTCDate(d.getUTCDate() - k); return d.toISOString().slice(0, 10); };
const addDays = (ymd, n) => { const d = new Date(`${ymd}T12:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
export const CUR = mondayOf(TODAY);
export const PREV = addDays(CUR, -7);

const SET0 = () => ({ enabled: false, recipients: [{ email: "dueno@ejemplo.test", internal: false }], send_dow: 1, send_hour: 7, updated_by: null, updated_at: null });
const HIST0 = () => {
  const out = [];
  for (let k = 1; k <= 26; k += 1) {
    const ws = addDays(CUR, -7 * k);
    const status = k === 1 ? "generated" : k === 2 ? "failed" : k === 3 ? "skipped" : k > 20 ? null : "sent";
    if (!status) continue; // el historial solo tiene lo que de verdad se emitió
    out.push({ week_start: ws, status, generated_at: `${addDays(ws, 7)}T12:05:00Z`, sent_at: status === "sent" ? `${addDays(ws, 7)}T13:00:00Z` : null, sent_to_count: status === "sent" ? 1 : 0, attempts: status === "sent" ? 1 : 2, error: status === "failed" ? "no_email_provider" : null });
  }
  return out;
};

export const s20 = {
  mode: { on: process.env.MOCK_F20 === "1", tenant: process.env.MOCK_F20_TENANT === "b" ? "b" : "a", mail: true, empty: false, failReport: false, failTest: false, failToggle: false, landingSince: null },
  settings: SET0(),
  history: HIST0(),
  log: [],
  collected: [],
};
export const reset20 = (over = {}) => {
  s20.mode = { on: process.env.MOCK_F20 === "1", tenant: process.env.MOCK_F20_TENANT === "b" ? "b" : "a", mail: true, empty: false, failReport: false, failTest: false, failToggle: false, landingSince: null, ...over };
  s20.settings = SET0(); s20.history = HIST0(); s20.log = []; s20.collected = [];
};

const cov = (from, to, complete = true, since = null, note = null) => ({ from, to, complete, since: since || null, note: note || null });
const off = (reason, from, to) => ({ available: false, reason, coverage: cov(from, to, false), data: null });
const ok = (coverage, data) => ({ available: true, coverage, data });

/** Modelo de una semana, en la forma REAL del servidor (INFORME-F20-servidor.md / weekly-report/types.ts). Cifras fijas y deterministas. */
export function reportFor(week) {
  const cfg = TENANTS[s20.mode.tenant];
  const ws = mondayOf(week || PREV); const we = addDays(ws, 6);
  const current = ws === CUR;
  const base = { version: 1, sample: false, partial: current, tenant: cfg.tenant, week: { start: ws, end: we, label: `${ws} – ${we}` }, generated_at: `${current ? TODAY : addDays(we, 1)}T12:05:00Z`, server: { commit: "a1b2c3d", migrations: 1 }, sites: cfg.sites, internal: null, measure: [] };
  if (s20.mode.empty) {
    const why = "Todavía no hay ningún registro de eventos.";
    const o = () => off(why, ws, we);
    return { ...base, summary: { figures: [] }, store: { visits: o(), content: o(), funnel: o(), sales: o(), offline: o(), affiliates: o(), security: o() }, landing: { visits: o(), content: o(), actions: o(), leads: o(), conversion: o() }, panel: { access: o(), activity: o(), operation: o(), sensitive: o() }, security: { availability: o(), errors: o(), deploys: o() } };
  }
  const k = current ? 0.43 : 1; // la semana en curso lleva ~3 días
  const n = (v) => Math.round(v * k);
  const full = cov(ws, we, !current);
  const since = s20.mode.landingSince && s20.mode.landingSince > ws ? s20.mode.landingSince : null;
  const lcov = since ? cov(since, we, false, since, `Se mide desde el ${since}; antes no había recolección.`) : full;
  const rowsFor = (kinds, scale) => cfg.branches.map((b, i) => ({ branch: b.id, name: b.name, by_kind: Object.fromEntries(kinds.map((kd, x) => [kd, n(scale - i * 3 - x)])), total: 0 })).map((r) => ({ ...r, total: Object.values(r.by_kind).reduce((a, v) => a + v, 0) }));
  const actionsRows = rowsFor(["whatsapp", "call", "map", "book", "store"], 30);
  const leadsRows = rowsFor(["booking", "contact", "subscribe"], 9);
  const sum = (rows) => rows.reduce((a, r) => a + r.total, 0);
  const afterWeek = Boolean(since && since > we);
  const lwhy = `La página del negocio se mide desde el ${since}, después de esta semana.`;
  const landing = afterWeek
    ? { visits: off(lwhy, ws, we), content: off(lwhy, ws, we), actions: off(lwhy, ws, we), leads: off(lwhy, ws, we), conversion: off(lwhy, ws, we) }
    : {
      visits: ok(lcov, { pageviews: n(1480), visitors: n(612), bot_pageviews: 12, by_day: [], by_device: [], by_lang: [], by_source: [] }),
      content: ok(lcov, { top_pages: [] }),
      actions: ok(lcov, { rows: actionsRows, unassigned: 0, total: sum(actionsRows), visitors_who_acted: n(70) }),
      leads: ok(lcov, { rows: leadsRows, unassigned: 0, total: sum(leadsRows), visitors_who_acted: n(18) }),
      conversion: ok(lcov, { rate_pct: 3.4 }),
    };
  const store = {
    visits: ok(full, { pageviews: n(5230), visitors: n(1904), bot_pageviews: 40, by_day: [], by_device: [], by_lang: [], by_source: [] }),
    content: ok(full, { top_products: [] }),
    funnel: ok(cov(ws, we, !current, null, "Los pasos del embudo por evento se miden desde el despliegue de F20."), { steps: [{ key: "visitors", label: "Visitantes", value: n(1904), rate_pct: 100, since: null }, { key: "product_view", label: "Vieron un producto", value: n(1210), rate_pct: 63.5, since: null }, { key: "add_to_cart", label: "Agregaron al carrito", value: n(188), rate_pct: 9.9, since: null }, { key: "checkout_start", label: "Iniciaron el pago", value: n(74), rate_pct: 3.9, since: null }, { key: "orders", label: "Pedidos", value: n(31), rate_pct: 1.6, since: null }] }),
    sales: ok(full, { orders: n(31), amount_cents: n(412_550), avg_ticket_cents: 13_308 }),
    offline: ok(full, { requests: n(9) }),
    affiliates: ok(full, { clicks: n(140), signups: n(3), attributed_orders: n(7) }),
    security: ok(full, { blocked: 0 }),
  };
  const panel = {
    access: ok(full, { people: [{ name: "Ana Lugo", logins: n(30) }, { name: "Luis", logins: n(20) }, { name: "Marta", logins: n(13) }, { name: "Pedro", logins: 0 }, { name: "Sara", logins: 0 }], total_logins: n(63), failed_total: n(4), failed_by_email: [], blocked: 0, sessions_revoked: 0, passwords_reset: 0 }),
    activity: ok(full, { total: n(80) }),
    operation: ok(full, { total: n(20) }),
    sensitive: ok(full, { items: [{ at: `${ws}T15:20:00Z`, who: "Ana Lugo", what: "price.update" }], total: n(11) }),
  };
  const security = {
    availability: ok(full, { uptime_pct: 99.82, outages: [{ from: `${addDays(ws, 2)}T03:10:00Z`, to: `${addDays(ws, 2)}T03:28:00Z`, minutes: 18 }] }),
    errors: ok(full, { total: n(6), by_group: [], rate_limited: n(14), by_day: [] }),
    deploys: ok(full, { items: [] }),
  };
  const fig = (key, label, unit, value, delta_pct = null, note = null) => ({ key, label, unit, value, previous: null, delta_pct: current ? null : delta_pct, note });
  const figures = [
    fig("store_visitors", "Visitantes de la tienda", "count", store.visits.data.visitors, 8.4),
    fig("store_orders", "Pedidos web", "count", store.sales.data.orders, -3.1),
    fig("store_sales", "Ventas web", "usd", store.sales.data.amount_cents / 100, 5.2),
    fig("landing_visitors", "Visitantes de la página del negocio", "count", landing.visits.available ? landing.visits.data.visitors : null),
    fig("landing_leads", "Contactos generados", "count", landing.leads.available ? landing.leads.data.total : null),
    fig("panel_logins", "Ingresos al panel", "count", panel.access.data.total_logins),
    fig("panel_actions", "Acciones en el panel", "count", panel.activity.data.total),
    fig("uptime_pct", "Disponibilidad", "pct", security.availability.data.uptime_pct),
  ];
  return { ...base, summary: { figures }, store, landing, panel, security };
}

const EMAIL = /^[^\s@,;]+@[^\s@,;]+\.[^\s@,;]{2,}$/;
const settingsOut = () => ({ settings: { ...s20.settings }, email_provider: s20.mode.mail, timezone: TENANTS[s20.mode.tenant].tenant.timezone });
/** PDF mínimo válido (una página): sirve para comprobar la descarga y su tipo. El contenido real lo arma el servidor. */
export const pdfBytes = (label) => Buffer.from(`%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\n2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj\n3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 200 100]>>endobj\n% ${label}\ntrailer<</Root 1 0 R>>\n%%EOF\n`);

export const hooks = [
  (m, p, q) => {
    // El recolector responde siempre 204, tenga o no F20 el resto del simulador.
    if (p === "/telemetry/collect" && m === "POST") { try { s20.collected.push(JSON.parse(globalThis.__body || "{}")); } catch { s20.collected.push({ _unreadable: true }); } return { status: 204, body: "" }; }
    if (!/^\/admin\/reports\/weekly/.test(p)) return null;
    if (!s20.mode.on) return j({ message: "Not found" }, 404);
    if (p === "/admin/reports/weekly" && m === "GET") { if (s20.mode.failReport) return j({ message: "boom" }, 500); return j({ report: reportFor(q.week) }); }
    if (p === "/admin/reports/weekly/history" && m === "GET") return j({ weeks: s20.history });
    if (p === "/admin/reports/weekly/settings" && m === "GET") return j(settingsOut());
    if (p === "/admin/reports/weekly/settings" && m === "PATCH") {
      const b = body(); s20.log.push({ route: "settings", body: b });
      if (s20.mode.failToggle) return j({ message: "boom" }, 500);
      if (b.recipients !== undefined) {
        if (!Array.isArray(b.recipients) || b.recipients.length > 6) return j({ reason: "recipients_too_many" }, 400);
        if (b.recipients.some((r) => !EMAIL.test(String(r?.email || "")))) return j({ reason: "recipient_email_invalid" }, 400);
      }
      const next = { ...s20.settings, ...b };
      if (next.enabled && (!next.recipients || !next.recipients.length)) return j({ reason: "recipients_required" }, 400);
      s20.settings = { ...next, updated_by: "Ana Lugo", updated_at: `${TODAY}T15:00:00Z` };
      return j(settingsOut());
    }
    if (p === "/admin/reports/weekly/test" && m === "POST") {
      const b = body(); s20.log.push({ route: "test", body: b });
      if (!EMAIL.test(String(b.email || ""))) return j({ reason: "email_invalid" }, 400);
      if (!s20.mode.mail) return j({ reason: "no_email_provider" }, 409);
      if (s20.mode.failTest) return j({ reason: "send_failed" }, 502);
      return j({ ok: true, sent_to: b.email, week_start: b.week || PREV });
    }
    if (p === "/admin/reports/weekly/sample.pdf" && m === "GET") { s20.log.push({ route: "sample" }); return { status: 200, contentType: "application/pdf", body: pdfBytes("sample") }; }
    if (p === "/admin/reports/weekly/pdf" && m === "GET") { s20.log.push({ route: "pdf", week: q.week, audience: q.audience }); return { status: 200, contentType: "application/pdf", body: pdfBytes(`pdf ${q.week} ${q.audience}`) }; }
    return j({ message: "Not found" }, 404);
  },
];
