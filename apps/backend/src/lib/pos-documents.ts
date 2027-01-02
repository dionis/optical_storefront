import { correctionMark } from "./sale-corrections";
import type { AppliedPromotion } from "./promotions";
import type { StoreHours } from "./store-hours";
import type { INotificationModuleService, Logger, MedusaContainer } from "@medusajs/framework/types";
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils";
import type { Knex } from "@mikro-orm/knex";
import { listAudit, recordAudit } from "./audit";
import { resolveEmailLocale, type EmailLocale } from "./email/copy";
import type { PrescriptionForEmail } from "./email/order-confirmation";
import { catalogPhoto, takenPhoto, type ImageSource, type PhotoReason, type PhotoResult } from "./doc-photo";
import { publicAssetBase } from "./image-url";
import { loadOrderImages } from "./email/order-images";
import { renderReceiptEmail } from "./email/pos-emails";
import { listEstablishments } from "./establishments";
import { loadProductMetadata } from "./frame-specs";
import { parseLensFinish, resolveLensFinish, withFinishSuffix, type LensFinish } from "./lens-finish";
import { storefrontOrigin } from "./order-access";
import { getSale, listPaymentMethods, listTerminals, PosError, type SaleRow } from "./pos-data";
import { loadPrescriptionRecords } from "./prescription-read";
import { isRxUse, workingRx, type RxUse, type WorkingRx } from "./rx-use";
import { metadataSaysCase, promoLinePct } from "./price-matrix";
import { localParts } from "./alerts";
import { ageOn } from "./patient-age";
import { includedForEarlierLine, warrantiesOf, warrantyNotes, type Bi, type StoredWarranty, type WarrantyAppliesTo, type WarrantyNote } from "./frame-warranty";
import { listWarranties } from "./warranty-data";
import { normalizeOwnFrameNotice } from "./own-frame-notice";
import { getPosSettings } from "./pos-settings";
import { normalizeColor } from "./store-color";
import { presignPrescriptionUrl } from "./s3";
import { tenant } from "./tenant";

/**
 * The two documents of a sale (functional document, "Recibo y ficha de
 * laboratorio"), as neutral data — raw values, no prose — that the panel prints
 * and the receipt email renders. Field origins follow the technical document's
 * table.
 *
 *  - Lab ticket (job): one per line with lenses. Carries the prescription the
 *    lab needs, never prices or payments. "Submitted By" is the seller code
 *    and the till, never a personal email.
 *  - Receipt: what was bought and paid, the balance and when to pick up. No
 *    prescription values on paper or in the default email. The email adds the new
 *    prescription and the frames' photos only when someone explicitly asks for
 *    the details (HIPAA, owner's decision), only to the address on the sale, and
 *    leaves a trace in the audit log. Never the worn prescription, the optical
 *    change or insurance member data.
 *  - Receipt, two copies ("receipt_duo"): the same receipt data laid out by the
 *    panel as one letter page with a customer copy and a store copy, for tills
 *    with a regular (non-thermal) printer. Same data as "receipt"; the kind only
 *    tells the audit log what came out of the printer.
 *
 * The printed documents carry the frame's photo (catalog photo, or the photo of
 * the frame the customer brought through a short-lived presigned URL — the
 * private bucket is never linked directly). The email keeps its own rule: photos
 * only in the detailed version, own-frame photos attached, never linked.
 *
 * Every print is recorded in the audit log; from the second on, the document
 * says "REPRINT" with the date (HU-105). The two receipt kinds share one counter:
 * a roll receipt after a two-copy one is still a reprint.
 */

type Bilingual = { es: string; en: string } | null;

export const DOCUMENT_KINDS = ["job", "receipt", "receipt_duo"] as const;
export type DocumentKind = (typeof DOCUMENT_KINDS)[number];
export const isDocumentKind = (v: unknown): v is DocumentKind => DOCUMENT_KINDS.includes(v as DocumentKind);
/** Kinds whose prints count together for "REPRINT". */
const printFamily = (kind: DocumentKind): DocumentKind[] => (kind === "job" ? ["job"] : ["receipt", "receipt_duo"]);

