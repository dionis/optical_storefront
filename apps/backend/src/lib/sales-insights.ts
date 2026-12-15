/*
 * ── Guía en español (FD · 6-dic-2026) ──
 * Qué es: las cifras de los paneles de ventas a partir de líneas ya costeadas: ventas, costo, ganancia, comisiones, descuentos, por día/hora/
 *   semana/mes/año y por dimensión (vendedor, tienda, método de pago, marca, categoría…). Es la base del «Panel de ventas» y de las
 *   estadísticas de vendedores y referidos. Orden: constantes y tipos → economía de cada línea (`lineEconomics`, usa la cascada) →
 *   granularidad y cubetas → agrupación → quién puede ver qué (la ganancia solo para administradores y costs.view/costs.manage; el
 *   vendedor ve su comisión) → economía por venta (lista de ventas de una tienda) → carga de datos.
 * Reglas: un rango se divide en cubetas (todas, para que un día sin ventas salga como cero y no como hueco); una venta pagada de dos
 *   maneras cuenta en ambos métodos; `MAX_INSIGHT_LINES` y `MAX_RANGE_DAYS` limitan el costo de la consulta y `truncated` lo avisa;
 *   `allocateCents` reparte por mayor resto.
 * Quién lo usa: /admin/sales-analytics/{sales,insights}, /admin/sellers/stats, /admin/referrals/stats, /admin/pos/cash-report,
 *   /admin/finance/{receivables-aging,reconcile}, start-map.ts y store-pnl.ts.
 * F14 (6-dic-2026) — cascada por fila: CADA fila de CADA dimensión (`rows`, `breakdowns[dim].rows`), cada punto de la serie
 *   (`series[].waterfall`) y el total llevan `waterfall` (lib/finance-waterfall.ts: Venta bruta − impuesto = Ingreso neto − Costo de
 *   lo vendido = Ganancia bruta − Gastos variables = Margen de contribución; los gastos fijos NO se reparten por fila). La cascada de
 *   una fila es la SUMA, en centavos enteros, de las partes de sus líneas; los redondeos (comisión por línea, cuota de pedido, reglas
 *   de %, tarifa, envío, costo manual, artículos «por venta») ya se repartieron entre las líneas de cada pedido por MAYOR RESTO
 *   (`allocate`, orden de índice como desempate: determinista) ANTES de agrupar. Por eso agrupar no redondea nada y se cumple:
 *     Σ filas de una dimensión (+ `rest`, las filas que pasan de MAX_ROWS) = cascada total = suma de la serie, al centavo.
 *   `payment_method` NO es una partición (una venta pagada de dos maneras cuenta en ambos métodos): `partition: false`.
 *   `rowsWaterfall` hace esa suma; /admin/finance/reconcile la compara con el total (camino `insights_by_seller`).
 * F16 (6-dic-2026) — la lista de ventas por pedido: cada fila añade `contribution` (margen de contribución, null sin permiso de ganancia)
 *   y la respuesta `totals` de TODO el filtro (`salesListTotals`/`listTotalsOf`: conteo, bruto, impuesto, neto, descuento, comisión y
 *   margen de contribución). Salen de las mismas líneas y del mismo camino de costeo (`costedLines`) que `orderEconomics`, así que
 *   Σ filas de todas las páginas = totales, al centavo; y los totales = `insights.totals` del mismo filtro.
 * Pruebas: tests/sales-insights-waterfall.test.ts, tests/f16-sales-rows.test.ts.
 */
import { commissionResolverOf } from "./commission-pct";
import { loadDefaultCommissionPct } from "./store-cost-toggle";
import type { MedusaContainer } from "@medusajs/framework/types";
import { ContainerRegistrationKeys } from "@medusajs/framework/utils";
import type { Knex } from "@mikro-orm/knex";
import { computeCostSheet, frameCostCounts, isPaymentFeeRule, loadCostingContext, rulesInStore, type CostRule } from "./costing";
import type { CostToggleRow } from "./store-cost-toggle";
import { listEstablishments } from "./establishments";
import { frameCostsLoaded } from "./frame-cost";
import { loadProductMetadata } from "./frame-specs";
import { lensCellCostsKnown } from "./lens-cost";
import { parseLensFinish } from "./lens-finish";
import { applyFilter, previousPeriod, summaryOf, type AnalyticsFilter, type Breakdown, type SaleListRow, type Summary } from "./sales-analytics";
import { hasPrivilege } from "./staff-profile";
import { cascadeCents } from "./cascade-core";
import { loadCostOverrides } from "./finance-waterfall-data";
import { loadShippingByOrder } from "./financial-statement";
import { commissionCents, gatewayFeeCents, gatewayOf, percentRuleCents, percentRulesOf, addParts, emptyParts, redactWaterfall, sumWaterfalls, waterfallDollars, allocate, type PercentRulePart, type Waterfall, type WaterfallParts } from "./finance-waterfall";
import { profilesByUser } from "./staff-profile-data";
import { STORE_FRAME_COST_SQL } from "./store-frame-cost";
import { tenant } from "./tenant";
import { onlineStoreId as loadOnlineStoreId, pickOnlineStore } from "./online-store";
import { perSaleFor, perSaleVerdict, saleStoreId, type PerSaleItem } from "./store-per-sale";
import { loadPerSaleItems } from "./finance-waterfall-data";

/**
 * Sales panel: sales and profit over time (hour of day, day, ISO week, month,
 * year) and by store, seller, product or any other dimension of sale_fact.
 *
 * Profit here is the cascade's contribution (F21: lib/cascade-core.ts), before the store P&L's manual
 * variable items (lib/store-pnl.ts), and it can be cut by hour or product
 * because each part belongs to a sale:
 *
 *   net         line total minus sales tax
 *   cost        frame and lens cost rules, plus the per-order fixed rules
 *   fee         till: the fee recorded with the sale's payments;
 *               web: the gateway rules applied to the order's lines
 *   commission  the seller's % of the net
 *   profit      net − cost − fee − commission
 *
 * Alongside them the totals carry the till: `paid` and `balance`, counted once
 * per sale, so the panel reads what was collected and what is still owed
 * without downloading the whole list of sales to add it up itself.
 *
 * Rent and other monthly costs have no hour or product: they stay in the P&L.
 * Costs come from the current rules, as in the P&L, so a changed rule also
 * changes past figures, and a hand-typed cost sheet on one order is not used.
 */

export const GRAINS = ["hour", "day", "week", "month", "year"] as const;
export type Grain = (typeof GRAINS)[number];

/** Lines read per period; an optical chain takes years to reach it, and `truncated` says so if it does. */
export const MAX_INSIGHT_LINES = 50000;
/** Ranges longer than this are refused: every day of the range becomes a bucket. */
export const MAX_RANGE_DAYS = 3700;
const COMPARE_SERIES = 5;
const MAX_ROWS = 100;

export interface InsightLine {
  order_id: string;
  sale_id: string | null;
  channel: string;
  establishment_id: string | null;
  terminal_id: string | null;
  seller_id: string | null;
  seller_code: string | null;
  product_id: string | null;
  sku: string | null;
  title: string | null;
  brand: string | null;
  brand_slug: string | null;
  category: string;
  lens_design: string | null;
  lens_material: string | null;
  lens_photo: string | null;
  lens_ar: string | null;
  /** Stock or surfaced lens; null on rows projected before finishes existed (the design's default). */
  lens_finish?: string | null;
  /** Lab surcharge for a high power (lib/lab-surcharge.ts), cents; part of the line's material cost. */
  lab_surcharge_cents?: number;
  /**
   * A store frame off the catalog: what the shop paid for it, cents (T09; read
   * from the order line, lib/store-frame-cost.ts). null/absent = not defined.
   */
  store_frame_cost_cents?: number | null;
  payment_methods: string[] | null;
  qty: number;
  total_cents: number;
  tax_cents: number;
  sold_date_local: string;
  hour: number;
}

/** Whole-order figures: a filter can select one line of a sale, whose fee and fixed costs belong to all of it. */
export interface OrderTotals {
  gross: number;
  net: number;
  lines: number;
  /** T19: lines of the WHOLE sale that are a frame the store sells / the patient's own frame (sale_fact.category). Absent = read the lines present. */
  frames?: number;
  own?: number;
}

