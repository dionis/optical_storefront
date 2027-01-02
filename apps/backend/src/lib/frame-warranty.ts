/**
 * F26 · «Garantías» — the one engine of every warranty the till sells. Pure; no I/O.
 *
 * The store owner keeps a CATALOG of warranties (table `pos_warranty`, lib/warranty-data.ts): a name, what it goes on
 * (`applies_to`: a store frame, an anti-reflective coating, the lenses), price, months, whether it is taxable, the ticket's
 * small print and the stores that sell it. A sale line carries `warranty_ids`. Money rules (the ones of F24, on the SUM of the
 * line's list):
 *
 *   - Never discounted (neither the seller's % nor a promotion), not counted for the minimum price, not part of `frame` or
 *     `lenses`. `list` = frame + lenses + warranties and `unit_price` = frame and lenses after the discount + warranties + tax,
 *     so `discount = list − (total − tax)` still holds (lib/pos-data.ts quoteSale).
 *   - Tax only on the ones declared `taxable` (rate `frame_tax_rate`).
 *   - Stored on the line (`metadata.warranties`) as a FIXED PICTURE: name, price, dates and the small print already filled in,
 *     so a reprint never changes when the catalog is edited or a warranty deleted.
 *
 * Sales made before F26 carry `metadata.warranty` (F24, the frame warranty alone): `warrantiesOf` reads it as one «frame»
 * entry with F24's name and default text.
 *
 * INCLUDED warranties (`included: true`, e.g. the maker's on a catalog frame) are free, are never offered as a choice and attach
 * THEMSELVES to every line they fit. They never add to any money figure.
 *
 * Reasons (422): `warranty_not_found`, `warranty_not_in_store`, `warranty_not_allowed`.
 */

export const WARRANTY_PRICE_MAX_CENTS = 100000;
export const WARRANTY_MONTHS_MIN = 1;
export const WARRANTY_MONTHS_MAX = 60;
export const WARRANTY_NAME_MAX = 40;
/** The ticket reserves room for this much small print per warranty (per language). */
export const WARRANTY_TEXT_MAX = 240;
/** Warranties on one line: far more than a ticket shows, only a guard. */
export const WARRANTIES_PER_LINE_MAX = 10;
/** The only markers the text may use; anything else between braces is left as written (never an error). */
export const WARRANTY_MARKERS = ["{months}", "{price}", "{expires}"] as const;

/** `catalog_frame` is only for included warranties (the maker's: never an off-catalog or the customer's frame). */
export const WARRANTY_APPLIES_TO = ["frame", "ar", "lenses", "catalog_frame"] as const;
export type WarrantyAppliesTo = (typeof WARRANTY_APPLIES_TO)[number];

export interface Bi {
  es: string;
  en: string;
}

/** A warranty of the catalog. */
export interface CatalogWarranty {
  id: string;
  name: Bi;
  applies_to: WarrantyAppliesTo;
  price_cents: number;
  months: number;
  taxable: boolean;
  text: Bi;
  is_active: boolean;
  /** Stores that sell it; null = every store. */
  establishment_ids: string[] | null;
  sort_order: number;
  /** Comes with the product: free, attached by itself to every line it fits. */
  included: boolean;
}

/** The catalog row the migration seeds from F24's setting. */
export const SEEDED_FRAME_WARRANTY_ID = "poswar_f24_frame";

/** What F24 called it, for the sales made with it (and the row the migration seeds). */
export const LEGACY_WARRANTY_ID = "legacy-frame";
export const LEGACY_WARRANTY_NAME: Bi = { es: "Garantía de montura", en: "Frame warranty" };
export const DEFAULT_WARRANTY_TEXT: Bi = {
  es: "Garantía de {months} meses sobre la montura, pagada ({price}). Vigente hasta el {expires}. Incluye mantenimiento y cambio según las condiciones de la tienda; no cubre pérdida ni daño intencional.",
  en: "{months}-month frame warranty, paid ({price}). Valid until {expires}. Includes maintenance and replacement under the store's terms; loss and intentional damage are not covered.",
};

const obj = (v: unknown): Record<string, unknown> => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {});
const intIn = (v: unknown, min: number, max: number): number | null => {
  const n = typeof v === "string" && v.trim() !== "" ? Number(v) : v;
  return typeof n === "number" && Number.isInteger(n) && n >= min && n <= max ? n : null;
};
const biOf = (v: unknown): Bi => {
  const r = obj(v);
  const es = typeof r.es === "string" ? r.es : "";
  const en = typeof r.en === "string" ? r.en : "";
  return { es: es || en, en: en || es };
};

