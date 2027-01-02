import type { Clinical } from "./visual-acuity";
import { backdateRecord, type Backdate, type BackdateRecord } from "./sale-date";
import { saleMissing, type MissingKey } from "./pos";
import type { AppliedPromotion } from "./promotions";
import type { ICustomerModuleService, IOrderModuleService, Logger, MedusaContainer } from "@medusajs/framework/types";
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils";
import {
  completeCartWorkflow,
  createCartWorkflow,
  createPaymentCollectionForCartWorkflow,
  createPaymentSessionsWorkflow,
} from "@medusajs/medusa/core-flows";
import type { Knex } from "@mikro-orm/knex";
import type { Prescription } from "@eyewear/shared";
import { POS_MODULE } from "../modules/pos";
import type PosModuleService from "../modules/pos/service";
import { PRESCRIPTION_MODULE } from "../modules/prescription/index";
import type PrescriptionModuleService from "../modules/prescription/service";
import { recordAudit } from "./audit";
import { localParts } from "./alerts";
import { ensureStoreSession, recordSalePayments } from "./cash";
import type { EstablishmentRow } from "./establishments";
import { frameBrand, loadProductMetadata, posFrameSpecs, type PosFrameSpecs } from "./frame-specs";
import { LensFinishError, type LensFinish } from "./lens-finish";
import { computeLensBreakdown, LensOptionError } from "./lens-quote";
import { opticalChange, type EyeRx, type OpticalChange, type Thresholds } from "./optical-change";
import { fetchBoardOrder } from "./order-board";
import { StageError, transitionOrderStage } from "./order-stage-transition";
import { LAB_BUSINESS_DAYS } from "./order-status";
import {
  discountLine,
  localYear,
  lowestFreeTray,
  nextTerminalCode,
  promisedDate,
  rxNumber,
  saleNumber,
  type CleanedPayments,
  type PaymentMethodLike,
  type PosCustomer,
  type PosLine,
  type PosPayment,
  type WornSource,
  EMPTY_TERMINAL_USAGE,
  rankCodeMatches,
  type TerminalUsage,
  type VariantCodes,
} from "./pos";
import { lensRxProblems, rxConfirmationProblem, storedVerifiedByUser, type LensRxDesign } from "./pos-lens-rules";
import { EMPTY_SALE_DETAIL, loadSaleDetails, type LensCodes } from "./pos-sale-detail";
import { prescriptionColumns } from "./prescription-write";
import { isRxUse, workingRx, type RxUse, type WorkingRx } from "./rx-use";
import { projectOrder, voidFacts } from "./sale-facts";
import { belowMinimum, lineMinimum, storeLinePrice } from "./store-pricing";
import { openRules, productPrices } from "./store-pricing-data";
import { applyPct, linePromoPcts, metadataSaysCase, NO_PROMO, productDiscountOf, promoStoreLine, type LinePromo } from "./price-matrix";
import { storeDiscountIndex } from "./price-matrix-data";
import { brandOf, isExposed } from "./store-assortment";
import { absoluteImageUrl, absoluteImageUrls } from "./image-url";
import { effectiveAssortmentRules } from "./store-assortment-data";
import { resolveStoreSettings } from "./store-settings";
import { discountBase, lineWarranties, lineWarrantyCents, storedSaleWarranties, warrantiesForStore, warrantyFits, type Bi, type CatalogWarranty, type QuotedWarranty, type StoredWarranty } from "./frame-warranty";
import { listWarranties } from "./warranty-data";
import { tenant } from "./tenant";
import { uploadPrivateImage } from "./tryon-image";
import { storageConfigured } from "./s3";
import { uploadStoreFramePhoto } from "./store-frame-photo";

/**
 * The point-of-sale sale, end to end. A sale is a regular Medusa order:
 *
 *   quote (store prices + discount, server-side) → customer → prescriptions
 *   → cart in the store's sales channel → manual payment → completeCart
 *   → sale number, tray, ledger of what was actually paid.
 *
 * Prices are never taken from the client: the panel sends what is sold and
 * the discount percentage, the server prices it with the store's rules
 * (store-pricing.ts) and the lens matrix, exactly like the preview the owner
 * sees in the Stores tab. Medusa records the whole order through the manual
 * provider; what the customer really paid (deposit, balance, insurer's part)
 * is in our ledger, pos_sale_payment.
 */

/** Medusa id of the manual payment provider (medusa-config: id "manual", identifier "manual"). */
const MANUAL_PROVIDER_ID = "pp_manual_manual";

/** How long an approved discount stays usable. */
export const APPROVAL_TTL_HOURS = 24;

/** A reason code the route returns as-is (`adm.err.pos.<reason>`). */
export class PosError extends Error {
  constructor(public reason: string, public status = 422, public extra: Record<string, unknown> = {}) {
    super(reason);
  }
}

const pos = (c: MedusaContainer) => c.resolve<PosModuleService>(POS_MODULE);
const pgOf = (c: MedusaContainer) => c.resolve<Knex>(ContainerRegistrationKeys.PG_CONNECTION);
const cents = (v: number) => Math.round(v * 100);
const dollars = (c: number) => c / 100;

// ---------------------------------------------------------------------------
// Payment methods
// ---------------------------------------------------------------------------

export interface PaymentMethodRow extends PaymentMethodLike {
  id: string;
  code: string;
  label: string | null;
  label_en: string | null;
  kind: string;
  builtin: boolean;
  is_active: boolean;
  sort_order: number;
  fee_pct: number;
  fee_fixed_cents: number;
  counts_as_cash: boolean;
  establishment_ids: string[] | null;
  reference_fields: Array<{ key: string; required?: boolean; label?: string; label_en?: string }>;
}

export async function listPaymentMethods(container: MedusaContainer): Promise<PaymentMethodRow[]> {
  const rows = await pos(container).listPosPaymentMethods({}, { take: 100, order: { sort_order: "ASC", created_at: "ASC" } });
  return rows.map((r) => ({
    id: r.id,
    code: r.code,
    label: r.label ?? null,
    label_en: (r.label_en as string | null) ?? null,
    kind: String(r.kind ?? "other"),
    receivable: Boolean(r.receivable),
    builtin: Boolean(r.builtin),
    is_active: Boolean(r.is_active),
    sort_order: Number(r.sort_order ?? 0),
    fee_pct: Number(r.fee_pct ?? 0),
    fee_fixed_cents: Number(r.fee_fixed_cents ?? 0),
    counts_as_cash: Boolean(r.counts_as_cash),
    establishment_ids: Array.isArray(r.establishment_ids) ? (r.establishment_ids as string[]) : null,
    reference_fields: Array.isArray(r.reference_fields) ? (r.reference_fields as PaymentMethodRow["reference_fields"]) : [],
  }));
}

// ---------------------------------------------------------------------------
// Tills (puntos de venta) and trays
// ---------------------------------------------------------------------------

export interface TerminalRow {
  id: string;
  establishment_id: string;
  code: string;
  name: string | null;
  receipt_locale: string;
  ticket_locale: string;
  /** Printer as configured, free text ("thermal 80mm", "HP LaserJet"); null when unknown. Decides the default receipt layout. */
  printer: string | null;
  is_active: boolean;
}

const printerText = (p: unknown): string | null => {
  if (!p) return null;
  if (typeof p === "string") return p;
  const o = p as Record<string, unknown>;
  const text = [o.type, o.kind, o.model, o.name, o.paper].filter((v) => typeof v === "string" && v).join(" ");
  return text || null;
};

const toTerminal = (r: Record<string, unknown>): TerminalRow => ({
  id: String(r.id),
  establishment_id: String(r.establishment_id),
  code: String(r.code),
  name: (r.name as string | null) ?? null,
  receipt_locale: String(r.receipt_locale ?? "es"),
  ticket_locale: String(r.ticket_locale ?? "en"),
  printer: printerText(r.printer),
  is_active: Boolean(r.is_active),
});

export async function listTerminals(container: MedusaContainer, establishmentIds: string[] | null): Promise<TerminalRow[]> {
  const filters = establishmentIds === null ? {} : { establishment_id: establishmentIds };
  const rows = await pos(container).listPosTerminals(filters as never, { take: 500, order: { code: "ASC" } });
  return rows.map((r) => toTerminal(r as unknown as Record<string, unknown>));
}

/** Creates the next till of a store (Op2-POS1, Op2-POS2…); codes are never reused. */
export async function createTerminal(
  container: MedusaContainer,
  store: EstablishmentRow,
  input: { name?: string | null; receipt_locale?: string; ticket_locale?: string },
  actorId: string | null
): Promise<TerminalRow> {
  const svc = pos(container);
  const all = await svc.listPosTerminals({ establishment_id: store.id }, { take: 500, withDeleted: true });
  const created = await svc.createPosTerminals({
    establishment_id: store.id,
    code: nextTerminalCode(store.code, all.map((t) => t.code)),
    name: input.name ?? null,
    receipt_locale: input.receipt_locale === "en" ? "en" : "es",
    ticket_locale: input.ticket_locale === "es" ? "es" : "en",
    created_by: actorId,
    updated_by: actorId,
  });
  return toTerminal(created as unknown as Record<string, unknown>);
}

/** Usage of each till (sales, registers, approvals, sellers), for the Stores tab and the delete rule. */
export async function terminalUsage(container: MedusaContainer, ids: string[]): Promise<Map<string, TerminalUsage>> {
  const out = new Map<string, TerminalUsage>(ids.map((id) => [id, { ...EMPTY_TERMINAL_USAGE }]));
  if (!ids.length) return out;
  const pg = pgOf(container);
  const count = async (table: string, extra?: (q: Knex.QueryBuilder) => void) => {
    const q = pg(table).select("terminal_id").count({ n: "*" }).whereIn("terminal_id", ids).whereNull("deleted_at").groupBy("terminal_id");
    extra?.(q);
    return (await q) as Array<{ terminal_id: string; n: string | number }>;
  };
  const [sales, cash, open, approvals, sellers, activeSellers] = await Promise.all([
    count("pos_sale"),
    count("cash_session"),
    count("cash_session", (q) => q.whereNull("closed_at")),
    count("discount_approval"),
    count("seller"),
    count("seller", (q) => q.where("active", true)),
  ]);
  const add = (rows: Array<{ terminal_id: string; n: string | number }>, key: keyof TerminalUsage) => {
    for (const r of rows) {
      const u = out.get(r.terminal_id);
      if (u) u[key] = Number(r.n) || 0;
    }
  };
  add(sales, "sales");
  add(cash, "cash_sessions");
  add(open, "open_cash");
  add(approvals, "approvals");
  add(sellers, "sellers");
  add(activeSellers, "active_sellers");
  return out;
}

/** Every store sells from at least one till: the first one is made on demand. */
export async function ensureTerminal(container: MedusaContainer, store: EstablishmentRow, actorId: string | null): Promise<TerminalRow[]> {
  const list = await listTerminals(container, [store.id]);
  if (list.length) return list;
  return [await createTerminal(container, store, { name: null }, actorId)];
}

/** Takes the lowest free tray of the store for a sale (race-safe via the partial unique index). */
export async function takeTray(container: MedusaContainer, establishmentId: string, saleId: string): Promise<number> {
  const svc = pos(container);
  for (let attempt = 0; attempt < 5; attempt++) {
    const inUse = await svc.listPosTrays({ establishment_id: establishmentId, released_at: null } as never, { take: 5000 });
    const number = lowestFreeTray(inUse.map((t) => Number(t.number)));
    try {
      await svc.createPosTrays({ establishment_id: establishmentId, number, sale_id: saleId, assigned_at: new Date() });
      return number;
    } catch (e) {
      if (!/unique|duplicate/i.test((e as Error).message)) throw e;
    }
  }
  throw new PosError("no_free_tray", 409);
}

export async function releaseTray(container: MedusaContainer, saleId: string): Promise<void> {
  const svc = pos(container);
  const held = await svc.listPosTrays({ sale_id: saleId, released_at: null } as never, { take: 10 });
  if (held.length) await svc.updatePosTrays(held.map((t) => ({ id: t.id, released_at: new Date() })) as never);
}

// ---------------------------------------------------------------------------
// Customers (HU-22, HU-70, HU-87)
// ---------------------------------------------------------------------------

export interface PosCustomerRow {
  id: string;
  first_name: string | null;
  last_name: string | null;
  email: string | null;
  phone: string | null;
  birth_date: string | null;
}

const digits = (s: string | null | undefined) => String(s ?? "").replace(/\D/g, "");

function toCustomer(c: { id: string; first_name?: string | null; last_name?: string | null; email?: string | null; phone?: string | null; metadata?: Record<string, unknown> | null }): PosCustomerRow {
  return {
    id: c.id,
    first_name: c.first_name ?? null,
    last_name: c.last_name ?? null,
    email: c.email ?? null,
    phone: c.phone ?? null,
    birth_date: (c.metadata?.birth_date as string | undefined) ?? null,
  };
}

/** Ids of customers whose phone has the same digits (last 10, so "+1" or not both match). */
async function customerIdsByPhone(container: MedusaContainer, phone: string): Promise<string[]> {
  const d = digits(phone).slice(-10);
  if (d.length < 7) return [];
  const rows = await pgOf(container)("customer")
    .whereNull("deleted_at")
    .whereRaw(`right(regexp_replace(coalesce(phone, ''), '\\D', '', 'g'), 10) = ?`, [d])
    .select("id")
    .limit(10);
  return (rows as Array<{ id: string }>).map((r) => r.id);
}

/** Search by name, email or phone, in every store (a customer belongs to the business). */
export async function searchCustomers(container: MedusaContainer, q: string): Promise<PosCustomerRow[]> {
  const term = q.trim().slice(0, 80);
  if (term.length < 2) return [];
  const svc = container.resolve<ICustomerModuleService>(Modules.CUSTOMER);
  const byPhone = digits(term).length >= 7 ? await customerIdsByPhone(container, term) : [];
  const [found, phoned] = await Promise.all([
    svc.listCustomers({ q: term } as never, { take: 15, order: { created_at: "DESC" } }),
    byPhone.length ? svc.listCustomers({ id: byPhone }, { take: 10 }) : Promise.resolve([]),
  ]);
  const seen = new Set<string>();
  return [...phoned, ...found]
    .filter((c) => (seen.has(c.id) ? false : (seen.add(c.id), true)))
    .slice(0, 15)
    .map((c) => toCustomer(c as never));
}

export async function getCustomer(container: MedusaContainer, id: string): Promise<PosCustomerRow | null> {
  const svc = container.resolve<ICustomerModuleService>(Modules.CUSTOMER);
  const [c] = await svc.listCustomers({ id }, { take: 1 });
  return c ? toCustomer(c as never) : null;
}

/**
 * The customer of a sale: the one chosen, else an existing one with the same
 * email or phone (HU-87: never a duplicate), else a new one. On an existing
 * customer only empty fields are filled — a clerk never overwrites what the
 * customer wrote in their own account.
 */
