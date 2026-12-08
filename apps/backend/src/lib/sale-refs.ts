/*
 * ── Guía en español (F16 · 6-dic-2026) ──
 * Qué es: lectura mínima del «número de pedido» (display_id de Medusa) y del ticket de una venta, para las filas de desglose
 *   (Estado de tienda: anulaciones pedidas y reclamaciones a aseguradoras; Panel de ventas: lo que deben las aseguradoras).
 * Solo lectura: una consulta por tabla (`pos_sale`, `order`), por lotes (no una por fila). Si falla o no encuentra, devuelve
 *   `null` en ese campo: un desglose nunca debe tumbar la pantalla por no poder rotular una fila.
 * Privacidad: solo número de ticket y de pedido; ni paciente, ni receta, ni datos de salud.
 */
import type { Knex } from "@mikro-orm/knex";

/** How a sale is named on screen: the till's ticket number and Medusa's order number (null when unknown). */
export interface SaleRef {
  number: string | null;
  display_id: number | null;
}

const uniq = (list: ReadonlyArray<string | null | undefined>): string[] => [...new Set(list.filter((v): v is string => Boolean(v)))];

/** Medusa's `display_id` of each order id (orders not found are absent). Never throws. */
export async function displayIdsOfOrders(pg: Knex, orderIds: ReadonlyArray<string | null | undefined>): Promise<Map<string, number>> {
  const ids = uniq(orderIds);
  if (!ids.length) return new Map();
  try {
    const rows = (await pg("order").whereIn("id", ids).select("id", "display_id")) as Array<{ id: string; display_id: number | string | null }>;
    return new Map(rows.filter((r) => r.display_id != null).map((r) => [String(r.id), Number(r.display_id)]));
  } catch {
    return new Map();
  }
}

/** The ticket number and order number of each till sale id (sales not found are absent). Never throws. */
export async function saleRefsOf(pg: Knex, saleIds: ReadonlyArray<string | null | undefined>): Promise<Map<string, SaleRef>> {
  const ids = uniq(saleIds);
  if (!ids.length) return new Map();
  try {
    const sales = (await pg("pos_sale").whereIn("id", ids).select("id", "number", "order_id")) as Array<{ id: string; number: string | null; order_id: string | null }>;
    const display = await displayIdsOfOrders(pg, sales.map((s) => s.order_id));
    return new Map(sales.map((s) => [String(s.id), { number: s.number ?? null, display_id: s.order_id ? display.get(String(s.order_id)) ?? null : null }]));
  } catch {
    return new Map();
  }
}
