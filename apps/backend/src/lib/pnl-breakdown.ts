/**
 * WHERE EACH FIGURE OF THE MONTH'S RESULT COMES FROM  (owner, 17-nov-2026: «en
 * cada card debe aparecer, cuando se dé clic, el desglose económico financiero
 * exacto de esos datos, de dónde sale eso»).
 *
 * The same ledger as the store result (lib/store-pnl.ts → loadLedger), opened
 * up: the parts of the net sales, of the cost of goods, of the payment fees
 * (by method), the commission of each seller, and each cost item with what it
 * charged this month and how (frequency, per sale × sales, share of a shared
 * one). The totals are recomputed with `computePnl` from these same parts, so
 * the breakdown always adds up to the cards to the cent.
 *
 * Dollars out (two decimals). Cost items keep their own fields so the screen
 * can say «$1,200 al mes» or «$50 a la semana × 52 ÷ 12».
 *
 * F5 (P1 of the panel program, 6-dic-2026): the breakdown now speaks the CASCADE (T18/T19/T21,
 * lib/finance-waterfall.ts). `waterfall` (and `stores[].waterfall`) is `entityWaterfall` of the same entity-months
 * the store result (`monthPnlOf`) and the Estado mensual read, so every card and row of «Resultado por tienda»
 * opens a breakdown that ends on the SAME figure, to the cent (tests/pnl-breakdown.test.ts). The old `totals`
 * keeps its fixed / shared / break-even fields; its variable, contribution and result are now the cascade's
 * (they used to leave out the reserve and the manual cost of material). What the old model split by source
 * (fees by method, commission by seller, cost of goods by type) stays as DETAIL: when a detail does not add up to
 * its cascade line (a fee recorded in another month, the owner's manual cost of material) the difference comes
 * as an explicit `adjust` figure instead of being hidden.
 */
/*
 * ── Guía en español (FD · 6-dic-2026) ──
 * Qué es: «de dónde sale cada cifra» del resultado del mes (pedido del dueño, 17-nov-2026): abre el mismo libro del resultado de la tienda
 *   (store-pnl.ts) en sus partes: ventas netas, costo de lo vendido, cargos de cobro por método, comisión de cada vendedor y cada partida
 *   de costo con lo que cargó este mes y cómo (frecuencia, por venta × ventas, parte de una compartida).
 * Regla: los totales se recalculan con `computePnl` a partir de estas mismas partes, así que el desglose suma a las tarjetas al centavo.
 *   Dólares con dos decimales; las partidas conservan sus campos para decir «$1,200 al mes» o «$50 a la semana × 52 ÷ 12».
 * Ruta: GET /admin/store-costs/breakdown (botón de las tarjetas de Resultado por tienda). Prueba: tests/pnl-breakdown.test.ts.
 */
import type { MedusaContainer } from "@medusajs/framework/types";
import { ContainerRegistrationKeys } from "@medusajs/framework/utils";
import type { Knex } from "@mikro-orm/knex";
import { bucketSum, entityWaterfall, loadLedger, percentRulesCents, sumFeesByStore, type EntityMonth } from "./financial-statement";
import type { Waterfall } from "./finance-waterfall";
import { STORE_COST_MODULE } from "../modules/store-cost";
import { computePnl, monthlyCharge, type CostItemLike, type Pnl } from "./store-costs";
import { tenant } from "./tenant";

const d = (cents: number) => Math.round(cents) / 100;

export interface BreakdownItem {
  id: string;
  description: string | null;
  category: string | null;
  tax_category: string | null;
  bucket: "fixed" | "variable" | "shared";
  per_sale: boolean;
  /** Where it belongs: a store's code, or null = shared among stores. */
  owner_store: string | null;
  amount: number;
  frequency: string;
  amortize_months: number | null;
  allocation_method: "sales" | "percent" | null;
  /** The item's whole monthly charge (all stores) this month, before any split. */
  month_total: number;
  /** What it charged the stores in view this month. */
  charged: number;
  /** charged ÷ month_total (a shared item's part); null when the item is not shared. */
  share_pct: number | null;
  /** Sales of the month it was multiplied by (per-sale items). */
  sales_count: number | null;
}

