import type { Knex } from "@mikro-orm/knex";

/**
 * The one place that rewrites a sold order line (F27 corrections and the store frame's cost, lib/store-frame-cost.ts).
 * Medusa keeps the line twice — `order_line_item` and `order_item`, and `query.graph` reads the latter first — so both are
 * written, in the caller's transaction. `columns` are catalog fields of `order_line_item`; `unitPrice` moves the money.
 */
export async function writeSaleLine(
  trx: Knex.Transaction,
  o: { orderId: string; lineId: string; metadata: Record<string, unknown>; columns?: Record<string, unknown>; unitPrice?: number; now: Date }
): Promise<void> {
  const shared = {
    ...(o.unitPrice === undefined
      ? {}
      : { unit_price: o.unitPrice, raw_unit_price: JSON.stringify({ value: String(o.unitPrice), precision: 20 }), compare_at_unit_price: null, raw_compare_at_unit_price: null }),
    metadata: JSON.stringify(o.metadata),
    updated_at: o.now,
  };
  await trx("order_line_item").where({ id: o.lineId }).update({ ...o.columns, ...shared });
  await trx("order_item").where({ item_id: o.lineId, order_id: o.orderId }).whereNull("deleted_at").update(shared);
}
