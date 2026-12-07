// F8 «Administración»: API simulada de Configuración, Equipo, Sincronización, Alertas, Bitácora (auditoría + operaciones),
// Seguridad, Consumo IA y Mi perfil. Con ESTADO (lo que se guarda queda) y con las FORMAS reales del servidor
// (apps/backend: api/admin/team, catalog-sync, sales-alerts, audit, operation-log, security-status, tenant, ai-usage).
// Sin servidores reales. Los cuerpos de las escrituras se leen de globalThis.__body (lo pone install() justo antes de responder).
//
// `s8` es el estado en memoria: cada proceso de Node arranca limpio, así que el guion «antes» y el «después» parten igual.
//   · s8.sync.status permite probar estados de sincronización raros (p. ej. "done", que el servidor real no manda).
import { TODAY } from "./world.mjs";
const j = (b, s = 200) => ({ status: s, contentType: "application/json", body: JSON.stringify(b) });
const iso = (d, h = 15, m = 0) => `${d}T${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}:00Z`;
const body = () => { try { return JSON.parse(globalThis.__body || "{}"); } catch { return {}; } };
const clone = (x) => JSON.parse(JSON.stringify(x));

const member = (o) => ({ first_name: null, last_name: null, created_at: iso("2026-01-10"), is_super: false, must_change_password: false, role: "seller", role_legacy: false, establishment_ids: null, seller_code: null, display_name: null, photo_url: null, seller: null, disabled_at: null, is_disabled: false, ...o });
const TEAM0 = [
  member({ id: "u_1", email: "dueno@opticaelrancho.com", first_name: "Ana", last_name: "Lugo", is_super: true, role: "owner", seller_code: "ANA", created_at: iso("2026-01-02") }),
  member({ id: "u_5", email: "rafael@opticaelrancho.com", first_name: "Rafael", last_name: "Rojas", role: "superadmin", seller_code: "RAF", created_at: iso("2026-02-03") }),
  member({ id: "u_3", email: "marilin@opticaelrancho.com", first_name: "Marilin", last_name: "García", role: "manager", establishment_ids: ["est_01"], seller_code: "MAR", created_at: iso("2026-03-12") }),
  member({ id: "u_2", email: "dan@opticaelrancho.com", first_name: "Daniela", last_name: "Ruiz", role: "seller", establishment_ids: ["est_02"], seller_code: "DAN", created_at: iso("2026-04-02"), seller: { id: "sel_2", code: "DAN", name: "Daniela Ruiz", active: true, establishment_id: "est_02", terminal_id: "t_est_02" } }),
  member({ id: "u_4", email: "contador@cpa.com", first_name: "Carlos", last_name: "Gómez", role: "supervisor", establishment_ids: ["est_01", "est_02"], seller_code: "CAR", created_at: iso("2026-05-20"), disabled_at: iso("2026-11-20"), is_disabled: true }),
  member({ id: "u_6", email: "nuevo@opticaelrancho.com", first_name: "Luis", last_name: "Peña", role: "supervisor", establishment_ids: ["est_02"], must_change_password: true, created_at: iso("2026-12-04") }),
];

const STEPS = [
  { key: "profile", ok: true, detail: "Óptica El Rancho", tab: "setup" },
  { key: "notifications", ok: true, detail: null, tab: "setup" },
  { key: "pickup", ok: false, detail: null, tab: "setup" },
  { key: "prices", ok: true, detail: null, tab: "products" },
  { key: "stores", ok: true, detail: "2", tab: "stores" },
  { key: "team", ok: true, detail: "6", tab: "team" },
  { key: "owner", ok: false, detail: null, tab: "team" },
  { key: "security", ok: false, detail: "1", tab: "security" },
  { key: "test_sale", ok: null, detail: null, tab: "pos" },
];
const PROFILE0 = { display_name: "Óptica El Rancho", legal_name: "El Rancho Vision LLC", support_phone: "+1 713 555 0100", whatsapp: "+1 713 555 0101", social: { instagram: "https://instagram.com/opticaelrancho", facebook: "https://facebook.com/opticaelrancho" }, pickup: { enabled: false, name: "", address: "", hours: {}, maps_url: "" } };