export interface EconomicsContext {
  rules: CostRule[];
  orders: Map<string, OrderTotals>;
  /** Recorded fees of till sales by sale id, in cents. */
  saleFees: Map<string, number>;
  /**
   * Collected and still owed per till sale, by sale id, in cents (pos_sale).
   * Optional because the callers that only want profit (lib/start-map.ts) never
   * load it; without it a sale reads as paid in full, as a web order does.
   */
  saleCash?: Map<string, { paid: number; balance: number }>;
  /** Commission % of the line's seller; null when none is defined. */
  commissionPct: (line: InsightLine) => number | null;
  /** The stores' «Se cobra» switches: a rule a store switched off is not part of its sales' cost (lib/costing.ts rulesInStore). */
  toggles?: readonly CostToggleRow[];
  /** T18: delivery the web customers paid, cents by order id (lib/finance-waterfall-data.ts). Absent = none. */
  shipping?: ReadonlyMap<string, number>;
  /** T18: the owner's manual material cost of an order, cents by order id (replaces the computed cost). Absent = none. */
  overrides?: ReadonlyMap<string, number>;
  /**
   * T19: the chain's per-sale cost items (estuche, limpiador…), loaded once. Each sale carries the ones of ITS store
   * that are valid in its month, when it includes a frame the store sells (lib/store-per-sale.ts). Absent = none.
   */
  perSaleItems?: readonly PerSaleItem[];
  /**
   * The online store: a web order is that store's sale in the books, so its rules, switches and per-sale items are
   * that store's. `undefined` = not told (the line's own establishment is used); null = there is none.
   */
  onlineStoreId?: string | null;
}

export interface LineEconomics {
  /** T18: the line in the single account's terms (lib/finance-waterfall.ts). `profit` and friends above are kept as they were. */
  wf?: WaterfallParts;
  net: number;
  cost: number;
  fee: number;
  commission: number;
  profit: number;
  /**
   * Cash of the WHOLE sale this line belongs to, in cents, repeated on every
   * line of it: money is collected per sale, never per line. Whoever adds these
   * up must count them once per order (see `add`).
   */
  paid: number;
  balance: number;
  /** A frame or lens of the line has no cost defined yet, so its profit reads too high. */
  missing_cost: boolean;
}

const MATERIAL_KINDS = new Set(["frame_brand", "frame_sku", "lens_design", "lens_material", "lens_photo", "lens_ar"]);

/**
 * "No cost of goods is defined anywhere yet": the panel's banner that says the
 * cost reads as zero. It is true only when NONE of the three sources a sheet
 * draws from can answer — no material rule with an amount, no supplier list
 * (`store_frame_cost`, lib/frame-cost.ts) read by this process, and no lens
 * cell cost known (lib/lens-cost.ts). Measuring the rules alone (what this
 * did until 5-nov-2026) printed «el costo de mercancía sale en cero» next to a
 * cost of $129.15 the moment the owner priced frames from the supplier's list
 * instead of by brand rule: a banner that contradicts the figure beside it.
 * Lines that still lack a cost are the other banner (`missing_cost_lines`).
 * Pure.
 */
export function costSourcesMissing(rules: readonly Pick<CostRule, "kind" | "amount" | "active">[], frameCostsKnown: boolean, lensCostsKnown: boolean): boolean {
  if (frameCostsKnown || lensCostsKnown) return false;
  return rules.filter((r) => r.active && MATERIAL_KINDS.has(r.kind)).every((r) => !r.amount);
}

/**
 * Splits `amount` cents among `weights` so the parts add up to `amount`
 * EXACTLY: the proportional part of each weight, floored, and the leftover
 * cents handed to the biggest remainders (largest remainder / Hare quota,
 * the same rule as lib/store-costs.ts allocateShared). Equal parts when every
 * weight is zero. A negative amount is split with the sign kept. Pure.
 *
 * Rounding each part on its own would lose or invent a cent on a sale with
 * several lines, and a statement that is off by a cent is a statement nobody
 * trusts.
 */
export function allocateCents(amount: number, weights: readonly number[]): number[] {
  const count = weights.length;
  if (!count) return [];
  const whole = Math.round(amount);
  if (whole === 0) return weights.map(() => 0);
  const sign = whole < 0 ? -1 : 1;
  const abs = Math.abs(whole);
  let w = weights.map((x) => (Number.isFinite(x) && x > 0 ? x : 0));
  let total = w.reduce((s, x) => s + x, 0);
  if (total === 0) {
    w = weights.map(() => 1);
    total = count;
  }
  const raw = w.map((x) => (abs * x) / total);
  const parts = raw.map((v) => Math.floor(v));
  let left = abs - parts.reduce((s, v) => s + v, 0);
  const order = raw.map((v, i) => [v - Math.floor(v), i] as const).sort((a, b) => b[0] - a[0] || a[1] - b[1]);
  for (const [, i] of order) {
    if (left <= 0) break;
    parts[i] += 1;
    left -= 1;
  }
  return parts.map((v) => v * sign);
}

