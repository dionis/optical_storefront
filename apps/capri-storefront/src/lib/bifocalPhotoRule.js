// T16 · Fotocromático en bifocal: solo en el rango de fábrica (tienda en línea).
//
// Decisión del dueño (5-dic-2026): en la tienda en línea el fotocromático NO se
// ofrece en bifocales, salvo cuando la receta cumple TODO esto en los DOS ojos:
//   · sin cilindro (CIL vacío o 0.00),
//   · esfera entre +1.00 y +3.00, ambos inclusive,
//   · adición (ADD) mayor que 0 y hasta +3.00, inclusive.
// Visión sencilla y progresivos no cambian; las cajas (POS) tampoco.
//
// Esto es solo el REFLEJO de la regla del servidor (backend lib/web-photo-rule.ts),
// que es quien manda: el servidor la repite en quote / price / configured-line.
// Los números llegan del servidor en `rules.bifocal_photo` (GET
// /store/lens-config/matrix); si no llegan (sin conexión, backend viejo) se usan
// los de respaldo FALLBACK_RULE.
//
// Se compara en centésimas de dioptría (enteros): ni «+3.00» ni 2.9999999 caen
// del lado equivocado de un límite.

export const FALLBACK_RULE = { sph_min: 0, sph_max: 3, add_max: 3 };

/** Los números a usar: los del servidor si son válidos; si no, los de respaldo. */
export function ruleNumbers(rule) {
  const ok = (v) => typeof v === "number" && Number.isFinite(v);
  return rule && ok(rule.sph_min) && ok(rule.sph_max) && ok(rule.add_max) ? rule : FALLBACK_RULE;
}

// Centésimas de un valor; "blank" si está vacío; null si no es un número limpio.
function hundredths(v) {
  if (v == null) return "blank";
  let x;
  if (typeof v === "number") x = v;
  else if (typeof v === "string") {
    const s = v.trim().replace(",", ".");
    if (s === "") return "blank";
    if (!/^[+-]?(\d+(\.\d*)?|\.\d+)$/.test(s)) return null;
    x = Number(s);
  } else return null;
  if (!Number.isFinite(x)) return null;
  const h = Math.round(x * 100);
  return Math.abs(x * 100 - h) > 1e-6 ? null : h;
}

/**
 * La receta del asistente tal como se ENVÍA al servidor (misma que `rxPayload`
 * de LensProcess: esfera y cilindro vacíos viajan como 0; una sola ADD para los
 * dos ojos). Es lo que el servidor guarda y lo que juzga.
 */
export function wizardRxForRule(rx) {
  const num = (v) => (v === "" || v == null ? null : parseFloat(v));
  const r = rx || {};
  return {
    od_sph: num(r.od_sph) ?? 0, od_cyl: num(r.od_cyl) ?? 0,
    os_sph: num(r.os_sph) ?? 0, os_cyl: num(r.os_cyl) ?? 0,
    add: r.add ? parseFloat(r.add) : null,
  };
}

/**
 * ¿Puede un bifocal llevar fotocromático con esta receta? `rx` es la receta del
 * asistente (od_sph, od_cyl, os_sph, os_cyl, add). Devuelve
 * { allowed, reason: "cyl" | "sph" | "add" | "no_rx" | null }.
 */
export function bifocalPhotoAllowed(rx, rule) {
  if (!rx || typeof rx !== "object") return { allowed: false, reason: "no_rx" };
  const { sph_min, sph_max, add_max } = ruleNumbers(rule);
  const lo = Math.round(sph_min * 100), hi = Math.round(sph_max * 100), addHi = Math.round(add_max * 100);
  const n = wizardRxForRule(rx);
  const eyes = [{ sph: n.od_sph, cyl: n.od_cyl }, { sph: n.os_sph, cyl: n.os_cyl }];
  for (const e of eyes) { const c = hundredths(e.cyl); if (c !== "blank" && c !== 0) return { allowed: false, reason: "cyl" }; }
  for (const e of eyes) { const s = hundredths(e.sph); if (s === "blank" || s === null || s < lo || s > hi) return { allowed: false, reason: "sph" }; }
  const a = hundredths(n.add);
  if (a === "blank" || a === null || a <= 0 || a > addHi) return { allowed: false, reason: "add" };
  return { allowed: true, reason: null };
}

/** Parámetros del aviso: «0.00», «+3.00», «+3.00». */
export function ruleParams(rule) {
  const { sph_min, sph_max, add_max } = ruleNumbers(rule);
  const f = (v) => (Number(v) > 0 ? "+" : "") + Number(v).toFixed(2);
  return { sphMin: f(sph_min), sphMax: f(sph_max), addMax: f(add_max) };
}

/** ¿Es el error del servidor «fotocromático no ofrecido en este bifocal»? */
export const isBifocalPhotoRefusal = (e) => /photo_not_offered_bifocal/.test(String((e && (e.message || e.reason)) || ""));
