/*
 * ── Guía en español (FD · 6-dic-2026) ──
 * Qué es: el libro mayor (ledger) y el estado financiero por entidad (tienda o web) y mes: ventas, impuesto, costo de lo vendido, comisiones,
 *   cargos de cobro, gastos y ganancia, para un rango, una selección de tiendas y una agrupación (mes, trimestre, año). Pestaña «Contabilidad
 *   por categorías» y base de los informes de Descuentos, Libro diario y Estado de cuenta.
 * Orden del módulo: comisiones y cargos de cobro (puros, reexportados por store-pnl.ts) → períodos → el libro (lee ventas, líneas, costos
 *   y reglas) → el estado (puro, en centavos; `statementDollars` divide una sola vez) → carga y documento final.
 * Reglas: la entidad «web» es la tienda en línea (WEB_ENTITY); un estado abarca como máximo MAX_STATEMENT_MONTHS meses (un pase del libro por
 *   mes); los centavos solo se pasan a dólares al final. Los % del dueño (Reserva para devoluciones…) se cuentan como variables en la
 *   cascada.
 * Quién lo usa: /admin/finance/statement, /discounts-voids, /reconcile, store-pnl.ts, store-accounts.ts, store-month-statement.ts, journal.ts,
 *   pnl-breakdown.ts. Prueba: tests/financial-statement.test.ts y las de conciliación.
 */
import type { MedusaContainer } from "@medusajs/framework/types";
import { ContainerRegistrationKeys } from "@medusajs/framework/utils";
import type { Knex } from "@mikro-orm/knex";
import { STORE_COST_MODULE } from "../modules/store-cost";
import type StoreCostModuleService from "../modules/store-cost/service";
import { localParts } from "./alerts";
import { commissionResolverOf } from "./commission-pct";
import { computeCostSheet, conceptKey, type CostType, frameCostCounts, isPaymentFeeRule, lineGroup, lineKind, listCostRules, rulesInStore, type CostOrderLike, type CostRule } from "./costing";
import { listEstablishments, type EstablishmentRow } from "./establishments";
import { pickOnlineStore } from "./online-store";
import { loadProductMetadata } from "./frame-specs";
import { parseLensFinish } from "./lens-finish";
import { listSellers } from "./sellers";
import { profilesByUser } from "./staff-profile-data";
import { isEnabled, loadCostToggles, loadDefaultCommissionPct, type CostToggleRow } from "./store-cost-toggle";
import { STORE_FRAME_COST_SQL } from "./store-frame-cost";
import { taxableNetCents } from "./frame-warranty";
import { allocateShared, breakEvenCents, monthlyCharge, taxCategoryOf, TAX_CATEGORIES, type CostItemLike, type PnlInput, type TaxCategory } from "./store-costs";
import { tenant } from "./tenant";
import { perSaleFor, perSaleVerdict, PER_SALE_KEY_PREFIX } from "./store-per-sale";
import { addParts, cascadeCents, emptyParts, orderParts, percentRulesOf, sumParts, waterfallDollars, type Waterfall, type WaterfallParts } from "./finance-waterfall";
import { loadCostOverrides } from "./finance-waterfall-data";

/**
 * THE LEDGER every money screen of a month reads, and the FINANCIAL STATEMENT
 * (estado de resultados) built on it.
 *
 *  - `ledgerOf` (pure) turns one or more months of sold lines, payments, cost
 *    rules and cost items into cents per month and per ENTITY: each store
 *    (till sales, `channel = 'pos'`) and «web» (online orders). lib/store-pnl.ts
 *    builds the store result from THIS function (it used to hold the same code),
 *    so the result of a store and its column in the statement are the same
 *    numbers by construction, not by coincidence.
 *  - `statementOf` (pure) arranges a ledger as a US small-business income
 *    statement: revenue by channel, cost of goods, gross profit, operating
 *    expenses by IRS category (Schedule C Part II / Form 1120-S lines), card
 *    processing fees, seller commissions, operating and net income, with sales
 *    tax collected shown apart as a LIABILITY (never revenue).
 *  - `loadLedger` is the one loader (I/O).
 *
 * Every figure is integer cents until the route divides once.
 *
 * Conventions (docs/CONTABILIDAD.md §5 and §8):
 *  - periods are WHOLE local calendar months; a statement of a quarter or a
 *    year is the sum of its months (the validity of a cost is read by month);
 *  - cost of goods = the owner's cost rules, "material" lines only (frame,
 *    lens, treatments and the per-order fixed costs: lab, packaging), the same
 *    as Ejecutivo; plus the cost items the owner filed as cost_of_goods
 *    (remakes, lab bills) — those are in the store result's fixed/variable
 *    lines, here in COGS, and net income is the same either way;
 *  - payment fees: till sales = the fee recorded with each payment in the
 *    local month, voided sales out (`sumFeesByStore`); web = the gateway's %
 *    of what the customer paid + its fixed fee per order (Ejecutivo's rule);
 *  - commissions: per line, % of the line's NET (`commissionsOf`), with the
 *    precedence of lib/commission-pct.ts (profile, seller record, default);
 *  - store costs: fixed/variable items of the store, its share of the shared
 *    ones (`allocateShared`, weights from EVERY active store) and the per-sale
 *    items × the store's sales. Inactive items are out. The web carries no
 *    store costs (they are the shops' rent and payroll).
 *  - `order_percent` distribution rules (renta 5 %, marketing 3 %…) are budget
 *    shares of the cost sheet, not incurred costs: the real rent is a cost
 *    item. They are in neither the result nor the statement.
 */

const pgOf = (c: MedusaContainer) => c.resolve<Knex>(ContainerRegistrationKeys.PG_CONNECTION);

/** The pseudo entity of online orders. */
export const WEB_ENTITY = "web";

// ── Payment fees and commissions (pure; re-exported by store-pnl.ts) ─────────

/** A recorded payment as the fee total reads it. */
export interface FeeRowLike {
  establishment_id: string | null;
  fee_cents: number | string | null;
  created_at: string | Date;
  /** Status of the sale the payment belongs to: a voided sale's fee is not a cost of the month. */
  sale_status?: string | null;
}

/**
 * Payment fees of a month, by store, in cents. Pure.
 *
 * Two rules, and both matter:
 *  - the month is the LOCAL calendar month of the payment (the SQL window is
 *    wider on purpose, so a payment at 23:00 of the last day is not lost);
 *  - a VOIDED sale's fees are left out. Its sales are already out (sale_fact
 *    keeps the rows marked `voided` and every report filters them), so
 *    charging the fee would book a cost against revenue that was reversed —
 *    lib/sales-insights.ts leaves them out too, and the two screens have to
 *    answer the same number.
 */
export function sumFeesByStore(pays: readonly FeeRowLike[], month: string, tz: string): Map<string, number> {
  const out = new Map<string, number>();
  for (const p of pays) {
    if (p.sale_status === "voided") continue;
    if (!localParts(new Date(p.created_at as string), tz).date.startsWith(month)) continue;
    const store = String(p.establishment_id ?? "");
    if (!store) continue;
    out.set(store, (out.get(store) ?? 0) + Math.round(Number(p.fee_cents ?? 0) || 0));
  }
  return out;
}

/** A sold line as the commission split reads it (cents). */
export interface CommissionFactLike {
  establishment_id: string | null;
  seller_id: string | null;
  seller_code: string | null;
  net: number;
}

export interface SellerCommission {
  seller_id: string | null;
  seller_code: string | null;
  net_sales: number;
  pct: number | null;
  commission: number;
}

/**
 * Seller commissions from the net of each line. Pure.
 *
 * `pctOf` is the SAME precedence lib/sales-insights.ts uses
 * (lib/commission-pct.ts: profile, seller record, default), so a referral-only
 * seller with no panel user still earns in the store result, instead of
 * earning in Ejecutivo and nowhere else. The base is the NET (total − sales
 * tax), never the gross; rounded per line. `byStore` is in CENTS; each
 * seller's `net_sales` and `commission` are in DOLLARS (cents ÷ 100 once).
 */