/** The money of each line, in cents. Pure. */
export function lineEconomics(lines: InsightLine[], ctx: EconomicsContext): LineEconomics[] {
  // computeCostSheet drops the inactive rules itself (ruleIndex), so an
  // inactive material rule leaves its line "without a cost defined" — the same
  // answer the Costs tab gives.
  const materialsAll = ctx.rules.filter((r) => MATERIAL_KINDS.has(r.kind));
  const active = ctx.rules.filter((r) => r.active);
  // Per store: the rules it has not switched off (same as the books, lib/financial-statement.ts).
  const perStore = new Map<string, { materials: CostRule[]; orderFixed: number }>();
  const storeRules = (storeId: string | null) => {
    if (!storeId || !ctx.toggles?.length) return null;
    let r = perStore.get(storeId);
    if (!r) {
      const live = rulesInStore(ctx.rules, storeId, ctx.toggles);
      r = { materials: live.filter((x) => MATERIAL_KINDS.has(x.kind)), orderFixed: live.filter((x) => x.active && x.kind === "order_fixed").reduce((a, x) => a + Math.round(x.amount * 100), 0) };
      perStore.set(storeId, r);
    }
    return r;
  };
  const materialsOf = (storeId: string | null) => storeRules(storeId)?.materials ?? materialsAll;
  const orderFixedAll = active.filter((r) => r.kind === "order_fixed").reduce((s, r) => s + Math.round(r.amount * 100), 0);
  const orderFixedOf = (storeId: string | null) => storeRules(storeId)?.orderFixed ?? orderFixedAll;
  const gatewayPct = active.filter(isPaymentFeeRule).reduce((s, r) => s + r.amount, 0);
  const gatewayFixed = active.filter((r) => r.kind === "payment_fixed").reduce((s, r) => s + Math.round(r.amount * 100), 0);

  const gateway = gatewayOf(ctx.rules);
  const rulesByStore = new Map<string, ReturnType<typeof percentRulesOf>>();
  const pctRulesOf = (storeId: string | null) => {
    const k = storeId ?? "";
    let r = rulesByStore.get(k);
    if (!r) rulesByStore.set(k, (r = percentRulesOf(ctx.rules, storeId, ctx.toggles ?? [])));
    return r;
  };
  // The store a line is costed with: the sale's own; a web order's is the online store (as in the books).
  const storeOf = (l: Pick<InsightLine, "channel" | "establishment_id">): string | null =>
    ctx.onlineStoreId === undefined ? l.establishment_id : saleStoreId(l.channel, l.establishment_id, ctx.onlineStoreId);
  const memo = new Map<string, { cost: number; missing: boolean; skipped: number; skippedAny: boolean }>();
  const materialCost = (l: InsightLine) => {
    // The store is part of the key: each store may hold its own cost for a
    // model (store_frame_cost_variation), so two stores selling the same
    // frame must not share a memo entry — that would cost one with the
    // other's money.
    const key = [storeOf(l), l.sku, l.brand_slug, l.category, l.lens_design, l.lens_material, l.lens_photo, l.lens_ar, l.lens_finish ?? "", l.qty, l.store_frame_cost_cents ?? ""].join("|");
    const hit = memo.get(key);
    if (hit) return hit;
    const sheet = computeCostSheet(
      {
        // T19: a store where the frame is not the shop's cost (the clinic supplies it) counts no frame line.
        frame_cost_off: !frameCostCounts(storeOf(l), ctx.toggles ?? []),
        // Which store sold it: the frame's cost is resolved against that
        // store's own cost first, then the chain's (lib/frame-cost.ts).
        establishment_id: storeOf(l),
        items: [{
          quantity: l.qty,
          sku: l.sku,
          brand_slug: l.brand_slug,
          store_frame_cost_cents: l.store_frame_cost_cents ?? null,
          own_frame: l.category === "own_frame",
          lens: { design_code: l.lens_design, material_code: l.lens_material, photo_code: l.lens_photo, ar_code: l.lens_ar, finish: parseLensFinish(l.lens_finish) },
        }],
      },
      materialsOf(storeOf(l)),
      null,
      null,
      null
    );
    // The frame of an own_frame line is the customer's: computeCostSheet gives it a defined 0 («Montura del paciente»), so nothing to exempt here.
    const lacking = sheet.lines.filter((x) => x.undefined_cost);
    const left = (sheet.frames_skipped ?? []).filter((x) => x.key !== "frame:own-frame");
    const out = { cost: Math.round(sheet.materials_total * 100), missing: lacking.length > 0, skipped: Math.round(left.reduce((a, x) => a + x.subtotal, 0) * 100), skippedAny: left.length > 0 };
    memo.set(key, out);
    return out;
  };

  const nets = lines.map((l) => l.total_cents - l.tax_cents);

  // The payment fee and the per-order fixed costs belong to the WHOLE sale, so
  // they are charged once and split among its lines in proportion to their net.
  // A filter that selects part of a sale (one product, one lens design) only
  // carries the matching share: `coverage` is how much of the sale is here.
  const byOrder = new Map<string, number[]>();
  lines.forEach((l, i) => {
    const group = byOrder.get(l.order_id);
    if (group) group.push(i);
    else byOrder.set(l.order_id, [i]);
  });
  const fixedOf = new Array<number>(lines.length).fill(0);
  const feeOf = new Array<number>(lines.length).fill(0);
  const paidOf = new Array<number>(lines.length).fill(0);
  const balanceOf = new Array<number>(lines.length).fill(0);
  const shipOf = new Array<number>(lines.length).fill(0);
  const wfFeeOf = new Array<number>(lines.length).fill(0);
  const wfPctOf = new Array<PercentRulePart[]>(lines.length).fill([]);
  const wfCogsOverride = new Array<number | null>(lines.length).fill(null);
  const perSaleOf = new Array<number>(lines.length).fill(0);
  const skipOf = new Array<"own_frame" | "no_frame" | null>(lines.length).fill(null);
  for (const [orderId, idx] of byOrder) {
    const first = lines[idx[0]];
    const order = ctx.orders.get(orderId) ?? { gross: first.total_cents, net: nets[idx[0]], lines: idx.length };
    const presentNet = idx.reduce((s, i) => s + nets[i], 0);
    // A sale that left no net (a 100 % discount) is split by line count instead,
    // and never beyond the whole of it.
    const coverage = order.net > 0 ? presentNet / order.net : Math.min(1, idx.length / Math.max(1, order.lines));
    const weights = order.net > 0 ? idx.map((i) => nets[i]) : idx.map(() => 1);
    // Till sale: the fee recorded with its payments. Web order: the gateway's
    // % of what the customer was charged, plus its fixed fee.
    const feeTotal = first.sale_id ? ctx.saleFees.get(first.sale_id) ?? 0 : Math.round((order.gross * gatewayPct) / 100) + gatewayFixed;
    const fixedParts = allocateCents(orderFixedOf(storeOf(first)) * coverage, weights);
    const feeParts = allocateCents(feeTotal * coverage, weights);
    // Cash, with the same answer /admin/sales-analytics/sales puts on a row
    // (lib/sales-analytics.ts saleListRowOf): a till sale knows what it took and
    // what it still owes, while a web order was charged in full when it was
    // placed, so what is here is collected and nothing is owed. A till sale
    // whose pos_sale row is not loaded falls back the same way the list does.
    const cash = first.sale_id ? ctx.saleCash?.get(first.sale_id) : undefined;
    const presentGross = idx.reduce((s, i) => s + lines[i].total_cents, 0);
    // T18: the single account. Delivery (web), the fee by ITS formula, the owner's percentage rules over the net
    // and the manual material cost, each split among the lines so the parts add up to the order exactly.
    const web = first.channel === "web";
    const ship = web ? Math.max(0, Math.round(ctx.shipping?.get(orderId) ?? 0)) : 0;
    const shipParts = allocate(ship * coverage, weights);
    const wfFeeTotal = web ? gatewayFeeCents(order.gross + ship, gateway.pct, gateway.fixed) : first.sale_id ? ctx.saleFees.get(first.sale_id) ?? 0 : 0;
    const wfFeeParts = allocate(wfFeeTotal * coverage, weights);
    const orderNetWf = order.net + ship;
    const ruleParts = pctRulesOf(storeOf(first)).map((r) => ({ r, parts: allocate(percentRuleCents(orderNetWf, r.pct) * coverage, weights) }));
    const override = ctx.overrides?.get(orderId);
    const overrideParts = override === undefined ? null : allocate(override * coverage, weights);
    // T19: the store's per-sale items this sale carries (its store, its month, only with a frame the store sells), split among the lines.
    let perSaleParts = idx.map(() => 0);
    let skip: "own_frame" | "no_frame" | null = null;
    if (ctx.perSaleItems?.length) {
      const cats = order.frames !== undefined || order.own !== undefined
        ? [...Array(order.frames ?? 0).fill("frame"), ...Array(order.own ?? 0).fill("own_frame")]
        : idx.map((i) => (lines[i].category === "own_frame" || lines[i].category === "case" ? lines[i].category : "frame"));
      const ps = perSaleFor(ctx.perSaleItems, saleStoreId(first.channel, first.establishment_id, ctx.onlineStoreId ?? null), first.sold_date_local.slice(0, 7), perSaleVerdict(cats), ctx.toggles ?? []);
      perSaleParts = allocateCents(ps.total * coverage, weights);
      skip = ps.skip;
    }
    idx.forEach((i, k) => {
      perSaleOf[i] = perSaleParts[k];
      skipOf[i] = k === 0 ? skip : null;
      shipOf[i] = shipParts[k];
      wfFeeOf[i] = wfFeeParts[k];
      wfPctOf[i] = ruleParts.map(({ r, parts }) => ({ key: r.key, label: r.label, cents: parts[k] }));
      wfCogsOverride[i] = overrideParts ? overrideParts[k] : null;
      fixedOf[i] = fixedParts[k];
      feeOf[i] = feeParts[k];
      paidOf[i] = cash ? cash.paid : presentGross;
      balanceOf[i] = cash ? cash.balance : 0;
    });
  }

  const frameSkipCounted = new Set<string>();
  return lines.map((l, i) => {
    const net = nets[i];
    const material = materialCost(l);
    const countSale = material.skippedAny && !frameSkipCounted.has(l.order_id);
    if (countSale) frameSkipCounted.add(l.order_id);
    // A high power's lab surcharge (lib/lab-surcharge.ts) is part of the lenses' cost, as in the books.
    const cost = material.cost + fixedOf[i] + (Number(l.lab_surcharge_cents) || 0) + perSaleOf[i];
    const fee = feeOf[i];
    const commission = Math.round((net * (ctx.commissionPct(l) ?? 0)) / 100);
    const wf: WaterfallParts = {
      gross: l.total_cents + shipOf[i],
      tax: l.tax_cents,
      // The owner's manual material cost replaces the computed one; the store's per-sale items are on top of either (T19).
      cogs: (wfCogsOverride[i] ?? cost - perSaleOf[i]) + perSaleOf[i],
      seller_commission: l.seller_id || l.seller_code ? commissionCents(net, ctx.commissionPct(l)) : 0,
      payment_fee: wfFeeOf[i],
      percent_rules: wfPctOf[i],
      manual: 0,
      fixed: null,
      per_sale: perSaleOf[i],
      exempt_own_frame: skipOf[i] === "own_frame" ? 1 : 0,
      exempt_no_frame: skipOf[i] === "no_frame" ? 1 : 0,
      frame_skipped: material.skipped,
      frame_skipped_sales: countSale ? 1 : 0,
    };
    // F21: `profit` IS the cascade's contribution of the line (lib/cascade-core.ts), never a second arithmetic.
    return { wf, net, cost, fee, commission, profit: cascadeCents(wf).contribution, paid: paidOf[i], balance: balanceOf[i], missing_cost: material.missing };
  });
}

