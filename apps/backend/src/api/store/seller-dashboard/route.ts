import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http";
import type { Logger } from "@medusajs/framework/types";
import { ContainerRegistrationKeys } from "@medusajs/framework/utils";
import { parseBoardDate } from "../../../lib/board-dates";
import { fetchBoardOrdersByIds } from "../../../lib/order-board";
import { computePayoutBalance, listSellerPayouts } from "../../../lib/referral-payouts";
import { conversionRatePct, visitStatsBySeller } from "../../../lib/referral-visits";
import { referralSourcesByOrder, sellerFactOrders } from "../../../lib/sales-analytics";
import { channelFromOrderMeta } from "../../../lib/affiliate-core";
import { effectiveDiscountPct, getAffiliateSettings } from "../../../lib/affiliates";
import { payoutRowView, promoterPayoutsBlock } from "../../../lib/affiliate-dashboard";
import {
  attributeSale,
  channelBreakdown,
  currentMonthRange,
  customerInitials,
  dashboardFigures,
  findSellerById,
  listSellers,
  saleCommission,
  sellerLinks,
  sellerSourceOf,
  statsDayFilter,
  verifySellerToken,
  type DashboardOrder,
} from "../../../lib/sellers";

/**
 * GET /store/seller-dashboard?token=T&from&to — public portal for a seller or
 * online promoter (`/vendedor?t=...` or `/promotor?t=...`).
 *
 * For `kind === "promoter"`, strictly filters to `channel === "web"` orders and
 * enriches with visit/click counts, conversion rate, masked payout account,
 * payout history, and pending balance.
 *
 * F18, promoters only: `by_channel`, `link`, `links_by_channel`, `customer_discount_pct`, `has_password`
 * (top level, and the same link fields inside `seller`), and `orders` rows `{ date, display_id, total, commission, channel }`
 * (plus the legacy keys) with NO customer data: not even the initials the counter-seller rows carry.
 */
/**
 * F19, promoters only, at the top level: `payout_pref` ({ schedule, day? | weekday? | threshold_cents? }), `payout_pref_default`, `stripe` ({ status:
 * "not_started"|"pending"|"complete", payouts_enabled, bank_payout_failed }), `available_cents` / `available` (payable today; null when it could not be worked
 * out), `on_hold_cents` / `on_hold`, `hold_days`, `min_cents`, `next_payout` ({ date: "YYYY-MM-DD"|null, reason: "scheduled"|"not_connected"|"payouts_disabled"|
 * "auto_off"|"below_min"|"below_threshold"|"on_hold"|"no_balance"|"inactive"|"unavailable", release? }). Each `payouts[]` row adds `amount_cents`, `failure_reason`
 * (a code, only when failed), `failure_message` (plain words in `?lang=es|en`, default es) and `trigger` (`auto`|`manual`|`retry`|null).
 */
const MAX_ROWS = 200;

