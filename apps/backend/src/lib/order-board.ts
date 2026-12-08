/**
 * The order board: everything the shop owner's panel needs about an order, in
 * the same vocabulary the customer's tracking page speaks.
 *
 * The panel and `/store/my-orders` deliberately share `deriveOrderProgress`, so
 * the stage the owner sees on a row is byte-for-byte the stage the shopper sees
 * on the timeline. Anything that computes a stage a second way will drift.
 *
 * The projection here is wider than the shopper's: this is an authenticated
 * staff route, so phone numbers and the prescription id belong on it (the owner
 * has `/admin/prescriptions/:id` to open the actual document). Prescription
 * *values* still never cross this boundary — they are health data and the panel
 * has no reason to render them.
 */
import type { MedusaContainer } from "@medusajs/framework/types";
import { ContainerRegistrationKeys } from "@medusajs/framework/utils";
import type { Knex } from "@mikro-orm/knex";
import { getOrdersListWorkflow } from "@medusajs/medusa/core-flows";
import {
  ORDER_STAGES,
  cancelEligibility,
  deriveOrderProgress,
  stageIndex,
  type OrderStage,
} from "./order-status";
import { absoluteImageUrl } from "./image-url";
import { parseLensFinish } from "./lens-finish";
import { storeFrameCostCents } from "./store-frame-cost";
import { orderStorefrontOrigin } from "./storefront-origin";
import { storefrontBrandName } from "./tenant";

/**
 * Marca `has_tryon` en cada orden: una consulta por lote pregunta cuáles de las
 * recetas referenciadas tienen imagen de probador guardada (solo la señal, nunca
 * la imagen ni su clave). Mejor esfuerzo — si la consulta falla, las órdenes se
 * quedan con has_tryon=false y el panel simplemente no muestra el badge.
 */
async function markTryon(scope: MedusaContainer, orders: BoardOrder[]): Promise<void> {
  const pids = new Set<string>();
  for (const o of orders) {
    for (const it of o.items ?? []) {
      if (it.prescription_id) pids.add(String(it.prescription_id));
    }
  }
  if (!pids.size) return;
  try {
    const pg = scope.resolve(ContainerRegistrationKeys.PG_CONNECTION) as Knex;
    const rows = (await pg("prescription")
      .select("id")
      .whereIn("id", [...pids])
      .whereNotNull("tryon_image_url")
      .whereNull("deleted_at")) as Array<{ id: string }>;
    const withTryon = new Set(rows.map((r) => String(r.id)));
    for (const o of orders) {
      o.has_tryon = (o.items ?? []).some(
        (it) => it.prescription_id && withTryon.has(String(it.prescription_id))
      );
    }
  } catch {
    /* best-effort: sin badge */
  }
}

/**
 * Una venta de caja se entrega en el POS (`pos_sale.delivered_at`, lib/pos-data
 * markDelivered), no con un envío de Medusa: el pedido seguiría «en laboratorio»
 * en el tablero mientras el cliente ya se fue con sus gafas. Una consulta por
 * lote lee esa fecha para las órdenes que tienen `metadata.pos_sale_id` y
 * `applyPosDelivery` la aplica a la proyección. Mejor esfuerzo, como markTryon.
 */
async function markPosDelivered(scope: MedusaContainer, orders: BoardOrder[]): Promise<void> {
  const ids = orders.map((o) => o.pos_sale_id).filter((id): id is string => Boolean(id));
  if (!ids.length) return;
  try {
    const pg = scope.resolve(ContainerRegistrationKeys.PG_CONNECTION) as Knex;
    const rows = (await pg("pos_sale")
      .select("id", "delivered_at")
      .whereIn("id", ids)
      .whereNotNull("delivered_at")) as Array<{ id: string; delivered_at: Date | string }>;
    const at = new Map(rows.map((r) => [String(r.id), r.delivered_at instanceof Date ? r.delivered_at.toISOString() : String(r.delivered_at)]));
    applyPosDelivery(orders, at);
  } catch {
    /* best-effort: la etapa queda como la derive Medusa */
  }
}

/**
 * Pura: las órdenes cuya venta de caja ya se entregó pasan a `delivered` sin
 * más movimientos posibles (`next_stages: []`) y llevan `pos_delivered_at`.
 * Un estado terminal (cancelado, reembolsado, pago pendiente) no se toca.
 */
export function applyPosDelivery(orders: BoardOrder[], deliveredAt: Map<string, string>): void {
  for (const o of orders) {
    const at = o.pos_sale_id ? deliveredAt.get(o.pos_sale_id) : undefined;
    if (!at) continue;
    o.pos_delivered_at = at;
    if (o.terminal) continue;
    o.stage = "delivered";
    o.stage_index = stageIndex("delivered");
    o.next_stages = [];
  }
}