/** Sensible grain for a range: one day by hour, up to two months by day, up to six months by week, up to two years by month. */
export function grainFor(from: string, to: string): Grain {
  const days = spanDays(from, to);
  if (days <= 1) return "hour";
  if (days <= 62) return "day";
  if (days <= 182) return "week";
  if (days <= 731) return "month";
  return "year";
}

export function spanDays(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86400_000) + 1;
}

const DAY_MS = 86400_000;
const pad2 = (n: number) => String(n).padStart(2, "0");

/**
 * ISO week of a local calendar day: "YYYY-Www", Monday to Sunday, week 1 the
 * one holding January 4th. The year is the ISO year, so "2024-12-30" is
 * "2025-W01" and "2027-01-01" is "2026-W53".
 */
export function isoWeekOf(ymd: string): string {
  const d = new Date(Date.parse(`${ymd}T00:00:00Z`));
  const dow = d.getUTCDay() || 7;
  d.setUTCDate(d.getUTCDate() + 4 - dow); // the Thursday decides the year
  const year = d.getUTCFullYear();
  const week = Math.ceil(((d.getTime() - Date.UTC(year, 0, 1)) / DAY_MS + 1) / 7);
  return `${year}-W${pad2(week)}`;
}

/** The Monday of an ISO week key ("2026-W44" → "2026-10-26"), for display. */
export function weekStart(key: string): string {
  const [y, w] = key.split("-W").map(Number);
  const jan4 = new Date(Date.UTC(y, 0, 4));
  const monday1 = jan4.getTime() - ((jan4.getUTCDay() || 7) - 1) * DAY_MS;
  return new Date(monday1 + (w - 1) * 7 * DAY_MS).toISOString().slice(0, 10);
}

/** Hour of the day (all days of the range added up), "YYYY-MM-DD", "YYYY-Www", "YYYY-MM" or "YYYY". */
export function bucketOf(line: Pick<InsightLine, "sold_date_local" | "hour">, grain: Grain): string {
  if (grain === "hour") return String(line.hour).padStart(2, "0");
  if (grain === "week") return isoWeekOf(line.sold_date_local);
  if (grain === "month") return line.sold_date_local.slice(0, 7);
  if (grain === "year") return line.sold_date_local.slice(0, 4);
  return line.sold_date_local;
}

/** Every bucket of the range, so an empty day shows as a zero and not as a gap. Hours span the first to the last with sales. */
export function bucketsOf(from: string, to: string, grain: Grain, seen: Iterable<string>): string[] {
  if (grain === "hour") {
    const hours = [...seen].map(Number);
    if (!hours.length) return [];
    const out: string[] = [];
    for (let h = Math.min(...hours); h <= Math.max(...hours); h++) out.push(String(h).padStart(2, "0"));
    return out;
  }
  const size = grain === "day" ? 10 : grain === "month" ? 7 : 4;
  const out = new Set<string>();
  const end = Date.parse(`${to}T00:00:00Z`);
  for (let t = Date.parse(`${from}T00:00:00Z`); t <= end; t += DAY_MS) {
    const day = new Date(t).toISOString().slice(0, 10);
    out.add(grain === "week" ? isoWeekOf(day) : day.slice(0, size));
  }
  return [...out];
}

export interface Figures {
  sales: number;
  net: number;
  tax: number;
  cost: number;
  fee: number;
  commission: number;
  profit: number;
  /** Profit over the net, in %. */
  margin_pct: number | null;
  /**
   * Cash of the period's sales, in dollars: what they collected and what they
   * still owe, counted once per sale. `paid + balance` is what those sales were
   * charged (`sales`) whenever every line of them is in the filter.
   */
  paid: number;
  balance: number;
  count: number;
  units: number;
  avg_ticket: number;
  /**
   * T18 — the single account (lib/finance-waterfall.ts) over the same lines. `cost`, `fee`, `commission` and `profit`
   * above are kept for compatibility. F21: `profit` is the cascade's contribution (cascadeCents) — the same figure as
   * `waterfall.contribution` — before only the month's manual items and fixed costs. `cost`/`fee`/`commission` stay the
   * line's own parts (materials / gateway fee / seller commission) and no longer add up to `net − profit` when the owner has
   * % rules, a manual material cost or delivery.
   */
  waterfall?: Waterfall;
}

interface Tally {
  wf: { gross: number; tax: number; cogs: number; commission: number; fee: number; perSale: number; exOwn: number; exNo: number; frameSk: number; frameSkSales: number; rules: Map<string, PercentRulePart> };
  sales: number;
  net: number;
  tax: number;
  cost: number;
  fee: number;
  commission: number;
  profit: number;
  paid: number;
  balance: number;
  units: number;
  orders: Set<string>;
}

const newTally = (): Tally => ({ wf: { gross: 0, tax: 0, cogs: 0, commission: 0, fee: 0, perSale: 0, exOwn: 0, exNo: 0, frameSk: 0, frameSkSales: 0, rules: new Map() }, sales: 0, net: 0, tax: 0, cost: 0, fee: 0, commission: 0, profit: 0, paid: 0, balance: 0, units: 0, orders: new Set() });

function add(t: Tally, l: InsightLine, e: LineEconomics): void {
  t.sales += l.total_cents;
  t.net += e.net;
  t.tax += l.tax_cents;
  t.cost += e.cost;
  t.fee += e.fee;
  t.commission += e.commission;
  t.profit += e.profit;
  t.units += l.qty;
  const w = e.wf ?? emptyParts();
  t.wf.gross += w.gross;
  t.wf.tax += w.tax;
  t.wf.cogs += w.cogs;
  t.wf.commission += w.seller_commission;
  t.wf.fee += w.payment_fee;
  t.wf.perSale += w.per_sale;
  t.wf.exOwn += w.exempt_own_frame;
  t.wf.exNo += w.exempt_no_frame;
  t.wf.frameSk += w.frame_skipped;
  t.wf.frameSkSales += w.frame_skipped_sales;
  for (const r of w.percent_rules) {
    const cur = t.wf.rules.get(r.key);
    if (cur) cur.cents += r.cents;
    else t.wf.rules.set(r.key, { ...r });
  }
  // The cash on the line is the whole sale's, so it joins the tally with the
  // sale and not with each of its lines — the rule `count` already follows.
  if (!t.orders.has(l.order_id)) {
    t.paid += e.paid;
    t.balance += e.balance;
  }
  t.orders.add(l.order_id);
}

/** Adds tally `b` into `a` (F14: the groups beyond MAX_ROWS become one `rest`). Orders join as a set; every sum is plain integer cents. */
function mergeTally(a: Tally, b: Tally): void {
  a.sales += b.sales;
  a.net += b.net;
  a.tax += b.tax;
  a.cost += b.cost;
  a.fee += b.fee;
  a.commission += b.commission;
  a.profit += b.profit;
  a.paid += b.paid;
  a.balance += b.balance;
  a.units += b.units;
  a.wf.gross += b.wf.gross;
  a.wf.tax += b.wf.tax;
  a.wf.cogs += b.wf.cogs;
  a.wf.commission += b.wf.commission;
  a.wf.fee += b.wf.fee;
  a.wf.perSale += b.wf.perSale;
  a.wf.exOwn += b.wf.exOwn;
  a.wf.exNo += b.wf.exNo;
  a.wf.frameSk += b.wf.frameSk;
  a.wf.frameSkSales += b.wf.frameSkSales;
  for (const r of b.wf.rules.values()) {
    const cur = a.wf.rules.get(r.key);
    if (cur) cur.cents += r.cents;
    else a.wf.rules.set(r.key, { ...r });
  }
  for (const o of b.orders) a.orders.add(o);
}

/** Contribution over the cascade's net (cents → %, one decimal). */
const marginPct = (profitCents: number, netCents: number): number | null => (netCents > 0 ? Math.round((profitCents / netCents) * 1000) / 10 : null);

