import type { MedusaContainer } from "@medusajs/framework/types";
import { ContainerRegistrationKeys } from "@medusajs/framework/utils";
import type { Knex } from "@mikro-orm/knex";
import { commissionResolverOf } from "./commission-pct";
import { manualCostCents, readStoredSheet, type CostSheet } from "./costing";
import { loadShippingByOrder } from "./financial-statement";
import { gatewayOf, orderParts, percentRulesOf, waterfallDollars, type FactOrder, type Waterfall, type WaterfallCtx } from "./finance-waterfall";
import { profilesByUser } from "./staff-profile-data";
import { loadDefaultCommissionPct, type CostToggleRow } from "./store-cost-toggle";
import type { CostRule } from "./costing";

/**
 * I/O of the single account (lib/finance-waterfall.ts) for the routes that
 * start from an order of the board (the order's cost sheet and the cost
 * summary): it reads the order's sale_fact lines, the fees recorded with its
 * payments and its delivery, so the order is accounted exactly as the books
 * account it.
 */

const pgOf = (c: MedusaContainer) => c.resolve<Knex>(ContainerRegistrationKeys.PG_CONNECTION);

export interface OrderFacts extends FactOrder {
  establishment_id: string | null;
}

/** The facts of the orders (active lines only). Orders without facts are absent. */
export async function loadOrderFacts(container: MedusaContainer, orderIds: readonly string[]): Promise<Map<string, OrderFacts>> {
  const out = new Map<string, OrderFacts>();
  const ids = [...new Set(orderIds.filter(Boolean))];
  if (!ids.length) return out;
  const pg = pgOf(container);
  const saleOf = new Map<string, string>();
  for (let i = 0; i < ids.length; i += 1000) {
    const rows = (await pg("sale_fact")
      .whereNull("deleted_at")
      .where("status", "active")
      .whereIn("order_id", ids.slice(i, i + 1000))
      .select("order_id", "sale_id", "channel", "establishment_id", "seller_id", "seller_code", "total_cents", "tax_cents")) as Array<Record<string, unknown>>;
    for (const r of rows) {
      const id = String(r.order_id);
      const cur = out.get(id) ?? { channel: String(r.channel), establishment_id: (r.establishment_id as string | null) ?? null, lines: [], shipping_cents: 0, recorded_fee_cents: 0, cogs_cents: 0 };
      cur.lines.push({ total_cents: Number(r.total_cents) || 0, tax_cents: Number(r.tax_cents) || 0, seller_id: (r.seller_id as string | null) ?? null, seller_code: (r.seller_code as string | null) ?? null });
      out.set(id, cur);
      if (r.sale_id) saleOf.set(String(r.sale_id), id);
    }
  }
  const saleIds = [...saleOf.keys()];
  for (let i = 0; i < saleIds.length; i += 1000) {
    const rows = (await pg("pos_sale_payment").whereNull("deleted_at").whereIn("sale_id", saleIds.slice(i, i + 1000)).groupBy("sale_id").select("sale_id", pg.raw("COALESCE(SUM(fee_cents), 0)::bigint AS fee"))) as Array<Record<string, unknown>>;
    for (const r of rows) {
      const o = out.get(saleOf.get(String(r.sale_id)) as string);
      if (o) o.recorded_fee_cents += Number(r.fee) || 0;
    }
  }
  const webIds = [...out.entries()].filter(([, o]) => o.channel === "web").map(([id]) => id);
  if (webIds.length) {
    const ship = await loadShippingByOrder(pg, webIds).catch(() => new Map<string, number>());
    for (const id of webIds) (out.get(id) as OrderFacts).shipping_cents = ship.get(id) ?? 0;
  }
  return out;
}

/** The seller % resolver every screen uses (profile, seller record, owner's default). */
export async function commissionResolverFor(container: MedusaContainer, sellerIds: readonly (string | null)[], sellerByCode: Map<string, { commission_pct: number }>) {
  const ids = [...new Set(sellerIds.filter((v): v is string => Boolean(v)))];
  const [profiles, defaultPct] = await Promise.all([profilesByUser(container, ids), loadDefaultCommissionPct(container)]);
  return commissionResolverOf(profiles, sellerByCode, defaultPct);
}

