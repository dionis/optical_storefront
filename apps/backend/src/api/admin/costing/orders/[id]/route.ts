import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http";
import type { Logger } from "@medusajs/framework/types";
import { ContainerRegistrationKeys } from "@medusajs/framework/utils";
import {
  costSheetForOrder,
  FRAME_NOT_COST_REASON,
  isProfitTargetRule,
  lineBasis,
  rulesInStore,
  loadCostingContext,
  readStoredSheet,
  saveStoredSheet,
  type StoredCostSheet,
} from "../../../../../lib/costing";
import { fetchBoardOrder } from "../../../../../lib/order-board";
import { orderStoreId, storePerSaleOf, waterfallEnv, waterfallOfOrder } from "../../../../../lib/finance-waterfall-data";
import { listEstablishments } from "../../../../../lib/establishments";
import { PER_SALE_KEY_PREFIX } from "../../../../../lib/store-per-sale";
import { syncOrderToSheet } from "../../../../../lib/gsheet-sync";

/**
 * Cost sheet of ONE order.
 *
 *   GET /admin/costing/orders/:id — computed from the rules (plus the seller's
 *                                   commission), or the owner's stored lines.
 *                                   The body is the `CostSheet` itself (gross,
 *                                   deductions, net base, materials, percent
 *                                   items, commission, cost, margin, target
 *                                   and suggested price — see lib/costing)
 *                                   plus the order's identity.
 *   PUT /admin/costing/orders/:id — { lines: [{key,label,amount,qty}] } stores
 *                                   a manual override; { reset: true } removes
 *                                   it. Either way the Google Sheet row is
 *                                   refreshed ("costo" event) and the sheet is
 *                                   returned.
 */
const MAX_MANUAL_LINES = 60;

async function readOrderMetadata(req: AuthenticatedMedusaRequest, id: string): Promise<Record<string, unknown>> {
  const query = req.scope.resolve(ContainerRegistrationKeys.QUERY);
  const { data } = await query.graph({ entity: "order", fields: ["id", "metadata"], filters: { id } });
  return ((data?.[0] as { metadata?: Record<string, unknown> | null } | undefined)?.metadata ?? {}) as Record<string, unknown>;
}

async function respondWithSheet(req: AuthenticatedMedusaRequest, res: MedusaResponse, id: string): Promise<void> {
  const order = await fetchBoardOrder(req.scope, id);
  if (!order) {
    res.status(404).json({ type: "not_found", reason: "not_found", message: `Order '${id}' not found.` });
    return;
  }
  const metadata = await readOrderMetadata(req, id);
  const ctx = await loadCostingContext(req.scope);
  // T19/T18: ONE environment (facts, the store's per-sale items, the online store). The sale is costed with ITS store's rules
  // (the sale's establishment, not the screen's filter; a web order: the online store, else only the global rules).
  const env = await waterfallEnv(req.scope, ctx, [id]);
  const storeId = orderStoreId(order, env);
  const perSale = storePerSaleOf(order, env);
  const sheet = await costSheetForOrder(req.scope, order, ctx.rules, ctx.sellerByCode, metadata, ctx.toggles, undefined, {
    storeId,
    storePerSale: perSale.applied.map((a) => ({ item_id: a.item_id, label: a.label, cents: a.cents })),
  });
  const stored = readStoredSheet(metadata);
  // T18: the single account. `cost_total`, `margin`, `net_base` and the percent/commission/deduction lines
  // below are OBSOLETE (they mix «costo» with gastos variables and use the seller record only): the panel
  // reads `waterfall`. Their values are kept so nothing breaks. «Costo» = waterfall.cogs = Σ material lines.
  const { waterfall } = waterfallOfOrder(order, sheet, env);
  const stores = storeId ? await listEstablishments(req.scope).catch(() => []) : [];
  const storeRow = storeId ? stores.find((s) => s.id === storeId) ?? null : null;
  const lines = sheet.lines.map((l) => {
    const b = lineBasis(l);
    const text = l.key.startsWith(PER_SALE_KEY_PREFIX) && storeRow ? `Costo por venta de la tienda ${storeRow.code} (Costos de tienda)` : b.text;
    return { ...l, unit: l.amount, basis: text, basis_code: b.code, basis_ref: b.ref };
  });
  // What does NOT apply in this store, for the auditor: rules the store switched off, and per-sale items the sale did not carry.
  const live = new Set(rulesInStore(ctx.rules, storeId, ctx.toggles).map((r) => r.id ?? `${r.kind}:${r.match_key}`));
  const skipped_for_store = [
    ...ctx.rules
      .filter((r) => r.active && !isProfitTargetRule(r) && !live.has(r.id ?? `${r.kind}:${r.match_key}`))
      .map((r) => ({ type: "rule_off" as const, key: `${r.kind}:${r.match_key}`, label: r.label, amount: r.amount, reason: "toggle_off", reason_text: `Apagada en esta tienda${storeRow ? ` (${storeRow.code})` : ""}: no se cobra` })),
    ...(sheet.frames_skipped ?? [])
      .filter((l) => l.key !== "frame:own-frame")
      .map((l) => ({ type: "frame_off" as const, key: l.key, label: l.label, amount: l.subtotal, reason: "frame_not_cost", reason_text: FRAME_NOT_COST_REASON })),
    ...perSale.skipped.map((k) => ({ type: "per_sale" as const, key: `${PER_SALE_KEY_PREFIX}${k.item_id}`, label: k.label, amount: k.cents / 100, reason: k.reason, reason_text: k.reason_text })),
  ];
  res.json({
    order_id: order.id,
    display_id: order.display_id,
    store: storeRow ? { id: storeRow.id, code: storeRow.code, name: storeRow.name } : null,
    skipped_for_store,
    currency_code: order.currency_code,
    // The sheet is the single source: `computeCostSheet` already carries the
    // target (over the net base) and the cost-based suggested price.
    ...sheet,
    lines,
    waterfall,
    cogs_lines_total: Math.round(sheet.lines.filter((l) => l.group === "material" || l.group === "manual").reduce((a, l) => a + l.subtotal, 0) * 100) / 100,
    updated_at: stored?.updated_at ?? null,
    updated_by: stored?.updated_by ?? null,
    seller_code: order.seller_code,
    seller_source: order.seller_source,
  });
}