function figures(t: Tally): Figures {
  const d = (v: number) => v / 100;
  const count = t.orders.size;
  return {
    sales: d(t.sales),
    net: d(t.net),
    tax: d(t.tax),
    cost: d(t.cost),
    fee: d(t.fee),
    commission: d(t.commission),
    profit: d(t.profit),
    margin_pct: marginPct(t.profit, t.wf.gross - t.wf.tax || t.net),
    paid: d(t.paid),
    balance: d(t.balance),
    count,
    units: t.units,
    avg_ticket: count ? Math.round(t.sales / count) / 100 : 0,
    waterfall: waterfallDollars(
      { gross: t.wf.gross, tax: t.wf.tax, cogs: t.wf.cogs, seller_commission: t.wf.commission, payment_fee: t.wf.fee, percent_rules: [...t.wf.rules.values()], manual: 0, fixed: null, per_sale: t.wf.perSale, exempt_own_frame: t.wf.exOwn, exempt_no_frame: t.wf.exNo, frame_skipped: t.wf.frameSk, frame_skipped_sales: t.wf.frameSkSales },
      { manualIncluded: false, source: "sale_fact" }
    ),
  };
}

function totalsOf(lines: InsightLine[], econ: LineEconomics[]): Figures {
  const t = newTally();
  lines.forEach((l, i) => add(t, l, econ[i]));
  return figures(t);
}

/** Keys of a line in a dimension. A sale paid two ways counts under both methods. */
export function keysOf(l: InsightLine, by: Breakdown): Array<string | null> {
  switch (by) {
    case "establishment": return [l.channel === "web" ? "web" : l.establishment_id];
    case "seller": return [l.seller_code];
    case "product": return [l.category === "own_frame" ? "own_frame" : l.product_id];
    case "brand": return [l.brand];
    case "category": return [l.category];
    case "lens_design": return [l.lens_design];
    case "lens_material": return [l.lens_material];
    case "lens_photo": return [l.lens_photo];
    case "lens_ar": return [l.lens_ar];
    case "terminal": return [l.terminal_id];
    case "payment_method": return l.payment_methods?.length ? l.payment_methods : [null];
  }
}

export interface Labels {
  store: (id: string) => { label: string; color: string | null } | null;
  sellerName: (code: string) => string | null;
}

export interface InsightRow extends Figures {
  key: string | null;
  label: string | null;
  color: string | null;
  /** % of the dimension's sales. */
  share: number;
}

export interface InsightPoint {
  /** "HH", "YYYY-MM-DD", "YYYY-Www", "YYYY-MM" or "YYYY" (bucketOf). */
  bucket: string;
  /** Week grain only: the Monday the bucket starts on, "YYYY-MM-DD". */
  start?: string;
  sales: number;
  profit: number;
  commission: number;
  count: number;
  units: number;
  /** F14: the cascade of the bucket (same lines, same rules as `rows`); redacted like the rest. */
  waterfall: Waterfall;
}

export interface CompareSeries {
  key: string;
  label: string | null;
  color: string | null;
  sales: number[];
  profit: number[];
  commission: number[];
  /** F14: gross profit (cascade line 5) and contribution margin (line 7) per bucket, aligned with `series`; zeros without profit access. */
  gross_profit: number[];
  contribution: number[];
}

/** F14: the groups of a dimension beyond `MAX_ROWS` (not listed as rows), added up so the rows still sum to the total. */
export interface InsightRest {
  groups: number;
  sales: number;
  count: number;
  waterfall: Waterfall;
}

export interface InsightBreakdown {
  rows: InsightRow[];
  /** The leaders of the dimension over time, aligned with `series`. */
  compare: CompareSeries[];
  /**
   * F14: whether the rows PARTITION the lines (each line in exactly one row). False for `payment_method`: a sale paid two ways is
   * in both methods, so its rows add up to more than the total. When true, Σ `rows[].waterfall` + `rest.waterfall` = `totals.waterfall`.
   */
  partition: boolean;
  /** F14: what the groups past MAX_ROWS add up to; null when every group is a row. */
  rest: InsightRest | null;
}

export interface Insights {
  grain: Grain;
  by: Breakdown;
  totals: Figures;
  previous: Figures;
  previous_range: { from: string; to: string };
  series: InsightPoint[];
  /** The rows of `by` — the same as `breakdowns[by].rows`. */
  rows: InsightRow[];
  /** The leaders of `by` over time, aligned with `series`. */
  compare: CompareSeries[];
  /** Every dimension asked for, `by` included, each over the same lines and buckets. */
  breakdowns: Partial<Record<Breakdown, InsightBreakdown>>;
  missing_cost_lines: number;
  cost_rules_missing: boolean;
  truncated: boolean;
}

/** All the figures of the panel from lines already costed. Pure. `bys` adds dimensions besides `by`. */
export function buildInsights(input: {
  from: string;
  to: string;
  grain: Grain;
  by: Breakdown;
  bys?: readonly Breakdown[];
  lines: InsightLine[];
  econ: LineEconomics[];
  previous: Figures;
  previousRange: { from: string; to: string };
  labels: Labels;
  costRulesMissing: boolean;
  truncated: boolean;
}): Insights {
  const { lines, econ, grain, by, labels } = input;
  const dims = [...new Set([by, ...(input.bys ?? [])])];
  const buckets = new Map<string, Tally>();
  type Group = { tally: Tally; title: string | null; perBucket: Map<string, Tally> };
  const groupsOf = new Map<Breakdown, Map<string | null, Group>>(dims.map((d) => [d, new Map()]));

  lines.forEach((l, i) => {
    const bucket = bucketOf(l, grain);
    if (!buckets.has(bucket)) buckets.set(bucket, newTally());
    add(buckets.get(bucket) as Tally, l, econ[i]);
    for (const dim of dims) {
      const groups = groupsOf.get(dim)!;
      for (const key of keysOf(l, dim)) {
        if (!groups.has(key)) groups.set(key, { tally: newTally(), title: l.title, perBucket: new Map() });
        const group = groups.get(key)!;
        add(group.tally, l, econ[i]);
        if (!group.perBucket.has(bucket)) group.perBucket.set(bucket, newTally());
        add(group.perBucket.get(bucket) as Tally, l, econ[i]);
      }
    }
  });

  const order = bucketsOf(input.from, input.to, grain, buckets.keys());
  const series = order.map((bucket) => {
    const f = figures(buckets.get(bucket) ?? newTally());
    return { bucket, ...(grain === "week" ? { start: weekStart(bucket) } : {}), sales: f.sales, profit: f.profit, commission: f.commission, count: f.count, units: f.units, waterfall: f.waterfall as Waterfall };
  });

  const breakdownOf = (dim: Breakdown, groups: Map<string | null, Group>): InsightBreakdown => {
    const describe = (key: string | null, title: string | null): { label: string | null; color: string | null } => {
      if (key === null) return { label: null, color: null };
      if (dim === "establishment") return labels.store(key) ?? { label: null, color: null };
      if (dim === "seller") return { label: labels.sellerName(key), color: null };
      if (dim === "product" && key !== "own_frame") return { label: title, color: null };
      return { label: null, color: null };
    };
    const sumSales = [...groups.values()].reduce((s, g) => s + g.tally.sales, 0) || 1;
    const ranked = [...groups.entries()].sort((a, b) => b[1].tally.sales - a[1].tally.sales);
    // F14: the groups past MAX_ROWS are not rows but still part of the total: they travel together as `rest`.
    let rest: InsightRest | null = null;
    if (ranked.length > MAX_ROWS) {
      const t = newTally();
      for (const [, g] of ranked.slice(MAX_ROWS)) mergeTally(t, g.tally);
      const f = figures(t);
      rest = { groups: ranked.length - MAX_ROWS, sales: f.sales, count: f.count, waterfall: f.waterfall as Waterfall };
    }
    const rows = ranked.slice(0, MAX_ROWS).map(([key, g]) => ({
      ...figures(g.tally),
      key,
      ...describe(key, g.title),
      share: Math.round((g.tally.sales / sumSales) * 1000) / 10,
    }));
    const compare = ranked
      .filter(([key]) => key !== null)
      .slice(0, COMPARE_SERIES)
      .map(([key, g]) => {
        const points = order.map((bucket) => figures(g.perBucket.get(bucket) ?? newTally()));
        return {
          key: key as string,
          ...describe(key, g.title),
          sales: points.map((p) => p.sales),
          profit: points.map((p) => p.profit),
          commission: points.map((p) => p.commission),
          gross_profit: points.map((p) => p.waterfall?.gross_profit ?? 0),
          contribution: points.map((p) => p.waterfall?.contribution ?? 0),
        };
      });
    return { rows, compare, partition: dim !== "payment_method", rest };
  };
  const breakdowns: Partial<Record<Breakdown, InsightBreakdown>> = {};
  for (const dim of dims) breakdowns[dim] = breakdownOf(dim, groupsOf.get(dim)!);
  const main = breakdowns[by]!;

  return {
    grain,
    by,
    totals: totalsOf(lines, econ),
    previous: input.previous,
    previous_range: input.previousRange,
    series,
    rows: main.rows,
    compare: main.compare,
    breakdowns,
    missing_cost_lines: econ.filter((e) => e.missing_cost).length,
    cost_rules_missing: input.costRulesMissing,
    truncated: input.truncated,
  };
}