export function commissionsOf(
  facts: readonly CommissionFactLike[],
  pctOf: (f: CommissionFactLike) => number | null
): { sellers: SellerCommission[]; byStore: Map<string, number> } {
  type Group = { seller_id: string | null; seller_code: string | null; net: number; commission: number };
  const groups = new Map<string, Group>();
  const byStore = new Map<string, number>();
  for (const f of facts) {
    // A seller is the panel user who sold; a web referral has only a code.
    const key = f.seller_id ?? (f.seller_code ? `code:${f.seller_code}` : "-");
    const group = groups.get(key) ?? { seller_id: f.seller_id ?? null, seller_code: f.seller_code ?? null, net: 0, commission: 0 };
    const pct = key === "-" ? null : pctOf(f);
    const commission = pct ? Math.round((f.net * pct) / 100) : 0;
    group.net += f.net;
    group.commission += commission;
    groups.set(key, group);
    if (commission) {
      const store = String(f.establishment_id ?? "");
      if (store) byStore.set(store, (byStore.get(store) ?? 0) + commission);
    }
  }
  const sellers = [...groups.entries()].map(([key, g]) => ({
    seller_id: g.seller_id,
    seller_code: g.seller_code,
    net_sales: g.net / 100,
    pct: key === "-" ? null : pctOf({ establishment_id: null, seller_id: g.seller_id, seller_code: g.seller_code, net: 0 }),
    commission: g.commission / 100,
  }));
  return { sellers, byStore };
}

// ── Periods ─────────────────────────────────────────────────────────────────

export const STATEMENT_GROUPS = ["month", "quarter", "year"] as const;
export type StatementGroup = (typeof STATEMENT_GROUPS)[number];
/** Longest statement, in months (each month is one pass of the ledger). */
export const MAX_STATEMENT_MONTHS = 36;

const mIndex = (ym: string) => Number(ym.slice(0, 4)) * 12 + Number(ym.slice(5, 7)) - 1;
const ymOf = (i: number) => `${Math.floor(i / 12)}-${String((i % 12) + 1).padStart(2, "0")}`;

/** Every month YYYY-MM from the month of `from` to the month of `to`, inclusive. Pure. */
export function monthsBetween(from: string, to: string): string[] {
  const a = mIndex(from.slice(0, 7));
  const b = mIndex(to.slice(0, 7));
  const out: string[] = [];
  for (let i = Math.min(a, b); i <= Math.max(a, b); i++) out.push(ymOf(i));
  return out;
}

/** The period a month belongs to: "2026-11", "2026-Q4" or "2026". Pure. */
export function periodKeyOf(month: string, group: StatementGroup): string {
  if (group === "year") return month.slice(0, 4);
  if (group === "quarter") return `${month.slice(0, 4)}-Q${Math.floor((Number(month.slice(5, 7)) - 1) / 3) + 1}`;
  return month.slice(0, 7);
}

/** Last day (YYYY-MM-DD) of a month. Pure. */
export function lastDayOf(month: string): string {
  const [y, m] = month.split("-").map(Number);
  return `${month}-${String(new Date(Date.UTC(y, m, 0)).getUTCDate()).padStart(2, "0")}`;
}

// ── The ledger ───────────────────────────────────────────────────────────────

export interface CogsCents {
  frames: number;
  lenses: number;
  treatments: number;
  /** order_fixed rules: lab mounting, packaging… charged once per sale. */
  per_order: number;
  /**
   * T19: the store's «por venta» items (estuche, líquido limpiador, bolsa), charged SALE BY SALE where the sale carries
   * them (lib/store-per-sale.ts). Cost of goods, no longer a variable expense of the month.
   */
  per_sale: number;
  /** Σ of the five above: the material cost (Ejecutivo `cost`, store result `cogs`). */
  total: number;
}

export interface CostCharge {
  item_id: string;
  /** Where the store result puts it: fixed / variable («variables a mano») / shared. Per-sale items are always variable. */
  bucket: "fixed" | "variable" | "shared";
  tax_category: TaxCategory;
  per_sale: boolean;
  cents: number;
}

export interface EntityMonth {
  entity: string;
  channel: "pos" | "web";
  /** Σ (total − tax) of the active lines. */
  net_sales: number;
  /**
   * The part of `net_sales` sold on the web. The «web» entity is all web; a
   * store only carries some when it is THE online store (lib/online-store.ts),
   * whose sales are the web's orders. Absent = by `channel` (all or nothing).
   */
  web_net_sales?: number;
  /**
   * The part of `net_sales` that carried sales tax (lines with tax > 0): the
   * taxable sales of the sales-tax return. The rest is exempt (prescription
   * lenses, a frame sold with them). Absent = none recorded.
   */
  taxable_net_sales?: number;
  /**
   * F24 · Σ of the frame warranties sold (cents, without tax; lib/frame-warranty.ts), the part of `net_sales` / `gross_sales` that is warranty
   * (a sale of the month of the sale, like the rest; its cost is 0). Absent = none.
   */
  warranty_sales?: number;
  /**
   * What the web's customers paid for DELIVERY (the order's shipping lines):
   * income of its own, next to the sales — it is a price the owner sells the
   * delivery at (lib/shipping-rates.ts), not a pass-through. What the carrier
   * charges him is a cost item of the online store. Absent = none.
   */
  shipping_income?: number;
  /** Σ tax: collected for the state, a liability. */
  sales_tax: number;
  /** Σ total (what customers were charged, tax included). */
  gross_sales: number;
  /** Distinct sales (orders). */
  sales_count: number;
  cogs: CogsCents;
  payment_fees: number;
  commissions: number;
  costs: CostCharge[];
  /**
   * The cost of goods by concept (lib/costing.ts `conceptKey`: a frame model or
   * brand, a lens design, a material, a treatment, each per-sale rule such as
   * «Laboratorio»), in cents. Σ of a `line` = that `cogs` field, to the cent
   * (same rounding). Read by the accounting report by category
   * (lib/category-report.ts); nothing else needs it. Absent = nothing sold.
   */
  cogs_lines?: Record<string, { label: string; line: keyof Omit<CogsCents, "total">; cents: number; /** T21: Σ quantity of the sheet lines and sales (orders) that carried the concept. Additive: nothing else reads them. */ qty?: number; orders?: number }>;
  /** T21: material lines of the month whose cost is still «sin definir» (a rule matched with amount 0). Counted, not charged. */
  undefined_lines?: number;
  /** T21: each sale's part on the accounts, by order id (only with `collectOrders`). */
  orders?: Record<string, OrderAcct>;
  /**
   * T18: the single account of the entity-month (lib/finance-waterfall.ts): cost of goods WITH the owner's manual
   * material costs, the fee of each sale by ITS formula (the fees recorded with its payments, whatever month they
   * were paid in), the percentage rules and the seller commission. `payment_fees` above (by payment date) is kept
   * as it was and is OBSOLETE for the cascade. Manual items / fixed costs are added where it is read (`waterfallOfEntity`).
   */
  wf?: WaterfallParts;
  /** T19: what each per-sale item charged this entity this month (cents by cost item id), for «Reglas y comisiones». */
  per_sale_items?: Record<string, number>;
}

/** T21: what ONE sale put on each account of the plan (only collected with `LedgerInput.collectOrders`). Cents. */
export interface OrderAcct {
  sale_id: string | null;
  date: string;
  net: number;
  /** Cost of goods by type (computed, before any manual replacement) and the manual adjustment (typed cost − computed). */
  cogs_types: Partial<Record<CostType, number>>;
  cogs_adjust: number;
  seller_commission: number;
  payment_fee: number;
  percent_rules: Array<{ key: string; label: string; cents: number }>;
  /**
   * F21 · what the breakdown's sales list needs (additive; absent in ledgers built before F21): the order as it was charged — goods with tax
   * (`gross`), the delivery on top (`shipping`), tax, the cascade's cost of goods of the sale (manual cost and per-sale items in), who sold it
   * (code only: no customer, no prescription data) and where it was booked.
   */
  order_id?: string;
  entity?: string;
  channel?: "pos" | "web";
  gross?: number;
  shipping?: number;
  tax?: number;
  cogs?: number;
  seller_code?: string | null;
  /** F24 · the frame warranty inside this sale's `gross` and `net` (cents, without tax); 0 / absent = none. */
  warranty?: number;
}

export interface LedgerMonth {
  month: string;
  entities: Map<string, EntityMonth>;
  sellers: SellerCommission[];
}

