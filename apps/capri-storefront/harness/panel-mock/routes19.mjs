// F19 «Pagos automáticos a afiliadas»: API simulada (panel del dueño + tienda/promotora), con ESTADO, sin servidores reales y sin Stripe real.
// Contrato: SPEC-F19-pagos-automaticos-afiliados.md Parte S (lo escribe otro agente a la vez: aquí solo se SUPONE; ver INFORME-F19-frente.md → «Qué supuse»).
// Los cuerpos de las escrituras se leen de globalThis.__body (lo pone install() justo antes de responder). `s19.log` guarda cada escritura (ruta + cuerpo)
// para que la prueba compruebe QUÉ se mandó (p. ej. que «Pagar ahora» nunca lleva importes).
// Se APAGA por defecto (= servidor sin F19: f9, f12, f13b y f18 siguen igual). Se enciende con s19.mode.on = true o con MOCK_F19=1.
//   · s19.mode.stripe = "test" | "live" | "none"   (estado de Stripe del servidor; «none» = no configurado → interruptor apagado)
//   · s19.mode.webhook = true|false
//   · s19.mode.online = true  → el contexto trae una tienda en línea (kind:"online") y su estado de cuenta trae el bloque `affiliates`
//   · s19.mode.skewStmt = true → las filas por afiliada NO suman el total (para probar el aviso)
//   · s19.mode.failRun = true → «Pagar ahora» deja fallido el pago de sl_2
//   · s19.mode.retryFails = true → «Reintentar» vuelve a fallar
//   · s19.mode.noPreview = true → 404 en la vista previa (servidor a medias)
//   · s19.mode.noSnapshot = true → los pagos no traen desglose de compras
//   · s19.mode.bankFailed = true → sl_2 trae bank_payout_failed (el banco rechazó un depósito)
//   · s19.mode.stripeState = "none" | "pending" | "ready" | "failed" → estado de la conexión de la PROMOTORA que entra a /promotor (sl_1)
import { s9 } from "./routes18.mjs";
import { TODAY } from "./world.mjs";
const j = (b, s = 200) => ({ status: s, contentType: "application/json", body: JSON.stringify(b) });
const body = () => { try { return JSON.parse(globalThis.__body || "{}"); } catch { return {}; } };
export const ONLINE = { id: "est_web", code: "WEB", name: "Tienda en línea", color: "#2A5CAA", kind: "online", active: true, is_active: true, address: null, phone: null, hours: null, settlement_pct: null, receipt_note: null, created_at: "2026-01-10T00:00:00Z" };

