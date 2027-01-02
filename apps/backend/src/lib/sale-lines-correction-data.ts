/**
 * F27 · preview and apply a correction of a sale's articles (rules in lib/sale-lines-correction.ts).
 *
 * HOW A LINE IS REWRITTEN. The order line keeps its id and is updated IN PLACE, on both rows Medusa keeps of it
 * (`order_line_item` and `order_item`, as lib/store-frame-photo.ts and lib/rx-pending.ts do: `query.graph` reads the
 * latter first). Medusa's order-edit workflow was not used: it gives the line a new id (losing the link to the sale's
 * figures and history) and cannot share a transaction with `pos_sale`. ONE transaction, under a lock on the sale row,
 * writes: the changed lines, the order's summary, `pos_sale`, the sale's `sale_fact` rows and the history. Nothing
 * else. Everything that can fail for a reason (quote, prescription, photos) happens before it.
 *
 * After the commit, best-effort as for every money write of the till: the order's stamps, the tray, a full
 * re-projection of the facts, the audit log and the Sheet.
 */
import type { Logger, MedusaContainer } from "@medusajs/framework/types";
import { ContainerRegistrationKeys, generateEntityId } from "@medusajs/framework/utils";
import type { Knex } from "@mikro-orm/knex";
import { localParts } from "./alerts";
import { recordAudit } from "./audit";
import { storedSaleWarranties } from "./frame-warranty";
import { loadLedger, type LedgerFact } from "./financial-statement";
import { loadProductMetadata } from "./frame-specs";
import { syncOrderToSheet } from "./gsheet-sync";
import { fetchBoardOrder } from "./order-board";
import { cleanLines, discountNeedsApproval, type PosLine, type PosLineInput } from "./pos";
import {
  assertApprovalFits,
  checkPrescriptions,
  claimApproval,
  getApproval,
  PosError,
  quoteSale,
  releaseApproval,
  releaseTray,
  rxContexts,
  saleLineMetadata,
  stampOrder,
  takeTray,
  toStoredRx,
  typedLineTitle,
  type ApprovalRow,
  type Quote,
  type SaleRow,
} from "./pos-data";
import { rxChecksOf } from "./pos-sale-admin";
import { discountLimitFor, getPosSettings } from "./pos-settings";
import { isMultifocalRx, resolveRxUse, type RxUse } from "./rx-use";
import type { EstablishmentRow } from "./establishments";
import { listEstablishments } from "./establishments";
import { contextOfOrder, factFromLine, projectOrder, surchargesOf, type ProjectedOrder } from "./sale-facts";
import {
  correctedTotals,
  correctionInput,
  describeChange,
  detailedLine,
  kindOfSold,
  lineDifference,
  lineView,
  totalsView,
  typedFrameOf,
  type Change,
  type LineCorrectionReason,
  type LineDifference,
  type SaleMoney,
  type SoldLine,
} from "./sale-lines-correction";
import { writeSaleLine } from "./sale-line-write";
import { hasPrivilege } from "./staff-profile";
import type { StaffScope } from "./staff-scope";
import { uploadStoreFramePhoto } from "./store-frame-photo";
import { uploadPrivateImage } from "./tryon-image";
import { tenant } from "./tenant";

const pgOf = (c: MedusaContainer) => c.resolve<Knex>(ContainerRegistrationKeys.PG_CONNECTION);
const logOf = (c: MedusaContainer) => c.resolve<Logger>(ContainerRegistrationKeys.LOGGER);

export interface LinesBody {
  lines?: Array<PosLineInput & { line_item_id?: unknown }>;
  reason?: unknown;
  note?: unknown;
  rx_use?: unknown;
  approval_id?: unknown;
  ack_in_lab?: unknown;
  expected_total_cents?: unknown;
}

type OrderRow = ProjectedOrder & { display_id?: number | null; items: SoldLine[] };