const RULES0 = [
  { id: "ar1", name: "Resumen diario del dueño", event: "digest", recipients: ["dueno@opticaelrancho.com"], establishment_ids: [], conditions: { include_web: true }, mode: "daily", schedule: { at: "20:00" }, locale: "es", is_active: true },
  { id: "ar2", name: "Anulaciones solicitadas", event: "sale.void_requested", recipients: ["dueno@opticaelrancho.com", "rafael@opticaelrancho.com"], establishment_ids: [], conditions: {}, mode: "immediate", schedule: {}, locale: "es", is_active: true },
  { id: "ar3", name: "Descuento mayor a 20 %", event: "discount.applied", recipients: ["marilin@opticaelrancho.com"], establishment_ids: ["est_01"], conditions: { min_discount_pct: "20" }, mode: "immediate", schedule: {}, locale: "es", is_active: true },
  { id: "ar4", name: "Diferencia de caja", event: "cash.diff", recipients: ["dueno@opticaelrancho.com"], establishment_ids: ["est_02"], conditions: {}, mode: "immediate", schedule: {}, locale: "es", is_active: false },
  { id: "ar5", name: "Cada venta (Op2)", event: "sale.created", recipients: ["dan@opticaelrancho.com"], establishment_ids: ["est_02"], conditions: { min_total: "300" }, mode: "every_n_hours", schedule: { hours: 3 }, locale: "es", is_active: true },
];
const DELIV0 = [
  { id: "d1", rule_id: "ar2", event: "sale.void_requested", recipient_email: "dueno@opticaelrancho.com", status: "sent", sent_at: iso(TODAY, 14), created_at: iso(TODAY, 14), payload: { number: "Op2-000141" }, error: null },
  { id: "d2", rule_id: "ar1", event: "digest", recipient_email: "dueno@opticaelrancho.com", status: "failed", sent_at: null, created_at: iso("2026-12-04", 20), payload: {}, error: "SMTP 550 mailbox unavailable" },
  { id: "d3", rule_id: "ar3", event: "discount.applied", recipient_email: "marilin@opticaelrancho.com", status: "sent", sent_at: iso("2026-12-03", 16), created_at: iso("2026-12-03", 16), payload: { number: "Op1-000082" }, error: null },
  { id: "d4", rule_id: "ar5", event: "sale.created", recipient_email: "dan@opticaelrancho.com", status: "queued", sent_at: null, created_at: iso(TODAY, 15), payload: { number: "Op2-000143" }, error: null },
];

const AUDIT_ACTIONS = ["price.change", "role.change", "privileges.change", "stores.change", "user.deactivate", "user.reactivate", "sale.void", "discount.approve", "password.reset", "session.revoke", "catalog.sync", "tenant.profile"];
// F13b: MOCK_ROWS=120 alarga la bitácora y el registro de operaciones (repite el mundo de siempre con otras horas) para medir con listas largas.
const ROWS = Number(process.env.MOCK_ROWS || 0);
const AUDIT0 = [
  { action: "role.change", entity: "user", entity_id: "u_3", actor: "u_1", est: null, before: { role: "supervisor" }, after: { role: "manager" }, at: iso(TODAY, 13, 5) },
  { action: "price.change", entity: "price_rule", entity_id: "rule_44", actor: "u_5", est: "est_02", before: { price: 72, discount_pct: 0 }, after: { price: 75, discount_pct: 5 }, at: iso(TODAY, 11, 40) },
  { action: "sale.void", entity: "pos_sale", entity_id: "sale_Op2-000139", actor: "u_1", est: "est_02", before: { status: "completed", total: 214.5 }, after: { status: "voided", reason: "error" }, at: iso("2026-12-04", 17, 20) },
  { action: "user.deactivate", entity: "user", entity_id: "u_4", actor: "u_1", est: null, before: { active: true }, after: { active: false }, at: iso("2026-11-20", 10) },
  { action: "stores.change", entity: "user", entity_id: "u_6", actor: "u_5", est: null, before: { establishment_ids: null }, after: { establishment_ids: ["est_02"] }, at: iso("2026-12-04", 9, 15) },
  { action: "discount.approve", entity: "discount_approval", entity_id: "da3", actor: "u_1", est: "est_02", before: { status: "pending", discount_pct: 15 }, after: { status: "approved", discount_pct: 15 }, at: iso("2026-12-02", 12, 30) },
  { action: "password.reset", entity: "user", entity_id: "u_6", actor: "u_1", est: null, before: null, after: { must_change_password: true }, at: iso("2026-12-04", 8) },
  { action: "privileges.change", entity: "user", entity_id: "u_3", actor: "u_1", est: null, before: { privileges: [] }, after: { privileges: ["costs.view"] }, at: iso("2026-12-01", 15) },
  { action: "catalog.sync", entity: "catalog_sync_run", entity_id: "run3", actor: "u_1", est: null, before: null, after: { options: { full: false }, trigger: "manual" }, at: iso("2026-11-30", 9) },
  { action: "tenant.profile", entity: "tenant", entity_id: "t1", actor: "u_1", est: null, before: { support_phone: "+1 713 555 0100" }, after: { support_phone: "+1 713 555 0199" }, at: iso("2026-11-28", 18) },
  { action: "session.revoke", entity: "user", entity_id: "u_2", actor: "u_5", est: null, before: null, after: { revoked: true }, at: iso("2026-11-27", 12) },
  { action: "price.change", entity: "price_rule", entity_id: "rule_12", actor: "u_1", est: "est_01", before: { price: 60 }, after: { price: 61 }, at: iso("2026-11-25", 10) },
].map((e, i) => ({ id: "ev" + i, actor_user_id: e.actor, action: e.action, entity: e.entity, entity_id: e.entity_id, establishment_id: e.est, before: e.before, after: e.after, created_at: e.at }));

