import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http";
import type { Logger } from "@medusajs/framework/types";
import { ContainerRegistrationKeys } from "@medusajs/framework/utils";
import { parseBoardDate } from "../../../../lib/board-dates";
import {
  frameCostCounts,
  computeCostSheet,
  condenseLines,
  cogsByType,
  type CostType,
  labSurchargesByOrder,
  loadCostingContext,
  orderBrands,
  readStoredSheet,
  rulesInStore,
  summarizeCostSheets,
  undefinedCostCount,
  type SummaryEntry,
} from "../../../../lib/costing";
import { orderStoreId, storePerSaleOf, waterfallEnv, waterfallOfOrder } from "../../../../lib/finance-waterfall-data";
import { addParts, emptyParts, waterfallDollars, type WaterfallParts } from "../../../../lib/finance-waterfall";
import { matchesStore, scanBoardWindow } from "../../../../lib/order-board";
import { tenant } from "../../../../lib/tenant";

/**
 * GET /admin/costing/summary?from&to&seller&store — gross, deductions, net base,
 * cost and profit per order and in total over the board window, plus where
 * the money went:
 *
 *   - `totals`    the window as one sheet: `gross` (= `revenue`),
 *                 `deductions`, `net_base`, `materials`, `percent_items`,
 *                 `commission`, `cost`, `profit` (= `margin`), `margin_pct`,
 *                 `profit_pct_net`, and the owner's target against the real
 *                 profit of the period (`profit_target_*`, `profit_gap`).
 *   - `by_kind`   one row per concept (`${kind}:${match_key}`: "Montura
 *                 Flexure", "Alquiler 10 %", the order's taxes, the seller
 *                 commission…), biggest first — the owner's "how much goes
 *                 where".
 *   - `by_seller` / `by_day` / `by_brand` for the panel's charts.
 *
 * Terminal orders (canceled, refunded, payment pending) are left out of the
 * list and the totals: they cost nothing and earned nothing worth reporting.
 * `seller` filters by code ("none" = unattributed); `store` keeps one
 * establishment's till sales or, with "web", the online store.
 * `lines=1` adds each order's `breakdown` (concept list); without it the list is lighter (T20).
 *
 * F16 · contribution margin per order. (There is no separate `/admin/costing/orders` list: this `orders` array is the one the
 * Rentabilidad screen reads.) Each order adds `contribution_margin`: its cascade's contribution (line 7: net − materials − seller
 * commission − payment fee − the owner's % rules), dollars with 2 decimals; null when `undefined_costs > 0` (a frame or lens of the order has
 * no cost defined: the figure would read too high). `totals` adds `contribution_margin` (the WHOLE window's contribution = the cascade's
 * `waterfall.contribution` = Σ of every order's own figure, null ones included at their computed value), `contribution_margin_known`
 * (Σ of the non-null rows only: what the rows on screen add up to) and `contribution_partial` (true when any order is null; then
 * `contribution_margin_known` ≠ `contribution_margin` and the panel must not claim the breakdown adds up to the total). When it is
 * false, Σ rows = `contribution_margin_known` = `contribution_margin` = `waterfall.contribution`, to the cent. No new access: this route
 * already answers only to who may see costs.
 */