/**
 * Fields to select. The long tail of relations is NOT optional: order totals are
 * computed, not stored, and the order module only produces a correct number when
 * the rows they are summed from came back too. Prune this list and every row on
 * the board quietly shows the same wrong total — see the much longer note in
 * `src/api/store/my-orders/route.ts`, which this mirrors.
 *
 * On top of that list the board adds what the shopper's page has no business
 * seeing but the owner needs to actually work an order: the customer's phone,
 * the fulfillment records (which drive the "advance" button), and the per-item
 * fulfilled/shipped quantities the stage transitions are computed from.
 */
export const ORDER_BOARD_FIELDS = [
  "id",
  "status",
  "display_id",
  "created_at",
  "updated_at",
  "currency_code",
  "email",
  "total",
  "subtotal",
  "discount_total",
  "shipping_total",
  "tax_total",
  "item_total",
  "item_subtotal",
  "metadata",
  // Relations the totals are summed from — see the note above.
  "items.*",
  "items.detail.*",
  "items.tax_lines.*",
  "items.adjustments.*",
  "shipping_methods.*",
  "shipping_methods.tax_lines.*",
  "shipping_methods.adjustments.*",
  "credit_lines.*",
  "items.variant.product.thumbnail",
  // Brand (and SKU fallback) for the cost sheet: the brand is product metadata
  // (`brand_slug`, written by the scraper), not a Medusa collection.
  "items.variant.sku",
  "items.variant.product.metadata",
  "shipping_address.*",
  "billing_address.*",
  "customer.*",
  // Fulfillment records: which one to ship, which one to mark delivered.
  "fulfillments.id",
  "fulfillments.created_at",
  "fulfillments.packed_at",
  "fulfillments.shipped_at",
  "fulfillments.delivered_at",
  "fulfillments.canceled_at",
  "fulfillments.items.id",
  "fulfillments.items.quantity",
  "fulfillments.items.line_item_id",
  "fulfillments.labels.*",
];

/**
 * How many orders one board query is allowed to read.
 *
 * The stage a row shows is DERIVED — from payment status, fulfillment status and
 * a manual `metadata.lab_stage` — and none of those three is a column the
 * database can filter on. So filtering by stage necessarily happens after the
 * rows are in memory, which means the window has to be bounded somewhere.
 *
 * 300 is chosen for a single optician's shop: it covers months of orders, and
 * the date filter (which IS pushed to the database) is what the owner reaches
 * for when they need to go further back. The response says `truncated` when the
 * window was actually hit, so the panel can tell the owner rather than silently
 * showing a partial answer.
 */
export const MAX_BOARD_SCAN = 300;

/** Page size when the caller doesn't ask for one. */
export const DEFAULT_BOARD_LIMIT = 20;

export interface BoardQuery {
  /** Free text across id, customer, city, email, phone and item titles. */
  q?: string;
  /** ISO date (inclusive) — orders created on or after this instant. */
  from?: string;
  /** ISO date (inclusive) — orders created on or before this instant. */
  to?: string;
  /** Derived stage to keep. */
  stage?: OrderStage;
  /** Keep only orders that ended (canceled / refunded / awaiting payment). */
  terminal?: "canceled" | "refunded" | "payment_pending";
  /** Keep only orders carrying a prescription. */
  has_prescription?: boolean;
  /** Seller code (exact, case-insensitive); "none" = orders with no seller. */
  seller?: string;
  /** Establishment id of a till sale, or "web" = the online store (orders not placed at a till). */
  store?: string;
  /**
   * The stores a non-admin caller may look at (lib/pos.ts sellableStores):
   * only till sales of these establishments pass. An empty list keeps nothing.
   * Set by the route from the caller's scope, never from the query string.
   */
  stores?: string[];
  limit?: number;
  offset?: number;
  /**
   * "stages" = the slim rows of `slimBoardOrder`, up to MAX_BOARD_SCAN per
   * page, so one request covers a whole period for the executive list.
   */
  view?: "full" | "stages";
}

interface RawItem {
  id?: string;
  title?: string | null;
  variant_title?: string | null;
  quantity?: number | null;
  unit_price?: number | null;
  total?: number | null;
  thumbnail?: string | null;
  metadata?: Record<string, unknown> | null;
  /** Snapshot columns Medusa keeps on the order line item. */
  variant_sku?: string | null;
  product_handle?: string | null;
  product_collection?: string | null;
  detail?: {
    quantity?: number | null;
    fulfilled_quantity?: number | null;
    shipped_quantity?: number | null;
    delivered_quantity?: number | null;
  } | null;
  variant?: {
    sku?: string | null;
    product?: { thumbnail?: string | null; metadata?: Record<string, unknown> | null } | null;
  } | null;
}

/**
 * Brand slug of a line, the way the catalog knows it (`di-caprio`, `flexure`,
 * `case`…). The scraper writes `brand_slug` (and `collection_slug`) on the
 * product metadata; `product_collection` is null on every order here, so it
 * is only a last resort. Lowercased; null when nothing says.
 */