if (ROWS) { const b = AUDIT0.slice(); for (let i = b.length; i < ROWS; i++) AUDIT0.push({ ...b[i % b.length], id: "ev" + i }); }
const OPS0 = Array.from({ length: ROWS || 34 }, (_, i) => {
  const op = ["UPDATE", "INSERT", "UPDATE", "SOFT_DELETE", "UPDATE", "DELETE"][i % 6];
  const table = ["pos_sale", "cost_item", "pos_sale_payment", "customer", "price_rule", "staff_assignment"][i % 6];
  const who = [["u_1", "Ana Lugo", "owner"], ["u_2", "Daniela Ruiz", "seller"], ["u_3", "Marilin García", "manager"], [null, "system", null]][i % 4];
  const changed = op === "INSERT" ? [] : [["total", "balance"], ["amount"], ["status"], ["phone"], ["price", "discount_pct"], ["role"]][i % 6];
  return { seq: 9000 - i, at: iso(i < 8 ? TODAY : "2026-12-04", 21 - (i % 12), (i * 7) % 60), op, table, row_id: `${table}_${1000 + i}`, store_code: i % 3 ? "Op2" : "Op1", store_name: i % 3 ? "El Rancho 39" : "Fry Family Clinic", actor_id: who[0], actor_type: who[0] ? "user" : "system", actor_label: who[1], actor_email: who[0] ? `${who[1].split(" ")[0].toLowerCase()}@opticaelrancho.com` : null, role: who[2], source: ["panel", "store", "api", "system"][i % 4], route: ["/admin/pos/sales", "/admin/store-costs/items", "/admin/team/u_3/role", "/store/carts"][i % 4], method: "POST", ip: `10.0.0.${10 + (i % 9)}`, changed, summary: op === "INSERT" ? "Nuevo registro" : changed.map((c) => `${c}: 10 → 12`).join(" · ") || "—", request_id: "req_" + (4000 + i), txid: String(70000 + i) };
});
// F13b: MOCK_SEC_FAIL=1 deja TODOS los puntos en «por arreglar» (todos los grupos abiertos): el peor caso de altura de Seguridad.
const SEC_X_ = () => (process.env.MOCK_SEC_FAIL ? SEC_CHECKS.map((c) => ({ ...c, ok: false })) : SEC_CHECKS);
const SEC_CHECKS = [
  { key: "secret.jwt", ok: true }, { key: "secret.cookie", ok: true }, { key: "storage.prescription_bucket", ok: true },
  { key: "auth.login_rate_limit", ok: true }, { key: "cors.store_https_only", ok: true }, { key: "urls.backend_https", ok: true }, { key: "node_env.production", ok: true }, { key: "db.migrations_applied", ok: true, detail: "61" }, { key: "owner.explicit", ok: false, detail: "" }, { key: "security.strict_mode", ok: true },
  { key: "payments.stripe_mode", ok: true, detail: "live" }, { key: "payments.stripe_webhook_secret", ok: true },
  { key: "notifications.email_provider", ok: true }, { key: "notifications.sms_provider", ok: false }, { key: "sheet.configured", ok: true }, { key: "ocr.api_key", ok: true },
  { key: "tenant.profile", ok: true }, { key: "tenant.setup_completed", ok: false },
  { key: "web.catalog", ok: true }, { key: "web.brand", ok: true },
];