/**
 * F14: the cascade the rows of a dimension add up to — Σ `rows[].waterfall` plus `rest` — in integer cents. When the dimension
 * partitions the lines (`partition`) it IS the period's total cascade (`totals.waterfall`), to the cent; for `payment_method` it is
 * larger (a sale paid two ways is in both rows). /admin/finance/reconcile compares it with the total (`insights_by_seller`). Pure.
 */
export function rowsWaterfall(b: Pick<InsightBreakdown, "rows" | "rest">): Waterfall {
  const list = b.rows.map((r) => r.waterfall).filter((w): w is Waterfall => Boolean(w));
  if (b.rest) list.push(b.rest.waterfall);
  return sumWaterfalls(list, { manualIncluded: false, source: "sale_fact" });
}

/** F14: the cascade the buckets of the series add up to (Σ `series[].waterfall`); equals `totals.waterfall`. Pure. */
export function seriesWaterfall(series: ReadonlyArray<Pick<InsightPoint, "waterfall">>): Waterfall {
  return sumWaterfalls(series.map((p) => p.waterfall), { manualIncluded: false, source: "sale_fact" });
}

export interface InsightAccess {
  /** Cost, fees and profit: admins and whoever holds costs.view or costs.manage. */
  profit: boolean;
  /** Commissions: those people, and a seller over their own sales. */
  commission: boolean;
}

/** The rule the insights route applies: profit for admins and costs.view/costs.manage; a seller also sees their commission. */
export function insightAccess(scope: { is_admin: boolean; role: string | null; privileges?: readonly string[] }): InsightAccess & { role: string | null } {
  const profit = hasPrivilege(scope, "costs.view") || hasPrivilege(scope, "costs.manage");
  return { profit, commission: profit || scope.role === "seller", role: scope.role };
}

/**
 * Takes out what the caller may not see, here and not in the panel: hiding a
 * column in the browser would still send a store's margin to a seller. Pure.
 *
 * `sales`, `paid` and `balance` stay: they are the till, not the margin. What a
 * seller took in and what their customer still owes is theirs to chase, and the
 * sales list already hands them both rows (attachSaleEconomics keeps `paid` and
 * `balance` for every caller). Only cost, fee, profit, margin and — unless it is
 * their own — commission say what the store earns, and only those are hidden.
 */
export function redactInsights(data: Insights, access: InsightAccess): Insights {
  const figure = <T extends Figures>(f: T): T => ({
    ...f,
    cost: access.profit ? f.cost : 0,
    fee: access.profit ? f.fee : 0,
    profit: access.profit ? f.profit : 0,
    margin_pct: access.profit ? f.margin_pct : null,
    commission: access.commission ? f.commission : 0,
    ...(f.waterfall ? { waterfall: redactWaterfall(f.waterfall, access) } : {}),
  });
  const zeros = (v: number[], allowed: boolean) => (allowed ? v : v.map(() => 0));
  const compare = (list: CompareSeries[]) =>
    list.map((c) => ({ ...c, profit: zeros(c.profit, access.profit), commission: zeros(c.commission, access.commission), gross_profit: zeros(c.gross_profit ?? [], access.profit), contribution: zeros(c.contribution ?? [], access.profit) }));
  const breakdowns: Partial<Record<Breakdown, InsightBreakdown>> = {};
  for (const [dim, b] of Object.entries(data.breakdowns ?? {}) as Array<[Breakdown, InsightBreakdown]>) {
    breakdowns[dim] = { ...b, rows: b.rows.map(figure), compare: compare(b.compare), rest: b.rest ? { ...b.rest, waterfall: redactWaterfall(b.rest.waterfall, access) } : null };
  }
  return {
    ...data,
    totals: figure(data.totals),
    previous: figure(data.previous),
    rows: data.rows.map(figure),
    series: data.series.map((p) => ({ ...p, profit: access.profit ? p.profit : 0, commission: access.commission ? p.commission : 0, ...(p.waterfall ? { waterfall: redactWaterfall(p.waterfall, access) } : {}) })),
    compare: compare(data.compare),
    breakdowns,
    missing_cost_lines: access.profit ? data.missing_cost_lines : 0,
    cost_rules_missing: access.profit ? data.cost_rules_missing : false,
  };
}

// ── Per-sale economics (the list of sales of a store) ─────────────────────

/** The money of one sale, in cents: its lines added up (lineEconomics). */
export interface SaleEconomics {
  net: number;
  cost: number;
  fee: number;
  commission: number;
  profit: number;
  /** Some line has a frame or lens without a cost rule: the profit reads too high. */
  missing_cost: boolean;
  /** T18: the sale in the single account's terms. */
  wf?: WaterfallParts;
}

/** Adds the lines of each order up. Pure. */
export function sumEconomicsByOrder(lines: InsightLine[], econ: LineEconomics[]): Map<string, SaleEconomics> {
  const out = new Map<string, SaleEconomics>();
  lines.forEach((l, i) => {
    const e = econ[i];
    const cur = out.get(l.order_id) ?? { net: 0, cost: 0, fee: 0, commission: 0, profit: 0, missing_cost: false, wf: emptyParts() };
    cur.wf = addParts(cur.wf ?? emptyParts(), e.wf ?? emptyParts());
    cur.net += e.net;
    cur.cost += e.cost;
    cur.fee += e.fee;
    cur.commission += e.commission;
    cur.profit += e.profit;
    cur.missing_cost = cur.missing_cost || e.missing_cost;
    out.set(l.order_id, cur);
  });
  return out;
}

/** A sale of the list with its money: null where the caller may not see it (redacted here, never in the panel). */
export interface SaleListEconomics extends SaleListRow {
  /** Total minus sales tax; null when the sale's lines were not read. Not redacted: it is not a cost. */
  net: number | null;
  cost: number | null;
  fee: number | null;
  commission: number | null;
  profit: number | null;
  /** Profit over the net, in %. */
  margin_pct: number | null;
  missing_cost: boolean | null;
  /** T18: the sale's cascade (cost = materials only). Redacted like the rest. `cost`/`fee`/`profit` above are OBSOLETE: `cost` there excludes the fee but `profit` mixes both. */
  waterfall: Waterfall | null;
  /**
   * F16: the sale's contribution margin (cascade line 7: net − cost − seller commission − payment fee − the owner's % rules), dollars
   * — `waterfall.contribution`, before the month's manual items. null without profit access (`insightAccess().profit`), like `profit`.
   * Web delivery the customer paid is inside it (the cascade's gross includes delivery) but not in `total`/`net`.
   */
  contribution: number | null;
}

/** Puts each sale's money on its row, in dollars, redacted by `access`. Pure. */
export function attachSaleEconomics(rows: SaleListRow[], econ: Map<string, SaleEconomics>, access: InsightAccess): SaleListEconomics[] {
  const d = (v: number) => v / 100;
  return rows.map((r) => {
    const e = econ.get(r.order_id);
    const profit = access.profit && e ? d(e.profit) : null;
    return {
      ...r,
      net: e ? d(e.net) : null,
      cost: access.profit && e ? d(e.cost) : null,
      fee: access.profit && e ? d(e.fee) : null,
      commission: access.commission && e ? d(e.commission) : null,
      profit,
      margin_pct: access.profit && e ? marginPct(e.profit, e.wf ? cascadeCents(e.wf).net || e.net : e.net) : null,
      missing_cost: access.profit && e ? e.missing_cost : null,
      waterfall: e ? redactWaterfall(waterfallDollars(e.wf ?? emptyParts(), { source: "sale_fact" }), access) : null,
      contribution: access.profit && e ? waterfallDollars(e.wf ?? emptyParts(), { source: "sale_fact" }).contribution : null,
    };
  });
}

