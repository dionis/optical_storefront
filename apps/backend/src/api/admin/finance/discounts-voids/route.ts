import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http";
import type { MedusaContainer } from "@medusajs/framework/types";
import { ContainerRegistrationKeys } from "@medusajs/framework/utils";
import type { Knex } from "@mikro-orm/knex";
import { discountsVoidsOf, type DvSale } from "../../../../lib/discounts-voids";
import { listEstablishments } from "../../../../lib/establishments";
import { monthsBetween } from "../../../../lib/financial-statement";
import { PosError } from "../../../../lib/pos-data";
import { posHandler } from "../../../../lib/pos-route";
import { costScope } from "../../../../lib/store-costs-route";
import { tenant } from "../../../../lib/tenant";

/**
 * GET /admin/finance/discounts-voids?from=YYYY-MM-DD&to=YYYY-MM-DD[&store=<id>|all] — F4 · FC-7, read only.
 *
 * «Descuentos y anulaciones» por vendedor, tienda y mes (lib/discounts-voids.ts): cuántos descuentos y de cuánto (con el %
 * medio), ventas anuladas y ventas eliminadas, estas dos con su motivo. Lee las columnas que `pos_sale` ya guarda
 * (`discount_*`, `list_cents`, `voided_at`, `void_reason`, `void_note`, `deleted_at`, `delete_reason`); no escribe nada.
 * Solo dueño y superadmin (es la conducta de cada vendedor): la ruta no está en la lista de roles restringidos, así que el
 * guard la cierra a los demás, y además se pide el alcance de costos. Período de hasta 12 meses; los días son los de la tienda.
 */
const YMD = /^\d{4}-\d{2}-\d{2}$/;
const MAX_ROWS = 50_000;
const pgOf = (c: MedusaContainer) => c.resolve<Knex>(ContainerRegistrationKeys.PG_CONNECTION);

export async function GET(req: AuthenticatedMedusaRequest, res: MedusaResponse): Promise<void> {
  await posHandler(req, res, async () => {
    const { storeIds } = await costScope(req);
    const q = req.query as Record<string, string | undefined>;
    if (!YMD.test(q.from ?? "") || !YMD.test(q.to ?? "") || (q.from as string) > (q.to as string)) throw new PosError("bad_range", 400);
    const from = q.from as string;
    const to = q.to as string;
    if (monthsBetween(from, to).length > 12) throw new PosError("range_too_long", 400);
    const store = String(q.store ?? "all").trim() || "all";
    if (storeIds !== null && !storeIds.length) throw new PosError("forbidden_store", 403);
    if (storeIds !== null && store !== "all" && !storeIds.includes(store)) throw new PosError("forbidden_store", 403);
    const view = store !== "all" ? [store] : storeIds;

    const tz = tenant().timezone;
    const pg = pgOf(req.scope);
    const day = pg.raw("(s.created_at AT TIME ZONE ?)::date", [tz]);
    // `pos_sale` incluye las filas borradas (deleted_at): aquí se cuentan aparte como «eliminadas».
    const query = pg("pos_sale as s")
      .where(day, ">=", from)
      .where(day, "<=", to)
      .select(
        "s.id", "s.number", "s.establishment_id", "s.seller_id", "s.seller_code", "s.status", "s.total_cents", "s.list_cents", "s.discount_cents", "s.discount_pct",
        "s.voided_at", "s.void_reason", "s.void_note", "s.voided_by", "s.deleted_at", "s.delete_reason", "s.deleted_by",
        pg.raw("to_char((s.created_at AT TIME ZONE ?)::date, 'YYYY-MM-DD') AS sold_on", [tz])
      )
      .orderBy("s.created_at", "asc")
      .limit(MAX_ROWS + 1);
    if (view) query.whereIn("s.establishment_id", view);
    const rows = (await query) as Array<Record<string, unknown>>;
    if (rows.length > MAX_ROWS) throw new PosError("report_too_large", 413);

    const iso = (v: unknown) => (v ? new Date(v as string).toISOString() : null);
    const sales: DvSale[] = rows.map((r) => ({
      id: String(r.id), number: String(r.number), establishment_id: String(r.establishment_id),
      seller_id: (r.seller_id as string | null) ?? null, seller_code: (r.seller_code as string | null) ?? null,
      sold_on: String(r.sold_on), status: r.status === "voided" ? "voided" : "completed",
      total_cents: Number(r.total_cents), list_cents: r.list_cents == null ? null : Number(r.list_cents),
      discount_cents: Number(r.discount_cents) || 0, discount_pct: Number(r.discount_pct) || 0,
      voided_at: iso(r.voided_at), void_reason: (r.void_reason as string | null) ?? null, void_note: (r.void_note as string | null) ?? null, voided_by: (r.voided_by as string | null) ?? null,
      deleted_at: iso(r.deleted_at), delete_reason: (r.delete_reason as string | null) ?? null, deleted_by: (r.deleted_by as string | null) ?? null,
    }));

    // Nombre del vendedor: por usuario (venta de mostrador) o, si no, por el código que quedó en la venta.
    const userIds = [...new Set(sales.map((s) => s.seller_id).filter((v): v is string => Boolean(v)))];
    const codes = [...new Set(sales.map((s) => s.seller_code).filter((v): v is string => Boolean(v)))];
    const sellerRows = userIds.length || codes.length
      ? ((await pg("seller").whereNull("deleted_at").where((w) => { if (userIds.length) w.orWhereIn("user_id", userIds); if (codes.length) w.orWhereIn("code", codes); }).select("user_id", "code", "name")) as Array<{ user_id: string | null; code: string; name: string }>)
      : [];
    const byUser = new Map(sellerRows.filter((s) => s.user_id).map((s) => [s.user_id as string, s]));
    const byCode = new Map(sellerRows.map((s) => [s.code, s]));
    const stores = await listEstablishments(req.scope);

    res.setHeader("Cache-Control", "no-store");
    res.json(
      discountsVoidsOf({
        from, to, store, sales,
        stores: stores.map((s) => ({ id: s.id, code: s.code, name: s.name })),
        sellerOf: ({ id, code }) => {
          const s = (id ? byUser.get(id) : undefined) ?? (code ? byCode.get(code) : undefined);
          return s ? { code: s.code, name: s.name } : undefined;
        },
      })
    );
  });
}