export interface DocLine {
  kind: "frame" | "own_frame";
  title: string;
  variant_title: string | null;
  sku: string | null;
  list: number;
  unit_price: number;
  tax_amount: number;
  frame_price: number;
  lens_price: number;
  quantity: number;
  /**
   * Photo of the frame (F25, lib/doc-photo.ts): an absolute https URL or null, never a broken one. Catalog frame: the sold
   * colour, else the product's thumbnail, else its first image. Store frame off the catalog and the customer's own frame:
   * the photo taken at the store (public URL, or a short-lived signed link only when the caller asked for photo URLs,
   * i.e. prints). The e-mail ignores it unless detailed.
   */
  image_url?: string | null;
  /** F25: where `image_url` comes from, for the caption; null when there is no photo. */
  image_source: ImageSource | null;
  /** F25: only for the owner / superadmin with `?debug=photos`, and only on a line without a photo: why. No keys, no links. */
  photo_debug?: { source: ImageSource; reason: PhotoReason };
  design_code: string | null;
  /**
   * `design` already carries the finish word where it matters — "Visión
   * Sencilla (tallado digital)" — so every print, the e-mail and the sale
   * panel name the lens the lab has to cut without each formatting it;
   * `finish` is the code for anything that needs to branch on it.
   */
  lens: { design: Bilingual; material: Bilingual; photo: Bilingual; ar: Bilingual; category: string | null; finish: LensFinish | null } | null;
  handling: "lenses_only" | "frame_supplied" | "patient_own_frame" | null;
  /**
   * The frame sold. For a store frame off the catalog (`off_catalog`) the brand,
   * model, color and size are what the seller typed (there is no product).
   */
  frame: { brand: string | null; model: string | null; material: string | null; eye_size: number | null; bridge: number | null; color?: string | null; temple?: number | null; off_catalog?: boolean } | null;
  own_frame: {
    description: string | null;
    has_photo: boolean;
    photo_url?: string | null;
    photo_key?: string | null;
    /** What the clerk typed about the customer's frame (null on older sales). */
    brand?: string | null;
    model?: string | null;
    color?: string | null;
    eye_size?: number | null;
    bridge?: number | null;
    temple?: number | null;
  } | null;
  prescription_id: string | null;
  /** F26: the order line's id (the sale detail's `lines[].line_item_id`). */
  line_item_id: string;
  /**
   * F26 (lib/frame-warranty.ts): the paid warranties of this line, in the document's unit (dollars); [] without any. `list`,
   * `unit_price` and `tax_amount` ALREADY include them (`frame_price` and `lens_price` do not): show the line's price as
   * `list − Σ price` and one row per warranty.
   */
  warranties: DocLineWarranty[];
  /**
   * The owner's promotion on this line («Productos y precios», sale line
   * metadata `promo`): `list` above is already the reduced price; `before` is
   * the price before it (dollars) and `pct` the line's effective % off, one
   * decimal — what the receipt prints as «Precio antes $X · Promoción −Y %».
   * The per-part percentages say what was discounted. Null = no promotion.
   */
  promo: DocLinePromo | null;
}

export interface DocLineWarranty {
  applies_to: WarrantyAppliesTo;
  name: Bi;
  months: number;
  price: number;
  tax: number;
  /** Comes with the product at no charge: listed in the warranties block, never a price row. */
  included: boolean;
  /** `YYYY-MM-DD`, the store's calendar. */
  expires_on: string;
}

/** A stored warranty in the document's unit (dollars). Pure. */
export const docLineWarranty = (w: StoredWarranty): DocLineWarranty => ({ applies_to: w.applies_to, name: { ...w.name }, months: w.months, price: w.price_cents / 100, tax: w.tax_cents / 100, included: w.included, expires_on: w.expires_on });

export interface DocLinePromo {
  before: number;
  pct: number;
  frame_pct: number | null;
  lens_pct: number | null;
  photo_pct: number | null;
  ar_pct: number | null;
}

/** A sale line's stored `promo` as the documents show it; null when absent or meaningless. Pure. */
export function docLinePromo(raw: unknown, list: number): DocLinePromo | null {
  if (!raw || typeof raw !== "object") return null;
  const p = raw as Record<string, unknown>;
  const beforeCents = Math.round(Number(p["before_cents"]));
  if (!Number.isFinite(beforeCents) || beforeCents <= 0) return null;
  const pct = promoLinePct({ before_cents: beforeCents }, list);
  if (pct === null) return null;
  const part = (v: unknown) => (v == null || !Number.isFinite(Number(v)) ? null : Number(v));
  return { before: beforeCents / 100, pct, frame_pct: part(p["frame_pct"]), lens_pct: part(p["lens_pct"]), photo_pct: part(p["photo_pct"]), ar_pct: part(p["ar_pct"]) };
}

