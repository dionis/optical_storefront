// F6 «Venta y pedidos»: API simulada del punto de venta para el guion de venta completo (f6-venta.mjs).
//   · GET  /admin/pos/customers?q=            búsqueda de pacientes (la usan el buscador y el aviso de duplicado)
//   · GET  /admin/pos/customers/:id           ficha del paciente elegido
//   · GET  /admin/pos/products?store&q        buscador de monturas del catálogo
//   · GET  /admin/pos/lens-matrix             404 → el POS usa su lista incluida (misma ruta antes y después)
//   · POST /admin/pos/quote                   cotización DETERMINISTA a partir del cuerpo (el servidor real es la única verdad)
//   · POST /admin/pos/sales                   alta de la venta (devuelve el número y los totales de la cotización)
// Todo es determinista: la comparación «antes / después» del refactor depende de que la misma petición dé siempre la misma respuesta.
import { orderBoard } from "./mockf1.mjs";
import { SALES } from "./world.mjs";
const j = (b, s = 200) => ({ status: s, contentType: "application/json", body: JSON.stringify(b) });
const body = () => { try { return JSON.parse(globalThis.__body || "{}"); } catch { return {}; } };
export const f6 = { sales: 0, quotes: 0 };

const KNOWN = { id: "cus_ana", first_name: "Ana", last_name: "Pérez", email: "ana@example.com", phone: "+1 (305) 555-0123", birth_date: "1980-05-02" };
const V = (id, color, sku, image) => ({ id, title: color, sku, barcode: sku ? `0${sku}` : null, image, color, price: null });
export const PRODUCTS = [
  { product_id: "prod_dc252", title: "DC252", thumbnail: null, price: 50.97, variants: [V("var_1", "Negro/Dorado", "DC252-BK", null), V("var_2", "Carey", "DC252-TT", null)], matched_variant_ids: [], brand: "Di Caprio", model: "DC252", images: [], specs: { shape: "square", rim: "full", material: "metal", gender: "men", age_group: "adult", eye: 51, bridge: 18, temple: 145, lens_height: 38 } },
  { product_id: "prod_gr829", title: "GR 829", thumbnail: null, price: 75, variants: [V("var_4", "Azul", "GR829-BL", null)], matched_variant_ids: [], brand: "Grande", model: "GR 829", images: [], specs: null },
];
const FRAME_LIST = { var_1: 50.97, var_2: 50.97, var_4: 75 };
const LENS_BASE = { sv: 60, bifocal: 130, prog: 220 };
const MATERIAL = { cr39: 0, poly: 25, hi167: 80 };
const PHOTO_PRICE = 85; const AR_PRICE = 60;
const r2 = (n) => Math.round(n * 100) / 100;

/** Cotización con la misma FORMA que /admin/pos/quote (lib/pos-data.ts); lo que importa es que sea determinista. */
export function mockQuote(b) {
  const pct = Number(b.discount_pct) || 0;
  const lines = (b.lines || []).map((l) => {
    const sel = l.selection || {};
    const own = l.kind === "own_frame"; const store = l.kind === "store_frame";
    if (!own && sel.design_code !== "frame-only" && !sel.material_code) throw Object.assign(new Error("bad_lens"), { reason: "bad_lens" });
    const frameList = own ? 0 : store ? Number(l.store_frame?.price) || 0 : FRAME_LIST[l.variant_id] ?? 50;
    const lensList = sel.design_code === "frame-only" ? 0 : (LENS_BASE[sel.design_code] ?? 100) + (MATERIAL[sel.material_code] ?? 0) + (sel.photo_code ? PHOTO_PRICE : 0) + (sel.ar_code ? AR_PRICE : 0);
    const frame = r2(frameList * (1 - pct / 100)); const lenses = r2(lensList * (1 - pct / 100));
    const tax_amount = !own && sel.design_code === "frame-only" ? r2(frame * 0.07) : 0;
    return { kind: l.kind, variant_id: l.variant_id, product_id: null, title: own ? l.description || "" : store ? l.store_frame?.brand || "Montura de tienda" : "DC252", variant_title: null, sku: null, selection: sel, description: l.description, lens_category: sel.design_code === "frame-only" ? null : sel.design_code, eye_size: 51, list: r2(frameList + lensList), frame, lenses, tax_amount, tax_rate: tax_amount ? 0.07 : 0, unit_price: r2(frame + lenses + tax_amount), frame_source: own ? "own_frame" : store ? "store_free" : "store_exact", below_minimum: false };
  });
  const list_cents = lines.reduce((s, l) => s + Math.round(l.list * 100), 0);
  const tax_cents = lines.reduce((s, l) => s + Math.round(l.tax_amount * 100), 0);
  const total_cents = lines.reduce((s, l) => s + Math.round(l.unit_price * 100), 0);
  return { quote: { lines, discount_pct: pct, list_cents, discount_cents: list_cents - (total_cents - tax_cents), tax_cents, total: total_cents / 100, total_cents, below_minimum: false }, optical_change: null, limit_pct: 15, needs_approval: pct > 15, rx_check: b.prescription ? { fulfillable: true, warnings: [] } : null };
}