async function upsertCustomer(container: MedusaContainer, c: PosCustomer, customerId: string | null): Promise<string> {
  const svc = container.resolve<ICustomerModuleService>(Modules.CUSTOMER);
  let existing = customerId ? (await svc.listCustomers({ id: customerId }, { take: 1 }))[0] : undefined;
  if (customerId && !existing) throw new PosError("customer_not_found", 404);
  // No email given: only the phone can match (an empty email must never "find" someone).
  if (!existing && c.email) existing = (await svc.listCustomers({ email: c.email }, { take: 1, order: { created_at: "ASC" } }))[0];
  if (!existing && c.phone) {
    const ids = await customerIdsByPhone(container, c.phone);
    if (ids.length) existing = (await svc.listCustomers({ id: ids }, { take: 1, order: { created_at: "ASC" } }))[0];
  }
  if (existing) {
    const metadata = { ...(existing.metadata ?? {}) } as Record<string, unknown>;
    // Never erase a known birth date with a blank one.
    if (!metadata.birth_date && c.birth_date) metadata.birth_date = c.birth_date;
    await svc.updateCustomers(existing.id, {
      first_name: existing.first_name || c.first_name || null,
      last_name: existing.last_name || c.last_name || null,
      phone: existing.phone || c.phone || null,
      email: existing.email || c.email || undefined,
      metadata,
    });
    return existing.id;
  }
  // A name or phone not given yet stays empty (lenient sale), never "".
  const created = await svc.createCustomers({
    email: c.email || undefined,
    first_name: c.first_name || undefined,
    last_name: c.last_name || undefined,
    phone: c.phone || undefined,
    has_account: false,
    metadata: { birth_date: c.birth_date, created_at_store: true },
  });
  return created.id;
}

// ---------------------------------------------------------------------------
// Prescriptions at the counter (HU-23, HU-120 to HU-124)
// ---------------------------------------------------------------------------

export interface RxInput {
  rx: Prescription;
  /** YYYY-MM-DD written on the prescription, when known. */
  rx_date?: string | null;
  /** "About N months ago", when the date is not known (HU-121). */
  approx_months_ago?: number | null;
  /** On the worn one: where it came from (HU-120). */
  worn_source?: WornSource | null;
}

export interface RxMeta {
  rx_date: string | null;
  rx_date_approx: boolean;
  worn_source: WornSource | null;
  /** Visual acuity sc/cc and dominant eye (lib/visual-acuity.ts). */
  clinical?: Clinical | null;
}

export interface StoredRx {
  id: string;
  kind: "worn" | "new" | null;
  rx_number: string | null;
  rx_date: string | null;
  rx_date_approx: boolean;
  worn_source: string | null;
  created_at: string;
  od: EyeRx & { prism: number | null; base: string | null };
  os: EyeRx & { prism: number | null; base: string | null };
  pd: number | null;
  pd_od: number | null;
  pd_os: number | null;
  seg_height: number | null;
  /** Visual acuity sc/cc and dominant eye (lib/visual-acuity.ts); null = not recorded. */
  clinical: Clinical | null;
  /**
   * F17 (lib/rx-use.ts): what the lenses made from this prescription were made for in the sale it came from —
   * "full" (the whole prescription) | "distance" | "near". The values above are ALWAYS the whole prescription.
   */
  rx_use: RxUse;
  /** F17: the prescription to make for `rx_use` (calculated on every read, never stored). */
  working_rx: WorkingRx;
}

const n = (v: unknown): number | null => (v === null || v === undefined || v === "" ? null : Number(v));
// `rx_date` is a DATE column: pg hands it back as midnight in the server's
// zone (UTC), so the UTC slice IS the stored day. Do not shift it to the
// store's zone — that would move every prescription one day back.
const isoDay = (v: unknown): string | null => (v ? new Date(v as string).toISOString().slice(0, 10) : null);

export function toStoredRx(r: Record<string, unknown>): StoredRx {
  const rx = {
    id: String(r.id),
    kind: (r.kind as StoredRx["kind"]) ?? null,
    rx_number: (r.rx_number as string | null) ?? null,
    rx_date: isoDay(r.rx_date),
    rx_date_approx: Boolean(r.rx_date_approx),
    worn_source: (r.worn_source as string | null) ?? null,
    created_at: new Date(r.created_at as string).toISOString(),
    od: { sph: n(r.od_sph), cyl: n(r.od_cyl), axis: n(r.od_axis), add: n(r.od_add), prism: n(r.od_prism), base: (r.od_base as string | null) ?? null },
    os: { sph: n(r.os_sph), cyl: n(r.os_cyl), axis: n(r.os_axis), add: n(r.os_add), prism: n(r.os_prism), base: (r.os_base as string | null) ?? null },
    pd: n(r.pd),
    pd_od: n(r.pd_od),
    pd_os: n(r.pd_os),
    seg_height: n(r.seg_height),
    clinical: r.clinical && typeof r.clinical === "object" ? (r.clinical as Clinical) : null,
  };
  return { ...rx, rx_use: "full", working_rx: workingRx(rx, "full") };
}

/**
 * F17: the `rx_use` of the sale each prescription was made for (pos_sale.rx_use, reached through the order's lens
 * lines, which carry `prescription_id`). Only the ones that are not "full" are returned; a read that fails (no
 * table, no sale: a web prescription) answers "full" for everything, never an error.
 */
export async function rxUseOfPrescriptions(container: MedusaContainer, ids: string[]): Promise<Map<string, RxUse>> {
  const out = new Map<string, RxUse>();
  const list = [...new Set(ids.filter(Boolean))];
  if (!list.length) return out;
  try {
    const res = (await pgOf(container).raw(
      `SELECT li.metadata->>'prescription_id' AS rid, ps.rx_use AS rx_use
         FROM order_line_item li
         JOIN order_item oi ON oi.item_id = li.id AND oi.deleted_at IS NULL
         JOIN pos_sale ps ON ps.order_id = oi.order_id AND ps.deleted_at IS NULL
        WHERE li.deleted_at IS NULL AND ps.rx_use <> 'full'
          AND li.metadata->>'prescription_id' IN (${list.map(() => "?").join(",")})`,
      list
    )) as { rows: Array<{ rid: string; rx_use: string }> };
    for (const row of res.rows) if (isRxUse(row.rx_use) && row.rx_use !== "full") out.set(String(row.rid), row.rx_use);
  } catch {
    // Without the link the prescription is read as the whole one, which is what it always is.
  }
  return out;
}

/**
 * The customer's prescriptions, oldest first. A "new" one (or a web one, kind
 * null) is what they were last made; a "worn" one is what they arrived with.
 */
async function customerPrescriptions(container: MedusaContainer, customerId: string): Promise<StoredRx[]> {
  const rows = await pgOf(container)("prescription")
    .whereNull("deleted_at")
    .where({ customer_id: customerId })
    .orderBy("created_at", "asc")
    .limit(200);
  const list = (rows as Array<Record<string, unknown>>).map(toStoredRx);
  // F17: the use of the sale each one was made for, with the prescription to make; the stored values stay whole.
  const uses = await rxUseOfPrescriptions(container, list.map((r) => r.id));
  return list.map((r) => (uses.has(r.id) ? { ...r, rx_use: uses.get(r.id) as RxUse, working_rx: workingRx(r, uses.get(r.id) as RxUse) } : r));
}

/**
 * What the customer was last made, proposed as the prescription they wear
 * today (HU-120: "if they bought before in any store, propose it").
 */
export async function lastPrescription(container: MedusaContainer, customerId: string): Promise<StoredRx | null> {
  const list = (await customerPrescriptions(container, customerId)).filter((r) => r.kind !== "worn");
  return list.length ? list[list.length - 1] : null;
}

export interface HistoryEntry extends StoredRx {
  /** Change against the previous entry of the series (null for the first). */
  change: OpticalChange | null;
}

/** How the customer's prescription changed purchase after purchase (HU-124). */
export async function opticalHistory(container: MedusaContainer, customerId: string, thresholds: Thresholds): Promise<HistoryEntry[]> {
  const list = await customerPrescriptions(container, customerId);
  const out: HistoryEntry[] = [];
  let prev: StoredRx | null = null;
  for (const rx of list) {
    const change = prev
      ? opticalChange(
          { od: prev.od, os: prev.os, rx_date: prev.rx_date ?? prev.created_at },
          { od: rx.od, os: rx.os },
          { now: new Date(rx.rx_date ? `${rx.rx_date}T12:00:00Z` : rx.created_at), thresholds }
        )
      : null;
    out.push({ ...rx, change });
    prev = rx;
  }
  return out;
}

function hasEyes(input: RxInput | null | undefined): input is RxInput {
  return Boolean(input?.rx?.od && input.rx.os);
}

/**
 * Validates the prescriptions before anything is written; throws PosError.
 * The new prescription is checked against each line's lens design and frame
 * (progressive needs a fitting height and enough frame; strong powers and
 * small frames) — "only combinations possible for that frame and prescription".
 */
export function checkPrescriptions(
  container: MedusaContainer,
  input: { new: RxInput | null; worn: RxInput | null },
  required: boolean,
  contexts: Array<{ usage_type?: string; eye_size?: number }> = [],
  designs: LensRxDesign[] = [],
  /** F17 (lib/rx-use.ts): the use of the sale, already resolved; "full" = as before. */
  rxUse: RxUse = "full"
): { warnings: unknown[] } {
  if (input.worn && !hasEyes(input.worn)) throw new PosError("bad_worn_prescription");
  if (!input.new) {
    if (required) throw new PosError("prescription_required");
    return { warnings: [] };
  }
  if (!hasEyes(input.new)) throw new PosError("prescription_required");
  // Read from a photo: a person must have confirmed it on screen.
  const unconfirmed = rxConfirmationProblem(input.new.rx);
  if (unconfirmed) throw new PosError(unconfirmed, 422, { field: "verified_by_user" });
  // The ADD must fit the lens design (single vision without, multifocal with the same in both eyes).
  const problem = lensRxProblems(designs, input.new.rx, rxUse);
  if (problem) throw new PosError(problem.reason, 422, problem.details);
  const svc = container.resolve<PrescriptionModuleService>(PRESCRIPTION_MODULE);
  const warnings: unknown[] = [];
  for (const ctx of contexts.length ? contexts : [{}]) {
    const validation = svc.validate({ ...input.new.rx, source: "manual", verified_by_user: true, file_url: null } as never, ctx);
    // Same rule as the web: a prescription the lab cannot cut is never stored.
    if (validation && validation.fulfillable === false) {
      throw new PosError("invalid_prescription", 422, { validation });
    }
    if (validation?.warnings?.length) warnings.push(...validation.warnings);
  }
  return { warnings };
}

async function nextRxNumber(container: MedusaContainer, now = new Date()): Promise<string> {
  // The store's year, not the server's: on New Year's Eve the till is still in
  // the old year while the UTC clock already turned (lib/pos.ts localYear).
  const year = localYear(now, tenant().timezone);
  const res = await pgOf(container).raw(
    `INSERT INTO rx_sequence (year, last_value) VALUES (?, 1)
     ON CONFLICT (year) DO UPDATE SET last_value = rx_sequence.last_value + 1
     RETURNING last_value`,
    [year]
  );
  return rxNumber(year, Number((res as { rows: Array<{ last_value: number }> }).rows[0].last_value));
}

async function insertPrescriptions(
  container: MedusaContainer,
  input: { new: RxInput | null; worn: RxInput | null },
  meta: { new: RxMeta | null; worn: RxMeta | null },
  customerId: string
): Promise<{ newId: string | null; wornId: string | null; rxNumber: string | null }> {
  const pg = pgOf(container);
  const row = (r: RxInput, m: RxMeta, kind: "worn" | "new", previous: string | null, number: string | null) => ({
    ...prescriptionColumns(r.rx),
    source: r.rx.source === "ocr" ? "ocr" : "manual",
    verified_by_user: storedVerifiedByUser(r.rx),
    file_url: typeof r.rx.file_url === "string" && /^rx\/[A-Za-z0-9._-]{1,200}$/.test(r.rx.file_url) ? r.rx.file_url : null,
    customer_id: customerId,
    kind,
    rx_date: m.rx_date,
    rx_date_approx: m.rx_date_approx,
    worn_source: kind === "worn" ? m.worn_source : null,
    previous_prescription_id: previous,
    rx_number: number,
    clinical: m.clinical ? JSON.stringify(m.clinical) : null,
  });
  let wornId: string | null = null;
  if (input.worn && meta.worn) {
    const [w] = await pg("prescription").insert(row(input.worn, meta.worn, "worn", null, null)).returning("id");
    wornId = (w as { id: string }).id;
  }
  if (!input.new || !meta.new) return { newId: null, wornId, rxNumber: null };
  const number = await nextRxNumber(container);
  const [nw] = await pg("prescription").insert(row(input.new, meta.new, "new", wornId, number)).returning("id");
  return { newId: (nw as { id: string }).id, wornId, rxNumber: number };
}

/**
 * The NEW prescription of a sale whose prescription came later (lib/rx-pending.ts):
 * the same row the till writes, with the next Rx number. Returns its id and number.
 */
export async function insertLatePrescription(container: MedusaContainer, customerId: string, rx: Prescription, rxDate: string | null, clinical: Clinical | null = null): Promise<{ id: string; rxNumber: string }> {
  const out = await insertPrescriptions(container, { new: { rx }, worn: null }, { new: { rx_date: rxDate, rx_date_approx: false, worn_source: null, clinical }, worn: null }, customerId);
  if (!out.newId || !out.rxNumber) throw new PosError("save_failed", 500);
  return { id: out.newId, rxNumber: out.rxNumber };
}

// ---------------------------------------------------------------------------
// Catalog and quote
// ---------------------------------------------------------------------------

export interface PosProductVariant {
  id: string;
  title: string;
  sku: string | null;
  barcode: string | null;
  /** The colour's own photo (variant metadata), null when the catalog has none. */
  image: string | null;
  /** Human colour name (variant metadata `color`), falling back to the variant title. */
  color: string | null;
  /**
   * Store price of this colour when it differs from the model's. Always null
   * today: the catalog prices by model and `quoteSale` charges the model price,
   * so a colour price here would contradict the quote.
   */
  price: number | null;
}

export interface PosProduct {
  product_id: string;
  title: string;
  thumbnail: string | null;
  /**
   * Frame only, in this store, before sales tax — WITH the owner's promotion on
   * the model in this store (store_item_discount). Null when it has no price.
   */
  price: number | null;
  /** The same price before the promotion (equal to `price` when there is none). */
  price_before: number | null;
  /** The owner's promotion on this model in this store, %; null = none. */
  discount_pct: number | null;
  variants: PosProductVariant[];
  /** Colours whose code (UPC/SKU, barcode) matched the search, best first; empty when found by name. */
  matched_variant_ids: string[];
  /** Display brand from product metadata ("Di Caprio"); null for an unscraped product. */
  brand: string | null;
  /** The model name — same as `title`, named for the card. */
  model: string;
  /** Up to four catalog photos, main first (thumbnail, then the gallery, then colour photos). */
  images: string[];
  /** Technical sheet for the card (raw slugs, mm); every field null when unscraped. */
  specs: PosFrameSpecs;
}

const MAX_CARD_IMAGES = 4;

const firstText = (...values: unknown[]): string | null => {
  for (const v of values) if (typeof v === "string" && v.trim()) return v.trim();
  return null;
};

