// F18 «Afiliados»: API simulada del panel del dueño (/admin/referrals*) y de la tienda (/store/affiliates*, /store/promoter*,
// /store/seller-dashboard, /store/referrals/track, carrito mínimo). Con ESTADO (lo que se guarda queda), sin servidores reales.
// Contrato: SPEC-F18-afiliados.md Parte S (lo escribe otro agente: aquí solo se SUPONE; ver INFORME-F18-frente.md → «Qué supuse»).
// Los cuerpos de las escrituras se leen de globalThis.__body (lo pone install() justo antes de responder).
// Las cifras se calculan de una lista de EVENTOS (visitas y compras con fecha y canal): lo que se ve por afiliado, por canal y en el
// panel de la promotora sale de la misma lista, así las sumas cuadran al centavo.
//   · s9.mode.legacy = true  → servidor sin F18: sin /settings, sin by_channel/channels, sin links_by_channel (degradación limpia).
//   · s9.mode.nodiscount = true → descuentos por enlace apagados (discount_pct = 0 en track, affiliate_discount_enabled=false).
//   · s9.mode.skewChannels = true → las filas por canal NO suman el total (para probar el aviso).
import { TODAY } from "./world.mjs";
const j = (b, s = 200) => ({ status: s, contentType: "application/json", body: JSON.stringify(b) });
const body = () => { try { return JSON.parse(globalThis.__body || "{}"); } catch { return {}; } };
const r2 = (v) => Math.round(v * 100) / 100;
const ORIGIN = process.env.MOCK_ORIGIN || "https://opticaelrancho.com";
const CHANNELS = ["facebook", "instagram", "tiktok", "youtube", "whatsapp", "x", "telegram", "email", "other"];
const iso = (d, h = 15) => `${d}T${String(h).padStart(2, "0")}:00:00Z`;
const shift = (d, n) => new Date(Date.parse(d + "T12:00:00Z") + n * 864e5).toISOString().slice(0, 10);

const P0 = () => ([
  { id: "sl_1", code: "AMA", name: "Amalia Torres", email: "amalia@mail.com", phone: "+1 713 555 0111", commission_pct: 8, customer_discount_pct: 10, active: true, status: "approved", kind: "promoter", has_password: true, payout_method: "zelle", created_at: iso("2026-10-02") },
  { id: "sl_2", code: "ROB", name: "Roberto Salas", email: "rob@mail.com", phone: null, commission_pct: 6, customer_discount_pct: 0, active: true, status: "approved", kind: "promoter", has_password: false, payout_method: "paypal", created_at: iso("2026-10-15") },
  { id: "sl_3", code: "IGLE", name: "Iglesia San Juan", email: "igle@mail.com", phone: null, commission_pct: 5, customer_discount_pct: 0, active: false, status: "approved", kind: "promoter", has_password: false, payout_method: null, created_at: iso("2026-09-20") },
  { id: "sl_4", code: "MARTA", name: "Marta Solís", email: "marta@mail.com", phone: "+1 713 555 0144", commission_pct: 0, customer_discount_pct: 0, active: false, status: "pending", kind: "promoter", has_password: true, payout_method: "zelle", signup_note: "Tengo 8 mil seguidores en Instagram y hago reseñas de lentes.", applied_at: iso("2026-12-05", 10), created_at: iso("2026-12-05", 10) },
  { id: "sl_5", code: "JUANP", name: "Juan Pérez", email: "juan@mail.com", phone: null, commission_pct: 0, customer_discount_pct: 0, active: false, status: "pending", kind: "promoter", has_password: true, payout_method: null, signup_note: "", applied_at: iso("2026-12-06", 9), created_at: iso("2026-12-06", 9) },
]);

// Eventos deterministas: (promotor, canal, de, a, cada N días, visitas/día, compra cada M días, total)
function events() {
  const ev = { visits: [], orders: [] };
  let n = 5000;
  const plan = [
    ["sl_1", "instagram", "2026-11-01", TODAY, 5, 3, 120],
    ["sl_1", "facebook", "2026-11-03", TODAY, 3, 7, 95.5],
    ["sl_1", "link", "2026-11-02", TODAY, 2, 0, 0],
    ["sl_2", "whatsapp", "2026-11-05", TODAY, 4, 5, 210],
    ["sl_2", "link", "2026-11-09", TODAY, 3, 0, 0],
    ["sl_3", "tiktok", "2026-10-01", "2026-10-20", 2, 0, 0],
  ];
  for (const [pid, ch, from, to, vpd, every, tot] of plan) {
    let i = 0;
    for (let d = from; d <= to; d = shift(d, 1), i += 1) {
      for (let k = 0; k < vpd; k += 1) ev.visits.push({ id: `v${n += 1}`, promoter_id: pid, channel: ch, date: d, visitor: `${pid}-${ch}-${d}-${k % 2}`, landing_path: "/", referrer_host: ch === "link" ? "" : `${ch}.com` });
      if (every && i % every === 2) ev.orders.push({ id: `o${n += 1}`, promoter_id: pid, channel: ch, date: d, display_id: 1000 + (n % 900), total: r2(tot + (i % 3) * 7.25), currency_code: "usd" });
    }
  }
  return ev;
}