const run = (id, status, o = {}) => ({ id, trigger: "manual", status, requested_by: "u_1", cancel_requested: false, options: { full: false, collection: null, views_max_cost: 10 }, created_at: iso("2026-11-30", 3), started_at: iso("2026-11-30", 3, 2), finished_at: iso("2026-11-30", 3, 41), progress: null, summary: { collections: 4, found: 549, new: 12, updated: 31, unchanged: 500, failed: 0, drafted: 2, views_queued: 0, views_generated: 48, views_failed: 0, views_cost_usd: 7.2, views_note: null }, error_reason: null, ...o });
const S0 = () => ({
  team: clone(TEAM0), tenant: clone(PROFILE0), rules: clone(RULES0), deliveries: clone(DELIV0), seq: 100,
  sync: {
    settings: { schedule_enabled: true, schedule_day: 1, schedule_hour: 6, schedule_full: false, views_max_cost: 10 },
    active: null,
    runs: [
      run("run5", "partial", { trigger: "schedule", created_at: iso("2026-12-01", 6), started_at: iso("2026-12-01", 6, 1), finished_at: iso("2026-12-01", 6, 52), summary: { collections: 4, found: 551, new: 3, updated: 20, unchanged: 520, failed: 8, drafted: 0, views_queued: 4, views_generated: 12, views_failed: 4, views_cost_usd: 1.8, views_note: "monthly_ceiling" } }),
      run("run4", "failed", { created_at: iso("2026-11-23", 10), started_at: iso("2026-11-23", 10, 1), finished_at: iso("2026-11-23", 10, 12), error_reason: "supplier_unreachable", summary: { collections: 1, found: 0, new: 0, updated: 0, unchanged: 0, failed: 10, drafted: 0, views_queued: 0, views_generated: 0, views_failed: 0, views_cost_usd: 0, views_note: null } }),
      run("run3", "done", { trigger: "schedule" }),
      run("run2", "canceled", { created_at: iso("2026-11-10", 9), started_at: iso("2026-11-10", 9, 2), finished_at: iso("2026-11-10", 9, 6), summary: { collections: 1, found: 120, new: 0, updated: 4, unchanged: 0, failed: 0, drafted: 0, views_queued: 0, views_generated: 0, views_failed: 0, views_cost_usd: 0, views_note: null } }),
      run("run1", "succeeded", { trigger: "schedule", created_at: iso("2026-11-01", 6), started_at: iso("2026-11-01", 6, 1), finished_at: iso("2026-11-01", 6, 38) }),
    ],
    lastId: "run5",
  },
});
export const s8 = S0();
export const resetF8 = () => Object.assign(s8, S0());

const personName = (m) => [m.first_name, m.last_name].filter(Boolean).join(" ");
const teamOut = () => ({ team: clone(s8.team) });
const byId = (id) => s8.team.find((m) => m.id === id);
const runDetail = (r) => ({ ...r, new_products: r.summary?.new ? [{ handle: "flexure-fx210", title: "Flexure FX210", brand: "Flexure", colors: 3, thumbnail: null }, { handle: "dicaprio-dc455", title: "DiCaprio DC455", brand: "DiCaprio", colors: 2, thumbnail: null }] : [], errors: r.summary?.failed ? [{ handle: "capri-cp118", message: "HTTP 404 al leer la ficha del proveedor" }, { handle: "capri-cp121", message: "Imagen sin descargar (timeout)" }] : [], log_tail: "10:02:11 colección flexure: 62 modelos\n10:02:14 nuevo flexure-fx210\n10:03:50 vistas: 12 generadas\n10:04:02 fin" });
const syncOut = () => {
  const last = s8.sync.runs.find((r) => !["queued", "running"].includes(r.status)) || null;
  return { settings: s8.sync.settings, settings_updated_at: iso("2026-11-20"), worker: { seen_at: iso(TODAY, 21), id: "wrk_1", info: null, online: true }, next_scheduled_at: iso("2027-01-01", 6), active: s8.sync.active, last: last ? runDetail(last) : null, runs: s8.sync.runs.map((r) => ({ ...r })), now: iso(TODAY, 21) };
};