async function loadOrder(container: MedusaContainer, orderId: string): Promise<OrderRow> {
  const { data } = await container.resolve(ContainerRegistrationKeys.QUERY).graph({ entity: "order", fields: ["id", "display_id", "created_at", "customer_id", "status", "metadata", "items.*"], filters: { id: orderId } });
  const order = data[0] as (ProjectedOrder & { items?: Array<Record<string, unknown>> }) | undefined;
  if (!order) throw new PosError("sale_not_found", 404);
  return {
    ...order,
    items: (order.items ?? []).filter(Boolean).map((i) => ({ ...(i as unknown as SoldLine), id: String(i.id), quantity: Number(i.quantity) || 1, unit_price: Number(i.unit_price) || 0, metadata: (i.metadata ?? {}) as Record<string, unknown> })),
  };
}

export type Stage = "confirmed" | "in_lab" | "delivered";

/** Delivered (by the till or the board); anything past «confirmed» means the lab already has the order. */
async function stageOf(container: MedusaContainer, sale: SaleRow): Promise<Stage> {
  if (sale.delivered_at) return "delivered";
  const board = sale.order_id ? await fetchBoardOrder(container, sale.order_id) : null;
  const stage = board?.stage as string | undefined;
  return stage === "delivered" ? "delivered" : !stage || stage === "confirmed" ? "confirmed" : "in_lab";
}

interface Plan {
  sale: SaleRow;
  order: OrderRow;
  store: EstablishmentRow;
  stage: Stage;
  money: SaleMoney;
  next: SaleMoney;
  /** `quote` = null: only details or the cost changed, no money moves. */
  changed: Array<{ before: SoldLine; after: SoldLine; line: PosLine; quote: Quote | null; index: number; diff: LineDifference }>;
  repriced: boolean;
  after: SoldLine[];
  changes: Change[];
  needsApproval: boolean;
  approvalQuote: Quote | null;
  rxUse: RxUse;
  rxPending: boolean;
  lensLines: number;
}