/**
 * F16 · What the WHOLE filter adds up to (not the page), next to the sales list. Dollars; the same numbers `summary` and `insights`
 * give for that filter, because they come from the same tallies: `count`, `gross` (= Σ total, `summary.current.total` = `insights.totals.sales`),
 * `tax`, `discount` are the summary's; `net` = gross − tax; `commission` and `contribution` are `insights.totals.commission` and
 * `insights.totals.waterfall.contribution`. Σ of the rows of every page = these, to the cent: each row is one order's lines added in
 * integer cents (fee, fixed costs and rules already split among lines by largest remainder, `allocate`), and so is this.
 * `commission` is null without commission access and `contribution`/`waterfall` without profit access (`insightAccess`).
 */
export interface SalesListTotals {
  count: number;
  gross: number;
  tax: number;
  net: number;
  discount: number;
  commission: number | null;
  contribution: number | null;
  /** The filter's whole cascade (same as `insights.totals.waterfall`), redacted like a row's; null when the lines were not costed. */
  waterfall: Waterfall | null;
  /** True when the filter holds more lines than MAX_INSIGHT_LINES: `commission`/`contribution` then cover only the newest ones (as insights does). */
  truncated: boolean;
}

/** Totals from the summary's figures and the costed lines of the filter. Pure. `costed` is null when the caller may see neither commission nor profit. */
export function listTotalsOf(
  summary: Pick<Summary, "count" | "total" | "tax" | "discount">,
  costed: { lines: InsightLine[]; econ: LineEconomics[]; truncated: boolean } | null,
  access: InsightAccess
): SalesListTotals {
  const cents = (v: number) => Math.round(v * 100);
  const f = costed ? totalsOf(costed.lines, costed.econ) : null;
  return {
    count: summary.count,
    gross: summary.total,
    tax: summary.tax,
    net: (cents(summary.total) - cents(summary.tax)) / 100,
    discount: summary.discount,
    commission: access.commission && f ? f.commission : null,
    contribution: access.profit && f?.waterfall ? f.waterfall.contribution : null,
    waterfall: f?.waterfall ? redactWaterfall(f.waterfall, access) : null,
    truncated: Boolean(costed?.truncated),
  };
}

// ── Loading ──────────────────────────────────────────────────────────────────

const pgOf = (c: MedusaContainer) => c.resolve<Knex>(ContainerRegistrationKeys.PG_CONNECTION);

export function linesQuery(pg: Knex, f: AnalyticsFilter, tz: string): Knex.QueryBuilder {
  return applyFilter(pg("sale_fact"), f)
    .select(
      "sale_fact.order_id", "sale_fact.sale_id", "sale_fact.channel", "sale_fact.establishment_id", "sale_fact.terminal_id",
      "sale_fact.seller_id", "sale_fact.seller_code", "sale_fact.product_id", "sale_fact.sku", "sale_fact.title", "sale_fact.brand",
      "sale_fact.category", "sale_fact.lens_design", "sale_fact.lens_material", "sale_fact.lens_photo", "sale_fact.lens_ar", "sale_fact.lens_finish",
      "sale_fact.payment_methods", "sale_fact.qty", "sale_fact.total_cents", "sale_fact.tax_cents", "sale_fact.sold_date_local", "sale_fact.lab_surcharge_cents",
      pg.raw("EXTRACT(HOUR FROM sale_fact.sold_at AT TIME ZONE ?)::int AS hour", [tz]),
      // A store frame off the catalog: its cost from the order line (T09; sale_fact keeps no cost column).
      pg.raw(`${STORE_FRAME_COST_SQL} AS store_frame_cost_cents`)
    )
    .orderBy("sale_fact.sold_at", "desc")
    .limit(MAX_INSIGHT_LINES + 1);
}

export function orderTotalsQuery(pg: Knex, f: AnalyticsFilter): Knex.QueryBuilder {
  return pg("sale_fact as o")
    .whereNull("o.deleted_at")
    .whereIn("o.order_id", applyFilter(pg("sale_fact"), f).select("sale_fact.order_id"))
    .groupBy("o.order_id")
    .select(
      "o.order_id",
      pg.raw("SUM(o.total_cents)::bigint AS gross"),
      pg.raw("SUM(o.total_cents - o.tax_cents)::bigint AS net"),
      pg.raw("COUNT(*)::int AS lines"),
      // T19: what the WHOLE sale holds, for the store's per-sale items (a filter may select only some of its lines).
      pg.raw("COUNT(*) FILTER (WHERE COALESCE(o.category, 'frame') NOT IN ('own_frame', 'case'))::int AS frames"),
      pg.raw("COUNT(*) FILTER (WHERE o.category = 'own_frame')::int AS own")
    );
}

export function saleFeesQuery(pg: Knex, f: AnalyticsFilter): Knex.QueryBuilder {
  return pg("pos_sale_payment as p")
    .whereNull("p.deleted_at")
    .whereIn("p.sale_id", applyFilter(pg("sale_fact"), f).whereNotNull("sale_fact.sale_id").select("sale_fact.sale_id"))
    .groupBy("p.sale_id")
    .select("p.sale_id", pg.raw("COALESCE(SUM(p.fee_cents), 0)::bigint AS fee"));
}

/** What every till sale of the period collected and still owes — the same pos_sale columns the sales list reads. */
export function saleCashQuery(pg: Knex, f: AnalyticsFilter): Knex.QueryBuilder {
  return pg("pos_sale as s")
    .whereIn("s.id", applyFilter(pg("sale_fact"), f).whereNotNull("sale_fact.sale_id").select("sale_fact.sale_id"))
    .select("s.id", "s.paid_cents", "s.balance_cents");
}

async function loadLines(pg: Knex, f: AnalyticsFilter, tz: string, orderIds?: string[]): Promise<{ lines: InsightLine[]; truncated: boolean }> {
  const q = linesQuery(pg, f, tz);
  if (orderIds) q.whereIn("sale_fact.order_id", orderIds);
  const rows = (await q) as Array<Record<string, unknown>>;
  const truncated = rows.length > MAX_INSIGHT_LINES;
  const kept = truncated ? rows.slice(0, MAX_INSIGHT_LINES) : rows;
  const meta = await loadProductMetadata(pg, [...new Set(kept.map((r) => String(r.product_id ?? "")).filter(Boolean))]);
  return {
    truncated,
    lines: kept.map((r) => {
      const m = meta.get(String(r.product_id ?? "")) ?? {};
      return {
        ...(r as unknown as InsightLine),
        brand_slug: ((m.brand_slug ?? m.collection_slug) as string | undefined) ?? null,
        qty: Number(r.qty),
        total_cents: Number(r.total_cents),
        tax_cents: Number(r.tax_cents),
        lab_surcharge_cents: Number(r.lab_surcharge_cents) || 0,
        store_frame_cost_cents: r.store_frame_cost_cents == null ? null : Number(r.store_frame_cost_cents),
        hour: Number(r.hour),
      };
    }),
  };
}

async function loadOrderContext(pg: Knex, f: AnalyticsFilter, orderIds?: string[]): Promise<{ orders: Map<string, OrderTotals>; saleFees: Map<string, number>; saleCash: Map<string, { paid: number; balance: number }> }> {
  const totalsQ = orderTotalsQuery(pg, f);
  const feesQ = saleFeesQuery(pg, f);
  const cashQ = saleCashQuery(pg, f);
  if (orderIds) {
    const saleIds = pg("sale_fact").whereNull("sale_fact.deleted_at").whereIn("sale_fact.order_id", orderIds).whereNotNull("sale_fact.sale_id").select("sale_fact.sale_id");
    totalsQ.whereIn("o.order_id", orderIds);
    feesQ.whereIn("p.sale_id", saleIds.clone());
    cashQ.whereIn("s.id", saleIds.clone());
  }
  // The three aggregates at once: they are independent, and the panel waits for
  // the slowest of them instead of their sum.
  const [orderRows, feeRows, cashRows] = (await Promise.all([totalsQ, feesQ, cashQ])) as [Array<Record<string, unknown>>, Array<Record<string, unknown>>, Array<Record<string, unknown>>];
  return {
    orders: new Map(orderRows.map((r) => [String(r.order_id), { gross: Number(r.gross), net: Number(r.net), lines: Number(r.lines), frames: Number(r.frames) || 0, own: Number(r.own) || 0 }])),
    saleFees: new Map(feeRows.map((r) => [String(r.sale_id), Number(r.fee)])),
    saleCash: new Map(cashRows.map((r) => [String(r.id), { paid: Number(r.paid_cents), balance: Number(r.balance_cents) }])),
  };
}

