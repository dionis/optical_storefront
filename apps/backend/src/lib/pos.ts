/**
 * Point-of-sale rules. Pure — no I/O; the sale itself (cart, payment, Medusa
 * order, number) is in pos-data.ts.
 *
 * Every validator returns a reason code (the panel shows
 * `adm.err.pos.<reason>`) or the cleaned value — never prose.
 */
import { cleanClinical, type Clinical } from "./visual-acuity";
import { FIELD_LIMITS, isValidEmail, isValidName, isValidPhone, isValidUsZip } from "./field-rules";
import { parseLensFinish, type LensFinish } from "./lens-finish";
import { WARRANTIES_PER_LINE_MAX } from "./frame-warranty";

/** `Op2-000147`: the store's code and its own six-digit sequence. */
export function saleNumber(storeCode: string, seq: number): string {
  return `${storeCode}-${String(seq).padStart(6, "0")}`;
}

/**
 * Calendar date (`YYYY-MM-DD`) of an instant *in the store's timezone*.
 *
 * The server runs in UTC, so `date.toISOString().slice(0, 10)` is already
 * "tomorrow" from 6–7 pm in Texas: a sale made on the evening of the 4th got
 * promised and numbered as if it were the 5th. Every date the customer or the
 * lab reads must go through here with the tenant's timezone.
 */