/** A sold line of sale_fact as the ledger reads it (cents). */
export interface LedgerFact {
  order_id: string;
  channel: string;
  establishment_id: string | null;
  seller_id: string | null;
  seller_code: string | null;
  product_id: string | null;
  sku: string | null;
  qty: number;
  total_cents: number;
  tax_cents: number;
  lens_design: string | null;
  lens_material: string | null;
  lens_photo: string | null;
  lens_ar: string | null;
  lens_finish: string | null;
  sold_date_local: string;
  /** Lab surcharge of the line for a high power (lib/lab-surcharge.ts), cents; part of the lenses' cost. */
  lab_surcharge_cents?: number;
  /** The till sale the line belongs to (its recorded payment fees are charged to it). */
  sale_id?: string | null;
  /** A store frame off the catalog: what the shop paid for it, cents (T09, lib/store-frame-cost.ts); null/absent = not defined. */
  store_frame_cost_cents?: number | null;
  /** sale_fact.category: `own_frame` = the patient brought the frame (cost 0, defined — T11). */
  category?: string | null;
  /** F24 · the frame warranty inside `total_cents` (cents, no tax) and the tax it carries inside `tax_cents` (lib/frame-warranty.ts). */
  warranty_cents?: number;
  warranty_tax_cents?: number;
  /** F25 · the warranty money with no tax on a line whose other warranty has it. */
  warranty_untaxed_cents?: number;
}

export interface LedgerItem extends CostItemLike {
  id: string;
}

export interface LedgerInput {
  months: string[];
  facts: readonly LedgerFact[];
  pays: readonly FeeRowLike[];
  rules: CostRule[];
  /**
   * The stores' «Se cobra» switches (lib/store-cost-toggle.ts): a rule a store
   * switched off is not part of ITS sales' cost (lib/costing.ts rulesInStore).
   * Absent = every rule everywhere.
   */
  toggles?: readonly CostToggleRow[];
  items: readonly LedgerItem[];
  /** brand slug (or collection slug) of each product id. */
  brandOf: (productId: string | null) => string | null;
  pctOf: (f: CommissionFactLike) => number | null;
  /** Stores in view (ids). */
  storeIds: string[];
  /** Every ACTIVE store: the weights of a shared cost split among them. */
  activeStoreIds: string[];
  /**
   * Net till sales by month and store of EVERY active store (the weights of a
   * cost shared "by sales"). Optional: when absent, the stores in view are
   * used — correct only when the view is the whole chain.
   */
  netByMonthStore?: Map<string, Map<string, number>>;
  tz: string;
  /** T18: Σ fee_cents of the payments of each till sale, by sale id (whatever month they were paid in). Absent = none. */
  feeBySale?: ReadonlyMap<string, number>;
  /** T18: the owner's manual material cost of an order, cents by order id: replaces the computed cost in the cascade. */
  overrides?: ReadonlyMap<string, number>;
  /** Delivery charged on each web order, in cents, by order id (lib/shipping-rates.ts). Absent = none. */
  shippingByOrder?: ReadonlyMap<string, number>;
  /** T21: keep each sale's part on every account (`EntityMonth.orders`), for the account detail. Off by default: it costs memory. */
  collectOrders?: boolean;
  /** Include the online orders as the «web» entity (ignored with `onlineStoreId`). */
  web: boolean;
  /**
   * THE online store (lib/online-store.ts). When set, a web order is a sale of
   * THAT store: it is booked on its entity (when the store is in view), next
   * to the store's own costs, and no separate «web» entity exists.
   */
  onlineStoreId?: string | null;
}

const emptyCogs = (): CogsCents => ({ frames: 0, lenses: 0, treatments: 0, per_order: 0, per_sale: 0, total: 0 });

/** The family of a `cogs_lines` concept (same families as the order sheet's `cogsByType`, lib/costing.ts costTypeOf). */
export function cogsTypeOfConcept(key: string, line: string): CostType {
  if (key === "lab_surcharge") return "lab";
  if (line === "per_sale" || key.startsWith("store_per_sale:")) return "per_sale";
  if (line === "frames") return "frame";
  if (line === "treatments") return key.startsWith("lens_photo") ? "photo" : "ar";
  if (line === "per_order") return key.startsWith("order_fixed:lab") ? "lab" : "other";
  if (line === "lenses") return "lens";
  return "other";
}

/** Which COGS line a material line of a cost sheet is. */
function cogsLineOf(kind: string): keyof Omit<CogsCents, "total"> {
  if (kind === "frame_brand" || kind === "frame_sku") return "frames";
  if (kind === "lens_photo" || kind === "lens_ar") return "treatments";
  if (kind === "order_fixed") return "per_order";
  return "lenses";
}

/**
 * Cents per month and entity. Pure — the same arithmetic the store result had
 * inline before 7-nov-2026 (one cost sheet per sale, material lines only;
 * fees by local month without voided sales; commission per line; store
 * costs by validity, frequency, sharing and per sale), plus the web.
 *
 * The web is its own entity («web», no store costs) unless the owner runs it
 * as a store (`onlineStoreId`): then its orders are that store's sales — the
 * gateway fee stays the web's formula, the frame's cost is that store's, and
 * the store's fixed, per-sale and shared costs apply to it like to any store.
 */