/** Everything a correction would do, computed without writing anything. */
async function plan(container: MedusaContainer, sale: SaleRow, body: LinesBody, scope: StaffScope): Promise<Plan> {
  if (sale.status === "voided") throw new PosError("sale_voided", 409);
  if (sale.deleted_at) throw new PosError("sale_deleted", 409);
  if (!sale.order_id) throw new PosError("sale_not_found", 404);
  const stage = await stageOf(container, sale);

  const sent = Array.isArray(body.lines) ? body.lines : [];
  const ids = sent.map((l) => String(l?.line_item_id ?? ""));
  if (!sent.length || ids.some((i) => !i) || new Set(ids).size !== ids.length) throw new PosError("bad_line");

  const [order, stores, row, settings] = await Promise.all([
    loadOrder(container, sale.order_id),
    listEstablishments(container),
    pgOf(container)("pos_sale").where({ id: sale.id }).whereNull("deleted_at").first("list_cents", "discount_cents", "total_cents", "warranty_cents", "paid_cents", "insurance_cents", "discount_pct", "promotion") as Promise<Record<string, unknown> | undefined>,
    getPosSettings(container),
  ]);
  const store = stores.find((s) => s.id === sale.establishment_id);
  if (!row || !store) throw new PosError("sale_not_found", 404);
  const pct = Number(row.discount_pct) || 0;
  const n = (v: unknown) => Math.round(Number(v) || 0);
  const money: SaleMoney = {
    list_cents: n(row.list_cents ?? row.total_cents),
    discount_cents: n(row.discount_cents),
    tax_cents: order.items.reduce((s, i) => s + Math.round((Number(i.metadata.tax_amount) || 0) * 100) * i.quantity, 0),
    total_cents: n(row.total_cents),
    warranty_cents: n(row.warranty_cents),
    paid_cents: n(row.paid_cents),
    insurance_cents: n(row.insurance_cents),
    balance_cents: n(row.total_cents) - n(row.paid_cents) - n(row.insurance_cents),
  };

  // Which of the lines sent really differ, and how.
  const wanted: Array<{ sold: SoldLine; line: PosLine; index: number; diff: LineDifference }> = [];
  for (const [k, raw] of sent.entries()) {
    const index = order.items.findIndex((i) => i.id === ids[k]);
    if (index < 0) throw new PosError("unknown_line", 404);
    const sold = order.items[index];
    const completed = correctionInput(sold, raw);
    if ("reason" in completed) throw new PosError(completed.reason);
    const cleaned = cleanLines([completed.input], { minStorePrice: 0 });
    if ("reason" in cleaned) throw new PosError(cleaned.reason);
    const diff = lineDifference(sold, cleaned.lines[0]);
    if (diff.priced || diff.details || diff.cost) wanted.push({ sold, line: cleaned.lines[0], index, diff });
  }

  // Who (F27 C3): articles are the owner's and superadmins' (as «Corregir los pagos»); the cost alone, «Gestionar costos».
  if (!scope.is_admin) {
    if (wanted.some((w) => w.diff.priced || w.diff.details)) throw new PosError("forbidden_role", 403);
    if (!sent.length || !hasPrivilege(scope, "costs.manage")) throw new PosError("forbidden_role", 403);
  }

  // Each re-priced line is priced by the function that prices a sale: this store, today's list and warranty catalog, the sale's discount.
  const soldOn = localParts(new Date(sale.created_at), tenant().timezone).date;
  const quotes: Array<Quote | null> = [];
  for (const w of wanted) quotes.push(w.diff.priced ? await quoteSale(container, sale.establishment_id, [w.line], pct) : null);
  // The small print of a warranty is filled with what the whole sale pays for it among the corrected lines.
  const frozen = storedSaleWarranties(quotes.map((q) => q?.lines[0].warranties ?? []), Object.assign({}, ...quotes.map((q) => q?.warranty_terms ?? {})), soldOn);

  const anyRx = order.items.map((i) => str(i.metadata.prescription_id) ?? str(i.metadata.prescription_id_kept)).find(Boolean) ?? null;
  const changed: Plan["changed"] = wanted.map((w, k) => {
    const quote = quotes[k];
    if (!quote) return { before: w.sold, after: detailedLine(w.sold, w.line), line: w.line, quote, index: w.index, diff: w.diff };
    const l = quote.lines[0];
    const md = w.sold.metadata;
    const withRx = l.selection.design_code !== "frame-only";
    const rxId = str(md.prescription_id) ?? str(md.prescription_id_kept) ?? anyRx;
    // The typed frame keeps its photo while it stays the same kind of frame; a new photo replaces it on apply.
    const sameTyped = kindOfSold(w.sold) === l.kind && l.kind !== "frame";
    const typed = typedFrameOf(w.sold);
    const photo = sameTyped ? str(l.kind === "own_frame" ? typed.photo_key : typed.photo_url) : null;
    const metadata: Record<string, unknown> = {
      ...saleLineMetadata(l, { discountPct: pct, approvedBy: (md.approved_by as string | null) ?? null, prescriptionId: withRx ? rxId : null, rxPending: withRx && !rxId, photo, warranties: frozen[k] ?? [] }),
      ...(!withRx && rxId ? { prescription_id_kept: rxId } : {}),
    };
    const after: SoldLine = {
      id: w.sold.id,
      title: l.kind === "frame" ? l.title : typedLineTitle(l),
      product_title: l.kind === "frame" ? l.title : null,
      variant_title: l.variant_title,
      variant_id: l.variant_id,
      product_id: l.product_id,
      quantity: w.sold.quantity,
      unit_price: l.unit_price,
      metadata,
    };
    return { before: w.sold, after, line: w.line, quote, index: w.index, diff: w.diff };
  });
  const after = order.items.map((i) => changed.find((c) => c.after.id === i.id)?.after ?? i);
  const next = correctedTotals(money, changed);

  // The prescription must still fit the lenses (the same checks as the sale).
  const lens = after.filter((i) => {
    const code = (i.metadata.lens_config as { design_code?: string } | undefined)?.design_code;
    return Boolean(code) && code !== "frame-only";
  });
  const repriced = changed.some((c) => c.quote);
  let rxUse: RxUse = lens.length || !repriced ? sale.rx_use : "full";
  const rxId = lens.map((i) => str(i.metadata.prescription_id)).find(Boolean) ?? null;
  const lensChanged = changed.some((c) => c.quote && lens.includes(c.after));
  if (lensChanged && rxId) {
    const stored = await pgOf(container)("prescription").where({ id: rxId }).whereNull("deleted_at").first("*");
    if (stored) {
      const rx = toStoredRx(stored as Record<string, unknown>);
      const asked = body.rx_use !== undefined ? body.rx_use : isMultifocalRx(rx) ? sale.rx_use : "full";
      const r = resolveRxUse(asked, rx, settings.rx_use);
      if ("reason" in r) throw new PosError(r.reason, r.reason === "invalid_rx_use" ? 400 : 422);
      rxUse = r.use;
      const { contexts, designs } = await rxChecksOf(container, lens);
      // Progressive / small frame warnings use the new frames' sizes too.
      const fresh = changed.flatMap((c) => (c.quote ? rxContexts(c.quote) : []));
      checkPrescriptions(container, { new: { rx: { ...rx, source: "manual", verified_by_user: true } } as never, worn: null }, true, [...contexts, ...fresh], designs, rxUse);
    }
  }

  // The seller's limit and the minimum price: the approval flow of the sale, never skipped. A promotion's percentage needs none.
  const promoted = (row.promotion as { priced?: boolean } | null)?.priced === true;
  const limitPct = discountLimitFor(scope, settings.discount_limits);
  const priced = repriced ? mergeQuotes(changed.flatMap((c) => (c.quote ? [c.quote] : []))) : null;
  const needsApproval = Boolean(priced) && !promoted && discountNeedsApproval({ isAdmin: scope.is_admin, pct, limitPct, belowMinimum: priced!.below_minimum });

  return {
    sale,
    order,
    store,
    stage,
    money,
    next,
    changed,
    repriced,
    after,
    changes: changed.flatMap((c) => describeChange(c.before, c.after)),
    needsApproval,
    approvalQuote: priced,
    rxUse,
    rxPending: repriced ? lens.some((i) => !i.metadata.prescription_id) : sale.rx_pending,
    lensLines: lens.length,
  };
}

