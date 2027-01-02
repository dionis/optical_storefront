/** F27 · reading a sale's corrections of articles (written by lib/sale-lines-correction-data.ts). Light: the print documents use it. */
import type { MedusaContainer } from "@medusajs/framework/types";
import { ContainerRegistrationKeys } from "@medusajs/framework/utils";
import type { Knex } from "@mikro-orm/knex";
import { staffNames } from "./late-entries";
import type { Change } from "./sale-lines-correction";

export interface SaleCorrectionEntry {
  at: string;
  /** Name of who corrected; null when unknown. */
  by: string | null;
  reason: string;
  note: string | null;
  before_total: number;
  after_total: number;
  changes: Array<{ es: string; en: string }>;
}

type Row = Record<string, unknown>;
const rowsOf = async (container: MedusaContainer, saleId: string): Promise<Row[]> => {
  const pg = container.resolve<Knex>(ContainerRegistrationKeys.PG_CONNECTION);
  return (await pg("pos_sale_correction").where({ sale_id: saleId }).whereNull("deleted_at").orderBy("created_at", "asc").select("actor_id", "reason", "note", "before_total_cents", "after_total_cents", "changes", "created_at")) as Row[];
};

/** The history of a sale, oldest first. Cost changes only for people who see costs. [] when it cannot be read. */
export async function saleCorrections(container: MedusaContainer, saleId: string, seesCosts: boolean): Promise<SaleCorrectionEntry[]> {
  try {
    const rows = await rowsOf(container, saleId);
    if (!rows.length) return [];
    const pg = container.resolve<Knex>(ContainerRegistrationKeys.PG_CONNECTION);
    const names = await staffNames(container, pg, [...new Set(rows.map((r) => String(r.actor_id ?? "")).filter(Boolean))]);
    return rows.map((r) => ({
      at: new Date(r.created_at as string).toISOString(),
      by: names.get(String(r.actor_id ?? "")) ?? null,
      reason: String(r.reason),
      note: (r.note as string | null) ?? null,
      before_total: Number(r.before_total_cents) / 100,
      after_total: Number(r.after_total_cents) / 100,
      changes: ((r.changes ?? []) as Change[]).filter((c) => seesCosts || !c.cost).map(({ es, en }) => ({ es, en })),
    }));
  } catch {
    return [];
  }
}

/**
 * «Corregido el FECHA» of a reprinted ticket: how many corrections of the ARTICLES and the last one; null when none (or unread).
 * A correction of the cost alone changes nothing on paper and is not counted.
 */
export async function correctionMark(container: MedusaContainer, saleId: string): Promise<{ count: number; last_at: string } | null> {
  try {
    const rows = (await rowsOf(container, saleId)).filter((r) => ((r.changes ?? []) as Change[]).some((c) => !c.cost));
    return rows.length ? { count: rows.length, last_at: new Date(rows[rows.length - 1].created_at as string).toISOString() } : null;
  } catch {
    return null;
  }
}