export function localDateISO(at: Date, timeZone: string): string {
  let fmt: Intl.DateTimeFormat;
  try {
    fmt = new Intl.DateTimeFormat("en-US", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" });
  } catch {
    // A misspelt GSHEET_TIMEZONE must not stop every sale: UTC, as before.
    fmt = new Intl.DateTimeFormat("en-US", { timeZone: "UTC", year: "numeric", month: "2-digit", day: "2-digit" });
  }
  const parts = fmt.formatToParts(at);
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? "";
  return `${get("year")}-${get("month")}-${get("day")}`;
}

/** Calendar year of an instant in the store's timezone (sequence numbers that reset yearly). */
export function localYear(at: Date, timeZone: string): number {
  return Number(localDateISO(at, timeZone).slice(0, 4));
}

/**
 * Date the lab promises, `businessDays` business days after the sale, counted
 * on the store's calendar (not the server's). Weekends are skipped; holidays
 * are not (no calendar is configured — same rule as the web's
 * `addBusinessDays` in order-status.ts). Zero days = the store's date of the sale.
 */
export function promisedDate(saleAt: Date, timeZone: string, businessDays: number): string {
  // Anchor at noon UTC of the store's local date so adding whole days can
  // never slip across midnight into another calendar day.
  const [y, m, d] = localDateISO(saleAt, timeZone).split("-").map(Number);
  const out = new Date(Date.UTC(y, m - 1, d, 12));
  let left = businessDays;
  while (left > 0) {
    out.setUTCDate(out.getUTCDate() + 1);
    const dow = out.getUTCDay();
    if (dow !== 0 && dow !== 6) left -= 1;
  }
  return out.toISOString().slice(0, 10);
}

/** Codes of the seeded methods; anything else was added by the owner. */
export const BUILTIN_METHOD_CODES = ["debit", "credit", "zelle", "cash", "insurance"] as const;

export const toCents = (v: unknown): number => Math.round(Number(v) * 100);

/** Whether a panel user may sell in (and look at the sales of) a store. */
export function canSellAt(
  scope: { is_admin: boolean; role: string | null; establishment_ids: string[] | null },
  establishmentId: string
): boolean {
  if (scope.is_admin) return true;
  if (!scope.role) return false;
  return scope.establishment_ids === null || scope.establishment_ids.includes(establishmentId);
}

/** Stores a user may sell in, out of the active ones. */
export function sellableStores<T extends { id: string; is_active: boolean }>(
  scope: { is_admin: boolean; role: string | null; establishment_ids: string[] | null },
  stores: T[]
): T[] {
  return stores.filter((s) => s.is_active && canSellAt(scope, s.id));
}

/** A catalog variant's codes, as the frame search reads them. */
export interface VariantCodes {
  id: string;
  product_id: string;
  sku?: string | null;
  barcode?: string | null;
  ean?: string | null;
  upc?: string | null;
}

/**
 * Frames found by code (UPC/SKU on the tag, barcode, EAN): the products in
 * order — an exact code (what a scanner sends) before a partial one (what a
 * seller types from the tag) — and, per product, the colours whose code
 * matched, exact first. Case-insensitive.
 */
export function rankCodeMatches(variants: VariantCodes[], term: string): { productIds: string[]; matched: Map<string, string[]> } {
  const q = term.trim().toLowerCase();
  const scored: Array<{ v: VariantCodes; exact: boolean }> = [];
  for (const v of variants) {
    const codes = [v.sku, v.barcode, v.ean, v.upc].filter((c): c is string => Boolean(c)).map((c) => c.toLowerCase());
    if (codes.some((c) => c === q)) scored.push({ v, exact: true });
    else if (q && codes.some((c) => c.includes(q))) scored.push({ v, exact: false });
  }
  scored.sort((a, b) => Number(b.exact) - Number(a.exact));
  const productIds: string[] = [];
  const matched = new Map<string, string[]>();
  for (const { v } of scored) {
    if (!matched.has(v.product_id)) {
      matched.set(v.product_id, []);
      productIds.push(v.product_id);
    }
    const list = matched.get(v.product_id)!;
    if (!list.includes(v.id)) list.push(v.id);
  }
  return { productIds, matched };
}

/** How much a till has been used: what stops it from being deleted or deactivated. */
export interface TerminalUsage {
  sales: number;
  cash_sessions: number;
  /** Cash register open right now on this till. */
  open_cash: number;
  approvals: number;
  /** Seller records assigned to this till (any state) and, of them, the active ones. */
  sellers: number;
  active_sellers: number;
}

export const EMPTY_TERMINAL_USAGE: TerminalUsage = { sales: 0, cash_sessions: 0, open_cash: 0, approvals: 0, sellers: 0, active_sellers: 0 };

export type TerminalChangeReason = "last_terminal" | "terminal_in_use" | "terminal_has_sellers" | "terminal_cash_open";

/**
 * A till can be DELETED only if nothing ever pointed at it — sales, registers
 * and approvals keep its id forever, and so does a seller record — and the
 * store keeps at least one other till (every store sells from one).
 * `siblings` = the store's live tills, this one included.
 */
export function terminalDeleteProblem(
  terminal: { id: string },
  siblings: Array<{ id: string; is_active: boolean }>,
  usage: TerminalUsage
): TerminalChangeReason | null {
  if (!siblings.some((s) => s.id !== terminal.id)) return "last_terminal";
  if (usage.sellers > 0) return "terminal_has_sellers";
  if (usage.sales + usage.cash_sessions + usage.approvals > 0) return "terminal_in_use";
  return null;
}

/**
 * A till can be DEACTIVATED unless it is the store's last active one, an
 * active seller sells from it (they would be locked out), or its register is
 * still open (close it first, so the cash is counted).
 */
export function terminalDeactivateProblem(
  terminal: { id: string },
  siblings: Array<{ id: string; is_active: boolean }>,
  usage: TerminalUsage
): TerminalChangeReason | null {
  if (!siblings.some((s) => s.id !== terminal.id && s.is_active)) return "last_terminal";
  if (usage.active_sellers > 0) return "terminal_has_sellers";
  if (usage.open_cash > 0) return "terminal_cash_open";
  return null;
}

/** The seller record behind a user with the `seller` role (StaffScope.seller). */
export interface CounterSeller {
  id: string;
  code: string;
  active: boolean;
  establishment_id: string | null;
  terminal_id: string | null;
}

export type SellerTillReason = "seller_not_linked" | "seller_inactive" | "seller_wrong_till";

/**
 * A user with the `seller` role sells only as their seller record says: that
 * record active, from its store and its one till. Other roles are not bound to
 * a till (a manager covers whichever is free). Null = may sell there.
 */
export function sellerTillProblem(
  scope: { is_admin: boolean; role: string | null; seller?: CounterSeller | null },
  establishmentId: string | null,
  terminalId: string | null
): SellerTillReason | null {
  if (scope.is_admin || scope.role !== "seller") return null;
  const s = scope.seller;
  if (!s) return "seller_not_linked";
  if (!s.active || !s.establishment_id || !s.terminal_id) return "seller_inactive";
  if (establishmentId !== s.establishment_id || terminalId !== s.terminal_id) return "seller_wrong_till";
  return null;
}

// ---------------------------------------------------------------------------
// Customer
// ---------------------------------------------------------------------------

export interface PosCustomerInput {
  first_name?: unknown;
  last_name?: unknown;
  email?: unknown;
  phone?: unknown;
  birth_date?: unknown;
  address?: {
    address_1?: unknown;
    city?: unknown;
    province?: unknown;
    postal_code?: unknown;
    country_code?: unknown;
  } | null;
}

export interface PosCustomer {
  /** "" when not given yet (lenient sale: completed later from the sale, see `missingCustomerData`). */
  first_name: string;
  last_name: string;
  /** "" when the patient gave none (optional at the counter). */
  email: string;
  /** "" when not given yet (lenient sale). */
  phone: string;
  /** YYYY-MM-DD, or null: the counter only requires the contact data (owner's decision, same rule as `customerProblems` in the panel). */
  birth_date: string | null;
  /** Only for shipping; optional (owner's decision). */
  address: { address_1: string; city: string; province: string | null; postal_code: string; country_code: string } | null;
}

const text = (v: unknown, max: number): string => (typeof v === "string" ? v.trim().slice(0, max) : "");

/**
 * The customer data the owner asked for: full name and phone, required; the
 * EMAIL is optional at the counter (owner, 11-nov-2026: «solo es obligatorio
 * el email para la tienda online») — validated when given, "" when not — and
 * required only with `requireEmail` (a sale made in THE online store, whose
 * receipts and stage notices travel by mail); the birth date only validated when given (the panel treats it as
 * optional — `customerProblems` in src/data/fieldRules.js — and both sides
 * must agree, or the sale fails at the very last step); the address only
 * when the glasses are shipped.
 */
export function cleanCustomer(
  input: PosCustomerInput | null | undefined,
  now = new Date(),
  timeZone = "UTC",
  opts: { requireEmail?: boolean; lenient?: boolean } = {}
): { reason: string } | { customer: PosCustomer } {
  const c = input ?? {};
  // Longer than allowed is refused, not cut: a silently shortened email or phone is a wrong one.
  const first_name = text(c.first_name, FIELD_LIMITS.name + 1);
  const last_name = text(c.last_name, FIELD_LIMITS.name + 1);
  // `lenient` (the till and the sale's correction, owner 17-nov-2026: «se debe
  // poder registrar la venta aunque falten datos porque luego se puede editar»):
  // a name or phone NOT typed is allowed and recorded as missing; one typed
  // wrong is still refused. At least the name or the phone, or nobody could
  // find the sale again.
  const nameOk = (v: string) => (opts.lenient && !v) || isValidName(v);
  if (!nameOk(first_name) || !nameOk(last_name)) return { reason: "customer_name" };

  const email = text(c.email, FIELD_LIMITS.email + 1).toLowerCase();
  // Optional: a patient without email is a patient. A typed one must be a real address.
  if (email ? !isValidEmail(email) : opts.requireEmail) return { reason: "customer_email" };

  const phone = text(c.phone, FIELD_LIMITS.phone + 1);
  if (!((opts.lenient && !phone) || isValidPhone(phone))) return { reason: "customer_phone" };
  if (opts.lenient && !first_name && !phone) return { reason: "customer_identity" };

  const birthText = text(c.birth_date, 10);
  let birth_date: string | null = null;
  if (birthText) {
    const born = /^\d{4}-\d{2}-\d{2}$/.test(birthText) ? new Date(`${birthText}T00:00:00Z`) : null;
    if (!born || Number.isNaN(born.getTime()) || born.toISOString().slice(0, 10) !== birthText) {
      return { reason: "customer_birth_date" };
    }
    const age = (now.getTime() - born.getTime()) / (365.25 * 24 * 3600 * 1000);
    if (age < 0 || age > 120) return { reason: "customer_birth_date" };
    // Owner's rule (10-nov-2026): never born in the current year, on the store's
    // calendar — a date of this year is the "today" the date picker opens on, not
    // a patient. Same rule as birthProblem() in the panel's fieldRules.js.
    if (Number(birthText.slice(0, 4)) >= localYear(now, timeZone)) return { reason: "customer_birth_date" };
    birth_date = birthText;
  }

  let address: PosCustomer["address"] = null;
  const a = c.address;
  if (a && (text(a.address_1, 160) || text(a.city, 80) || text(a.postal_code, 20))) {
    const address_1 = text(a.address_1, FIELD_LIMITS.street);
    const city = text(a.city, FIELD_LIMITS.city);
    const postal_code = text(a.postal_code, 20);
    if (!address_1 || !city || !isValidUsZip(postal_code)) return { reason: "customer_address" };
    address = {
      address_1,
      city,
      province: text(a.province, 80) || null,
      postal_code,
      country_code: (text(a.country_code, 2) || "us").toLowerCase(),
    };
  }
  return { customer: { first_name, last_name, email, phone, birth_date, address } };
}

/** What a sale's patient data still lacks (shown on the sale until it is completed). */
export const MISSING_KEYS = ["first_name", "last_name", "phone", "address", "prescription", "deposit"] as const;
export type MissingKey = (typeof MISSING_KEYS)[number];

/**
 * The patient data a sale was recorded without: name, last name, phone, and
 * the address when it ships. The prescription and the deposit are read live
 * from the sale (`rx_pending`, nothing paid), so they are not stored. Pure.
 */
export function missingCustomerData(
  c: { first_name?: string | null; last_name?: string | null; phone?: string | null; address?: unknown },
  delivery: string
): MissingKey[] {
  const out: MissingKey[] = [];
  if (!String(c.first_name ?? "").trim()) out.push("first_name");
  if (!String(c.last_name ?? "").trim()) out.push("last_name");
  if (!String(c.phone ?? "").trim()) out.push("phone");
  if (delivery === "ship" && !c.address) out.push("address");
  return out;
}

/** Everything still missing on a sale: what was stored plus the live prescription and deposit. Pure. */
export function saleMissing(stored: unknown, sale: { rx_pending?: boolean; paid?: number; insurance?: number; total?: number; status?: string }): MissingKey[] {
  const keys = new Set<MissingKey>((Array.isArray(stored) ? stored : []).filter((k): k is MissingKey => (MISSING_KEYS as readonly string[]).includes(String(k))));
  if (sale.rx_pending) keys.add("prescription");
  if (sale.status !== "voided" && (sale.total ?? 0) > 0 && (sale.paid ?? 0) + (sale.insurance ?? 0) <= 0) keys.add("deposit");
  return MISSING_KEYS.filter((k) => keys.has(k));
}

// ---------------------------------------------------------------------------
// Lines
// ---------------------------------------------------------------------------

export interface PosLineInput {
  /**
   * "frame": a catalog frame (variant); "store_frame": a frame of the store that
   * is not in the catalog (typed in, charged at the price the seller enters);
   * "own_frame": lenses for a frame the customer brought (not charged).
   */
  kind?: unknown;
  variant_id?: unknown;
  selection?: {
    design_code?: unknown;
    material_code?: unknown;
    photo_code?: unknown;
    ar_code?: unknown;
    /** "stock" | "digital" (lib/lens-finish.ts); absent = the design's default. */
    finish?: unknown;
  } | null;
  /** Own frame: what the customer brought, for the lab ticket ("Ray-Ban negro"). */
  description?: unknown;
  /** Own frame: photo as a `data:` URL, stored in the private bucket. */
  photo?: unknown;
  /** Own frame: brand, model, color and its size (lens width, bridge, temple), for the lab. */
  own_frame?: unknown;
  /**
   * Store frame off the catalog: the same specs plus `price` (dollars, required)
   * and `cost` (what the shop paid for it, dollars; 0 is valid, absent = unknown).
   */
  store_frame?: unknown;
  /** F26 (lib/frame-warranty.ts): ids of the catalog warranties bought on this line, without repeats. */
  warranty_ids?: unknown;
  /** The F24 form: `true` = the store's first active frame warranty (ignored when `warranty_ids` is sent). */
  warranty?: unknown;
}

/**
 * The frame the customer brought, as the lab needs it: brand, model, color and
 * the three numbers printed on the temple (lens width – bridge – temple
 * length, mm; e.g. 52-18-140). Every field optional.
 */
export interface OwnFrameSpecs {
  brand: string | null;
  model: string | null;
  color: string | null;
  eye_size: number | null;
  bridge: number | null;
  temple: number | null;
}

/** Plausible ranges (mm) of a frame's printed size; outside = a typo, refused. */
export const OWN_FRAME_RANGES = { eye_size: [30, 75], bridge: [10, 30], temple: [100, 165] } as const;

/** Validates the own-frame specs. Reasons: `bad_own_frame`. Pure. */
export function cleanOwnFrame(raw: unknown): { specs: OwnFrameSpecs | null } | { reason: string } {
  if (raw == null) return { specs: null };
  if (typeof raw !== "object" || Array.isArray(raw)) return { reason: "bad_own_frame" };
  const o = raw as Record<string, unknown>;
  const out: OwnFrameSpecs = {
    brand: text(o["brand"], 60) || null,
    model: text(o["model"], 60) || null,
    color: text(o["color"], 40) || null,
    eye_size: null,
    bridge: null,
    temple: null,
  };
  for (const k of ["eye_size", "bridge", "temple"] as const) {
    const v = o[k];
    if (v == null || v === "") continue;
    const n = Number(String(v).replace(",", "."));
    const [min, max] = OWN_FRAME_RANGES[k];
    if (!Number.isFinite(n) || n < min || n > max) return { reason: "bad_own_frame" };
    out[k] = Math.round(n * 2) / 2;
  }
  return { specs: Object.values(out).some((v) => v != null) ? out : null };
}

/** «Ray-Ban RB5154 · negro · 51-21-145»: what the lab ticket and the line title say. Pure. */
export function ownFrameSummary(specs: OwnFrameSpecs | null, description: string | null = null): string | null {
  const size = specs && specs.eye_size != null ? [specs.eye_size, specs.bridge, specs.temple].filter((v) => v != null).join("-") : "";
  const parts = specs ? [[specs.brand, specs.model].filter(Boolean).join(" "), specs.color, size].filter(Boolean) : [];
  const auto = parts.join(" · ");
  if (description && auto) return `${auto} — ${description}`.slice(0, 160);
  return (description || auto || null);
}

/** Price limits (dollars) of a store frame typed in at the till. */
export const STORE_FRAME_PRICE = { min: 0.01, max: 5000 } as const;

/**
 * Cost limits (dollars) of a store frame: what the shop paid for it. Same
 * ceiling as the price; 0 is allowed (a gifted or fully amortised frame) as
 * long as it is typed on purpose.
 */
export const STORE_FRAME_COST = { min: 0, max: STORE_FRAME_PRICE.max } as const;

/**
 * The cost of a store frame as the till sends it, in cents. `undefined`/`null`
 * (the key is not there: a panel from before this field) = unknown → `null`,
 * the sale stands and the cost reads "sin definir" — never 0. A value that IS
 * there must be a number or a numeric string within `STORE_FRAME_COST`; a blank
 * string, text, a boolean or a negative is `bad_store_frame_cost`. Pure.
 */
export function cleanStoreFrameCost(raw: unknown): { cost_cents: number | null } | { reason: string } {
  if (raw === undefined || raw === null) return { cost_cents: null };
  let c: number;
  if (typeof raw === "number") c = raw;
  else if (typeof raw === "string") {
    const t = raw.replace(/[$,\s]/g, "");
    // Number("") is 0: a blank must never become a zero cost.
    if (!/^\d*\.?\d+$|^\d+\.$/.test(t)) return { reason: "bad_store_frame_cost" };
    c = Number(t);
  } else return { reason: "bad_store_frame_cost" };
  if (!Number.isFinite(c) || c < STORE_FRAME_COST.min || c > STORE_FRAME_COST.max) return { reason: "bad_store_frame_cost" };
  return { cost_cents: Math.round(c * 100) };
}

/**
 * A store frame that is not in the catalog (owner, 9-nov-2026): specs as for
 * an own frame, a name (brand or model) required, and the price the seller
 * charges, plus (T09) what the shop paid for it (`cost_cents`, null when the
 * client did not send it). Reasons: `bad_store_frame` (sizes),
 * `store_frame_needs_name`, `bad_store_frame_price`, `bad_store_frame_cost`. Pure.
 */
export function cleanStoreFrame(raw: unknown, minPrice: number = STORE_FRAME_PRICE.min): { specs: OwnFrameSpecs; price_cents: number; cost_cents: number | null } | { reason: string } {
  if (raw == null || typeof raw !== "object" || Array.isArray(raw)) return { reason: "store_frame_needs_name" };
  const specs = cleanOwnFrame(raw);
  if ("reason" in specs) return { reason: "bad_store_frame" };
  if (!specs.specs || (!specs.specs.brand && !specs.specs.model)) return { reason: "store_frame_needs_name" };
  const o = raw as Record<string, unknown>;
  const p = typeof o["price"] === "number" ? o["price"] : Number(String(o["price"] ?? "").replace(/[$,\s]/g, ""));
  if (!Number.isFinite(p) || p < minPrice || p > STORE_FRAME_PRICE.max) return { reason: "bad_store_frame_price" };
  const cost = cleanStoreFrameCost(o["cost"]);
  if ("reason" in cost) return cost;
  return { specs: specs.specs, price_cents: Math.round(p * 100), cost_cents: cost.cost_cents };
}

export interface PosLine {
  kind: "frame" | "own_frame" | "store_frame";
  variant_id: string | null;
  selection: { design_code: string; material_code: string | null; photo_code: string | null; ar_code: string | null; finish: LensFinish | null };
  description: string | null;
  photo: string | null;
  /**
   * The specs the clerk typed: the customer's own frame or a store frame off
   * the catalog (brand, model, color and size; null = a catalog frame / not given).
   */
  own_frame: OwnFrameSpecs | null;
  /** Store frame off the catalog: the price charged for the frame, in cents (null otherwise). */
  frame_price_cents?: number | null;
  /** Store frame off the catalog: what the shop paid for it, in cents; null = not defined (never 0 by default). */
  frame_cost_cents?: number | null;
  /** F26: the warranties asked for; the quote prices them or refuses (`warranty_not_found`, `…_not_in_store`, `…_not_allowed`). */
  warranty_ids?: string[];
  /** F24 form, only set without `warranty_ids`. */
  warranty?: boolean;
}

/** A sale carries one frame: either from the catalog or the customer's own, never both. */
export const MAX_LINES = 1;

const code = (v: unknown): string | null => {
  const s = text(v, 40);
  // The dot is for lens materials: "1.67", "1.74".
  return /^[a-z0-9.-]+$/i.test(s) ? s : null;
};

/** `minStorePrice`: a sale needs a price; a correction may set it to 0 (a gifted frame, F27). */
export function cleanLines(input: unknown, opts: { minStorePrice?: number } = {}): { reason: string } | { lines: PosLine[] } {
  if (!Array.isArray(input) || input.length === 0) return { reason: "no_lines" };
  if (input.length > MAX_LINES) return { reason: "too_many_lines" };
  const lines: PosLine[] = [];
  for (const raw of input as PosLineInput[]) {
    const kind = raw?.kind === "own_frame" ? "own_frame" : raw?.kind === "store_frame" ? "store_frame" : raw?.kind === "frame" ? "frame" : null;
    if (!kind) return { reason: "bad_line" };
    const design_code = code(raw.selection?.design_code);
    if (!design_code) return { reason: "bad_line" };
    const variant_id = kind === "frame" ? text(raw.variant_id, 80) : "";
    if (kind === "frame" && !variant_id) return { reason: "bad_line" };
    // F24: the warranty is of the store's frame; a frame the customer brought has none to sell (a case is refused when it is priced).
    if (raw.warranty !== undefined && raw.warranty !== null && typeof raw.warranty !== "boolean") return { reason: "bad_line" };
    const ids = raw.warranty_ids ?? null;
    if (ids !== null && (!Array.isArray(ids) || ids.length > WARRANTIES_PER_LINE_MAX || !ids.every((v) => typeof v === "string" && v.trim()) || new Set(ids).size !== ids.length)) return { reason: "bad_line" };
    // The F24 form is the frame warranty, which the customer's own frame never carries.
    if (ids === null && kind === "own_frame" && raw.warranty === true) return { reason: "warranty_not_allowed" };
    if (kind === "own_frame" && design_code === "frame-only") return { reason: "own_frame_needs_lenses" };
    const photo = typeof raw.photo === "string" && raw.photo.startsWith("data:image/") ? raw.photo : null;
    const own = kind === "own_frame" ? cleanOwnFrame(raw.own_frame) : { specs: null };
    if ("reason" in own) return own;
    const store = kind === "store_frame" ? cleanStoreFrame(raw.store_frame, opts.minStorePrice) : null;
    if (store && "reason" in store) return store;
    const typed = kind === "own_frame" || kind === "store_frame";
    const specs = store ? store.specs : own.specs;
    // Only the two finish codes; anything else is a bad line, not a silent default.
    const rawFinish = raw.selection?.finish;
    const finish = rawFinish == null || rawFinish === "" ? null : parseLensFinish(rawFinish);
    if (rawFinish != null && rawFinish !== "" && !finish) return { reason: "bad_line" };
    lines.push({
      kind,
      variant_id: kind === "frame" ? variant_id : null,
      selection: {
        design_code,
        material_code: code(raw.selection?.material_code),
        photo_code: code(raw.selection?.photo_code),
        ar_code: code(raw.selection?.ar_code),
        finish: design_code === "frame-only" ? null : finish,
      },
      // The lab reads the brand, model, color and size first, then the clerk's note.
      description: typed ? ownFrameSummary(specs, text(raw.description, 160) || null) : null,
      photo: typed ? photo : null,
      own_frame: typed ? specs : null,
      frame_price_cents: store ? store.price_cents : null,
      frame_cost_cents: store ? store.cost_cents : null,
      ...(Array.isArray(ids) ? (ids.length ? { warranty_ids: ids as string[] } : {}) : raw.warranty === true ? { warranty: true } : {}),
    });
  }
  return { lines };
}

/** Lines that carry prescription lenses (everything but a bare frame). */
export const needsPrescription = (lines: PosLine[]): boolean =>
  lines.some((l) => l.selection.design_code !== "frame-only");

// ---------------------------------------------------------------------------
// Payments
// ---------------------------------------------------------------------------

export interface PaymentMethodLike {
  code: string;
  is_active: boolean;
  receivable: boolean;
  kind?: string;
  fee_pct?: number;
  fee_fixed_cents?: number;
  counts_as_cash?: boolean;
  /** Stores where it is accepted; null/empty = all. */
  establishment_ids?: string[] | null;
  reference_fields?: Array<{ key: string; required?: boolean }> | null;
}

export interface PosPayment {
  method_code: string;
  amount_cents: number;
  /** One-line summary of the reference data, for lists. */
  reference: string | null;
  details: Record<string, string | number>;
  fee_cents: number;
  counts_as_cash: boolean;
  /** Insurer's part: owed by the insurer, not paid by the customer. */
  insurance: boolean;
}

export interface CleanedPayments {
  payments: PosPayment[];
  /** Paid by the customer now. */
  paid_cents: number;
  /** Covered by insurers. */
  insurance_cents: number;
  /** Left for the customer to pay on pickup. */
  balance_cents: number;
}

/** Whether a method may be used in a store. */
export const acceptedAt = (m: PaymentMethodLike, establishmentId: string): boolean =>
  m.is_active && (!m.establishment_ids || m.establishment_ids.length === 0 || m.establishment_ids.includes(establishmentId));

/** Processor fee of a payment, in cents: percentage plus fixed amount. */
export const paymentFee = (m: PaymentMethodLike, amountCents: number): number =>
  amountCents <= 0 ? 0 : Math.round((amountCents * (Number(m.fee_pct) || 0)) / 100) + (Number(m.fee_fixed_cents) || 0);

/**
 * Payments at a sale or when collecting a balance (HU-24, HU-25, HU-113).
 *
 * A deposit and a balance are normal in optics, so the payments may cover
 * part of the total, never more of it (cash change is computed from the amount
 * tendered and recorded, the store keeps `amount`). Each method's required
 * reference data must be there; an insurer's part is recorded apart so the
 * customer's balance and what the insurer owes are seen separately.
 *
 * `dueCents` is what is still to be paid: the total at a sale, the balance
 * when collecting later.
 */
export function cleanPayments(
  input: unknown,
  dueCents: number,
  methods: PaymentMethodLike[],
  opts: { establishmentId: string; requireFull?: boolean; allowInsurance?: boolean; allowNone?: boolean } = { establishmentId: "" }
): { reason: string; method?: string } | CleanedPayments {
  const list = Array.isArray(input) ? input : [];
  // `allowNone`: a sale recorded without a deposit (the whole total stays as balance; the till warned).
  if (list.length === 0 && dueCents > 0 && !opts.allowNone) return { reason: "no_payments" };
  if (list.length > 6) return { reason: "bad_payment" };
  const byCode = new Map(methods.map((m) => [m.code, m]));
  const payments: PosPayment[] = [];
  for (const raw of list as Array<{ method_code?: unknown; amount?: unknown; details?: unknown }>) {
    const method_code = text(raw?.method_code, 40);
    const m = byCode.get(method_code);
    if (!m || !acceptedAt(m, opts.establishmentId)) return { reason: "bad_method", method: method_code };
    const amount = Number(raw?.amount);
    if (!Number.isFinite(amount) || amount <= 0 || amount > 100000) return { reason: "bad_payment", method: method_code };
    const amount_cents = toCents(amount);
    const insurance = m.kind === "insurance" || m.receivable;
    if (insurance && opts.allowInsurance === false) return { reason: "insurance_at_sale_only", method: method_code };

    const rawDetails = (raw?.details && typeof raw.details === "object" ? raw.details : {}) as Record<string, unknown>;
    const details: Record<string, string | number> = {};
    for (const f of m.reference_fields ?? []) {
      const v = text(rawDetails[f.key], 80);
      if (f.required && !v) return { reason: "missing_reference", method: method_code };
      if (v) details[f.key] = v;
    }
    if (m.counts_as_cash && rawDetails.tendered !== undefined && rawDetails.tendered !== "") {
      const tendered = toCents(rawDetails.tendered);
      if (!Number.isFinite(tendered) || tendered < amount_cents) return { reason: "bad_tendered", method: method_code };
      details.tendered_cents = tendered;
      details.change_cents = tendered - amount_cents;
    }
    const summary = Object.entries(details)
      .filter(([k]) => k !== "tendered_cents" && k !== "change_cents")
      .map(([, v]) => v)
      .join(" · ");
    payments.push({
      method_code,
      amount_cents,
      reference: summary || null,
      details,
      fee_cents: paymentFee(m, amount_cents),
      counts_as_cash: Boolean(m.counts_as_cash),
      insurance,
    });
  }
  const insurance_cents = payments.filter((p) => p.insurance).reduce((s, p) => s + p.amount_cents, 0);
  const paid_cents = payments.filter((p) => !p.insurance).reduce((s, p) => s + p.amount_cents, 0);
  if (paid_cents + insurance_cents > dueCents) return { reason: "overpaid" };
  if (opts.requireFull && paid_cents + insurance_cents !== dueCents) return { reason: "payments_mismatch" };
  return { payments, paid_cents, insurance_cents, balance_cents: dueCents - paid_cents - insurance_cents };
}

// ---------------------------------------------------------------------------
// Prescriptions at the counter
// ---------------------------------------------------------------------------

export const WORN_SOURCES = ["previous_rx", "lensometer", "prior_sale"] as const;
export type WornSource = (typeof WORN_SOURCES)[number];

/**
 * Date and origin of a prescription (HU-120, HU-121). An approximate date
 * ("about 3 years ago") is sent as `approx_months_ago` and turned into a date
 * here, flagged as approximate.
 */
export function cleanRxMeta(
  input: { rx_date?: unknown; approx_months_ago?: unknown; worn_source?: unknown; clinical?: unknown } | null | undefined,
  now = new Date()
): { reason: string; field?: string } | { rx_date: string | null; rx_date_approx: boolean; worn_source: WornSource | null; clinical?: Clinical | null } {
  const i = input ?? {};
  // Visual acuity sc/cc and dominant eye (lib/visual-acuity.ts), optional.
  const clinical = cleanClinical(i.clinical);
  if (clinical && "reason" in clinical) return clinical;
  const withClinical = <T extends object>(o: T) => (clinical ? { ...o, clinical } : o);
  const source = i.worn_source == null || i.worn_source === "" ? null : String(i.worn_source);
  if (source !== null && !(WORN_SOURCES as readonly string[]).includes(source)) return { reason: "bad_worn_source" };
  const worn_source = source as WornSource | null;

  if (i.approx_months_ago !== undefined && i.approx_months_ago !== null && i.approx_months_ago !== "") {
    const months = Number(i.approx_months_ago);
    if (!Number.isInteger(months) || months < 0 || months > 600) return { reason: "bad_rx_date" };
    const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - months, 1));
    return withClinical({ rx_date: d.toISOString().slice(0, 10), rx_date_approx: true, worn_source });
  }
  const raw = i.rx_date == null || i.rx_date === "" ? null : String(i.rx_date);
  if (raw === null) return withClinical({ rx_date: null, rx_date_approx: false, worn_source });
  const d = /^\d{4}-\d{2}-\d{2}$/.test(raw) ? new Date(`${raw}T00:00:00Z`) : null;
  if (!d || Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== raw || d > now) return { reason: "bad_rx_date" };
  return withClinical({ rx_date: raw, rx_date_approx: false, worn_source });
}

