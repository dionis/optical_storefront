/*
 * ── Guía en español (FD · 6-dic-2026) ──
 * Qué es: decide qué artículos «por venta» de Costos de tienda (estuche, líquido limpiador, bolsa…) lleva CADA venta. Son material que se
 *   entrega con la venta, así que son costo de lo vendido de ESA venta (línea 4 de la cascada) y no un gasto variable mensual (T19).
 * Reglas: lo lleva si el artículo está activo, es `per_sale`, está vigente en el MES de la venta, pertenece a la tienda de la venta (o a
 *   ninguna: compartido, se cobra en cada tienda sobre las ventas de esa tienda) y la venta tiene tienda (la de caja o la tienda en
 *   línea; una web sin tienda en línea configurada no lleva nada). Si el artículo se apaga por tienda o es armazón propio, la venta lo
 *   salta y el veredicto dice por qué (ITEM_OFF_REASON, OWN_FRAME_REASON, NO_FRAME_REASON).
 * Quién lo usa: finance-waterfall-data.ts, financial-statement.ts, sales-insights.ts y las rutas /admin/costing/orders/:id y
 *   /admin/finance/reconcile. Es puro: lo comparten el libro, el Ejecutivo, la ficha del pedido y el resumen de costos.
 * Prueba: tests/finance-waterfall-parity.test.ts.
 */
import { inValidity, monthlyCharge, perSaleCharge, type CostItemLike } from "./store-costs";
import { isEnabled, type CostToggleRow } from "./store-cost-toggle";

/**
 * T19 — the store's «por venta» items (Costos de tienda, `per_sale: true`: estuche, líquido limpiador, bolsa…)
 * are MATERIAL handed over with a sale, so they are cost of goods of THAT sale (line 4 of the cascade, lib/finance-waterfall.ts),
 * not a monthly variable expense. One pure place decides which of them a sale carries; the books, the Executive,
 * the order sheet and the cost summary all call it.
 *
 * A sale carries an item when ALL of this holds (the same rules the books charged per month until T19, per sale):
 *  - the item is active and per_sale, inside its validity (read by MONTH, `inValidity`) in the month of the sale;
 *  - the item belongs to the sale's store, or to no store (shared: charged in every store, on that store's own sales);
 *  - the sale has a store: a till sale's, or the online store's for a web order. A web order with no online store
 *    configured carries nothing (as the books never charged the «web» entity);
 *  - the sale includes a frame that THE STORE sells (catalog or «montura de la tienda fuera de catálogo»).
 *    A patient's own frame (sale_fact.category `own_frame`, line metadata.kind `own-frame`) gets no case and no
 *    cleaner; neither does a sale of accessories only (category `case`) or with no frame at all.
 * The kind (fixed/variable) of the item does not matter: `per_sale` decides. The store's «Se cobra» switch of the item
 * (store_cost_toggle, ref_kind `cost`) is read here and in the books' monthly items: an item switched off in a store is not charged there.
 */

export type PerSaleVerdict = "applies" | "own_frame" | "no_frame";

export const ITEM_OFF_REASON = "Apagado en esta tienda";
export const OWN_FRAME_REASON = "El cliente trajo su montura: no se entrega estuche ni limpiador";
export const NO_FRAME_REASON = "La venta no incluye montura de la tienda: no se entrega estuche ni limpiador";
export const PER_SALE_BASIS = "Costo por venta de la tienda (Costos de tienda)";
export const PER_SALE_KEY_PREFIX = "store_per_sale:";

/** Whether a sale's line categories (sale_fact.category: frame | case | own_frame) include a frame the store sells. Pure. */
export function perSaleVerdict(categories: ReadonlyArray<string | null | undefined>): PerSaleVerdict {
  if (categories.some((c) => c !== "own_frame" && c !== "case")) return "applies";
  return categories.some((c) => c === "own_frame") ? "own_frame" : "no_frame";
}

export interface PerSaleItem extends CostItemLike {
  id: string;
  description?: string | null;
}

export interface PerSaleApplied {
  item_id: string;
  label: string;
  cents: number;
}

export interface PerSaleSkipped extends PerSaleApplied {
  reason: "own_frame" | "no_frame" | "item_off";
  reason_text: string;
}

export interface PerSaleResult {
  applied: PerSaleApplied[];
  skipped: PerSaleSkipped[];
  total: number;
  /** Set when something that would have applied was left out for the sale's frame (counted once per sale). */
  skip: "own_frame" | "no_frame" | null;
}

const labelOf = (it: PerSaleItem) => String(it.description ?? "").trim() || "Costo por venta";

/** The per-sale items a sale of `storeId` in `month` (YYYY-MM) carries. Pure; integer cents. */
export function perSaleFor(items: readonly PerSaleItem[] | undefined, storeId: string | null | undefined, month: string, verdict: PerSaleVerdict, toggles: readonly CostToggleRow[] = []): PerSaleResult {
  const out: PerSaleResult = { applied: [], skipped: [], total: 0, skip: null };
  if (!items?.length || !storeId) return out;
  for (const it of items) {
    if (!it.per_sale || it.active === false) continue;
    if (it.establishment_id && it.establishment_id !== storeId) continue;
    if (!inValidity(it, month)) continue;
    const cents = perSaleCharge(it, month, 1);
    if (!cents) continue;
    const row = { item_id: it.id, label: labelOf(it), cents };
    if (!isEnabled(it.id, storeId, toggles as CostToggleRow[], "cost")) {
      out.skipped.push({ ...row, reason: "item_off", reason_text: ITEM_OFF_REASON });
      continue;
    }
    if (verdict === "applies") {
      out.applied.push(row);
      out.total += cents;
    } else {
      out.skipped.push({ ...row, reason: verdict, reason_text: verdict === "own_frame" ? OWN_FRAME_REASON : NO_FRAME_REASON });
      out.skip = verdict;
    }
  }
  return out;
}

/** The store a sale is costed with: a till sale's own; a web order's is the online store (null when there is none). */
export function saleStoreId(channel: string | null | undefined, establishmentId: string | null | undefined, onlineStoreId: string | null | undefined): string | null {
  return channel === "web" ? onlineStoreId ?? null : establishmentId ?? null;
}

/**
 * For the auditor: the cost items switched off («Se cobra» off) in each store, with what they would be worth in the month:
 * a per-sale item × that store's sales, any other item its monthly charge (a shared item: its whole charge, not the store's share).
 */
export function itemsOffByStore(
  items: ReadonlyArray<CostItemLike & { id: string }>,
  toggles: readonly CostToggleRow[],
  storeIds: readonly string[],
  month: string,
  salesByStore: ReadonlyMap<string, number>
): Record<string, { count: number; monthly_equivalent: number; items: Array<{ id: string; per_sale: boolean; monthly_equivalent: number }> }> {
  const out: ReturnType<typeof itemsOffByStore> = {};
  for (const store of storeIds) {
    const list: Array<{ id: string; per_sale: boolean; monthly_equivalent: number }> = [];
    for (const it of items) {
      if (it.active === false || (it.establishment_id && it.establishment_id !== store)) continue;
      if (isEnabled(it.id, store, toggles as CostToggleRow[], "cost")) continue;
      const cents = it.per_sale ? perSaleCharge(it, month, 1) * (salesByStore.get(store) ?? 0) : monthlyCharge(it, month);
      list.push({ id: it.id, per_sale: Boolean(it.per_sale), monthly_equivalent: cents / 100 });
    }
    out[store] = { count: list.length, monthly_equivalent: Math.round(list.reduce((a, x) => a + x.monthly_equivalent, 0) * 100) / 100, items: list };
  }
  return out;
}