export function itemBrandSlug(item: RawItem): string | null {
  const pm = (item.variant?.product?.metadata ?? {}) as Record<string, unknown>;
  const md = item.metadata ?? {};
  const candidates = [
    md["brand_slug"],
    pm["brand_slug"],
    pm["collection_slug"],
    item.product_collection,
  ];
  for (const c of candidates) {
    const s = String(c ?? "").trim().toLowerCase();
    if (s) return s;
  }
  // Display name → slug ("Di Caprio" → "di-caprio"), the scraper's inverse.
  const name = String(pm["brand"] ?? md["brand"] ?? "").trim().toLowerCase();
  return name ? name.replace(/\s+/g, "-") : null;
}

/** SKU of a line: the snapshot on the line item, the live variant, or metadata. */
export function itemSku(item: RawItem): string | null {
  const s = String(item.variant_sku ?? item.variant?.sku ?? item.metadata?.["sku"] ?? "").trim();
  return s ? s.toUpperCase() : null;
}

interface RawAddress {
  first_name?: string | null;
  last_name?: string | null;
  address_1?: string | null;
  address_2?: string | null;
  city?: string | null;
  province?: string | null;
  postal_code?: string | null;
  country_code?: string | null;
  phone?: string | null;
}

export interface RawFulfillment {
  id?: string;
  created_at?: string | null;
  packed_at?: string | null;
  shipped_at?: string | null;
  delivered_at?: string | null;
  canceled_at?: string | null;
  items?: { id?: string; quantity?: number | null; line_item_id?: string | null }[] | null;
  labels?: { tracking_number?: string | null; tracking_url?: string | null }[] | null;
}

function num(value: unknown): number {
  const n = Number(value);
  return Number.isFinite(n) ? n : 0;
}

/**
 * Seller code as stored on an order: uppercased, stripped of anything that is
 * not A-Z0-9, null when empty. Lenient on purpose — this reads what a cart
 * carried, it does not validate what the admin creates (see lib/sellers.ts).
 */
export function normalizeSellerCodeLoose(value: unknown): string | null {
  const s = String(value ?? "").trim().toUpperCase().replace(/[^A-Z0-9]/g, "");
  return s ? s.slice(0, 12) : null;
}

/**
 * Traffic source as stored on an order (`metadata.seller_source`, the `src=`
 * of the referral link): lowercase a-z only, ≤ 20 chars, null when empty.
 * Same function `lib/sellers` exports — kept here so the projection has no
 * import cycle with the sellers module.
 */
export function normalizeSellerSourceLoose(value: unknown): string | null {
  const s = String(value ?? "").trim().toLowerCase().replace(/[^a-z]/g, "");
  return s ? s.slice(0, 20) : null;
}

function projectItem(item: RawItem) {
  const lens = (item.metadata?.["lens_config"] ?? {}) as Record<string, unknown>;
  const detail = item.detail ?? {};
  return {
    id: item.id,
    title: item.title ?? "",
    variant_title: item.variant_title ?? null,
    quantity: item.quantity ?? 1,
    unit_price: item.unit_price ?? 0,
    total: item.total ?? 0,
    // Absolute (lib/image-url.ts): a bare bucket key would render as a broken box.
    thumbnail: absoluteImageUrl(item.thumbnail || item.variant?.product?.thumbnail || null),
    // What the cost sheet keys on: brand slug (frame_brand rules) and SKU
    // (frame_sku rules, cases).
    sku: itemSku(item),
    brand_slug: itemBrandSlug(item),
    // A store frame off the catalog: what the shop paid for it, in cents (T09, lib/store-frame-cost.ts); null = «sin definir».
    // Only the full projection carries it (admins, who see the money): the slim rows have no items.
    store_frame_cost_cents: storeFrameCostCents(item.metadata),
    // The patient's own frame (T11): it costs the shop nothing — a defined 0, not «costo sin definir» (lib/costing.ts).
    own_frame: item.metadata?.["kind"] === "own-frame",
    product_handle: item.product_handle ?? null,
    // Codes only — the panel already knows how to label these, exactly as the
    // checkout and the tracking page do.
    lens: {
      design_code: (lens["design_code"] as string) ?? null,
      material_code: (lens["material_code"] as string) ?? null,
      photo_code: (lens["photo_code"] as string) ?? null,
      ar_code: (lens["ar_code"] as string) ?? null,
      // Stock or surfaced (lib/lens-finish.ts): the cost sheet prices the lab's cell of THAT finish, as the books do (T11).
      finish: parseLensFinish(lens["finish"]),
    },
    // How much of this line is already out the door — what the "advance" button
    // computes its payload from.
    fulfilled_quantity: num(detail.fulfilled_quantity),
    shipped_quantity: num(detail.shipped_quantity),
    has_prescription: Boolean(item.metadata?.["prescription_id"]),
    // Sold before the exam: the prescription is added from the sale (lib/rx-pending.ts).
    rx_pending: item.metadata?.["rx_pending"] === true,
    // The id, never the values. The owner opens the document through
    // `/admin/prescriptions/:id`, which serves a presigned URL.
    prescription_id: (item.metadata?.["prescription_id"] as string) ?? null,
  };
}