export function ledgerOf(input: LedgerInput): LedgerMonth[] {
  const { months, rules } = input;
  const ids = new Set(input.storeIds);
  const active = rules.filter((r) => r.active);
  const gatewayPct = active.filter(isPaymentFeeRule).reduce((s, r) => s + r.amount, 0);
  const gatewayFixed = active.filter((r) => r.kind === "payment_fixed").reduce((s, r) => s + Math.round(r.amount * 100), 0);

  // Each store's rules, once: the ones it has not switched off.
  const byStore = new Map<string, CostRule[]>();
  const rulesOf = (storeId: string | null): CostRule[] => {
    if (!storeId || !input.toggles?.length) return rules;
    let r = byStore.get(storeId);
    if (!r) byStore.set(storeId, (r = rulesInStore(rules, storeId, input.toggles)));
    return r;
  };

  const out: LedgerMonth[] = [];
  for (const month of months) {
    const entities = new Map<string, EntityMonth>();
    const entityOf = (id: string, channel: "pos" | "web"): EntityMonth => {
      let e = entities.get(id);
      if (!e) {
        e = { entity: id, channel, net_sales: 0, sales_tax: 0, gross_sales: 0, sales_count: 0, cogs: emptyCogs(), payment_fees: 0, commissions: 0, costs: [] };
        entities.set(id, e);
      }
      return e;
    };
    for (const id of input.storeIds) entityOf(id, "pos");
    const online = input.onlineStoreId || null;
    if (input.web && !online) entityOf(WEB_ENTITY, "web");

    // A web order counts when its entity is in view: the online store, or «web».
    const webIn = online ? ids.has(online) : input.web;
    const lines = input.facts.filter((f) => f.sold_date_local.startsWith(month) && (f.channel === "web" ? webIn : ids.has(String(f.establishment_id ?? ""))));
    const keyOf = (f: LedgerFact) => (f.channel === "web" ? online ?? WEB_ENTITY : String(f.establishment_id));

    // Sales, tax and cost of goods: one sheet per sale.
    const byOrder = new Map<string, LedgerFact[]>();
    for (const f of lines) {
      const group = byOrder.get(f.order_id);
      if (group) group.push(f);
      else byOrder.set(f.order_id, [f]);
    }
    const commissionFacts: CommissionFactLike[] = [];
    for (const group of byOrder.values()) {
      const first = group[0];
      const ent = entityOf(keyOf(first), first.channel === "web" && !online ? "web" : "pos");
      const order: CostOrderLike = {
        // The store that sold it: a frame's cost is that store's own when it
        // holds one, the chain's otherwise (lib/frame-cost.ts). A web order has
        // none — unless the web is run as a store, and then it is that store's.
        establishment_id: first.channel === "web" ? online : String(first.establishment_id ?? "") || null,
        total: group.reduce((s, l) => s + l.total_cents, 0) / 100,
        tax_total: group.reduce((s, l) => s + l.tax_cents, 0) / 100,
        paid: true,
        items: group.map((l) => ({
          quantity: l.qty,
          sku: l.sku,
          brand_slug: input.brandOf(l.product_id),
          store_frame_cost_cents: l.store_frame_cost_cents ?? null,
          own_frame: l.category === "own_frame",
          lens: l.lens_design ? { design_code: l.lens_design, material_code: l.lens_material, photo_code: l.lens_photo, ar_code: l.lens_ar, finish: parseLensFinish(l.lens_finish) } : null,
        })),
      };
      // T19: a store where the frame is not the shop's cost (the clinic supplies it) counts no frame line.
      const sheet = computeCostSheet({ ...order, frame_cost_off: !frameCostCounts(order.establishment_id ?? null, input.toggles ?? []) }, rulesOf(order.establishment_id ?? null), null, null, null);
      const frameLeft = (sheet.frames_skipped ?? []).filter((x) => x.key !== "frame:own-frame");
      // T19: the store's per-sale items this sale carries — its store (the online store's for a web order), its month, and only
      // when it includes a frame the store sells. Cost of goods of THIS sale, on top of the computed or manual material cost.
      const ps = perSaleFor(input.items, ent.channel === "pos" ? ent.entity : null, month, perSaleVerdict(group.map((l) => l.category)), input.toggles ?? []);
      let orderCogs = 0;
      const orderTypes: Partial<Record<CostType, number>> = {};
      const addType = (type: CostType, cents: number) => { orderTypes[type] = (orderTypes[type] ?? 0) + cents; };
      const seenConcepts = new Set<string>();
      for (const l of sheet.lines) {
        if (lineGroup(l) !== "material") continue;
        const cents = Math.round(Number(l.subtotal) * 100);
        const cogsLine = cogsLineOf(lineKind(l));
        orderCogs += cents;
        addType(cogsTypeOfConcept(conceptKey(l), cogsLine), cents);
        ent.cogs[cogsLine] += cents;
        ent.cogs.total += cents;
        if (cents) {
          const lines = (ent.cogs_lines ??= {});
          const key = conceptKey(l);
          const row = (lines[key] ??= { label: String(l.label ?? key), line: cogsLine, cents: 0 });
          row.cents += cents;
          row.qty = (row.qty ?? 0) + (Number(l.qty) || 0);
          if (!seenConcepts.has(key)) { seenConcepts.add(key); row.orders = (row.orders ?? 0) + 1; }
        }
        if (l.undefined_cost) ent.undefined_lines = (ent.undefined_lines ?? 0) + 1;
      }
      // High-power lab surcharges of the order's lens jobs (lib/lab-surcharge.ts): lenses' cost.
      const surcharge = group.reduce((a, l) => a + (Number(l.lab_surcharge_cents) || 0), 0);
      orderCogs += surcharge;
      if (surcharge) addType("lab", surcharge);
      if (ps.total) addType("per_sale", ps.total);
      if (surcharge) {
        ent.cogs.lenses += surcharge;
        ent.cogs.total += surcharge;
        const lines = (ent.cogs_lines ??= {});
        const row = (lines["lab_surcharge"] ??= { label: "Recargo de laboratorio (graduación alta)", line: "lenses", cents: 0 });
        row.cents += surcharge;
        row.qty = (row.qty ?? 0) + 1;
        row.orders = (row.orders ?? 0) + 1;
      }
      if (ps.total) {
        ent.cogs.per_sale += ps.total;
        ent.cogs.total += ps.total;
        const lines = (ent.cogs_lines ??= {});
        const items = (ent.per_sale_items ??= {});
        for (const a of ps.applied) {
          const row = (lines[`${PER_SALE_KEY_PREFIX}${a.item_id}`] ??= { label: a.label, line: "per_sale", cents: 0 });
          row.cents += a.cents;
          row.qty = (row.qty ?? 0) + 1;
          row.orders = (row.orders ?? 0) + 1;
          items[a.item_id] = (items[a.item_id] ?? 0) + a.cents;
        }
      }
      const gross = group.reduce((s, l) => s + l.total_cents, 0);
      ent.gross_sales += gross;
      ent.sales_tax += group.reduce((s, l) => s + l.tax_cents, 0);
      const net = group.reduce((s, l) => s + (l.total_cents - l.tax_cents), 0);
      ent.net_sales += net;
      if (first.channel === "web") ent.web_net_sales = (ent.web_net_sales ?? 0) + net;
      // F24: a warranty that carries no tax of its own is not a taxable sale, even when the frame next to it is (lib/frame-warranty.ts taxableNetCents).
      ent.taxable_net_sales = (ent.taxable_net_sales ?? 0) + group.reduce((s, l) => s + taxableNetCents(l), 0);
      const warrantyCents = group.reduce((s, l) => s + (Number(l.warranty_cents) || 0), 0);
      if (warrantyCents) ent.warranty_sales = (ent.warranty_sales ?? 0) + warrantyCents;
      ent.sales_count += 1;
      // The delivery the customer paid for: income, and part of what the gateway charged its fee on.
      const shipping = first.channel === "web" ? Math.max(0, Math.round(input.shippingByOrder?.get(first.order_id) ?? 0)) : 0;
      if (shipping) ent.shipping_income = (ent.shipping_income ?? 0) + shipping;
      // A web order's fee is the gateway's: % of what the customer paid + fixed.
      if (first.channel === "web") ent.payment_fees += Math.round(((gross + shipping) * gatewayPct) / 100) + gatewayFixed;
      // T18: the order in the single account's terms.
      const storeForRules = order.establishment_id ?? null;
      const parts = orderParts(
          {
            channel: first.channel,
            lines: group.map((l) => ({ total_cents: l.total_cents, tax_cents: l.tax_cents, seller_id: l.seller_id, seller_code: l.seller_code })),
            shipping_cents: shipping,
            recorded_fee_cents: first.sale_id ? input.feeBySale?.get(first.sale_id) ?? 0 : 0,
            // The owner's manual material cost replaces the computed one; the per-sale items are on top of either.
            cogs_cents: (input.overrides?.get(first.order_id) ?? orderCogs) + ps.total,
            per_sale_cents: ps.total,
            per_sale_skip: ps.skip,
            frame_skipped_cents: Math.round(frameLeft.reduce((a, x) => a + x.subtotal, 0) * 100),
            frame_skipped_sale: frameLeft.length > 0,
          },
          {
            pctOf: (l) => input.pctOf({ establishment_id: null, seller_id: l.seller_id, seller_code: l.seller_code, net: 0 }),
            gateway: { pct: gatewayPct, fixed: gatewayFixed },
            percentRules: percentRulesOf(rules, storeForRules, input.toggles ?? []),
          }
        );
      ent.wf = addParts(ent.wf ?? emptyParts(), parts);
      if (input.collectOrders) {
        (ent.orders ??= {})[first.order_id] = {
          sale_id: first.sale_id ?? null,
          date: first.sold_date_local,
          net,
          cogs_types: orderTypes,
          cogs_adjust: parts.cogs - (orderCogs + ps.total),
          seller_commission: parts.seller_commission,
          payment_fee: parts.payment_fee,
          percent_rules: parts.percent_rules.map((r) => ({ key: r.key, label: r.label, cents: r.cents })),
          order_id: first.order_id,
          entity: ent.entity,
          channel: first.channel === "web" ? "web" : "pos",
          gross,
          shipping,
          tax: parts.tax,
          cogs: parts.cogs,
          seller_code: group.find((l) => l.seller_code)?.seller_code ?? null,
          warranty: warrantyCents,
        };
      }
      for (const l of group) commissionFacts.push({ establishment_id: keyOf(l), seller_id: l.seller_id, seller_code: l.seller_code, net: l.total_cents - l.tax_cents });
    }

    // Till payment fees of the month (local day), voided sales out.
    for (const [store, fee] of sumFeesByStore(input.pays, month, input.tz)) {
      if (ids.has(store)) entityOf(store, "pos").payment_fees += fee;
    }

    const { sellers, byStore } = commissionsOf(commissionFacts, input.pctOf);
    for (const [store, c] of byStore) {
      const e = entities.get(store);
      if (e) e.commissions += c;
    }

    // Store costs.
    const ownNet = new Map<string, number>();
    for (const [id, e] of entities) if (e.channel === "pos") ownNet.set(id, e.net_sales);
    const weights = input.netByMonthStore?.get(month) ?? ownNet;
    for (const it of input.items) {
      const tax_category = taxCategoryOf(it);
      // «Se cobra en cada venta» (T19): charged SALE BY SALE above, as cost of goods (never again here as a variable expense).
      if (it.per_sale) continue;
      const charge = monthlyCharge(it, month);
      if (!charge) continue;
      // «Se cobra» of the item in the store (ref_kind cost): a store that switched it off does not carry it.
      const carries = (store: string) => isEnabled(it.id, store, (input.toggles ?? []) as CostToggleRow[], "cost");
      if (it.establishment_id) {
        const e = entities.get(it.establishment_id);
        if (!e || e.channel !== "pos" || !carries(it.establishment_id)) continue;
        e.costs.push({ item_id: it.id, bucket: it.kind === "fixed" ? "fixed" : "variable", tax_category, per_sale: false, cents: charge });
      } else {
        // Shared among EVERY active store (not only those in view), so a filtered view shows the same share.
        for (const [store, part] of allocateShared(charge, it.allocation, input.activeStoreIds.filter(carries), weights)) {
          const e = entities.get(store);
          if (e && e.channel === "pos" && part) e.costs.push({ item_id: it.id, bucket: "shared", tax_category, per_sale: false, cents: part });
        }
      }
    }
    out.push({ month, entities, sellers });
  }
  return out;
}