// ---------------------------------------------------------------------------
// The catalog (contract C1)
// ---------------------------------------------------------------------------

/** A text written in one language only reads the same in the other. */
const bothLangs = (t: Bi): Bi => ({ es: t.es || t.en, en: t.en || t.es });

/** A stored row → a clean warranty. A row without a price is never active. */
export function normalizeWarranty(row: unknown): CatalogWarranty {
  const r = obj(row);
  const included = r.included === true;
  const price = included ? 0 : (intIn(r.price_cents, 0, WARRANTY_PRICE_MAX_CENTS) ?? 0);
  const stores = Array.isArray(r.establishment_ids) ? (r.establishment_ids as unknown[]).filter((s): s is string => typeof s === "string" && Boolean(s)) : null;
  return {
    id: String(r.id ?? ""),
    name: bothLangs(biOf(r.name)),
    applies_to: (WARRANTY_APPLIES_TO as readonly string[]).includes(String(r.applies_to)) ? (r.applies_to as WarrantyAppliesTo) : "frame",
    price_cents: price,
    months: intIn(r.months, WARRANTY_MONTHS_MIN, WARRANTY_MONTHS_MAX) ?? 12,
    taxable: r.taxable === true,
    text: bothLangs(biOf(r.text)),
    is_active: r.is_active === true && (included || price > 0),
    establishment_ids: stores && stores.length ? stores : null,
    sort_order: Number(r.sort_order) || 0,
    included,
  };
}

export type WarrantyInputReason =
  | "bad_warranty"
  | "bad_warranty_stores"
  | "warranty_name_required"
  | "warranty_name_too_long"
  | "warranty_text_required"
  | "warranty_text_too_long"
  | "warranty_price_required"
  | "included_must_be_free";

export type WarrantyFields = Omit<CatalogWarranty, "id">;

/**
 * The owner's create or edit → the whole warranty as it would be saved, or why not. `current` null = create: name, what it goes
 * on, price, months and text are needed; an edit changes only what it sends (one language of name / text is enough). It can
 * never end up active without a price.
 */
export function cleanWarrantyInput(body: unknown, current: CatalogWarranty | null, knownStores: ReadonlyArray<string>): { fields: WarrantyFields } | { reason: WarrantyInputReason } {
  if (!body || typeof body !== "object" || Array.isArray(body)) return { reason: "bad_warranty" };
  const b = body as Record<string, unknown>;
  const base: WarrantyFields = current
    ? { ...current }
    : { name: { es: "", en: "" }, applies_to: "frame", price_cents: 0, months: 12, taxable: false, text: { es: "", en: "" }, is_active: true, establishment_ids: null, sort_order: 0, included: false };
  const out: WarrantyFields = { ...base, name: { ...base.name }, text: { ...base.text } };
  if (!current && b.applies_to === undefined) return { reason: "bad_warranty" };

  for (const [field, max, required, tooLong] of [
    ["name", WARRANTY_NAME_MAX, "warranty_name_required", "warranty_name_too_long"],
    ["text", WARRANTY_TEXT_MAX, "warranty_text_required", "warranty_text_too_long"],
  ] as const) {
    if (b[field] !== undefined) {
      if (!b[field] || typeof b[field] !== "object" || Array.isArray(b[field])) return { reason: "bad_warranty" };
      const sent = b[field] as Record<string, unknown>;
      for (const lang of ["es", "en"] as const) {
        const v = sent[lang];
        if (v === undefined) continue;
        if (typeof v !== "string") return { reason: required };
        if (v.trim().length > max) return { reason: tooLong };
        out[field][lang] = v.trim();
      }
    }
    // Written in one language only: both carry those words (owner, 29-Dec-2026), so no ticket prints an empty warranty.
    if (!out[field].es && !out[field].en) return { reason: required };
    out[field] = { es: out[field].es || out[field].en, en: out[field].en || out[field].es };
  }
  if (b.applies_to !== undefined) {
    if (!(WARRANTY_APPLIES_TO as readonly unknown[]).includes(b.applies_to)) return { reason: "bad_warranty" };
    out.applies_to = b.applies_to as WarrantyAppliesTo;
  }
  for (const [k, min, max] of [
    ["price_cents", 0, WARRANTY_PRICE_MAX_CENTS],
    ["months", WARRANTY_MONTHS_MIN, WARRANTY_MONTHS_MAX],
    ["sort_order", 0, 100000],
  ] as const) {
    if (b[k] === undefined) continue;
    const n = intIn(b[k], min, max);
    if (n === null) return { reason: "bad_warranty" };
    out[k] = n;
  }
  for (const k of ["taxable", "is_active", "included"] as const) {
    if (b[k] === undefined) continue;
    if (typeof b[k] !== "boolean") return { reason: "bad_warranty" };
    out[k] = b[k] as boolean;
  }
  if (b.establishment_ids !== undefined) {
    if (b.establishment_ids === null) out.establishment_ids = null;
    else {
      const ids = b.establishment_ids;
      if (!Array.isArray(ids) || !ids.length || !ids.every((s) => typeof s === "string" && knownStores.includes(s))) return { reason: "bad_warranty_stores" };
      out.establishment_ids = [...new Set(ids as string[])];
    }
  }
  if (out.included && out.price_cents > 0) return { reason: "included_must_be_free" };
  if (!out.included && out.applies_to === "catalog_frame") return { reason: "bad_warranty" };
  if (out.included) out.taxable = false;
  if (out.is_active && !out.included && out.price_cents <= 0) return { reason: "warranty_price_required" };
  return { fields: out };
}