export interface SaleDocument {
  kind: DocumentKind;
  /** `timezone`: the store's IANA zone; every date on a document is shown in it, never in the server's (UTC). */
  business: { name: string; legal_name: string; url: string; support_email: string | null; timezone: string };
  /** `hours`: the store's opening hours (lib/store-hours.ts), printed as one line on receipts; null = not set. */
  /** F24: `color` = the store's main color `#RRGGBB` (lib/store-color.ts normalizeColor), null when none; the panel paints the band at the top with it. */
  store: { code: string; name: string; address: string | null; phone: string | null; receipt_note: string | null; hours: StoreHours | null; color: string | null };
  /** `printer`: the till's printer as configured (free text such as "thermal 80mm" or "HP LaserJet"); null when unknown. */
  terminal: { code: string | null; receipt_locale: string; ticket_locale: string; printer: string | null };
  sale: {
    id: string;
    number: string;
    created_at: string;
    updated_at: string;
    promised_on: string | null;
    seller_code: string | null;
    tray: string | null;
    status: string;
    voided_at: string | null;
    delivery: string;
    /** The prescription is not in yet (lib/rx-pending.ts): the lab ticket cannot be printed. */
    rx_pending: boolean;
    /**
     * F17 (lib/rx-use.ts): what the lenses are made for — "full" | "distance" | "near" — and whether the
     * prescription they were made from is multifocal (so a receipt can say «receta completa (multifocal)»).
     * No prescription values: a receipt never carries them.
     */
    rx_use: RxUse;
    rx_multifocal: boolean;
    /** The promotion the sale used, printed by name (lib/promotions.ts); null = none. */
    promotion: AppliedPromotion | null;
  };
  /**
   * F24: `age` = whole years the patient had on the day of the sale (the store's calendar), or null when they have no birth date.
   * Only the integer: the birth date never goes into a document.
   */
  customer: { name: string; phone: string | null; age: number | null };
  /** F26: one note per warranty of the sale (a warranty on two lines: one note, with what both paid); [] without any. */
  warranty_notes: WarrantyNote[];
  /** F26: there was a warranty to offer when it was sold (to say «no contratada»); null on sales made before. */
  warranty_offered: boolean | null;
  /** F27: the articles were corrected after the sale («Corregido el FECHA»); null = never. */
  correction: { count: number; last_at: string } | null;
  /** F25: the disclaimer of the customer's own frame; present (not null) only when some line is one. */
  own_frame_notice: { es: string; en: string } | null;
  tracking_url: string;
  print: { count: number; reprint: boolean; first_at: string | null };
  /** Receipt kinds only. */
  lines?: DocLine[];
  totals?: { list: number; discount: number; discount_pct: number; tax: number; total: number; paid: number; insurance: number; balance: number };
  payments?: Array<{ method_code: string; method: Bilingual; amount: number; kind: string; reference: string | null; created_at: string }>;
  /** Job only: one ticket per line with lenses. */
  tickets?: Array<{ line: DocLine; rx: Record<string, unknown> | null; job_type: string; rx_use: RxUse; working_rx: WorkingRx | null }>;
}

const pgOf = (c: MedusaContainer) => c.resolve<Knex>(ContainerRegistrationKeys.PG_CONNECTION);
const bi = (r: { label_es?: string; label_en?: string } | undefined): Bilingual =>
  r ? { es: String(r.label_es ?? r.label_en ?? ""), en: String(r.label_en ?? r.label_es ?? "") } : null;

async function lensLabels(pg: Knex, codes: { designs: string[]; materials: string[]; photos: string[]; ars: string[] }) {
  const fetch = async (table: string, list: string[]) => {
    if (!list.length) return new Map<string, Record<string, unknown>>();
    const rows = (await pg(table).whereIn("code", [...new Set(list)]).select("code", "label_es", "label_en", "category").catch(() =>
      pg(table).whereIn("code", [...new Set(list)]).select("code", "label_es", "label_en")
    )) as Array<Record<string, unknown>>;
    return new Map(rows.map((r) => [String(r.code), r]));
  };
  const [designs, materials, photos, ars] = await Promise.all([
    fetch("lens_design", codes.designs),
    fetch("lens_material", codes.materials),
    fetch("lens_photo_option", codes.photos),
    fetch("lens_ar_option", codes.ars),
  ]);
  return { designs, materials, photos, ars };
}

async function printCount(container: MedusaContainer, saleId: string, kind: DocumentKind): Promise<{ count: number; first_at: string | null }> {
  const family = printFamily(kind);
  const events = (await listAudit(container, { action: "document.print", entity: "pos_sale", entityId: saleId }, 500)).filter((e) =>
    family.includes((e.after as { kind?: DocumentKind } | null)?.kind as DocumentKind)
  );
  return { count: events.length, first_at: events.length ? events[events.length - 1].created_at : null };
}

/** The till's printer as free text ("thermal 80mm", "HP LaserJet"); the column is JSON, so a string or an object with a name/type/model. */
async function terminalPrinter(pg: Knex, terminalId: string | null): Promise<string | null> {
  if (!terminalId) return null;
  try {
    const row = (await pg("pos_terminal").where("id", terminalId).first("printer")) as { printer?: unknown } | undefined;
    const p = row?.printer;
    if (!p) return null;
    if (typeof p === "string") return p;
    const o = p as Record<string, unknown>;
    const text = [o.type, o.kind, o.model, o.name, o.paper].filter((v) => typeof v === "string" && v).join(" ");
    return text || null;
  } catch {
    return null;
  }
}

interface CatalogPhotos {
  thumbnail: Map<string, string>;
  images: Map<string, string[]>;
  variants: Map<string, { image: unknown; thumbnail: unknown }>;
  failed: boolean;
}