/** The owner's percentage rules (Reserva para devoluciones…) of some entity months, in cents: a variable expense of the cascade (line 6). */
export function percentRulesCents(parts: ReadonlyArray<Pick<EntityMonth, "wf">>): number {
  return parts.reduce((s, e) => s + (e.wf?.percent_rules ?? []).reduce((a, r) => a + r.cents, 0), 0);
}

/**
 * The cascade parts of an entity-month. A ledger entity always carries them (`wf`, set sale by sale); one built by hand with
 * sales but no `wf` (older fixtures, a caller that adds figures itself) is read from its own figures, so it still has an
 * account. An entity with no sales and no `wf` has none: its date-based payment fees are not part of the cascade.
 */
export function partsOf(e: Pick<EntityMonth, "wf" | "gross_sales" | "sales_tax" | "net_sales" | "sales_count" | "shipping_income" | "cogs" | "commissions" | "payment_fees">): WaterfallParts {
  if (e.wf) return e.wf;
  if (!(e.net_sales || e.gross_sales || e.sales_count || e.shipping_income)) return emptyParts();
  return { ...emptyParts(), gross: e.gross_sales + (e.shipping_income ?? 0), tax: e.sales_tax, cogs: e.cogs.total, seller_commission: e.commissions, payment_fee: e.payment_fees, per_sale: e.cogs.per_sale };
}

/** The parts of some entity-months with the month's manual variable items and the fixed costs (shared share included) on them: THE input of the cascade. Cents. */
export function accountPartsOf(parts: readonly EntityMonth[]): WaterfallParts {
  const sum = sumParts(parts.map(partsOf));
  const manual = parts.reduce((s, e) => s + bucketSum(e, "variable"), 0);
  const fixed = parts.reduce((s, e) => s + bucketSum(e, "fixed") + bucketSum(e, "shared"), 0);
  return { ...sum, manual, fixed };
}

/**
 * T18: the single account of one or more entity-months, in dollars: the orders' cascade (lib/finance-waterfall.ts)
 * plus the month's manual variable items and the fixed costs (shared share included).
 */
export function entityWaterfall(parts: readonly EntityMonth[]): Waterfall {
  return waterfallDollars(accountPartsOf(parts), { manualIncluded: true, source: "sale_fact" });
}

/**
 * F21 · the input of `computePnl` (Resultado por tienda, the Reglas strip, the breakdown) read FROM THE CASCADE of the entity-months,
 * so that the P&L object, the cascade and the statement cannot say different things. Cents.
 *   net_sales      goods net of tax (the cascade's net line less the delivery charged)
 *   payment_fees   the fee of each SALE by its own formula (not by the month the payment was taken)
 *   cogs           materials with the owner's manual material cost of the order
 */
export function pnlInputOf(parts: readonly EntityMonth[]): PnlInput {
  const k = cascadeCents(accountPartsOf(parts));
  const shipping = parts.reduce((s, e) => s + (e.shipping_income ?? 0), 0);
  return {
    net_sales: k.net - shipping,
    shipping_income: shipping,
    cogs: k.cogs,
    payment_fees: k.payment_fee,
    commissions: k.seller_commission,
    variable_manual: k.manual,
    fixed: parts.reduce((s, e) => s + bucketSum(e, "fixed"), 0),
    shared: parts.reduce((s, e) => s + bucketSum(e, "shared"), 0),
    percent_rules: k.rules_total,
  };
}

const emptyEntity = (entity: string): EntityMonth => ({
  entity, channel: "pos", net_sales: 0, sales_tax: 0, gross_sales: 0, sales_count: 0,
  cogs: { frames: 0, lenses: 0, treatments: 0, per_order: 0, per_sale: 0, total: 0 }, payment_fees: 0, commissions: 0, costs: [],
});

/** Several entity-months (stores and/or months) as one. Pure; cents. A shared item's shares are added up under its id. */
export function sumEntities(list: readonly (EntityMonth | undefined | null)[], entity = "sum"): EntityMonth {
  const out = emptyEntity(entity);
  let wf = emptyParts();
  let hasWf = false;
  for (const e of list) {
    if (!e) continue;
    out.net_sales += e.net_sales;
    out.web_net_sales = (out.web_net_sales ?? 0) + (e.web_net_sales ?? (e.channel === "web" ? e.net_sales : 0));
    out.taxable_net_sales = (out.taxable_net_sales ?? 0) + (e.taxable_net_sales ?? 0);
    if (e.warranty_sales) out.warranty_sales = (out.warranty_sales ?? 0) + e.warranty_sales;
    out.shipping_income = (out.shipping_income ?? 0) + (e.shipping_income ?? 0);
    out.sales_tax += e.sales_tax;
    out.gross_sales += e.gross_sales;
    out.sales_count += e.sales_count;
    for (const k of ["frames", "lenses", "treatments", "per_order", "per_sale", "total"] as const) out.cogs[k] += e.cogs[k] ?? 0;
    out.payment_fees += e.payment_fees;
    out.commissions += e.commissions;
    out.costs.push(...e.costs);
    out.undefined_lines = (out.undefined_lines ?? 0) + (e.undefined_lines ?? 0);
    for (const [k, row] of Object.entries(e.cogs_lines ?? {})) {
      const lines = (out.cogs_lines ??= {});
      const cur = (lines[k] ??= { label: row.label, line: row.line, cents: 0, qty: 0, orders: 0 });
      cur.cents += row.cents;
      cur.qty = (cur.qty ?? 0) + (row.qty ?? 0);
      cur.orders = (cur.orders ?? 0) + (row.orders ?? 0);
    }
    for (const [k, v] of Object.entries(e.per_sale_items ?? {})) {
      const items = (out.per_sale_items ??= {});
      items[k] = (items[k] ?? 0) + v;
    }
    if (e.wf) { wf = addParts(wf, e.wf); hasWf = true; }
    if (e.orders) Object.assign((out.orders ??= {}), e.orders);
  }
  if (hasWf) out.wf = wf;
  return out;
}


/** Σ of a cost bucket of an entity month. */
export function bucketSum(e: Pick<EntityMonth, "costs">, bucket: CostCharge["bucket"]): number {
  return e.costs.reduce((s, c) => s + (c.bucket === bucket ? c.cents : 0), 0);
}

// ── The statement ────────────────────────────────────────────────────────────

/** Operating-expense lines, in the order of Schedule C Part II. cost_of_goods is in COGS. */
export const OPEX_CATEGORIES = TAX_CATEGORIES.filter((c) => c !== "cost_of_goods") as Exclude<TaxCategory, "cost_of_goods">[];

/**
 * Line of IRS Schedule C (Form 1040) and of Form 1120-S for each statement
 * line, for the accountant. Guidance, not tax advice: e.g. commissions paid
 * to EMPLOYEES are wages (Schedule C 26 / 1120-S 8), to contractors line 10.
 */
