// ─────────────────────────────────────────────────────────────────────────────
// pos/posSaleRules.js — constantes y funciones PURAS del punto de venta (sin React).
//
// Para qué sirve: lo que antes vivía al principio de PosSale.jsx y no depende del
// estado de la pantalla: los pasos del asistente, los valores iniciales de cada
// formulario, los límites de la montura escrita a mano (los mismos que valida el
// servidor en lib/pos.ts), el reparto sugerido de los pagos, los atajos de lectura
// de localStorage y las comprobaciones de la receta. Está movido TAL CUAL: ningún
// valor, límite ni regla cambió al partir el archivo (F6, 6-dic-2026).
// Quién lo usa: PosSale.jsx y los pasos de src/admin/pos/. No pinta nada ni llama
// al servidor: todos los importes los calcula el servidor (POST /admin/pos/quote).
// ─────────────────────────────────────────────────────────────────────────────
// ── Mapa del módulo (FD · 6-dic-2026) ──
// Usa: rxRules.js, data/fieldRules.js, data/lensCatalog.js
// Lo usan: PosSale.jsx, pos/LensPicker.jsx, pos/PosStepper.jsx, pos/StepCustomer.jsx, pos/StepFrame.jsx,
//          pos/StepLenses.jsx, pos/StepPayment.jsx, pos/StepRx.jsx
import { defaultFinishFor } from "../../data/lensCatalog.js";
import { phoneProblem } from "../../data/fieldRules.js";
import { inferType } from "../rxRules.js";

/** Pasos de la venta en caja, en orden: cliente, armazón, receta, lentes, precio, pago, listo. */
export const STEPS = ["customer", "frame", "rx", "lenses", "price", "payment", "done"];
// Tema de ayuda (HelpTip) de cada paso; la receta tiene los suyos en la cuadrícula.
export const STEP_HELP = { customer: "pos.step.customer", frame: "pos.step.frame", rx: "pos.rx.howToRead", lenses: "pos.step.lenses", price: "pos.step.price", payment: "pos.step.payment" };

/**
 * Edad cumplida a partir de la fecha de nacimiento ("YYYY-MM-DD"), o null si
 * falta, no se entiende o es futura. Se pinta al lado del campo porque quien
 * atiende razona en años, no en fechas: la edad decide si una graduación es
 * verosímil (presbicia a partir de los 40) y si la montura es de niño.
 */
export function ageFrom(birth, today = new Date()) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(birth || ""))) return null;
  const d = new Date(`${birth}T00:00:00`);
  if (Number.isNaN(d.getTime()) || d > today) return null;
  let age = today.getFullYear() - d.getFullYear();
  const beforeBirthday = today.getMonth() < d.getMonth() || (today.getMonth() === d.getMonth() && today.getDate() < d.getDate());
  if (beforeBirthday) age -= 1;
  return age >= 0 && age < 130 ? age : null;
}

/** Datos de cliente vacíos del formulario de venta. */
export const EMPTY_CUSTOMER = { first_name: "", last_name: "", email: "", phone: "", birth_date: "", address_1: "", city: "", province: "", postal_code: "" };
/** Medidas vacías del armazón que el cliente trae puesto. */
export const EMPTY_WORN_FRAME = { lens_width: "", bridge: "", temple: "", lens_height: "", total_width: "", condition: "good" };
/** Datos vacíos del armazón propio del cliente. */
export const EMPTY_OWN = { brand: "", model: "", color: "", eye_size: "", bridge: "", temple: "", description: "", photo: null, price: "", cost: "" };
/**
 * De dónde sale la montura (decisión del dueño, 9-nov-2026):
 *  - `catalog`: del catálogo (se busca) → se cobra al precio de la lista;
 *  - `store`:   de la tienda pero fuera del catálogo → se describe y se cobra al precio que se escribe;
 *  - `own`:     la trae el paciente → se describe y NO se cobra.
 */
export const FRAME_MODES = [
  { key: "catalog", icon: "barcode" },
  { key: "store", icon: "store" },
  { key: "own", icon: "user" },
];
/** Mismos límites de precio que el servidor (STORE_FRAME_PRICE en lib/pos.ts). */
export const STORE_PRICE_MAX = 5000;
/** True si lo escrito como precio no es un importe válido (vacío no cuenta como error). */
export const storePriceBad = (v) => { const s = String(v ?? "").trim(); if (!s) return false; const n = Number(s.replace(/[$,\s]/g, "")); return !Number.isFinite(n) || n <= 0 || n > STORE_PRICE_MAX; };
/**
 * Costo de la montura de la tienda (T09): lo que la óptica pagó por ella. Obligatorio; el 0 escrito a propósito vale
 * (regalada o ya amortizada); mismo tope que el precio (STORE_FRAME_COST en lib/pos.ts). Nunca sale en el recibo.
 */
