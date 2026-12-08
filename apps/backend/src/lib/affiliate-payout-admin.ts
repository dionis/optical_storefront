import type { Knex } from "@mikro-orm/knex";
import type { MedusaContainer } from "@medusajs/framework/types";
import { ContainerRegistrationKeys } from "@medusajs/framework/utils";
import { failureTextOwner, type RunSummary } from "./affiliate-payout-data";
import type { Plan, PlanItem, Skipped } from "./affiliate-payout-run";
import { recordAudit } from "./audit";
import { findRawSellerById, sellerService } from "./sellers";
import { tenant } from "./tenant";
import { ReferralPayoutError, createSellerPayout, projectPayout, voidSellerPayout, type ReferralPayoutRow } from "./referral-payouts";

/** Owner-facing shapes of the payout engine (F19). Dollars next to cents so the panel never divides. */

const dollars = (c: number): number => Math.round(c) / 100;

export interface PlanItemView {
  seller_id: string;
  seller_name: string;
  seller_code: string;
  amount_cents: number;
  amount: number;
  cycle: string;
  orders_count: number;
  orders: PlanItem["orders"];
}

export interface SkippedView extends Skipped {
  available: number;
  on_hold: number;
}

/** The preview as the API returns it. Pure. */
export function previewView(plan: Plan, extra: { mode: "scheduled" | "now"; auto_payouts_enabled: boolean }) {
  const item = (p: PlanItem): PlanItemView => ({ seller_id: p.seller_id, seller_name: p.seller_name, seller_code: p.seller_code, amount_cents: p.amount_cents, amount: dollars(p.amount_cents), cycle: p.cycle, orders_count: p.orders.length, orders: p.orders });
  return {
    mode: extra.mode,
    today: plan.today,
    auto_payouts_enabled: extra.auto_payouts_enabled,
    will_pay: plan.pay.map(item),
    /** Due, but over the per-payout ceiling: recorded as failed `over_limit` if run, no money moves. */
    over_limit: plan.blocked.map(item),
    skipped: plan.skipped.map((s): SkippedView => ({ ...s, available: dollars(s.available_cents), on_hold: dollars(s.on_hold_cents) })),
    totals: { count: plan.pay.length, cents: plan.total_cents, amount: dollars(plan.total_cents), skipped: plan.skipped.length, over_limit: plan.blocked.length },
  };
}

/** The result of a run as the API returns it (no engine internals). */
export function runView(s: RunSummary) {
  const row = (r: RunSummary["results"][number]) => ({ seller_id: r.seller_id, seller_name: r.seller_name, payout_id: r.payout_id, cycle: r.cycle, status: r.status, amount_cents: r.amount_cents, amount: dollars(r.amount_cents), failure_reason: r.failure_reason ?? null, note: r.note ?? null });
  return {
    status: s.status,
    trigger: s.trigger,
    mode: s.mode,
    today: s.today,
    totals: { paid: s.paid, paid_cents: s.paid_cents, failed: s.failed, failed_cents: s.failed_cents, processing: s.processing, skipped: s.skipped_count },
    results: s.results.map(row),
    reconciled: s.reconciled.map(row),
    retried: s.retried.map(row),
    skipped: s.skipped.map((k) => ({ ...k, available: dollars(k.available_cents), on_hold: dollars(k.on_hold_cents) })),
  };
}

export interface AdminPayoutRow extends ReferralPayoutRow {
  seller_name: string;
  seller_code: string;
  failure_text: string | null;
  /** Σ `orders_snapshot[].covered_cents` = `amount_cents` (false/`null`: no breakdown to check). */
  snapshot_reconciles: boolean | null;
}

export interface PayoutFilters {
  status?: string;
  from?: string;
  to?: string;
  seller_id?: string;
  limit?: number;
}

const DATE = /^\d{4}-\d{2}-\d{2}$/;
export const PAYOUT_FILTER_STATUSES = ["pending", "processing", "paid", "failed", "voided"] as const;

/** Validates the query of the list. Pure. */
export function parsePayoutFilters(q: Record<string, unknown>): { ok: true; filters: PayoutFilters } | { ok: false; reason: "status_invalid" | "date_invalid" } {
  const f: PayoutFilters = {};
  const s = typeof q["status"] === "string" ? q["status"] : "";
  if (s) {
    if (!(PAYOUT_FILTER_STATUSES as readonly string[]).includes(s)) return { ok: false, reason: "status_invalid" };
    f.status = s;
  }
  for (const k of ["from", "to"] as const) {
    const v = typeof q[k] === "string" ? (q[k] as string) : "";
    if (v) {
      if (!DATE.test(v)) return { ok: false, reason: "date_invalid" };
      f[k] = v;
    }
  }
  if (typeof q["seller_id"] === "string" && q["seller_id"]) f.seller_id = q["seller_id"].slice(0, 64);
  const lim = Number(q["limit"]);
  f.limit = Number.isInteger(lim) && lim >= 1 && lim <= 500 ? lim : 200;
  return { ok: true, filters: f };
}

