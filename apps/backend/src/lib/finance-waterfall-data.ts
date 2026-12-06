/*
 * ── Guía en español (FD · 6-dic-2026) ──
 * Qué es: la capa que LEE datos y arma lo que finance-waterfall.ts necesita (la cascada T18/T19/T21 es pura; esta carga).
 *   Hechos de los pedidos (sale_fact / líneas activas), resolvedor de comisiones, artículos «por venta» de las tiendas (T19), costos
 *   manuales de los pedidos (`metadata.cost_sheet`) y el entorno (`waterfallEnv`) con el que `waterfallOfOrder` produce la cascada
 *   de UN pedido igual en todas las rutas.
 * Reglas: la tienda con la que se costea un pedido es siempre la misma (`orderStoreId`: la de la venta; para la web, la tienda en línea);
 *   si una lectura falla, las hojas «degradan» (quedan sin ese dato) en vez de romper la pantalla; las ventas sin hechos no aparecen.
 * Quién lo usa: /admin/costing/orders/:id, /admin/costing/summary, /admin/finance/reconcile, financial-statement.ts,
 *   sales-insights.ts y start-map.ts (Ejecutivo).
 * Relacionados: finance-waterfall.ts (la cuenta), store-per-sale.ts (qué artículos lleva una venta), costing.ts (hoja de costos),
 *   commission-pct.ts (porcentaje del vendedor), online-store.ts.
 */
import type { MedusaContainer } from "@medusajs/framework/types";
import { ContainerRegistrationKeys } from "@medusajs/framework/utils";
import type { Knex } from "@mikro-orm/knex";
import { commissionResolverOf } from "./commission-pct";
import { dayKey, manualCostCents, readStoredSheet, type CostLine, type CostSheet } from "./costing";
import { onlineStoreId } from "./online-store";
import { STORE_COST_MODULE } from "../modules/store-cost";
import type StoreCostModuleService from "../modules/store-cost/service";
import { PER_SALE_KEY_PREFIX, perSaleFor, perSaleVerdict, saleStoreId, type PerSaleItem, type PerSaleResult } from "./store-per-sale";
import { tenant } from "./tenant";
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
  /** sale_fact.category of each active line (frame | case | own_frame): what decides the store's per-sale items (T19). */
  categories: string[];
  /** Local day of the sale (the books' month). */
  sold_date_local: string;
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
      .select("order_id", "sale_id", "channel", "establishment_id", "seller_id", "seller_code", "total_cents", "tax_cents", "category", "sold_date_local")) as Array<Record<string, unknown>>;
    for (const r of rows) {
      const id = String(r.order_id);
      const cur = out.get(id) ?? { channel: String(r.channel), establishment_id: (r.establishment_id as string | null) ?? null, lines: [], shipping_cents: 0, recorded_fee_cents: 0, cogs_cents: 0, categories: [], sold_date_local: String(r.sold_date_local ?? "") };
      cur.lines.push({ total_cents: Number(r.total_cents) || 0, tax_cents: Number(r.tax_cents) || 0, seller_id: (r.seller_id as string | null) ?? null, seller_code: (r.seller_code as string | null) ?? null });
      cur.categories.push(String(r.category ?? "frame"));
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
  /** "pos" | "web" (BoardOrder.channel). */
  channel?: string | null;
  created_at?: unknown;
  items?: Array<{ own_frame?: boolean; brand_slug?: string | null }>;
}

export interface WaterfallEnv {
  rules: CostRule[];
  toggles: readonly CostToggleRow[];
  facts: Map<string, OrderFacts>;
  pctOf: WaterfallCtx["pctOf"];
  sellerByCode: Map<string, { commission_pct: number }>;
  /** T19: the store's per-sale cost items, loaded ONCE for the whole window. */
  perSaleItems: PerSaleItem[];
  /** The online store (a web order is costed as that store's sale, as the books do); null = none. */
  onlineStoreId: string | null;
}

/** The store an order is costed with in every path: the sale's own (web: the online store). */
export function orderStoreId(order: Pick<BoardOrderLike, "channel" | "establishment_id">, env: Pick<WaterfallEnv, "onlineStoreId">): string | null {
  return saleStoreId(order.channel ?? (order.establishment_id ? "pos" : "web"), order.establishment_id ?? null, env.onlineStoreId);
}

/** Cost items of the chain; the per-sale ones are what T19 reads. A failed read leaves none (the sheets degrade like the other readers). */
export async function loadAllCostItems(container: MedusaContainer): Promise<PerSaleItem[]> {
  try {
    const rows = (await container.resolve<StoreCostModuleService>(STORE_COST_MODULE).listCostItems({}, { take: 5000 })) as unknown as Array<Record<string, unknown>>;
    return rows.filter((r) => !r["deleted_at"]).map((r) => ({ ...(r as unknown as PerSaleItem), amount_cents: Number(r["amount_cents"]) }));
  } catch {
    return [];
  }
}