/** RX-2026-00812 */
export const rxNumber = (year: number, seq: number): string => `RX-${year}-${String(seq).padStart(5, "0")}`;

/** Op2-POS1 */
export function nextTerminalCode(storeCode: string, existing: string[]): string {
  let max = 0;
  for (const c of existing) {
    const m = new RegExp(`^${storeCode}-POS(\\d+)$`).exec(c);
    if (m) max = Math.max(max, Number(m[1]));
  }
  return `${storeCode}-POS${max + 1}`;
}

/** Lowest tray number not in use: released trays are reused. */
export function lowestFreeTray(inUse: number[]): number {
  const used = new Set(inUse);
  let n = 1;
  while (used.has(n)) n++;
  return n;
}

/** Payment method code for one the owner adds: lowercase slug of the label. */
export function methodCodeFor(label: string, taken: string[]): string {
  const base =
    label
      .normalize("NFD")
      .replace(/[̀-ͯ]/g, "")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 30) || "method";
  let candidate = base;
  for (let i = 2; taken.includes(candidate); i++) candidate = `${base}-${i}`;
  return candidate;
}

// ---------------------------------------------------------------------------
// Discounts (HU-16, HU-26)
// ---------------------------------------------------------------------------

/** A sale-wide percentage, 0 to 100, two decimals. */
export function cleanDiscountPct(v: unknown): { reason: string } | { pct: number } {
  if (v === undefined || v === null || v === "") return { pct: 0 };
  const n = Number(v);
  if (!Number.isFinite(n) || n < 0 || n > 100) return { reason: "bad_discount" };
  return { pct: Math.round(n * 100) / 100 };
}