/**
 * Products the owner priced as cases (rules with scope "case" this store can
 * see). Together with the catalogue's own word (`metadataSaysCase`: brand
 * case/cases, `metadata.kind` "case") it decides the scope — the matrix uses
 * the same test per store (lib/price-matrix.ts `storePriceScope`).
 */
function caseProductIds(rules: Array<{ scope: string; target: string | null }>): Set<string> {
  return new Set(rules.filter((r) => r.scope === "case" && r.target).map((r) => r.target as string));
}

/**
 * Catalog search by name, model handle or the code on the tag — UPC/SKU,
 * barcode, EAN — whole (a scanner) or in part (typed from the tag) (HU-20),
 * with each model's price in the store (HU-17: shown, never editable).
 */
/** A model the owner discontinued (any status but published; absent = not known, allowed). Pure. */
export const isDiscontinued = (status: string | null | undefined): boolean => typeof status === "string" && status !== "published";

export async function searchPosProducts(container: MedusaContainer, establishmentId: string, q: string): Promise<PosProduct[]> {
  const query = container.resolve(ContainerRegistrationKeys.QUERY);
  const term = q.trim().slice(0, 80);
  if (term.length < 2) return [];
  // Many scraped models have no `thumbnail`: the list falls back to their first
  // photo, then to a colour's photo, so the seller can recognise the frame.
  const fields = ["id", "title", "thumbnail", "metadata", "images.url", "variants.id", "variants.title", "variants.sku", "variants.barcode", "variants.metadata"];
  // Codes first (exact, then partial — rankCodeMatches); then the name and the handle.
  const like = `%${term}%`;
  const { data: byCode } = await query.graph({
    entity: "variant",
    fields: ["id", "product_id", "sku", "barcode", "ean", "upc"],
    filters: { $or: [{ sku: { $ilike: like } }, { barcode: { $ilike: like } }, { ean: { $ilike: like } }, { upc: { $ilike: like } }] } as never,
    pagination: { take: 60 },
  });
  const { productIds: codeIds, matched } = rankCodeMatches(byCode as VariantCodes[], term);
  const [{ data: exact }, { data: named }, assortment] = await Promise.all([
    codeIds.length
      ? // Published only, like the name search: a discontinued model found by its tag code is not for sale.
        query.graph({ entity: "product", fields, filters: { id: codeIds, status: "published" } as never }).then((r) => ({
          data: (r.data as Array<{ id: string }>).slice().sort((x, y) => codeIds.indexOf(x.id) - codeIds.indexOf(y.id)),
        }))
      : Promise.resolve({ data: [] as unknown[] }),
    query.graph({
      entity: "product",
      fields,
      filters: { $or: [{ title: { $ilike: like } }, { handle: { $ilike: like } }], status: "published" } as never,
      // Wider than the 20 shown: models the store does not expose are dropped below.
      pagination: { take: 60 },
    }),
    effectiveAssortmentRules(container, establishmentId),
  ]);
  const seen = new Set<string>();
  const products = ([...exact, ...named] as Array<{
    id: string;
    title: string;
    thumbnail?: string | null;
    metadata?: Record<string, unknown> | null;
    images?: Array<{ url?: string | null }> | null;
    variants?: Array<{ id: string; title?: string; sku?: string | null; barcode?: string | null; metadata?: Record<string, unknown> | null }>;
  }>)
    .filter((p) => (seen.has(p.id) ? false : (seen.add(p.id), true)))
    .filter((p) => isExposed(assortment, { id: p.id, brand: brandOf(p.metadata) }))
    .slice(0, 20);
  const [rules, prices, discounts] = await Promise.all([
    openRules(container, [establishmentId]),
    productPrices(container, products.map((p) => p.id)),
    storeDiscountIndex(container, [establishmentId]),
  ]);
  const byId = new Map(prices.map((p) => [p.product_id, p.price]));
  const caseIds = caseProductIds(rules);
  return products.map((p) => {
    const base = byId.get(p.id) ?? null;
    const variants: PosProductVariant[] = (p.variants ?? []).map((v) => ({
      id: v.id,
      title: v.title ?? "",
      sku: v.sku ?? null,
      barcode: v.barcode ?? null,
      // Absolute (lib/image-url.ts): the catalogue stores bare bucket keys.
      image: absoluteImageUrl(firstText(v.metadata?.["image"])),
      color: firstText(v.metadata?.["color"], v.title),
      price: null,
    }));
    const thumbnail = absoluteImageUrl(firstText(p.thumbnail, p.images?.[0]?.url, ...variants.map((v) => v.image)));
    // Main photo first, then the gallery, then the colours' photos — deduplicated.
    const images = absoluteImageUrls([thumbnail, ...(p.images ?? []).map((i) => i.url), ...variants.map((v) => v.image)]).slice(0, MAX_CARD_IMAGES);
    const brandSlug = brandOf(p.metadata);
    // The store's brand price applies when the model has no exact price (v2).
    const priced =
      base === null
        ? null
        : storeLinePrice(rules, { establishmentId, scope: caseIds.has(p.id) || metadataSaysCase(p.metadata) ? "case" : "frame", target: p.id, base, lenses: 0, brand: brandSlug });
    const before = priced ? priced.total : null;
    // The model's own discount, else its brand's (v2).
    const discountPct = productDiscountOf(discounts, establishmentId, p.id, brandSlug);
    return {
      product_id: p.id,
      title: p.title,
      thumbnail,
      // The same promotion `quoteSale` applies, so the card and the quote agree.
      price: before === null ? null : dollars(applyPct(cents(before), discountPct)),
      price_before: before,
      discount_pct: before === null ? null : discountPct,
      variants,
      matched_variant_ids: matched.get(p.id) ?? [],
      brand: frameBrand(p.metadata),
      model: p.title,
      images,
      specs: posFrameSpecs(p.metadata),
    };
  });
}

export interface QuotedLine {
  kind: PosLine["kind"];
  variant_id: string | null;
  product_id: string | null;
  title: string;
  variant_title: string | null;
  sku: string | null;
  selection: PosLine["selection"];
  description: string | null;
  /** Own frame: brand, model, color and size the clerk typed (null = a catalog frame or not given). */
  own_frame: PosLine["own_frame"];
  /** Lens design category (sv | bifocal | prog), null for a bare frame. */
  lens_category: string | null;
  /** The design needs an ADD in the prescription (bifocal, progressive). */
  lens_requires_add: boolean;
  /** Frame size from the catalog, for the prescription check and the lab ticket. */
  eye_size: number | null;
  /**
   * Store list price of the line, before the seller's discount and tax — and
   * AFTER the owner's per-article promotion (`promo`), so the seller's
   * discount, its limit and the approval all work on the reduced price.
   */
  list: number;
  frame: number;
  /**
   * Store frame off the catalog: what the shop paid for it, in cents (T09).
   * Never part of the price or the receipts; null = unknown ("sin definir").
   */
  frame_cost_cents?: number | null;
  lenses: number;
  /** Sales tax baked into unit_price: only a frame sold without lenses (as on the web). */
  tax_amount: number;
  tax_rate: number;
  unit_price: number;
  /** `brand` (v2): the store's price for every model of the brand (lib/store-pricing.ts). */
  frame_source: "store_exact" | "brand" | "adjusted" | "own_frame" | "store_frame";
  below_minimum: boolean;
  /** The owner's promotion on this line (lib/price-matrix.ts `promoStoreLine`); null = none. */
  promo: LinePromo | null;
  /**
   * F26 (lib/frame-warranty.ts): the warranties bought on this line. NOT discounted, NOT part of `frame` or `lenses`, not counted
   * for the minimum price: `list` = frame + lenses + warranties, `unit_price` = frame + lenses after the discount + warranties +
   * tax, and `tax_amount` includes their tax (only the ones declared taxable).
   */
  warranties: QuotedWarranty[];
}

export interface Quote {
  lines: QuotedLine[];
  discount_pct: number;
  /** Before discount and tax. */
  list_cents: number;
  discount_cents: number;
  tax_cents: number;
  total: number;
  total_cents: number;
  /** Some line goes under its minimum price after the discount. */
  below_minimum: boolean;
  /** F24 · F26: Σ of every warranty of every line, cents without tax: the one «Garantías» figure of the books. */
  warranty_cents: number;
  /** F26: the small print (template) of each warranty quoted, to freeze it on the lines when the sale is recorded. */
  warranty_terms?: Record<string, Bi>;
  /** F26: there was some paid warranty to offer for this sale in this store. */
  warranty_offered?: boolean | null;
}

export async function quoteSale(
  container: MedusaContainer,
  establishmentId: string,
  lines: PosLine[],
  discountPct = 0
): Promise<Quote> {
  const query = container.resolve(ContainerRegistrationKeys.QUERY);
  const pg = pgOf(container);

  const variantIds = [...new Set(lines.map((l) => l.variant_id).filter((v): v is string => Boolean(v)))];
  const { data: variants } = variantIds.length
    ? await query.graph({
        entity: "variant",
        fields: ["id", "title", "sku", "product.id", "product.title", "product.status"],
        filters: { id: variantIds },
      })
    : { data: [] as unknown[] };
  const variantById = new Map(
    (variants as Array<{ id: string; title?: string; sku?: string | null; product?: { id: string; title?: string; status?: string | null } }>).map((v) => [v.id, v])
  );
  const productIds = [...new Set([...variantById.values()].map((v) => v.product?.id).filter((v): v is string => Boolean(v)))];
  const [rules, prices, settings, metadata, assortment, discounts] = await Promise.all([
    openRules(container, [establishmentId]),
    productPrices(container, productIds),
    resolveStoreSettings(container),
    loadProductMetadata(pg, productIds),
    effectiveAssortmentRules(container, establishmentId),
    storeDiscountIndex(container, [establishmentId]),
  ]);
  const priceById = new Map(prices.map((p) => [p.product_id, p.price]));
  const caseIds = caseProductIds(rules);
  // F26: the catalog is always read: the included warranties attach by themselves, so a sale must not go on without it.
  const catalog: CatalogWarranty[] = await listWarranties(container);
  const warrantyTerms: Record<string, Bi> = {};
  // What could have been bought (the included ones are not an offer).
  const offerable = warrantiesForStore(catalog, establishmentId).filter((w) => !w.included);
  let offered = false;

  const quoted: QuotedLine[] = [];
  for (const line of lines) {
    let lensParts: { lens_base_cents: number; photo_cents: number; ar_cents: number };
    let category: string | null;
    let requiresAdd: boolean;
    let finish: LensFinish | null;
    try {
      const b = await computeLensBreakdown(pg, line.selection, establishmentId);
      lensParts = { lens_base_cents: b.lens_base_cents, photo_cents: b.photo_cents, ar_cents: b.ar_cents };
      category = b.category;
      requiresAdd = b.requires_add;
      finish = b.finish;
    } catch (e) {
      // The finish the seller picked has no priced cell (a digital single
      // vision the owner has not priced yet, or "stock" on a progressive).
      if (e instanceof LensFinishError) throw new PosError(e.reason, 422, { design_code: e.design_code, material_code: e.material_code, finish: e.finish });
      // A photochromic or AR the list does not offer for that design (lib/pos-lens-rules.ts).
      if (e instanceof LensOptionError) throw new PosError(e.reason, 422, { code: e.code, design_code: e.design_code, category: e.category });
      throw new PosError("bad_lens");
    }

    let listFrame: number;
    let listLenses: number;
    let frameSource: QuotedLine["frame_source"];
    let promo: LinePromo | null;
    let min = { frame_min: null as number | null, floor_pct: null as number | null };
    let isCase = false;
    const variant = line.variant_id ? variantById.get(line.variant_id) : undefined;
    const productId = variant?.product?.id ?? null;
    // The owner's promotion on each part of this line in this store (store_item_discount).
    // v2: the model's brand slug, so the store's brand price and brand discount apply.
    const brandSlug = productId ? brandOf(metadata.get(productId)) || null : null;
    const pcts = discounts.size ? linePromoPcts(discounts, establishmentId, { productId, brandSlug, selection: line.selection, category, finish }) : NO_PROMO;

    if (line.kind === "own_frame" || line.kind === "store_frame") {
      // The customer's own frame is not sold; a store frame off the catalog is
      // sold at the price the seller typed, untouched by the catalog's store
      // rules (there is no catalog price to adjust). Either way the store's
      // adjustment applies to the lenses alone (a fixed amount lands on the
      // frame part when the base is 0, so move it).
      const sp = promoStoreLine(rules, { establishmentId, scope: "frame", target: "", base: 0, lens: lensParts }, pcts);
      listFrame = line.kind === "store_frame" ? dollars(line.frame_price_cents ?? 0) : 0;
      listLenses = dollars(cents(sp.frame) + cents(sp.lenses));
      frameSource = line.kind;
      promo = sp.promo;
      min = lineMinimum(rules, { establishmentId, scope: "frame", target: "" });
    } else {
      if (!variant || !productId) throw new PosError("bad_variant");
      // A discontinued model (draft, «Productos y precios» → descontinuar) leaves
      // the till too: the search hides it, this stops a stale screen or a scan.
      if (isDiscontinued(variant.product?.status)) throw new PosError("discontinued");
      // The store only sells what it exposes (store-assortment.ts); the search
      // already hides the rest, this stops a stale screen or a scanned code.
      if (!isExposed(assortment, { id: productId, brand: brandOf(metadata.get(productId)) })) {
        throw new PosError("not_exposed");
      }
      const base = priceById.get(productId);
      if (base == null) throw new PosError("no_price");
      const scope = caseIds.has(productId) || metadataSaysCase(metadata.get(productId)) ? "case" : "frame";
      isCase = scope === "case";
      const sp = promoStoreLine(rules, { establishmentId, scope, target: productId, brand: brandSlug, base, lens: lensParts }, pcts);
      listFrame = sp.frame;
      listLenses = sp.lenses;
      frameSource = sp.before.frame_source;
      promo = sp.promo;
      min = lineMinimum(rules, { establishmentId, scope, target: productId });
    }

    // The list of frame + lenses: the minimum price and the seller's discount work on this, never on the warranty.
    const listGoods = dollars(cents(listFrame) + cents(listLenses));
    const d = discountLine({ frame: listFrame, lenses: listLenses }, discountPct);
    // F26: the warranties asked for on this line: flat extras, no discount, no promotion (lib/frame-warranty.ts).
    const facts = { kind: line.kind, isCase, design_code: line.selection.design_code, ar_code: line.selection.ar_code };
    const verdict = lineWarranties({ ids: line.warranty_ids, frameFlag: line.warranty === true, catalog, storeId: establishmentId, line: facts, taxRate: settings.frame_tax_rate });
    if (!verdict.ok) throw new PosError(verdict.reason);
    const warranties = verdict.warranties;
    for (const w of verdict.chosen) warrantyTerms[w.id] = w.text;
    offered = offered || warranties.some((w) => !w.included) || offerable.some((w) => warrantyFits(w.applies_to, facts));
    const extra = lineWarrantyCents({ warranties });
    const list = dollars(cents(listGoods) + extra.price_cents);
    // Sales tax only on a frame sold without lenses: prescription lenses are a
    // medical product (same rule as the web's configured-line route).
    let tax_rate = 0;
    let tax_amount = 0;
    if (line.kind !== "own_frame" && line.selection.design_code === "frame-only" && settings.frame_tax_rate > 0) {
      tax_rate = settings.frame_tax_rate;
      tax_amount = dollars(cents(d.total * tax_rate));
    }
    // The warranties' own tax (0 unless taxable) is part of the line's tax.
    if (extra.tax_cents > 0) {
      tax_rate = settings.frame_tax_rate;
      tax_amount = dollars(cents(tax_amount) + extra.tax_cents);
    }
    const md = productId ? metadata.get(productId) ?? {} : {};
    const eye = Number(md["eye_size"]);
    quoted.push({
      kind: line.kind,
      variant_id: variant?.id ?? null,
      product_id: productId,
      title: line.kind === "frame" ? variant?.product?.title ?? "" : line.description || "",
      variant_title: variant?.title ?? null,
      sku: variant?.sku ?? null,
      selection: line.selection,
      description: line.description,
      own_frame: line.own_frame,
      lens_category: line.selection.design_code === "frame-only" ? null : category,
      lens_requires_add: line.selection.design_code === "frame-only" ? false : requiresAdd,
      // The customer's own frame: the lens width they gave (small-frame checks use it too).
      eye_size: line.kind === "frame" ? (Number.isFinite(eye) && eye > 0 ? eye : null) : line.own_frame?.eye_size ?? null,
      list,
      frame: d.frame,
      frame_cost_cents: line.kind === "store_frame" ? line.frame_cost_cents ?? null : null,
      lenses: d.lenses,
      tax_amount,
      tax_rate,
      unit_price: dollars(cents(d.total) + cents(tax_amount) + extra.price_cents),
      frame_source: frameSource,
      below_minimum: discountPct > 0 && belowMinimum(min, { list: listGoods, frame: d.frame, total: d.total }),
      promo,
      warranties,
    });
  }

  const list_cents = quoted.reduce((s, l) => s + cents(l.list), 0);
  const tax_cents = quoted.reduce((s, l) => s + cents(l.tax_amount), 0);
  const total_cents = quoted.reduce((s, l) => s + cents(l.unit_price), 0);
  return {
    lines: quoted,
    discount_pct: discountPct,
    list_cents,
    discount_cents: list_cents - (total_cents - tax_cents),
    tax_cents,
    total: dollars(total_cents),
    total_cents,
    below_minimum: quoted.some((l) => l.below_minimum),
    warranty_cents: quoted.reduce((s, l) => s + lineWarrantyCents(l).price_cents, 0),
    warranty_terms: warrantyTerms,
    warranty_offered: offered,
  };
}

