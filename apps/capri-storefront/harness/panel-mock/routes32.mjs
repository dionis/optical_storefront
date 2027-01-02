// F32 «Ficha de venta»: la venta F27 con paciente, receta, foto de montura y GET /admin/patients/:id con `history` (forma de
// lib/patient-history-data.ts del servidor, de la más antigua a la más reciente). Inerte salvo `s32.on = true` (con s27.on).
// Va antes de routes27 en mockf1 y reutiliza sus respuestas.
import { s27, detail27, document27 } from "./routes27.mjs";
const j = (b, s = 200) => ({ status: s, contentType: "application/json", body: JSON.stringify(b) });
const body = () => { try { return JSON.parse(globalThis.__body || "{}"); } catch { return {}; } };

const PHOTO = "data:image/svg+xml;utf8," + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="1600" height="800"><rect width="1600" height="800" fill="#eef"/><g fill="none" stroke="#223" stroke-width="36"><circle cx="480" cy="420" r="260"/><circle cx="1120" cy="420" r="260"/><path d="M720 360q80-90 160 0"/></g></svg>');

/** `count`: recetas en el expediente (la última es la de esta venta). `status`: respuesta de /admin/patients/:id. */
const fresh = () => ({ count: 4, status: 200, ar: null, canViewRx: true, noPhoto: false, delay: 0, calls: 0 });
export const s32 = { on: false, ...fresh() };
export const reset32 = (on = true) => Object.assign(s32, fresh(), { on });

const eye = (sph, cyl, axis, add = null, extra = {}) => ({ sph, cyl, axis, add, prism: null, base: null, ...extra });
const rec = (n, day, od, os, extra = {}) => ({ id: `rx_${n}`, kind: "new", rx_number: `RX-100${n}`, rx_date: day, rx_date_approx: false, created_at: `${day}T15:00:00Z`, od, os, pd: 63, pd_od: 31.5, pd_os: 31.5, seg_height: null, clinical: null, change: null, ...extra });
// De la más antigua a la más reciente. rx_4 es la de la venta: cambia ESF del OD (−1.50 → −1.75), prisma y DP del OI.
export const HISTORY = [
  rec(1, "2023-05-10", eye(-1, -0.25, 90), eye(-1, null, null)),
  rec(2, "2024-06-02", eye(-1.25, -0.5, 90), eye(-1, -0.25, 80)),
  rec(3, "2025-07-15", eye(-1.5, -0.5, 90), eye(-1.25, -0.25, 80)),
  rec(4, "2026-12-20", eye(-1.75, -0.5, 90), eye(-1.25, -0.25, 80, null, { prism: 1.5, base: "down" }), { pd_os: 32, change: { significant: false, max_se: -0.25 } }),
];
const historyFor = () => HISTORY.slice(HISTORY.length - s32.count);
const mine = () => HISTORY.at(-1);

function document32(kind) {
  const d = document27(kind);
  const line = { ...d.lines[0], prescription_id: "rx_4", image_url: s32.noPhoto ? null : PHOTO };
  line.lens = { ...line.lens, ar: s32.ar };
  return { ...d, lines: [line], tickets: [{ line, rx: mine(), job_type: "uncuts", rx_use: "full", working_rx: null }] };
}

export const hooks = [
  (m, path) => {
    if (!s32.on || !s27.on) return null;
    if (path === "/admin/patients/cus_f32") {
      s32.calls += 1;
      if (s32.status !== 200) return j({ reason: "forbidden_role", message: "forbidden_role" }, s32.status);
      return j({ customer: { id: "cus_f32", first_name: "Rosa", last_name: "Díaz" }, summary: {}, purchases: [], last_prescription: mine(), history: historyFor(), exam: null });
    }
    if (path === "/admin/pos/customers/cus_f32") return j({ customer: { id: "cus_f32", first_name: "Rosa", last_name: "Díaz", phone: "(305) 555-0188", birth_date: "1979-03-12" } });
    const p = path.replace(/^\/admin\/pos\/sales\/[^/]+/, "/admin/pos/sales/sale_f27");
    if (m === "GET" && p === "/admin/pos/sales/sale_f27") { const d = detail27(); return j({ ...d, sale: { ...d.sale, customer_id: "cus_f32" }, permissions: { ...d.permissions, can_view_rx: s32.canViewRx } }); }
    if (p === "/admin/pos/sales/sale_f27/documents") return j({ document: document32(body().kind) });
    return null;
  },
];
