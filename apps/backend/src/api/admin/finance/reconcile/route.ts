import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http";
import { parseBoardDate } from "../../../../lib/board-dates";
import { computeCostSheet, frameCostCounts, labSurchargesByOrder, loadCostingContext, readStoredSheet, rulesInStore } from "../../../../lib/costing";
import { addParts, emptyParts, waterfallDollars, type Waterfall, type WaterfallParts } from "../../../../lib/finance-waterfall";
import { loadAllCostItems, orderStoreId, storePerSaleOf, waterfallEnv, waterfallOfOrder } from "../../../../lib/finance-waterfall-data";
import { entityWaterfall, loadLedger, monthsBetween, lastDayOf } from "../../../../lib/financial-statement";
import { matchesStore, scanBoardWindow } from "../../../../lib/order-board";
import { PosError } from "../../../../lib/pos-data";
import { posHandler } from "../../../../lib/pos-route";
import { rowsWaterfall, salesInsights, salesRowsWaterfall } from "../../../../lib/sales-insights";
import { itemsOffByStore } from "../../../../lib/store-per-sale";
import { costScope } from "../../../../lib/store-costs-route";

/**
 * GET /admin/finance/reconcile?from=YYYY-MM-DD&to=YYYY-MM-DD[&store=<id>|web] — read only (T18).
 *
 * The same period computed by every path and the differences, so the owner can check LIVE that the screens agree:
 *   - `orders`    the cost sheet of each order of the board (Rentabilidad / Pedidos / POS ficha), summed
 *   - `insights`  Ejecutivo (sale_fact lines)
 *   - `ledger`    estado de resultados (only when the period is whole local months)
 *   - `insights_by_seller`  (F14) the Executive's seller rows added up: Σ of the cascade of every seller row
 *     (lib/sales-insights.ts rowsWaterfall), compared with the total like every other path
 *   - `sales_rows`  (F16) the sales list's rows added up: every order of the period costed page by page the way
 *     GET /admin/sales-analytics/sales does (lib/sales-insights.ts salesRowsWaterfall) and summed — gross, tax, net, cost, commission and
 *     contribution must equal `insights`. `sales_rows_info` says how many orders / pages were read (or `{ error }` when that path failed and was left out).
 * Each path is a `Waterfall` (lib/finance-waterfall.ts); `differences` is `path − insights` per figure, in dollars, and
 * `ok` is true only when every difference is zero to the cent. `sets` lists the orders that only one family counts
 * (terminal orders, orders never projected to sale_fact) — the usual reason a period does not match.
 * Same permission as the store result («Ver costos»).
 *
 * T19: every path also shows `per_sale_total` (the store's estuche/limpiador items inside `cogs`), the sales left without
 * them (`per_sale_exempt_own_frame`: the patient's own frame; `per_sale_exempt_no_frame`: no frame sold) and, in `by_store`,
 * each store's cogs / per_sale_total / sales / exemptions per path, plus `frame_cost_skipped` (amount, and `frame_cost_skipped_sales`) for the
 * stores where «La montura no es costo» is switched off (the frame cost left out of `cogs`). Keys of `by_store`: the store id; «web» = web orders
 * with no online store (the books book them on the online store when there is one, the Executive always as «web»).
 */