/** Prescription checks for each line with lenses: lens design and frame size. */
export function rxContexts(quote: Quote): Array<{ usage_type?: string; eye_size?: number }> {
  return quote.lines
    .filter((l) => l.lens_category)
    .map((l) => ({
      ...(l.lens_category === "prog" ? { usage_type: "progressive" } : {}),
      ...(l.eye_size ? { eye_size: l.eye_size } : {}),
    }));
}

/** The lens designs of a quote, for the ADD rules (lib/pos-lens-rules.ts). */
export function rxDesigns(quote: Quote): LensRxDesign[] {
  return quote.lines
    .filter((l) => l.lens_category)
    .map((l) => ({ code: l.selection.design_code, category: l.lens_category, requires_add: l.lens_requires_add }));
}

// ---------------------------------------------------------------------------
// Discount approvals (HU-16, HU-26)
// ---------------------------------------------------------------------------

export interface ApprovalRow {
  id: string;
  establishment_id: string;
  terminal_id: string | null;
  requested_by: string;
  discount_pct: number;
  limit_pct: number | null;
  below_minimum: boolean;
  list: number;
  total: number;
  lines: Array<{ title: string; list: number }>;
  reason: string | null;
  status: string;
  decided_by: string | null;
  decided_at: string | null;
  decision_note: string | null;
  expires_at: string;
  /** F16: the request lapsed without being used (`status === "expired"`: a pending or approved one past its `expires_at`). */
  expired: boolean;
  sale_id: string | null;
  created_at: string;
}

/**
 * F16 · THE definition of a live («pendiente») discount approval: `status` is still `pending` AND it has not expired. Every
 * counter of «aprobaciones pendientes» (Estado de tienda, la franja «Ahora mismo», alertas de atención, `?status=pending`)
 * uses it, so they cannot disagree. Pure; takes a raw row (`expires_at` a Date/ISO string) or an `ApprovalRow`.
 * An approval with no `expires_at` never lapses. `now` is injectable for tests.
 */
export function isLiveApproval(row: { status: string; expires_at?: string | Date | null }, now: Date = new Date()): boolean {
  if (row.status !== "pending") return false;
  if (row.expires_at == null) return true;
  const at = new Date(row.expires_at).getTime();
  return Number.isNaN(at) ? false : at > now.getTime();
}

const toApproval = (r: Record<string, unknown>): ApprovalRow => ({
  id: String(r.id),
  establishment_id: String(r.establishment_id),
  terminal_id: (r.terminal_id as string | null) ?? null,
  requested_by: String(r.requested_by),
  discount_pct: Number(r.discount_pct),
  limit_pct: r.limit_pct == null ? null : Number(r.limit_pct),
  below_minimum: Boolean(r.below_minimum),
  list: dollars(Number(r.list_cents)),
  total: dollars(Number(r.total_cents)),
  lines: Array.isArray(r.lines) ? (r.lines as ApprovalRow["lines"]) : [],
  reason: (r.reason as string | null) ?? null,
  status: new Date(r.expires_at as string) < new Date() && (r.status === "pending" || r.status === "approved") ? "expired" : String(r.status),
  decided_by: (r.decided_by as string | null) ?? null,
  decided_at: r.decided_at ? new Date(r.decided_at as string).toISOString() : null,
  decision_note: (r.decision_note as string | null) ?? null,
  expires_at: new Date(r.expires_at as string).toISOString(),
  expired: new Date(r.expires_at as string) < new Date() && (r.status === "pending" || r.status === "approved"),
  sale_id: (r.sale_id as string | null) ?? null,
  created_at: new Date(r.created_at as string).toISOString(),
});

export async function getApproval(container: MedusaContainer, id: string): Promise<ApprovalRow | null> {
  const [row] = await pos(container).listDiscountApprovals({ id }, { take: 1 });
  return row ? toApproval(row as unknown as Record<string, unknown>) : null;
}

export async function listApprovals(
  container: MedusaContainer,
  filters: { status?: string; establishmentIds?: string[] | null; requestedBy?: string },
  take = 100
): Promise<ApprovalRow[]> {
  const where: Record<string, unknown> = {};
  if (filters.status === "pending") where.status = "pending";
  else if (filters.status) where.status = filters.status;
  if (filters.establishmentIds) where.establishment_id = filters.establishmentIds;
  if (filters.requestedBy) where.requested_by = filters.requestedBy;
  const rows = await pos(container).listDiscountApprovals(where as never, { take, order: { created_at: "DESC" } });
  // F16: «pendiente» = pending AND not expired (isLiveApproval). A lapsed request keeps `status = pending` in the table until
  // someone touches it, so asking for the pending ones must drop it here; without a status filter it still comes back (`expired: true`).
  const live = filters.status === "pending" ? rows.filter((r) => isLiveApproval(r as unknown as { status: string; expires_at: string | Date })) : rows;
  return live.map((r) => toApproval(r as unknown as Record<string, unknown>));
}

export async function createApproval(
  container: MedusaContainer,
  input: { store: EstablishmentRow; terminalId: string | null; requestedBy: string; quote: Quote; limitPct: number | null; reason: string | null }
): Promise<ApprovalRow> {
  const created = await pos(container).createDiscountApprovals({
    establishment_id: input.store.id,
    terminal_id: input.terminalId,
    requested_by: input.requestedBy,
    discount_pct: input.quote.discount_pct,
    limit_pct: input.limitPct,
    below_minimum: input.quote.below_minimum,
    // F24: the approver sees the discount on frame + lenses; the frame warranty is not part of it (discountBase).
    list_cents: discountBase(input.quote).list_cents,
    total_cents: discountBase(input.quote).total_cents,
    lines: input.quote.lines.map((l) => ({ title: l.title, list: dollars(cents(l.list) - lineWarrantyCents(l).price_cents) })) as unknown as Record<string, unknown>,
    reason: input.reason,
    expires_at: new Date(Date.now() + APPROVAL_TTL_HOURS * 3600 * 1000),
  });
  await recordAudit(container, {
    actorId: input.requestedBy,
    action: "discount.request",
    entity: "discount_approval",
    entityId: created.id,
    establishmentId: input.store.id,
    after: { pct: input.quote.discount_pct, limit_pct: input.limitPct, below_minimum: input.quote.below_minimum, list_cents: discountBase(input.quote).list_cents, total_cents: discountBase(input.quote).total_cents },
  });
  return toApproval(created as unknown as Record<string, unknown>);
}

/** A statement and its bindings, kept apart from the connection so the guards can be unit-tested. */
export interface SqlPlan {
  sql: string;
  bindings: Array<string | number | null>;
}

/** Rows a `pg.raw` UPDATE … RETURNING gave back (the pg driver shape). */
type RawRows<T> = { rows: T[] };

/**
 * The decision as one guarded UPDATE. Two owners deciding the same request
 * at once (or one double-clicking) used to both read "pending" and both
 * write: the second decision silently overwrote the first, and both were
 * audited as if taken. With the status in the WHERE clause the database lets
 * exactly one through; the loser gets 0 rows and is told the current state.
 * An expired request is left alone for the same reason `toApproval` reports
 * it as expired: nobody can approve what the till can no longer use.
 */
export function approvalDecisionPlan(id: string, decision: "approved" | "rejected", actorId: string, note: string | null): SqlPlan {
  return {
    sql: `UPDATE discount_approval
             SET status = ?, decided_by = ?, decided_at = now(), decision_note = ?, updated_at = now()
           WHERE id = ? AND deleted_at IS NULL AND status = 'pending' AND expires_at > now()
       RETURNING *`,
    bindings: [decision, actorId, note, id],
  };
}

/** Owner or superadmin decision; only a pending, unexpired request can be decided. */
export async function decideApproval(
  container: MedusaContainer,
  id: string,
  decision: "approved" | "rejected",
  actorId: string,
  note: string | null
): Promise<ApprovalRow> {
  const plan = approvalDecisionPlan(id, decision, actorId, note);
  const res = (await pgOf(container).raw(plan.sql, plan.bindings)) as RawRows<Record<string, unknown>>;
  const row = res.rows[0];
  if (!row) {
    // Lost the race, or there was nothing to decide: say which.
    const current = await getApproval(container, id);
    if (!current) throw new PosError("approval_not_found", 404);
    throw new PosError(`approval_${current.status === "pending" ? "expired" : current.status}`, 409);
  }
  const decided = toApproval(row);
  await recordAudit(container, {
    actorId,
    action: decision === "approved" ? "discount.approve" : "discount.reject",
    entity: "discount_approval",
    entityId: id,
    establishmentId: decided.establishment_id,
    before: { status: "pending" },
    after: { status: decision, pct: decided.discount_pct, note },
  });
  return decided;
}

/**
 * Takes an approved discount for a sale about to be recorded. The approval is
 * single-use, but `assertApprovalFits` only *reads* it: two tills recording
 * two sales with the same approval id at the same moment both saw "approved"
 * and both sold with the discount, and the second `status = 'used'` write
 * hid the first. The status guard makes the database the arbiter — one
 * UPDATE matches, the other finds 0 rows. The expiry is checked here too, by
 * the database clock, so a request that lapsed between the read and the
 * claim is not consumed.
 */
export function approvalClaimPlan(id: string): SqlPlan {
  return {
    sql: `UPDATE discount_approval
             SET status = 'used', updated_at = now()
           WHERE id = ? AND deleted_at IS NULL AND status = 'approved'
             AND (expires_at IS NULL OR expires_at > now())
       RETURNING id`,
    bindings: [id],
  };
}

/**
 * Gives a claimed approval back when the sale it was taken for never got its
 * row. Guarded on `sale_id IS NULL`: once the sale exists the approval is
 * spent for good, whatever fails afterwards.
 */
export function approvalReleasePlan(id: string): SqlPlan {
  return {
    sql: `UPDATE discount_approval
             SET status = 'approved', updated_at = now()
           WHERE id = ? AND status = 'used' AND sale_id IS NULL
       RETURNING id`,
    bindings: [id],
  };
}

/** Claims the approval or throws the reason it cannot be used (`approval_used`, `approval_expired`…). */
export async function claimApproval(container: MedusaContainer, id: string): Promise<void> {
  const plan = approvalClaimPlan(id);
  const res = (await pgOf(container).raw(plan.sql, plan.bindings)) as RawRows<{ id: string }>;
  if (res.rows.length) return;
  const current = await getApproval(container, id);
  if (!current) throw new PosError("approval_not_found", 404);
  // "approved" on re-read means the claim lost only to the clock: it expired
  // between our read and the UPDATE and `toApproval` has not caught up yet.
  throw new PosError(current.status === "approved" ? "approval_expired" : `approval_${current.status}`, 409);
}

/** Best-effort release (logged, never thrown): the caller is already failing and must rethrow its own error. */
export async function releaseApproval(container: MedusaContainer, id: string): Promise<void> {
  const logger = container.resolve<Logger>(ContainerRegistrationKeys.LOGGER);
  try {
    const plan = approvalReleasePlan(id);
    const res = (await pgOf(container).raw(plan.sql, plan.bindings)) as RawRows<{ id: string }>;
    if (res.rows.length) logger.warn(`[pos] approval ${id} released: the sale it was claimed for was not recorded.`);
  } catch (e) {
    logger.error(`[pos] approval ${id} could not be released after a failed sale: ${(e as Error).message}`);
  }
}

/**
 * The approval a sale carries must be approved, unexpired, unused, for this
 * store and for exactly this quote (same list total and percentage).
 */
export function assertApprovalFits(a: ApprovalRow | null, store: EstablishmentRow, quote: Quote): asserts a is ApprovalRow {
  if (!a) throw new PosError("approval_required", 409);
  if (a.status !== "approved") throw new PosError(`approval_${a.status}`, 409);
  if (a.establishment_id !== store.id) throw new PosError("approval_mismatch", 409);
  if (cents(a.list) !== discountBase(quote).list_cents || a.discount_pct !== quote.discount_pct) throw new PosError("approval_mismatch", 409);
}

// ---------------------------------------------------------------------------
// Sale
// ---------------------------------------------------------------------------

