import crypto from "crypto";
import type { Knex } from "@mikro-orm/knex";
import type { MedusaContainer } from "@medusajs/framework/types";
import { ContainerRegistrationKeys } from "@medusajs/framework/utils";
import { recordAudit } from "./audit";
import { maskPayoutAccount, PAYOUT_METHODS } from "./payout-account";

/**
 * Referral payouts (`referral_payout` table): recording manual payouts and
 * preparing the ledger for automated Stripe Connect / PayPal Payouts batches.
 */

export const PAYOUT_PROVIDERS = ["manual", "stripe_connect", "paypal_payouts"] as const;
export type PayoutProvider = (typeof PAYOUT_PROVIDERS)[number];

export const PAYOUT_STATUSES = ["pending", "processing", "paid", "failed", "voided"] as const;
export type PayoutStatus = (typeof PAYOUT_STATUSES)[number];

export interface ReferralPayoutRow {
  id: string;
  seller_id: string;
  amount_cents: number;
  amount: number;
  currency_code: string;
  method: string;
  provider: PayoutProvider;
  provider_payout_id: string | null;
  provider_batch_id: string | null;
  status: PayoutStatus;
  failure_reason: string | null;
  account_snapshot: Record<string, unknown> | null;
  reference: string | null;
  period_from: string | null;
  period_to: string | null;
  notes: string | null;
  paid_at: string | null;
  created_at: string;
  /** F19 (automatic payouts; null on manual ones). */
  cycle: string | null;
  trigger: string | null;
  attempts: number;
  failed_at: string | null;
  bank_failed_at: string | null;
  idempotency_key: string | null;
  orders_snapshot: Array<{ order_id: string; date?: string; commission_cents: number; covered_cents: number }> | null;
}

export interface PayoutBalance {
  earned: number;
  paid: number;
  pending: number;
}

const round2 = (n: number) => Math.round(n * 100) / 100;

/**
 * Pure balance calculation (dollars, 2 decimals):
 * `paid` sums payouts in `paid`, `processing`, or `pending` status (so an
 * in-flight payout reserves the balance); `voided` and `failed` are excluded.
 */
export function computePayoutBalance(
  commissionEarnedDollars: number,
  payouts: ReadonlyArray<{ amount_cents: number; status: string }>
): PayoutBalance {
  const earned = round2(Math.max(0, Number(commissionEarnedDollars) || 0));
  const reservedCents = payouts
    .filter((p) => p.status !== "voided" && p.status !== "failed")
    .reduce((s, p) => s + Math.max(0, Math.round(Number(p.amount_cents) || 0)), 0);
  const paid = round2(reservedCents / 100);
  const pending = round2(Math.max(0, earned - paid));
  return { earned, paid, pending };
}

const isoOrNull = (v: unknown): string | null => (v instanceof Date ? v.toISOString() : typeof v === "string" && v ? v : null);

export function projectPayout(r: Record<string, unknown>): ReferralPayoutRow {
  const cents = Number(r["amount_cents"] ?? 0) || 0;
  return {
    id: String(r["id"]),
    seller_id: String(r["seller_id"]),
    amount_cents: cents,
    amount: round2(cents / 100),
    currency_code: String(r["currency_code"] || "usd").toLowerCase(),
    method: String(r["method"] || "other"),
    provider: (PAYOUT_PROVIDERS as readonly string[]).includes(String(r["provider"]))
      ? (String(r["provider"]) as PayoutProvider)
      : "manual",
    provider_payout_id: (r["provider_payout_id"] as string | null) ?? null,
    provider_batch_id: (r["provider_batch_id"] as string | null) ?? null,
    status: (PAYOUT_STATUSES as readonly string[]).includes(String(r["status"]))
      ? (String(r["status"]) as PayoutStatus)
      : "paid",
    failure_reason: (r["failure_reason"] as string | null) ?? null,
    account_snapshot: (r["account_snapshot"] as Record<string, unknown> | null) ?? null,
    reference: (r["reference"] as string | null) ?? null,
    period_from: (r["period_from"] as string | null) ?? null,
    period_to: (r["period_to"] as string | null) ?? null,
    notes: (r["notes"] as string | null) ?? null,
    paid_at: r["paid_at"] instanceof Date ? r["paid_at"].toISOString() : ((r["paid_at"] as string | null) ?? null),
    created_at: r["created_at"] instanceof Date ? r["created_at"].toISOString() : String(r["created_at"] ?? ""),
    cycle: (r["cycle"] as string | null) ?? null,
    trigger: (r["trigger"] as string | null) ?? null,
    attempts: Number(r["attempts"] ?? 0) || 0,
    failed_at: isoOrNull(r["failed_at"]),
    bank_failed_at: isoOrNull(r["bank_failed_at"]),
    idempotency_key: (r["idempotency_key"] as string | null) ?? null,
    orders_snapshot: Array.isArray(r["orders_snapshot"]) ? (r["orders_snapshot"] as ReferralPayoutRow["orders_snapshot"]) : null,
  };
}

