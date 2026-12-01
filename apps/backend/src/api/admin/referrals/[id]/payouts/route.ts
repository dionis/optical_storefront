import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http";
import type { Logger } from "@medusajs/framework/types";
import { ContainerRegistrationKeys } from "@medusajs/framework/utils";
import { promoterCapabilities } from "../../../../../lib/referrals-admin";
import {
  ReferralPayoutError,
  computePayoutBalance,
  createSellerPayout,
  listSellerPayouts,
} from "../../../../../lib/referral-payouts";
import { sellerFactOrders } from "../../../../../lib/sales-analytics";
import { attributeSale, findRawSellerById, projectSeller, saleCommission, statsDayFilter } from "../../../../../lib/sellers";

/**
 *   GET  /admin/referrals/:id/payouts — payout history + balance (requires admin or payments.manage).
 *   POST /admin/referrals/:id/payouts — record a payout (requires admin or payments.manage).
 */

interface PayoutBody {
  amount?: number | string;
  currency_code?: string;
  method?: string | null;
  reference?: string | null;
  period_from?: string | null;
  period_to?: string | null;
  notes?: string | null;
  paid_at?: string | null;
}

async function earnedAllTimeDollars(req: AuthenticatedMedusaRequest, code: string, pct: number): Promise<number> {
  const facts = await sellerFactOrders(req.scope, statsDayFilter({ from: null, to: null, store: "web" }));
  const byCode = new Map([[code, true]]);
  let total = 0;
  for (const o of facts.orders) {
    if (o.channel !== "web") continue;
    if (attributeSale(o, new Map(), byCode) !== code) continue;
    total += saleCommission(
      { total: o.total, tax_total: o.tax, shipping_total: 0, net_cents_lines: o.net_cents_lines },
      pct
    );
  }
  return Math.round(total * 100) / 100;
}

export async function GET(req: AuthenticatedMedusaRequest, res: MedusaResponse): Promise<void> {
  const logger = req.scope.resolve<Logger>(ContainerRegistrationKeys.LOGGER);
  const id = String(req.params.id ?? "");
  try {
    const caps = await promoterCapabilities(req.scope, req.auth_context?.actor_id);
    if (!caps.can_payout) {
      res.status(403).json({ type: "not_allowed", reason: "forbidden_role", message: "Not authorized to view payouts." });
      return;
    }
    const raw = await findRawSellerById(req.scope, id);
    if (!raw || raw["kind"] !== "promoter") {
      res.status(404).json({ type: "not_found", reason: "not_found", message: `Promoter '${id}' not found.` });
      return;
    }
    const seller = projectSeller(raw);
    const [payouts, earned] = await Promise.all([
      listSellerPayouts(req.scope, id),
      earnedAllTimeDollars(req, seller.code, seller.commission_pct),
    ]);
    res.json({ payouts, balance: computePayoutBalance(earned, payouts) });
  } catch (error) {
    logger.error(`[referrals] list payouts ${id} failed: ${(error as Error).message}`);
    res.status(500).json({ type: "error", reason: "payouts_failed", message: "Could not load payouts." });
  }
}

export async function POST(req: AuthenticatedMedusaRequest<PayoutBody>, res: MedusaResponse): Promise<void> {
  const logger = req.scope.resolve<Logger>(ContainerRegistrationKeys.LOGGER);
  const id = String(req.params.id ?? "");
  const body = (req.body ?? {}) as PayoutBody;
  try {
    const caps = await promoterCapabilities(req.scope, req.auth_context?.actor_id);
    if (!caps.can_payout) {
      res.status(403).json({ type: "not_allowed", reason: "forbidden_role", message: "Not authorized to record payouts." });
      return;
    }
    const raw = await findRawSellerById(req.scope, id);
    if (!raw || raw["kind"] !== "promoter") {
      res.status(404).json({ type: "not_found", reason: "not_found", message: `Promoter '${id}' not found.` });
      return;
    }
    const payout = await createSellerPayout(req.scope, {
      seller: { id, payout_account: raw["payout_account"] },
      amountDollars: Number(body.amount ?? 0),
      currencyCode: body.currency_code,
      method: body.method ?? null,
      reference: body.reference ?? null,
      periodFrom: body.period_from ?? null,
      periodTo: body.period_to ?? null,
      notes: body.notes ?? null,
      paidAt: body.paid_at ?? null,
      actorId: req.auth_context?.actor_id ?? null,
    });
    const seller = projectSeller(raw);
    const [payouts, earned] = await Promise.all([
      listSellerPayouts(req.scope, id),
      earnedAllTimeDollars(req, seller.code, seller.commission_pct),
    ]);
    res.status(201).json({ payout, payouts, balance: computePayoutBalance(earned, payouts) });
  } catch (error) {
    if (error instanceof ReferralPayoutError) {
      res.status(error.status).json({ type: "invalid_data", reason: error.reason, message: error.message });
      return;
    }
    logger.error(`[referrals] create payout ${id} failed: ${(error as Error).message}`);
    res.status(500).json({ type: "error", reason: "payout_failed", message: "Could not record payout." });
  }
}