const str = (v: unknown): string | null => (typeof v === "string" && v ? v : null);

/** The changed lines as one quote: what an approval request of those lines holds (lib/pos-data.ts createApproval). */
function mergeQuotes(quotes: Quote[]): Quote {
  const sum = (k: "list_cents" | "discount_cents" | "tax_cents" | "total_cents") => quotes.reduce((s, q) => s + q[k], 0);
  return {
    ...quotes[0],
    lines: quotes.flatMap((q) => q.lines),
    list_cents: sum("list_cents"),
    discount_cents: sum("discount_cents"),
    tax_cents: sum("tax_cents"),
    total_cents: sum("total_cents"),
    total: sum("total_cents") / 100,
    below_minimum: quotes.some((q) => q.below_minimum),
    warranty_cents: quotes.reduce((s, q) => s + (q.warranty_cents ?? 0), 0),
  };
}

const factsOf = async (container: MedusaContainer, order: OrderRow, items: SoldLine[]) => {
  const ctx = await contextOfOrder(container, order);
  ctx.surchargeByRx = await surchargesOf(container, items as never).catch(() => new Map<string, number>());
  const meta = await loadProductMetadata(pgOf(container), items.map((i) => String(i.product_id ?? "")).filter(Boolean));
  return items.map((it) => factFromLine(it as never, meta.get(String(it.product_id ?? "")) ?? {}, ctx));
};