export const TAX_LINES: Record<string, { schedule_c: string; f1120s: string }> = {
  revenue: { schedule_c: "1", f1120s: "1a" },
  shipping_income: { schedule_c: "1", f1120s: "1a" },
  cogs: { schedule_c: "4 (Part III)", f1120s: "2 (Form 1125-A)" },
  cost_of_goods: { schedule_c: "4 (Part III, 39)", f1120s: "2 (Form 1125-A)" },
  gross_profit: { schedule_c: "5", f1120s: "3" },
  advertising: { schedule_c: "8", f1120s: "16" },
  commissions: { schedule_c: "10", f1120s: "19" },
  card_fees: { schedule_c: "27a (Part V)", f1120s: "19" },
  bank_fees: { schedule_c: "27a (Part V)", f1120s: "19" },
  depreciation: { schedule_c: "13 (Form 4562)", f1120s: "14 (Form 4562)" },
  insurance: { schedule_c: "15", f1120s: "19" },
  professional_fees: { schedule_c: "17", f1120s: "19" },
  software: { schedule_c: "18", f1120s: "19" },
  rent: { schedule_c: "20b", f1120s: "11" },
  repairs: { schedule_c: "21", f1120s: "9" },
  supplies: { schedule_c: "22", f1120s: "19" },
  taxes_licenses: { schedule_c: "23", f1120s: "12" },
  payroll_taxes: { schedule_c: "23", f1120s: "12" },
  utilities: { schedule_c: "25", f1120s: "19" },
  payroll: { schedule_c: "26", f1120s: "8" },
  other: { schedule_c: "27a (Part V)", f1120s: "19" },
  opex: { schedule_c: "28", f1120s: "20" },
  net_income: { schedule_c: "31", f1120s: "21" },
  sales_tax: { schedule_c: "—", f1120s: "—" },
};

export interface Statement {
  /** `pos` + `web` are the sales of goods (net of sales tax); `shipping` is the delivery charged to the web's customers; `total` is the three. */
  revenue: { pos: number; web: number; shipping: number; total: number };
  /** Sales tax collected: a liability to the state, NOT revenue. */
  sales_tax: number;
  /** Net sales that carried sales tax, and the rest (exempt): the two figures of the sales-tax return. */
  taxable_sales: number;
  exempt_sales: number;
  gross_sales: number;
  sales_count: number;
  cogs: CogsCents & { items: number; total_all: number };
  gross_profit: number;
  opex: Record<Exclude<TaxCategory, "cost_of_goods">, number> & { card_fees: number; commissions: number; total: number };
  operating_income: number;
  net_income: number;
  /**
   * F21: the cascade (T18) of the same entity-months, cents — THE account the panel shows (cost of goods with the owner's manual material
   * cost, the fee of each sale, the percentage rules). `contribution`, `result` and `break_even` here are the cascade's; the IRS
   * presentation above (`net_income`, card fees by payment date, material cost by rules) is bridged to it by `result_bridge`.
   */
  memo: {
    /** Ejecutivo's «ganancia»: revenue − material cost − payment fees − commissions (statement conventions, before any percentage rule). */
    gross_contribution: number;
    /** The cascade's net income (line 3) — the revenue. */
    net: number;
    /** The cascade's cost of goods (line 4), the owner's manual material cost included. */
    cogs: number;
    /** The cascade's gross profit (line 5). */
    gross_profit: number;
    /** The cascade's variable expenses (line 6): commission + fee of each sale + percentage rules + manual items. */
    variable_total: number;
    /** The percentage rules (the «Reserva para devoluciones»…) inside `variable_total`. */
    percent_rules: number;
    /** The cascade's contribution margin (line 7). CHANGED MEANING in F21: it used to be the figure BEFORE the percentage rules (now `contribution_before_rules`). */
    contribution: number;
    contribution_before_rules: number;
    fixed_total: number;
    variable_items: number;
    per_sale_items: number;
    /** The cascade's result (line 9) = contribution − fixed_total. */
    result: number;
    /** `net_income` − `result` = Σ of these (cents): why the IRS presentation and the cascade differ, line by line. */
    result_bridge: { net_income: number; percent_rules: number; manual_material_cost: number; fee_timing: number; commission_diff: number; revenue_diff: number; result: number };
    /** Sales needed to cover the fixed costs (shared part included); null when the contribution margin is not positive. */
    break_even: number | null;
  };
  /** Percentages of revenue, one decimal; null when there is no revenue. */
  pct: { gross_margin: number | null; operating_margin: number | null; net_margin: number | null; contribution_margin: number | null };
}

const pct1 = (part: number, whole: number) => (whole > 0 ? Math.round((part / whole) * 1000) / 10 : null);

/** One statement from entity-months (any mix of stores, web and months). Pure; cents. */
export function statementOf(parts: readonly EntityMonth[]): Statement {
  const opex = Object.fromEntries(OPEX_CATEGORIES.map((c) => [c, 0])) as Statement["opex"];
  opex.card_fees = 0;
  opex.commissions = 0;
  opex.total = 0;
  const cogs = { ...emptyCogs(), items: 0, total_all: 0 };
  let pos = 0, web = 0, shipping = 0, tax = 0, taxable = 0, gross = 0, count = 0, fixed = 0, variableItems = 0;
  for (const e of parts) {
    // What was sold on the web: the «web» entity whole, or the web orders of the online store.
    const onWeb = e.web_net_sales ?? (e.channel === "web" ? e.net_sales : 0);
    web += onWeb;
    pos += e.net_sales - onWeb;
    shipping += e.shipping_income ?? 0;
    tax += e.sales_tax;
    taxable += e.taxable_net_sales ?? 0;
    gross += e.gross_sales;
    count += e.sales_count;
    for (const k of ["frames", "lenses", "treatments", "per_order", "per_sale", "total"] as const) cogs[k] += e.cogs[k] ?? 0;
    opex.card_fees += e.payment_fees;
    opex.commissions += e.commissions;
    for (const c of e.costs) {
      if (c.tax_category === "cost_of_goods") cogs.items += c.cents;
      else opex[c.tax_category] += c.cents;
      if (c.bucket === "variable") variableItems += c.cents;
      else fixed += c.cents;
    }
  }
  cogs.total_all = cogs.total + cogs.items;
  // Revenue = what was sold + the delivery charged. The sales-tax figures below are about the goods only.
  const goods = pos + web;
  const revenue = goods + shipping;
  opex.total = OPEX_CATEGORIES.reduce((s, c) => s + opex[c], 0) + opex.card_fees + opex.commissions;
  const gross_profit = revenue - cogs.total_all;
  const operating_income = gross_profit - opex.total;
  const gross_contribution = revenue - cogs.total - opex.card_fees - opex.commissions;
  // F21: the cascade of the same entity-months. The fixed and the manual items are the ones just summed from the cost charges.
  const k = cascadeCents({ ...sumParts(parts.map(partsOf)), manual: variableItems, fixed });
  const result = k.result ?? 0;
  return {
    revenue: { pos, web, shipping, total: revenue },
    sales_tax: tax,
    taxable_sales: taxable,
    exempt_sales: goods - taxable,
    gross_sales: gross,
    sales_count: count,
    cogs,
    gross_profit,
    opex,
    operating_income,
    // Pass-through business (sole proprietor / S corporation): no income tax at
    // the entity, no other income or expense recorded — net = operating.
    net_income: operating_income,
    memo: {
      gross_contribution,
      net: k.net,
      cogs: k.cogs,
      gross_profit: k.gross_profit,
      variable_total: k.variable,
      percent_rules: k.rules_total,
      contribution: k.contribution,
      contribution_before_rules: k.contribution_before_rules,
      fixed_total: fixed,
      variable_items: variableItems,
      per_sale_items: cogs.per_sale,
      result,
      result_bridge: {
        net_income: operating_income,
        percent_rules: k.rules_total,
        manual_material_cost: k.cogs - cogs.total,
        fee_timing: k.payment_fee - opex.card_fees,
        commission_diff: k.seller_commission - opex.commissions,
        revenue_diff: revenue - k.net,
        result,
      },
      // The ONE break-even of the panel (store-costs.ts breakEvenCents: fixed ÷ the UNROUNDED contribution margin, docs/CONTABILIDAD.md §0),
      // on the cascade's contribution (T18 line 7).
      break_even: breakEvenCents(fixed, k.contribution, k.net),
    },
    pct: {
      gross_margin: pct1(gross_profit, revenue),
      operating_margin: pct1(operating_income, revenue),
      net_margin: pct1(operating_income, revenue),
      contribution_margin: pct1(k.contribution, k.net),
    },
  };
}

