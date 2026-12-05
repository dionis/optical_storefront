import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http";
import { parseBoardDate } from "../../../../lib/board-dates";
import { computeCostSheet, labSurchargesByOrder, loadCostingContext, readStoredSheet, rulesInStore } from "../../../../lib/costing";
import { addParts, emptyParts, waterfallDollars, type Waterfall, type WaterfallParts } from "../../../../lib/finance-waterfall";
import { waterfallEnv, waterfallOfOrder } from "../../../../lib/finance-waterfall-data";
import { entityWaterfall, loadLedger, monthsBetween, lastDayOf } from "../../../../lib/financial-statement";
import { matchesStore, scanBoardWindow } from "../../../../lib/order-board";
import { PosError } from "../../../../lib/pos-data";
import { posHandler } from "../../../../lib/pos-route";
import { salesInsights } from "../../../../lib/sales-insights";
import { costScope } from "../../../../lib/store-costs-route";

/**
 * GET /admin/finance/reconcile?from=YYYY-MM-DD&to=YYYY-MM-DD[&store=<id>|web] — read only (T18).
 *
 * The same period computed by every path and the differences, so the owner can check LIVE that the screens agree:
 *   - `orders`    the cost sheet of each order of the board (Rentabilidad / Pedidos / POS ficha), summed
 *   - `insights`  Ejecutivo (sale_fact lines)
 *   - `ledger`    estado de resultados (only when the period is whole local months)
 * Each path is a `Waterfall` (lib/finance-waterfall.ts); `differences` is `path − insights` per figure, in dollars, and
 * `ok` is true only when every difference is zero to the cent. `sets` lists the orders that only one family counts
 * (terminal orders, orders never projected to sale_fact) — the usual reason a period does not match.
 * Same permission as the store result («Ver costos»).
 */
const c = (v: number) => Math.round(v * 100);
const flat = (w: Waterfall) => ({
  gross: c(w.gross), tax: c(w.tax), net: c(w.net), cogs: c(w.cogs), gross_profit: c(w.gross_profit),
  seller_commission: c(w.variable.seller_commission), payment_fee: c(w.variable.payment_fee),
  ...Object.fromEntries(w.variable.percent_rules.map((r) => [`rule:${r.key}`, c(r.amount)])),
  // Compared BEFORE the month's manual items: only the ledger knows them.
  contribution: c(w.contribution) + c(w.variable.manual),
});

export async function GET(req: AuthenticatedMedusaRequest, res: MedusaResponse): Promise<void> {
  await posHandler(req, res, async () => {
    const { storeIds } = await costScope(req);
    const q = req.query as Record<string, string | undefined>;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(q.from ?? "") || !/^\d{4}-\d{2}-\d{2}$/.test(q.to ?? "") || (q.from as string) > (q.to as string)) throw new PosError("bad_range");
    const from = q.from as string;
    const to = q.to as string;
    if (monthsBetween(from, to).length > 12) throw new PosError("range_too_long");
    const store = String(q.store ?? "").trim();
    if (storeIds !== null && !storeIds.length) throw new PosError("forbidden_store", 403);
    if (storeIds !== null && store && store !== "all" && !storeIds.includes(store)) throw new PosError("forbidden_store", 403);
    const view = store && store !== "all" ? [store] : storeIds;

    // A. the order sheets (Rentabilidad)
    const window = await scanBoardWindow(req.scope, { from: parseBoardDate(from, "start") as string, to: parseBoardDate(to, "end") as string });
    const costing = await loadCostingContext(req.scope);
    const surcharges = await labSurchargesByOrder(req.scope, window.orders.map((o) => o.id));
    const env = await waterfallEnv(req.scope, costing, window.orders.map((o) => o.id));
    let parts: WaterfallParts = emptyParts();
    const boardIds = new Set<string>();
    const skipped: Array<{ order_id: string; display_id: unknown; reason: string }> = [];
    for (const [i, o] of window.orders.entries()) {
      if (store && store !== "all" && !matchesStore(o, store)) continue;
      if (view && !store && !(o.establishment_id && view.includes(o.establishment_id))) continue;
      if (o.terminal) { skipped.push({ order_id: o.id, display_id: o.display_id, reason: `terminal:${o.terminal}` }); continue; }
      boardIds.add(o.id);
      const sheet = computeCostSheet(
        { total: o.total, shipping_total: o.shipping_total, tax_total: o.tax_total, paid: o.paid, establishment_id: o.establishment_id ?? null, lab_surcharge: surcharges.get(o.id) ?? 0, items: o.items },
        rulesInStore(costing.rules, o.establishment_id, costing.toggles),
        null,
        readStoredSheet(window.raw[i]?.["metadata"] as Record<string, unknown> | null)
      );
      parts = addParts(parts, waterfallOfOrder(o, sheet, env).parts);
    }
    const paths: Record<string, Waterfall> = { orders: waterfallDollars(parts, { source: "sale_fact" }) };

    // B. Ejecutivo
    const ins = await salesInsights(req.scope, { from, to, stores: view && view.length ? view : null }, "day", "establishment");
    paths.insights = ins.totals.waterfall as Waterfall;

    // C. estado de resultados (whole months only)
    const months = monthsBetween(from, to);
    const whole = from === `${months[0]}-01` && to === lastDayOf(months[months.length - 1]);
    if (whole) {
      const { ledger, shownStores, onlineStoreId } = await loadLedger(req.scope, months, view, { web: view === null || store === "web" });
      const ents = ledger.flatMap((lm) => [...lm.entities.values()]).filter((e) => shownStores.some((s) => s.id === e.entity) || (!onlineStoreId && e.entity === "web"));
      paths.ledger = entityWaterfall(ents);
    }

    const ref = flat(paths.insights);
    const differences: Record<string, Record<string, number>> = {};
    let ok = true;
    for (const [name, w] of Object.entries(paths)) {
      if (name === "insights") continue;
      const f = flat(w) as Record<string, number>;
      const diff: Record<string, number> = {};
      for (const k of new Set([...Object.keys(ref), ...Object.keys(f)])) {
        const d = ((f[k] ?? 0) - ((ref as Record<string, number>)[k] ?? 0)) / 100;
        if (d !== 0) { diff[k] = d; ok = false; }
      }
      differences[name] = diff;
    }
    res.json({
      from, to, store: store || "all", ok, whole_months: whole, paths, differences,
      sets: { board_orders: boardIds.size, excluded_by_board: skipped.slice(0, 50), excluded_count: skipped.length, truncated: window.truncated },
      note: "contribution is compared before the month's manual variable items (only the estado de resultados knows them). `differences` = path − insights, dollars.",
    });
  });
}