const SET0 = () => ({ auto_payouts_enabled: false, payout_hold_days: 30, payout_min_cents: 2500, max_per_payout_cents: 50000, max_per_day_cents: 200000, payout_notify_emails: "dueno@opticaelrancho.com" });
const PAY0 = () => ([
  { id: "po_1", seller_id: "sl_1", amount_cents: 1840, status: "paid", trigger: "auto", cycle: "2026-12", attempts: 1, paid_at: "2026-12-01T09:00:00Z", created_at: "2026-12-01T09:00:00Z", orders: [["o1", 1001, "2026-11-10", 800], ["o2", 1002, "2026-11-12", 640], ["o3", 1003, "2026-11-20", 400]] },
  { id: "po_2", seller_id: "sl_2", amount_cents: 1275, status: "failed", failure_reason: "insufficient_funds", trigger: "auto", cycle: "2026-12", attempts: 1, failed_at: "2026-12-05T09:00:00Z", created_at: "2026-12-05T09:00:00Z", orders: [["o4", 1010, "2026-11-15", 725], ["o5", 1011, "2026-11-18", 550]] },
  { id: "po_3", seller_id: "sl_1", amount_cents: 900, status: "processing", trigger: "manual", cycle: "2026-12", attempts: 1, created_at: "2026-12-06T10:00:00Z", orders: [["o6", 1020, "2026-11-25", 900]] },
  { id: "po_4", seller_id: "sl_2", amount_cents: 3000, status: "failed", failure_reason: "reversed", trigger: "auto", cycle: "2026-11", attempts: 1, failed_at: "2026-12-02T09:00:00Z", created_at: "2026-12-02T09:00:00Z", orders: [["o7", 1030, "2026-10-12", 2000], ["o8", 1031, "2026-10-19", 1000]] },
  { id: "po_5", seller_id: "sl_1", amount_cents: 500, status: "voided", trigger: "manual", cycle: "2026-10", attempts: 1, created_at: "2026-11-02T10:00:00Z", orders: [["o9", 1040, "2026-10-02", 500]] },
]);
const NAME = { sl_1: ["Amalia Torres", "AMA"], sl_2: ["Roberto Salas", "ROB"], sl_3: ["Iglesia San Juan", "IGLE"] };
const PLAN0 = () => ([
  { seller_id: "sl_1", amount_cents: 3120, cycle: "2026-12", orders: [["o10", 1050, "2026-11-28", 2000], ["o11", 1051, "2026-11-29", 1120]] },
  { seller_id: "sl_2", amount_cents: 4580, cycle: "2026-12", orders: [["o12", 1060, "2026-11-27", 3000], ["o13", 1061, "2026-11-30", 1580]] },
]);
const SKIP0 = () => ([
  { seller_id: "sl_3", seller_name: "Iglesia San Juan", reason: "inactive", available_cents: 1200 },
  { seller_id: "sl_9", seller_name: "Pedro Gil", reason: "not_connected", available_cents: 6400 },
  { seller_id: "sl_8", seller_name: "Rosa Mena", reason: "below_min", available_cents: 900 },
]);
const STMT0 = () => ([
  { seller_id: "sl_1", name: "Amalia Torres", code: "AMA", accrued_cents: 9655, paid_cents: 1840, pending_cents: 7815, failed_cents: 0 },
  { seller_id: "sl_2", name: "Roberto Salas", code: "ROB", accrued_cents: 8010, paid_cents: 0, pending_cents: 8010, failed_cents: 4275 },
]);

export const s19 = {
  mode: { on: process.env.MOCK_F19 === "1", stripe: "test", webhook: true, online: false, skewStmt: false, failRun: false, retryFails: false, noReplace: false, noPreview: false, noSnapshot: false, stripeState: "ready" },
  settings: SET0(),
  payouts: PAY0(),
  plan: PLAN0(),
  skipped: SKIP0(),
  seller: { sl_1: { stripe: { status: "complete", payouts_enabled: true }, pref: { schedule: "monthly", day: 5 } }, sl_2: { stripe: { status: "complete", payouts_enabled: true }, pref: { schedule: "weekly", weekday: 1 } }, sl_3: { stripe: { status: "not_started", payouts_enabled: false }, pref: null } },
  log: [],
  seq: 100,
};
export const reset19 = (over = {}) => {
  s19.mode = { on: process.env.MOCK_F19 === "1", stripe: "test", webhook: true, online: false, skewStmt: false, failRun: false, retryFails: false, noReplace: false, noPreview: false, noSnapshot: false, stripeState: "ready", ...over };
  s19.settings = SET0(); s19.payouts = PAY0(); s19.plan = PLAN0(); s19.skipped = SKIP0(); s19.log = []; s19.seq = 100;
  s19.seller = { sl_1: { stripe: { status: "complete", payouts_enabled: true }, pref: { schedule: "monthly", day: 5 } }, sl_2: { stripe: { status: "complete", payouts_enabled: true }, pref: { schedule: "weekly", weekday: 1 } }, sl_3: { stripe: { status: "not_started", payouts_enabled: false }, pref: null } };
};