export interface PnlBreakdown {
  month: string;
  store: { id: string; code: string; name: string } | null;
  stores: Array<{ id: string; code: string; name: string; net_sales: number; sales_count: number; result: number; waterfall: Waterfall }>;
  /** F5: the cascade of the stores in view (the same account as the store result and the Estado mensual), dollars. */
  waterfall: Waterfall;
  sales: {
    gross: number;
    sales_tax: number;
    net: number;
    pos_net: number;
    web_net: number;
    taxable_net: number;
    exempt_net: number;
    shipping_income: number;
    count: number;
    avg_ticket: number | null;
  };
  /** `total` is the cascade's cost of goods; `adjust` = what the owner's manual material cost (and rounding) adds to the sum of the parts. */
  cogs: { frames: number; lenses: number; treatments: number; per_order: number; per_sale: number; adjust: number; total: number };
  /** `total` is the cascade's fee; `by_method` / `web` are the detail by payment date; `adjust` = fees of sales recorded in another month. */
  fees: { total: number; by_method: Array<{ method_code: string; amount: number; count: number }>; web: number; adjust: number };
  /** `total` is the cascade's commission; `adjust` = what it differs from the sum of the sellers (normally 0). */
  commissions: { total: number; sellers: Array<{ seller_code: string | null; net_sales: number; pct: number | null; commission: number }>; adjust: number };
  items: BreakdownItem[];
  totals: Pnl;
  /** Days of the month and how many are left (store calendar), for «per day to break even». */
  calendar: { days: number; left: number; is_current: boolean };
}

const pgOf = (c: MedusaContainer) => c.resolve<Knex>(ContainerRegistrationKeys.PG_CONNECTION);

/** Adds an entity's figures into the running total (cents). Pure. */
export function addEntity(acc: EntityMonth | null, e: EntityMonth): EntityMonth {
  if (!acc) return { ...e, cogs: { ...e.cogs }, costs: [...e.costs] };
  return {
    ...acc,
    net_sales: acc.net_sales + e.net_sales,
    web_net_sales: (acc.web_net_sales ?? (acc.channel === "web" ? acc.net_sales : 0)) + (e.web_net_sales ?? (e.channel === "web" ? e.net_sales : 0)),
    taxable_net_sales: (acc.taxable_net_sales ?? 0) + (e.taxable_net_sales ?? 0),
    shipping_income: (acc.shipping_income ?? 0) + (e.shipping_income ?? 0),
    sales_tax: acc.sales_tax + e.sales_tax,
    gross_sales: acc.gross_sales + e.gross_sales,
    sales_count: acc.sales_count + e.sales_count,
    cogs: {
      frames: acc.cogs.frames + e.cogs.frames,
      lenses: acc.cogs.lenses + e.cogs.lenses,
      treatments: acc.cogs.treatments + e.cogs.treatments,
      per_order: acc.cogs.per_order + e.cogs.per_order,
      per_sale: acc.cogs.per_sale + e.cogs.per_sale,
      total: acc.cogs.total + e.cogs.total,
    },
    payment_fees: acc.payment_fees + e.payment_fees,
    commissions: acc.commissions + e.commissions,
    costs: [...acc.costs, ...e.costs],
  };
}

function daysOf(month: string): number {
  const [y, m] = month.split("-").map(Number);
  return new Date(Date.UTC(y, m, 0)).getUTCDate();
}

export async function pnlBreakdown(container: MedusaContainer, month: string, storeIds: string[] | null, storeId: string | null): Promise<PnlBreakdown> {
  const view = storeId ? [storeId] : storeIds;
  const { ledger, shownStores } = await loadLedger(container, [month], view);
  const lm = ledger[0];
  const tz = tenant().timezone;

  // Payment fees by method: the till's rows of the month (same rule as the ledger,
  // sumFeesByStore). What the ledger has beyond them is the web gateway's fee.
  const ids = shownStores.map((s) => s.id);
  const first = `${month}-01`;
  const winFrom = new Date(Date.parse(`${first}T00:00:00Z`) - 2 * 86400_000);
  const winTo = new Date(Date.parse(`${month}-${String(daysOf(month)).padStart(2, "0")}T00:00:00Z`) + 3 * 86400_000);
  const pays = ids.length
    ? ((await pgOf(container)("pos_sale_payment as p")
        .leftJoin("pos_sale as s", "s.id", "p.sale_id")
        .whereNull("p.deleted_at")
        .whereIn("p.establishment_id", ids)
        .whereBetween("p.created_at", [winFrom, winTo])
        .select("p.establishment_id", "p.fee_cents", "p.created_at", "p.method_code", "s.status as sale_status")) as Array<Record<string, unknown>>)
    : [];
  const byMethod = new Map<string, Array<Record<string, unknown>>>();
  for (const p of pays) {
    const k = String(p.method_code ?? "other");
    (byMethod.get(k) ?? byMethod.set(k, []).get(k)!).push(p);
  }
  const methods: PnlBreakdown["fees"]["by_method"] = [];
  let tillFees = 0;
  for (const [method_code, rows] of byMethod) {
    const cents = [...sumFeesByStore(rows as never, month, tz).values()].reduce((a, b) => a + b, 0);
    const count = rows.filter((r) => r.sale_status !== "voided" && Number(r.fee_cents) > 0).length;
    if (!cents) continue;
    tillFees += cents;
    methods.push({ method_code, amount: d(cents), count });
  }
  methods.sort((a, b) => b.amount - a.amount);

  // Cost items of the books (what each one charged is read from the ledger inside `assembleBreakdown`).
  const svc = container.resolve(STORE_COST_MODULE) as { listCostItems: (f: unknown, o: unknown) => Promise<Array<Record<string, unknown>>> };
  const costRows = await svc.listCostItems({}, { take: 5000 });
  return assembleBreakdown({ month, lm, shownStores, storeId, methods, tillFees, costRows, tz, now: new Date() });
}

