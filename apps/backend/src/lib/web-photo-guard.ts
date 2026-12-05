import type { Knex } from "@mikro-orm/knex";
import { LensOptionError, type LensSelection } from "./lens-quote";
import { bifocalPhotoAllowed, isBifocalDesign, type BifocalPhotoReason, type RxLike } from "./web-photo-rule";

/**
 * T16 — the web store's refusal of a photochromic on a bifocal outside the
 * factory range (lib/web-photo-rule.ts). It IS a `LensOptionError` («is not
 * offered»), so every store route that already turns that error into a 400
 * answers this one the same way; `reason` tells it apart from
 * `photo_unavailable`. `rule_reason` says which part of the prescription failed.
 */
export class BifocalPhotoError extends LensOptionError {
  constructor(code: string, design_code: string, category: string, public readonly rule_reason: BifocalPhotoReason) {
    super("photo_not_offered_bifocal", code, design_code, category);
  }
}

/** The prescription row a cart line points to (the Rx values live there, never in line metadata). */
export async function loadRxById(pg: Knex, prescriptionId: string | null | undefined): Promise<RxLike> {
  if (!prescriptionId) return null;
  const rows = await pg("prescription").whereNull("deleted_at").where({ id: prescriptionId }).limit(1).catch(() => [] as unknown[]);
  return ((rows as Record<string, unknown>[])[0] as RxLike) ?? null;
}

/**
 * Throws `BifocalPhotoError` when the selection is a bifocal WITH a
 * photochromic and the prescription does not meet the rule. Any other
 * selection (no photochromic, single vision, progressive, frame only, a design
 * that does not exist — the quote reports that one itself) passes untouched.
 * For the store routes ONLY: never call it from the till.
 *
 * `rx` may be a prescription, or a function that loads it — called only once a
 * bifocal photochromic is actually in play, so the common case costs one
 * design lookup and nothing else.
 */
export async function assertWebBifocalPhoto(
  pg: Knex,
  selection: Pick<LensSelection, "design_code" | "photo_code">,
  rx: RxLike | (() => Promise<RxLike>)
): Promise<void> {
  if (!selection?.photo_code || !selection.design_code || selection.design_code === "frame-only") return;
  const rows = await pg("lens_design").whereNull("deleted_at").where({ code: selection.design_code, is_active: true }).limit(1);
  const design = (rows as Array<{ category?: unknown }>)[0];
  if (!design || !isBifocalDesign(design)) return;
  const prescription = typeof rx === "function" ? await rx() : rx;
  const verdict = bifocalPhotoAllowed(prescription);
  if (verdict.allowed) return;
  throw new BifocalPhotoError(selection.photo_code, selection.design_code, String(design.category), verdict.reason ?? "no_rx");
}

/**
 * The 400 body of a refused bifocal photochromic; null for any other error. Same
 * `error` text shape as «is not offered». `message` repeats it because the Medusa
 * JS SDK builds its thrown error from `message` (and from nothing else), so the
 * browser can tell this refusal from any other 400 by the `reason` prefix.
 */
export function bifocalPhotoRefusal(e: unknown): { error: string; message: string; reason: "photo_not_offered_bifocal"; rule_reason: BifocalPhotoReason } | null {
  return e instanceof BifocalPhotoError ? { error: e.message, message: e.message, reason: "photo_not_offered_bifocal", rule_reason: e.rule_reason } : null;
}
