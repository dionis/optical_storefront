// F17 «Para qué se hacen los lentes»: API simulada para el guion f17-uso-receta.mjs.
//   · el ajuste `rx_use` (activo / uso por defecto) en /admin/pos/context y /admin/pos/settings (leer y guardar);
//   · guarda el último cuerpo de /admin/pos/quote y /admin/pos/sales para que el guion compruebe lo que el panel manda;
//   · tres ventas de ejemplo (completa / solo lejos / solo cerca) con su ficha y su recibo (POST …/documents).
// `workingRx` es la MISMA función pura del panel; el servidor real la calcula con su gemela (mismos casos de prueba).
import { workingRx } from "../../src/admin/pos/rxUse.js";
const j = (b, s = 200) => ({ status: s, contentType: "application/json", body: JSON.stringify(b) });
const body = () => { try { return JSON.parse(globalThis.__body || "{}"); } catch { return {}; } };
export const f17 = { rx_use: { enabled: true, default: "full" }, settingsPosts: [], quotes: [], sales: [], failNextSetting: false };
export const resetF17 = () => { f17.rx_use = { enabled: true, default: "full" }; f17.settingsPosts = []; f17.quotes = []; f17.sales = []; f17.failNextSetting = false; };

const RX = { od: { sph: -2, cyl: -0.5, axis: 90, add: 2, prism: null, base: null }, os: { sph: -1.75, cyl: -0.25, axis: 85, add: 2, prism: null, base: null }, pd: 63, pd_od: 31.5, pd_os: 31.5, seg_height: 18, rx_number: "RX-0171", clinical: null };
const USE_OF = { f17_full: "full", f17_dist: "distance", f17_near: "near" };
const sale = (id) => ({ id, number: `Op1-${id.slice(4).toUpperCase()}`, establishment_id: "est_01", status: "completed", rx_use: USE_OF[id], total: 285, paid: 285, balance: 0, customer: "Rosa Díaz", created_at: "2026-12-06T15:00:00Z", lines: [], payments: [] });
const LINE = { kind: "catalog", title: "DC252", variant_title: "Carey", sku: "DC252-TT", quantity: 1, list: 285, image_url: null, prescription_id: "rx_1", handling: "supplied", frame: { brand: "Di Caprio", eye_size: 51, bridge: 18 }, lens: { design: { es: "Visión sencilla", en: "Single vision" }, material: { es: "Policarbonato", en: "Polycarbonate" }, photo: null, ar: null } };
export function doc(id, kind) {
  const use = USE_OF[id]; const s = sale(id);
  const work = use === "full" ? null : workingRx(RX, use);
  return {
    kind, business: { name: "Óptica El Rancho" }, store: { code: "Op1", name: "Fry Family Clinic", address: "100 Main St", phone: "(305) 555-0100", hours: null, receipt_note: null },
    terminal: { code: "T1", ticket_locale: "es", receipt_locale: "es" }, print: { reprint: false },
    sale: { number: s.number, created_at: s.created_at, updated_at: s.created_at, status: "completed", seller_code: "AMA", promised_on: "2026-12-12", tray: "Op1-31", delivery: "pickup", rx_use: use, rx_multifocal: true },
    customer: { name: s.customer, phone: "(305) 555-0188" }, lines: [LINE], payments: [{ kind: "deposit", method_code: "cash", method: { es: "Efectivo", en: "Cash" }, amount: 285, created_at: s.created_at }],
    totals: { list: 285, discount: 0, tax: 0, total: 285, paid: 285, insurance: 0, balance: 0 }, tracking_url: "https://opticaelrancho.com/track/x",
    tickets: [{ line: LINE, rx: { ...RX, rx_use: use, working_rx: work }, job_type: "uncuts", rx_use: use, working_rx: work }],
  };
}
export const hooks = [
  (m, p, q) => {
    if (m === "GET" && p === "/admin/pos/settings") return j({ settings: { frame_tax_rate: 8.25, discount_limits: { seller: 10, manager: 25, supervisor: 50 }, backdate_limits: { seller: 0, manager: 3 }, lab_surcharges: [], optical_thresholds: {}, rx_use: f17.rx_use }, defaults: {} });
    if (m === "POST" && p === "/admin/pos/settings" && body().rx_use !== undefined) {
      f17.settingsPosts.push(body().rx_use);
      if (f17.failNextSetting) { f17.failNextSetting = false; return j({ message: "boom" }, 500); }
      f17.rx_use = { ...f17.rx_use, ...body().rx_use };
      return j({ settings: { frame_tax_rate: 8.25, discount_limits: { seller: 10, manager: 25, supervisor: 50 }, backdate_limits: {}, lab_surcharges: [], optical_thresholds: {}, rx_use: f17.rx_use } });
    }
    if (m === "POST" && p === "/admin/pos/quote") f17.quotes.push(body());
    if (m === "POST" && p === "/admin/pos/sales") f17.sales.push(body());
    // La venta recién hecha desde el guion (sale_new_N): sus impresos salen con el uso que el panel mandó en el cuerpo.
    const nw = /^\/admin\/pos\/sales\/sale_new_\d+\/documents$/.exec(p);
    if (nw && m === "POST") { const last = f17.sales[f17.sales.length - 1] || {}; const id = last.rx_use === "near" ? "f17_near" : last.rx_use === "distance" ? "f17_dist" : "f17_full"; return j({ document: doc(id, body().kind) }); }
    const mm = /^\/admin\/pos\/sales\/(f17_(?:full|dist|near))(\/documents)?$/.exec(p);
    if (mm && m === "GET" && !mm[2]) return j({ sale: { ...sale(mm[1]), rx_use: USE_OF[mm[1]] }, store_frame_cost: null, permissions: { can_edit: false } });
    if (mm && mm[2]) return m === "POST" ? j({ document: doc(mm[1], body().kind) }) : j({ document: doc(mm[1], q.kind) });
    return null;
  },
];