/** What the catalog has to show the sold frames (lib/doc-photo.ts chooses). A read that fails leaves the others standing. */
async function catalogPhotos(pg: Knex, productIds: string[], variantIds: string[]): Promise<CatalogPhotos> {
  const out: CatalogPhotos = { thumbnail: new Map(), images: new Map(), variants: new Map(), failed: false };
  const pids = [...new Set(productIds.filter(Boolean))];
  const vids = [...new Set(variantIds.filter(Boolean))];
  const read = async (ids: string[], run: () => PromiseLike<unknown>): Promise<Array<Record<string, unknown>>> => {
    if (!ids.length) return [];
    try {
      return (await run()) as Array<Record<string, unknown>>;
    } catch {
      out.failed = true;
      return [];
    }
  };
  const [products, images, variants] = await Promise.all([
    read(pids, () => pg("product").whereIn("id", pids).select("id", "thumbnail")),
    read(pids, () => pg("image").whereIn("product_id", pids).whereNull("deleted_at").orderBy("rank").select("product_id", "url")),
    read(vids, () => pg("product_variant").whereIn("id", vids).select("*")),
  ]);
  for (const r of products) if (r.thumbnail) out.thumbnail.set(String(r.id), String(r.thumbnail));
  for (const r of images) {
    if (!r.url) continue;
    const id = String(r.product_id);
    out.images.set(id, [...(out.images.get(id) ?? []), String(r.url)]);
  }
  for (const r of variants) out.variants.set(String(r.id), { image: (r.metadata as Record<string, unknown> | null)?.["image"], thumbnail: r.thumbnail });
  return out;
}

/**
 * F24 · whole years the customer had on the day of the sale, in the tenant's zone; null without a customer, without a birth date or
 * when the date is not believable (lib/patient-age.ts). Never throws: a document is printed without the age rather than not at all.
 */
async function patientAgeOnSale(pg: Knex, customerId: string | null, soldAt: string): Promise<number | null> {
  if (!customerId) return null;
  try {
    const row = (await pg("customer").where("id", customerId).first("metadata")) as { metadata?: Record<string, unknown> | null } | undefined;
    const birth = row?.metadata?.["birth_date"];
    return ageOn(birth, localParts(new Date(soldAt), tenant().timezone).date);
  } catch {
    return null;
  }
}