export const sellsIn = (w: Pick<CatalogWarranty, "establishment_ids">, storeId: string): boolean => w.establishment_ids === null || w.establishment_ids.includes(storeId);

export const byOrder = (a: CatalogWarranty, b: CatalogWarranty): number => a.sort_order - b.sort_order;

const inForce = (w: CatalogWarranty): boolean => w.is_active && (w.included || w.price_cents > 0);

/** Included first, then the paid ones; each group in the catalog's order. */
const includedFirst = (a: CatalogWarranty, b: CatalogWarranty): number => Number(b.included) - Number(a.included) || byOrder(a, b);

/** The active warranties of a store (included and paid), in the catalog's order. */
export function warrantiesForStore(catalog: ReadonlyArray<CatalogWarranty>, storeId: string): CatalogWarranty[] {
  return catalog.filter((w) => inForce(w) && sellsIn(w, storeId)).sort(byOrder);
}

// ---------------------------------------------------------------------------
// The quote (contract C2)
// ---------------------------------------------------------------------------

/** What a priced warranty is on a quoted line (cents). */
export interface QuotedWarranty {
  id: string;
  applies_to: WarrantyAppliesTo;
  name: Bi;
  months: number;
  price_cents: number;
  tax_cents: number;
  included: boolean;
}

/** A line as the warranties see it. */
export interface WarrantyLine {
  kind: "frame" | "own_frame" | "store_frame";
  isCase?: boolean;
  design_code?: string | null;
  ar_code?: string | null;
}

/** True when the line's lenses carry an anti-reflective coating. */
export const hasArCoating = (l: { design_code?: string | null; ar_code?: string | null }): boolean => Boolean(l.ar_code) && Boolean(l.design_code) && l.design_code !== "frame-only";

/** `catalog_frame`: a catalog frame. `frame`: a frame of the store (never the customer's, never a case). `ar`: lenses with a coating. `lenses`: a line with lenses. */
export function warrantyFits(appliesTo: WarrantyAppliesTo, line: WarrantyLine): boolean {
  if (appliesTo === "catalog_frame") return line.kind === "frame" && !line.isCase;
  if (appliesTo === "frame") return line.kind !== "own_frame" && !line.isCase;
  if (appliesTo === "ar") return hasArCoating(line);
  return Boolean(line.design_code) && line.design_code !== "frame-only";
}

export type WarrantyRefusal = "warranty_not_found" | "warranty_not_in_store" | "warranty_not_allowed";
export type LineWarrantiesVerdict = { ok: true; warranties: QuotedWarranty[]; chosen: CatalogWarranty[] } | { ok: false; reason: WarrantyRefusal };

/**
 * The warranties of one line: every included one that fits, plus what was asked for. `ids` = what the till asked for; `frameFlag` = the F24 form `warranty: true` (only read without
 * `ids`): the first active frame warranty of the store. `taxRate` is the store's `frame_tax_rate`; each tax is rounded once.
 */