export interface SaleFigures {
  net_cents: number;
  cogs_cents: number;
  gross_profit_cents: number;
  /** Gross profit over net sales, %, two decimals; null with no net. */
  margin_pct: number | null;
  seller_commission_cents: number;
  percent_rules_cents: number;
  payment_fee_cents: number;
}

/** The sale's figures as the books' own engine computes them; `after` = with the corrected lines in memory. Null when they cannot be read. */
async function figuresOf(container: MedusaContainer, sale: SaleRow, order: OrderRow, items: SoldLine[]): Promise<SaleFigures | null> {
  try {
    const facts = (await factsOf(container, order, items)) as Array<Record<string, unknown>>;
    const month = String(facts[0]?.sold_date_local ?? "").slice(0, 7);
    if (!month) return null;
    const override = facts.map((f, i) => ({
      ...f,
      store_frame_cost_cents: items[i].metadata.kind === "store-frame" ? ((typedFrameOf(items[i]).cost_cents as number | undefined) ?? null) : null,
    })) as unknown as LedgerFact[];
    const { ledger } = await loadLedger(container, [month], [sale.establishment_id], { collectOrders: true, factsOverride: { orderId: order.id, facts: override } });
    for (const e of ledger.find((l) => l.month === month)?.entities.values() ?? []) {
      const o = e.orders?.[order.id];
      if (!o || o.cogs === undefined) continue;
      const profit = o.net - o.cogs;
      return {
        net_cents: o.net,
        cogs_cents: o.cogs,
        gross_profit_cents: profit,
        margin_pct: o.net ? Math.round((profit * 10000) / o.net) / 100 : null,
        seller_commission_cents: o.seller_commission,
        percent_rules_cents: o.percent_rules.reduce((s, r) => s + r.cents, 0),
        payment_fee_cents: o.payment_fee,
      };
    }
    return null;
  } catch (e) {
    logOf(container).warn(`[pos] correction of ${sale.number}: figures not read: ${(e as Error).message}`);
    return null;
  }
}

const seesCosts = (scope: StaffScope) => hasPrivilege(scope, "costs.view") || hasPrivilege(scope, "costs.manage");

function noticesOf(p: Plan): string[] {
  const out: string[] = [];
  if (p.next.balance_cents < 0) out.push("customer_credit");
  else if (p.next.balance_cents > p.money.balance_cents) out.push("balance_due");
  if (p.stage === "in_lab" && p.repriced) out.push("reprint_lab");
  if (p.rxPending) out.push("rx_pending");
  for (const c of p.changed) {
    if (c.after.metadata.kind !== "store-frame") continue;
    const sf = typedFrameOf(c.after);
    const price = Math.round((Number(sf.price) || 0) * 100);
    const cost = typeof sf.cost_cents === "number" ? sf.cost_cents : null;
    if (price === 0) out.push("zero_price");
    if (cost === 0) out.push("zero_cost");
    if (cost !== null && cost > price) out.push("below_cost");
  }
  return out;
}

export async function previewLinesCorrection(container: MedusaContainer, sale: SaleRow, body: LinesBody, scope: StaffScope) {
  const p = await plan(container, sale, body, scope);
  const ids = new Set(p.changed.map((c) => c.after.id));
  const sees = seesCosts(scope);
  const d = (k: keyof SaleMoney) => (p.next[k] - p.money[k]) / 100;
  return {
    before: { lines: p.order.items.map((l) => lineView(l, ids.has(l.id))), totals: totalsView(p.money) },
    after: { lines: p.after.map((l) => lineView(l, ids.has(l.id))), totals: totalsView(p.next) },
    diff: { list: d("list_cents"), discount: d("discount_cents"), tax: d("tax_cents"), warranty: d("warranty_cents"), total: d("total_cents"), balance: d("balance_cents"), changes: sees ? p.changes : p.changes.filter((c) => !c.cost) },
    expected_total_cents: p.next.total_cents,
    // Cost, profit and margin, before and after (people who see costs).
    cost: sees ? { before: await figuresOf(container, p.sale, p.order, p.order.items), after: await figuresOf(container, p.sale, p.order, p.after) } : null,
    notices: noticesOf(p),
    stage: p.stage,
    requires_ack: p.stage === "in_lab" && p.repriced,
    needs_approval: p.needsApproval,
  };
}