export async function buildSaleDocument(
  container: MedusaContainer,
  saleId: string,
  kind: DocumentKind,
  opts: { withPhotoUrls?: boolean; forEmail?: boolean; debugPhotos?: boolean } = {}
): Promise<SaleDocument> {
  const sale = await getSale(container, saleId);
  if (!sale) throw new PosError("sale_not_found", 404);
  const query = container.resolve(ContainerRegistrationKeys.QUERY);
  const pg = pgOf(container);
  const [stores, terminals, methods, prints, printer] = await Promise.all([
    listEstablishments(container),
    sale.terminal_id ? listTerminals(container, [sale.establishment_id]) : Promise.resolve([]),
    listPaymentMethods(container),
    printCount(container, sale.id, kind),
    terminalPrinter(pg, sale.terminal_id),
  ]);
  const store = stores.find((s) => s.id === sale.establishment_id);
  if (!store) throw new PosError("store_not_found", 404);
  const terminal = terminals.find((t) => t.id === sale.terminal_id) ?? null;

  const { data: orders } = sale.order_id
    ? await query.graph({
        entity: "order",
        fields: ["id", "created_at", "updated_at", "email", "shipping_address.first_name", "shipping_address.last_name", "shipping_address.phone", "items.*"],
        filters: { id: sale.order_id },
      })
    : { data: [] as unknown[] };
  const order = orders[0] as
    | { updated_at?: string; shipping_address?: { first_name?: string; last_name?: string; phone?: string | null }; items?: Array<Record<string, unknown>> }
    | undefined;
  const items = (order?.items ?? []) as Array<Record<string, unknown>>;
  const mdOf = (it: Record<string, unknown>) => (it.metadata ?? {}) as Record<string, unknown>;
  const sel = (it: Record<string, unknown>) => (mdOf(it).lens_config ?? {}) as Record<string, string | null>;

  const labels = await lensLabels(pg, {
    designs: items.map((i) => sel(i).design_code).filter((v): v is string => Boolean(v) && v !== "frame-only"),
    materials: items.map((i) => sel(i).material_code).filter((v): v is string => Boolean(v)),
    photos: items.map((i) => sel(i).photo_code).filter((v): v is string => Boolean(v)),
    ars: items.map((i) => sel(i).ar_code).filter((v): v is string => Boolean(v)),
  });
  const productIds = items.map((i) => String(i.product_id ?? "")).filter(Boolean);
  const [productMeta, photos] = await Promise.all([loadProductMetadata(pg, productIds), catalogPhotos(pg, productIds, items.map((i) => String(i.variant_id ?? "")))]);
  const assetBase = publicAssetBase();

  const lines: DocLine[] = [];
  const soldWarranties: StoredWarranty[] = [];
  // What comes included and is not frozen on the line (sold before the catalog, or before the owner added it) is read from the catalog.
  const warrantyCatalog = await listWarranties(container).catch(() => []);
  const soldOn = localParts(new Date(sale.created_at), tenant().timezone).date;
  for (const it of items) {
    const md = mdOf(it);
    const stored = warrantiesOf(md);
    const lineKind = md.kind === "own-frame" ? "own_frame" : md.kind === "store-frame" ? "store_frame" : "frame";
    const lc = (md.lens_config ?? {}) as Record<string, string | null>;
    const isCase = metadataSaysCase(it.product_id ? productMeta.get(String(it.product_id)) : undefined);
    // A catalog frame is a line with its product; anything else without one gets nothing by default.
    const comesWith = (lineKind === "frame" && !it.product_id ? [] : includedForEarlierLine(md, warrantyCatalog, sale.establishment_id, { kind: lineKind, isCase, design_code: lc.design_code, ar_code: lc.ar_code }, soldOn))
      .filter((w) => !stored.some((x) => x.id === w.id));
    const warranties = [...comesWith, ...stored];
    soldWarranties.push(...warranties);
    const s = sel(it);
    const own = md.kind === "own-frame";
    // A store frame that is not in the catalog: sold (charged), described by the seller.
    const offCat = md.kind === "store-frame";
    const storeFrame = offCat ? ((md.store_frame ?? null) as { description?: string | null; photo_url?: string | null; photo_key?: string | null; brand?: string | null; model?: string | null; color?: string | null; eye_size?: unknown; bridge?: unknown; temple?: unknown } | null) : null;
    const withLenses = Boolean(s.design_code) && s.design_code !== "frame-only";
    const pm = it.product_id ? productMeta.get(String(it.product_id)) ?? {} : {};
    const n = (v: unknown) => (v == null || v === "" || Number.isNaN(Number(v)) ? null : Number(v));
    const ownFrame = (md.own_frame ?? null) as { description?: string | null; photo_key?: string | null; brand?: string | null; model?: string | null; color?: string | null; eye_size?: unknown; bridge?: unknown; temple?: unknown } | null;
    // The customer's own photo lives in the private bucket: a presigned link only when a print asked for it.
    const signing = opts.withPhotoUrls === true;
    let photo: PhotoResult;
    if (own) {
      const signedUrl = signing ? await presignPrescriptionUrl(ownFrame?.photo_key ?? null) : null;
      photo = takenPhoto({ source: "customer_photo", privateKey: ownFrame?.photo_key, signedUrl, signing }, assetBase);
    } else if (offCat) {
      // A store frame's photo is a public URL (lib/store-frame-photo.ts); sales recorded before kept a private key.
      const open = takenPhoto({ source: "store_photo", publicUrl: storeFrame?.photo_url, signing }, assetBase);
      const signedUrl = !open.url && signing ? await presignPrescriptionUrl(storeFrame?.photo_key ?? null) : null;
      photo = open.url ? open : takenPhoto({ source: "store_photo", publicUrl: storeFrame?.photo_url, privateKey: storeFrame?.photo_key, signedUrl, signing }, assetBase);
    } else {
      const productId = it.product_id ? String(it.product_id) : null;
      const variant = photos.variants.get(String(it.variant_id ?? ""));
      photo = catalogPhoto(
        {
          productId,
          variantImage: variant?.image,
          variantThumbnail: variant?.thumbnail,
          lineThumbnail: it.thumbnail,
          productThumbnail: photos.thumbnail.get(productId ?? ""),
          productImages: photos.images.get(productId ?? ""),
          lookupFailed: photos.failed,
        },
        assetBase
      );
    }
    const ownPhotoUrl = own ? photo.url : null;
    const list = Number(md.list_price ?? it.unit_price ?? 0);
    lines.push({
      kind: own ? "own_frame" : "frame",
      title: String(own ? ownFrame?.description ?? it.title ?? "" : offCat ? storeFrame?.description ?? it.title ?? "" : it.product_title ?? it.title ?? ""),
      variant_title: own ? null : ((it.variant_title as string | null) ?? null),
      sku: own ? null : ((it.variant_sku as string | null) ?? null),
      list,
      unit_price: Number(it.unit_price ?? 0),
      tax_amount: Number(md.tax_amount ?? 0),
      frame_price: Number(md.frame_price ?? 0),
      lens_price: Number(md.lens_addon ?? 0),
      quantity: Math.max(1, Number(it.quantity ?? 1) || 1),
      image_url: photo.url,
      image_source: photo.url ? photo.source : null,
      ...(opts.debugPhotos && !photo.url && photo.reason ? { photo_debug: { source: photo.source, reason: photo.reason } } : {}),
      design_code: s.design_code ?? null,
      lens: withLenses
        ? (() => {
            const category = (labels.designs.get(String(s.design_code))?.category as string | undefined) ?? null;
            // A line sold before finishes existed has none: it was the design's default cell.
            const finish = resolveLensFinish(parseLensFinish(s.finish), category);
            return {
              design: withFinishSuffix(bi(labels.designs.get(String(s.design_code)) as never), finish, category),
              material: s.material_code ? bi(labels.materials.get(s.material_code) as never) : null,
              photo: s.photo_code ? bi(labels.photos.get(s.photo_code) as never) : null,
              ar: s.ar_code ? bi(labels.ars.get(s.ar_code) as never) : null,
              category,
              finish,
            };
          })()
        : null,
      handling: own ? "patient_own_frame" : withLenses ? "frame_supplied" : null,
      frame: own
        ? null
        : offCat
        ? {
            brand: storeFrame?.brand ?? null,
            model: storeFrame?.model ?? null,
            material: null,
            eye_size: n(storeFrame?.eye_size),
            bridge: n(storeFrame?.bridge),
            color: storeFrame?.color ?? null,
            temple: n(storeFrame?.temple),
            off_catalog: true,
          }
        : {
            brand: (pm.brand as string | undefined) ?? (pm.brand_slug as string | undefined) ?? null,
            model: String(it.product_title ?? ""),
            material: (pm.material as string | undefined) ?? null,
            eye_size: n(pm.eye_size),
            bridge: n(pm.bridge_size),
          },
      own_frame: own
        ? {
            description: ownFrame?.description ?? null,
            has_photo: Boolean(ownFrame?.photo_key),
            brand: ownFrame?.brand ?? null,
            model: ownFrame?.model ?? null,
            color: ownFrame?.color ?? null,
            eye_size: n(ownFrame?.eye_size),
            bridge: n(ownFrame?.bridge),
            temple: n(ownFrame?.temple),
            ...(opts.withPhotoUrls ? { photo_url: ownPhotoUrl } : {}),
            ...(opts.forEmail ? { photo_key: ownFrame?.photo_key ?? null } : {}),
          }
        : null,
      prescription_id: (md.prescription_id as string | null) ?? null,
      line_item_id: String(it.id ?? ""),
      warranties: warranties.map(docLineWarranty),
      // The promotion compares the price of the frame and lenses before and after: without the warranties, which it never touches.
      promo: docLinePromo(md.promo, (Math.round(list * 100) - warranties.reduce((sum, w) => sum + w.price_cents, 0)) / 100),
    });
  }

  // The prescriptions of the lens lines: the lab ticket prints them; every kind only needs to know if one is multifocal (F17).
  const rxIds = [...new Set(lines.filter((l) => l.lens).map((l) => l.prescription_id).filter((v): v is string => Boolean(v)))];
  const rxRows = rxIds.length ? ((await pg("prescription").whereIn("id", rxIds).whereNull("deleted_at")) as Array<Record<string, unknown>>) : [];
  const rxById = new Map(rxRows.map((r) => [String(r.id), r]));
  const rx_multifocal = rxRows.some((r) => Number(r.od_add) > 0 || Number(r.os_add) > 0);
  const rxUse: RxUse = isRxUse(sale.rx_use) ? sale.rx_use : "full";

  // F24: the patient's age on the day of the sale (the store's calendar; a backdated sale's created_at is that day), integer only.
  const age = await patientAgeOnSale(pg, sale.customer_id, sale.created_at);
  // F25: the own-frame notice — the settings are only read when the sale needs it.
  const hasOwnFrame = lines.some((l) => l.kind === "own_frame");
  const ownNotice = hasOwnFrame ? ((await getPosSettings(container).catch(() => null))?.own_frame_notice ?? normalizeOwnFrameNotice(null)).text : null;

  const name = [order?.shipping_address?.first_name, order?.shipping_address?.last_name].filter(Boolean).join(" ");
  const t = tenant();
  const base: SaleDocument = {
    kind,
    business: { name: t.name, legal_name: t.legalName, url: t.storefrontUrl, support_email: t.supportEmail, timezone: t.timezone },
    store: { code: store.code, name: store.name, address: store.address, phone: store.phone, receipt_note: store.receipt_note, hours: store.hours ?? null, color: normalizeColor(store.color) },
    terminal: { code: terminal?.code ?? null, receipt_locale: terminal?.receipt_locale ?? "es", ticket_locale: terminal?.ticket_locale ?? "en", printer },
    sale: {
      id: sale.id,
      number: sale.number,
      created_at: sale.created_at,
      updated_at: order?.updated_at ? new Date(order.updated_at).toISOString() : sale.created_at,
      promised_on: sale.promised_on,
      seller_code: sale.seller_code,
      tray: sale.tray,
      status: sale.status,
      voided_at: sale.voided_at,
      delivery: sale.delivery,
      rx_pending: sale.rx_pending,
      rx_use: isRxUse(sale.rx_use) ? sale.rx_use : "full",
      rx_multifocal,
      promotion: sale.promotion ?? null,
    },
    customer: { name, phone: order?.shipping_address?.phone ?? null, age },
    warranty_notes: warrantyNotes(soldWarranties),
    warranty_offered: sale.warranty_offered ?? null,
    correction: await correctionMark(container, sale.id),
    own_frame_notice: ownNotice ? { es: ownNotice.es, en: ownNotice.en } : null,
    // The QR on the receipt opens the existing order tracking — no personal data in it.
    tracking_url: `${storefrontOrigin()}/my-orders`,
    print: { count: prints.count, reprint: prints.count > 0, first_at: prints.first_at },
  };

  if (kind === "receipt" || kind === "receipt_duo") {
    const byCode = new Map(methods.map((m) => [m.code, m]));
    return {
      ...base,
      lines,
      totals: {
        list: sale.list,
        discount: sale.discount,
        discount_pct: sale.discount_pct,
        tax: Math.round(lines.reduce((s, l) => s + l.tax_amount * 100, 0)) / 100,
        total: sale.total,
        paid: sale.paid,
        insurance: sale.insurance,
        balance: sale.balance,
      },
      payments: sale.payments.map((p) => {
        const m = byCode.get(p.method_code);
        return {
          method_code: p.method_code,
          // Seeded methods: the panel and the email name them from their own dictionaries.
          method: m && !m.builtin ? { es: m.label ?? m.code, en: m.label_en ?? m.label ?? m.code } : null,
          amount: p.amount,
          kind: p.kind,
          reference: p.reference,
          created_at: p.created_at,
        };
      }),
    };
  }

  // Lab ticket: only lines with lenses, each with the prescription it is cut to.
  const nn = (v: unknown) => (v === null || v === undefined ? null : Number(v));
  const tickets = lines
    .filter((l) => l.lens)
    .map((line) => {
      const r = line.prescription_id ? rxById.get(line.prescription_id) : undefined;
      const pd = nn(r?.pd);
      // The whole prescription, as it was written (never altered by F17), and, right next to it, what to make.
      const whole = r
        ? {
            od: { sph: nn(r.od_sph), cyl: nn(r.od_cyl), axis: nn(r.od_axis), add: nn(r.od_add), prism: nn(r.od_prism), base: (r.od_base as string | null) ?? null },
            os: { sph: nn(r.os_sph), cyl: nn(r.os_cyl), axis: nn(r.os_axis), add: nn(r.os_add), prism: nn(r.os_prism), base: (r.os_base as string | null) ?? null },
            pd,
            pd_od: nn(r.pd_od) ?? (pd === null ? null : pd / 2),
            pd_os: nn(r.pd_os) ?? (pd === null ? null : pd / 2),
            seg_height: nn(r.seg_height),
          }
        : null;
      const working = whole ? workingRx(whole, rxUse) : null;
      return {
        line,
        job_type: "uncuts",
        rx_use: rxUse,
        working_rx: working,
        rx: r
          ? {
              rx_number: (r.rx_number as string | null) ?? null,
              od: { sph: nn(r.od_sph), cyl: nn(r.od_cyl), axis: nn(r.od_axis), add: nn(r.od_add), prism: nn(r.od_prism), base: r.od_base ?? null },
              os: { sph: nn(r.os_sph), cyl: nn(r.os_cyl), axis: nn(r.os_axis), add: nn(r.os_add), prism: nn(r.os_prism), base: r.os_base ?? null },
              pd_od: nn(r.pd_od) ?? (pd === null ? null : pd / 2),
              pd_os: nn(r.pd_os) ?? (pd === null ? null : pd / 2),
              seg_height: nn(r.seg_height),
              // F17 (lib/rx-use.ts): what the lenses are made for and the prescription to make; the values above stay whole.
              rx_use: rxUse,
              working_rx: working,
              // Visual acuity sc/cc and dominant eye (lib/visual-acuity.ts): the panel shows them with
              // the prescription; the printed ticket carries only the dominant eye (the lab needs it for
              // progressives and monovision, not the acuity).
              // The case history and the doctor's notes NEVER leave with the lab document (minimum necessary).
              clinical: r.clinical && typeof r.clinical === "object" ? { va: (r.clinical as { va?: unknown }).va ?? null, dominant_eye: (r.clinical as { dominant_eye?: unknown }).dominant_eye ?? null } : null,
            }
          : null,
      };
    });
  return { ...base, tickets };
}