export async function GET(req: MedusaRequest, res: MedusaResponse): Promise<void> {
  const logger = req.scope.resolve<Logger>(ContainerRegistrationKeys.LOGGER);
  const query = req.query as Record<string, string | undefined>;

  const payload = verifySellerToken(query.token);
  const seller = payload ? await findSellerById(req.scope, payload.sid) : null;
  if (!payload || !seller || !seller.active || seller.token_version !== payload.v) {
    res.status(401).json({ type: "unauthorized", reason: "bad_token", message: "Invalid or revoked seller link." });
    return;
  }

  const fromQ = parseBoardDate(query.from, "start");
  const toQ = parseBoardDate(query.to, "end");
  if (fromQ === false || toQ === false) {
    res.status(400).json({ type: "invalid_data", reason: "bad_date", message: "Dates must be ISO (YYYY-MM-DD)." });
    return;
  }
  const month = currentMonthRange();
  const from = fromQ ?? month.from;
  const to = toQ ?? month.to;

  try {
    const isPromoter = seller.kind === "promoter";
    const all = statsDayFilter({ from: null, to: null, store: isPromoter ? "web" : null });
    const period = statsDayFilter({ from, to, store: isPromoter ? "web" : null });
    const [facts, sellers, periodVisitsMap, allVisitsMap, payouts] = await Promise.all([
      sellerFactOrders(req.scope, all),
      listSellers(req.scope),
      visitStatsBySeller(req.scope, { from: period.from, to: period.to, sellerIds: [seller.id] }),
      visitStatsBySeller(req.scope, { sellerIds: [seller.id] }),
      listSellerPayouts(req.scope, seller.id),
    ]);

    const byUser = new Map(sellers.filter((s) => s.user_id).map((s) => [s.user_id as string, s.code]));
    const byCode = new Map(sellers.map((s) => [s.code, true]));
    const mine: DashboardOrder[] = facts.orders
      .filter((o) => (!isPromoter || o.channel === "web") && attributeSale(o, byUser, byCode) === seller.code)
      .map((o) => ({
        id: o.order_id,
        seller_id: o.seller_id,
        seller_code: o.seller_code,
        channel: o.channel,
        total: o.total,
        tax_total: o.tax,
        shipping_total: 0,
        net_cents_lines: o.net_cents_lines,
        terminal: null,
        created_at: o.sold_at,
        units: o.units,
        sold_date_local: o.sold_date_local,
      }));
    const webIds = mine.filter((o) => o.channel === "web").map((o) => o.id);
    const sources = await referralSourcesByOrder(req.scope, webIds);
    for (const o of mine) o.seller_source = sources.get(o.id) ?? null;

    const pct = seller.commission_pct;
    const figures = dashboardFigures(mine, pct, { from: period.from, to: period.to });
    const page = figures.in_period.slice(0, MAX_ROWS);
    const board = new Map((await fetchBoardOrdersByIds(req.scope, page.map((o) => o.id))).map((b) => [b.id, b]));
    const currency = String(board.values().next().value?.currency_code ?? "usd");
    const links = sellerLinks(seller);
    // What the shopper really gets: 0 while the link discount is switched off (F18 S5), never the stored figure.
    let shownDiscountPct = 0;
    try {
      shownDiscountPct = effectiveDiscountPct(seller, await getAffiliateSettings(req.scope));
    } catch {
      shownDiscountPct = 0;
    }

    const periodVisits = periodVisitsMap.get(seller.id) ?? { visits: 0, unique_visitors: 0, visits_by_source: [] };
    const allVisits = allVisitsMap.get(seller.id) ?? { visits: 0, unique_visitors: 0, visits_by_source: [] };
    const balance = computePayoutBalance(figures.all_time.commission, payouts);
    const by_channel = isPromoter ? channelBreakdown(figures.in_period, pct, periodVisits.visits_by_source) : undefined;
    // F19: how she chose to be paid, her Stripe state, what is payable today and when the next payout comes (promoters only).
    const locale = query.lang === "en" ? "en" : "es";
    const payoutsBlock = isPromoter ? await promoterPayoutsBlock(req.scope, { seller, orders: mine, payouts }) : null;

    res.json({
      seller: {
        kind: seller.kind,
        name: seller.name,
        email: seller.email,
        phone: seller.phone,
        photo_url: seller.photo_url,
        code: seller.code,
        commission_pct: pct,
        attribution_days: seller.attribution_days,
        allow_self_edit: seller.allow_self_edit,
        referral_url: links.referral_url,
        short_url: links.short_url,
        link: links.link,
        links_by_channel: links.links_by_channel,
        status: seller.status,
        customer_discount_pct: shownDiscountPct,
        has_password: seller.has_password,
        promoter_dashboard_url: links.promoter_dashboard_url,
        social_links: links.social_links,
        social: seller.social,
        payout_account_masked: seller.payout_account_masked,
      },
      ...(isPromoter
        ? { by_channel, link: links.link, links_by_channel: links.links_by_channel, customer_discount_pct: shownDiscountPct, has_password: seller.has_password, ...payoutsBlock }
        : {}),
      period: { from, to },
      totals: {
        ...figures.period,
        currency_code: currency,
        by_source: figures.by_source,
        visits: periodVisits.visits,
        unique_visitors: periodVisits.unique_visitors,
        conversion_rate: conversionRatePct(figures.period.orders, periodVisits.unique_visitors),
        visits_by_source: periodVisits.visits_by_source,
      },
      all_time: {
        ...figures.all_time,
        visits: allVisits.visits,
        unique_visitors: allVisits.unique_visitors,
        conversion_rate: conversionRatePct(figures.all_time.orders, allVisits.unique_visitors),
      },
      balance,
      payouts: payouts.map((p) => payoutRowView(p, locale)),
      truncated: facts.truncated,
      orders: page.map((o) => {
        const b = board.get(o.id);
        const channel = isPromoter ? (channelFromOrderMeta(o.seller_source, null) ?? "link") : sellerSourceOf(o);
        return {
          display_id: b?.display_id ?? null,
          number: b?.pos_sale_number ?? null,
          date: o.created_at,
          created_at: o.created_at,
          total: Number(o.total ?? 0) || 0,
          currency_code: b?.currency_code ?? currency,
          stage: b?.stage ?? null,
          terminal: b?.terminal ?? null,
          commission: saleCommission(o, pct),
          // A promoter never gets anything about the buyer; the counter-seller rows keep their initials as before.
          ...(isPromoter ? {} : { customer: customerInitials(b?.customer.name) }),
          items: o.units ?? 0,
          source: channel,
          channel,
        };
      }),
    });
  } catch (error) {
    logger.error(`[seller-dashboard] ${seller.id}: ${(error as Error).message}`);
    res.status(500).json({ type: "error", reason: "dashboard_failed", message: "Could not load the dashboard." });
  }
}