export async function GET(req: AuthenticatedMedusaRequest, res: MedusaResponse): Promise<void> {
  const logger = req.scope.resolve<Logger>(ContainerRegistrationKeys.LOGGER);
  const query = req.query as Record<string, string | undefined>;
  const from = parseBoardDate(query.from, "start");
  const to = parseBoardDate(query.to, "end");
  if (from === false || to === false) {
    res.status(400).json({ type: "invalid_data", reason: "bad_date", message: "Dates must be ISO (YYYY-MM-DD)." });
    return;
  }
  const sellerRaw = String(query.seller ?? "").trim();
  const seller = sellerRaw.toLowerCase() === "none" ? "none" : sellerRaw.toUpperCase();
  const store = String(query.store ?? "").trim();
  // `lines=1` brings back the per-order `breakdown`; by default the list goes without it (T20).
  const withLines = ["1", "true"].includes(String(query.lines ?? "").trim().toLowerCase());

  try {
    // Same window as the board; the raw rows are kept because the stored
    // override lives in metadata, which the projection does not carry.
    const window = await scanBoardWindow(req.scope, { from: from ?? undefined, to: to ?? undefined });
    const { rules, sellerByCode, toggles } = await loadCostingContext(req.scope);
    // The same inputs as the order's own sheet (costSheetForOrder) and the books (ledgerOf): the sale's
    // store (its frame cost and the rules it switched off) and the lab surcharge of a high power. Without
    // them the summary's materials were lower than the same orders' sheets (T11).
    const surcharges = await labSurchargesByOrder(req.scope, window.orders.map((o) => o.id));

    // T18: the single account. Facts (money, recorded payment fees, delivery) of every order of the window.
    const wfEnv = await waterfallEnv(req.scope, { rules, toggles, sellerByCode }, window.orders.map((o) => o.id));
    let windowParts: WaterfallParts = emptyParts();
    const typeTotals = new Map<CostType, number>();
    const orders: Array<Record<string, unknown>> = [];
    const entries: SummaryEntry[] = [];

    for (const [i, o] of window.orders.entries()) {
      if (o.terminal) continue;
      if (store && !matchesStore(o, store)) continue;
      if (seller === "none" && o.seller_code) continue;
      if (seller && seller !== "none" && o.seller_code !== seller) continue;
      const stored = readStoredSheet(window.raw[i]?.["metadata"] as Record<string, unknown> | null);
      const sellerRow = o.seller_code ? sellerByCode.get(o.seller_code) ?? null : null;
      // T19: every sale is costed with ITS store's rules and per-sale items, whatever store the screen filters by.
      const storeId = orderStoreId(o, wfEnv);
      const sheet = computeCostSheet(
        {
          total: o.total, shipping_total: o.shipping_total, tax_total: o.tax_total, paid: o.paid, establishment_id: storeId, frame_cost_off: !frameCostCounts(storeId, toggles), lab_surcharge: surcharges.get(o.id) ?? 0, items: o.items,
          store_per_sale: storePerSaleOf(o, wfEnv).applied.map((a) => ({ item_id: a.item_id, label: a.label, cents: a.cents })),
        },
        rulesInStore(rules, storeId, toggles),
        sellerRow,
        stored
      );
      // `cost_total`, `margin`, `net_base`, `profit_*`, `suggested_*` and `breakdown` below are OBSOLETE (they
      // mix «costo» with gastos variables, and the seller by referral code only): the panel reads `waterfall`.
      const { waterfall, parts } = waterfallOfOrder(o, sheet, wfEnv);
      windowParts = addParts(windowParts, parts);
      const byType = cogsByType(sheet.lines);
      for (const t of byType) typeTotals.set(t.type, Math.round(((typeTotals.get(t.type) ?? 0) + t.amount) * 100) / 100);
      orders.push({
        // F16: null where the order lacks a cost (undefined_costs > 0): its contribution would read too high.
        contribution_margin: undefinedCostCount(sheet) > 0 ? null : waterfall.contribution,
        waterfall,
        cogs: waterfall.cogs,
        cogs_by_type: byType,
        id: o.id,
        display_id: o.display_id,
        created_at: o.created_at,
        customer_name: o.customer.name,
        seller_code: o.seller_code,
        seller_source: o.seller_source,
        items_count: o.items.reduce((n, it) => n + (Number(it.quantity) || 0), 0),
        brands: orderBrands(o.items),
        revenue: sheet.revenue,
        gross: sheet.gross,
        deductions_total: sheet.deductions_total,
        net_base: sheet.net_base,
        cost_total: sheet.cost_total,
        margin: sheet.margin,
        margin_pct: sheet.margin_pct,
        profit_pct_net: sheet.profit_pct_net,
        profit_target_amount: sheet.profit_target_amount,
        profit_gap: sheet.profit_gap,
        suggested_price: sheet.suggested_price,
        suggested_delta: sheet.suggested_delta,
        manual: sheet.manual,
        undefined_costs: undefinedCostCount(sheet),
        // T20: the per-order concept list was ~75 % of the payload (238 KB for a month) and the panel never
        // reads it from the list (the order's own sheet, /admin/costing/orders/:id, is asked when one is opened).
        // It only goes out with `?lines=1`.
        ...(withLines ? { breakdown: condenseLines(sheet.lines) } : {}),
      });
      entries.push({ order: { ...o, customer_name: o.customer.name }, sheet });
    }

    const groups = summarizeCostSheets(entries, sellerByCode, tenant().timezone);

    // F16: the contribution of the rows against the window's. Integer cents so the comparison is exact.
    const windowWf = waterfallDollars(windowParts, { source: "sale_fact" });
    const knownCents = orders.reduce((a, o) => a + (o.contribution_margin == null ? 0 : Math.round((o.contribution_margin as number) * 100)), 0);
    const contributionPartial = orders.some((o) => o.contribution_margin == null);

    res.json({
      from,
      to,
      orders,
      ...groups,
      totals: { ...groups.totals, contribution_margin: windowWf.contribution, contribution_margin_known: knownCents / 100, contribution_partial: contributionPartial },
      waterfall: windowWf,
      cogs_by_type: [...typeTotals.entries()].map(([type, amount]) => ({ type, amount })),
      truncated: window.truncated,
      rules_defined: rules.length > 0,
    });
  } catch (error) {
    logger.error(`[costing] summary failed: ${(error as Error).message}`);
    res.status(500).json({ type: "error", reason: "summary_failed", message: "Could not compute the cost summary." });
  }
}