/** A statement in dollars (every cents number ÷ 100 once; percentages untouched). */
export function statementDollars(s: Statement): Statement {
  const d = (v: number) => v / 100;
  const map = <T extends object>(o: T): T => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, d(Number(v))])) as T;
  return {
    revenue: map(s.revenue),
    sales_tax: d(s.sales_tax),
    taxable_sales: d(s.taxable_sales),
    exempt_sales: d(s.exempt_sales),
    gross_sales: d(s.gross_sales),
    sales_count: s.sales_count,
    cogs: map(s.cogs),
    gross_profit: d(s.gross_profit),
    opex: map(s.opex),
    operating_income: d(s.operating_income),
    net_income: d(s.net_income),
    memo: { ...map({ gross_contribution: s.memo.gross_contribution, net: s.memo.net, cogs: s.memo.cogs, gross_profit: s.memo.gross_profit, variable_total: s.memo.variable_total, percent_rules: s.memo.percent_rules, contribution: s.memo.contribution, contribution_before_rules: s.memo.contribution_before_rules, fixed_total: s.memo.fixed_total, variable_items: s.memo.variable_items, per_sale_items: s.memo.per_sale_items, result: s.memo.result }), result_bridge: map(s.memo.result_bridge), break_even: s.memo.break_even === null ? null : d(s.memo.break_even) },
    pct: s.pct,
  };
}

export interface StatementEntity {
  id: string;
  code: string;
  name: string;
  color: string | null;
  kind: "store" | "web" | "total";
}

export interface FinancialStatement {
  from: string;
  to: string;
  group: StatementGroup;
  months: string[];
  periods: string[];
  entities: StatementEntity[];
  /** statements[period][entity] — "total" is the consolidated entity, "all" the whole span. */
  statements: Record<string, Record<string, Statement>>;
  tax_lines: typeof TAX_LINES;
  business: { name: string; legal_name: string; timezone: string; currency: string };
  generated_at: string;
}

/**
 * The statement document: one statement per period (and the whole span,
 * key "all") per entity (each store, «web», and «total» = consolidated). Pure;
 * cents (the route divides).
 */
export function buildStatement(ledger: readonly LedgerMonth[], group: StatementGroup, entities: StatementEntity[]): Omit<FinancialStatement, "from" | "to" | "business" | "generated_at" | "tax_lines"> {
  const periods: string[] = [];
  const bucket = new Map<string, EntityMonth[]>();
  const push = (period: string, entity: string, e: EntityMonth) => {
    const k = `${period}|${entity}`;
    const list = bucket.get(k);
    if (list) list.push(e);
    else bucket.set(k, [e]);
  };
  const ids = entities.filter((e) => e.kind !== "total").map((e) => e.id);
  for (const lm of ledger) {
    const period = periodKeyOf(lm.month, group);
    if (!periods.includes(period)) periods.push(period);
    for (const id of ids) {
      const e = lm.entities.get(id);
      if (!e) continue;
      push(period, id, e);
      push(period, "total", e);
      push("all", id, e);
      push("all", "total", e);
    }
  }
  const statements: Record<string, Record<string, Statement>> = {};
  for (const period of [...periods, "all"]) {
    statements[period] = {};
    for (const ent of entities) statements[period][ent.id] = statementOf(bucket.get(`${period}|${ent.id}`) ?? []);
  }
  return { group, months: ledger.map((l) => l.month), periods, entities, statements };
}

// ── Loading ──────────────────────────────────────────────────────────────────

export interface LoadedLedger {
  ledger: LedgerMonth[];
  stores: EstablishmentRow[];
  /** Stores in view that have figures or are active (the ones the screens list). */
  shownStores: EstablishmentRow[];
  rules: CostRule[];
  /** THE online store, when the owner has one: the web's orders are booked on it. */
  onlineStoreId: string | null;
  /** The live cost items the ledger charged from (descriptions, vendors, owners for the reports). */
  items: LedgerItem[];
  /** T21: every ACTIVE store and the weights the ledger split the shared costs with (net by month and store); the cash view splits with the same ones. */
  activeStoreIds: string[];
  netByMonthStore?: Map<string, Map<string, number>>;
  toggles: CostToggleRow[];
}

export interface ShippingRow {
  order_id: string;
  version: number;
  method_id: string;
  amount: number | string | null;
}

/**
 * Cents of delivery per order from its shipping lines: only the lines of the
 * order's LATEST version (an order change copies the links into a new
 * version), each method once. Pure.
 */