function projectAddress(address: RawAddress | null | undefined) {
  if (!address) return null;
  return {
    name: [address.first_name, address.last_name].filter(Boolean).join(" ") || null,
    address_1: address.address_1 ?? null,
    address_2: address.address_2 ?? null,
    city: address.city ?? null,
    province: address.province ?? null,
    postal_code: address.postal_code ?? null,
    country_code: address.country_code ?? null,
    // Staff route: the phone is the whole point of having captured it.
    phone: address.phone ?? null,
  };
}

/**
 * Fulfillments that can still move.
 *
 * A canceled fulfillment is history — it must not be picked up as "the one to
 * ship", or advancing an order whose fulfillment was voided would fail deep
 * inside the workflow with a message the owner cannot act on.
 */
export function liveFulfillments(order: { fulfillments?: RawFulfillment[] | null }) {
  return (order.fulfillments ?? []).filter((f) => !f.canceled_at);
}

/**
 * Which stages this order can be moved to right now, and why not otherwise.
 *
 * The panel renders exactly this — it never decides for itself what is legal —
 * so the buttons it offers and the transitions the POST route accepts cannot
 * disagree.
 */
export function availableTransitions(
  order: { fulfillments?: RawFulfillment[] | null; items?: RawItem[] | null },
  progress: ReturnType<typeof deriveOrderProgress>
): OrderStage[] {
  if (progress.terminal === "canceled" || progress.terminal === "refunded") return [];

  const live = liveFulfillments(order);
  const unfulfilled = (order.items ?? []).some(
    (i) => num(i.detail?.quantity ?? i.quantity) - num(i.detail?.fulfilled_quantity) > 0
  );
  const awaitingShipment = live.some((f) => !f.shipped_at);
  const awaitingDelivery = live.some((f) => f.shipped_at && !f.delivered_at);

  const next: OrderStage[] = [];

  // The lab step is a note, not an event — it can be set and unset freely, but
  // only while nothing has been fulfilled. Once a box exists, claiming the order
  // is still "in the lab" would contradict Medusa's own record.
  if (live.length === 0) {
    if (progress.stage !== "confirmed") next.push("confirmed");
    if (progress.stage !== "in_lab") next.push("in_lab");
  }
  // Everything below is a real event and only moves forward.
  if (unfulfilled) next.push("shipped");
  if (awaitingShipment) next.push("in_transit");
  if (awaitingDelivery) next.push("delivered");

  return next;
}

export type BoardOrder = ReturnType<typeof projectBoardOrder>;

/**
 * Medusa's payment records on an order (`payment_collections.payments`), only
 * selected for one order at a time (`fetchBoardOrder` with `withPayments`):
 * the list is already heavy enough and only the order's own sheet shows them.
 */
export const ORDER_PAYMENT_FIELDS = [
  "payment_collections.id",
  "payment_collections.status",
  "payment_collections.amount",
  "payment_collections.payments.id",
  "payment_collections.payments.provider_id",
  "payment_collections.payments.amount",
  "payment_collections.payments.currency_code",
  "payment_collections.payments.created_at",
  "payment_collections.payments.captured_at",
  "payment_collections.payments.canceled_at",
  "payment_collections.payments.captures.amount",
  "payment_collections.payments.refunds.amount",
];

interface RawPayment {
  id?: string;
  provider_id?: string | null;
  amount?: number | null;
  currency_code?: string | null;
  created_at?: string | null;
  captured_at?: string | null;
  canceled_at?: string | null;
  captures?: { amount?: number | null }[] | null;
  refunds?: { amount?: number | null }[] | null;
}

/** Payments as the sale sheet lists them: one row per payment, with what was captured and refunded. Pure. */
export function projectPayments(order: { payment_collections?: { payments?: RawPayment[] | null }[] | null }) {
  const sum = (list: { amount?: number | null }[] | null | undefined) => (list ?? []).reduce((s, x) => s + num(x?.amount), 0);
  return (order.payment_collections ?? []).flatMap((pc) => (pc?.payments ?? []).map((p) => ({
    id: p.id ?? null,
    provider_id: p.provider_id ?? null,
    amount: num(p.amount),
    currency_code: p.currency_code ?? "usd",
    created_at: p.created_at ?? null,
    captured_at: p.captured_at ?? null,
    canceled_at: p.canceled_at ?? null,
    captured: sum(p.captures),
    refunded: sum(p.refunds),
  })));
}