export function lineWarranties(args: {
  ids?: ReadonlyArray<string> | null;
  frameFlag?: boolean;
  catalog: ReadonlyArray<CatalogWarranty>;
  storeId: string;
  line: WarrantyLine;
  taxRate: number;
}): LineWarrantiesVerdict {
  const { catalog, storeId, line } = args;
  let ids = args.ids ?? null;
  if (!ids && args.frameFlag) {
    const frames = catalog.filter((w) => w.applies_to === "frame" && !w.included && inForce(w)).sort(byOrder);
    const first = frames.find((w) => sellsIn(w, storeId));
    if (!first) return { ok: false, reason: frames.length ? "warranty_not_in_store" : "warranty_not_found" };
    ids = [first.id];
  }
  const chosen: CatalogWarranty[] = [];
  for (const id of ids ?? []) {
    const w = catalog.find((c) => c.id === id);
    if (!w || !inForce(w)) return { ok: false, reason: "warranty_not_found" };
    if (!sellsIn(w, storeId)) return { ok: false, reason: "warranty_not_in_store" };
    if (!warrantyFits(w.applies_to, line)) return { ok: false, reason: "warranty_not_allowed" };
    chosen.push(w);
  }
  for (const w of catalog) {
    if (w.included && inForce(w) && sellsIn(w, storeId) && warrantyFits(w.applies_to, line) && !chosen.some((c) => c.id === w.id)) chosen.push(w);
  }
  chosen.sort(includedFirst);
  const rate = Number.isFinite(args.taxRate) && args.taxRate > 0 ? args.taxRate : 0;
  return {
    ok: true,
    chosen,
    warranties: chosen.map((w) => ({
      id: w.id,
      applies_to: w.applies_to,
      name: { ...w.name },
      months: w.months,
      price_cents: w.included ? 0 : w.price_cents,
      tax_cents: !w.included && w.taxable && rate > 0 ? Math.round((w.price_cents / 100) * rate * 100) : 0,
      included: w.included,
    })),
  };
}

/** All the warranties of a line together: price and tax (cents). */
export function lineWarrantyCents(l: { warranties?: ReadonlyArray<{ price_cents: number; tax_cents: number }> | null }): { price_cents: number; tax_cents: number } {
  return (l.warranties ?? []).reduce((s, w) => ({ price_cents: s.price_cents + w.price_cents, tax_cents: s.tax_cents + w.tax_cents }), { price_cents: 0, tax_cents: 0 });
}

/**
 * What a discount (and its approval, and a promotion's minimum) is measured on: the quote WITHOUT the warranties — the list and
 * the total (their own tax out too) of frame + lenses. A 10 % discount stays 10 % of this. Pure.
 */
export function discountBase(quote: { list_cents: number; total_cents: number; lines: ReadonlyArray<{ warranties?: ReadonlyArray<QuotedWarranty> | null }> }): { list_cents: number; total_cents: number } {
  const sum = lineWarrantyCents({ warranties: (quote.lines ?? []).flatMap((l) => l.warranties ?? []) });
  return { list_cents: quote.list_cents - sum.price_cents, total_cents: quote.total_cents - sum.price_cents - sum.tax_cents };
}

// ---------------------------------------------------------------------------
// The books
// ---------------------------------------------------------------------------

/**
 * The warranty money of a line in the books. `total` and `tax` are the line's (cents); `warranty` and `warrantyTax` are its
 * warranties added up. `warrantyUntaxed` is the part of `warranty` that carries no tax although another part does. A line is
 * «taxable» (sales-tax return) for the goods when it carries tax that is not the warranties', and for a warranty when that one
 * carries tax of its own. Returns the net (total − tax) of the line that was taxed.
 */
export function taxableNetCents(l: { total_cents: number; tax_cents: number; warranty_cents?: number; warranty_tax_cents?: number; warranty_untaxed_cents?: number }): number {
  const w = Math.max(0, l.warranty_cents ?? 0);
  const wTax = Math.max(0, l.warranty_tax_cents ?? 0);
  const goodsNet = l.total_cents - l.tax_cents - w;
  const goodsTax = l.tax_cents - wTax;
  return (goodsTax > 0 ? goodsNet : 0) + (wTax > 0 ? w - Math.max(0, l.warranty_untaxed_cents ?? 0) : 0);
}