/** The history of payouts, newest first, with who they went to and the purchases each covers. Online store only (these are affiliates). */
export async function listAdminPayouts(container: MedusaContainer, f: PayoutFilters, locale: "es" | "en" = "es"): Promise<{ payouts: AdminPayoutRow[]; totals: { count: number; paid_cents: number; failed_cents: number } }> {
  const pg = container.resolve<Knex>(ContainerRegistrationKeys.PG_CONNECTION);
  const q = pg("referral_payout").whereNull("deleted_at");
  if (f.status) q.where({ status: f.status });
  if (f.seller_id) q.where({ seller_id: f.seller_id });
  // The day is the store's: compare on the local date the money moved (paid), else when it was made.
  if (f.from) q.whereRaw("(COALESCE(paid_at, failed_at, created_at) AT TIME ZONE ?)::date >= ?::date", [tenant().timezone, f.from]);
  if (f.to) q.whereRaw("(COALESCE(paid_at, failed_at, created_at) AT TIME ZONE ?)::date <= ?::date", [tenant().timezone, f.to]);
  const rows = (await q.orderBy("created_at", "desc").limit(f.limit ?? 200)) as Array<Record<string, unknown>>;
  const sellers = (await sellerService(container).listSellers({ kind: "promoter" }, { take: 2000 })) as unknown as Record<string, unknown>[];
  const by = new Map(sellers.map((s) => [String(s["id"]), s]));
  const payouts = rows.map((r): AdminPayoutRow => {
    const p = projectPayout(r);
    const snap = p.orders_snapshot;
    return {
      ...p,
      seller_name: String(by.get(p.seller_id)?.["name"] ?? ""),
      seller_code: String(by.get(p.seller_id)?.["code"] ?? ""),
      failure_text: p.failure_reason ? failureTextOwner(p.failure_reason, locale) : null,
      snapshot_reconciles: snap ? snap.reduce((a, e) => a + (Number(e.covered_cents) || 0), 0) === p.amount_cents : null,
    };
  });
  return {
    payouts,
    totals: {
      count: payouts.length,
      paid_cents: payouts.filter((p) => p.status === "paid").reduce((a, p) => a + p.amount_cents, 0),
      failed_cents: payouts.filter((p) => p.status === "failed").reduce((a, p) => a + p.amount_cents, 0),
    },
  };
}

export type ResolveResult = { ok: true; voided: ReferralPayoutRow; manual: ReferralPayoutRow | null } | { ok: false; status: 404 | 409 | 400; reason: "payout_not_found" | "not_failed" | "action_invalid" | "reference_invalid" | "amount_invalid" };

/**
 * Closes a failed payout by hand. `manual`: the owner paid her outside Stripe — a manual payout of the same amount is recorded (it
 * reserves her balance, so nothing is paid twice) and the failed row is voided. `discard`: the failed row is voided and nothing is
 * paid (that cycle is not paid again either: the plan treats a voided row of the cycle as handled). Either way the failure leaves the owner's board.
 */
export async function resolveFailedPayout(container: MedusaContainer, input: { payoutId: string; action: unknown; reference?: unknown; notes?: unknown; actorId: string | null }): Promise<ResolveResult> {
  if (input.action !== "manual" && input.action !== "discard") return { ok: false, status: 400, reason: "action_invalid" };
  const pg = container.resolve<Knex>(ContainerRegistrationKeys.PG_CONNECTION);
  const row = (await pg("referral_payout").whereNull("deleted_at").where({ id: input.payoutId }).first()) as Record<string, unknown> | undefined;
  if (!row) return { ok: false, status: 404, reason: "payout_not_found" };
  if (row["status"] !== "failed") return { ok: false, status: 409, reason: "not_failed" };
  const sellerId = String(row["seller_id"]);
  let manual: ReferralPayoutRow | null = null;
  if (input.action === "manual") {
    const reference = typeof input.reference === "string" ? input.reference.trim().slice(0, 120) : "";
    if (typeof input.reference === "string" && input.reference.length > 120) return { ok: false, status: 400, reason: "reference_invalid" };
    const seller = await findRawSellerById(container, sellerId);
    try {
      manual = await createSellerPayout(container, {
        seller: { id: sellerId, payout_account: seller?.["payout_account"] },
        amountDollars: (Number(row["amount_cents"]) || 0) / 100,
        method: "other",
        provider: "manual",
        reference: reference || `replaces ${input.payoutId}`,
        notes: `Paid by hand in place of failed payout ${input.payoutId}${typeof input.notes === "string" && input.notes.trim() ? ` · ${input.notes.trim().slice(0, 200)}` : ""}`,
        periodFrom: null,
        periodTo: null,
        actorId: input.actorId,
      });
    } catch (e) {
      if (e instanceof ReferralPayoutError) return { ok: false, status: 400, reason: "amount_invalid" };
      throw e;
    }
  }
  const voided = await voidSellerPayout(container, { sellerId, payoutId: input.payoutId, reason: input.action === "manual" ? `paid by hand (${manual?.id ?? ""})` : "discarded by the owner", actorId: input.actorId });
  await recordAudit(container, { actorId: input.actorId, action: "affiliate.payout_resolve", entity: "referral_payout", entityId: input.payoutId, after: { action: input.action, manual_payout_id: manual?.id ?? null, amount_cents: Number(row["amount_cents"]) || 0 } });
  return { ok: true, voided, manual };
}