export interface CreateSaleInput {
  store: EstablishmentRow;
  terminal: TerminalRow;
  sellerId: string | null;
  sellerCode: string | null;
  customer: PosCustomer;
  customerId: string | null;
  lines: PosLine[];
  quote: Quote;
  payments: CleanedPayments;
  /** Required when the discount needs approval (route decides). */
  approvalId: string | null;
  needsApproval: boolean;
  prescriptions: { new: RxInput | null; worn: RxInput | null };
  rxMeta: { new: RxMeta | null; worn: RxMeta | null };
  thresholds: Thresholds;
  delivery: "pickup" | "ship";
  notifyEmail: boolean;
  /** The patient asked for the stage notices by SMS too (the till's switch). */
  notifySms?: boolean;
  /**
   * The lenses are sold before the prescription exists (the patient goes to
   * the exam and comes back): the sale, the order and its lens lines say so,
   * and the lab ticket waits until the prescription is added from the sale.
   */
  rxPending?: boolean;
  /** F17 (lib/rx-use.ts): what the lenses are made for — the whole prescription (default), distance only or near only. Already resolved. */
  rxUse?: RxUse;
  /** The promotion the sale used (lib/pos-promotion.ts), copied onto the sale. */
  promotion?: AppliedPromotion | null;
  /** Patient data recorded as missing (lib/pos.ts missingCustomerData). */
  missing?: MissingKey[];
  /** The sale happened on an earlier day (lib/sale-date.ts); null/absent = now. */
  backdate?: Backdate | null;
  idempotencyKey: string | null;
}

export interface CreatedSale {
  id: string;
  number: string;
  /** The day it was recorded as, when backdated (lib/sale-date.ts). */
  sold_on?: string | null;
  /** Set when the backdated sale was recorded as already delivered. */
  delivered_at?: string | null;
  order_id: string;
  display_id: number | null;
  total: number;
  paid: number;
  insurance: number;
  balance: number;
  tray: string | null;
  rx_number: string | null;
  promised_on: string | null;
  /** "Daño óptico" for the screen only — never on receipts, emails or Sheets. */
  optical_change: OpticalChange | null;
  /**
   * True when the till sent a photo of a typed frame (the patient's or one off
   * the catalog) and the private bucket did not keep it. The sale stands; the
   * till says so, because the receipt and the lab ticket go out without it.
   */
  frame_photo_failed?: boolean;
  /** True when this response is a replay of an earlier identical request. */
  replayed?: boolean;
  /** Sold with the prescription pending (lib/rx-pending.ts): the lab ticket waits for it. */
  rx_pending?: boolean;
  /** F17 (lib/rx-use.ts): what the lenses were made for — "full" (the whole prescription) | "distance" | "near". */
  rx_use?: RxUse;
  /** What the sale was recorded without (lib/pos.ts saleMissing): the till says it and how to complete it. */
  missing?: MissingKey[];
}

/** Sales currently being recorded, by idempotency key (one process; the unique index covers the rest). */
const inFlight = new Map<string, Promise<CreatedSale>>();

async function usdRegionId(container: MedusaContainer): Promise<string> {
  const query = container.resolve(ContainerRegistrationKeys.QUERY);
  const { data } = await query.graph({ entity: "region", fields: ["id", "currency_code"] });
  const region = (data as Array<{ id: string; currency_code: string }>).find((r) => r.currency_code === "usd");
  if (!region) throw new PosError("no_region", 503);
  return region.id;
}

/** Next number of a store's sequence; atomic, so two tills never get the same one. */
export async function nextSaleSeq(container: MedusaContainer, establishmentId: string): Promise<number> {
  const res = await pgOf(container).raw(
    `INSERT INTO pos_sale_counter (establishment_id, last_seq) VALUES (?, 1)
     ON CONFLICT (establishment_id) DO UPDATE SET last_seq = pos_sale_counter.last_seq + 1
     RETURNING last_seq`,
    [establishmentId]
  );
  return Number((res as { rows: Array<{ last_seq: number }> }).rows[0].last_seq);
}

async function replayOf(container: MedusaContainer, key: string): Promise<CreatedSale | null> {
  const [s] = await pos(container).listPosSales({ idempotency_key: key } as never, { take: 1 });
  if (!s) return null;
  const sale = s as unknown as Record<string, unknown>;
  return {
    id: String(sale.id),
    number: String(sale.number),
    order_id: String(sale.order_id),
    display_id: null,
    total: dollars(Number(sale.total_cents)),
    paid: dollars(Number(sale.paid_cents)),
    insurance: dollars(Number(sale.insurance_cents)),
    balance: dollars(Number(sale.balance_cents)),
    tray: sale.tray_number == null ? null : `${String(sale.number).split("-")[0]}-${sale.tray_number}`,
    rx_number: null,
    promised_on: (sale.promised_on as string | null) ?? null,
    optical_change: null,
    replayed: true,
    rx_pending: sale.rx_pending === true,
    rx_use: isRxUse(sale.rx_use) ? sale.rx_use : "full",
    missing: saleMissing(sale.missing, { rx_pending: sale.rx_pending === true, paid: Number(sale.paid_cents) / 100, insurance: Number(sale.insurance_cents) / 100, total: Number(sale.total_cents) / 100 }),
  };
}

export async function createPosSale(container: MedusaContainer, input: CreateSaleInput): Promise<CreatedSale> {
  const key = input.idempotencyKey;
  if (key) {
    const done = await replayOf(container, key);
    if (done) return done;
    const running = inFlight.get(key);
    if (running) return { ...(await running), replayed: true };
  }
  const work = recordSale(container, input);
  if (key) inFlight.set(key, work);
  try {
    return await work;
  } finally {
    if (key) inFlight.delete(key);
  }
}

async function recordSale(container: MedusaContainer, input: CreateSaleInput): Promise<CreatedSale> {
  const logger = container.resolve<Logger>(ContainerRegistrationKeys.LOGGER);
  const { store, quote } = input;
  if (!store.sales_channel_id) throw new PosError("store_without_channel", 409);

  // Every query here is a round trip to the database (~45 ms from the server
  // in staging, see "db ping" in pos-after-sale.ts), so whatever does not
  // depend on another step runs alongside it. Reads first: nothing is written
  // until the approval is known to fit.
  const [regionId, approval] = await Promise.all([
    usdRegionId(container),
    input.needsApproval && input.approvalId ? getApproval(container, input.approvalId) : Promise.resolve(null),
  ]);
  if (input.needsApproval) assertApprovalFits(approval, store, quote);

  // From here on the approval is spent. Everything up to the sale row is a
  // chain of writes (customer, prescriptions, cart, order) any of which can
  // fail; if one does, the approval goes back so the till can retry with it.
  if (approval) await claimApproval(container, approval.id);
  let placed: PlacedSale;
  try {
    placed = await placeOrderAndSale(container, input, approval, regionId);
  } catch (e) {
    if (approval) await releaseApproval(container, approval.id);
    throw e;
  }
  const { sale, orderId, number, promisedOn, withLenses, rx, framePhotoFailed } = placed;
  const svc = pos(container);
  const p = input.payments;
  // Tray, payments and the approval touch different rows of the new sale:
  // none waits for the others. The order's stamp below needs the tray. The
  // approval was already claimed (status "used") before the order was placed;
  // only the link to the sale is written now that the sale exists.
  const b = input.backdate ?? null;
  // An old sale recorded as already delivered takes no tray: the glasses are not in the store.
  const [tray] = await Promise.all([
    withLenses && !b?.delivered
      ? takeTray(container, store.id, sale.id).then(async (n) => {
          await svc.updatePosSales({ id: sale.id, tray_number: n });
          return n;
        })
      : Promise.resolve(null),
    writePayments(container, { saleId: sale.id, orderId, establishmentId: store.id, terminalId: input.terminal.id, actorId: input.sellerId, kind: "deposit", payments: p.payments, paidAt: b && b.moneyOn === "sale" ? b.soldAt : null }),
    approval ? svc.updateDiscountApprovals({ id: approval.id, sale_id: sale.id } as never) : Promise.resolve(),
  ]);

  // The order board, the Sheet and the emails show the store's number and the
  // balance. Best-effort: the sale row already links both ways.
  let displayId: number | null = null;
  try {
    displayId = await stampOrder(container, orderId, {
      pos_sale_number: number,
      pos_sale_id: sale.id,
      tray: tray === null ? null : `${store.code}-${tray}`,
      balance_due_cents: p.balance_cents,
      paid_cents: p.paid_cents + p.insurance_cents,
      promised_on: promisedOn,
      // F17: the order board shows what the lenses are made for (lib/rx-use.ts); only when it is not the whole prescription.
      ...(withLenses && rx.newId && input.rxUse && input.rxUse !== "full" ? { rx_use: input.rxUse } : {}),
    });
  } catch (e) {
    logger.warn(`[pos] sale ${number}: could not stamp the order ${orderId}: ${(e as Error).message}`);
  }

  // Dashboards (sale_fact), after the order carries the sale's id.
  await projectOrder(container, orderId);

  // Recorded as already delivered (lib/sale-date.ts): delivered as of that day, silently.
  let deliveredAt: string | null = null;
  if (b?.delivered && p.balance_cents === 0) {
    const row = await getSale(container, sale.id);
    if (row) deliveredAt = (await markDelivered(container, row, { actorId: input.sellerId, at: b.soldAt, silent: true })).delivered_at;
  }

  logger.info(`[pos] sale ${number} (order ${orderId}) by ${input.sellerCode ?? input.sellerId ?? "?"} at ${input.terminal.code}: ${quote.total_cents} cents, paid ${p.paid_cents}, balance ${p.balance_cents}`);

  const pn = input.prescriptions;
  const change =
    pn.worn && pn.new
      ? opticalChange(
          { od: pn.worn.rx.od, os: pn.worn.rx.os, rx_date: input.rxMeta.worn?.rx_date ?? null },
          { od: pn.new.rx.od, os: pn.new.rx.os },
          { thresholds: input.thresholds }
        )
      : null;

  return {
    id: sale.id,
    number,
    order_id: orderId,
    display_id: displayId,
    total: quote.total,
    paid: dollars(p.paid_cents),
    insurance: dollars(p.insurance_cents),
    balance: dollars(p.balance_cents),
    tray: tray === null ? null : `${store.code}-${tray}`,
    rx_number: rx.rxNumber,
    promised_on: promisedOn,
    optical_change: change,
    rx_pending: (sale as unknown as { rx_pending?: boolean }).rx_pending === true,
    rx_use: withLenses && rx.newId && input.rxUse ? input.rxUse : "full",
    sold_on: input.backdate?.date ?? null,
    delivered_at: deliveredAt,
    missing: saleMissing(input.missing, { rx_pending: (sale as unknown as { rx_pending?: boolean }).rx_pending === true, paid: p.paid_cents / 100, insurance: p.insurance_cents / 100, total: quote.total }),
    ...(framePhotoFailed ? { frame_photo_failed: true } : {}),
  };
}

/** What `placeOrderAndSale` hands back to the rest of `recordSale`. */
interface PlacedSale {
  sale: { id: string };
  orderId: string;
  number: string;
  promisedOn: string;
  withLenses: boolean;
  rx: { newId: string | null; wornId: string | null; rxNumber: string | null };
  /** A typed frame came with a photo that the private bucket did not keep. */
  framePhotoFailed: boolean;
}

/**
 * The metadata of a sold order line: the one shape, used when a sale is recorded and when its articles are corrected
 * (lib/sale-lines-correction-data.ts). `photo` = the private key (customer's frame) or public URL (store frame).
 */
export function saleLineMetadata(
  l: QuotedLine,
  o: { discountPct: number; approvedBy: string | null; prescriptionId: string | null; rxPending: boolean; photo: string | null; warranties: StoredWarranty[] }
): Record<string, unknown> {
  const withRx = l.selection.design_code !== "frame-only";
  return {
    kind: l.kind === "own_frame" ? "own-frame" : l.kind === "store_frame" ? "store-frame" : "configured-frame",
    channel: "pos",
    lens_config: l.selection,
    // By id only: the Rx values (PHI) live in the prescription record.
    prescription_id: o.prescriptionId,
    // A lens sold before its prescription: added later from the sale (lib/rx-pending.ts).
    ...(o.rxPending ? { rx_pending: true } : {}),
    list_price: l.list,
    discount_pct: o.discountPct,
    approved_by: o.approvedBy,
    frame_price: l.frame,
    lens_addon: l.lenses,
    tax_amount: l.tax_amount,
    tax_rate: l.tax_rate,
    price_pretax: dollars(cents(l.frame) + cents(l.lenses)),
    frame_source: l.frame_source,
    // F26 (lib/frame-warranty.ts): INSIDE list_price, tax_amount and unit_price; frame_price and lens_addon stay as they were. Absent = none.
    ...(o.warranties.length ? { warranties: o.warranties } : {}),
    // The owner's per-article promotion (null = none): `list_price` above is
    // already the reduced price; this keeps what it was before and by how much.
    promo: l.promo,
    frame_handling: l.kind === "own_frame" ? "patient_own_frame" : withRx ? "frame_supplied" : null,
    own_frame: l.kind === "own_frame" ? { description: l.description, photo_key: o.photo, ...(l.own_frame ?? {}) } : null,
    // A store frame off the catalog: what was sold, for the lab, the receipt and the sale.
    // `cost_cents` is the shop's cost (T09): internal, read only by the costing and the sale panel, never by the receipts.
    store_frame: l.kind === "store_frame" ? { description: l.description, photo_url: o.photo, price: l.frame, cost_cents: l.frame_cost_cents ?? null, ...(l.own_frame ?? {}) } : null,
  };
}

/** The line's name on the order when there is no catalog variant. */
export const typedLineTitle = (l: Pick<QuotedLine, "kind" | "description">): string => l.description || (l.kind === "store_frame" ? "Store frame" : "Patient's own frame");

/**
 * Customer, prescriptions, cart, Medusa order and the pos_sale row — the part
 * of a sale that must either finish or leave nothing behind that needs the
 * discount approval (recordSale releases it when this throws).
 */