export const hooks = [
  (m, p, q) => {
    if (!p.startsWith("/admin/pos/")) return null;
    if (p === "/admin/pos/lens-matrix") return j({ message: "not_found" }, 404);
    if (m === "GET" && /^\/admin\/pos\/customers\/[^/]+$/.test(p)) return j({ ...KNOWN, sales: [{ id: "s1" }], history: [], last_prescription: null, purchase_summary: { purchases: 2, tier: "returning", total: 340, last_at: "2026-10-01T12:00:00Z" } });
    if (m === "GET" && p === "/admin/pos/customers") {
      const term = String(q.q || "").toLowerCase(); const digits = term.replace(/\D/g, "");
      const hit = (digits.length >= 7 && KNOWN.phone.replace(/\D/g, "").endsWith(digits.slice(-10))) || term === KNOWN.email || /ana/.test(term);
      return j({ customers: hit ? [KNOWN] : [] });
    }
    if (m === "GET" && p === "/admin/pos/products") { const term = String(q.q || "").toLowerCase(); return j({ products: PRODUCTS.filter((x) => !term || x.title.toLowerCase().includes(term) || (x.brand || "").toLowerCase().includes(term)) }); }
    if (m === "POST" && p === "/admin/pos/quote") {
      f6.quotes += 1;
      try { return j(mockQuote(body())); } catch (e) { return j({ reason: e.reason || "generic", message: e.message }, 422); }
    }
    if (m === "POST" && p === "/admin/pos/discount-approvals") return j({ approval: { id: "appr_1", status: "pending" }, notified: 1 });
    if (m === "GET" && p === "/admin/pos/discount-approvals/appr_1") return j({ approval: { id: "appr_1", status: "pending" } });
    if (m === "POST" && p === "/admin/pos/sales") {
      const b = body(); const qt = mockQuote(b); f6.sales += 1;
      const pays = (b.payments || []); const paid = r2(pays.filter((x) => x.method_code !== "insurance").reduce((s, x) => s + Number(x.amount || 0), 0)); const ins = r2(pays.filter((x) => x.method_code === "insurance").reduce((s, x) => s + Number(x.amount || 0), 0));
      const total = qt.quote.total;
      return j({ sale: { id: `sale_new_${f6.sales}`, number: `Op1-0009${f6.sales}`, total, paid, insurance: ins, balance: r2(total - paid - ins), tray: `Op1-3${f6.sales}`, rx_number: b.prescriptions?.new ? `RX-004${f6.sales}` : null, promised_on: "2026-12-12", sold_on: b.sold_on?.date || null, delivered_at: null, missing: [], rx_pending: Boolean(b.rx_pending), optical_change: null, frame_photo_failed: false } });
    }
    return null;
  },
];

