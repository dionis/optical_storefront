/**
 * F27 · correcting the ARTICLES of a recorded sale (frame, lenses and treatments, warranties). Pure; the reads and writes are
 * in lib/sale-lines-correction-data.ts.
 *
 *   - Only the lines sent AND really different are priced again; every other line keeps its money to the cent.
 *   - The sale's totals move by the difference of the changed lines (old total + new − old), so what was not touched cannot drift.
 *   - Payments are never touched: the balance is total − paid − insurance, and may go negative (money owed back to the customer).
 */
import { LEGACY_WARRANTY_ID, SEEDED_FRAME_WARRANTY_ID, warrantiesOf } from "./frame-warranty";
import { discountLine, ownFrameSummary, type OwnFrameSpecs, type PosLine, type PosLineInput } from "./pos";

export const LINE_CORRECTION_REASONS = ["customer_changed_mind", "entry_mistake", "out_of_stock", "other", "cost_fix"] as const;
export type LineCorrectionReason = (typeof LINE_CORRECTION_REASONS)[number];
export const LINE_CORRECTION_NOTE_MAX = 500;
export const LINE_CORRECTION_NOTE_MIN_OTHER = 5;

/** `bad_correction_reason`, `correction_note_required` («other» needs ≥ 5 letters), `note_too_long`. */
export function cleanLineCorrectionMeta(body: { reason?: unknown; note?: unknown }): { reason: string } | { why: LineCorrectionReason; note: string | null } {
  const why = String(body.reason ?? "");
  if (!(LINE_CORRECTION_REASONS as readonly string[]).includes(why)) return { reason: "bad_correction_reason" };
  const note = typeof body.note === "string" ? body.note.trim() : "";
  if (note.length > LINE_CORRECTION_NOTE_MAX) return { reason: "note_too_long" };
  if (why === "other" && note.length < LINE_CORRECTION_NOTE_MIN_OTHER) return { reason: "correction_note_required" };
  return { why: why as LineCorrectionReason, note: note || null };
}

/** An order line as stored. */
export interface SoldLine {
  id: string;
  title: string | null;
  product_title?: string | null;
  variant_title?: string | null;
  variant_id?: string | null;
  product_id?: string | null;
  quantity: number;
  unit_price: number;
  metadata: Record<string, unknown>;
}

const obj = (v: unknown): Record<string, unknown> => (v && typeof v === "object" ? (v as Record<string, unknown>) : {});
const cents = (v: unknown) => Math.round((Number(v) || 0) * 100);
const str = (v: unknown) => (v === null || v === undefined || v === "" ? null : String(v));

export const kindOfSold = (l: SoldLine): PosLine["kind"] => (l.metadata.kind === "own-frame" ? "own_frame" : l.metadata.kind === "store-frame" ? "store_frame" : "frame");

/** The typed frame's stored record (the customer's or a store frame off the catalog); {} for a catalog one. */
export const typedFrameOf = (l: SoldLine): Record<string, unknown> => obj(l.metadata.own_frame ?? l.metadata.store_frame);

const SPEC_KEYS = ["brand", "model", "color", "eye_size", "bridge", "temple", "material"] as const;

const paidIds = (md: Record<string, unknown>) =>
  warrantiesOf(md)
    .filter((w) => !w.included)
    .map((w) => (w.id === LEGACY_WARRANTY_ID ? SEEDED_FRAME_WARRANTY_ID : w.id))
    .sort();

/**
 * The LIST price (cents, before the seller's discount) of the frame part of a store frame off the catalog: what was typed
 * at the till. The line keeps it discounted (`frame_price`); found again with the sale's own discount arithmetic.
 */
export function soldFrameListCents(l: SoldLine): number {
  const md = l.metadata;
  const goods = cents(md.list_price) - warrantiesOf(md).reduce((s, w) => s + w.price_cents, 0);
  if (obj(md.lens_config).design_code === "frame-only") return goods;
  const pct = Number(md.discount_pct) || 0;
  const frame = cents(md.frame_price);
  if (pct <= 0) return frame;
  if (pct >= 100) return goods;
  const guess = Math.round(frame / (1 - pct / 100));
  for (const c of [guess, guess - 1, guess + 1]) {
    if (c >= 0 && c <= goods && cents(discountLine({ frame: c / 100, lenses: (goods - c) / 100 }, pct).frame) === frame) return c;
  }
  return guess;
}

