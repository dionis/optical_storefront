/**
 * F19 · The "Afiliados" block of the online store's account statement. Money out is DOLLARS (cents ÷ 100 once), like the rest of the statement;
 * `*_cents` fields carry the exact integers.
 *
 *   accrued   what the promoters earned in the span: the promoter part of the ledger's commission line (sellers with no panel user whose code is a promoter's).
 *   paid      payouts with status `paid` whose `paid_at` falls in the span (local calendar day of the tenant).
 *   failed    payouts that failed in the span (`failed_at`), plus every one still open now (`open_failed`): a failure is never folded into "paid" or "pending".
 *   pending   at close: everything the promoter earned through the end of the span (web sales, all time) minus what was paid through it, floored at 0 per promoter.
 *             It does not look at cancellations or the hold period (the payout engine does); it is the accounting balance, not the payable amount.
 *   rows      one per promoter; Σ rows = totals to the cent. `check` compares the accrued total with the same sales read independently (sellerFactOrders).
 * Physical stores show no block (the caller attaches it only when the online store is in view).
 */
import type { MedusaContainer } from "@medusajs/framework/types";
import { ContainerRegistrationKeys } from "@medusajs/framework/utils";
import { localParts } from "./alerts";
import { lastDayOf, type SellerCommission } from "./financial-statement";
import { normalizeSellerCodeLoose } from "./order-board";
import { sellerFactOrders } from "./sales-analytics";
import { saleCommission, sellerService, statsDayFilter } from "./sellers";
import { tenant } from "./tenant";

export interface AffiliateStatementRow {
  seller_id: string;
  name: string;
  code: string;
  accrued_cents: number;
  paid_cents: number;
  failed_cents: number;
  pending_cents: number;
}

export interface AffiliateStatement {
  accrued: number;
  paid: number;
  failed: number;
  pending: number;
  accrued_cents: number;
  paid_cents: number;
  failed_cents: number;
  pending_cents: number;
  /** Failed payouts still open now (any date). */
  open_failed: number;
  open_failed_cents: number;
  rows: AffiliateStatementRow[];
  check: { ok: boolean; accrued_cents: number; independent_cents: number | null; difference_cents: number | null };
  notes: string[];
}

export interface PromoterLite {
  id: string;
  name: string;
  code: string;
  pct: number;
}

export interface PayoutLiteStmt {
  seller_id: string;
  status: string;
  amount_cents: number;
  paid_day: string | null;
  failed_day: string | null;
}

export interface SaleLiteStmt {
  code: string;
  day: string;
  cents: number;
}

/** Pure: arranges the figures. `ledger` = the span's SellerCommission rows (dollars). `sales` = every web sale of the promoters, with its commission in cents. */
export function buildAffiliateStatement(input: {
  from: string;
  to: string;
  promoters: readonly PromoterLite[];
  ledger: readonly SellerCommission[];
  payouts: readonly PayoutLiteStmt[];
  sales: readonly SaleLiteStmt[] | null;
}): AffiliateStatement {
  const start = `${input.from}-01`;
  const end = lastDayOf(input.to);
  const byCode = new Map(input.promoters.map((p) => [p.code.toUpperCase(), p]));
  const accrued = new Map<string, number>();
  for (const s of input.ledger) {
    if (s.seller_id) continue;
    const p = s.seller_code ? byCode.get(normalizeSellerCodeLoose(s.seller_code) ?? "") : undefined;
    if (!p) continue;
    accrued.set(p.id, (accrued.get(p.id) ?? 0) + Math.round(s.commission * 100));
  }
  const rows: AffiliateStatementRow[] = input.promoters.map((p) => {
    const mine = input.payouts.filter((x) => x.seller_id === p.id);
    const paidIn = mine.filter((x) => x.status === "paid" && x.paid_day && x.paid_day >= start && x.paid_day <= end).reduce((a, x) => a + x.amount_cents, 0);
    const paidThrough = mine.filter((x) => x.status === "paid" && x.paid_day && x.paid_day <= end).reduce((a, x) => a + x.amount_cents, 0);
    const failedIn = mine.filter((x) => x.status === "failed" && x.failed_day && x.failed_day >= start && x.failed_day <= end).reduce((a, x) => a + x.amount_cents, 0);
    const earnedThrough = (input.sales ?? []).filter((x) => x.code === p.code.toUpperCase() && x.day <= end).reduce((a, x) => a + x.cents, 0);
    return { seller_id: p.id, name: p.name, code: p.code, accrued_cents: accrued.get(p.id) ?? 0, paid_cents: paidIn, failed_cents: failedIn, pending_cents: input.sales ? Math.max(0, earnedThrough - paidThrough) : 0 };
  });
  const shown = rows.filter((r) => r.accrued_cents || r.paid_cents || r.failed_cents || r.pending_cents);
  const sum = (k: keyof AffiliateStatementRow) => shown.reduce((a, r) => a + (r[k] as number), 0);
  const open = input.payouts.filter((x) => x.status === "failed");
  const independent = input.sales ? input.sales.filter((x) => x.day >= start && x.day <= end).reduce((a, x) => a + x.cents, 0) : null;
  const accruedCents = sum("accrued_cents");
  const notes: string[] = [];
  if (!input.sales) notes.push("pending_unavailable");
  return {
    accrued: accruedCents / 100,
    paid: sum("paid_cents") / 100,
    failed: sum("failed_cents") / 100,
    pending: sum("pending_cents") / 100,
    accrued_cents: accruedCents,
    paid_cents: sum("paid_cents"),
    failed_cents: sum("failed_cents"),
    pending_cents: sum("pending_cents"),
    open_failed: open.length,
    open_failed_cents: open.reduce((a, x) => a + x.amount_cents, 0),
    rows: shown,
    check: { ok: independent === null ? true : Math.abs(independent - accruedCents) <= Math.max(1, shown.length), accrued_cents: accruedCents, independent_cents: independent, difference_cents: independent === null ? null : independent - accruedCents },
    notes,
  };
}