const iso = (d, h = 15) => `${d}T${String(h).padStart(2, "0")}:00:00Z`;
const nameOf = (id) => (NAME[id] ? NAME[id][0] : s9.promoters.find((p) => p.id === id)?.name || id);
const codeOf = (id) => (NAME[id] ? NAME[id][1] : s9.promoters.find((p) => p.id === id)?.code || "");
const snap = (o) => (s19.mode.noSnapshot ? undefined : o.map(([order_id, display_id, date, commission_cents]) => ({ order_id, date, commission_cents, covered_cents: commission_cents })));
const payOut = (p) => ({ id: p.id, seller_id: p.seller_id, seller_name: nameOf(p.seller_id), seller_code: codeOf(p.seller_id), amount_cents: p.amount_cents, currency: "usd", status: p.status, failure_reason: p.failure_reason || null, trigger: p.trigger, cycle: p.cycle, attempts: p.attempts, paid_at: p.paid_at || null, failed_at: p.failed_at || null, created_at: p.created_at, orders_snapshot: snap(p.orders), method: p.method || "stripe", reference: p.reference || null });
const stripeOut = () => ({ configured: s19.mode.stripe !== "none", mode: s19.mode.stripe === "none" ? null : s19.mode.stripe, webhook_configured: s19.mode.webhook });
const settingsOut = () => ({ ...s19.settings, stripe: stripeOut() });
const planOut = () => {
  const pays = s19.plan.map((p) => ({ seller_id: p.seller_id, seller_name: nameOf(p.seller_id), seller_code: codeOf(p.seller_id), amount_cents: p.amount_cents, cycle: p.cycle, orders_count: p.orders.length, orders: snap(p.orders) }));
  const cents = pays.reduce((a, p) => a + p.amount_cents, 0);
  return { mode: "now", today: TODAY, auto_payouts_enabled: s19.settings.auto_payouts_enabled, stripe: stripeOut(), will_pay: pays, over_limit: [], skipped: s19.skipped.map((k) => ({ ...k, on_hold_cents: 0 })), totals: { count: pays.length, cents, skipped: s19.skipped.length, over_limit: 0 } };
};
const inR = (d, from, to) => { const x = String(d || "").slice(0, 10); return (!from || x >= from) && (!to || x <= to); };

// Lado de la PROMOTORA que entra a /promotor: sl_1.
const connState = () => {
  const m = s19.mode.stripeState;
  if (m === "none") return { status: "not_started", payouts_enabled: false };
  if (m === "pending") return { status: "pending", payouts_enabled: false };
  return { status: "complete", payouts_enabled: true };
};