async function placeOrderAndSale(container: MedusaContainer, input: CreateSaleInput, approval: ApprovalRow | null, regionId: string): Promise<PlacedSale> {
  const logger = container.resolve<Logger>(ContainerRegistrationKeys.LOGGER);
  const query = container.resolve(ContainerRegistrationKeys.QUERY);
  const { store, customer, quote } = input;
  // The prescription needs the customer; the photos of frames the customer
  // brought (private bucket, they travel with the lab ticket to the main
  // store, HU-89) need neither.
  const [{ customerId, rx }, photoKeys] = await Promise.all([
    upsertCustomer(container, customer, input.customerId).then(async (customerId) => ({
      customerId,
      rx: await insertPrescriptions(container, input.prescriptions, input.rxMeta, customerId),
    })),
    // The patient's own frame → private bucket; a store frame off the catalog → public assets (lib/store-frame-photo.ts).
    Promise.all(input.lines.map((line) => (line.kind === "own_frame" ? uploadPrivateImage(line.photo, "posframe") : line.kind === "store_frame" ? uploadStoreFramePhoto(container, line.photo) : Promise.resolve(null)))),
  ]);
  // A photo that was sent but not kept used to vanish without a trace: the
  // receipt then printed the empty frame icon and nobody knew why.
  const framePhotoFailed = input.lines.some((line, i) => line.kind !== "frame" && Boolean(line.photo) && !photoKeys[i]);
  if (framePhotoFailed) {
    // The patient's own frame goes to the private bucket; a store frame's photo to the public file storage (which logs its own reason).
    const ownLost = input.lines.some((line, i) => line.kind === "own_frame" && Boolean(line.photo) && !photoKeys[i]);
    const why = !ownLost
      ? "the public file storage refused the store frame's photo"
      : storageConfigured()
        ? "the private bucket refused it"
        : "private storage is not configured: R2_ENDPOINT / R2_ACCESS_KEY_ID / R2_SECRET_ACCESS_KEY / R2_PRESCRIPTION_BUCKET";
    logger.warn(`[pos] frame photo not stored (${why})`);
  }

  const address = {
    first_name: customer.first_name || undefined,
    last_name: customer.last_name || undefined,
    phone: customer.phone || undefined,
    ...(customer.address
      ? {
          address_1: customer.address.address_1,
          city: customer.address.city,
          province: customer.address.province ?? undefined,
          postal_code: customer.address.postal_code,
          country_code: customer.address.country_code,
        }
      : {}),
  };

  // F26: each line's warranties as they are frozen on it — from the sale's day in the store's zone (the chosen day of a backdated sale).
  const soldOn = localParts(input.backdate?.soldAt ?? new Date(), tenant().timezone).date;
  const frozen = storedSaleWarranties(quote.lines.map((l) => l.warranties ?? []), quote.warranty_terms ?? {}, soldOn);

  const { result: cart } = await createCartWorkflow(container).run({
    input: {
      region_id: regionId,
      sales_channel_id: store.sales_channel_id,
      currency_code: "usd",
      email: customer.email || undefined,
      customer_id: customerId,
      shipping_address: address,
      billing_address: address,
      metadata: {
        source: "pos",
        channel: "pos",
        establishment_id: store.id,
        establishment_code: store.code,
        terminal_id: input.terminal.id,
        terminal_code: input.terminal.code,
        seller_id: input.sellerId,
        // NOT seller_code: on an order that key is the referral seller of the
        // Sellers module, who earns a commission (costing.ts). The till's
        // seller is a member of the staff.
        staff_code: input.sellerCode,
        // The two switches of the pay step. No email on file = nothing to mail.
        notify_email: input.notifyEmail && Boolean(customer.email),
        notify_sms: input.notifySms === true,
        patient_phone: customer.phone || null,
        // Where the stage SMS goes (lib/order-stage-transition.ts reads `phone`), only when asked for.
        ...(input.notifySms === true && customer.phone ? { phone: customer.phone } : {}),
        delivery: input.delivery,
        // The prescription comes later (lib/rx-pending.ts): the order board and the lab ticket wait for it.
        ...(input.rxPending === true ? { rx_pending: true } : {}),
      },
      items: quote.lines.map((l, i) => {
        const withRx = l.selection.design_code !== "frame-only";
        const metadata = saleLineMetadata(l, {
          discountPct: quote.discount_pct,
          approvedBy: approval?.decided_by ?? null,
          prescriptionId: withRx ? rx.newId : null,
          rxPending: withRx && input.rxPending === true && !rx.newId,
          photo: photoKeys[i],
          warranties: frozen[i] ?? [],
        });
        // Nothing is shipped from the till: without this Medusa would ask for
        // a shipping method before completing the cart.
        return l.variant_id
          ? { variant_id: l.variant_id, quantity: 1, unit_price: l.unit_price, requires_shipping: false, metadata }
          : { title: typedLineTitle(l), quantity: 1, unit_price: l.unit_price, requires_shipping: false, metadata };
      }),
    } as never,
  });
  const cartId = (cart as { id: string }).id;

  // Defensive: the cart must total what was quoted, or something priced it
  // differently (a tax provider, a promotion) and the ledger would not match.
  const { data: carts } = await query.graph({ entity: "cart", fields: ["id", "total"], filters: { id: cartId } });
  const cartTotal = cents(Number((carts[0] as { total?: number } | undefined)?.total ?? NaN));
  if (cartTotal !== quote.total_cents) {
    logger.error(`[pos] cart ${cartId} totals ${cartTotal} cents but the quote was ${quote.total_cents}; sale not completed.`);
    throw new PosError("total_changed", 409);
  }

  // The workflow returns the collection it created; reading it back from the
  // cart is only a fallback.
  const { result: collection } = await createPaymentCollectionForCartWorkflow(container).run({ input: { cart_id: cartId } });
  let collectionId = (collection as { id?: string } | undefined)?.id;
  if (!collectionId) {
    const { data: withCollection } = await query.graph({
      entity: "cart",
      fields: ["id", "payment_collection.id"],
      filters: { id: cartId },
    });
    collectionId = (withCollection[0] as { payment_collection?: { id: string } } | undefined)?.payment_collection?.id;
  }
  if (!collectionId) throw new PosError("payment_failed", 500);
  await createPaymentSessionsWorkflow(container).run({
    input: { payment_collection_id: collectionId, provider_id: MANUAL_PROVIDER_ID, customer_id: customerId },
  });
  const { result: completed } = await completeCartWorkflow(container).run({ input: { id: cartId } });
  const orderId = (completed as { id: string }).id;

  // The number is taken only now that the order exists: a failed sale never
  // leaves a hole in the store's sequence (HU-84).
  const seq = await nextSaleSeq(container, store.id);
  const number = saleNumber(store.code, seq);
  const withLenses = quote.lines.some((l) => l.lens_category);
  // Counted on the store's calendar: a sale at 7 pm in Texas is still "today"
  // there although the UTC date has already moved on (lib/pos.ts promisedDate).
  // A backdated sale was promised from the day it happened (lib/sale-date.ts).
  const promisedOn = promisedDate(input.backdate?.soldAt ?? new Date(), tenant().timezone, withLenses ? LAB_BUSINESS_DAYS : 0);
  const p = input.payments;
  const sale = await pos(container).createPosSales({
    number,
    establishment_id: store.id,
    seq,
    seller_id: input.sellerId,
    seller_code: input.sellerCode,
    terminal_id: input.terminal.id,
    order_id: orderId,
    cart_id: cartId,
    customer_id: customerId,
    idempotency_key: input.idempotencyKey,
    list_cents: quote.list_cents,
    discount_cents: quote.discount_cents,
    warranty_cents: quote.warranty_cents ?? 0,
    warranty_offered: quote.warranty_offered ?? null,
    discount_pct: quote.discount_pct,
    discount_approval_id: approval?.id ?? null,
    total_cents: quote.total_cents,
    paid_cents: p.paid_cents,
    insurance_cents: p.insurance_cents,
    balance_cents: p.balance_cents,
    promised_on: promisedOn,
    delivery: input.delivery,
    currency_code: "usd",
    // Only the private keys (the patient's frames): a store frame's photo is a public URL.
    own_frame_photo_keys: photoKeys.filter((k, i) => k && input.lines[i]?.kind === "own_frame") as unknown as Record<string, unknown>,
    rx_pending: input.rxPending === true && withLenses && !rx.newId,
    rx_use: withLenses && rx.newId && input.rxUse ? input.rxUse : "full",
    promotion: (input.promotion ?? null) as unknown as Record<string, unknown> | null,
    missing: (input.missing?.length ? input.missing : null) as unknown as Record<string, unknown> | null,
  });
  if (input.backdate) await backdateSale(container, sale.id, orderId, input.backdate, input.sellerId);
  return { sale, orderId, number, promisedOn, withLenses, rx, framePhotoFailed };
}

/**
 * The sale happened on an earlier day (lib/sale-date.ts): its row and its
 * Medusa order carry THAT instant as their date — every report, the receipt and
 * the dashboards (projected right after, from `pos_sale.created_at`) read it
 * from there — and the row keeps when it was really recorded. The payments
 * follow `money_on` (see writePayments).
 */
async function backdateSale(container: MedusaContainer, saleId: string, orderId: string, b: Backdate, actorId: string | null): Promise<void> {
  const pg = pgOf(container);
  const record = backdateRecord(b, new Date(), actorId);
  await pg("pos_sale").where({ id: saleId }).update({ created_at: b.soldAt, backdate: JSON.stringify(record) });
  await pg("order").where({ id: orderId }).update({ created_at: b.soldAt });
}

export async function stampOrder(container: MedusaContainer, orderId: string, patch: Record<string, unknown>): Promise<number | null> {
  const orders = container.resolve<IOrderModuleService>(Modules.ORDER);
  const order = await orders.retrieveOrder(orderId, { select: ["id", "display_id", "metadata"] });
  await orders.updateOrders(orderId, { metadata: { ...(order.metadata ?? {}), ...patch } });
  return Number(order.display_id) || null;
}

/**
 * The STORE's open cash register, opened on the spot when there is none (the
 * owner's rule: the first cash payment is the opening). Cash payments and
 * refunds go into it as ledger lines (lib/cash.ts — a circular import, used
 * only at call time, like cash.ts's use of PosError). Null only when the register cannot be opened — the payment
 * is still recorded, the register just will not see it.
 */
async function openCashSession(container: MedusaContainer, args: { establishmentId: string; terminalId: string | null; actorId: string | null }): Promise<string | null> {
  try {
    return await ensureStoreSession(container, args);
  } catch (e) {
    container.resolve<Logger>(ContainerRegistrationKeys.LOGGER).error(`[pos] cash register of ${args.establishmentId} could not be opened: ${(e as Error).message}`);
    return null;
  }
}

/** Ledger lines of the cash rows just written (lib/cash.ts recordSalePayments). Best-effort: logged, never undoes the payment. */
async function ledgerCashPayments(
  container: MedusaContainer,
  args: { sessionId: string | null; saleId: string; terminalId: string | null; actorId: string | null; rows: Array<{ id: string; amount_cents: unknown; counts_as_cash?: boolean | null }> }
): Promise<void> {
  const cash = args.rows.filter((r) => r.counts_as_cash).map((r) => ({ id: r.id, amount_cents: Math.round(Number(r.amount_cents) || 0) }));
  if (!args.sessionId || !cash.length) return;
  try {
    await recordSalePayments(container, { sessionId: args.sessionId, saleId: args.saleId, terminalId: args.terminalId, actorId: args.actorId, payments: cash });
  } catch (e) {
    container.resolve<Logger>(ContainerRegistrationKeys.LOGGER).error(`[pos] cash ledger of sale ${args.saleId} not written: ${(e as Error).message}`);
  }
}

/** Writes payments to the ledger; an insurer's part also opens its claim (HU-113). */
async function writePayments(
  container: MedusaContainer,
  args: {
    saleId: string;
    orderId: string | null;
    establishmentId: string;
    terminalId: string | null;
    actorId: string | null;
    kind: "deposit" | "balance";
    payments: PosPayment[];
    /**
     * A backdated sale whose money was collected THAT day (lib/sale-date.ts,
     * `money_on: "sale"`): the payments carry that instant and enter no
     * register — the day's register was counted (or closed) without the system,
     * and today's would show cash that is not in the drawer.
     */
    paidAt?: Date | null;
  }
): Promise<void> {
  const svc = pos(container);
  if (!args.payments.length) return;
  const offRegister = Boolean(args.paidAt);
  const cashSession = !offRegister && args.payments.some((p) => p.counts_as_cash) ? await openCashSession(container, { establishmentId: args.establishmentId, terminalId: args.terminalId, actorId: args.actorId }) : null;
  const written = await svc.createPosSalePayments(
    args.payments.map((p) => ({
      sale_id: args.saleId,
      method_code: p.method_code,
      amount_cents: p.amount_cents,
      reference: p.reference,
      kind: args.kind,
      establishment_id: args.establishmentId,
      received_by: args.actorId,
      fee_cents: p.fee_cents,
      counts_as_cash: p.counts_as_cash,
      details: (offRegister ? { ...p.details, backdated: true } : p.details) as unknown as Record<string, unknown>,
      cash_session_id: p.counts_as_cash ? cashSession : null,
    }))
  );
  if (offRegister) {
    await pgOf(container)("pos_sale_payment").whereIn("id", written.map((w) => w.id)).update({ created_at: args.paidAt });
  } else {
    await ledgerCashPayments(container, { sessionId: cashSession, saleId: args.saleId, terminalId: args.terminalId, actorId: args.actorId, rows: written });
  }
  for (const p of args.payments.filter((x) => x.insurance)) {
    await svc.createInsuranceClaims({
      sale_id: args.saleId,
      order_id: args.orderId,
      establishment_id: args.establishmentId,
      payer_name: String(p.details.payer ?? p.method_code),
      member_id: p.details.member_id == null ? null : String(p.details.member_id),
      authorization_no: p.details.authorization_no == null ? null : String(p.details.authorization_no),
      covered_cents: p.amount_cents,
      created_by: args.actorId,
      updated_by: args.actorId,
    });
  }
}

// ---------------------------------------------------------------------------
// After the sale: balance, delivery, void (HU-28, HU-29)
// ---------------------------------------------------------------------------

export interface SaleRow {
  id: string;
  number: string;
  establishment_id: string;
  terminal_id: string | null;
  seller_id: string | null;
  seller_code: string | null;
  customer_id: string | null;
  order_id: string | null;
  list: number;
  discount: number;
  discount_pct: number;
  total: number;
  paid: number;
  insurance: number;
  balance: number;
  status: string;
  tray: string | null;
  /** F26: there was a warranty to offer when it was sold; null on sales made before. */
  warranty_offered?: boolean | null;
  promised_on: string | null;
  delivery: string;
  delivered_at: string | null;
  voided_at: string | null;
  void_reason: string | null;
  /** Free text written with the void (or the void request): what the approver reads before confirming. */
  void_note: string | null;
  void_requested_at: string | null;
  created_at: string;
  /** Staff-only note (lib/pos-sale-admin.ts); never on the customer's receipt. */
  internal_note: string | null;
  edited_at: string | null;
  edited_by: string | null;
  /** Set only on a deleted (hidden) sale, which only owners and superadmins read. */
  deleted_at: string | null;
  deleted_by: string | null;
  delete_reason: string | null;
  /** Numbers the sale had in other stores before being moved, oldest first. */
  previous_numbers: Array<{ number: string; establishment_id: string; moved_at: string; moved_by: string | null }>;
  /**
   * A photo of the patient wearing the frame exists (lib/pos-wearing-photo.ts).
   * Only the flag and the time: the photo itself is read through its own
   * route, and its key never leaves the backend.
   */
  has_wearing_photo: boolean;
  wearing_photo_at: string | null;
  /** Lenses sold before the prescription exists; it is added from the sale (lib/rx-pending.ts). */
  rx_pending: boolean;
  /** F17 (lib/rx-use.ts): "full" (the prescription as written, default) | "distance" | "near". The prescription is always stored whole. */
  rx_use: RxUse;
  /** The promotion it used (lib/promotions.ts), as it was then; null = none. */
  promotion: AppliedPromotion | null;
  /** What is still to complete (lib/pos.ts saleMissing): patient data, prescription, deposit. [] = complete. */
  missing: MissingKey[];
  /** Recorded with an earlier date: when it was really recorded and the day chosen (lib/sale-date.ts); null = that day. */
  backdate: BackdateRecord | null;
  /**
   * When the sale was really written into the system (owner, 19-nov-2026: «se debe
   * incluir la fecha en la que se registró, así se sabe si fue una actualización o
   * una venta del día»): the backdate's `recorded_at`, else `created_at`.
   */
  recorded_at: string;
  /** True when it was recorded on a later day than the one it is of. */
  backdated: boolean;
  /**
   * The live payment rows. `id` and `details` are what the payment correction
   * (lib/payment-correction.ts) sends back for a row it keeps; `corrected_at`
   * marks a row that was corrected after it was taken.
   */
  payments: Array<{ id: string; method_code: string; amount: number; kind: string; reference: string | null; details: Record<string, unknown> | null; created_at: string; corrected_at: string | null }>;
  /**
   * Who the sale was for and what was sold, when the caller asked for it
   * (`listSales` with `withDetail`). Read from the source tables — the
   * customer, the order's lines, the product — by lib/pos-sale-detail.ts, with
   * the field names the analytics list uses, so a panel never has to tell
   * where a value came from. Absent (not null) when it was not asked for.
   */
  customer_name?: string | null;
  customer_phone?: string | null;
  frame_brand?: string | null;
  frame_model?: string | null;
  frame_color?: string | null;
  frame_sku?: string | null;
  own_frame?: boolean;
  has_rx?: boolean;
  lens?: LensCodes | null;
  lens_summary?: { es: string; en: string } | null;
  items?: string;
}