export const s9 = {
  mode: { legacy: false, nodiscount: false, skewChannels: false },
  settings: process.env.MOCK_F18_DISCOUNT === "0" ? { signup_enabled: true, auto_approve: false, default_commission_pct: 10, default_discount_pct: 0, discount_enabled: false } : { signup_enabled: true, auto_approve: false, default_commission_pct: 5, default_discount_pct: 10, discount_enabled: true },
  promoters: P0(),
  ev: events(),
  passwords: { sl_1: "ClaveSegura2026" },
  fails: {},
  applications: [],
  carts: {},
  audit: [],
  seq: 10,
  resets: {},
};
export const resetS9 = () => { s9.promoters = P0(); s9.ev = events(); s9.passwords = { sl_1: "ClaveSegura2026" }; s9.fails = {}; s9.applications = []; s9.carts = {}; s9.seq = 10; s9.settings = { signup_enabled: true, auto_approve: false, default_commission_pct: 5, default_discount_pct: 10, discount_enabled: true }; s9.mode = { legacy: false, nodiscount: false, skewChannels: false };  if (process.env.MOCK_F18_DISCOUNT === "0") { s9.settings = { signup_enabled: true, auto_approve: false, default_commission_pct: 10, default_discount_pct: 0, discount_enabled: false }; s9.promoters.forEach((p) => { p.customer_discount_pct = 0; }); } };

const pOf = (id) => s9.promoters.find((p) => p.id === id);
const byCode = (c) => s9.promoters.find((p) => p.code.toUpperCase() === String(c || "").toUpperCase());
const linkOf = (p) => `${ORIGIN}/r/${p.code}`;
const linksOf = (p) => Object.fromEntries(CHANNELS.map((c) => [c, `${linkOf(p)}/${c}`]));
const inR = (d, from, to) => (!from || d >= from) && (!to || d <= to);
const paidOf = (pid) => (pid === "sl_1" ? 20 : 0);

function statsFor(p, from, to) {
  const V = s9.ev.visits.filter((x) => x.promoter_id === p.id && inR(x.date, from, to));
  const O = s9.ev.orders.filter((x) => x.promoter_id === p.id && inR(x.date, from, to));
  const chs = [...new Set([...V.map((x) => x.channel), ...O.map((x) => x.channel)])];
  const by_channel = chs.map((channel) => {
    const v = V.filter((x) => x.channel === channel), o = O.filter((x) => x.channel === channel);
    const uniq = new Set(v.map((x) => x.visitor)).size;
    const revenue = r2(o.reduce((a, x) => a + x.total, 0)), commission = r2(o.reduce((a, x) => a + r2(x.total * p.commission_pct / 100), 0));
    return { channel, visits: v.length, unique_visitors: uniq, orders: o.length, revenue, commission, conversion_pct: uniq ? Math.round(o.length / uniq * 1000) / 10 : 0 };
  }).sort((a, b) => b.revenue - a.revenue);
  const sum = (k) => r2(by_channel.reduce((a, x) => a + x[k], 0));
  const uniqAll = new Set(V.map((x) => x.visitor)).size;
  const commission = sum("commission");
  const allCommission = r2(s9.ev.orders.filter((x) => x.promoter_id === p.id).reduce((a, x) => a + r2(x.total * p.commission_pct / 100), 0));
  return { id: p.id, code: p.code, name: p.name, status: p.status, visits: V.length, unique_visitors: uniqAll, orders: O.length, revenue: sum("revenue"), conversion_rate: uniqAll ? Math.round(O.length / uniqAll * 1000) / 10 : 0, commission, commission_paid: paidOf(p.id), commission_pending: r2(allCommission - paidOf(p.id)), commission_all_time: allCommission, profit: 0, by_channel, V, O };
}