export async function listPayoutsBySellers(
  container: MedusaContainer,
  sellerIds: string[]
): Promise<Map<string, ReferralPayoutRow[]>> {
  const ids = [...new Set(sellerIds.filter(Boolean))];
  const out = new Map<string, ReferralPayoutRow[]>();
  if (!ids.length) return out;
  const pg = container.resolve<Knex>(ContainerRegistrationKeys.PG_CONNECTION);
  const rows = (await pg("referral_payout")
    .whereNull("deleted_at")
    .whereIn("seller_id", ids)
    .orderBy("created_at", "desc")) as Array<Record<string, unknown>>;
  for (const r of rows) {
    const row = projectPayout(r);
    const list = out.get(row.seller_id) ?? [];
    list.push(row);
    out.set(row.seller_id, list);
  }
  return out;
}

export async function listSellerPayouts(container: MedusaContainer, sellerId: string): Promise<ReferralPayoutRow[]> {
  const map = await listPayoutsBySellers(container, [sellerId]);
  return map.get(sellerId) ?? [];
}

export class ReferralPayoutError extends Error {
  constructor(
    readonly reason: "amount_invalid" | "method_invalid" | "payout_not_found" | "already_voided",
    message: string,
    readonly status = 400
  ) {
    super(message);
    this.name = "ReferralPayoutError";
  }
}

export interface CreatePayoutInput {
  seller: { id: string; payout_account?: unknown };
  amountDollars: number;
  currencyCode?: string;
  method?: string | null;
  provider?: PayoutProvider;
  reference?: string | null;
  periodFrom?: string | null;
  periodTo?: string | null;
  notes?: string | null;
  paidAt?: string | null;
  actorId: string | null;
}

export async function createSellerPayout(container: MedusaContainer, input: CreatePayoutInput): Promise<ReferralPayoutRow> {
  const amountCents = Math.round(Number(input.amountDollars) * 100);
  if (!Number.isFinite(amountCents) || amountCents <= 0 || amountCents > 100_000_000) {
    throw new ReferralPayoutError("amount_invalid", "Payout amount must be a positive number.");
  }
  const masked = maskPayoutAccount(input.seller.payout_account);
  const methodRaw = String(input.method || masked?.method || "other").trim().toLowerCase();
  if (!(PAYOUT_METHODS as readonly string[]).includes(methodRaw)) {
    throw new ReferralPayoutError("method_invalid", "Unsupported payout method.");
  }
  const pg = container.resolve<Knex>(ContainerRegistrationKeys.PG_CONNECTION);
  const now = new Date();
  const paidAt = input.paidAt && !Number.isNaN(Date.parse(input.paidAt)) ? new Date(input.paidAt) : now;
  const id = `rpay_${crypto.randomBytes(10).toString("hex")}`;
  const row = {
    id,
    seller_id: input.seller.id,
    amount_cents: amountCents,
    currency_code: (input.currencyCode || masked?.currency || "usd").toLowerCase().slice(0, 8),
    method: methodRaw,
    provider: input.provider ?? "manual",
    provider_payout_id: null,
    provider_batch_id: null,
    status: "paid",
    failure_reason: null,
    idempotency_key: null,
    account_snapshot: masked ? JSON.stringify(masked) : null,
    reference: input.reference?.trim().slice(0, 120) || null,
    period_from: input.periodFrom?.trim().slice(0, 20) || null,
    period_to: input.periodTo?.trim().slice(0, 20) || null,
    notes: input.notes?.trim().slice(0, 500) || null,
    paid_at: paidAt,
    created_by_user_id: input.actorId,
    created_at: now,
    updated_at: now,
    deleted_at: null,
  };
  await pg("referral_payout").insert(row);
  await recordAudit(container, {
    actorId: input.actorId,
    action: "referral.payout_create",
    entity: "referral_payout",
    entityId: id,
    after: { seller_id: input.seller.id, amount_cents: amountCents, method: methodRaw, reference: row.reference },
  });
  return projectPayout({ ...row, account_snapshot: masked });
}

export async function voidSellerPayout(
  container: MedusaContainer,
  input: { sellerId: string; payoutId: string; reason?: string | null; actorId: string | null }
): Promise<ReferralPayoutRow> {
  const pg = container.resolve<Knex>(ContainerRegistrationKeys.PG_CONNECTION);
  const existing = (await pg("referral_payout")
    .whereNull("deleted_at")
    .where({ id: input.payoutId, seller_id: input.sellerId })
    .first()) as Record<string, unknown> | undefined;
  if (!existing) throw new ReferralPayoutError("payout_not_found", "Payout not found.", 404);
  if (existing["status"] === "voided") throw new ReferralPayoutError("already_voided", "Payout is already voided.", 409);

  const noteSuffix = input.reason?.trim() ? `Voided: ${input.reason.trim().slice(0, 200)}` : "Voided";
  const nextNotes = existing["notes"] ? `${String(existing["notes"])} · ${noteSuffix}` : noteSuffix;
  const now = new Date();
  const [updated] = (await pg("referral_payout")
    .where({ id: input.payoutId, seller_id: input.sellerId })
    .update({ status: "voided", notes: nextNotes.slice(0, 500), updated_at: now })
    .returning("*")) as Array<Record<string, unknown>>;

  await recordAudit(container, {
    actorId: input.actorId,
    action: "referral.payout_void",
    entity: "referral_payout",
    entityId: input.payoutId,
    before: { status: existing["status"], amount_cents: existing["amount_cents"] },
    after: { status: "voided", reason: input.reason?.trim() || null },
  });
  return projectPayout(updated ?? { ...existing, status: "voided", notes: nextNotes });
}