/** The warranty money of an order line's metadata (F26 list, or the F24 single one), per unit. Lenient: only the money. */
export function metadataWarrantyMoney(md: Record<string, unknown>): Array<{ price_cents: number; tax_cents: number }> {
  const raw = Array.isArray(md.warranties) ? md.warranties : md.warranty ? [md.warranty] : [];
  return raw.map((x) => {
    const w = obj(x);
    return { price_cents: Math.max(0, Math.round(Number(w.price_cents) || 0)), tax_cents: Math.max(0, Math.round(Number(w.tax_cents) || 0)) };
  });
}

// ---------------------------------------------------------------------------
// Dates and small print
// ---------------------------------------------------------------------------

/**
 * The day `months` calendar months after `startYmd` (`YYYY-MM-DD`); the last day of the month when that day does not exist
 * (31 Jan + 1 month = 28 Feb, or 29 Feb in a leap year; 29 Feb + 12 months = 28 Feb). Null for a start that is not a real
 * date or for months that are not a whole number ≥ 0.
 */
export function expiresOn(startYmd: unknown, months: unknown): string | null {
  if (typeof startYmd !== "string") return null;
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(startYmd.trim());
  if (!m || typeof months !== "number" || !Number.isInteger(months) || months < 0) return null;
  const y = Number(m[1]);
  const mo = Number(m[2]);
  const d = Number(m[3]);
  if (mo < 1 || mo > 12 || d < 1 || d > new Date(Date.UTC(y, mo, 0)).getUTCDate()) return null;
  const total = y * 12 + (mo - 1) + months;
  const ty = Math.floor(total / 12);
  const tm = (total % 12) + 1;
  const last = new Date(Date.UTC(ty, tm, 0)).getUTCDate();
  const pad = (n: number, w: number) => String(n).padStart(w, "0");
  return `${pad(ty, 4)}-${pad(tm, 2)}-${pad(Math.min(d, last), 2)}`;
}

const MONTHS = {
  es: ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"],
  en: ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"],
} as const;

/** `2027-12-20` → «20 dic 2027» / “Dec 20, 2027”; anything else comes back as it was. */
export function formatWarrantyDate(ymd: string, lang: "es" | "en"): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(ymd);
  if (!m || Number(m[2]) < 1 || Number(m[2]) > 12) return ymd;
  const name = MONTHS[lang][Number(m[2]) - 1];
  return lang === "es" ? `${Number(m[3])} ${name} ${m[1]}` : `${name} ${Number(m[3])}, ${m[1]}`;
}

export const formatWarrantyPrice = (cents: number): string => `$${(Math.round(cents) / 100).toFixed(2)}`;

/** Fills `{months}`, `{price}` and `{expires}`; any other `{…}` stays as written, and nothing here can throw. */
export function fillWarrantyText(template: string, v: { months: number; price_cents: number; expires_on: string }, lang: "es" | "en"): string {
  const values: Record<string, string> = { months: String(v.months), price: formatWarrantyPrice(v.price_cents), expires: formatWarrantyDate(v.expires_on, lang) };
  return String(template ?? "").replace(/\{(months|price|expires)\}/g, (_all, key: string) => values[key]);
}

const filled = (t: Bi, v: { months: number; price_cents: number; expires_on: string }): Bi => ({ es: fillWarrantyText(t.es, v, "es"), en: fillWarrantyText(t.en, v, "en") });

// ---------------------------------------------------------------------------
// What is stored on the line, and read back
// ---------------------------------------------------------------------------

/** One entry of `metadata.warranties`: the fixed picture of what was sold. */
export interface StoredWarranty extends QuotedWarranty {
  starts_on: string;
  expires_on: string;
  /** The small print already filled in; null only on an F24 sale (filled when read). */
  text: Bi | null;
}

/**
 * The `metadata.warranties` of every line of a sale. The small print is filled once per warranty with `{price}` = what the
 * whole sale paid for it (a warranty on two lines prints one note), so every line carries the same words.
 */
export function storedSaleWarranties(lines: ReadonlyArray<ReadonlyArray<QuotedWarranty>>, terms: Readonly<Record<string, Bi>>, startsOn: string): StoredWarranty[][] {
  const paid = new Map<string, number>();
  for (const w of lines.flat()) paid.set(w.id, (paid.get(w.id) ?? 0) + w.price_cents);
  return lines.map((line) =>
    line.flatMap((w) => {
      const end = expiresOn(startsOn, w.months);
      if (!end) return [];
      const text = filled(terms[w.id] ?? { es: "", en: "" }, { months: w.months, price_cents: paid.get(w.id) ?? w.price_cents, expires_on: end });
      return [{ ...w, starts_on: startsOn, expires_on: end, text }];
    })
  );
}