/**
 * A line after the discount. The percentage applies to the frame and to the
 * lenses alike, before sales tax (the tax is computed on what is charged).
 */
export function discountLine(line: { frame: number; lenses: number }, pct: number): { frame: number; lenses: number; total: number } {
  const off = (v: number) => Math.round(v * (100 - pct)) / 100;
  const frame = off(line.frame);
  const lenses = off(line.lenses);
  return { frame, lenses, total: Math.round((frame + lenses) * 100) / 100 };
}

/**
 * Whether a discount needs the owner or a superadmin: above the person's
 * limit, or taking a line under its minimum price. They never need approval
 * themselves — they are who approves (owner's decision, not delegable).
 */
export function discountNeedsApproval(args: { isAdmin: boolean; pct: number; limitPct: number | null; belowMinimum: boolean }): boolean {
  if (args.isAdmin || args.pct <= 0) return false;
  if (args.limitPct !== null && args.pct > args.limitPct) return true;
  return args.belowMinimum;
}

// ---------------------------------------------------------------------------
// Payment-method settings (HU-111, HU-112)
// ---------------------------------------------------------------------------

export const METHOD_KINDS = ["cash", "debit", "credit", "zelle", "insurance", "other"] as const;

export interface MethodPatch {
  label?: string;
  label_en?: string | null;
  kind?: string;
  receivable?: boolean;
  fee_pct?: number;
  fee_fixed_cents?: number;
  counts_as_cash?: boolean;
  establishment_ids?: string[] | null;
  reference_fields?: Array<{ key: string; label: string | null; label_en: string | null; required: boolean }>;
  is_active?: boolean;
}

