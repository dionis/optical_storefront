// F25/F26 «Foto en los tickets, aviso de montura del cliente y catálogo de garantías»: API simulada con la FORMA de SPEC-F26 (y del servidor,
// apps/backend). Inerte salvo que `s25.on = true`. Va ANTES de routes24 y solo trata lo nuevo:
//   · C1  GET/POST/DELETE /admin/pos/warranties y `warranties` en /admin/pos/context; `own_frame_notice` en los ajustes;
//   · C2  quote / sales: `warranty_ids` por línea (422 warranty_not_found / not_in_store / not_allowed), las incluidas solas, QuotedLine.warranties;
//   · C3  documentos de una venta nueva: fotos (s25.photo), garantías y aviso según lo vendido (doc25.mjs).
import { quote24, s24 } from "./routes24.mjs";
import { buildDoc25, OWN_NOTICE, WARR } from "./doc25.mjs";
const j = (b, s = 200) => ({ status: s, contentType: "application/json", body: JSON.stringify(b) });
const body = () => { try { return JSON.parse(globalThis.__body || "{}"); } catch { return {}; } };
const RAW = (id, k, extra) => ({ id, name: WARR[k].name, applies_to: WARR[k].applies_to, included: Boolean(WARR[k].included), price_cents: Math.round(WARR[k].price * 100), months: WARR[k].months, taxable: false, text: WARR[k].text, is_active: true, establishment_ids: null, ...extra });
/** El catálogo sembrado del contrato C1 (la del fabricante y la de montura) más una de antirreflejo y una oculta. */
const freshCatalog = () => [RAW("w_maker", "maker", { sort_order: 0 }), RAW("w_frame", "frame", { sort_order: 1 }), RAW("w_ar", "ar", { sort_order: 2 }), RAW("w_lens", "lenses", { sort_order: 3, is_active: false, establishment_ids: ["est_01"] })];
export const s25 = { on: false, catalog: freshCatalog(), catalogPosts: [], notice: { text: { ...OWN_NOTICE } }, quotes: [], sales: [], settingsPosts: [], docs: [], photo: "https://fotos.test/ok.jpg" };
export const reset25 = (on = true) => { s25.on = on; s25.catalog = freshCatalog(); s25.catalogPosts = []; s25.notice = { text: { ...OWN_NOTICE } }; s25.quotes = []; s25.sales = []; s25.settingsPosts = []; s25.docs = []; s25.photo = "https://fotos.test/ok.jpg"; };
export const activeCatalog = () => s25.catalog.filter((w) => w.is_active).sort((a, b) => a.sort_order - b.sort_order);

const fits = (a, l) => { const lenses = Boolean(l.selection?.design_code) && l.selection.design_code !== "frame-only"; return a === "frame" ? l.kind !== "own_frame" : a === "catalog_frame" ? (!l.kind || l.kind === "frame") : a === "ar" ? lenses && Boolean(l.selection?.ar_code) : lenses; };
/** C2: `warranty_ids` por línea; las incluidas se adjuntan solas; los 422 del contrato. */
export function quote25(b) {
  const all = activeCatalog();
  const perLine = (b.lines || []).map((l) => {
    const chosen = (l.warranty_ids || []).map((id) => {
      const w = all.find((x) => x.id === id);
      if (!w) throw Object.assign(new Error("x"), { reason: "warranty_not_found" });
      if (w.establishment_ids && !w.establishment_ids.includes(b.establishment_id || "est_01")) throw Object.assign(new Error("x"), { reason: "warranty_not_in_store" });
      if (!fits(w.applies_to, l)) throw Object.assign(new Error("x"), { reason: "warranty_not_allowed" });
      return w;
    });
    return [...all.filter((w) => w.included && fits(w.applies_to, l)), ...chosen];
  });
  const q = quote24({ ...b, lines: (b.lines || []).map(({ warranty_ids, ...l }) => l) });
  let sum = 0, taxSum = 0;
  q.quote.lines = q.quote.lines.map((l, i) => {
    const warranties = perLine[i].map((w) => { const price = w.included ? 0 : w.price_cents; return { id: w.id, applies_to: w.applies_to, name: w.name, included: w.included, months: w.months, price_cents: price, tax_cents: w.taxable ? Math.round(price * 0.0825) : 0 }; });
    const price = warranties.reduce((s, w) => s + w.price_cents, 0), tax = warranties.reduce((s, w) => s + w.tax_cents, 0);
    sum += price; taxSum += tax;
    const { warranty, ...rest } = l;
    return { ...rest, list: Math.round(l.list * 100 + price) / 100, tax_amount: Math.round(l.tax_amount * 100 + tax) / 100, unit_price: Math.round(l.unit_price * 100 + price + tax) / 100, warranties };
  });
  q.quote.warranty_cents = sum; q.quote.list_cents += sum; q.quote.tax_cents += taxSum; q.quote.total_cents += sum + taxSum; q.quote.total = q.quote.total_cents / 100;
  return q;
}