/** Columns of `sale_fact` as written by the projection. */
const factColumns = (f: Record<string, unknown>) => ({ ...f, payment_methods: JSON.stringify(f.payment_methods ?? []), updated_at: new Date() });

/** Medusa keeps every amount twice: the number and its raw form. */
const amount = (n: number) => ({ value: String(n), precision: 20 });

/** The catalog fields Medusa copies onto a line. */
async function variantColumns(container: MedusaContainer, after: SoldLine): Promise<Record<string, unknown>> {
  const none = {
    variant_id: null, product_id: null, product_title: null, product_description: null, product_subtitle: null, product_type: null, product_type_id: null,
    product_collection: null, product_handle: null, variant_sku: null, variant_barcode: null, variant_title: null, variant_option_values: null, subtitle: null, thumbnail: null,
  };
  if (!after.variant_id) return { ...none, title: after.title };
  const { data } = await container.resolve(ContainerRegistrationKeys.QUERY).graph({
    entity: "variant",
    fields: ["id", "title", "sku", "barcode", "thumbnail", "product.id", "product.title", "product.description", "product.subtitle", "product.handle", "product.thumbnail", "product.type.id", "product.type.value", "product.collection.title"],
    filters: { id: after.variant_id },
  });
  const v = data[0] as Record<string, any> | undefined;
  if (!v?.product) throw new PosError("bad_variant");
  return {
    ...none,
    title: v.product.title,
    subtitle: v.title ?? null,
    thumbnail: v.thumbnail ?? v.product.thumbnail ?? null,
    variant_id: v.id,
    product_id: v.product.id,
    product_title: v.product.title,
    product_description: v.product.description ?? null,
    product_subtitle: v.product.subtitle ?? null,
    product_type: v.product.type?.value ?? null,
    product_type_id: v.product.type?.id ?? null,
    product_collection: v.product.collection?.title ?? null,
    product_handle: v.product.handle ?? null,
    variant_sku: v.sku ?? null,
    variant_barcode: v.barcode ?? null,
    variant_title: v.title ?? null,
  };
}

/** The order's stored totals move by the difference; what was originally ordered stays. */
export function summaryAfter(totals: Record<string, unknown>, deltaCents: number): Record<string, unknown> {
  const out = { ...totals };
  for (const k of ["current_order_total", "accounting_total", "pending_difference"]) {
    if (out[k] === undefined || out[k] === null) continue;
    const next = (Math.round(Number(out[k]) * 100) + deltaCents) / 100;
    out[k] = next;
    if (out[`raw_${k}`] !== undefined) out[`raw_${k}`] = amount(next);
  }
  return out;
}

