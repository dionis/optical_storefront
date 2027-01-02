// F27 «Editar pedido»: API simulada con la FORMA del servidor (lib/sale-lines-correction*.ts, apps/backend). Inerte salvo `s27.on = true`.
// Una venta con montura de la tienda fuera de catálogo (Ray-Ban: precio 180.00, costo 70.00) y lentes de visión sencilla (50.00).
// Los precios de lentes son inventados: lo que se prueba es la forma, no la lista. Va antes de routes25 en mockf1.
const j = (b, s = 200) => ({ status: s, contentType: "application/json", body: JSON.stringify(b) });
const body = () => { try { return JSON.parse(globalThis.__body || "{}"); } catch { return {}; } };
const c = (v) => Math.round(v * 100);
const WARR = { w_frame: { name: { es: "Garantía de montura", en: "Frame warranty" }, months: 12, price: 30 } };

const fresh = () => ({
  stage: "confirmed", needsApproval: false, quoteChanged: 0, sees: true, canEdit: true,
  line: { id: "li_27", kind: "store_frame", variant_id: null, specs: { brand: "Ray-Ban", model: "RB2140", color: "Negro", eye_size: 50, bridge: 22, temple: 150 }, price: 180, cost: 7000,
    selection: { design_code: "sv", material_code: "cr39", photo_code: null, ar_code: null, finish: "stock" }, warranties: [] },
  paid: 150, corrections: [], previews: [], posts: [], updates: [], payfix: [],
});
export const s27 = { on: false, ...fresh() };
export const reset27 = (on = true) => Object.assign(s27, fresh(), { on });

const lensPrice = (s) => (s.design_code === "frame-only" ? 0 : (s.design_code === "sv" ? 50 : 120) + (s.ar_code ? 40 : 0) + (s.photo_code ? 30 : 0));
const lensCost = (s) => (s.design_code === "frame-only" ? 0 : (s.design_code === "sv" ? 1500 : 4000) + (s.ar_code ? 800 : 0) + (s.photo_code ? 600 : 0));
const title = (l) => (l.kind === "frame" ? "DC252" : `${l.specs.brand} ${l.specs.model}`);
const warr = (l) => l.warranties.reduce((s, id) => s + c(WARR[id]?.price || 0), 0);
const frameCents = (l) => (l.kind === "own_frame" ? 0 : c(l.price));
const lineTotal = (l) => frameCents(l) + c(lensPrice(l.selection)) + warr(l);
const view = (l, changed) => ({
  line_item_id: l.id, changed, kind: l.kind, variant_id: l.variant_id, title: title(l), ...(l.kind === "store_frame" ? { frame_list: l.price } : {}), variant_title: l.kind === "frame" ? "Carey" : null, description: null,
  ...l.selection, frame: frameCents(l) / 100, lenses: lensPrice(l.selection), list: lineTotal(l) / 100, tax: 0, total: lineTotal(l) / 100,
  warranties: l.warranties.map((id) => ({ id, name: WARR[id].name, months: WARR[id].months, price: WARR[id].price, included: false, expires_on: "2027-12-20" })),
});
const totals = (l) => ({ list: lineTotal(l) / 100, discount: 0, tax: 0, warranty: warr(l) / 100, total: lineTotal(l) / 100, total_cents: lineTotal(l), paid: s27.paid, insurance: 0, balance: (lineTotal(l) - c(s27.paid)) / 100 });
const figures = (l) => {
  const net = lineTotal(l), cogs = (l.kind === "store_frame" ? l.cost : l.kind === "frame" ? 4500 : 0) + lensCost(l.selection);
  return { net_cents: net, cogs_cents: cogs, gross_profit_cents: net - cogs, margin_pct: net ? Math.round(((net - cogs) * 10000) / net) / 100 : null, seller_commission_cents: 0, percent_rules_cents: 0, payment_fee_cents: 0 };
};
/** Como el servidor: lo que no se manda se queda como estaba. */
function applyLine(sold, raw = {}) {
  const next = { ...sold, specs: { ...sold.specs } };
  if (raw.kind) next.kind = raw.kind;
  if (raw.variant_id !== undefined) next.variant_id = raw.variant_id;
  if (raw.selection) next.selection = raw.selection;
  if (raw.warranty_ids) next.warranties = raw.warranty_ids;
  Object.assign(next.specs, raw.own_frame || {}, raw.store_frame || {});
  if (raw.store_frame?.price !== undefined) next.price = raw.store_frame.price;
  if (raw.store_frame?.cost !== undefined) next.cost = c(raw.store_frame.cost);
  if (raw.frame_price_cents !== undefined) next.price = raw.frame_price_cents / 100;
  if (raw.frame_cost_cents !== undefined) next.cost = raw.frame_cost_cents;
  return next;
}
const changesOf = (a, b) => {
  const out = [];
  if (title(a) !== title(b)) out.push({ es: `Montura: ${title(a)} → ${title(b)}`, en: `Frame: ${title(a)} → ${title(b)}` });
  if (a.selection.design_code !== b.selection.design_code) out.push({ es: `Lentes: ${a.selection.design_code} → ${b.selection.design_code}`, en: `Lenses: ${a.selection.design_code} → ${b.selection.design_code}` });
  if (a.selection.ar_code !== b.selection.ar_code) out.push({ es: `Antirreflejo: ${a.selection.ar_code ?? "ninguno"} → ${b.selection.ar_code ?? "ninguno"}`, en: `Anti-reflective: ${a.selection.ar_code ?? "none"} → ${b.selection.ar_code ?? "none"}` });
  if (a.cost !== b.cost) out.push({ es: `Costo de la montura: $${(a.cost / 100).toFixed(2)} → $${(b.cost / 100).toFixed(2)}`, en: `Frame cost: $${(a.cost / 100).toFixed(2)} → $${(b.cost / 100).toFixed(2)}` });
  if (lineTotal(a) !== lineTotal(b)) out.push({ es: `Precio de la línea: $${(lineTotal(a) / 100).toFixed(2)} → $${(lineTotal(b) / 100).toFixed(2)}`, en: `Line price: $${(lineTotal(a) / 100).toFixed(2)} → $${(lineTotal(b) / 100).toFixed(2)}` });
  return out;
};
function plan(b) {
  const sold = s27.line;
  const next = applyLine(sold, (b.lines || []).find((l) => l.line_item_id === sold.id));
  const changed = JSON.stringify(next) !== JSON.stringify(sold);
  const repriced = lineTotal(next) !== lineTotal(sold) || JSON.stringify(next.selection) !== JSON.stringify(sold.selection) || next.kind !== sold.kind;
  const notices = [];
  const bal = lineTotal(next) - c(s27.paid);
  if (bal < 0) notices.push("customer_credit"); else if (lineTotal(next) > lineTotal(sold)) notices.push("balance_due");
  if (s27.stage === "in_lab" && repriced) notices.push("reprint_lab");
  if (next.kind === "store_frame" && next.cost > c(next.price)) notices.push("below_cost");
  if (next.kind === "store_frame" && next.price === 0) notices.push("zero_price");
  return { sold, next, changed, repriced, notices };
}