const dollarsIn = (v: unknown): number | undefined => (typeof v === "number" && Number.isInteger(v) && v >= 0 ? v / 100 : undefined);

/**
 * The line sent, completed with what was sold: whatever is not sent stays. `frame_price_cents` (list) and
 * `frame_cost_cents` override a store frame's `price` / `cost`. Returns a reason when they are not whole cents ≥ 0.
 */
export function correctionInput(sold: SoldLine, raw: PosLineInput & { frame_price_cents?: unknown; frame_cost_cents?: unknown }): { reason: string } | { input: PosLineInput } {
  if (raw.frame_price_cents !== undefined && raw.frame_price_cents !== null && dollarsIn(raw.frame_price_cents) === undefined) return { reason: "bad_store_frame_price" };
  if (raw.frame_cost_cents !== undefined && raw.frame_cost_cents !== null && dollarsIn(raw.frame_cost_cents) === undefined) return { reason: "bad_store_frame_cost" };
  const was = kindOfSold(sold);
  const kind = (raw.kind ?? was) as PosLine["kind"];
  const same = kind === was;
  const typed = typedFrameOf(sold);
  const input: PosLineInput = { ...raw, kind };
  if (same && raw.variant_id === undefined) input.variant_id = sold.variant_id ?? undefined;
  if (!raw.selection) input.selection = obj(sold.metadata.lens_config) as PosLineInput["selection"];
  if (same && raw.warranty_ids === undefined && raw.warranty === undefined) input.warranty_ids = paidIds(sold.metadata);
  // The stored description is «brand model · color · size — note» (ownFrameSummary): what is sent again is the note alone,
  // also when the panel preloads the whole line, so it is not composed twice.
  if (same && kind !== "frame") input.description = noteOf(raw.description === undefined ? (str(typed.description) ?? "") : String(raw.description ?? ""), typed) || undefined;
  const specs = Object.fromEntries(SPEC_KEYS.filter((k) => typed[k] !== undefined && typed[k] !== null).map((k) => [k, typed[k]]));
  if (kind === "own_frame" && same) input.own_frame = { ...specs, ...obj(raw.own_frame) };
  if (kind === "store_frame") {
    const price = dollarsIn(raw.frame_price_cents) ?? obj(raw.store_frame).price ?? (same ? soldFrameListCents(sold) / 100 : undefined);
    const cost = dollarsIn(raw.frame_cost_cents) ?? obj(raw.store_frame).cost ?? (same ? dollarsIn(typed.cost_cents) : undefined);
    input.store_frame = { ...(same ? specs : {}), ...obj(raw.store_frame), price, ...(cost === undefined ? {} : { cost }) };
  }
  return { input };
}

function noteOf(description: string, typed: Record<string, unknown>): string {
  const auto = ownFrameSummary(typed as unknown as OwnFrameSpecs);
  if (!auto) return description;
  if (description === auto) return "";
  return description.startsWith(`${auto} — `) ? description.slice(auto.length + 3) : description;
}

export interface LineDifference {
  /** Something that is priced changed: the line is quoted again. */
  priced: boolean;
  /** The description or specs of a typed frame, or a new photo: no money moves. */
  details: boolean;
  /** What the shop paid for a store frame off the catalog. */
  cost: boolean;
}

export const NO_DIFFERENCE: LineDifference = { priced: false, details: false, cost: false };

