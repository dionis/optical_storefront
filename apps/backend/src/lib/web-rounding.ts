/**
 * WEB ROUNDING — the online shop's prices end in .00 or .50 (owner's decision,
 * 5-dic-2026).
 *
 * Every product price the web shows or charges is rounded to the NEAREST
 * multiple of `WEB_ROUND_STEP_CENTS` (50 cents by default; a tie rounds UP, so
 * .25 → .50 and .75 → 1.00). Each price is rounded on its own — the frame, and
 * each lens part (base cell, photochromic, AR) — never the total with tax, so
 * the parts always add up to the total and every figure is a multiple of the step.
 *
 * It lives ONLY in the web layer (lib/web-pricing.ts, the /store routes). The
 * tills (quoteSale, storeLinePrice, lib/pos*.ts, price-matrix*) never import
 * this file: the physical stores keep their exact cents.
 *
 * `WEB_PRICE_ROUND_CENTS` (env) changes the step; 0 or an invalid value turns
 * the rounding off.
 *
 * Everything here is pure.
 */
/*
 * ── Guía en español (FD · 6-dic-2026) ──
 * Qué es: redondeo de los precios de la TIENDA EN LÍNEA a .00 o .50 (decisión del dueño, 5-dic-2026): cada precio se redondea al múltiplo más
 *   cercano de WEB_ROUND_STEP_CENTS (50 centavos; el empate sube). Se redondea cada parte por separado (armazón, celda, fotocromático,
 *   antirreflejo) y nunca el total con impuesto, para que las partes sumen el total.
 * Alcance: SOLO la web (lib/web-pricing.ts y las rutas /store/carts y /store/lens-config). Las cajas de las tiendas físicas (quoteSale,
 *   lib/pos*.ts, price-matrix*) no lo importan: conservan los centavos exactos.
 * Prueba: tests/web-rounding.test.ts, tests/web-photo-matrix.test.ts.
 */

/** The step in cents from the environment: default 50; 0, negative or NaN = no rounding (0). */
export function webRoundStepFromEnv(raw: string | undefined = process.env["WEB_PRICE_ROUND_CENTS"]): number {
  if (raw == null || String(raw).trim() === "") return 50;
  const n = Number(raw);
  if (!Number.isFinite(n) || n <= 0) return 0;
  return Math.round(n);
}

export const WEB_ROUND_STEP_CENTS: number = webRoundStepFromEnv();

/**
 * Integer cents → the nearest multiple of `step`, a tie going up. An amount
 * above 0 never becomes 0 (the minimum is one step); 0 stays 0; a negative or
 * non-numeric amount is 0. A step of 0 (or invalid) leaves the amount as it is.
 */
export function roundWebCents(cents: number, step: number = WEB_ROUND_STEP_CENTS): number {
  const c = Number(cents);
  if (!Number.isFinite(c) || c <= 0) return 0;
  const s = Number(step);
  if (!Number.isFinite(s) || s <= 0) return Math.round(c);
  const whole = Math.round(c);
  const rounded = Math.floor((whole + s / 2) / s) * s;
  return rounded > 0 ? rounded : s;
}

/** Dollars → dollars, rounded as `roundWebCents`. */
export function roundWebUsd(usd: number, step: number = WEB_ROUND_STEP_CENTS): number {
  const v = Number(usd);
  if (!Number.isFinite(v)) return 0;
  return roundWebCents(Math.round(v * 100), step) / 100;
}

export interface WebLensPartsCents {
  lens_base_cents: number;
  photo_cents: number;
  ar_cents: number;
}

/**
 * The three parts of a lens add-on, each rounded on its own; the total is
 * their sum, so the wizard's parts ALWAYS add up to what the cart charges.
 */
export function roundWebLensParts(parts: WebLensPartsCents, step: number = WEB_ROUND_STEP_CENTS): WebLensPartsCents & { total_cents: number } {
  const lens_base_cents = roundWebCents(parts.lens_base_cents, step);
  const photo_cents = roundWebCents(parts.photo_cents, step);
  const ar_cents = roundWebCents(parts.ar_cents, step);
  return { lens_base_cents, photo_cents, ar_cents, total_cents: lens_base_cents + photo_cents + ar_cents };
}

// ── The lens list the browser receives ───────────────────────────────────────

type Row = Record<string, unknown>;

const PHOTO_COLUMNS = ["price_sv_cents", "price_bifocal_cents", "price_prog_cents"] as const;

/** A numeric cents field rounded in place on a copy; null / absent stay as they are. */
function roundField(row: Row, key: string, step: number): void {
  const v = row[key];
  if (v == null) return;
  const n = Number(v);
  if (Number.isFinite(n)) row[key] = roundWebCents(n, step);
}

/**
 * The lens list (`GET /store/lens-config/matrix`) with every figure rounded the
 * same way as the quote: base cells, photochromics (per category), ARs, the
 * treatment cells, and the "before the promotion" figures. A part that was 0
 * or N/A (null) stays so. Returns a new payload; the input is untouched. Pure.
 */
export function roundWebLensMatrix<T extends { base_prices: object[]; photos: object[]; ars: object[]; treatment_prices: object[] }>(matrix: T, step: number = WEB_ROUND_STEP_CENTS): T {
  if (!(step > 0)) return matrix;
  const base_prices = (matrix.base_prices as Row[]).map((c) => {
    const out = { ...c };
    roundField(out, "price_cents", step);
    roundField(out, "price_before_cents", step);
    return out;
  });
  const photos = (matrix.photos as Row[]).map((p) => {
    const out = { ...p };
    for (const col of PHOTO_COLUMNS) roundField(out, col, step);
    const before = p["price_before"];
    if (before && typeof before === "object") {
      const b: Row = { ...(before as Row) };
      for (const k of Object.keys(b)) roundField(b, k, step);
      out["price_before"] = b;
    }
    return out;
  });
  const ars = (matrix.ars as Row[]).map((a) => {
    const out = { ...a };
    roundField(out, "price_cents", step);
    roundField(out, "price_before_cents", step);
    return out;
  });
  const treatment_prices = ((matrix.treatment_prices ?? []) as Row[]).map((t) => {
    const out = { ...t };
    roundField(out, "price_cents", step);
    return out;
  });
  return { ...matrix, base_prices, photos, ars, treatment_prices };
}