export function toSale(s: Record<string, unknown>, payments: Array<Record<string, unknown>>): SaleRow {
  const code = String(s.number).split("-")[0];
  const iso = (v: unknown) => (v ? new Date(v as string).toISOString() : null);
  return {
    id: String(s.id),
    number: String(s.number),
    establishment_id: String(s.establishment_id),
    terminal_id: (s.terminal_id as string | null) ?? null,
    seller_id: (s.seller_id as string | null) ?? null,
    seller_code: (s.seller_code as string | null) ?? null,
    customer_id: (s.customer_id as string | null) ?? null,
    order_id: (s.order_id as string | null) ?? null,
    list: dollars(Number(s.list_cents ?? s.total_cents)),
    discount: dollars(Number(s.discount_cents ?? 0)),
    discount_pct: Number(s.discount_pct ?? 0),
    total: dollars(Number(s.total_cents)),
    paid: dollars(Number(s.paid_cents ?? 0)),
    insurance: dollars(Number(s.insurance_cents ?? 0)),
    balance: dollars(Number(s.balance_cents ?? 0)),
    status: String(s.status),
    tray: s.tray_number == null ? null : `${code}-${s.tray_number}`,
    warranty_offered: typeof s.warranty_offered === "boolean" ? s.warranty_offered : null,
    promised_on: (s.promised_on as string | null) ?? null,
    delivery: String(s.delivery ?? "pickup"),
    delivered_at: iso(s.delivered_at),
    voided_at: iso(s.voided_at),
    void_reason: (s.void_reason as string | null) ?? null,
    void_note: typeof s.void_note === "string" && s.void_note.trim() ? s.void_note.trim() : null,
    void_requested_at: iso(s.void_requested_at),
    created_at: new Date(s.created_at as string).toISOString(),
    internal_note: typeof s.internal_note === "string" && s.internal_note.trim() ? s.internal_note : null,
    edited_at: iso(s.edited_at),
    edited_by: (s.edited_by as string | null) ?? null,
    deleted_at: iso(s.deleted_at),
    deleted_by: (s.deleted_by as string | null) ?? null,
    delete_reason: (s.delete_reason as string | null) ?? null,
    previous_numbers: Array.isArray(s.previous_numbers) ? (s.previous_numbers as SaleRow["previous_numbers"]) : [],
    has_wearing_photo: typeof s.wearing_photo_key === "string" && s.wearing_photo_key.length > 0,
    wearing_photo_at: iso(s.wearing_photo_at),
    rx_pending: s.rx_pending === true,
    rx_use: isRxUse(s.rx_use) ? s.rx_use : "full",
    promotion: s.promotion && typeof s.promotion === "object" ? (s.promotion as AppliedPromotion) : null,
    missing: saleMissing(s.missing, { rx_pending: s.rx_pending === true, paid: Number(s.paid_cents ?? 0) / 100, insurance: Number(s.insurance_cents ?? 0) / 100, total: Number(s.total_cents ?? 0) / 100, status: String(s.status) }),
    backdate: s.backdate && typeof s.backdate === "object" ? (s.backdate as BackdateRecord) : null,
    recorded_at: s.backdate && typeof s.backdate === "object" && (s.backdate as BackdateRecord).recorded_at ? (s.backdate as BackdateRecord).recorded_at : new Date(s.created_at as string).toISOString(),
    backdated: Boolean(s.backdate && typeof s.backdate === "object"),
    payments: payments
      .filter((p) => p.sale_id === s.id)
      .map((p) => ({
        id: String(p.id),
        method_code: String(p.method_code),
        amount: dollars(Number(p.amount_cents)),
        kind: String(p.kind ?? "deposit"),
        reference: (p.reference as string | null) ?? null,
        details: p.details && typeof p.details === "object" ? (p.details as Record<string, unknown>) : null,
        created_at: new Date(p.created_at as string).toISOString(),
        corrected_at: iso(p.corrected_at),
      })),
  };
}

export interface SalesFilter {
  establishmentIds: string[] | null;
  sellerId?: string;
  /**
   * A seller's list (owner's rule, lib/pos-route.ts saleAccessFor): their own
   * sales plus the colleagues' sales that still owe money, so the balance can
   * be collected by whoever is at the counter. The route reduces those rows.
   */
  ownOrPendingFor?: string;
  terminalId?: string;
  customerId?: string;
  number?: string;
  withBalance?: boolean;
  status?: string;
  from?: string;
  to?: string;
}

/** What `listSales` may add to each row beyond the sale itself. */
export interface ListSalesOptions {
  /**
   * Also read who the sale was for and what was sold (customer, frame, lenses,
   * items) from the source tables — lib/pos-sale-detail.ts. Opt-in because it
   * costs a handful of extra queries per page, and the callers that only need
   * the money (the store's status, a seller's own panel) should not pay for
   * them. Batched: the cost does not grow with the number of sales.
   */
  withDetail?: boolean;
}

/** Sales, newest first, within the caller's scope (the route sets it). */
export async function listSales(container: MedusaContainer, f: SalesFilter, take = 50, opts: ListSalesOptions = {}): Promise<SaleRow[]> {
  const svc = pos(container);
  const where: Record<string, unknown> = {};
  if (f.establishmentIds !== null) where.establishment_id = f.establishmentIds;
  if (f.sellerId) where.seller_id = f.sellerId;
  else if (f.ownOrPendingFor) where.$or = [{ seller_id: f.ownOrPendingFor }, { balance_cents: { $gt: 0 } }];
  if (f.terminalId) where.terminal_id = f.terminalId;
  if (f.customerId) where.customer_id = f.customerId;
  if (f.number) where.number = f.number;
  if (f.status) where.status = f.status;
  if (f.withBalance) where.balance_cents = { $gt: 0 };
  if (f.from || f.to) where.created_at = { ...(f.from ? { $gte: new Date(f.from) } : {}), ...(f.to ? { $lte: new Date(f.to) } : {}) };
  let sales = await svc.listPosSales(where as never, { take, order: { created_at: "DESC" } });
  // A sale moved to another store answers to its old number too (lib/pos-sale-admin.ts moveSale).
  if (f.number && !sales.length) {
    const moved = (await pgOf(container)("pos_sale")
      .whereNull("deleted_at")
      .whereRaw("previous_numbers @> ?::jsonb", [JSON.stringify([{ number: f.number }])])
      .limit(5)
      .select("id")) as Array<{ id: string }>;
    if (moved.length) {
      const { number: _byNumber, ...rest } = where;
      sales = await svc.listPosSales({ ...rest, id: moved.map((r) => r.id) } as never, { take, order: { created_at: "DESC" } });
    }
  }
  const payments = sales.length ? await svc.listPosSalePayments({ sale_id: sales.map((s) => s.id) }, { take: sales.length * 12 }) : [];
  const rows = sales.map((s) => toSale(s as unknown as Record<string, unknown>, payments as unknown as Array<Record<string, unknown>>));
  if (!opts.withDetail || !rows.length) return rows;
  // A sale with no order or no customer simply gets nulls: the list never fails over its description.
  const details = await loadSaleDetails(container, rows);
  return rows.map((r) => ({ ...r, ...(details.get(r.id) ?? EMPTY_SALE_DETAIL) }));
}

export async function getSale(container: MedusaContainer, id: string): Promise<SaleRow | null> {
  const svc = pos(container);
  const [s] = await svc.listPosSales({ id }, { take: 1 });
  if (!s) return null;
  const payments = await svc.listPosSalePayments({ sale_id: id }, { take: 100, order: { created_at: "ASC" } });
  return toSale(s as unknown as Record<string, unknown>, payments as unknown as Array<Record<string, unknown>>);
}

/**
 * The collection as one guarded UPDATE on the sale's own figures. The old
 * code added the payment to the `paid`/`balance` the caller had read, so two
 * clerks collecting the same balance at once (two tills, or a double tap)
 * both started from the same stale numbers: the second write erased the
 * first and the customer paid twice for one balance. Here the database adds
 * to what is *currently* paid, and the WHERE refuses the update when the sale
 * was voided meanwhile, when nothing is owed any more, or when this payment
 * would take the sale over its total (the losing twin of a race, or a stale
 * screen). In SET the right-hand columns are the row's values before the
 * update, so `balance_cents` is computed from the same figures it adds to.
 */
export function paymentClaimPlan(saleId: string, paidCents: number, insuranceCents: number): SqlPlan {
  return {
    sql: `UPDATE pos_sale
             SET paid_cents = paid_cents + ?,
                 insurance_cents = insurance_cents + ?,
                 balance_cents = total_cents - (paid_cents + ?) - (insurance_cents + ?),
                 updated_at = now()
           WHERE id = ? AND deleted_at IS NULL AND status <> 'voided' AND balance_cents > 0
             AND (paid_cents + insurance_cents + ? + ?) <= total_cents
       RETURNING paid_cents, insurance_cents, balance_cents`,
    bindings: [paidCents, insuranceCents, paidCents, insuranceCents, saleId, paidCents, insuranceCents],
  };
}

/** Collects (part of) the balance — usually when the glasses are picked up (HU-29). */
export async function collectPayment(
  container: MedusaContainer,
  sale: SaleRow,
  payments: CleanedPayments,
  actorId: string | null
): Promise<SaleRow> {
  // Cheap early exits on what the caller saw; the UPDATE below is the real gate.
  if (sale.status === "voided") throw new PosError("sale_voided", 409);
  if (sale.balance <= 0) throw new PosError("nothing_due", 409);
  const plan = paymentClaimPlan(sale.id, payments.paid_cents, payments.insurance_cents);
  const res = (await pgOf(container).raw(plan.sql, plan.bindings)) as RawRows<{ paid_cents: unknown; insurance_cents: unknown; balance_cents: unknown }>;
  const claimed = res.rows[0];
  if (!claimed) {
    // Refused: nothing was written, so the ledger stays as it was. Say why,
    // from the sale as it is now rather than as the caller saw it.
    const now = await getSale(container, sale.id);
    if (!now) throw new PosError("sale_not_found", 404);
    if (now.status === "voided") throw new PosError("sale_voided", 409);
    if (now.balance <= 0) throw new PosError("nothing_due", 409);
    throw new PosError("overpaid", 409, { balance: now.balance });
  }
  const paid = Number(claimed.paid_cents);
  const insurance = Number(claimed.insurance_cents);
  const balance = Number(claimed.balance_cents);
  // The ledger rows only once the sale has accepted the money: a refused
  // collection must not leave payments that no balance accounts for.
  await writePayments(container, { saleId: sale.id, orderId: sale.order_id, establishmentId: sale.establishment_id, terminalId: sale.terminal_id, actorId, kind: "balance", payments: payments.payments });
  if (sale.order_id) await stampOrder(container, sale.order_id, { balance_due_cents: balance, paid_cents: paid + insurance }).catch(() => null);
  await recordAudit(container, {
    actorId,
    action: "payment.collect",
    entity: "pos_sale",
    entityId: sale.id,
    establishmentId: sale.establishment_id,
    // From the figures the database returned, not from the caller's screen.
    before: { balance_cents: balance + payments.paid_cents + payments.insurance_cents },
    after: { balance_cents: balance, collected_cents: payments.paid_cents + payments.insurance_cents },
  });
  // The dashboards' payment-method dimension (sale_fact.payment_methods) was
  // projected when the sale was made; a balance paid later with another method
  // would otherwise never show under that method's filter. Best-effort, like
  // every projection: the money is already recorded.
  if (sale.order_id) {
    try {
      await projectOrder(container, sale.order_id);
    } catch (e) {
      container.resolve<Logger>(ContainerRegistrationKeys.LOGGER).warn(`[pos] sale ${sale.number}: facts not reprojected after the collection: ${(e as Error).message}`);
    }
  }
  return (await getSale(container, sale.id)) as SaleRow;
}

/**
 * The hand-over as one guarded UPDATE. Two clerks delivering the same sale
 * (or one double tap) used to both write `delivered_at`; and a sale whose
 * balance was still owed, or that was voided between the screen and the
 * click, relied on figures the caller had read earlier. The WHERE makes the
 * database decide: only a live sale with nothing owed and not yet delivered
 * takes the stamp. 0 rows = already delivered (idempotent), voided, or owed.
 */
export function deliveryClaimPlan(saleId: string): SqlPlan {
  return {
    sql: `UPDATE pos_sale
             SET delivered_at = now(), updated_at = now()
           WHERE id = ? AND deleted_at IS NULL AND status <> 'voided' AND balance_cents <= 0 AND delivered_at IS NULL
       RETURNING delivered_at`,
    bindings: [saleId],
  };
}

/** The steps the order board still needs to show a sale as delivered: the real events, in order. */
const DELIVERY_STAGES = ["shipped", "in_transit", "delivered"] as const;

/**
 * Moves the Medusa order of a delivered sale to `delivered` through the one
 * stage machine (lib/order-stage-transition.ts), so the order board, the
 * customer's tracking page and the Sheet agree with the till. A pickup sale
 * has no fulfillment, and the machine only reaches `delivered` through
 * `shipped → in_transit → delivered`, so the missing steps are walked in
 * order: the intermediate ones silently (nothing is "packed" or "on its way"
 * when the customer is at the counter), the last one with the customer's
 * usual "delivered" email — the only email the hand-over sends, and only if
 * they did not opt out (`metadata.notify_email`).
 *
 * Must run BEFORE `delivered_at` is written: the board reads that column
 * (order-board.ts applyPosDelivery) and, once set, answers `next_stages: []`
 * to every move. Best-effort: a step the machine refuses or that fails is
 * logged and the delivery stands — the sale is delivered in our records and
 * the board shows it so from `delivered_at` anyway.
 */