const c = (v: number) => Math.round(v * 100);
interface StoreCut { frame_cost_skipped: number; frame_cost_skipped_sales: number; cogs: number; per_sale_total: number; sales: number; per_sale_exempt_own_frame: number; per_sale_exempt_no_frame: number }
const cut = (w: Waterfall, sales: number): StoreCut => ({ frame_cost_skipped: w.frame_cost_skipped, frame_cost_skipped_sales: w.frame_cost_skipped_sales, cogs: w.cogs, per_sale_total: w.per_sale_total, sales, per_sale_exempt_own_frame: w.per_sale_exempt_own_frame, per_sale_exempt_no_frame: w.per_sale_exempt_no_frame });
const flat = (w: Waterfall) => ({
  gross: c(w.gross), tax: c(w.tax), net: c(w.net), cogs: c(w.cogs), per_sale_total: c(w.per_sale_total), frame_skipped: c(w.frame_cost_skipped), gross_profit: c(w.gross_profit),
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
    const partsByStore = new Map<string, { parts: WaterfallParts; sales: number }>();
    const boardIds = new Set<string>();
    const skipped: Array<{ order_id: string; display_id: unknown; reason: string }> = [];
    for (const [i, o] of window.orders.entries()) {
      if (store && store !== "all" && !matchesStore(o, store)) continue;
      if (view && !store && !(o.establishment_id && view.includes(o.establishment_id))) continue;
      if (o.terminal) { skipped.push({ order_id: o.id, display_id: o.display_id, reason: `terminal:${o.terminal}` }); continue; }
      boardIds.add(o.id);
      const storeId = orderStoreId(o, env);
      const sheet = computeCostSheet(
        {
          total: o.total, shipping_total: o.shipping_total, tax_total: o.tax_total, paid: o.paid, establishment_id: storeId, frame_cost_off: !frameCostCounts(storeId, costing.toggles), lab_surcharge: surcharges.get(o.id) ?? 0, items: o.items,
          store_per_sale: storePerSaleOf(o, env).applied.map((a) => ({ item_id: a.item_id, label: a.label, cents: a.cents })),
        },
        rulesInStore(costing.rules, storeId, costing.toggles),
        null,
        readStoredSheet(window.raw[i]?.["metadata"] as Record<string, unknown> | null)
      );
      const one = waterfallOfOrder(o, sheet, env).parts;
      parts = addParts(parts, one);
      const key = o.channel === "web" ? storeId ?? "web" : String(o.establishment_id ?? "");
      const cur = partsByStore.get(key) ?? { parts: emptyParts(), sales: 0 };
      partsByStore.set(key, { parts: addParts(cur.parts, one), sales: cur.sales + 1 });
    }
    const paths: Record<string, Waterfall> = { orders: waterfallDollars(parts, { source: "sale_fact" }) };

    // B. Ejecutivo
    const ins = await salesInsights(req.scope, { from, to, stores: view && view.length ? view : null }, "day", "establishment", ["seller"]);
    paths.insights = ins.totals.waterfall as Waterfall;
    // F14: the rows of the report add up to the total. `insights_by_seller` = Σ the cascade of every seller row (the seller dimension
    // partitions the lines: a line with no seller is the `null` row). It must equal `insights` to the cent; a difference here means
    // a row lost or invented money.
    if (ins.breakdowns.seller) paths.insights_by_seller = rowsWaterfall(ins.breakdowns.seller);
    // F16: the sales list's rows (per order, page by page) added up. Best effort: a failure here must not take the other paths down.
    let salesRowsInfo: { orders: number; pages: number } | { error: string } | undefined;
    try {
      const sr = await salesRowsWaterfall(req.scope, { from, to, stores: view && view.length ? view : null });
      paths.sales_rows = sr.waterfall;
      salesRowsInfo = { orders: sr.orders, pages: sr.pages };
    } catch (e) {
      salesRowsInfo = { error: (e as Error).message };
    }
    const byStore: Record<string, Record<string, StoreCut>> = {
      orders: Object.fromEntries([...partsByStore].map(([k, v]) => [k, cut(waterfallDollars(v.parts, { source: "sale_fact" }), v.sales)])),
      insights: Object.fromEntries(ins.rows.filter((r) => r.waterfall).map((r) => [String(r.key ?? "none"), cut(r.waterfall as Waterfall, r.count)])),
    };

    // C. estado de resultados (whole months only)
    const months = monthsBetween(from, to);
    const whole = from === `${months[0]}-01` && to === lastDayOf(months[months.length - 1]);
    if (whole) {
      const { ledger, shownStores, onlineStoreId } = await loadLedger(req.scope, months, view, { web: view === null || store === "web" });
      const ents = ledger.flatMap((lm) => [...lm.entities.values()]).filter((e) => shownStores.some((s) => s.id === e.entity) || (!onlineStoreId && e.entity === "web"));
      paths.ledger = entityWaterfall(ents);
      byStore.ledger = {};
      for (const e of ents) {
        const w = entityWaterfall([e]);
        const k = e.entity;
        const prev = byStore.ledger[k];
        byStore.ledger[k] = prev ? { frame_cost_skipped: prev.frame_cost_skipped + w.frame_cost_skipped, frame_cost_skipped_sales: prev.frame_cost_skipped_sales + w.frame_cost_skipped_sales, cogs: prev.cogs + w.cogs, per_sale_total: prev.per_sale_total + w.per_sale_total, sales: prev.sales + e.sales_count, per_sale_exempt_own_frame: prev.per_sale_exempt_own_frame + w.per_sale_exempt_own_frame, per_sale_exempt_no_frame: prev.per_sale_exempt_no_frame + w.per_sale_exempt_no_frame } : cut(w, e.sales_count);
      }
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
    // T19: cost items switched off («Se cobra» off) per store and what they would be worth this month (per-sale × the store's sales).
    const salesByStore = new Map([...partsByStore].map(([k, v]) => [k, v.sales]));
    const offStores = view && view.length ? view : [...new Set(window.orders.map((o) => o.establishment_id).filter((v): v is string => Boolean(v)))];
    const items_off = itemsOffByStore(await loadAllCostItems(req.scope), costing.toggles, offStores, to.slice(0, 7), salesByStore);
    res.json({
      from, to, store: store || "all", ok, whole_months: whole, paths, differences, by_store: byStore, items_off,
      ...(salesRowsInfo ? { sales_rows_info: salesRowsInfo } : {}),
      sets: { board_orders: boardIds.size, excluded_by_board: skipped.slice(0, 50), excluded_count: skipped.length, truncated: window.truncated },
      note: "contribution is compared before the month's manual variable items (only the estado de resultados knows them). `differences` = path − insights, dollars.",
    });
  });
}