const dayOf = (v: unknown): string | null => {
  if (!v) return null;
  const t = new Date(v as string | number | Date);
  if (Number.isNaN(t.getTime())) return null;
  return localParts(t, tenant().timezone).date;
};

/** Loads and builds. Best effort: null when the promoters or payouts cannot be read (the statement never breaks over this block). */
export async function loadAffiliateStatement(container: MedusaContainer, args: { from: string; to: string; ledger: readonly SellerCommission[] }): Promise<AffiliateStatement | null> {
  try {
    const rows = (await sellerService(container).listSellers({ kind: "promoter" }, { take: 2000 })) as unknown as Record<string, unknown>[];
    const promoters: PromoterLite[] = rows.filter((r) => !r["deleted_at"]).map((r) => ({ id: String(r["id"]), name: String(r["name"] ?? ""), code: String(r["code"] ?? ""), pct: Number(r["commission_pct"]) || 0 }));
    if (!promoters.length) return null;
    const pg = container.resolve(ContainerRegistrationKeys.PG_CONNECTION) as unknown as (t: string) => any;
    const pr = (await pg("referral_payout").whereNull("deleted_at").whereIn("status", ["paid", "failed"]).select("seller_id", "status", "amount_cents", "paid_at", "failed_at")) as Array<Record<string, unknown>>;
    const payouts: PayoutLiteStmt[] = pr.map((r) => ({ seller_id: String(r["seller_id"]), status: String(r["status"]), amount_cents: Number(r["amount_cents"]) || 0, paid_day: dayOf(r["paid_at"]), failed_day: dayOf(r["failed_at"]) }));
    let sales: SaleLiteStmt[] | null = null;
    try {
      const all = await sellerFactOrders(container, statsDayFilter({ from: null, to: null, store: "web" }));
      if (!all.truncated) {
        const pct = new Map(promoters.map((p) => [p.code.toUpperCase(), p.pct]));
        sales = [];
        for (const o of all.orders) {
          const code = normalizeSellerCodeLoose(o.seller_code);
          if (o.channel !== "web" || !code || !pct.has(code)) continue;
          sales.push({ code, day: o.sold_date_local, cents: Math.round(saleCommission({ total: o.total, tax_total: o.tax, shipping_total: 0, net_cents_lines: o.net_cents_lines }, pct.get(code) ?? 0) * 100) });
        }
      }
    } catch {
      sales = null;
    }
    return buildAffiliateStatement({ from: args.from, to: args.to, promoters, ledger: args.ledger, payouts, sales });
  } catch {
    return null;
  }
}