async function advanceOrderToDelivered(container: MedusaContainer, sale: SaleRow, actorId: string | null, silent = false): Promise<boolean> {
  if (!sale.order_id) return false;
  const logger = container.resolve<Logger>(ContainerRegistrationKeys.LOGGER);
  try {
    const board = await fetchBoardOrder(container, sale.order_id);
    if (!board) return false;
    if (board.terminal === "canceled" || board.terminal === "refunded") return false;
    if (board.stage === "delivered") return true;
    const first = DELIVERY_STAGES.findIndex((s) => board.next_stages.includes(s));
    if (first < 0) {
      logger.warn(`[pos] sale ${sale.number}: order ${sale.order_id} at '${board.stage}' offers none of ${DELIVERY_STAGES.join("/")}; stage left as is.`);
      return false;
    }
    const steps = DELIVERY_STAGES.slice(first);
    for (const stage of steps) {
      try {
        await transitionOrderStage(container, sale.order_id, { stage, actorId: actorId ?? "pos", noNotification: silent || stage !== "delivered" });
      } catch (e) {
        const why = e instanceof StageError ? `${e.reason}: ${e.message}` : (e as Error).message;
        logger.warn(`[pos] sale ${sale.number}: order ${sale.order_id} not moved to '${stage}': ${why}`);
        return false;
      }
    }
    return true;
  } catch (e) {
    logger.warn(`[pos] sale ${sale.number}: order stage not moved: ${(e as Error).message}`);
    return false;
  }
}

/**
 * Hands the glasses over (HU-29): stamps `delivered_at` (guarded, see
 * `deliveryClaimPlan`), releases the tray, moves the order to `delivered` and
 * audits who handed them. Idempotent: a sale already delivered comes back as
 * it is, nothing is rewritten. `balance_due` while money is owed — collect it
 * first, or in the same step with `collectAndDeliver` (HU-32).
 */
export async function markDelivered(
  container: MedusaContainer,
  sale: SaleRow,
  opts: {
    actorId?: string | null;
    /** The instant it was handed over, when earlier than now (a backdated sale recorded as delivered). */
    at?: Date | null;
    /** No message to the patient on the way to "delivered" (it happened long ago). */
    silent?: boolean;
  } = {}
): Promise<SaleRow> {
  // Cheap early exits on what the caller saw; the UPDATE below is the real gate.
  if (sale.status === "voided") throw new PosError("sale_voided", 409);
  if (sale.balance > 0) throw new PosError("balance_due", 409, { balance: sale.balance });
  if (sale.delivered_at) return sale;
  const actorId = opts.actorId ?? null;
  // The order first: once delivered_at exists the board refuses every move.
  const stageMoved = await advanceOrderToDelivered(container, sale, actorId, opts.silent === true);
  const plan = deliveryClaimPlan(sale.id);
  const res = (await pgOf(container).raw(plan.sql, plan.bindings)) as RawRows<{ delivered_at: unknown }>;
  if (!res.rows[0]) {
    // Refused: say why from the sale as it is now, not as the caller saw it.
    const now = await getSale(container, sale.id);
    if (!now) throw new PosError("sale_not_found", 404);
    if (now.status === "voided") throw new PosError("sale_voided", 409);
    if (now.balance > 0) throw new PosError("balance_due", 409, { balance: now.balance });
    return now; // delivered meanwhile: the other hand-over counts
  }
  if (opts.at) await pgOf(container)("pos_sale").where({ id: sale.id }).update({ delivered_at: opts.at });
  await releaseTray(container, sale.id);
  await recordAudit(container, {
    actorId,
    action: "sale.deliver",
    entity: "pos_sale",
    entityId: sale.id,
    establishmentId: sale.establishment_id,
    after: { delivery: sale.delivery, order_stage_moved: stageMoved, ...(opts.at ? { delivered_on: opts.at.toISOString(), backdated: true } : {}) },
  });
  return (await getSale(container, sale.id)) as SaleRow;
}

/**
 * Collect the balance and hand over in one step (HU-32): the customer pays
 * what is left at the counter and leaves with the glasses. `payments` (as
 * cleaned by the route) is collected first when something is owed —
 * `collectPayment` is atomic and writes the ledger — then `markDelivered`
 * runs on the sale as the collection left it. With nothing owed the payments
 * are ignored and it is a plain delivery. A refused collection stops before
 * the delivery, so a sale is never delivered with money still due.
 */
export async function collectAndDeliver(
  container: MedusaContainer,
  sale: SaleRow,
  payments: CleanedPayments | null,
  actorId: string | null
): Promise<{ sale: SaleRow; collected: boolean }> {
  if (sale.status === "voided") throw new PosError("sale_voided", 409);
  let current = sale;
  let collected = false;
  if (current.balance > 0) {
    if (!payments || !payments.payments.length) throw new PosError("balance_due", 409, { balance: current.balance });
    current = await collectPayment(container, current, payments, actorId);
    collected = true;
  }
  return { sale: await markDelivered(container, current, { actorId }), collected };
}

export const VOID_REASONS = ["customer_changed_mind", "wrong_entry", "price_error", "duplicate", "lab_cannot_make", "other"] as const;
export type VoidReason = (typeof VOID_REASONS)[number];

/** A seller asks; a manager of the store (or someone with sale.void) decides (HU-28). */
export async function requestVoid(container: MedusaContainer, sale: SaleRow, actorId: string, reason: VoidReason, note: string | null): Promise<SaleRow> {
  if (sale.status === "voided") throw new PosError("sale_voided", 409);
  const svc = pos(container);
  // A repeated request (the seller comes back to add detail, or a colleague
  // asks again) used to overwrite who asked first and when, which is what the
  // manager's queue is ordered by and what the audit trail points to. The
  // first request keeps its timestamp and requester; only the reason and the
  // note move, and the audit shows what they moved from.
  const [raw] = (await svc.listPosSales({ id: sale.id }, { take: 1 })) as unknown as Array<Record<string, unknown>>;
  const pending = Boolean(raw?.void_requested_at);
  const before = pending ? { reason: (raw.void_reason as string | null) ?? null, note: (raw.void_note as string | null) ?? null } : undefined;
  await svc.updatePosSales(
    pending
      ? { id: sale.id, void_reason: reason, void_note: note }
      : { id: sale.id, void_requested_by: actorId, void_requested_at: new Date(), void_reason: reason, void_note: note }
  );
  await recordAudit(container, {
    actorId,
    action: "sale.void_request",
    entity: "pos_sale",
    entityId: sale.id,
    establishmentId: sale.establishment_id,
    before,
    after: { reason, note },
  });
  return (await getSale(container, sale.id)) as SaleRow;
}

/**
 * The void as one guarded UPDATE. Two confirmations of the same sale (a
 * double click, two managers at once) both passed the `status !== "voided"`
 * check on what each had read and both wrote the refund rows: the customer
 * was "given back" twice what they paid once. The WHERE makes the database
 * decide who voids: one UPDATE matches, the other finds 0 rows and is told
 * `sale_voided`. The refunds, the order and the tray follow only for the
 * winner. Same style as `deliveryClaimPlan`.
 */
export function voidClaimPlan(saleId: string, actorId: string, reason: VoidReason, note: string | null): SqlPlan {
  // `void_note = COALESCE(NULLIF(?, ''), void_note)`: a confirmation without a
  // note of its own keeps what the seller wrote when asking (the reason the
  // approver read); a new note replaces it.
  return {
    sql: `UPDATE pos_sale
             SET status = 'voided', voided_at = now(), voided_by = ?, void_reason = ?, void_note = COALESCE(NULLIF(?, ''), void_note), updated_at = now()
           WHERE id = ? AND deleted_at IS NULL AND status <> 'voided'
       RETURNING voided_at`,
    bindings: [actorId, reason, note ?? "", saleId],
  };
}

/**
 * Voids a sale: the sale is never deleted and keeps its number (HU-84); it is
 * marked voided with who, when and why. The Medusa order is canceled when no
 * fulfillment has shipped; what the customer paid is recorded as refunds in
 * the ledger, so the cash count and the reports stay true.
 *
 * The mark is taken FIRST, atomically (`voidClaimPlan`); everything that
 * follows (order, refunds, claims, tray, facts) runs once, for whoever took
 * it. A failure after the claim leaves a voided sale whose follow-ups are
 * logged for the owner to finish by hand — never two refunds.
 */
export async function voidSale(
  container: MedusaContainer,
  sale: SaleRow,
  actorId: string,
  reason: VoidReason,
  note: string | null
): Promise<{ sale: SaleRow; order_canceled: boolean }> {
  const logger = container.resolve<Logger>(ContainerRegistrationKeys.LOGGER);
  // Cheap early exit on what the caller saw; the UPDATE below is the real gate.
  if (sale.status === "voided") throw new PosError("sale_voided", 409);
  const plan = voidClaimPlan(sale.id, actorId, reason, note);
  const res = (await pgOf(container).raw(plan.sql, plan.bindings)) as RawRows<{ voided_at: unknown }>;
  if (!res.rows[0]) {
    // Refused: say why from the sale as it is now, not as the caller saw it.
    const now = await getSale(container, sale.id);
    if (!now) throw new PosError("sale_not_found", 404);
    throw new PosError("sale_voided", 409);
  }
  try {
    return await voidFollowUps(container, sale, actorId, reason, note);
  } catch (e) {
    // The mark stands (never a second refund); what did not get written is in the log.
    logger.error(`[pos] void ${sale.number}: marked voided but a follow-up failed: ${(e as Error).message}`);
    throw e;
  }
}

/** Everything a void does once the sale is marked: order, refunds, claims, tray, facts, audit. */
async function voidFollowUps(
  container: MedusaContainer,
  sale: SaleRow,
  actorId: string,
  reason: VoidReason,
  note: string | null
): Promise<{ sale: SaleRow; order_canceled: boolean }> {
  const logger = container.resolve<Logger>(ContainerRegistrationKeys.LOGGER);
  const svc = pos(container);
  // The payments as they are NOW (a balance collected between the screen and
  // the click is refunded too), not as the caller's screen had them.
  const held = (await getSale(container, sale.id)) ?? sale;
  let orderCanceled = false;
  if (sale.order_id) {
    try {
      const { cancelOrderWorkflow } = await import("@medusajs/medusa/core-flows");
      await cancelOrderWorkflow(container).run({ input: { order_id: sale.order_id, canceled_by: actorId } as never });
      orderCanceled = true;
    } catch (e) {
      // Already shipped or fulfilled: the void stands in our records and the
      // owner handles the order by hand from the order board.
      logger.warn(`[pos] void ${sale.number}: order ${sale.order_id} not canceled: ${(e as Error).message}`);
    }
  }
  // Net paid per method (refunds are negative rows), returned by the same method.
  const byMethod = new Map<string, number>();
  for (const p of held.payments) byMethod.set(p.method_code, (byMethod.get(p.method_code) ?? 0) + cents(p.amount));
  const methods = new Map((await listPaymentMethods(container)).map((m) => [m.code, m]));
  const refundable = [...byMethod.entries()].filter(([code, amount]) => amount > 0 && !(methods.get(code)?.kind === "insurance" || methods.get(code)?.receivable));
  // A cash refund leaves the store's register (opening it if nobody has yet); other methods never touch it.
  const cashSession = refundable.some(([code]) => methods.get(code)?.counts_as_cash) ? await openCashSession(container, { establishmentId: sale.establishment_id, terminalId: sale.terminal_id, actorId }) : null;
  const ledger = refundable.map(([code, amount]) => ({
    sale_id: sale.id,
    method_code: code,
    amount_cents: -amount,
    kind: "refund" as const,
    establishment_id: sale.establishment_id,
    received_by: actorId,
    counts_as_cash: Boolean(methods.get(code)?.counts_as_cash),
    cash_session_id: methods.get(code)?.counts_as_cash ? cashSession : null,
    reference: null,
  }));
  if (ledger.length) {
    const written = await svc.createPosSalePayments(ledger);
    await ledgerCashPayments(container, { sessionId: cashSession, saleId: sale.id, terminalId: sale.terminal_id, actorId, rows: written });
  }
  // The insurer's open claims of a voided sale are rejected: nothing to collect.
  const claims = await svc.listInsuranceClaims({ sale_id: sale.id, status: ["pending", "submitted"] } as never, { take: 20 });
  if (claims.length) await svc.updateInsuranceClaims(claims.map((c) => ({ id: c.id, status: "rejected", note: "sale voided" })) as never);

  // Status, who, when and why were written by the claim; only the figures
  // move now that the refunds exist.
  await svc.updatePosSales({ id: sale.id, paid_cents: 0, insurance_cents: 0, balance_cents: 0 });
  await releaseTray(container, sale.id);
  await voidFacts(container, sale.id);
  if (sale.order_id) await stampOrder(container, sale.order_id, { pos_voided: true, balance_due_cents: 0 }).catch(() => null);
  await recordAudit(container, {
    actorId,
    action: "sale.void",
    entity: "pos_sale",
    entityId: sale.id,
    establishmentId: sale.establishment_id,
    before: { status: sale.status, total: sale.total, paid: held.paid },
    after: { status: "voided", reason, note, order_canceled: orderCanceled },
  });
  return { sale: (await getSale(container, sale.id)) as SaleRow, order_canceled: orderCanceled };
}

// ---------------------------------------------------------------------------
// Insurers (HU-114)
// ---------------------------------------------------------------------------

export interface ClaimRow {
  id: string;
  sale_id: string;
  establishment_id: string;
  payer_name: string;
  member_id: string | null;
  authorization_no: string | null;
  covered: number;
  status: string;
  paid: number | null;
  paid_at: string | null;
  created_at: string;
}

export async function listClaims(container: MedusaContainer, f: { establishmentIds: string[] | null; status?: string }): Promise<ClaimRow[]> {
  const where: Record<string, unknown> = {};
  if (f.establishmentIds !== null) where.establishment_id = f.establishmentIds;
  if (f.status) where.status = f.status;
  const rows = await pos(container).listInsuranceClaims(where as never, { take: 500, order: { created_at: "DESC" } });
  return rows.map((r) => ({
    id: r.id,
    sale_id: r.sale_id,
    establishment_id: r.establishment_id,
    payer_name: r.payer_name,
    member_id: r.member_id ?? null,
    authorization_no: r.authorization_no ?? null,
    covered: dollars(Number(r.covered_cents)),
    status: String(r.status),
    paid: r.paid_cents == null ? null : dollars(Number(r.paid_cents)),
    paid_at: r.paid_at ? new Date(r.paid_at as unknown as string).toISOString() : null,
    created_at: new Date(r.created_at as unknown as string).toISOString(),
  }));
}

export async function setClaimStatus(
  container: MedusaContainer,
  id: string,
  status: "submitted" | "paid" | "rejected",
  paidCents: number | null,
  actorId: string
): Promise<void> {
  const svc = pos(container);
  const [claim] = await svc.listInsuranceClaims({ id }, { take: 1 });
  if (!claim) throw new PosError("claim_not_found", 404);
  if (claim.status === "paid" || claim.status === "rejected") throw new PosError("claim_closed", 409);
  await svc.updateInsuranceClaims({
    id,
    status,
    paid_cents: status === "paid" ? paidCents ?? Number(claim.covered_cents) : null,
    paid_at: status === "paid" ? new Date() : null,
    updated_by: actorId,
  } as never);
  await recordAudit(container, {
    actorId,
    action: "insurance.paid",
    entity: "insurance_claim",
    entityId: id,
    establishmentId: claim.establishment_id,
    before: { status: claim.status },
    after: { status, paid_cents: status === "paid" ? paidCents ?? Number(claim.covered_cents) : null },
  });
}