const settingsBody = () => ({ frame_tax_rate: 8.25, discount_limits: { seller: 10, manager: 25, supervisor: 50 }, backdate_limits: { seller: 0, manager: 3 }, lab_surcharges: [], optical_thresholds: {}, rx_use: { enabled: true, default: "full" }, own_frame_notice: s25.notice });

export const hooks = [
  (m, p) => {
    if (!s25.on) return null;
    const wm = /^\/admin\/pos\/warranties(?:\/([^/]+))?$/.exec(p);
    if (wm) {
      const list = () => [...s25.catalog].sort((a, b) => a.sort_order - b.sort_order);
      if (m === "GET") return j({ warranties: list() });
      const id = wm[1];
      if (m === "DELETE") { s25.catalogPosts.push({ method: m, id }); s25.catalog = s25.catalog.filter((w) => w.id !== id); return j({ warranties: list() }); }
      const b = body(); s25.catalogPosts.push({ method: m, id: id || null, body: b });
      const cur = id ? s25.catalog.find((w) => w.id === id) : { id: `w_new_${s25.catalogPosts.length}`, sort_order: s25.catalog.length, is_active: true, establishment_ids: null };
      if (!cur) return j({ reason: "warranty_not_found" }, 404);
      const next = { ...cur, ...b };
      if (next.included && next.price_cents > 0) return j({ reason: "included_must_be_free" }, 422);
      if (next.is_active && !next.included && !(next.price_cents > 0)) return j({ reason: "warranty_price_required" }, 422);
      for (const lg of ["es", "en"]) if ((next.text?.[lg] || "").length > 240) return j({ reason: "warranty_text_too_long" }, 422);
      s25.catalog = id ? s25.catalog.map((w) => (w.id === id ? next : w)) : [...s25.catalog, next];
      return j({ warranty: next, warranties: list() });
    }
    if (p === "/admin/pos/settings") {
      if (m === "GET") return j({ settings: settingsBody(), defaults: {} });
      const b = body(); s25.settingsPosts.push(b);
      if (b.own_frame_notice) s25.notice = { text: { ...s25.notice.text, ...(b.own_frame_notice.text || {}) } };
      return j({ settings: settingsBody() });
    }
    if (m === "POST" && p === "/admin/pos/quote") {
      s25.quotes.push(body());
      try { return j(quote25(body())); } catch (e) { return j({ reason: e.reason || "generic", message: e.message }, 422); }
    }
    if (m === "POST" && p === "/admin/pos/sales") {
      const b = body(); let qt; try { qt = quote25(b); } catch (e) { return j({ reason: e.reason || "generic" }, 422); }
      s25.sales.push({ body: b, quote: qt.quote });
      const paid = Math.round((b.payments || []).reduce((s, x) => s + Number(x.amount || 0), 0) * 100) / 100; const total = qt.quote.total; const n = s25.sales.length;
      return j({ sale: { id: `sale_f25_${n}`, number: `Op1-0009${n}`, total, paid, insurance: 0, balance: Math.round((total - paid) * 100) / 100, tray: `Op1-3${n}`, rx_number: b.prescriptions?.new ? `RX-004${n}` : null, promised_on: "2026-12-28", sold_on: null, delivered_at: null, missing: [], rx_pending: Boolean(b.rx_pending), optical_change: null } });
    }
    const nw = /^\/admin\/pos\/sales\/sale_f25_(\d+)\/documents$/.exec(p);
    if (nw && m === "POST") {
      const sold = s25.sales[Number(nw[1]) - 1]; const lines = sold?.body.lines || [];
      const ids = new Set(lines.flatMap((l) => l.warranty_ids || []).map((id) => s25.catalog.find((w) => w.id === id)?.applies_to));
      const d = buildDoc25({ kind: body().kind, lang: "es", color: "#1B7F4C", code: "Op1", name: "Fry Family Clinic", frame: ids.has("frame"), ar: ids.has("ar"), lenses: ids.has("lenses"), maker: activeCatalog().some((w) => w.included) && !lines.some((l) => l.kind === "own_frame" || l.kind === "store_frame"), offered: true, own: lines.some((l) => l.kind === "own_frame") ? "only" : "none", photo: s25.photo, age: 47 });
      s25.docs.push(d); return j({ document: d });
    }
    return null;
  },
];