const adminView = (p) => ({ ...p, referral_url: linkOf(p), short_url: linkOf(p), links_by_channel: s9.mode.legacy ? undefined : linksOf(p), social_links: {}, payout_account_masked: p.payout_method ? { method: p.payout_method, last4: "••12" } : null, photo_url: null, address: null, social: null, attribution_days: 30 });

function adminStats(q) {
  const from = q.from || "2026-11-01", to = q.to || TODAY;
  const list = s9.promoters.filter((p) => p.status === "approved").map((p) => statsFor(p, from, to));
  const S = (k) => r2(list.reduce((a, x) => a + x[k], 0));
  const chMap = new Map();
  for (const s of list) for (const c of s.by_channel) { const m = chMap.get(c.channel) || { channel: c.channel, visits: 0, unique_visitors: 0, orders: 0, revenue: 0, commission: 0 }; for (const k of ["visits", "unique_visitors", "orders", "revenue", "commission"]) m[k] = r2(m[k] + c[k]); chMap.set(c.channel, m); }
  const channels = [...chMap.values()].map((c) => ({ ...c, conversion_pct: c.unique_visitors ? Math.round(c.orders / c.unique_visitors * 1000) / 10 : 0 })).sort((a, b) => b.revenue - a.revenue);
  if (s9.mode.skewChannels && channels[0]) channels[0].revenue = r2(channels[0].revenue + 1.37);
  const totals = { active: s9.promoters.filter((p) => p.active && p.status === "approved").length, visits: S("visits"), unique_visitors: S("unique_visitors"), orders: S("orders"), conversion_rate: S("unique_visitors") ? Math.round(S("orders") / S("unique_visitors") * 1000) / 10 : 0, revenue: S("revenue"), commission: S("commission"), commission_paid: S("commission_paid"), commission_pending: S("commission_pending") };
  const strip = ({ V, O, by_channel, ...r }) => (s9.mode.legacy ? r : { ...r, by_channel });
  return { from, to, promoters: list.map(strip), totals, ...(s9.mode.legacy ? {} : { channels }), access: { profit: true } };
}

const settingsOut = () => ({ settings: { ...s9.settings }, signup_url: `${ORIGIN}/afiliados` });
const publicPct = (p) => (s9.mode.nodiscount || !s9.settings.discount_enabled ? 0 : Number(p.customer_discount_pct) || 0);