export const STORE_COST_MAX = STORE_PRICE_MAX;
/** True si lo escrito como costo no es un importe válido (vacío no cuenta como error). */
export const storeCostBad = (v) => { const s = String(v ?? "").trim(); if (!s) return false; const n = Number(s.replace(/[$,\s]/g, "")); return !Number.isFinite(n) || n < 0 || n > STORE_COST_MAX; };
/** Medidas impresas en la varilla (mm): ancho del lente – puente – largo de la varilla. Mismos límites que el servidor (OWN_FRAME_RANGES). */
export const OWN_SIZE = { eye_size: [30, 75, "52"], bridge: [10, 30, "18"], temple: [100, 165, "140"] };
/**
 * True si una medida del armazón propio (ancho, puente, varilla) no es plausible; el servidor tiene la última
 * palabra.
 */
export const ownSizeBad = (k, v) => { if (String(v ?? "").trim() === "") return false; const n = Number(String(v).replace(",", ".")); return !Number.isFinite(n) || n < OWN_SIZE[k][0] || n > OWN_SIZE[k][1]; };
/** «Ray-Ban RB5154 · Negro · 51-21-145 — nota», como lo resume el servidor (ownFrameSummary). */
export const ownTitle = (o) => {
  const size = String(o.eye_size || "").trim() ? [o.eye_size, o.bridge, o.temple].map((v) => String(v || "").trim()).filter(Boolean).join("-") : "";
  const auto = [[o.brand, o.model].map((v) => v.trim()).filter(Boolean).join(" "), o.color.trim(), size].filter(Boolean).join(" · ");
  const note = o.description.trim();
  return auto && note ? `${auto} — ${note}` : auto || note;
};

/** Pago vacío de la venta. */
export const EMPTY_PAYMENT = { method_code: "", amount: null, details: {} };
/** Dólares escritos a centavos enteros. */
export const toCents = (v) => Math.round((Number(v) || 0) * 100);
/** Centavos a texto de dos decimales, vacío si no hay importe. */
export const centsText = (c) => (c > 0 ? (c / 100).toFixed(2) : "");

/**
 * `amount: null` = nadie lo ha tocado: la primera fila así propone lo que falta
 * por cobrar del total del servidor. Lo que se escribe a mano se respeta.
 */
export function withSuggestedAmounts(payments, total) {
  let rest = toCents(total) - payments.reduce((sum, p) => sum + (p.amount === null ? 0 : toCents(p.amount)), 0);
  return payments.map((p) => {
    if (p.amount !== null) return { ...p, suggested: false };
    const amount = centsText(rest);
    rest = 0;
    return { ...p, amount, suggested: true };
  });
}
/** Lee de localStorage sin romper si el navegador lo bloquea. */
export const read = (k) => { try { return localStorage.getItem(k); } catch { return null; } };
/** Escribe en localStorage sin romper si el navegador lo bloquea. */
export const write = (k, v) => { try { localStorage.setItem(k, v); } catch { /* noop */ } };
/** Número o null si el valor está vacío o no es numérico. */
export const num = (v) => (v === "" || v === null || v === undefined || Number.isNaN(Number(v)) ? null : Number(v));
/** Solo los dígitos de un teléfono; los últimos 10 identifican el número con o sin «+1» (misma regla que el servidor). */
export const phoneKey = (v) => String(v ?? "").replace(/\D/g, "").slice(-10);
/** Correo normalizado (sin espacios, en minúsculas) para comparar clientes. */
export const emailKey = (v) => String(v ?? "").trim().toLowerCase();
/** Un teléfono se busca cuando ya tiene forma de número completo: 10 dígitos o más y pasa la validación del campo. */
export const phoneComplete = (v) => phoneProblem(v) === null && String(v ?? "").replace(/\D/g, "").length >= 10;
/** La cotización se vuelve a pedir desde el paso Montura; la receta se manda desde Lentes, cuando ya está cerrada. */
export const QUOTE_FROM = STEPS.indexOf("frame");
/** Primer paso de la venta desde el que ya hace falta la receta. */
export const RX_FROM = STEPS.indexOf("lenses");

/** True si la receta tiene la esfera de ambos ojos (el mínimo para cotizar lentes). */
export const rxFilled = (f) => num(f.od.sph) !== null && num(f.os.sph) !== null;
/** Mayor potencia (esfera o cilindro, en valor absoluto) de los dos ojos. */
export const maxPower = (f) => Math.max(...["od", "os"].flatMap((e) => [Math.abs(num(f[e].sph) || 0), Math.abs(num(f[e].cyl) || 0)]));
/** True si la receta es multifocal. */
export const isMulti = (f) => (f.type || inferType(f)) === "multifocal";

/** Acabado con el que arranca una línea: stock salvo en progresivos, que son siempre digitales (lib/lens-finish.ts en el servidor). */
export const finishFor = (catalog, designId) => (designId === "frame-only" ? null : defaultFinishFor(catalog.DESIGNS.find((d) => d.id === designId)?.cat));