export const hooks = [
  // ── Equipo ──
  (m, p) => {
    if (p === "/admin/team" && m === "GET") return j({ team: clone(s8.team), me: "u_1" });
    if (p === "/admin/team" && m === "POST") {
      const b = body(); s8.seq++;
      const ex = s8.team.find((x) => x.email === String(b.email || "").toLowerCase());
      if (ex) return j({ type: "not_allowed", reason: "email_taken" }, 409);
      s8.team.push(member({ id: "u_n" + s8.seq, email: String(b.email).toLowerCase(), first_name: b.first_name || null, last_name: b.last_name || null, role: b.role, must_change_password: true, created_at: iso(TODAY, 21), establishment_ids: b.role === "seller" ? ["est_02"] : null, seller: b.role === "seller" ? { id: "sel_n", code: "NEW", name: personName(b), active: true, establishment_id: "est_02", terminal_id: "t_est_02" } : null }));
      return j(teamOut());
    }
    let mm = p.match(/^\/admin\/team\/([^/]+)\/role$/);
    if (mm && m === "POST") { const t = byId(mm[1]); if (!t) return j({ reason: "not_found" }, 404); const b = body(); t.role = b.role; return j(teamOut()); }
    mm = p.match(/^\/admin\/team\/([^/]+)\/status$/);
    if (mm && m === "POST") { const t = byId(mm[1]); const b = body(); t.is_disabled = !b.active; t.disabled_at = b.active ? null : iso(TODAY, 21); return j(teamOut()); }
    mm = p.match(/^\/admin\/team\/([^/]+)\/stores$/);
    if (mm && m === "POST") { const t = byId(mm[1]); const b = body(); t.establishment_ids = b.establishment_ids.length ? b.establishment_ids : null; return j(teamOut()); }
    mm = p.match(/^\/admin\/team\/([^/]+)\/password$/);
    if (mm && m === "POST") return j({ ok: true });
    mm = p.match(/^\/admin\/team\/([^/]+)\/owner$/);
    if (mm && m === "POST") return j(teamOut());
    mm = p.match(/^\/admin\/team\/([^/]+)\/sessions$/);
    if (mm && m === "DELETE") return j({ ok: true });
    mm = p.match(/^\/admin\/team\/([^/]+)$/);
    if (mm && m === "DELETE" && mm[1] !== "me") { s8.team = s8.team.filter((x) => x.id !== mm[1]); return j(teamOut()); }
    mm = p.match(/^\/admin\/team\/([^/]+)\/profile$/);
    if (mm && m === "GET") { const t = mm[1] === "me" ? byId("u_1") : byId(mm[1]); return j({ profile: { display_name: t?.display_name || personName(t || {}), seller_code: t?.seller_code, photo_url: null, phone_mobile: "+1 305 555 0142", phone_whatsapp: "", phone_landline: "", email_alt: "", address: "", alert_email: t?.email, locale: "es", hire_date: "2026-03-01", commission_pct: 5, monthly_goal: 6000, emergency_name: "", emergency_relation: "", emergency_phone: "", privileges: t?.role === "manager" ? ["costs.view"] : [], internal_notes: "" }, address_link: null }); }
    if (mm && m === "POST") return j({ profile: { ...body(), seller_code: "DAN", privileges: body().privileges || [] }, address_link: null });
    return null;
  },
  // ── Configuración de la óptica ──
  (m, p) => {
    if (p === "/admin/tenant/setup") { const pending = STEPS.filter((s) => s.ok !== true).length; return j({ completed_at: null, pending, steps: STEPS }); }
    if (p === "/admin/tenant" && m === "GET") return j({ profile: clone(s8.tenant), effective: { name: "Óptica El Rancho" } });
    if (p === "/admin/tenant" && m === "POST") { const b = body(); if ("setup_completed" in b) return j({ ok: true }); Object.assign(s8.tenant, b); return j({ profile: clone(s8.tenant), effective: { name: "Óptica El Rancho" } }); }
    if (p === "/admin/tenant/brand" && m === "GET") return j({ brand: { primary: "#1B2A6B", accent: "#C8A24A", logo_url: null, logo_mark_url: null }, previous: null, can_publish: true, published: true });
    return null;
  },
  // ── Sincronización del catálogo ──
  (m, p) => {
    if (p === "/admin/catalog-sync" && m === "GET") return j(syncOut());
    if (p === "/admin/catalog-sync/runs" && m === "POST") {
      const b = body(); s8.seq++;
      const r = run("run_q" + s8.seq, "queued", { options: { full: !!b.full, collection: b.collection || null, views_max_cost: b.views_max_cost ?? 10 }, created_at: iso(TODAY, 21, 5), started_at: null, finished_at: null, summary: null });
      s8.sync.active = r; s8.sync.runs.unshift(r);
      return j({ run: r }, 201);
    }
    let mm = p.match(/^\/admin\/catalog-sync\/runs\/([^/]+)$/);
    if (mm && m === "GET") { const r = s8.sync.runs.find((x) => x.id === mm[1]); return r ? j({ run: runDetail(r) }) : j({ reason: "run_not_found" }, 404); }
    mm = p.match(/^\/admin\/catalog-sync\/runs\/([^/]+)\/cancel$/);
    if (mm && m === "POST") { const r = s8.sync.runs.find((x) => x.id === mm[1]); if (r) { r.status = "canceled"; r.finished_at = iso(TODAY, 21, 6); } s8.sync.active = null; return j({ status: "canceled" }); }
    if (p === "/admin/catalog-sync/settings" && m === "POST") { Object.assign(s8.sync.settings, body()); return j({ settings: s8.sync.settings }); }
    return null;
  },
  // ── Alertas ──
  (m, p) => {
    if (p === "/admin/sales-alerts/rules" && m === "GET") return j({ rules: clone(s8.rules), can_schedule: true });
    if (p === "/admin/sales-alerts/rules" && m === "POST") { s8.seq++; const b = body(); s8.rules.push({ id: "ar_n" + s8.seq, ...b }); return j({ rule: b }); }
    const mm = p.match(/^\/admin\/sales-alerts\/rules\/([^/]+)$/);
    if (mm && m === "POST") { const i = s8.rules.findIndex((r) => r.id === mm[1]); if (i >= 0) s8.rules[i] = { ...s8.rules[i], ...body() }; return j({ rule: s8.rules[i] }); }
    if (p === "/admin/sales-alerts/deliveries") return j({ deliveries: clone(s8.deliveries) });
    return null;
  },
  // ── Bitácora: auditoría y registro de operaciones ──
  (m, p, q) => {
    if (p === "/admin/audit") { let ev = AUDIT0; if (q.action) ev = ev.filter((e) => e.action === q.action); if (q.store) ev = ev.filter((e) => e.establishment_id === q.store); return j({ events: ev, actions: AUDIT_ACTIONS }); }
    if (p === "/admin/operation-log" && m === "GET") {
      let rows = OPS0;
      if (q.op) rows = rows.filter((r) => r.op === q.op);
      if (q.table) rows = rows.filter((r) => r.table === q.table);
      if (q.actor) rows = rows.filter((r) => r.actor_id === q.actor);
      if (q.source) rows = rows.filter((r) => r.source === q.source);
      if (q.q) rows = rows.filter((r) => JSON.stringify(r).toLowerCase().includes(String(q.q).toLowerCase()));
      const limit = Number(q.limit) || 50; const page = Number(q.page) || 1;
      return j({ rows: rows.slice((page - 1) * limit, page * limit), total: rows.length, page, limit, facets: { tables: [...new Set(OPS0.map((r) => r.table))].map((table) => ({ table, n: OPS0.filter((r) => r.table === table).length })), actors: [{ id: "u_1", label: "Ana Lugo", n: 9 }, { id: "u_2", label: "Daniela Ruiz", n: 9 }, { id: "u_3", label: "Marilin García", n: 8 }] }, columns: [], ops: ["INSERT", "UPDATE", "DELETE", "SOFT_DELETE"], sources: ["panel", "store", "auth", "api", "system"] });
    }
    const mm = p.match(/^\/admin\/operation-log\/(\d+)$/);
    if (mm) { const r = OPS0.find((x) => String(x.seq) === mm[1]); if (!r) return j({ reason: "oplog_not_found" }, 404); return j({ entry: { ...r, user_agent: "Mozilla/5.0 (iPad; CPU OS 17_0 like Mac OS X)", before: r.op === "INSERT" ? null : { total: 214.5, balance: 100, amount: 40, status: "completed", phone: "[redacted]", price: 72, discount_pct: 0, role: "supervisor" }, after: r.op === "DELETE" ? null : { total: 214.5, balance: 0, amount: 45, status: "voided", phone: "[redacted]", price: 75, discount_pct: 5, role: "manager" }, related: [{ seq: r.seq - 1, op: "INSERT", table: "audit_event", row_id: "ev9", summary: "Nuevo registro" }] } }); }
    return null;
  },
  // ── Seguridad ──
  (m, p) => p === "/admin/security-status" ? j({ checks: SEC_X_(), failing: SEC_X_().filter((c) => !c.ok).length, checked_at: iso(TODAY, 21), strict_mode: true }) : null,
  // ── Consumo IA ──
  (m, p) => {
    if (p === "/admin/ai-usage/status") return j({ attention: 1 });
    if (p === "/admin/ai-usage" && m === "GET") return j({
      providers: [
        { provider: "gemini", state: "ok", tracked: true, remaining: 41.3, funded: 60, spent: 18.7, pct_left: 69, burn_per_day: 0.62, days_left: 66, cycle_start: iso("2026-11-05"), anchor_kind: "deposit", last_no_credit_at: null },
        { provider: "anthropic", state: "low", tracked: true, remaining: 4.2, funded: 25, spent: 20.8, pct_left: 17, burn_per_day: 0.9, days_left: 4, cycle_start: iso("2026-11-10"), anchor_kind: "balance", last_no_credit_at: null },
        { provider: "openai", state: "untracked", tracked: false, spent: 2.35 },
      ],
      totals: { cost_usd: 41.9, calls: 1840, input_tokens: 820000, output_tokens: 120000, refused: 2, unpriced: 3, avg_duration_ms: 4100, tryon_avg_duration_ms: 75000 },
      by_day: [{ day: "2026-12-03", provider: "gemini", cost_usd: 1.4 }, { day: "2026-12-04", provider: "anthropic", cost_usd: 2.1 }, { day: "2026-12-05", provider: "gemini", cost_usd: 0.8 }],
      by_model: [{ provider: "gemini", model: "gemini-2.5-flash", calls: 1200, cost_usd: 18.7, unpriced: 0 }, { provider: "anthropic", model: "claude-sonnet", calls: 600, cost_usd: 20.8, unpriced: 3 }],
      by_activity: [{ provider: "gemini", activity: "ocr", calls: 900, cost_usd: 9.2, avg_usd: 0.01, avg_duration_ms: 3200, input_tokens: 500000, output_tokens: 60000, refused: 0 }, { provider: "anthropic", activity: "translation", calls: 600, cost_usd: 20.8, avg_usd: 0.035, avg_duration_ms: 5200, input_tokens: 320000, output_tokens: 60000, refused: 2 }],
      entries: [{ id: "e1", provider: "gemini", kind: "deposit", amount_usd: 60, note: "Recarga noviembre", effective_at: iso("2026-11-05") }],
      alerts: [{ id: "a1", provider: "anthropic", unit: "usd", threshold: 5, recipients: [], is_active: true, tripped: true, fired_at: iso("2026-12-04", 9) }],
      events: [{ id: "c1", created_at: iso(TODAY, 14), activity: "ocr", provider: "gemini", model: "gemini-2.5-flash", input_tokens: 1200, output_tokens: 300, cost_usd: 0.004, duration_ms: 2800, status: "ok", priced: "reported" }],
      rates_read_on: "2026-11-01",
    });
    return null;
  },
];