export function detail27() {
  const t = totals(s27.line);
  return {
    sale: { id: "sale_f27", number: "Op1-000527", establishment_id: "est_01", terminal_id: "term_01", status: "completed", total: t.total, paid: s27.paid, insurance: 0, balance: t.balance, customer: "Rosa Díaz", customer_id: null, discount_pct: 0,
      created_at: "2026-12-20T15:30:00Z", delivered_at: s27.stage === "delivered" ? "2026-12-22T15:30:00Z" : null, promised_on: "2026-12-28", delivery: "pickup", seller_code: "AMA", order_id: null,
      payments: [{ id: "pay_1", kind: "deposit", method_code: "cash", amount: s27.paid, created_at: "2026-12-20T15:30:00Z", details: {} }], missing: [], rx_pending: false },
    permissions: { can_edit: s27.canEdit, can_view_rx: true },
    corrections: s27.corrections,
    lines: [{ line_item_id: s27.line.id, ...(s27.line.kind === "store_frame" ? { frame_price_cents: c(s27.line.price) } : {}), warranties: [] }],
    ...(s27.sees ? { store_frame_cost: { cost_cents: s27.line.cost, can_edit: s27.canEdit } } : {}),
  };
}
export function document27(kind = "receipt") {
  const l = s27.line, t = totals(l), lens = l.selection.design_code !== "frame-only";
  const line = {
    line_item_id: l.id, kind: l.kind === "own_frame" ? "own_frame" : "catalog", title: title(l), variant_title: null, sku: null, quantity: 1, list: lineTotal(l) / 100, unit_price: lineTotal(l) / 100, frame_price: frameCents(l) / 100, lens_price: lensPrice(l.selection),
    image_url: null, prescription_id: null, handling: "supplied", frame: { ...l.specs, off_catalog: l.kind === "store_frame" }, ...(l.kind === "own_frame" ? { own_frame: l.specs } : {}),
    lens: lens ? { design: { es: "Visión sencilla", en: "Single vision" }, material: { es: "CR-39", en: "CR-39" }, photo: null, ar: l.selection.ar_code ? { es: "Antirreflejo", en: "Anti-reflective" } : null, category: "sv" } : null,
    tax_amount: 0, warranties: [],
  };
  return {
    kind, business: { name: "Óptica El Rancho" }, store: { code: "Op1", name: "Fry Family Clinic", address: "1200 Fry Rd, Houston TX", phone: "(713) 555-0101", hours: {}, color: "#1B7F4C", receipt_note: "" },
    terminal: { code: "T1", ticket_locale: "es", receipt_locale: "es", printer: null }, print: { reprint: true },
    sale: { number: "Op1-000527", created_at: "2026-12-20T15:30:00Z", updated_at: "2026-12-26T12:00:00Z", status: "completed", seller_code: "AMA", promised_on: "2026-12-28", delivery: "pickup", rx_use: "full" },
    customer: { name: "Rosa Díaz", phone: "(305) 555-0188", age: 47 }, lines: [line],
    payments: [{ kind: "deposit", method_code: "cash", method: { es: "Efectivo", en: "Cash" }, amount: s27.paid, created_at: "2026-12-20T15:30:00Z" }],
    totals: { list: t.total, discount: 0, discount_pct: 0, tax: 0, total: t.total, paid: s27.paid, insurance: 0, balance: t.balance },
    tracking_url: "https://opticaelrancho.com/track/Op1-000527", warranty_notes: [], warranty_offered: null, own_frame_notice: null,
    correction: s27.corrections.length ? { count: s27.corrections.length, last_at: s27.corrections.at(-1).at } : null,
    tickets: lens ? [{ line, rx: null, job_type: "uncuts", rx_use: "full", working_rx: null }] : [],
  };
}