export const hooks = [
  (m, p, q) => {
    if (!s19.mode.on) return null;
    // ── Panel del dueño: pagos ──
    if (p === "/admin/referrals/payouts/preview" && m === "GET") return s19.mode.noPreview ? j({ message: "Not found" }, 404) : j(planOut());
    if (p === "/admin/referrals/payouts/run" && m === "POST") {
      const b = body(); s19.log.push({ route: "run", body: b });
      if (b.confirm !== true) return j({ message: "confirm_required", reason: "confirm_required" }, 400);
      const ids = Array.isArray(b.seller_ids) && b.seller_ids.length ? b.seller_ids : s19.plan.map((x) => x.seller_id);
      const results = [];
      for (const id of ids) {
        const pl = s19.plan.find((x) => x.seller_id === id); if (!pl) continue;
        const fail = s19.mode.failRun && id === "sl_2";
        s19.seq += 1;
        const row = { id: `po_${s19.seq}`, seller_id: id, amount_cents: pl.amount_cents, status: fail ? "failed" : "paid", failure_reason: fail ? "insufficient_funds" : null, trigger: "manual", cycle: pl.cycle, attempts: 1, created_at: iso(TODAY), orders: pl.orders, ...(fail ? { failed_at: iso(TODAY) } : { paid_at: iso(TODAY) }) };
        s19.payouts.unshift(row);
        results.push({ seller_id: id, seller_name: nameOf(id), status: row.status, amount_cents: row.amount_cents, failure_reason: row.failure_reason });
      }
      s19.plan = s19.plan.filter((x) => !ids.includes(x.seller_id));
      return j({ results });
    }
    let mm = p.match(/^\/admin\/referrals\/payouts\/([^/]+)\/retry$/);
    if (mm && m === "POST") {
      s19.log.push({ route: "retry", id: mm[1], body: body() });
      const row = s19.payouts.find((x) => x.id === mm[1]); if (!row) return j({ message: "Not found" }, 404);
      if (row.status !== "failed") return j({ message: "not_failed", reason: "not_failed" }, 409);
      row.attempts += 1;
      if (s19.mode.retryFails) { row.failed_at = iso(TODAY); return j({ payout: payOut(row) }); }
      row.status = "paid"; row.failure_reason = null; row.paid_at = iso(TODAY); row.trigger = "retry";
      return j({ payout: payOut(row) });
    }
    if (p === "/admin/referrals/payouts" && m === "GET") {
      const rows = s19.payouts.filter((x) => (!q.status || x.status === q.status) && inR(x.paid_at || x.failed_at || x.created_at, q.from, q.to));
      return j({ payouts: rows.map(payOut), count: rows.length });
    }
    mm = p.match(/^\/admin\/referrals\/payouts\/([^/]+)\/resolve$/);
    if (mm && m === "POST") {
      const b = body(); s19.log.push({ route: "resolve", id: mm[1], body: b });
      if (b.action !== "manual" && b.action !== "discard") return j({ type: "invalid_data", reason: "action_invalid" }, 400);
      const row = s19.payouts.find((x) => x.id === mm[1]); if (!row) return j({ reason: "payout_not_found" }, 404);
      if (row.status !== "failed") return j({ reason: "not_failed" }, 409);
      row.status = "voided";
      if (b.action === "manual") { s19.seq += 1; s19.payouts.unshift({ id: `po_${s19.seq}`, seller_id: row.seller_id, amount_cents: row.amount_cents, status: "paid", trigger: "manual", method: "other", reference: b.reference || `replaces ${row.id}`, cycle: null, attempts: 0, created_at: iso(TODAY), paid_at: iso(TODAY), orders: [] }); }
      return j({ ok: true });
    }
    mm = p.match(/^\/admin\/referrals\/([^/]+)\/payouts$/);
    // ── Tienda: la promotora ──
    if (p === "/store/promoter/stripe/connect" && m === "POST") { s19.log.push({ route: "connect", body: body() }); return j({ url: `https://connect.stripe.com/setup/e/acct_test/${Math.random().toString(36).slice(2, 8)}` }); }
    if (p === "/store/promoter/stripe/status" && m === "GET") return j({ stripe: connState() });
    if (p === "/store/promoter/stripe/dashboard" && m === "POST") return j({ url: "https://connect.stripe.com/express/acct_test/dashboard" });
    if (p === "/store/promoter/payout-pref" && m === "PATCH") {
      const b = body(); s19.log.push({ route: "pref", body: b });
      const pf = b.payout_pref || b;
      if (pf.schedule === "threshold" && !(Number(pf.threshold_cents) >= s19.settings.payout_min_cents)) return j({ message: "below_min", reason: "below_min" }, 400);
      s19.seller.sl_1.pref = pf; return j({ payout_pref: pf });
    }
    if (p === "/store/affiliates/config" && m === "GET") return null; // lo decora decorate()
    return null;
  },
];

/**
 * Pasa por el filtro DESPUÉS del simulador de siempre: añade lo de F19 a respuestas que ya existen (ajustes, lista de promotores, estado de cuenta,
 * contexto, panel de la promotora, configuración pública). `inner(method, path, url)` vuelve a llamar al simulador (para el estado de cuenta de la
 * tienda en línea, que se arma sobre el de una tienda física).
 */