export async function correctSaleLines(container: MedusaContainer, sale: SaleRow, body: LinesBody, scope: StaffScope, meta: { why: LineCorrectionReason; note: string | null }) {
  const p = await plan(container, sale, body, scope);
  if (!p.changed.length) throw new PosError("nothing_to_change");
  if (meta.why === "cost_fix" && p.changed.some((c) => c.diff.priced || c.diff.details)) throw new PosError("bad_correction_reason");
  if (typeof body.expected_total_cents !== "number" || body.expected_total_cents !== p.next.total_cents) {
    throw new PosError("quote_changed", 409, { total_cents: p.next.total_cents });
  }
  // The lab works from the articles, not from their cost.
  if (p.stage === "in_lab" && p.changed.some((c) => c.diff.priced || c.diff.details) && body.ack_in_lab !== true) throw new PosError("in_lab_ack_required", 409);

  let approval: ApprovalRow | null = null;
  if (p.needsApproval) {
    approval = typeof body.approval_id === "string" ? await getApproval(container, body.approval_id) : null;
    assertApprovalFits(approval, p.store, p.approvalQuote!);
  }

  // Photos and catalog fields: before the transaction.
  const columns = new Map<string, Record<string, unknown>>();
  let framePhotoFailed = false;
  for (const c of p.changed) {
    const { line, after } = c;
    if (line.photo && line.kind !== "frame") {
      const stored = line.kind === "own_frame" ? await uploadPrivateImage(line.photo, "posframe") : await uploadStoreFramePhoto(container, line.photo);
      const slot = (after.metadata.own_frame ?? after.metadata.store_frame) as Record<string, unknown>;
      if (stored) slot[line.kind === "own_frame" ? "photo_key" : "photo_url"] = stored;
      else framePhotoFailed = true;
    }
    if (approval) after.metadata.approved_by = approval.decided_by;
    // A line that was not quoted again keeps its catalog fields; a typed frame may be renamed.
    columns.set(after.id, c.quote ? await variantColumns(container, after) : after.title !== c.before.title ? { title: after.title } : {});
  }
  const facts = (await factsOf(container, p.order, p.after)) as Array<Record<string, unknown>>;
  const ownKeys = p.after.flatMap((i) => {
    const k = (i.metadata.own_frame as Record<string, unknown> | null | undefined)?.photo_key;
    return i.metadata.kind === "own-frame" && typeof k === "string" ? [k] : [];
  });

  if (approval) await claimApproval(container, approval.id);
  const now = new Date();
  const id = generateEntityId("", "poscor");
  const snapshot = (lines: SoldLine[], money: SaleMoney) => JSON.stringify({ lines, totals: money });
  try {
    await pgOf(container).transaction(async (trx) => {
      const locked = (await trx("pos_sale").where({ id: sale.id }).whereNull("deleted_at").forUpdate().first("status", "total_cents", "paid_cents", "insurance_cents", "edited_at")) as Record<string, unknown> | undefined;
      if (!locked) throw new PosError("sale_not_found", 404);
      if (locked.status === "voided") throw new PosError("sale_voided", 409);
      // Someone collected, corrected or edited in between: nothing is written.
      const edited = locked.edited_at ? new Date(locked.edited_at as string).toISOString() : null;
      if (Number(locked.total_cents) !== p.money.total_cents || Number(locked.paid_cents) !== p.money.paid_cents || Number(locked.insurance_cents) !== p.money.insurance_cents || edited !== (sale.edited_at ?? null)) {
        throw new PosError("quote_changed", 409);
      }
      for (const c of p.changed) {
        await writeSaleLine(trx, {
          orderId: p.order.id,
          lineId: c.after.id,
          metadata: c.after.metadata,
          columns: columns.get(c.after.id),
          ...(c.quote ? { unitPrice: c.after.unit_price } : {}),
          now,
        });
      }
      const summaries = (await trx("order_summary").where({ order_id: p.order.id }).whereNull("deleted_at").orderBy("version", "desc").select("id", "totals")) as Array<{ id: string; totals: Record<string, unknown> }>;
      if (summaries[0] && p.repriced) await trx("order_summary").where({ id: summaries[0].id }).update({ totals: JSON.stringify(summaryAfter(summaries[0].totals ?? {}, p.next.total_cents - p.money.total_cents)), updated_at: now });
      await trx("pos_sale")
        .where({ id: sale.id })
        .update({
          // Money, prescription use and photos move only when a line was priced again or its frame's details changed.
          ...(p.repriced
            ? {
                list_cents: p.next.list_cents,
                discount_cents: p.next.discount_cents,
                total_cents: p.next.total_cents,
                warranty_cents: p.next.warranty_cents,
                balance_cents: p.next.balance_cents,
                ...(p.changed.some((c) => c.quote?.warranty_offered) ? { warranty_offered: true } : {}),
                ...(approval ? { discount_approval_id: approval.id } : {}),
                rx_pending: p.rxPending,
                rx_use: p.rxUse,
              }
            : {}),
          ...(p.changed.some((c) => c.diff.priced || c.diff.details) ? { own_frame_photo_keys: JSON.stringify(ownKeys) } : {}),
          edited_at: now,
          edited_by: scope.user_id,
          updated_at: now,
        });
      for (const [i, f] of facts.entries()) {
        if (!p.changed.some((c) => c.after.id === p.after[i].id)) continue;
        await trx("sale_fact").where({ order_id: p.order.id, line_item_id: p.after[i].id }).whereNull("deleted_at").update(factColumns(f));
      }
      await trx("pos_sale_correction").insert({
        id,
        sale_id: sale.id,
        order_id: p.order.id,
        actor_id: scope.user_id,
        reason: meta.why,
        note: meta.note,
        before: snapshot(p.order.items, p.money),
        after: snapshot(p.after, p.next),
        before_total_cents: p.money.total_cents,
        after_total_cents: p.next.total_cents,
        changes: JSON.stringify(p.changes),
        created_at: now,
        updated_at: now,
      });
    });
  } catch (e) {
    if (approval) await releaseApproval(container, approval.id);
    throw e;
  }

  // After the commit: best-effort, the correction is recorded.
  const warn = (what: string) => (e: unknown) => logOf(container).warn(`[pos] correction of ${sale.number}: ${what}: ${(e as Error).message}`);
  if (approval) await pgOf(container)("discount_approval").where({ id: approval.id }).update({ sale_id: sale.id }).catch(warn("approval not linked"));
  if (p.repriced) await stampOrder(container, p.order.id, {
    balance_due_cents: Math.max(0, p.next.balance_cents),
    credit_cents: Math.max(0, -p.next.balance_cents),
    rx_pending: p.rxPending,
    rx_use: p.rxUse === "full" ? null : p.rxUse,
  }).catch(warn("order not stamped"));
  if (p.repriced && p.lensLines && !sale.tray && !sale.delivered_at) {
    await takeTray(container, sale.establishment_id, sale.id)
      .then((n) => pgOf(container)("pos_sale").where({ id: sale.id }).update({ tray_number: n }))
      .catch(warn("no tray"));
  } else if (p.repriced && !p.lensLines && sale.tray) {
    await releaseTray(container, sale.id)
      .then(() => pgOf(container)("pos_sale").where({ id: sale.id }).update({ tray_number: null }))
      .catch(warn("tray not released"));
  }
  await projectOrder(container, p.order.id).catch(warn("facts not reprojected"));
  await recordAudit(container, {
    actorId: scope.user_id,
    action: "sale.lines_corrected",
    entity: "pos_sale",
    entityId: sale.id,
    establishmentId: sale.establishment_id,
    before: { total_cents: p.money.total_cents, balance_cents: p.money.balance_cents },
    after: { total_cents: p.next.total_cents, balance_cents: p.next.balance_cents, reason: meta.why, note: meta.note, changes: p.changes.map((c) => c.es), ...(p.stage !== "confirmed" ? { stage: p.stage } : {}) },
  });
  void syncOrderToSheet(container, p.order.id, "montura y lentes corregidos", undefined, { history: true });

  return {
    correction: { id, before_total: p.money.total_cents / 100, after_total: p.next.total_cents / 100, changes: p.changes },
    totals: totalsView(p.next),
    notices: noticesOf(p),
    // The sale recalculated by the books, for people who see costs.
    ...(seesCosts(scope) ? { figures: await figuresOf(container, sale, p.order, p.after) } : {}),
    ...(framePhotoFailed ? { frame_photo_failed: true } : {}),
  };
}