export function shippingCentsByOrder(rows: readonly ShippingRow[]): Map<string, number> {
  const latest = new Map<string, number>();
  for (const r of rows) latest.set(r.order_id, Math.max(latest.get(r.order_id) ?? 0, Number(r.version) || 0));
  const seen = new Set<string>();
  const out = new Map<string, number>();
  for (const r of rows) {
    if ((Number(r.version) || 0) !== latest.get(r.order_id)) continue;
    const key = `${r.order_id}|${r.method_id}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const cents = Math.round(Number(r.amount ?? 0) * 100);
    if (Number.isFinite(cents) && cents > 0) out.set(r.order_id, (out.get(r.order_id) ?? 0) + cents);
  }
  return out;
}

export async function loadShippingByOrder(pg: Knex, orderIds: string[]): Promise<Map<string, number>> {
  const rows: ShippingRow[] = [];
  for (let i = 0; i < orderIds.length; i += 1000) {
    const page = (await pg("order_shipping as os")
      .join("order_shipping_method as sm", "sm.id", "os.shipping_method_id")
      .whereNull("os.deleted_at")
      .whereNull("sm.deleted_at")
      .whereIn("os.order_id", orderIds.slice(i, i + 1000))
      .select("os.order_id", "os.version", "sm.id as method_id", "sm.amount")) as ShippingRow[];
    rows.push(...page);
  }
  return shippingCentsByOrder(rows);
}

/**
 * Reads everything a span of months needs, in a handful of queries for the
 * whole span (not per month), and runs `ledgerOf`. `storeIds` null = every
 * store. Till sales only unless `web` — or unless a store in view is THE
 * online store (lib/online-store.ts): the web's orders are its sales, so they
 * come with it, `web` or not.
 */
export async function loadLedger(container: MedusaContainer, months: string[], storeIds: string[] | null, opts: { web?: boolean; collectOrders?: boolean; factsOverride?: { orderId: string; facts: LedgerFact[] } } = {}): Promise<LoadedLedger> {
  const pg = pgOf(container);
  const tz = tenant().timezone;
  const web = Boolean(opts.web);
  const everyStore = await listEstablishments(container);
  const activeStoreIds = everyStore.filter((s) => s.is_active).map((s) => s.id);
  const inView = everyStore.filter((s) => storeIds === null || storeIds.includes(s.id));
  const ids = inView.map((s) => s.id);
  // The web run as a store: its orders are that store's sales.
  const online = pickOnlineStore(everyStore)?.id ?? null;
  const webFacts = online ? ids.includes(online) : web;
  const first = `${months[0]}-01`;
  const last = lastDayOf(months[months.length - 1]);

  const facts = (await pg("sale_fact")
    .whereNull("deleted_at")
    .where("status", "active")
    .where((q) => {
      q.where((p) => p.where("channel", "pos").whereIn("establishment_id", ids.length ? ids : ["-"]));
      if (webFacts) q.orWhere("channel", "web");
    })
    .where("sold_date_local", ">=", first)
    .where("sold_date_local", "<=", last)
    .select("order_id", "sale_id", "channel", "establishment_id", "seller_id", "seller_code", "product_id", "sku", "qty", "total_cents", "tax_cents", "lens_design", "lens_material", "lens_photo", "lens_ar", "lens_finish", "sold_date_local", "lab_surcharge_cents", "warranty_cents", "warranty_tax_cents", "warranty_untaxed_cents", "category", pg.raw(`${STORE_FRAME_COST_SQL} AS store_frame_cost_cents`))) as Array<Record<string, unknown>>;
  const lines: LedgerFact[] = facts.map((f) => ({
    order_id: String(f.order_id),
    sale_id: (f.sale_id as string | null) ?? null,
    channel: String(f.channel),
    establishment_id: (f.establishment_id as string | null) ?? null,
    seller_id: (f.seller_id as string | null) ?? null,
    seller_code: (f.seller_code as string | null) ?? null,
    product_id: (f.product_id as string | null) ?? null,
    sku: (f.sku as string | null) ?? null,
    qty: Number(f.qty),
    total_cents: Number(f.total_cents),
    tax_cents: Number(f.tax_cents),
    lens_design: (f.lens_design as string | null) ?? null,
    lens_material: (f.lens_material as string | null) ?? null,
    lens_photo: (f.lens_photo as string | null) ?? null,
    lens_ar: (f.lens_ar as string | null) ?? null,
    lens_finish: (f.lens_finish as string | null) ?? null,
    sold_date_local: String(f.sold_date_local),
    lab_surcharge_cents: Number(f.lab_surcharge_cents) || 0,
    store_frame_cost_cents: f.store_frame_cost_cents == null ? null : Number(f.store_frame_cost_cents),
    category: (f.category as string | null) ?? null,
    warranty_cents: Number(f.warranty_cents) || 0,
    warranty_tax_cents: Number(f.warranty_tax_cents) || 0,
    warranty_untaxed_cents: Number(f.warranty_untaxed_cents) || 0,
  }));

  // «What would it be» (a correction's preview, lib/sale-lines-correction-data.ts): one order's lines replaced in memory.
  const swap = opts.factsOverride;
  if (swap) lines.splice(0, lines.length, ...lines.filter((l) => l.order_id !== swap.orderId), ...swap.facts);

  // Delivery charged on the web's orders (the order's shipping lines of its
  // current version). A read that fails leaves it out rather than failing the books.
  const webOrderIds = [...new Set(lines.filter((l) => l.channel === "web").map((l) => l.order_id))];
  const shippingByOrder = webOrderIds.length ? await loadShippingByOrder(pg, webOrderIds).catch(() => new Map<string, number>()) : new Map<string, number>();

  // Payment fees: the window is two days wider on each side so no time zone
  // cuts a payment off; `sumFeesByStore` keeps the local month.
  const winFrom = new Date(Date.parse(`${first}T00:00:00Z`) - 2 * 86400_000);
  const winTo = new Date(Date.parse(`${last}T00:00:00Z`) + 3 * 86400_000);
  // T18: the fees recorded with every payment of the month's till sales (by SALE, not by the month of the payment),
  // and the owner's manual material costs of the orders.
  const saleIds = [...new Set(lines.map((l) => l.sale_id).filter((v): v is string => Boolean(v)))];
  const feeBySale = new Map<string, number>();
  for (let i = 0; i < saleIds.length; i += 1000) {
    const rows = (await pg("pos_sale_payment").whereNull("deleted_at").whereIn("sale_id", saleIds.slice(i, i + 1000)).groupBy("sale_id").select("sale_id", pg.raw("COALESCE(SUM(fee_cents), 0)::bigint AS fee"))) as Array<Record<string, unknown>>;
    for (const r of rows) feeBySale.set(String(r.sale_id), Number(r.fee) || 0);
  }
  const overrides = await loadCostOverrides(container, [...new Set(lines.map((l) => l.order_id))]).catch(() => new Map<string, number>());
  const sellerIds = [...new Set(lines.map((l) => l.seller_id).filter((v): v is string => Boolean(v)))];
  const [rules, meta, pays, items, profiles, sellerRows, defaultPct, toggles] = await Promise.all([
    listCostRules(container),
    loadProductMetadata(pg, [...new Set(lines.map((l) => String(l.product_id ?? "")).filter(Boolean))]),
    pg("pos_sale_payment as p")
      .leftJoin("pos_sale as s", "s.id", "p.sale_id")
      .whereNull("p.deleted_at")
      .whereIn("p.establishment_id", ids.length ? ids : ["-"])
      .whereBetween("p.created_at", [winFrom, winTo])
      .select("p.establishment_id", "p.fee_cents", "p.created_at", "s.status as sale_status") as Promise<Array<Record<string, unknown>>>,
    container.resolve<StoreCostModuleService>(STORE_COST_MODULE).listCostItems({}, { take: 5000 }) as unknown as Promise<LedgerItem[]>,
    profilesByUser(container, sellerIds),
    listSellers(container).catch(() => []),
    loadDefaultCommissionPct(container),
    loadCostToggles(container).catch(() => [] as CostToggleRow[]),
  ]);
  const sellerByCode = new Map(sellerRows.map((s) => [s.code, { commission_pct: s.commission_pct }]));
  const pctOf = commissionResolverOf(profiles, sellerByCode, defaultPct);

  // Weights of a charge shared "by sales": the net of EVERY active store each
  // month, not only of the stores in view. One extra aggregate, and only when
  // the view is narrower than the chain.
  const liveItems = (items as LedgerItem[]).filter((it) => !(it as unknown as { deleted_at?: unknown }).deleted_at);
  const needsWeights = liveItems.some((it) => !it.establishment_id && it.allocation?.method !== "percent") && ids.length !== activeStoreIds.length;
  let netByMonthStore: Map<string, Map<string, number>> | undefined;
  if (needsWeights && activeStoreIds.length) {
    // The online store's weight is what it sold: the web's orders (and its till, if it has one).
    const storeKey = online ? pg.raw("CASE WHEN channel = 'web' THEN ? ELSE establishment_id END", [online]) : pg.raw("establishment_id");
    const rows = (await pg("sale_fact")
      .whereNull("deleted_at")
      .where("status", "active")
      .where((q) => {
        q.where((p) => p.where("channel", "pos").whereIn("establishment_id", activeStoreIds));
        if (online && activeStoreIds.includes(online)) q.orWhere("channel", "web");
      })
      .where("sold_date_local", ">=", first)
      .where("sold_date_local", "<=", last)
      .groupByRaw("1, 2")
      .select(pg.raw("substring(sold_date_local, 1, 7) AS month"), pg.raw("? AS establishment_id", [storeKey]), pg.raw("SUM(total_cents - tax_cents)::bigint AS net"))) as Array<Record<string, unknown>>;
    netByMonthStore = new Map(months.map((m) => [m, new Map<string, number>()]));
    for (const r of rows) netByMonthStore.get(String(r.month))?.set(String(r.establishment_id), Number(r.net));
  }

  const ledger = ledgerOf({
    months,
    facts: lines,
    pays: pays as unknown as FeeRowLike[],
    rules,
    toggles,
    items: liveItems.map((it) => ({ ...it, amount_cents: Number(it.amount_cents) })),
    brandOf: (id) => {
      const m = meta.get(String(id ?? "")) ?? {};
      return ((m.brand_slug ?? m.collection_slug) as string | undefined) ?? null;
    },
    pctOf,
    storeIds: ids,
    activeStoreIds,
    netByMonthStore,
    tz,
    web,
    collectOrders: opts.collectOrders,
    onlineStoreId: online,
    shippingByOrder,
    feeBySale,
    overrides,
  });

  // A deactivated store keeps its history: it stays in the months it still
  // has sales or costs in, and disappears from the months where it has nothing.
  const hasFigures = (id: string) =>
    ledger.some((lm) => {
      const e = lm.entities.get(id);
      return Boolean(e && (e.net_sales || e.shipping_income || e.cogs.total || e.payment_fees || e.commissions || e.sales_count || e.costs.some((c) => c.cents)));
    });
  const shownStores = inView.filter((s) => s.is_active || hasFigures(s.id));
  return { ledger, stores: everyStore, shownStores, rules, onlineStoreId: online, items: liveItems, activeStoreIds, netByMonthStore, toggles };
}

/** The statement document for a span, a store selection and a grouping (cents). */
export async function financialStatement(
  container: MedusaContainer,
  input: { from: string; to: string; group: StatementGroup; storeIds: string[] | null; web: boolean }
): Promise<FinancialStatement> {
  const months = monthsBetween(input.from, input.to).slice(0, MAX_STATEMENT_MONTHS);
  const { ledger, shownStores, onlineStoreId } = await loadLedger(container, months, input.storeIds, { web: input.web });
  const t = tenant();
  const entities: StatementEntity[] = [
    ...shownStores.map((s) => ({ id: s.id, code: s.code, name: s.name, color: s.color ?? null, kind: "store" as const })),
    // With an online store the web has no entity of its own: it is that store's column.
    ...(input.web && !onlineStoreId ? [{ id: WEB_ENTITY, code: "WEB", name: "Online", color: null, kind: "web" as const }] : []),
    { id: "total", code: "TOTAL", name: "Consolidated", color: null, kind: "total" },
  ];
  const doc = buildStatement(ledger, input.group, entities);
  return {
    ...doc,
    from: `${months[0]}-01`,
    to: lastDayOf(months[months.length - 1]),
    tax_lines: TAX_LINES,
    business: { name: t.name, legal_name: t.legalName, timezone: t.timezone, currency: t.currency.toUpperCase() },
    generated_at: new Date().toISOString(),
  };
}