/** What differs between what was sold and the line sent (already completed by `correctionInput` and cleaned). */
export function lineDifference(sold: SoldLine, next: PosLine): LineDifference {
  const md = sold.metadata;
  const sel = obj(md.lens_config);
  const typed = typedFrameOf(sold);
  const was = kindOfSold(sold);
  const cost = next.kind === "store_frame" && typeof next.frame_cost_cents === "number" && (was !== "store_frame" || typed.cost_cents !== next.frame_cost_cents);
  let priced = was !== next.kind || (next.kind === "frame" && (sold.variant_id ?? null) !== next.variant_id);
  for (const k of ["design_code", "material_code", "photo_code", "ar_code"] as const) if (str(sel[k]) !== str(next.selection[k])) priced = true;
  if (next.selection.finish && str(sel.finish) !== next.selection.finish) priced = true;
  const before = paidIds(md);
  const included = new Set(warrantiesOf(md).filter((w) => w.included).map((w) => w.id));
  const after = (next.warranty_ids ?? (next.warranty ? [SEEDED_FRAME_WARRANTY_ID] : [])).filter((id) => !included.has(id)).sort();
  if (after.join("|") !== before.join("|")) priced = true;
  if (next.kind === "store_frame" && was === "store_frame" && next.frame_price_cents !== soldFrameListCents(sold)) priced = true;
  let details = Boolean(next.photo) && next.kind !== "frame";
  if (next.kind !== "frame" && was === next.kind) {
    const specs = obj(next.own_frame);
    if (next.description !== null && (str(typed.description) ?? (next.kind === "store_frame" ? str(sold.title) : null)) !== str(next.description)) details = true;
    if (SPEC_KEYS.some((k) => specs[k] !== undefined && specs[k] !== null && str(typed[k]) !== str(specs[k]))) details = true;
  }
  return { priced, details, cost };
}

/** The line with only its details and cost changed: every money field stays. */
export function detailedLine(sold: SoldLine, next: PosLine): SoldLine {
  const key = next.kind === "own_frame" ? "own_frame" : "store_frame";
  const was = typedFrameOf(sold);
  const specs = Object.fromEntries(Object.entries(obj(next.own_frame)).filter(([, v]) => v !== undefined && v !== null));
  const record = {
    ...was,
    ...specs,
    ...(next.description !== null ? { description: next.description } : {}),
    ...(next.kind === "store_frame" && typeof next.frame_cost_cents === "number" ? { cost_cents: next.frame_cost_cents } : {}),
  };
  return { ...sold, title: next.description || sold.title, metadata: { ...sold.metadata, [key]: record } };
}

export interface LineMoney {
  list_cents: number;
  tax_cents: number;
  total_cents: number;
  warranty_cents: number;
}

export function moneyOfLine(l: SoldLine): LineMoney {
  const qty = Math.max(1, l.quantity || 1);
  return {
    list_cents: cents(l.metadata.list_price ?? l.unit_price) * qty,
    tax_cents: cents(l.metadata.tax_amount) * qty,
    total_cents: cents(l.unit_price) * qty,
    warranty_cents: warrantiesOf(l.metadata).reduce((s, w) => s + w.price_cents * qty, 0),
  };
}

export interface SaleMoney extends LineMoney {
  discount_cents: number;
  paid_cents: number;
  insurance_cents: number;
  balance_cents: number;
}

/** The sale's figures after replacing lines: the old ones plus the difference of each changed line. */
export function correctedTotals(sale: SaleMoney, changed: ReadonlyArray<{ before: SoldLine; after: SoldLine }>): SaleMoney {
  const out: SaleMoney = { ...sale };
  for (const c of changed) {
    const a = moneyOfLine(c.before);
    const b = moneyOfLine(c.after);
    out.list_cents += b.list_cents - a.list_cents;
    out.tax_cents += b.tax_cents - a.tax_cents;
    out.total_cents += b.total_cents - a.total_cents;
    out.warranty_cents += b.warranty_cents - a.warranty_cents;
  }
  out.discount_cents = out.list_cents - (out.total_cents - out.tax_cents);
  out.balance_cents = out.total_cents - out.paid_cents - out.insurance_cents;
  return out;
}