export async function loadPerSaleItems(container: MedusaContainer): Promise<PerSaleItem[]> {
  return (await loadAllCostItems(container)).filter((it) => it.per_sale === true);
}

/** The per-sale items an order carries (T19), with the store and month used. The books' facts first; the order's own items as fallback. */
export function storePerSaleOf(order: BoardOrderLike, env: Pick<WaterfallEnv, "facts" | "perSaleItems" | "onlineStoreId"> & { toggles?: WaterfallEnv["toggles"] }): PerSaleResult & { store_id: string | null; month: string } {
  const f = env.facts.get(order.id);
  const store = f ? saleStoreId(f.channel, order.establishment_id ?? f.establishment_id, env.onlineStoreId) : orderStoreId(order, env);
  const day = f?.sold_date_local || dayKey(order.created_at, tenant().timezone);
  const month = day.slice(0, 7);
  const categories = f ? f.categories : (order.items ?? []).map((i) => (i.own_frame ? "own_frame" : i.brand_slug === "case" ? "case" : "frame"));
  return { ...perSaleFor(env.perSaleItems, store, month, perSaleVerdict(categories), env.toggles ?? []), store_id: store, month };
}

/** Per-sale lines of a sheet, cents. */
export const perSaleCentsOfLines = (lines: readonly Pick<CostLine, "key" | "subtotal">[] | undefined): number =>
  Math.round((lines ?? []).filter((l) => l.key.startsWith(PER_SALE_KEY_PREFIX)).reduce((a, l) => a + l.subtotal, 0) * 100);

export async function waterfallEnv(
  container: MedusaContainer,
  costing: { rules: CostRule[]; toggles: CostToggleRow[]; sellerByCode: Map<string, { commission_pct: number }> },
  orderIds: readonly string[]
): Promise<WaterfallEnv> {
  // Best effort, like the sheet's other readers: without facts each order falls back on its own totals (`source: "order"`).
  let facts = new Map<string, OrderFacts>();
  const [perSaleItems, online] = await Promise.all([loadPerSaleItems(container), onlineStoreId(container).catch(() => null)]);
  let pctOf: WaterfallCtx["pctOf"] = () => null;
  try {
    facts = await loadOrderFacts(container, orderIds);
    const sellerIds = [...facts.values()].flatMap((f) => f.lines.map((l) => l.seller_id));
    pctOf = await commissionResolverFor(container, sellerIds, costing.sellerByCode);
  } catch {
    facts = new Map();
  }
  return { rules: costing.rules, toggles: costing.toggles, facts, pctOf, sellerByCode: costing.sellerByCode, perSaleItems, onlineStoreId: online };
}

/**
 * Waterfall of one board order. `sheet` supplies the cost of lo vendido
 * (`materials_total`, manual override included). Without facts (the sale was
 * never projected) the order's own totals stand in, flagged `source: "order"`.
 */
export function waterfallOfOrder(order: BoardOrderLike, sheet: Pick<CostSheet, "materials_total"> & { lines?: CostLine[]; frames_skipped?: CostLine[] }, env: WaterfallEnv): { waterfall: Waterfall; parts: ReturnType<typeof orderParts> } {
  const storeId = orderStoreId(order, env);
  const ctx: WaterfallCtx = { pctOf: env.pctOf, gateway: gatewayOf(env.rules), percentRules: percentRulesOf(env.rules, storeId, env.toggles) };
  const cogs = Math.round(sheet.materials_total * 100);
  const f = env.facts.get(order.id);
  // T19: the sheet already carries the per-sale lines (the routes pass `store_per_sale` to computeCostSheet): `cogs` includes them.
  const perSale = perSaleCentsOfLines(sheet.lines);
  const skip = storePerSaleOf(order, env).skip;
  const frameSkipped = (sheet.frames_skipped ?? []).filter((l) => l.key !== "frame:own-frame");
  const frameCents = Math.round(frameSkipped.reduce((a, l) => a + l.subtotal, 0) * 100);
  if (f) {
    const parts = orderParts({ ...f, cogs_cents: cogs, per_sale_cents: perSale, per_sale_skip: skip, frame_skipped_cents: frameCents, frame_skipped_sale: frameSkipped.length > 0 }, ctx);
    return { parts, waterfall: waterfallDollars(parts, { source: "sale_fact" }) };
  }
  const total = Math.round((Number(order.total) || 0) * 100);
  const tax = Math.round((Number(order.tax_total) || 0) * 100);
  const code = order.seller_code ?? null;
  const pct = code ? env.sellerByCode.get(code)?.commission_pct ?? null : null;
  const parts = orderParts({ channel: "web", lines: [{ total_cents: total, tax_cents: tax, seller_id: null, seller_code: code }], shipping_cents: 0, recorded_fee_cents: 0, cogs_cents: cogs, per_sale_cents: perSale, per_sale_skip: skip, frame_skipped_cents: frameCents, frame_skipped_sale: frameSkipped.length > 0 }, { ...ctx, pctOf: () => pct });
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
