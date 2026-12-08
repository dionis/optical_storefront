// ─────────────────────────────────────────────────────────────────────────────
// pos/rxUse.js — F17 «Para qué se hacen los lentes»: funciones PURAS (sin React).
//
// Para qué sirve: con una receta multifocal el cliente puede pedir lentes «solo para lejos» o «solo para cerca».
// La receta se guarda SIEMPRE completa; lo que cambia, en esa venta, es `rx_use`:
//   "full"      (por defecto) la receta tal cual: bifocal o progresivo;
//   "distance"  esfera, cilindro y eje de lejos, sin adición: visión sencilla;
//   "near"      esfera de cerca = esfera + adición DE ESE OJO, mismo cilindro y eje, sin adición: visión sencilla.
// `workingRx(rx, use)` es la «graduación a fabricar» (la que ve el laboratorio y la que va en el ticket); se calcula
// en cada lectura, nunca se guarda. Es la gemela de apps/backend/src/lib/rx-use.ts y las dos pasan LOS MISMOS casos
// (src/admin/pos/rx-use-cases.json, idéntico al del servidor: scripts/check-rx-use-cases.mjs lo comprueba).
// Dónde se usa: PosSale.jsx, pos/StepRx.jsx, pos/StepLenses.jsx, PosSaleSummary.jsx, SaleDocuments.jsx,
// SaleDetailPanel.jsx. No toca la tienda en línea.
// ─────────────────────────────────────────────────────────────────────────────
// ── Mapa del módulo (FD · 7-dic-2026 · F17) ──
// Lo usan: PosSale.jsx, PosConfig.jsx, SaleDetailPanel.jsx, SaleDocuments.jsx, PosSaleSummary.jsx, pos/StepRx.jsx,
//          pos/StepLenses.jsx, pos/StepDone.jsx, pos/LensPicker.jsx, pos/RxUseNote.jsx, OrdersTab.jsx

/** Los tres usos, en el orden en que se ofrecen. */
export const RX_USES = ["full", "distance", "near"];
export const isRxUse = (v) => RX_USES.includes(v);

/** El ajuste de la tienda cuando el servidor no lo trae (la caja de antes de F17, o el simulador). */
export const DEFAULT_RX_USE_SETTING = { enabled: true, default: "full" };
/** El ajuste del servidor (`ctx.rx_use`) ya limpio. */
export const rxUseSetting = (raw) => ({
  enabled: typeof raw?.enabled === "boolean" ? raw.enabled : DEFAULT_RX_USE_SETTING.enabled,
  default: isRxUse(raw?.default) ? raw.default : DEFAULT_RX_USE_SETTING.default,
});

/** Número o null si está vacío o no es numérico («+2.50» vale). */
const nn = (v) => {
  if (v === null || v === undefined || v === "") return null;
  const x = Number(String(v).replace(/^\+/, ""));
  return Number.isFinite(x) ? x : null;
};
const r2 = (x) => Math.round(x * 100) / 100;
/** La adición de un ojo si es una de verdad (> 0), si no null. */
const addOf = (e) => { const a = nn(e?.add); return a !== null && a > 0 ? a : null; };

/** True si la receta es multifocal: adición mayor que cero en algún ojo. Sirve con números o con el formulario (texto). */
export const hasAddition = (rx) => addOf(rx?.od) !== null || addOf(rx?.os) !== null;

const eyeOf = (e, use) => {
  const sph = nn(e?.sph);
  const add = addOf(e);
  const rest = { cyl: nn(e?.cyl), axis: nn(e?.axis), prism: nn(e?.prism), base: typeof e?.base === "string" && e.base ? e.base : null };
  if (use === "full") return { sph, ...rest, add: nn(e?.add) };
  if (use === "near" && sph !== null) return { sph: r2(sph + (add ?? 0)), ...rest, add: null };
  return { sph, ...rest, add: null };
};

/**
 * La graduación a FABRICAR para un uso. `full`: la receta tal cual. `distance`: sin adición ni altura de montaje.
 * `near`: a cada esfera se le suma la adición de ese ojo (−2.00 +2.50 → +0.50; un ojo sin adición conserva su esfera).
 * DP: la de cerca si la receta la trae (`pd_near_od/os`); si solo hay la de lejos se deja y `pd_note` avisa
 * («DP de lejos: ajustar para cerca»); no se inventa ninguna cifra. `error: "near_needs_add"` = se pidió `near`
 * para una receta sin adición (inválido). Pura: no modifica lo que recibe.
 * @returns {{use:string, od:object, os:object, pd:?number, pd_od:?number, pd_os:?number, seg_height:?number, pd_note:?string, error:?string}}
 */
export function workingRx(rx, use = "full") {
  const u = isRxUse(use) ? use : "full";
  const od = eyeOf(rx?.od, u);
  const os = eyeOf(rx?.os, u);
  let pd = nn(rx?.pd);
  let pd_od = nn(rx?.pd_od);
  let pd_os = nn(rx?.pd_os);
  let pd_note = null;
  if (u === "near") {
    const nearOd = nn(rx?.pd_near_od);
    const nearOs = nn(rx?.pd_near_os);
    if (nearOd !== null || nearOs !== null) {
      pd_od = nearOd ?? pd_od;
      pd_os = nearOs ?? pd_os;
      pd = pd_od !== null && pd_os !== null ? r2(pd_od + pd_os) : null;
    } else if (pd !== null || pd_od !== null || pd_os !== null) {
      pd_note = "far_pd_for_near";
    }
  }
  return { use: u, od, os, pd, pd_od, pd_os, seg_height: u === "full" ? nn(rx?.seg_height) : null, pd_note, error: u === "near" && !hasAddition(rx) ? "near_needs_add" : null };
}

/**
 * El uso que de verdad rige la venta: el elegido (o el de la tienda si nadie lo tocó) solo cuando el selector aplica
 * (receta multifocal escrita, no «sin receta» ni «graduación pendiente», ajuste activo); en todo lo demás, "full".
 * @param {{multi:boolean, noRx:boolean, pending:boolean}} ctx
 */
export function effectiveRxUse(chosen, setting, { multi, noRx, pending }) {
  const s = rxUseSetting(setting);
  if (!s.enabled || !multi || noRx || pending) return "full";
  return isRxUse(chosen) ? chosen : s.default;
}

/** ¿Se ofrecen lentes multifocales (bifocal/progresivo)? Solo con receta multifocal y uso «completa». */
export const wantsMultifocalLens = (multi, use) => Boolean(multi) && use === "full";

/**
 * Cómo se escribe una esfera/cilindro/adición: signo explícito y dos decimales (+0.50, −2.00, 0.00). Vacío → «—».
 * Usa el signo ASCII «-» para que salga igual en cualquier impresora térmica.
 */
export const fmtPower = (n) => (n === null || n === undefined ? "—" : `${n > 0 ? "+" : n < 0 ? "-" : ""}${Math.abs(n).toFixed(2)}`);
/** Un valor sin signo con los decimales dados, o «—». */
export const fmtPlain = (n, d = 2) => (n === null || n === undefined ? "—" : Number(n).toFixed(d));
/** Una línea corta de un ojo de la graduación a fabricar: «+0.50 -0.50×90». */
export const fmtEyeLine = (e) => [fmtPower(e?.sph), e?.cyl ? `${fmtPower(e.cyl)}×${e.axis ?? "—"}` : ""].filter(Boolean).join(" ");

/** Claves del diccionario de cada uso (adm.f17.use.*). */
export const RX_USE_KEY = { full: "adm.f17.use.full", distance: "adm.f17.use.distance", near: "adm.f17.use.near" };