export function lineView(l: SoldLine, changed: boolean) {
  const sel = obj(l.metadata.lens_config);
  const typed = typedFrameOf(l);
  const m = moneyOfLine(l);
  return {
    line_item_id: l.id,
    changed,
    kind: kindOfSold(l),
    variant_id: l.variant_id ?? null,
    title: frameName(l),
    // A store frame off the catalog: the list price typed for the frame, to preload the form.
    ...(kindOfSold(l) === "store_frame" ? { frame_list: soldFrameListCents(l) / 100 } : {}),
    variant_title: l.variant_title ?? null,
    description: str(typed.description),
    design_code: str(sel.design_code),
    material_code: str(sel.material_code),
    photo_code: str(sel.photo_code),
    ar_code: str(sel.ar_code),
    finish: str(sel.finish),
    frame: cents(l.metadata.frame_price) / 100,
    lenses: cents(l.metadata.lens_addon) / 100,
    list: m.list_cents / 100,
    tax: m.tax_cents / 100,
    total: m.total_cents / 100,
    warranties: warrantiesOf(l.metadata).map((w) => ({ id: w.id, name: w.name, months: w.months, price: w.price_cents / 100, included: w.included, expires_on: w.expires_on })),
  };
}

export const totalsView = (s: SaleMoney) => ({
  list: s.list_cents / 100,
  discount: s.discount_cents / 100,
  tax: s.tax_cents / 100,
  warranty: s.warranty_cents / 100,
  total: s.total_cents / 100,
  total_cents: s.total_cents,
  paid: s.paid_cents / 100,
  insurance: s.insurance_cents / 100,
  balance: s.balance_cents / 100,
});

const frameName = (l: SoldLine): string => {
  const typed = typedFrameOf(l);
  return [l.product_title || l.title || [typed.brand, typed.model].filter(Boolean).join(" "), l.product_title ? l.variant_title : null].filter(Boolean).join(" · ");
};

export interface Change {
  es: string;
  en: string;
  /** A cost figure: shown only to people who see costs. */
  cost?: boolean;
}

/** What changed on a line, in words (the lens codes are the price list's). */
export function describeChange(before: SoldLine, after: SoldLine): Change[] {
  const out: Change[] = [];
  const add = (es: string, en: string, a: string | null, b: string | null) => {
    if (a !== b) out.push({ es: `${es}: ${a ?? "ninguno"} → ${b ?? "ninguno"}`, en: `${en}: ${a ?? "none"} → ${b ?? "none"}` });
  };
  add("Montura", "Frame", frameName(before) || null, frameName(after) || null);
  const a = obj(before.metadata.lens_config);
  const b = obj(after.metadata.lens_config);
  const design = (v: unknown) => (v === "frame-only" ? "solo montura / frame only" : str(v));
  add("Lentes", "Lenses", design(a.design_code), design(b.design_code));
  add("Material", "Material", str(a.material_code), str(b.material_code));
  add("Fotocromático", "Photochromic", str(a.photo_code), str(b.photo_code));
  add("Antirreflejo", "Anti-reflective", str(a.ar_code), str(b.ar_code));
  add("Acabado", "Finish", str(a.finish), str(b.finish));
  const [c0, c1] = [typedFrameOf(before).cost_cents, typedFrameOf(after).cost_cents];
  if (after.metadata.kind === "store-frame" && typeof c1 === "number" && c0 !== c1) {
    const m = (v: unknown, none: string) => (typeof v === "number" ? `$${(v / 100).toFixed(2)}` : none);
    out.push({ es: `Costo de la montura: ${m(c0, "sin definir")} → ${m(c1, "sin definir")}`, en: `Frame cost: ${m(c0, "not set")} → ${m(c1, "not set")}`, cost: true });
  }
  const had = warrantiesOf(before.metadata);
  const has = warrantiesOf(after.metadata);
  for (const w of had) if (!has.some((x) => x.name.es === w.name.es)) out.push({ es: `Garantía quitada: ${w.name.es}`, en: `Warranty removed: ${w.name.en}` });
  for (const w of has) if (!had.some((x) => x.name.es === w.name.es)) out.push({ es: `Garantía añadida: ${w.name.es}`, en: `Warranty added: ${w.name.en}` });
  const [x, y] = [moneyOfLine(before).total_cents, moneyOfLine(after).total_cents];
  if (x !== y) out.push({ es: `Precio de la línea: $${(x / 100).toFixed(2)} → $${(y / 100).toFixed(2)}`, en: `Line price: $${(x / 100).toFixed(2)} → $${(y / 100).toFixed(2)}` });
  return out;
}