/**
 * The stage-only view of a row (`GET /admin/order-board?view=stages`): what the
 * executive list needs to put an "Etapa" chip and an "Avanzar" button next to a
 * sale it already has the money of (`/admin/sales-analytics/sales`), merged by
 * `id` = the sale's `order_id`. No items, no addresses, no customer: a whole
 * period fits in one response. Pure.
 */
export function slimBoardOrder(o: BoardOrder) {
  return {
    id: o.id,
    display_id: o.display_id,
    created_at: o.created_at,
    total: o.total,
    currency_code: o.currency_code,
    stage: o.stage,
    stage_index: o.stage_index,
    terminal: o.terminal,
    next_stages: o.next_stages,
    stage_history: o.stage_history,
    channel: o.channel,
    establishment_id: o.establishment_id,
    storefront: o.storefront,
    seller_code: o.seller_code,
    pos_sale_id: o.pos_sale_id,
    pos_sale_number: o.pos_sale_number,
    pos_delivered_at: o.pos_delivered_at,
    promised_on: o.promised_on,
    fulfillments: o.fulfillments,
    has_prescription: o.has_prescription,
  };
}

export type SlimBoardOrder = ReturnType<typeof slimBoardOrder>;

/** A promised date as the till writes it (YYYY-MM-DD); anything else is "no promise". Pure. */
export function promisedOnOf(value: unknown): string | null {
  return typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value) ? value : null;
}