export const hooks = [
  (m, path) => {
    if (!s27.on) return null;
    // Cualquier venta que se abra desde la lista es «la venta F27».
    const p = path.replace(/^\/admin\/pos\/sales\/[^/]+/, "/admin/pos/sales/sale_f27");
    if (m === "GET" && p === "/admin/pos/sales/sale_f27") return j(detail27());
    if (p === "/admin/pos/sales/sale_f27/documents") return j({ document: document27(body().kind) });
    if (m === "POST" && p === "/admin/pos/sales/sale_f27") { s27.updates.push(body()); return j({ sale: detail27().sale }); }
    if (p === "/admin/pos/sales/sale_f27/payments/correct") { const b = body(); s27.payfix.push(b); s27.paid = b.payments.reduce((s, x) => s + c(Number(x.amount)), 0) / 100; return j({ sale: detail27().sale }); }
    if (m === "POST" && p === "/admin/pos/sales/sale_f27/lines/preview") {
      const b = body(); s27.previews.push(b);
      const x = plan(b), ids = x.changed ? [x.next.id] : [];
      return j({
        before: { lines: [view(x.sold, ids.length > 0)], totals: totals(x.sold) }, after: { lines: [view(x.next, ids.length > 0)], totals: totals(x.next) },
        diff: { list: (lineTotal(x.next) - lineTotal(x.sold)) / 100, discount: 0, tax: 0, warranty: (warr(x.next) - warr(x.sold)) / 100, total: (lineTotal(x.next) - lineTotal(x.sold)) / 100, balance: (lineTotal(x.next) - lineTotal(x.sold)) / 100, changes: changesOf(x.sold, x.next) },
        expected_total_cents: lineTotal(x.next), cost: s27.sees ? { before: figures(x.sold), after: figures(x.next) } : null,
        notices: x.notices, stage: s27.stage, requires_ack: s27.stage === "in_lab" && x.repriced, needs_approval: s27.needsApproval && x.repriced,
      });
    }
    if (m === "POST" && p === "/admin/pos/sales/sale_f27/lines") {
      const b = body(); s27.posts.push(b);
      const x = plan(b);
      if (!x.changed) return j({ reason: "nothing_to_change" }, 422);
      if (s27.quoteChanged > 0) { s27.quoteChanged -= 1; s27.line = { ...s27.line, price: s27.line.price + 5 }; return j({ reason: "quote_changed" }, 409); }
      if (b.expected_total_cents !== lineTotal(x.next)) return j({ reason: "quote_changed" }, 409);
      if (s27.stage === "in_lab" && x.repriced && b.ack_in_lab !== true) return j({ reason: "in_lab_ack_required" }, 409);
      if (!b.reason) return j({ reason: "bad_correction_reason" }, 422);
      const entry = { at: "2026-12-26T18:00:00Z", by: "Dueño", reason: b.reason, note: b.note || null, before_total: lineTotal(x.sold) / 100, after_total: lineTotal(x.next) / 100, changes: changesOf(x.sold, x.next) };
      s27.line = x.next; s27.corrections = [...s27.corrections, entry];
      return j({ correction: { id: `corr_${s27.corrections.length}`, before_total: entry.before_total, after_total: entry.after_total, changes: entry.changes }, totals: totals(x.next), notices: x.notices, ...(s27.sees ? { figures: figures(x.next) } : {}) });
    }
    if (p === "/admin/pos/discount-approvals" && m === "POST") return j({ approval: { id: "ap_27", status: "pending" }, notified: 1 });
    if (p === "/admin/pos/discount-approvals/ap_27") return j({ approval: { id: "ap_27", status: "approved" } });
    return null;
  },
];