/** T18: delivery of the web orders and the manual material costs of the orders in `lines` (best effort: a failed read leaves them out). */
async function waterfallExtras(container: MedusaContainer, lines: InsightLine[]): Promise<{ shipping: Map<string, number>; overrides: Map<string, number> }> {
  const orderIds = [...new Set(lines.map((l) => l.order_id))];
  const webIds = [...new Set(lines.filter((l) => l.channel === "web").map((l) => l.order_id))];
  const [shipping, overrides] = await Promise.all([
    webIds.length ? loadShippingByOrder(pgOf(container), webIds).catch(() => new Map<string, number>()) : Promise.resolve(new Map<string, number>()),
    orderIds.length ? loadCostOverrides(container, orderIds).catch(() => new Map<string, number>()) : Promise.resolve(new Map<string, number>()),
  ]);
  return { shipping, overrides };
}

/** One precedence everywhere (lib/commission-pct.ts): their profile, their seller record, then the owner's default. */
async function commissionResolver(container: MedusaContainer, lines: InsightLine[], costing: Awaited<ReturnType<typeof loadCostingContext>>): Promise<(l: InsightLine) => number | null> {
  const sellerIds = [...new Set(lines.map((l) => l.seller_id).filter((v): v is string => Boolean(v)))];
  const [profiles, defaultPct] = await Promise.all([profilesByUser(container, sellerIds), loadDefaultCommissionPct(container)]);
  return commissionResolverOf(profiles, costing.sellerByCode, defaultPct);
}

/**
 * The money of the given sales (one page of the sales list), from the same
 * rules and lines as the panel, so the list and the figures agree. The sales
 * must be within `f` (the list was read with it); other lines of those orders
 * still count for the whole-order fee and fixed costs.
 */
export async function orderEconomics(container: MedusaContainer, f: AnalyticsFilter, orderIds: string[]): Promise<Map<string, SaleEconomics>> {
  const ids = [...new Set(orderIds)];
  if (!ids.length) return new Map();
  const c = await costedLines(container, f, ids);
  return sumEconomicsByOrder(c.lines, c.econ);
}

/**
 * The lines of a filter with their economics (F16: shared by the sales list's rows — `orderIds` = the page — and its totals — no ids =
 * the whole filter). One code path, so a row and the total can never be costed differently.
 */
async function costedLines(container: MedusaContainer, f: AnalyticsFilter, orderIds?: string[]): Promise<{ lines: InsightLine[]; econ: LineEconomics[]; truncated: boolean }> {
  const pg = pgOf(container);
  const [cur, ctx, costing, perSaleItems, online] = await Promise.all([loadLines(pg, f, tenant().timezone, orderIds), loadOrderContext(pg, f, orderIds), loadCostingContext(container), loadPerSaleItems(container), loadOnlineStoreId(container).catch(() => null)]);
  // T20: both read from the lines and not from each other: together, not one after the other.
  const [commissionPct, extras] = await Promise.all([commissionResolver(container, cur.lines, costing), waterfallExtras(container, cur.lines)]);
  return { lines: cur.lines, econ: lineEconomics(cur.lines, { rules: costing.rules, toggles: costing.toggles, ...ctx, ...extras, commissionPct, perSaleItems, onlineStoreId: online }), truncated: cur.truncated };
}

/**
 * F16 · The judge's «suma por pedido»: the cascade that results from adding, ORDER BY ORDER, what the sales list shows on its rows —
 * every page of `orderEconomics` (the route's own path, `pageSize` orders at a time) — as one `Waterfall`. /admin/finance/reconcile compares it
 * with `insights.totals.waterfall` (path `sales_rows`): a difference means paging, grouping by order or a row lost or invented money.
 * Reads every order of the filter. `orders` = how many, `pages` = how many `orderEconomics` reads.
 */
export async function salesRowsWaterfall(
  container: MedusaContainer,
  f: AnalyticsFilter,
  pageSize = 200,
  /** The per-page economics; `orderEconomics` (what the route uses) unless a test stands in. */
  pageEconomics: (c: MedusaContainer, f: AnalyticsFilter, ids: string[]) => Promise<Map<string, SaleEconomics>> = orderEconomics
): Promise<{ waterfall: Waterfall; orders: number; pages: number }> {
  const pg = pgOf(container);
  const idRows = (await applyFilter(pg("sale_fact"), f).distinct("sale_fact.order_id").orderBy("sale_fact.order_id")) as Array<{ order_id: string }>;
  const ids = idRows.map((r) => String(r.order_id));
  let parts = emptyParts();
  let pages = 0;
  for (let i = 0; i < ids.length; i += pageSize) {
    pages++;
    for (const e of (await pageEconomics(container, f, ids.slice(i, i + pageSize))).values()) parts = addParts(parts, e.wf ?? emptyParts());
  }
  return { waterfall: waterfallDollars(parts, { manualIncluded: false, source: "sale_fact" }), orders: ids.length, pages };
}

/**
 * F16: the totals of the whole filter for the sales list (`SalesListTotals`). Reads the summary figures and, only when the caller may see
 * commission or profit, costs every line of the filter (the same cost as one insights request). Visibility follows `access`.
 */
export async function salesListTotals(container: MedusaContainer, f: AnalyticsFilter, access: InsightAccess): Promise<SalesListTotals> {
  const [summary, costed] = await Promise.all([summaryOf(pgOf(container), f), access.profit || access.commission ? costedLines(container, f) : Promise.resolve(null)]);
  return listTotalsOf(summary, costed, access);
}

/** `by` is the main dimension; `bys` the others to group by in the same pass (one query, many tables). */
export async function salesInsights(container: MedusaContainer, f: AnalyticsFilter, grain: Grain, by: Breakdown, bys: readonly Breakdown[] = []): Promise<Insights> {
  const pg = pgOf(container);
  const tz = tenant().timezone;
  const prev = previousPeriod(f.from, f.to);
  const prevFilter = { ...f, ...prev };
  const [cur, old, curOrders, oldOrders, costing, stores, perSaleItems] = await Promise.all([
    loadLines(pg, f, tz),
    loadLines(pg, prevFilter, tz),
    loadOrderContext(pg, f),
    loadOrderContext(pg, prevFilter),
    loadCostingContext(container),
    listEstablishments(container),
    loadPerSaleItems(container),
  ]);
  const online = pickOnlineStore(stores)?.id ?? null;
  // T20: the commission precedence and the two periods' extras only need the lines: one round of reads, not two.
  const [commissionPct, curExtras, oldExtras] = await Promise.all([
    commissionResolver(container, [...cur.lines, ...old.lines], costing),
    waterfallExtras(container, cur.lines),
    waterfallExtras(container, old.lines),
  ]);
  const econ = lineEconomics(cur.lines, { rules: costing.rules, toggles: costing.toggles, ...curOrders, ...curExtras, commissionPct, perSaleItems, onlineStoreId: online });
  const oldEcon = lineEconomics(old.lines, { rules: costing.rules, toggles: costing.toggles, ...oldOrders, ...oldExtras, commissionPct, perSaleItems, onlineStoreId: online });
  const byStore = new Map(stores.map((s) => [s.id, s]));
  return buildInsights({
    from: f.from,
    to: f.to,
    grain,
    by,
    bys,
    lines: cur.lines,
    econ,
    previous: totalsOf(old.lines, oldEcon),
    previousRange: prev,
    labels: {
      store: (id) => {
        const s = byStore.get(id);
        return s ? { label: `${s.code} · ${s.name}`, color: s.color } : null;
      },
      sellerName: (code) => costing.sellerByCode.get(code)?.name ?? null,
    },
    // loadCostRules (inside loadCostingContext) has just warmed both caches.
    costRulesMissing: costSourcesMissing(costing.rules, frameCostsLoaded(), lensCellCostsKnown()),
    truncated: cur.truncated || old.truncated,
  });
}