export async function GET(req: AuthenticatedMedusaRequest, res: MedusaResponse): Promise<void> {
  const logger = req.scope.resolve<Logger>(ContainerRegistrationKeys.LOGGER);
  const id = String(req.params.id ?? "");
  try {
    await respondWithSheet(req, res, id);
  } catch (error) {
    logger.error(`[costing] sheet ${id} failed: ${(error as Error).message}`);
    res.status(500).json({ type: "error", reason: "sheet_failed", message: "Could not compute the cost sheet." });
  }
}

interface PutBody {
  lines?: Array<{ key?: unknown; label?: unknown; amount?: unknown; qty?: unknown }>;
  reset?: boolean;
}

export async function PUT(req: AuthenticatedMedusaRequest<PutBody>, res: MedusaResponse): Promise<void> {
  const logger = req.scope.resolve<Logger>(ContainerRegistrationKeys.LOGGER);
  const id = String(req.params.id ?? "");
  const body = (req.body ?? {}) as PutBody;
  try {
    const order = await fetchBoardOrder(req.scope, id);
    if (!order) {
      res.status(404).json({ type: "not_found", reason: "not_found", message: `Order '${id}' not found.` });
      return;
    }
    if (body.reset === true) {
      await saveStoredSheet(req.scope, id, null);
    } else {
      if (!Array.isArray(body.lines)) {
        res.status(400).json({ type: "invalid_data", reason: "lines_required", message: "Send { lines: [...] } or { reset: true }." });
        return;
      }
      if (body.lines.length > MAX_MANUAL_LINES) {
        res.status(400).json({ type: "invalid_data", reason: "too_many_lines", message: `At most ${MAX_MANUAL_LINES} lines.` });
        return;
      }
      const lines: StoredCostSheet["lines"] = [];
      for (const l of body.lines) {
        const amount = Number(l?.amount ?? 0);
        const qty = Number(l?.qty ?? 1);
        if (!Number.isFinite(amount) || amount < 0 || !Number.isFinite(qty) || qty < 0) {
          res.status(400).json({ type: "invalid_data", reason: "bad_amount", message: "Line amounts and quantities must be non-negative numbers." });
          return;
        }
        lines.push({
          key: String(l?.key ?? "manual").trim().slice(0, 80) || "manual",
          label: String(l?.label ?? "").trim().slice(0, 120) || "Ajuste",
          amount: Math.round(amount * 100) / 100,
          qty: Math.round(qty * 100) / 100,
        });
      }
      await saveStoredSheet(req.scope, id, {
        lines,
        updated_at: new Date().toISOString(),
        updated_by: req.auth_context?.actor_id ?? null,
      });
    }
    console.info(JSON.stringify({ event: "costing.sheet_saved", order_id: id, reset: body.reset === true, admin_user_id: req.auth_context?.actor_id ?? null, timestamp: new Date().toISOString() }));
    await syncOrderToSheet(req.scope, id, "costo");
    await respondWithSheet(req, res, id);
  } catch (error) {
    logger.error(`[costing] sheet save ${id} failed: ${(error as Error).message}`);
    res.status(500).json({ type: "error", reason: "save_failed", message: "Could not save the cost sheet." });
  }
}