/** What `assembleBreakdown` needs: the ledger month and the three things read from the database besides it. */
export interface BreakdownInput {
  month: string;
  lm: { entities: ReadonlyMap<string, EntityMonth>; sellers: Array<{ seller_code: string | null; net_sales: number; pct: number | null; commission: number }> };
  shownStores: Array<{ id: string; code: string; name: string }>;
  storeId: string | null;
  /** Fees by payment method (till rows of the month) and their total, cents. */
  methods: PnlBreakdown["fees"]["by_method"];
  tillFees: number;
  /** Every cost item row of the books. */
  costRows: Array<Record<string, unknown>>;
  tz: string;
  now: Date;
}

/**
 * The breakdown of the month from a loaded ledger. PURE (no I/O): tests/pnl-breakdown.test.ts feeds it a `ledgerOf`
 * result and checks its `waterfall` against `monthPnlOf` and the Estado mensual, and that the parts add up to it.
 */
export function assembleBreakdown(input: BreakdownInput): PnlBreakdown {
  const { month, lm, shownStores, storeId, methods, tillFees, costRows, tz, now } = input;
  let all: EntityMonth | null = null;
  const shownEntities: EntityMonth[] = [];
  const perStore: PnlBreakdown["stores"] = [];
  for (const s of shownStores) {
    const e = lm.entities.get(s.id);
    if (!e) continue;
    all = addEntity(all, e);
    shownEntities.push(e);
    const p = computePnl({ net_sales: e.net_sales, shipping_income: e.shipping_income ?? 0, cogs: e.cogs.total, payment_fees: e.payment_fees, commissions: e.commissions, variable_manual: bucketSum(e, "variable"), fixed: bucketSum(e, "fixed"), shared: bucketSum(e, "shared") });
    const wf = entityWaterfall([e]);
    perStore.push({ id: s.id, code: s.code, name: s.name, net_sales: d(e.net_sales), sales_count: e.sales_count, result: wf.result ?? d(p.result), waterfall: wf });
  }
  const e: EntityMonth = all ?? { entity: "none", channel: "pos", net_sales: 0, sales_tax: 0, gross_sales: 0, sales_count: 0, cogs: { frames: 0, lenses: 0, treatments: 0, per_order: 0, per_sale: 0, total: 0 }, payment_fees: 0, commissions: 0, costs: [] };

  // Cost items with what they charged in view, and the whole of each item this month.
  const itemById = new Map(costRows.map((r) => [String(r.id), r]));
  const charged = new Map<string, { cents: number; bucket: BreakdownItem["bucket"]; per_sale: boolean }>();
  for (const c of e.costs) {
    if (!c.cents) continue;
    const cur = charged.get(c.item_id);
    if (cur) cur.cents += c.cents;
    else charged.set(c.item_id, { cents: c.cents, bucket: c.bucket, per_sale: c.per_sale });
  }
  const codeOf = new Map(shownStores.map((s) => [s.id, s.code]));
  const items: BreakdownItem[] = [];
  for (const [id, c] of charged) {
    const r = itemById.get(id);
    const like = r ? ({ ...r, amount_cents: Number(r.amount_cents) } as unknown as CostItemLike) : null;
    const owner = (r?.establishment_id as string | null) ?? null;
    const perSaleCount = c.per_sale ? (owner ? lm.entities.get(owner)?.sales_count ?? null : e.sales_count) : null;
    // A shared item's whole month: its charge before the split (per-sale shared: × the chain's sales).
    const monthTotal = like ? (c.per_sale ? Math.round(like.amount_cents) * (perSaleCount ?? 0) : monthlyCharge(like, month)) : c.cents;
    items.push({
      id,
      description: (r?.description as string | null) ?? null,
      category: (r?.category as string | null) ?? null,
      tax_category: (r?.tax_category as string | null) ?? null,
      bucket: c.bucket,
      per_sale: c.per_sale,
      owner_store: owner ? codeOf.get(owner) ?? null : null,
      amount: like ? d(like.amount_cents) : d(c.cents),
      frequency: String(r?.frequency ?? "monthly"),
      amortize_months: r?.amortize_months == null ? null : Number(r.amortize_months),
      allocation_method: owner ? null : ((r?.allocation as { method?: string } | null)?.method === "percent" ? "percent" : "sales"),
      month_total: d(monthTotal || c.cents),
      charged: d(c.cents),
      share_pct: !owner && monthTotal > 0 ? Math.round((c.cents / monthTotal) * 1000) / 10 : null,
      sales_count: perSaleCount,
    });
  }
  const order = { fixed: 0, variable: 1, shared: 2 } as const;
  items.sort((a, b) => order[a.bucket] - order[b.bucket] || b.charged - a.charged);

  const totals = computePnl({
    net_sales: e.net_sales,
    shipping_income: e.shipping_income ?? 0,
    cogs: e.cogs.total,
    payment_fees: e.payment_fees,
    commissions: e.commissions,
    variable_manual: bucketSum(e, "variable"),
    fixed: bucketSum(e, "fixed"),
    shared: bucketSum(e, "shared"),
    // FC-3: the break-even tab shows the cascade's break-even, like the Estado mensual (see breakEvenCents).
    // (summed over the stores themselves: `addEntity` does not merge the waterfall parts)
    percent_rules: percentRulesCents(shownEntities),
  });
  const web = e.web_net_sales ?? (e.channel === "web" ? e.net_sales : 0);
  // F5: THE cascade of what is in view — the very call `monthPnlOf` makes for the total column (store-pnl.ts).
  const wf = entityWaterfall(shownEntities);
  const cents = (v: number) => Math.round(v * 100);
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
  const isCurrent = today.startsWith(month);
  const days = daysOf(month);
  const store = storeId ? shownStores.find((s) => s.id === storeId) ?? null : null;

  return {
    month,
    store: store ? { id: store.id, code: store.code, name: store.name } : null,
    stores: perStore,
    waterfall: wf,
    sales: {
      gross: d(e.gross_sales),
      sales_tax: d(e.sales_tax),
      net: d(e.net_sales),
      pos_net: d(e.net_sales - web),
      web_net: d(web),
      taxable_net: d(e.taxable_net_sales ?? 0),
      exempt_net: d(e.net_sales - (e.taxable_net_sales ?? 0)),
      shipping_income: d(e.shipping_income ?? 0),
      count: e.sales_count,
      avg_ticket: e.sales_count ? d(Math.round(e.net_sales / e.sales_count)) : null,
    },
    cogs: {
      frames: d(e.cogs.frames), lenses: d(e.cogs.lenses), treatments: d(e.cogs.treatments), per_order: d(e.cogs.per_order), per_sale: d(e.cogs.per_sale),
      adjust: d(cents(wf.cogs) - e.cogs.total),
      total: wf.cogs,
    },
    fees: { total: wf.variable.payment_fee, by_method: methods, web: d(Math.max(0, e.payment_fees - tillFees)), adjust: d(cents(wf.variable.payment_fee) - e.payment_fees) },
    // `lm.sellers` is already in dollars (commissionsOf divides once): never d() again.
    commissions: {
      total: wf.variable.seller_commission,
      sellers: lm.sellers.map((s) => ({ seller_code: s.seller_code, net_sales: s.net_sales, pct: s.pct, commission: s.commission })).filter((s) => s.commission || s.net_sales),
      adjust: d(cents(wf.variable.seller_commission) - e.commissions),
    },
    items,
    totals: {
      ...totals,
      net_sales: d(totals.net_sales),
      shipping_income: d(totals.shipping_income),
      // The variable block, the margin and the result are the CASCADE's (the old `computePnl` left out the reserve).
      cogs: wf.cogs,
      payment_fees: wf.variable.payment_fee,
      commissions: wf.variable.seller_commission,
      variable_manual: wf.variable.manual,
      fixed: d(totals.fixed),
      shared: d(totals.shared),
      variable_total: wf.variable.total,
      contribution: wf.contribution,
      contribution_pct: wf.contribution_pct,
      fixed_total: d(totals.fixed_total),
      result: wf.result ?? d(totals.result),
      break_even: totals.break_even === null ? null : d(totals.break_even),
    },
    calendar: { days, left: isCurrent ? days - Number(today.slice(8, 10)) + 1 : 0, is_current: isCurrent },
  };
}