// ── Pedidos, Solicitudes sin conexión y Pacientes con la FORMA real de la API (F6): sin esto el detalle no tenía de dónde leer. ──
const NEXT = { confirmed: ["in_lab"], in_lab: ["shipped"], shipped: ["in_transit"], in_transit: ["delivered"], delivered: [] };
const ORDER_FLOW = ["confirmed", "in_lab", "shipped", "in_transit", "delivered"];
const OFF = [
  { id: "or1", name: "Yamila Cruz", phone: "(305) 555-0172", email: "yamila@example.com", status: "new", shown_total: 285, created_at: "2026-12-05T14:00:00Z", client_created_at: "2026-12-05T13:40:00Z", note: "Prefiere que la llamen por la tarde.", items: [{ title: "Flexure FX102", color: "Negro", lens_summary: "Progresivo 1.67", qty: 1, shown_price: 285 }] },
  { id: "or2", name: "Luis Ortega", phone: "(305) 555-0199", email: null, status: "contacted", shown_total: 120, created_at: "2026-12-04T10:00:00Z", client_created_at: "2026-12-04T09:50:00Z", note: null, items: [{ title: "DC252", color: "Carey", lens_summary: "Monofocal", qty: 2, shown_price: 60 }] },
];
export const f6lists = { offStatus: Object.fromEntries(OFF.map((o) => [o.id, o.status])) };
const offRows = () => OFF.map((o) => ({ ...o, status: f6lists.offStatus[o.id] }));
hooks.push((m, p, q) => {
  if (m === "GET" && p === "/admin/order-board" && q.view !== "stages") {
    const r = orderBoard(q);
    const orders = r.orders.map((o, i) => {
      const sale = SALES.find((x) => x.order_id === o.id) || {};
      const upto = Math.max(0, ORDER_FLOW.indexOf(o.stage));
      return { ...o, display_id: 100 + i, currency_code: "usd", customer: { name: sale.customer || "", email: sale.customer ? sale.customer.toLowerCase().replace(/\W+/g, ".") + "@example.com" : "", phone: sale.customer_phone || "" },
        items: [{ id: o.id + "_i", title: sale.items || "Montura", quantity: 1, total: o.total, has_prescription: i % 2 === 0, prescription_id: null }], item_total: o.total, shipping_total: 0, tax_total: 0, shipping_address: null, shipping_method: null,
        seller_code: sale.seller_code || null, has_prescription: i % 2 === 0, has_tryon: false, owner_note: null, next_stages: NEXT[o.stage] || [],
        stage_history: ORDER_FLOW.slice(0, upto + 1).map((st, k) => ({ stage: st, at: new Date(Date.parse(o.created_at) + k * 864e5).toISOString() })) };
    });
    return j({ ...r, orders });
  }
  if (m === "GET" && p === "/admin/offline-requests") { const all = offRows(); const rows = q.status ? all.filter((x) => x.status === q.status) : all; const counts = {}; for (const x of all) counts[x.status] = (counts[x.status] || 0) + 1; return j({ requests: rows, count: rows.length, counts, limit: Number(q.limit) || 20, offset: 0 }); }
  const od = /^\/admin\/offline-requests\/([^/]+)(\/status)?$/.exec(p);
  if (od) {
    const row = offRows().find((x) => x.id === od[1]); if (!row) return j({ message: "not_found" }, 404);
    if (m === "GET" && !od[2]) return j({ request: row });
    if (m === "POST" && od[2]) { f6lists.offStatus[row.id] = body().status; return j({ request: { ...row, status: body().status }, changed: true }); }
  }
  if (m === "GET" && p === "/admin/patients") {
    const list = SALES.slice(-30).map((s, i) => { const k = 1 + (i % 3); const tot = Math.round(s.total * k * 100); return { id: "pt" + i, first_name: (s.customer || "").split(" ")[0], last_name: (s.customer || "").split(" ").slice(1).join(" "), email: null, phone: s.customer_phone, purchases: k, total_cents: tot, avg_cents: Math.round(tot / k), last_at: s.sold_at, tier: i % 5 === 0 ? "vip" : i % 2 ? "returning" : "new", lapsed: false, exam: null }; });
    return j({ patients: list, truncated: false });
  }
  const pd = /^\/admin\/patients\/(pt\d+)$/.exec(p);
  if (m === "GET" && pd) {
    const i = Number(pd[1].slice(2)); const s = SALES.slice(-30)[i]; if (!s) return j({ message: "not_found" }, 404);
    const k = 1 + (i % 3); const tot = Math.round(s.total * k * 100);
    return j({ customer: { id: pd[1], first_name: s.customer.split(" ")[0], last_name: s.customer.split(" ").slice(1).join(" "), email: null, phone: s.customer_phone, birth_date: null, address: null, has_account: false, since: "2026-02-01T12:00:00Z" },
      summary: { purchases: k, total_cents: tot, avg_cents: Math.round(tot / k), last_at: s.sold_at, months_since_last: 0, voided: 0, tier: "returning", lapsed: false, main_store: s.establishment_id, stores: [{ channel: "pos", establishment_id: s.establishment_id, purchases: k, total_cents: tot }] },
      purchases: [{ order_id: s.order_id, sale_id: s.sale_id, sale_number: s.number, sold_at: s.sold_at, channel: s.channel, establishment_id: s.establishment_id, status: "completed", total_cents: Math.round(s.total * 100), discount_cents: 0, has_prescription: true, lines: [{ category: "frame", brand: s.frame_brand, title: s.frame_model, lens: null }] }],
      history: [{ id: "rx1", kind: "new", rx_date: "2026-10-01", created_at: "2026-10-01T12:00:00Z", rx_number: "RX-1001", od: { sph: -1.25, cyl: -0.5, axis: 90, add: null }, os: { sph: -1, cyl: null, axis: null, add: null }, pd: 63, change: null, clinical: null }],
      exam: { due_on: "2027-10-01", overdue: false } });
  }
  return null;
});