/** One row of the board. */
export function projectBoardOrder(order: Record<string, unknown>) {
  const rawItems = (order["items"] as RawItem[]) ?? [];
  const metadata = (order["metadata"] as Record<string, unknown>) ?? {};
  const fulfillments = (order["fulfillments"] as RawFulfillment[]) ?? [];

  const orderLike = {
    payment_status: order["payment_status"] as string,
    fulfillment_status: order["fulfillment_status"] as string,
    status: order["status"] as string,
    created_at: order["created_at"] as string,
    metadata,
    items: rawItems,
    fulfillments,
  };
  const progress = deriveOrderProgress(orderLike);
  // `cancelable` here means "the customer may cancel this themselves" — the same
  // policy the tracking page enforces, so the owner sees the same answer.
  const cancel = cancelEligibility(orderLike);

  const shippingAddress = projectAddress(order["shipping_address"] as RawAddress);
  const customer = (order["customer"] ?? null) as Record<string, unknown> | null;
  const shippingMethod = ((order["shipping_methods"] as { name?: string }[]) ?? [])[0];

  // The courier reference can live in two places: on a fulfillment label (set
  // when the owner shipped through the panel) or on order metadata (set by hand,
  // and the only one `/store/my-orders` reads). Prefer the label, fall back.
  const labelTracking = fulfillments
    .flatMap((f) => f.labels ?? [])
    .map((l) => l?.tracking_number)
    .find(Boolean);
  const labelTrackingUrl = fulfillments
    .flatMap((f) => f.labels ?? [])
    .map((l) => l?.tracking_url)
    .find(Boolean);

  const sellerCode = normalizeSellerCodeLoose(metadata["seller_code"]);
  const sellerSource = normalizeSellerSourceLoose(metadata["seller_source"]);
  const ownerNote = typeof metadata["owner_note"] === "string" && metadata["owner_note"].trim()
    ? String(metadata["owner_note"])
    : null;
  const stageHistory = Array.isArray(metadata["stage_history"])
    ? (metadata["stage_history"] as Array<{ stage?: unknown; at?: unknown }>)
        .filter((h) => h && typeof h.stage === "string" && typeof h.at === "string")
        .map((h) => ({ stage: String(h.stage), at: String(h.at) }))
    : [];

  return {
    id: order["id"] as string,
    display_id: order["display_id"] ?? null,
    created_at: order["created_at"] ?? null,
    status: order["status"] ?? null,
    email: order["email"] ?? null,
    currency_code: order["currency_code"] ?? "usd",
    total: order["total"] ?? 0,
    item_total: order["item_total"] ?? 0,
    discount_total: order["discount_total"] ?? 0,
    shipping_total: order["shipping_total"] ?? 0,
    tax_total: order["tax_total"] ?? 0,

    // The single stage, from the same function the shopper's timeline uses.
    stage: progress.stage,
    stage_index: stageIndex(progress.stage),
    terminal: progress.terminal,
    paid: progress.paid,
    has_prescription: progress.has_prescription,
    // ¿Alguna línea llevó una prueba virtual guardada? Solo la señal (no la imagen).
    // Se rellena en fetchBoardOrders/fetchBoardOrder con una consulta por lote; false
    // por defecto para que la proyección sea autónoma.
    has_tryon: false,
    // Raw manual note, so the panel can show the owner whether the lab step was
    // pinned by hand or merely inferred.
    lab_stage: (metadata["lab_stage"] as string) ?? null,
    payment_status: order["payment_status"] ?? null,
    fulfillment_status: order["fulfillment_status"] ?? null,

    customer: {
      name:
        shippingAddress?.name ||
        [customer?.["first_name"], customer?.["last_name"]].filter(Boolean).join(" ") ||
        null,
      email: (order["email"] as string) ?? (customer?.["email"] as string) ?? null,
      phone:
        shippingAddress?.phone ??
        (customer?.["phone"] as string) ??
        (metadata["patient_phone"] as string) ??
        null,
    },
    shipping_address: shippingAddress,
    shipping_method: shippingMethod?.name ?? null,
    tracking_number: labelTracking ?? (metadata["tracking_number"] as string) ?? null,
    tracking_url: labelTrackingUrl ?? (metadata["tracking_url"] as string) ?? null,

    // Attribution: the referral code the storefront put on the cart
    // (`metadata.seller_code`), copied onto the order by complete-cart.
    seller_code: sellerCode,
    // Which network the referral link was shared on (`src=` of the link →
    // `metadata.seller_source`); null when the link had no tag.
    seller_source: sellerSource,
    // Where it was sold: a till (`metadata.source === "pos"`, with its
    // establishment) or the online store. The executive panel filters on it.
    channel: metadata["source"] === "pos" ? "pos" : "web",
    establishment_id: typeof metadata["establishment_id"] === "string" && metadata["establishment_id"] ? String(metadata["establishment_id"]) : null,
    // The web shop it was bought on (lib/storefront-origin.ts): its domain and,
    // when that shop has a brand of its own (STOREFRONT_BRANDS), its name.
    // null for a till sale and for a web order placed before origins were recorded.
    storefront: metadata["source"] === "pos" ? null : storefrontOf(metadata),
    // Free-text note the owner keeps on the order (panel + sheet).
    owner_note: ownerNote,
    // Every stage change recorded by transitionOrderStage, oldest first.
    stage_history: stageHistory,
    // The till sale behind a POS order (stamped by lib/pos-data createSale), so
    // the panel opens the sale's sheet from the order and vice versa.
    pos_sale_id: typeof metadata["pos_sale_id"] === "string" && metadata["pos_sale_id"] ? String(metadata["pos_sale_id"]) : null,
    pos_sale_number: typeof metadata["pos_sale_number"] === "string" && metadata["pos_sale_number"] ? String(metadata["pos_sale_number"]) : null,
    // When the till handed the glasses over (applyPosDelivery); null until then.
    pos_delivered_at: null as string | null,
    // The day the customer was promised the glasses (YYYY-MM-DD, stamped by the
    // till from pos_sale.promised_on). The list flags the order as late when
    // that day has passed and it is not delivered — whatever the balance.
    promised_on: promisedOnOf(metadata["promised_on"]),

    fulfillments: fulfillments.map((f) => ({
      id: f.id,
      created_at: f.created_at ?? null,
      packed_at: f.packed_at ?? null,
      shipped_at: f.shipped_at ?? null,
      delivered_at: f.delivered_at ?? null,
      canceled_at: f.canceled_at ?? null,
    })),

    cancelable: cancel.cancelable,
    // Sold before its prescription (lib/rx-pending.ts): nothing moves forward until it is added from the sale.
    next_stages: metadata["rx_pending"] === true ? availableTransitions({ fulfillments, items: rawItems }, progress).filter((st) => st === "confirmed") : availableTransitions({ fulfillments, items: rawItems }, progress),
    rx_pending: metadata["rx_pending"] === true,
    // F17 (lib/rx-use.ts): what the lenses are made for, stamped by the till on the order ("full" when absent). The
    // board never carries prescription values, so there is no `working_rx` here: the lab ticket and the sale have it.
    rx_use: metadata["rx_use"] === "distance" || metadata["rx_use"] === "near" ? (metadata["rx_use"] as "distance" | "near") : ("full" as const),

    items: rawItems.map(projectItem),
    // Only filled by fetchBoardOrder(..., { withPayments: true }).
    payments: projectPayments(order as { payment_collections?: { payments?: RawPayment[] }[] }),
  };
}

/** Lowercased blob a free-text query is matched against. */
function haystack(row: BoardOrder): string {
  return [
    row.id,
    row.display_id == null ? "" : `#${row.display_id}`,
    row.customer.name,
    row.customer.email,
    row.customer.phone,
    row.shipping_address?.city,
    row.shipping_address?.address_1,
    row.shipping_address?.postal_code,
    row.shipping_method,
    row.tracking_number,
    row.stage,
    row.seller_code,
    row.seller_source,
    ...row.items.map((i) => i.title),
  ]
    .filter(Boolean)
    .join(" ")
    .toLowerCase();
}