/**
 * Records a print (audit) and returns the document as printed: "REPRINT" from the
 * second time (HU-105). The audit keeps the exact kind (roll or two copies); the
 * counter is shared by both receipt kinds. Every print gets the photo URLs.
 */
export async function printSaleDocument(container: MedusaContainer, saleId: string, kind: DocumentKind, actorId: string | null): Promise<SaleDocument> {
  const sale = await getSale(container, saleId);
  if (!sale) throw new PosError("sale_not_found", 404);
  // A lab order without its prescription is how a wrong pair gets cut (lib/rx-pending.ts).
  if (kind === "job" && sale.rx_pending) throw new PosError("rx_pending", 409);
  const before = await printCount(container, saleId, kind);
  await recordAudit(container, {
    actorId,
    action: "document.print",
    entity: "pos_sale",
    entityId: saleId,
    establishmentId: sale.establishment_id,
    after: { kind, copy: before.count + 1 },
  });
  const doc = await buildSaleDocument(container, saleId, kind, { withPhotoUrls: true });
  return { ...doc, print: { count: before.count + 1, reprint: before.count > 0, first_at: before.first_at ?? new Date().toISOString() } };
}

/** The prescriptions of a sale's lines, as the email shows them. Health data: only for the sale's own address. */
async function receiptPrescriptions(container: MedusaContainer, lines: DocLine[]): Promise<Record<string, PrescriptionForEmail>> {
  const pid = (l: DocLine) => l.prescription_id;
  const records = await loadPrescriptionRecords(pgOf(container), lines.map(pid).filter((v): v is string => Boolean(v)));
  const n = (v: unknown) => (v === null || v === undefined || v === "" ? null : Number(v));
  const out: Record<string, PrescriptionForEmail> = {};
  for (const [id, r] of records) {
    const eye = (e: "od" | "os") => ({
      sph: n(r[`${e}_sph`]),
      cyl: n(r[`${e}_cyl`]),
      axis: n(r[`${e}_axis`]),
      add: n(r[`${e}_add`]),
      prism: n(r[`${e}_prism`]),
      base: (r[`${e}_base`] as string | null) ?? null,
    });
    out[id] = { od: eye("od"), os: eye("os"), pd: n(r.pd), pd_od: n(r.pd_od), pd_os: n(r.pd_os), seg_height: n(r.seg_height) } as PrescriptionForEmail;
  }
  return out;
}