export const hooks = [
  // ── Panel del dueño ──
  (m, p, q) => {
    if (!p.startsWith("/admin/referrals")) return null;
    const rest = p.slice("/admin/referrals".length);
    if (rest === "" && m === "GET") return j({ promoters: s9.promoters.map(adminView), capabilities: { can_manage: true, can_view_payout_secret: true, can_pay: true, can_payout: true }, storefront_origins: [ORIGIN], default_commission_pct: s9.settings.default_commission_pct, ...(s9.mode.legacy ? {} : { affiliate_discount_enabled: s9.settings.discount_enabled && !s9.mode.nodiscount }) });
    if (rest === "" && m === "POST") {
      const b = body();
      if (!String(b.name || "").trim()) return j({ message: "name" }, 400);
      s9.seq += 1;
      let code = String(b.code || "").toUpperCase().replace(/[^A-Z0-9]/g, "") || String(b.name).toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 5) + s9.seq;
      if (byCode(code)) return j({ message: "code_taken" }, 409);
      const np = { id: `sl_${s9.seq}`, code, name: String(b.name).trim(), email: b.email || null, phone: b.phone || null, commission_pct: b.commission_pct ?? s9.settings.default_commission_pct, customer_discount_pct: b.customer_discount_pct ?? (s9.settings.discount_enabled ? s9.settings.default_discount_pct : 0), active: true, status: "approved", kind: "promoter", has_password: false, payout_method: null, created_at: iso(TODAY) };
      s9.promoters.push(np); s9.audit.push({ action: "referral.create", id: np.id });
      return j({ promoter: adminView(np) });
    }
    if (rest === "/settings") {
      if (s9.mode.legacy) return j({ message: "Not found" }, 404);
      if (m === "GET") return j(settingsOut());
      if (m === "PATCH") {
        const b = body();
        const map = { affiliate_signup_enabled: "signup_enabled", affiliate_auto_approve: "auto_approve", affiliate_default_commission_pct: "default_commission_pct", default_commission_pct: "default_commission_pct", affiliate_default_discount_pct: "default_discount_pct" };
        for (const [k, v] of Object.entries(b)) { const key = map[k] || k; if (key in s9.settings) s9.settings[key] = v; }
        s9.audit.push({ action: "referral.settings", body: b });
        return j(settingsOut());
      }
    }
    if (rest === "/stats" && m === "GET") return j(adminStats(q));
    let mm = rest.match(/^\/([^/]+)\/(approve|reject)$/);
    if (mm && m === "POST") {
      const pr = pOf(mm[1]); if (!pr) return j({ message: "Not found" }, 404);
      if (pr.status !== "pending") return j({ message: "not_pending" }, 409);
      const b = body();
      if (mm[2] === "approve") { pr.status = "approved"; pr.active = true; if (b.commission_pct != null) pr.commission_pct = Number(b.commission_pct); if (b.customer_discount_pct != null) pr.customer_discount_pct = Number(b.customer_discount_pct); } else { pr.status = "rejected"; pr.active = false; }
      s9.audit.push({ action: `referral.${mm[2]}`, id: pr.id, body: b });
      return j({ promoter: adminView(pr) });
    }
    mm = rest.match(/^\/([^/]+)\/activity$/);
    if (mm && m === "GET") {
      const pr = pOf(mm[1]); if (!pr) return j({ message: "Not found" }, 404);
      const st = statsFor(pr, q.from || "2026-11-01", q.to || TODAY);
      return j({ visits: st.V.slice(-40).reverse().map((v) => ({ id: v.id, visited_at: iso(v.date), source: v.channel, landing_path: v.landing_path, referrer_host: v.referrer_host, converted_order_id: null })), orders: st.O.map((o) => ({ id: o.id, display_id: o.display_id, created_at: iso(o.date), total: o.total, commission: r2(o.total * pr.commission_pct / 100), source: o.channel, currency_code: "usd", status: "completed" })), balance: { earned: st.commission_all_time, paid: st.commission_paid, pending: st.commission_pending }, payouts: [] });
    }
    mm = rest.match(/^\/([^/]+)\/payouts$/);
    if (mm && m === "GET") return j({ payouts: [] });
    mm = rest.match(/^\/([^/]+)$/);
    if (mm && mm[1] !== "stats" && mm[1] !== "settings") {
      const pr = pOf(mm[1]); if (!pr) return j({ message: "Not found" }, 404);
      if (m === "GET") return j({ promoter: adminView(pr) });
      if (m === "PATCH") { const b = body(); for (const k of ["name", "email", "phone", "commission_pct", "customer_discount_pct", "active"]) if (k in b) pr[k] = b[k]; s9.audit.push({ action: "referral.update", id: pr.id }); return j({ promoter: adminView(pr) }); }
      if (m === "DELETE") { s9.promoters = s9.promoters.filter((x) => x.id !== pr.id); return j({ ok: true }); }
    }
    return null;
  },
  // ── Tienda ──
  (m, p, q) => {
    if (p === "/store/affiliates/config" && m === "GET") return j({ signup_enabled: s9.settings.signup_enabled, payout_methods: ["zelle", "paypal", "venmo", "cashapp", "bank_transfer", "other"], channels: CHANNELS });
    if (p === "/store/affiliates/apply" && m === "POST") {
      const b = body();
      if (b.website) return j({ ok: true, status: "received" }); // trampa: respuesta igual, nada se guarda
      if (!s9.settings.signup_enabled) return j({ message: "closed" }, 403);
      if (!String(b.name || "").trim() || !/@/.test(String(b.email || "")) || String(b.password || "").length < 10) return j({ message: "invalid" }, 400);
      s9.applications.push({ ...b, password: undefined, has_password: true });
      if (!s9.promoters.some((x) => x.email === b.email)) {
        s9.seq += 1;
        const np = { id: `sl_${s9.seq}`, code: String(b.name).toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 5) + s9.seq, name: b.name, email: b.email, phone: b.phone || null, commission_pct: s9.settings.default_commission_pct, customer_discount_pct: s9.settings.default_discount_pct, active: s9.settings.auto_approve, status: s9.settings.auto_approve ? "approved" : "pending", kind: "promoter", has_password: true, payout_method: b.payout?.method || null, signup_note: b.note || "", applied_at: iso(TODAY), created_at: iso(TODAY) };
        s9.promoters.push(np); s9.passwords[np.id] = b.password;
      }
      return j({ ok: true, status: "received" });
    }
    if (p === "/store/affiliates/login" && m === "POST") {
      const b = body(); const pr = s9.promoters.find((x) => x.email === String(b.email || "").toLowerCase().trim() || x.email === b.email);
      const key = String(b.email || "").toLowerCase();
      if ((s9.fails[key] || 0) >= 5) return j({ message: "locked", reason: "locked" }, 429);
      if (!pr || s9.passwords[pr.id] !== b.password) { s9.fails[key] = (s9.fails[key] || 0) + 1; return j({ message: "invalid", reason: "invalid" }, 401); }
      if (pr.status === "pending") return j({ message: "pending", reason: "pending" }, 403);
      if (!pr.active || pr.status !== "approved") return j({ message: "inactive", reason: "inactive" }, 403);
      s9.fails[key] = 0;
      return j({ token: `tok_${pr.id}`, name: pr.name });
    }
    if (p === "/store/affiliates/password/forgot" && m === "POST") { const b = body(); const pr = s9.promoters.find((x) => x.email === b.email); if (pr) s9.resets[`rst_${pr.id}`] = pr.id; return j({ ok: true }); }
    if (p === "/store/affiliates/password/reset" && m === "POST") {
      const b = body(); const id = s9.resets[b.token];
      if (!id || String(b.password || "").length < 10) return j({ message: "invalid" }, 400);
      s9.passwords[id] = b.password; pOf(id).has_password = true; delete s9.resets[b.token]; return j({ ok: true });
    }
    if (p === "/store/promoter/password" && m === "POST") {
      const id = String(q.token || "").replace(/^tok_/, ""); const pr = pOf(id); if (!pr) return j({ message: "unauthorized" }, 401);
      const b = body();
      if (pr.has_password && s9.passwords[id] !== b.current) return j({ message: "invalid", reason: "invalid" }, 403);
      if (String(b.password || "").length < 10) return j({ message: "weak" }, 400);
      s9.passwords[id] = b.password; pr.has_password = true; return j({ ok: true });
    }
    if (p === "/store/seller-dashboard" && m === "GET") {
      const id = String(q.token || "").replace(/^tok_/, ""); const pr = pOf(id);
      if (!pr || pr.status !== "approved") return j({ message: "unauthorized" }, 401);
      const from = q.from || "2026-11-01", to = q.to || TODAY; const st = statsFor(pr, from, to);
      const out = { seller: { id: pr.id, code: pr.code, name: pr.name, kind: "promoter", email: pr.email, phone: pr.phone, photo_url: null, referral_url: linkOf(pr), short_url: linkOf(pr), commission_pct: pr.commission_pct, customer_discount_pct: publicPct(pr), has_password: pr.has_password, allow_self_edit: true, attribution_days: 30 },
        link: linkOf(pr), period: { from, to }, totals: { visits: st.visits, unique_visitors: st.unique_visitors, orders: st.orders, conversion_rate: st.conversion_rate, revenue: st.revenue, commission: st.commission, currency_code: "usd" },
        balance: { earned: st.commission_all_time, paid: st.commission_paid, pending: st.commission_pending }, payouts: [], has_password: pr.has_password, customer_discount_pct: publicPct(pr),
        orders: st.O.slice().reverse().map((o) => ({ display_id: o.display_id, created_at: iso(o.date), total: o.total, commission: r2(o.total * pr.commission_pct / 100), currency_code: "usd", ...(s9.mode.legacy ? { source: o.channel } : { date: o.date, channel: o.channel }) })) };
      if (!s9.mode.legacy) { out.links_by_channel = linksOf(pr); out.by_channel = st.by_channel; }
      return j(out);
    }
    if (p === "/store/referrals/track" && m === "POST") {
      const b = body(); const pr = byCode(b.code);
      if (!pr || !pr.active || pr.status !== "approved") return j({ message: "unknown" }, 404);
      const ch = CHANNELS.includes(b.src) ? b.src : "link";
      s9.ev.visits.push({ id: `v${(s9.seq += 1)}`, promoter_id: pr.id, channel: ch, date: TODAY, visitor: b.session_key || "x", landing_path: b.path || "/", referrer_host: b.referrer_host || "" });
      return j({ ok: true, seller: { code: pr.code, name: pr.name, photo_url: null, attribution_days: 30, ...(s9.mode.legacy ? {} : { customer_discount_pct: publicPct(pr) }) }, ...(s9.mode.legacy ? {} : { discount_pct: publicPct(pr) }) });
    }
    if (p === "/store/affiliates/discount" && m === "POST") {
      const b = body(); const c = s9.carts[b.cart_id]; if (!c) return j({ message: "cart" }, 404);
      const pr = byCode(c.metadata?.seller_code); const pct = pr ? publicPct(pr) : 0;
      c.discount_total = r2((c.subtotal || 0) * pct / 100); s9.audit.push({ action: "discount", cart: c.id, pct });
      return j({ applied: pct > 0, discount_pct: pct, discount_total: c.discount_total });
    }
    return null;
  },
];