/** The web shop of an order: its host and its brand name when it has one. Pure (reads STOREFRONT_URLS / STOREFRONT_BRANDS). */
export function storefrontOf(metadata: Record<string, unknown> | null | undefined): { host: string; name: string | null } | null {
  const origin = orderStorefrontOrigin(metadata);
  if (!origin) return null;
  let host = origin;
  try {
    host = new URL(origin).host;
  } catch {
    /* keep the origin as written */
  }
  return { host, name: storefrontBrandName(origin) };
}

/** `store` = "web" keeps online orders; an establishment id keeps that till's sales; empty keeps all. Pure. */
export function matchesStore(row: Pick<BoardOrder, "channel" | "establishment_id">, store: string | undefined | null): boolean {
  const s = String(store ?? "").trim();
  if (!s || s === "all") return true;
  if (s === "web") return row.channel !== "pos";
  return row.channel === "pos" && row.establishment_id === s;
}

/**
 * The in-memory filters (everything but the date range, which the database
 * applies). Pure, so the seller/stage/text rules can be tested on literals.
 */
export function filterBoardRows(
  rows: BoardOrder[],
  params: Omit<BoardQuery, "from" | "to" | "limit" | "offset">
): BoardOrder[] {
  const q = String(params.q ?? "").trim().toLowerCase();
  const sellerRaw = String(params.seller ?? "").trim();
  const seller = sellerRaw.toLowerCase() === "none" ? "none" : sellerRaw.toUpperCase();
  return rows.filter((row) => {
    if (params.stage && row.stage !== params.stage) return false;
    if (params.terminal && row.terminal !== params.terminal) return false;
    if (params.has_prescription === true && !row.has_prescription) return false;
    if (params.has_prescription === false && row.has_prescription) return false;
    if (seller === "none" && row.seller_code) return false;
    if (seller && seller !== "none" && row.seller_code !== seller) return false;
    if (!matchesStore(row, params.store)) return false;
    if (params.stores && !(row.channel === "pos" && row.establishment_id && params.stores.includes(row.establishment_id))) return false;
    if (q && !haystack(row).includes(q)) return false;
    return true;
  });
}

/**
 * The slim rows as a non-admin may read them: the stage, the moves and the
 * ids, never the money. Owner's rule for the executive list's stage strip
 * («Pedidos por etapa»): everyone but the administrator sees how MANY sales
 * sit in each stage, only the administrator what they add up to. Redacted
 * here, not in the panel — hiding the figure in the browser would still have
 * sent it (same reasoning as redactInsights / redactCashReport). `null`, never
 * 0: a zero would read as "nothing was sold". Pure.
 */
export function redactBoardMoney<T extends { total?: unknown }>(rows: T[]): Array<Omit<T, "total"> & { total: null }> {
  return rows.map((o) => ({ ...o, total: null }));
}

/**
 * A slim row as a supervisor or manager receives it: the money redacted AND
 * no `next_stages`. Moving a stage (POST …/stage) is admin-only (the guard's
 * allowlist, tests/staff-roles.test.ts), and the panel only offers the moves
 * the server lists — so a non-admin row must list none, or «Pedidos» would
 * paint an «Avanzar» that answers 403 (QA roles 5-nov-2026). Pure.
 */
export function restrictBoardRows<T extends { total?: unknown; next_stages?: unknown }>(
  rows: T[]
): Array<Omit<T, "total" | "next_stages"> & { total: null; next_stages: [] }> {
  return rows.map((o) => ({ ...o, total: null, next_stages: [] as [] }));
}

/**
 * What the board hands a caller by role. Admins (owner, superadmin) read it
 * whole. A supervisor or manager reads the SLIM view only (no items, no
 * customer, no addresses: the stage of each order of their stores, which is
 * what their «Pedidos» tab joins to the sales list), limited to the stores
 * they are assigned to and with the money redacted. A seller, or someone
 * without a role, is refused: their sales list already carries their own
 * stage per sale through the till. Pure.
 */
export function boardAccessFor(
  scope: { is_admin: boolean; role: string | null },
  storeIds: string[] | null
): { allowed: true; slim_only: boolean; money: boolean; stores: string[] | null } | { allowed: false; reason: "forbidden_role" } {
  if (scope.is_admin) return { allowed: true, slim_only: false, money: true, stores: null };
  if (scope.role !== "supervisor" && scope.role !== "manager") return { allowed: false, reason: "forbidden_role" };
  return { allowed: true, slim_only: true, money: false, stores: storeIds ?? [] };
}

export interface BoardResult {
  orders: BoardOrder[] | SlimBoardOrder[];
  /** Rows matching the filters, within the scanned window. */
  count: number;
  /** Rows read from the database before filtering. */
  scanned: number;
  /** True when the window was full, so older orders may exist unseen. */
  truncated: boolean;
  limit: number;
  offset: number;
}

/**
 * Read the board.
 *
 * The date range goes to the database (it is a real column and the owner's main
 * tool for narrowing history). Stage, text and prescription filters are applied
 * to the projected rows, because none of them exists as a column — see
 * `MAX_BOARD_SCAN` for why that is bounded rather than unlimited.
 */
