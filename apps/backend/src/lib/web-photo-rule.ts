/**
 * T16 — PHOTOCHROMIC ON A BIFOCAL, ONLINE STORE ONLY.
 *
 * The owner's decision (5-dic-2026): on the web shop a bifocal is sold with a
 * photochromic (generic or Transitions, any family) ONLY when the prescription,
 * in BOTH eyes (or in the one eye that is asked for), has
 *   - no cylinder (empty or 0.00),
 *   - a sphere from +1.00 to +3.00, both inclusive,
 *   - an addition above 0 and up to +3.00, inclusive.
 * Any other bifocal goes without photochromic. Single vision and progressives
 * are NOT affected, and neither is the till: this module is read by the store
 * routes only (lens-config quote/price/matrix, carts configured-line and
 * revalidate) — never by `quoteSale` or anything under /admin.
 *
 * The server decides; the browser only mirrors the rule (the numbers reach it
 * in `rules.bifocal_photo` of GET /store/lens-config/matrix).
 *
 * Pure. Values are compared in hundredths of a diopter (integers), so a float
 * such as 2.9999999999 or a string such as "+3.00" never lands on the wrong
 * side of a bound.
 */
/*
 * ── Guía en español (FD · 6-dic-2026) ──
 * Qué es: regla T16 de la tienda en línea (decisión del dueño, 5-dic-2026): un bifocal solo se vende con fotocromático si la receta, en AMBOS ojos
 *   (o en el ojo pedido), no tiene cilindro, tiene esfera de +1.00 a +3.00 y adición mayor que 0 y hasta +3.00. Visión sencilla y
 *   progresivos no se ven afectados, ni la caja.
 * Quién lo usa: rutas /store (lens-config matrix/quote/price y carritos) y su guarda (el módulo guard); nunca quoteSale ni nada bajo /admin.
 * Dato de salud: la receta no se guarda ni se registra aquí; solo se evalúa. Prueba: su test unitario en tests/.
 */

/** Bounds of the rule, in diopters (the browser receives these same numbers). */
export const BIFOCAL_PHOTO_RULE = { sph_min: 0, sph_max: 3, add_max: 3 } as const;

export type BifocalPhotoReason = "cyl" | "sph" | "add" | "no_rx";

export interface BifocalPhotoVerdict {
  allowed: boolean;
  reason: BifocalPhotoReason | null;
}

/** One eye as the project writes it: `{ sph, cyl, add }` (shared Prescription type). */
export interface RxEyeLike {
  sph?: unknown;
  cyl?: unknown;
  add?: unknown;
}

/**
 * A prescription in any shape the project uses:
 *  - nested, as the browser POSTs it and as `@eyewear/shared` types it:
 *    `{ od: { sph, cyl, add }, os: { sph, cyl, add } }`;
 *  - flat, as the `prescription` table stores it: `od_sph, od_cyl, od_add,
 *    os_sph, os_cyl, os_add`;
 *  - flat, as the wizard holds it in the browser: `od_sph, od_cyl, os_sph,
 *    os_cyl` and ONE `add` for both eyes (used when an eye has no own add).
 * OD = right eye, OS = left eye (the project's `os`; `oi` is not used anywhere).
 */
export type RxLike = Record<string, unknown> | null | undefined;

/** Hundredths of a diopter of a value; `blank` for empty; `null` for something that is not a clean number. */
type Hundredths = number | "blank" | null;

function toHundredths(v: unknown): Hundredths {
  if (v == null) return "blank";
  let x: number;
  if (typeof v === "number") {
    x = v;
  } else if (typeof v === "string") {
    const s = v.trim().replace(",", ".");
    if (s === "") return "blank";
    if (!/^[+-]?(\d+(\.\d*)?|\.\d+)$/.test(s)) return null;
    x = Number(s);
  } else {
    return null;
  }
  if (!Number.isFinite(x)) return null;
  const h = Math.round(x * 100);
  // A value that is not a whole number of hundredths (1.005) is not a prescription step: not clean.
  if (Math.abs(x * 100 - h) > 1e-6) return null;
  return h;
}

const SPH_MIN = Math.round(BIFOCAL_PHOTO_RULE.sph_min * 100);
const SPH_MAX = Math.round(BIFOCAL_PHOTO_RULE.sph_max * 100);
const ADD_MAX = Math.round(BIFOCAL_PHOTO_RULE.add_max * 100);

const obj = (v: unknown): Record<string, unknown> | null => (v && typeof v === "object" ? (v as Record<string, unknown>) : null);

function eyeOf(rx: Record<string, unknown>, key: "od" | "os"): RxEyeLike | null {
  const nested = obj(rx[key]);
  const flat: RxEyeLike = { sph: rx[`${key}_sph`], cyl: rx[`${key}_cyl`], add: rx[`${key}_add`] };
  const sph = nested?.sph ?? flat.sph;
  const cyl = nested?.cyl ?? flat.cyl;
  // An eye with neither sphere nor cylinder is an eye that is not asked for.
  if (toHundredths(sph) === "blank" && toHundredths(cyl) === "blank") return null;
  const add = nested?.add ?? flat.add;
  // The wizard keeps ONE addition for both eyes.
  return { sph, cyl, add: toHundredths(add) === "blank" ? rx["add"] : add };
}

/**
 * Whether a bifocal with this prescription may carry a photochromic on the web.
 * No prescription yet (it will be sent later / photo of the prescription) is NOT
 * allowed: `no_rx`. The first rule that fails names the reason, in the order
 * cylinder, sphere, addition.
 */
export function bifocalPhotoAllowed(rx: RxLike): BifocalPhotoVerdict {
  const r = obj(rx);
  if (!r) return { allowed: false, reason: "no_rx" };
  const eyes = [eyeOf(r, "od"), eyeOf(r, "os")].filter((e): e is RxEyeLike => e != null);
  if (eyes.length === 0) return { allowed: false, reason: "no_rx" };

  for (const e of eyes) {
    const cyl = toHundredths(e.cyl);
    if (cyl !== "blank" && cyl !== 0) return { allowed: false, reason: "cyl" };
  }
  for (const e of eyes) {
    const sph = toHundredths(e.sph);
    if (sph === "blank" || sph === null || sph < SPH_MIN || sph > SPH_MAX) return { allowed: false, reason: "sph" };
  }
  for (const e of eyes) {
    const add = toHundredths(e.add);
    if (add === "blank" || add === null || add <= 0 || add > ADD_MAX) return { allowed: false, reason: "add" };
  }
  return { allowed: true, reason: null };
}

/**
 * Whether a lens design is a bifocal, by the CATEGORY the server keeps on the
 * design row (`lens_design.category`: "sv" | "bifocal" | "prog" — the same
 * column that prices photochromics and picks the AR group). The design CODE is
 * not looked at: a design's category is what decides, as everywhere else.
 */
export function isBifocalDesign(design: string | { category?: unknown } | null | undefined): boolean {
  const category = typeof design === "string" ? design : design?.category;
  return category === "bifocal";
}