/**
 * Sends the receipt by email (HU-27, HU-102). Simple unless `detailed` is exactly
 * true: then with the frames' photos and the prescription. Throws PosError when
 * there is no address. An address other than the sale's never gets the details.
 */
export async function emailReceipt(
  container: MedusaContainer,
  sale: SaleRow,
  opts: { to?: string | null; detailed?: boolean; actorId?: string | null } = {}
): Promise<string> {
  const to = opts.to ?? null;
  const detailed = opts.detailed === true && !to;
  const logger = container.resolve<Logger>(ContainerRegistrationKeys.LOGGER);
  const doc = await buildSaleDocument(container, sale.id, "receipt", { forEmail: detailed });
  let email = to;
  if (!email && sale.order_id) {
    const { data } = await container.resolve(ContainerRegistrationKeys.QUERY).graph({ entity: "order", fields: ["id", "email"], filters: { id: sale.order_id } });
    email = (data[0] as { email?: string } | undefined)?.email ?? null;
  }
  if (!email) throw new PosError("no_email", 422);
  const locale: EmailLocale = resolveEmailLocale(doc.terminal.receipt_locale);
  const prescriptions = detailed ? await receiptPrescriptions(container, doc.lines ?? []) : {};
  // What the customer brought is in the private bucket: attached, never linked.
  const ownPhotos = Object.fromEntries((doc.lines ?? []).map((l, i) => [i, l.own_frame?.photo_key ?? null]));
  const images = detailed
    ? await loadOrderImages(doc.sale.number, { prescriptions: {}, items: ownPhotos }, "montura").catch((e: Error) => {
        logger.warn(`[pos] receipt ${sale.number}: own frame photos unavailable: ${e.message}`);
        return { attachments: [], prescriptions: {}, items: {} };
      })
    : { attachments: [], prescriptions: {}, items: {} };
  await container.resolve<INotificationModuleService>(Modules.NOTIFICATION).createNotifications({
    to: email,
    channel: "email",
    template: "pos-receipt",
    trigger_type: "pos.sale.receipt",
    resource_id: sale.id,
    resource_type: "pos_sale",
    content: renderReceiptEmail(doc, locale, { prescriptions, itemImages: images.items, detailed }),
    ...(images.attachments.length ? { attachments: images.attachments } : {}),
  });
  // Who sent health data by email, and when; the values and the address stay out of the log.
  await recordAudit(container, {
    actorId: opts.actorId ?? null,
    action: "document.email",
    entity: "pos_sale",
    entityId: sale.id,
    establishmentId: sale.establishment_id,
    after: { kind: "receipt", detailed },
  });
  logger.info(`[pos] receipt ${sale.number} emailed (${detailed ? "detailed" : "simple"})`);
  return email;
}