export async function fetchBoardOrders(
  scope: MedusaContainer,
  params: BoardQuery
): Promise<BoardResult> {
  const slim = params.view === "stages";
  const limit = Math.min(Math.max(Number(params.limit) || DEFAULT_BOARD_LIMIT, 1), slim ? MAX_BOARD_SCAN : 100);
  const offset = Math.max(Number(params.offset) || 0, 0);

  const { orders: projected, scanned, truncated } = await scanBoardWindow(scope, params);
  const filtered = filterBoardRows(projected, params);
  const page = filtered.slice(offset, offset + limit);

  return {
    orders: slim ? page.map(slimBoardOrder) : page,
    count: filtered.length,
    scanned,
    truncated,
    limit,
    offset,
  };
}

/**
 * The raw window every board-derived report shares: the `MAX_BOARD_SCAN` most
 * recent non-draft orders in the date range, projected, newest first. Sellers'
 * stats and the cost summary read this directly so they see every row in the
 * window instead of one page of it.
 */
export async function scanBoardWindow(
  scope: MedusaContainer,
  params: Pick<BoardQuery, "from" | "to">
): Promise<{ orders: BoardOrder[]; raw: Record<string, unknown>[]; scanned: number; truncated: boolean }> {
  const createdAt: Record<string, string> = {};
  if (params.from) createdAt["$gte"] = params.from;
  if (params.to) createdAt["$lte"] = params.to;

  const { result } = await getOrdersListWorkflow(scope).run({
    input: {
      fields: ORDER_BOARD_FIELDS,
      variables: {
        filters: {
          is_draft_order: false,
          ...(Object.keys(createdAt).length ? { created_at: createdAt } : {}),
        },
        order: { created_at: "DESC" },
        skip: 0,
        take: MAX_BOARD_SCAN,
      },
    },
  });

  const rawOrders = (Array.isArray(result) ? result : result.rows) as unknown as Record<
    string,
    unknown
  >[];

  const projected = rawOrders.map(projectBoardOrder);
  // Señal de prueba virtual y entrega en caja por orden (una consulta por lote cada una).
  await Promise.all([markTryon(scope, projected), markPosDelivered(scope, projected)]);

  // `raw` is kept (same index as `orders`) for readers that need what the
  // projection leaves out, e.g. the stored cost sheet in metadata.
  return { orders: projected, raw: rawOrders, scanned: rawOrders.length, truncated: rawOrders.length >= MAX_BOARD_SCAN };
}

/**
 * Re-read one order after a transition, so the panel repaints from the truth.
 * `withPayments` also selects Medusa's payment records (the sale sheet lists
 * them); the list never does.
 */
export async function fetchBoardOrder(
  scope: MedusaContainer,
  id: string,
  { withPayments = false }: { withPayments?: boolean } = {}
): Promise<BoardOrder | null> {
  const { result } = await getOrdersListWorkflow(scope).run({
    input: {
      fields: withPayments ? [...ORDER_BOARD_FIELDS, ...ORDER_PAYMENT_FIELDS] : ORDER_BOARD_FIELDS,
      variables: { filters: { id }, skip: 0, take: 1 },
    },
  });
  const rows = (Array.isArray(result) ? result : result.rows) as unknown as Record<
    string,
    unknown
  >[];
  if (!rows[0]) return null;
  const order = projectBoardOrder(rows[0]);
  await Promise.all([markTryon(scope, [order]), markPosDelivered(scope, [order])]);
  return order;
}

/**
 * The board rows of given orders, by id, in no particular order: what a
 * report that already knows WHICH sales it is about (the seller's dashboard,
 * fed by `sale_fact`) needs for the parts the facts do not carry — display
 * number, stage, the customer's name. Bounded by the caller (it passes a
 * page, never a period); an empty list reads nothing.
 */
export async function fetchBoardOrdersByIds(scope: MedusaContainer, ids: readonly string[]): Promise<BoardOrder[]> {
  const unique = [...new Set(ids.filter(Boolean))];
  if (!unique.length) return [];
  const { result } = await getOrdersListWorkflow(scope).run({
    input: {
      fields: ORDER_BOARD_FIELDS,
      variables: { filters: { id: unique }, skip: 0, take: unique.length },
    },
  });
  const rows = (Array.isArray(result) ? result : result.rows) as unknown as Record<string, unknown>[];
  const projected = rows.map(projectBoardOrder);
  await Promise.all([markTryon(scope, projected), markPosDelivered(scope, projected)]);
  return projected;
}

/** Type guard so a hand-typed query string can't smuggle in an unknown stage. */
export function isOrderStage(value: unknown): value is OrderStage {
  return typeof value === "string" && (ORDER_STAGES as readonly string[]).includes(value);
}