/** What the sheet of a board order needs to become a waterfall. */
export interface BoardOrderLike {
  id: string;
  total?: unknown;
  tax_total?: unknown;
  establishment_id?: string | null;
  seller_code?: string | null;
}

export interface WaterfallEnv {
  rules: CostRule[];
  toggles: readonly CostToggleRow[];
  facts: Map<string, OrderFacts>;
  pctOf: WaterfallCtx["pctOf"];
  sellerByCode: Map<string, { commission_pct: number }>;
}

export async function waterfallEnv(
  container: MedusaContainer,
  costing: { rules: CostRule[]; toggles: CostToggleRow[]; sellerByCode: Map<string, { commission_pct: number }> },
  orderIds: readonly string[]
): Promise<WaterfallEnv> {
  // Best effort, like the sheet's other readers: without facts each order falls back on its own totals (`source: "order"`).
  let facts = new Map<string, OrderFacts>();
  let pctOf: WaterfallCtx["pctOf"] = () => null;
  try {
    facts = await loadOrderFacts(container, orderIds);
    const sellerIds = [...facts.values()].flatMap((f) => f.lines.map((l) => l.seller_id));
    pctOf = await commissionResolverFor(container, sellerIds, costing.sellerByCode);
  } catch {
    facts = new Map();
  }
  return { rules: costing.rules, toggles: costing.toggles, facts, pctOf, sellerByCode: costing.sellerByCode };
}

/**
 * Waterfall of one board order. `sheet` supplies the cost of lo vendido
 * (`materials_total`, manual override included). Without facts (the sale was
 * never projected) the order's own totals stand in, flagged `source: "order"`.
 */
export function waterfallOfOrder(order: BoardOrderLike, sheet: Pick<CostSheet, "materials_total">, env: WaterfallEnv): { waterfall: Waterfall; parts: ReturnType<typeof orderParts> } {
  const storeId = order.establishment_id ?? null;
  const ctx: WaterfallCtx = { pctOf: env.pctOf, gateway: gatewayOf(env.rules), percentRules: percentRulesOf(env.rules, storeId, env.toggles) };
  const cogs = Math.round(sheet.materials_total * 100);
  const f = env.facts.get(order.id);
  if (f) {
    const parts = orderParts({ ...f, cogs_cents: cogs }, ctx);
    return { parts, waterfall: waterfallDollars(parts, { source: "sale_fact" }) };
  }
  const total = Math.round((Number(order.total) || 0) * 100);
  const tax = Math.round((Number(order.tax_total) || 0) * 100);
  const code = order.seller_code ?? null;
  const pct = code ? env.sellerByCode.get(code)?.commission_pct ?? null : null;
  const parts = orderParts({ channel: "web", lines: [{ total_cents: total, tax_cents: tax, seller_id: null, seller_code: code }], shipping_cents: 0, recorded_fee_cents: 0, cogs_cents: cogs }, { ...ctx, pctOf: () => pct });
  return { parts, waterfall: waterfallDollars(parts, { source: "order" }) };
}

/** Manual material cost of orders (metadata.cost_sheet), cents by order id. Orders without one are absent. */
export async function loadCostOverrides(container: MedusaContainer, orderIds: readonly string[]): Promise<Map<string, number>> {
  const out = new Map<string, number>();
  const ids = [...new Set(orderIds.filter(Boolean))];
  const pg = pgOf(container);
  for (let i = 0; i < ids.length; i += 1000) {
    const rows = (await pg("order").whereIn("id", ids.slice(i, i + 1000)).whereRaw("metadata ? 'cost_sheet'").select("id", pg.raw("metadata->'cost_sheet' AS sheet"))) as Array<{ id: string; sheet: unknown }>;
    for (const r of rows) {
      const stored = readStoredSheet({ cost_sheet: r.sheet } as Record<string, unknown>);
      const c = manualCostCents(stored);
      if (c !== null) out.set(String(r.id), c);
    }
  }
  return out;
}