const ymd = (v: unknown) => (typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : null);

function storedEntry(raw: unknown, legacy: boolean): StoredWarranty | null {
  if (!raw || typeof raw !== "object") return null;
  const w = raw as Record<string, unknown>;
  const months = Number(w.months);
  const price = Number(w.price_cents);
  const tax = w.tax_cents === undefined || w.tax_cents === null ? 0 : Number(w.tax_cents);
  const starts = ymd(w.starts_on);
  const ends = ymd(w.expires_on);
  if (!Number.isInteger(months) || months < 1 || !Number.isInteger(price) || price < 0 || !Number.isInteger(tax) || tax < 0 || !starts || !ends) return null;
  const money = { months, price_cents: price, tax_cents: tax, starts_on: starts, expires_on: ends };
  if (legacy) return { id: LEGACY_WARRANTY_ID, applies_to: "frame", name: { ...LEGACY_WARRANTY_NAME }, ...money, included: false, text: null };
  const appliesTo = (WARRANTY_APPLIES_TO as readonly string[]).includes(String(w.applies_to)) ? (w.applies_to as WarrantyAppliesTo) : "frame";
  return { id: String(w.id ?? ""), applies_to: appliesTo, name: biOf(w.name), ...money, included: w.included === true, text: biOf(w.text) };
}

/**
 * What comes with the product at no charge (the maker's warranty on a catalog frame, any other the owner marks «included») and
 * is NOT frozen on the line: a sale made before the catalog existed, or before the owner added that warranty. The ticket shows it
 * counted from the day of the sale (owner, 29-Dec-2026: «deja la garantía preparada en los tickets»). Free, so no figure of the
 * sale moves; a copy frozen on the line always wins (the caller drops the ids already stored). Pure.
 */
export function includedForEarlierLine(metadata: unknown, catalog: ReadonlyArray<CatalogWarranty>, storeId: string, line: WarrantyLine, soldOn: string): StoredWarranty[] {
  void metadata;
  return catalog
    .filter((w) => w.included && inForce(w) && sellsIn(w, storeId) && warrantyFits(w.applies_to, line))
    .sort(byOrder)
    .flatMap((w) => {
      const end = expiresOn(soldOn, w.months);
      if (!end) return [];
      const text = filled(w.text, { months: w.months, price_cents: 0, expires_on: end });
      return [{ id: w.id, applies_to: w.applies_to, name: { ...w.name }, months: w.months, price_cents: 0, tax_cents: 0, included: true, starts_on: soldOn, expires_on: end, text }];
    });
}

/** The warranties of an order line as stored (F26 `metadata.warranties`, or F24 `metadata.warranty`); broken entries are dropped. */
export function warrantiesOf(metadata: unknown): StoredWarranty[] {
  const md = obj(metadata);
  const list = Array.isArray(md.warranties) ? md.warranties.map((x) => storedEntry(x, false)) : [storedEntry(md.warranty, true)];
  return list.filter((w): w is StoredWarranty => w !== null);
}

export interface WarrantyNote {
  name: Bi;
  text: Bi;
}

/**
 * The small print of a sale: one note per warranty, however many lines have it. F26 entries bring their words; F24 ones are
 * filled here with F24's default text and the sum of their price (as F24 printed it).
 */
export function warrantyNotes(entries: ReadonlyArray<StoredWarranty>): WarrantyNote[] {
  const groups = new Map<string, StoredWarranty[]>();
  for (const w of [...entries].sort((a, b) => Number(b.included) - Number(a.included))) groups.set(w.id, [...(groups.get(w.id) ?? []), w]);
  return [...groups.values()].map((g) => ({
    name: { ...g[0].name },
    text:
      g[0].text ??
      filled(DEFAULT_WARRANTY_TEXT, {
        months: Math.max(...g.map((w) => w.months)),
        price_cents: g.reduce((s, w) => s + w.price_cents, 0),
        expires_on: g.map((w) => w.expires_on).sort().at(-1) as string,
      }),
  }));
}