export function decorate(method, p, u, r, inner) {
  if (!s19.mode.on || (r.status >= 400 && !/store-costs\/statement/.test(p))) return r;
  const q = Object.fromEntries(u.searchParams);
  const patch = (fn) => { try { const d = JSON.parse(r.body); const o = fn(d); return o === undefined ? r : { ...r, body: JSON.stringify(o) }; } catch { return r; } };
  if (p === "/admin/referrals/settings" && (method === "GET" || method === "PATCH")) {
    if (method === "PATCH") {
      const b = body(); s19.log.push({ route: "settings", body: b });
      if (b.auto_payouts_enabled === true && s19.mode.stripe === "none") return { status: 409, contentType: "application/json", body: JSON.stringify({ type: "not_allowed", reason: "stripe_not_configured" }) };
      for (const k of Object.keys(SET0())) if (k in b) s19.settings[k] = b[k];
    }
    return patch((d) => ({ ...d, settings: { ...(d.settings || d), ...settingsOut() } }));
  }
  if (p === "/admin/referrals" && method === "GET") {
    return patch((d) => ({ ...d, promoters: (d.promoters || []).map((x) => { const s = s19.seller[x.id]; return s ? { ...x, stripe: { ...s.stripe, bank_payout_failed: x.id === "sl_2" && s19.mode.bankFailed === true }, payout_pref: s.pref } : x; }) }));
  }
  let mm = p.match(/^\/admin\/referrals\/([^/]+)$/);
  if (mm && method === "GET" && !["stats", "settings", "payouts"].includes(mm[1])) return patch((d) => (d.promoter && s19.seller[d.promoter.id] ? { ...d, promoter: { ...d.promoter, stripe: s19.seller[d.promoter.id].stripe, payout_pref: s19.seller[d.promoter.id].pref } } : d));
  mm = p.match(/^\/admin\/referrals\/([^/]+)\/activity$/);
  if (mm && method === "GET") return patch((d) => ({ ...d, payouts: s19.payouts.filter((x) => x.seller_id === mm[1]).map((x) => ({ id: x.id, amount: x.amount_cents / 100, currency_code: "usd", status: x.status, failure_reason: x.failure_reason || null, method: x.method || "stripe", reference: x.reference || null, created_at: x.created_at, paid_at: x.paid_at || null })) }));
  if (p === "/admin/pos/context" && method === "GET" && s19.mode.online) return patch((d) => ({ ...d, stores: [...(d.stores || []), { ...ONLINE, terminals: [], payment_methods: [], promotions: [] }] }));
  if (p === "/admin/establishments" && method === "GET" && s19.mode.online) return patch((d) => ({ ...d, establishments: [...(d.establishments || []), ONLINE], stores: [...(d.stores || []), ONLINE] }));
  if (p === "/admin/store-costs/statement" && method === "GET" && s19.mode.online) {
    let base = r;
    if (q.store === ONLINE.id) {
      const u2 = new URL(u.toString()); u2.searchParams.set("store", "est_02");
      base = inner(method, p, u2);
    }
    if (base.status >= 400) return base;
    try {
      const d = JSON.parse(base.body);
      if (q.store === ONLINE.id) { d.meta = { ...d.meta, store: { ...d.meta.store, id: ONLINE.id, code: ONLINE.code, name: ONLINE.name }, scope: { ...(d.meta.scope || {}), consolidated: false } }; const rows = STMT0(); if (s19.mode.skewStmt) rows[1].accrued_cents += 137;
        const S = (k) => rows.reduce((a, x) => a + x[k], 0) - (s19.mode.skewStmt && k === "accrued_cents" ? 137 : 0);
        d.affiliates = { accrued_cents: S("accrued_cents"), paid_cents: S("paid_cents"), pending_cents: S("pending_cents"), failed_cents: S("failed_cents"), rows }; }
      return { ...base, body: JSON.stringify(d) };
    } catch { return base; }
  }
  if (p === "/store/affiliates/config" && method === "GET") return patch((d) => ({ ...d, payout: { min_cents: s19.settings.payout_min_cents, max_per_payout_cents: s19.settings.max_per_payout_cents, hold_days: 30, day_min: 1, day_max: 28, weekdays: [1,2,3,4,5,6,7] } }));
  if (p === "/store/affiliates/apply" && method === "POST") { s19.log.push({ route: "apply", body: body() }); return r; }
  if (p === "/store/seller-dashboard" && method === "GET") {
    return patch((d) => {
      const mine = s19.payouts.filter((x) => x.seller_id === "sl_1");
      const avail = 7815;
      const st = connState();
      const next = s19.mode.stripeState === "ready" ? { date: "2026-12-15", reason: null } : { date: null, reason: s19.mode.stripeState === "none" ? "not_connected" : "payouts_disabled" };
      return { ...d, payout_pref: s19.seller.sl_1.pref, stripe: st, available_cents: avail, min_cents: s19.settings.payout_min_cents, next_payout: next,
        payouts: mine.map((x) => ({ id: x.id, amount: x.amount_cents / 100, amount_cents: x.amount_cents, currency_code: "usd", status: x.status, failure_reason: x.failure_reason || null, trigger: x.trigger, method: "stripe", created_at: x.created_at, paid_at: x.paid_at || null })) };
    });
  }
  return r;
}