/**
 * Validates a payment-method edit. The seeded methods keep their name (it comes
 * from the dictionary, in the chosen language) and their kind; their fee, the
 * stores where they are accepted and whether they are active can change.
 */
export function cleanMethodPatch(
  body: Record<string, unknown> | null | undefined,
  opts: { builtin: boolean; creating: boolean; knownStores: string[] }
): { reason: string } | { patch: MethodPatch } {
  const b = body ?? {};
  const out: MethodPatch = {};
  const str = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");

  if (!opts.builtin) {
    if (b.label !== undefined || opts.creating) {
      const label = str(b.label, 40);
      if (!label) return { reason: "label_required" };
      out.label = label;
    }
    if (b.label_en !== undefined) out.label_en = str(b.label_en, 40) || null;
    if (b.kind !== undefined) {
      if (!(METHOD_KINDS as readonly string[]).includes(String(b.kind))) return { reason: "bad_kind" };
      out.kind = String(b.kind);
    }
    if (b.receivable !== undefined) out.receivable = b.receivable === true;
    if (b.counts_as_cash !== undefined) out.counts_as_cash = b.counts_as_cash === true;
    if (b.reference_fields !== undefined) {
      if (!Array.isArray(b.reference_fields) || b.reference_fields.length > 6) return { reason: "bad_reference_fields" };
      const fields = [];
      for (const f of b.reference_fields as Array<Record<string, unknown>>) {
        const label = str(f?.label, 40);
        if (!label) return { reason: "bad_reference_fields" };
        const key = str(f?.key, 30) || label.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 30);
        if (!/^[a-z0-9_]{1,30}$/.test(key)) return { reason: "bad_reference_fields" };
        fields.push({ key, label, label_en: str(f?.label_en, 40) || null, required: f?.required === true });
      }
      if (new Set(fields.map((f) => f.key)).size !== fields.length) return { reason: "bad_reference_fields" };
      out.reference_fields = fields;
    }
  }
  if (b.fee_pct !== undefined) {
    const n = Number(b.fee_pct);
    if (!Number.isFinite(n) || n < 0 || n > 30) return { reason: "bad_fee" };
    out.fee_pct = Math.round(n * 100) / 100;
  }
  if (b.fee_fixed !== undefined) {
    const n = Number(b.fee_fixed);
    if (!Number.isFinite(n) || n < 0 || n > 100) return { reason: "bad_fee" };
    out.fee_fixed_cents = toCents(n);
  }
  if (b.establishment_ids !== undefined) {
    if (b.establishment_ids === null) out.establishment_ids = null;
    else {
      if (!Array.isArray(b.establishment_ids)) return { reason: "bad_store" };
      const ids = [...new Set(b.establishment_ids.map(String))];
      if (ids.some((id) => !opts.knownStores.includes(id))) return { reason: "bad_store" };
      out.establishment_ids = ids.length ? ids : null;
    }
  }
  if (b.is_active !== undefined) out.is_active = b.is_active === true;
  return { patch: out };
}
