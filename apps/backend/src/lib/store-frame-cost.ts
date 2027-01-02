import type { MedusaContainer } from "@medusajs/framework/types";
import { ContainerRegistrationKeys } from "@medusajs/framework/utils";
import { cleanStoreFrameCost } from "./pos";
import { writeSaleLine } from "./sale-line-write";

/**
 * What the shop paid for a store frame that is not in the catalog (T09).
 *
 * The figure is typed at the till (`lib/pos.ts` cleanStoreFrame) and lives in
 * the line's metadata, `metadata.store_frame.cost_cents` (integer cents, 0 is a
 * real value). It is INTERNAL: receipts, tickets and e-mails read the line's
 * metadata field by field and never copy it (lib/pos-documents.ts), the sale
 * list does not select it, and only people with costs.view / costs.manage get
 * it from the sale detail.
 *
 * House rule (lib/frame-cost.ts): an unknown cost is `null` and reads «costo sin
 * definir», never 0. A sale recorded before this field existed has no
 * `cost_cents`; `POST /admin/pos/sales/:id/store-frame-cost` fills it in later.
 */

/**
 * The cost (cents) a line's metadata carries, or null when it is not a store
 * frame, has none, or holds something that is not a whole, non-negative number
 * of cents. Pure.
 */
export function storeFrameCostCents(metadata: Record<string, unknown> | null | undefined): number | null {
  if (!metadata || metadata["kind"] !== "store-frame") return null;
  const sf = metadata["store_frame"];
  if (!sf || typeof sf !== "object" || Array.isArray(sf)) return null;
  const v = (sf as Record<string, unknown>)["cost_cents"];
  return typeof v === "number" && Number.isSafeInteger(v) && v >= 0 ? v : null;
}

/**
 * SQL twin of `storeFrameCostCents` for the readers of `sale_fact` (the
 * projection keeps no cost column — no migration —, so the cost is read from
 * the order line the fact points at). Same rule: only a whole number of cents
 * of a `store-frame` line; anything else is NULL ("sin definir"). It is a
 * correlated subquery on the table named exactly `sale_fact` (no alias).
 */
export const STORE_FRAME_COST_SQL =
  "(SELECT CASE WHEN li.metadata->>'kind' = 'store-frame' AND (li.metadata->'store_frame'->>'cost_cents') ~ '^[0-9]{1,15}$' " +
  "THEN (li.metadata->'store_frame'->>'cost_cents')::bigint END FROM order_line_item li WHERE li.id = sale_fact.line_item_id LIMIT 1)";

type Pg = import("@mikro-orm/knex").Knex;

async function storeFrameLine(pg: Pg, orderId: string): Promise<{ id: string; metadata: Record<string, unknown> | null } | undefined> {
  return (await pg("order_line_item as li")
    .join("order_item as oi", "oi.item_id", "li.id")
    .where("oi.order_id", orderId)
    .whereNull("li.deleted_at")
    .whereRaw(`li.metadata->>'kind' = 'store-frame'`)
    .first("li.id", "li.metadata")) as { id: string; metadata: Record<string, unknown> | null } | undefined;
}

/**
 * The store frame of a sale and its cost, for the sale detail: `null` when the
 * sale has no store frame (nothing to show), otherwise `{ cost_cents }` with
 * `cost_cents` null while it is undefined. Best effort: a read that fails is
 * "nothing to show" so the sale still opens.
 */
export async function getSaleStoreFrameCost(container: MedusaContainer, sale: { order_id: string | null }): Promise<{ cost_cents: number | null } | null> {
  if (!sale.order_id) return null;
  try {
    const pg = container.resolve<Pg>(ContainerRegistrationKeys.PG_CONNECTION);
    const line = await storeFrameLine(pg, sale.order_id);
    return line ? { cost_cents: storeFrameCostCents(line.metadata) } : null;
  } catch {
    return null;
  }
}

/**
 * Writes the cost of the sale's store frame after it was recorded
 * (`POST /admin/pos/sales/:id/store-frame-cost`). The cost is REQUIRED here
 * (0 allowed, blank/absent/negative not): the point is to replace "sin
 * definir" with a real figure. Reasons: `bad_store_frame_cost` (422),
 * `no_store_frame` (404, the sale has none).
 */
export async function setSaleStoreFrameCost(
  container: MedusaContainer,
  sale: { id: string; order_id: string | null },
  cost: unknown
): Promise<{ cost_cents: number; previous_cents: number | null } | { reason: string; status: number }> {
  const clean = cleanStoreFrameCost(cost);
  if ("reason" in clean || clean.cost_cents === null) return { reason: "bad_store_frame_cost", status: 422 };
  if (!sale.order_id) return { reason: "no_store_frame", status: 404 };
  const pg = container.resolve<Pg>(ContainerRegistrationKeys.PG_CONNECTION);
  const line = await storeFrameLine(pg, sale.order_id);
  if (!line) return { reason: "no_store_frame", status: 404 };
  const previous = storeFrameCostCents(line.metadata);
  // The one place that rewrites a sold line (lib/sale-line-write.ts), on the metadata as it is under the lock.
  await pg.transaction(async (trx) => {
    const now = (await trx("order_line_item").where({ id: line.id }).forUpdate().first("metadata")) as { metadata: Record<string, unknown> | null } | undefined;
    const metadata = now?.metadata ?? line.metadata ?? {};
    const sf = metadata.store_frame as Record<string, unknown> | null | undefined;
    await writeSaleLine(trx, { orderId: sale.order_id!, lineId: line.id, metadata: { ...metadata, store_frame: { ...(sf ?? {}), cost_cents: clean.cost_cents } }, now: new Date() });
  });
  return { cost_cents: clean.cost_cents, previous_cents: previous };
}
