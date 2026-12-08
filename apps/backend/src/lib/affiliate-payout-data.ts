import crypto from "crypto";
import type { Knex } from "@mikro-orm/knex";
import type { INotificationModuleService, Logger, MedusaContainer } from "@medusajs/framework/types";
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils";
import { localParts } from "./alerts";
import {
  MAX_AUTO_ATTEMPTS,
  executeRun,
  planRun,
  reconcileProcessing,
  retryPayout,
  storedPayoutPref,
  type FactOrder,
  type ItemResult,
  type NewPayout,
  type PayoutLite,
  type PayoutRow,
  type PayoutStore,
  type Plan,
  type PlanSeller,
  type PlanSettings,
  type RetryCheck,
  type RunHooks,
  type PayoutTrigger,
  type Skipped,
  payableOf,
} from "./affiliate-payout-run";
import { getAffiliateStripe, type AffiliateStripe, type FailureReason } from "./affiliate-stripe";
import { getAffiliateSettings, type AffiliateSettings } from "./affiliates";
import { recordAudit } from "./audit";
import { resolveEmailLocale } from "./email/copy";
import { esc, shell } from "./email/order-confirmation";
import { fetchBoardOrdersByIds, normalizeSellerCodeLoose } from "./order-board";
import { sellerFactOrders, type SellerFactOrder } from "./sales-analytics";
import { saleCommission, sellerService, statsDayFilter } from "./sellers";
import { resolveStoreSettings } from "./store-settings";
import { defaultStorefrontOrigin } from "./storefront-origin";
import { tenant } from "./tenant";

/**
 * F19 · The data side of the automatic payouts: the Postgres `PayoutStore`, loading the facts the engine plans from, the orchestration
 * the daily job and the owner's routes share, and the failure notices (the dashboard figure and the email). The arithmetic is in
 * affiliate-payout-run.ts (pure); nothing here calls Stripe except through the injected `AffiliateStripe`.
 */

const pgOf = (c: MedusaContainer) => c.resolve<Knex>(ContainerRegistrationKeys.PG_CONNECTION);
const loggerOf = (c: MedusaContainer) => c.resolve<Logger>(ContainerRegistrationKeys.LOGGER);

const isoOf = (v: unknown): string | null => (v instanceof Date ? v.toISOString() : typeof v === "string" && v ? v : null);

export function toPayoutRow(r: Record<string, unknown>): PayoutRow {
  const snap = r["account_snapshot"] as { stripe_account_id?: unknown } | null;
  return {
    id: String(r["id"]),
    seller_id: String(r["seller_id"]),
    amount_cents: Number(r["amount_cents"]) || 0,
    status: String(r["status"]),
    provider: String(r["provider"]),
    provider_payout_id: (r["provider_payout_id"] as string | null) ?? null,
    failure_reason: (r["failure_reason"] as string | null) ?? null,
    idempotency_key: (r["idempotency_key"] as string | null) ?? null,
    cycle: (r["cycle"] as string | null) ?? null,
    trigger: (r["trigger"] as string | null) ?? null,
    attempts: Number(r["attempts"]) || 0,
    failed_at: isoOf(r["failed_at"]),
    paid_at: isoOf(r["paid_at"]),
    bank_failed_at: isoOf(r["bank_failed_at"]),
    orders_snapshot: Array.isArray(r["orders_snapshot"]) ? (r["orders_snapshot"] as PayoutRow["orders_snapshot"]) : null,
    destination: typeof snap?.stripe_account_id === "string" ? snap.stripe_account_id : null,
    created_at: isoOf(r["created_at"]) ?? "",
    updated_at: isoOf(r["updated_at"]) ?? "",
  };
}

/** The Postgres store of the engine. A unique key or (seller, cycle) already present means «already done»: insert answers null. */
export function pgPayoutStore(container: MedusaContainer): PayoutStore {
  const pg = pgOf(container);
  return {
    async insert(n: NewPayout): Promise<PayoutRow | null> {
      const now = new Date();
      const failed = n.failed_reason !== undefined;
      const row = {
        id: `rpay_${crypto.randomBytes(10).toString("hex")}`,
        seller_id: n.seller_id,
        amount_cents: n.amount_cents,
        currency_code: "usd",
        method: "stripe_connect",
        provider: "stripe_connect",
        provider_payout_id: null,
        provider_batch_id: null,
        status: failed ? "failed" : "processing",
        failure_reason: failed ? n.failed_reason : null,
        idempotency_key: n.idempotency_key,
        // Only the Stripe account id (an `acct_…` is an address, not a secret); never bank data.
        account_snapshot: JSON.stringify({ method: "stripe_connect", stripe_account_id: n.destination }),
        reference: n.cycle,
        period_from: null,
        period_to: null,
        notes: null,
        paid_at: null,
        created_by_user_id: n.actor_id,
        cycle: n.cycle,
        trigger: n.trigger,
        attempts: failed ? 1 : 0,
        failed_at: failed ? now : null,
        orders_snapshot: JSON.stringify(n.orders_snapshot),
        created_at: now,
        updated_at: now,
        deleted_at: null,
      };
      const out = (await pg("referral_payout").insert(row).onConflict().ignore().returning("*")) as Array<Record<string, unknown>>;
      return out.length ? toPayoutRow(out[0]) : null;
    },
    async update(id, patch): Promise<PayoutRow | null> {
      const data: Record<string, unknown> = { ...patch, updated_at: new Date() };
      if (patch.orders_snapshot !== undefined) data["orders_snapshot"] = patch.orders_snapshot === null ? null : JSON.stringify(patch.orders_snapshot);
      for (const k of ["failed_at", "paid_at"] as const) if (typeof patch[k] === "string") data[k] = new Date(patch[k] as string);
      const out = (await pg("referral_payout").where({ id }).whereNull("deleted_at").update(data).returning("*")) as Array<Record<string, unknown>>;
      return out.length ? toPayoutRow(out[0]) : null;
    },
    async listStale(olderThanMs: number): Promise<PayoutRow[]> {
      const cutoff = new Date(Date.now() - olderThanMs);
      const rows = (await pg("referral_payout").whereNull("deleted_at").where({ status: "processing", provider: "stripe_connect" }).where("updated_at", "<", cutoff).orderBy("created_at", "asc").limit(200)) as Array<Record<string, unknown>>;
      return rows.map(toPayoutRow);
    },
    async listRetryable(maxAttempts: number): Promise<PayoutRow[]> {
      const rows = (await pg("referral_payout").whereNull("deleted_at").where({ status: "failed", provider: "stripe_connect" }).where("attempts", "<", maxAttempts).whereNotNull("cycle").whereRaw("failure_reason IS DISTINCT FROM 'reversed'").orderBy("created_at", "asc").limit(200)) as Array<Record<string, unknown>>;
      return rows.map(toPayoutRow);
    },
  };
}

// ── Loading what the plan reads ──────────────────────────────────────────────

export const planSettingsOf = (s: AffiliateSettings): PlanSettings => ({ hold_days: s.payout_hold_days, min_cents: s.payout_min_cents, max_per_payout_cents: s.max_per_payout_cents, max_per_day_cents: s.max_per_day_cents });

/** The store's local day (`YYYY-MM-DD`). */
export const todayLocal = (now = new Date()): string => localParts(now, tenant().timezone).date;

/** How a promoter row reads for the engine. Pure. */
export function planSellerOf(row: Record<string, unknown>): PlanSeller {
  const pa = (row["payout_account"] && typeof row["payout_account"] === "object" ? row["payout_account"] : null) as Record<string, unknown> | null;
  const connected = pa?.["method"] === "stripe_connect" && typeof pa?.["stripe_account_id"] === "string" && pa["stripe_account_id"] !== "";
  return {
    id: String(row["id"]),
    name: String(row["name"] ?? ""),
    code: String(row["code"] ?? "").toUpperCase(),
    eligible: row["status"] === undefined || row["status"] === "approved" ? row["active"] !== false && !row["deleted_at"] : false,
    pref: storedPayoutPref(row["payout_pref"]),
    account_id: connected ? String(pa?.["stripe_account_id"]) : null,
    // Money goes only to an account Stripe says is complete and able to transfer, whose bank has not refused a deposit.
    payouts_enabled: connected && pa?.["payouts_enabled"] === true && pa?.["stripe_onboarding_status"] === "complete" && pa?.["bank_payout_failed"] !== true,
  };
}

/** Which of these orders are canceled, refunded or unpaid (they earn nothing). Reads the order board, in batches. Throws if it cannot read: no payout is made on a guess. */
export async function loadTerminalIds(container: MedusaContainer, orderIds: readonly string[]): Promise<Set<string>> {
  const out = new Set<string>();
  const ids = [...new Set(orderIds)];
  for (let i = 0; i < ids.length; i += 100) {
    const found = await fetchBoardOrdersByIds(container, ids.slice(i, i + 100));
    for (const o of found) if (o.terminal) out.add(o.id);
  }
  return out;
}

/**
 * Web purchases → the engine's facts, per promoter code. The commission is the SAME arithmetic as Vendedores and the dashboard
 * (`saleCommission`: % of each line's net, rounded per line), turned into integer cents. Pure.
 */
export function factOrdersOf(orders: readonly SellerFactOrder[], pctByCode: ReadonlyMap<string, number>, terminal: ReadonlySet<string>): Map<string, FactOrder[]> {
  const out = new Map<string, FactOrder[]>();
  for (const o of orders) {
    if (o.channel !== "web") continue;
    const code = normalizeSellerCodeLoose(o.seller_code);
    if (!code || !pctByCode.has(code)) continue;
    const cents = Math.round(saleCommission({ total: o.total, tax_total: o.tax, shipping_total: 0, net_cents_lines: o.net_cents_lines }, pctByCode.get(code) ?? 0) * 100);
    const list = out.get(code) ?? [];
    list.push({ order_id: o.order_id, date: o.sold_date_local, commission_cents: cents, terminal: terminal.has(o.order_id) });
    out.set(code, list);
  }
  return out;
}

export class FactsError extends Error {
  constructor(readonly reason: "facts_truncated" | "facts_unreadable") {
    super(reason);
    this.name = "FactsError";
  }
}

export interface RunInputs {
  settings: AffiliateSettings;
  sellers: PlanSeller[];
  /** Raw promoter rows by id (for the dashboard and the route views). */
  rows: Map<string, Record<string, unknown>>;
  facts: Map<string, FactOrder[]>;
  payouts: Map<string, PayoutLite[]>;
  spent_today_cents: number;
}

async function payoutLites(container: MedusaContainer, sellerIds: readonly string[]): Promise<Map<string, PayoutLite[]>> {
  const out = new Map<string, PayoutLite[]>();
  if (!sellerIds.length) return out;
  const rows = (await pgOf(container)("referral_payout").whereNull("deleted_at").whereIn("seller_id", sellerIds as string[]).select("id", "seller_id", "status", "amount_cents", "cycle", "orders_snapshot")) as Array<Record<string, unknown>>;
  for (const r of rows) {
    const id = String(r["seller_id"]);
    const list = out.get(id) ?? [];
    list.push({ id: String(r["id"]), status: String(r["status"]), amount_cents: Number(r["amount_cents"]) || 0, cycle: (r["cycle"] as string | null) ?? null, orders_snapshot: Array.isArray(r["orders_snapshot"]) ? (r["orders_snapshot"] as PayoutLite["orders_snapshot"]) : null });
    out.set(id, list);
  }
  return out;
}

/** Cents the Stripe engine already sent (or has in flight) in the store's local `today`. */
export async function spentToday(container: MedusaContainer, today: string): Promise<number> {
  const since = new Date(Date.now() - 48 * 3_600_000);
  const rows = (await pgOf(container)("referral_payout").whereNull("deleted_at").where({ provider: "stripe_connect" }).whereIn("status", ["paid", "processing"]).where("updated_at", ">=", since).select("amount_cents", "status", "paid_at", "updated_at")) as Array<Record<string, unknown>>;
  const tz = tenant().timezone;
  return rows.filter((r) => localParts(new Date((r["paid_at"] ?? r["updated_at"]) as string | Date), tz).date === today).reduce((s, r) => s + (Number(r["amount_cents"]) || 0), 0);
}

/**
 * Everything the plan reads, for the promoters in `sellerIds` (all of them when absent). Refuses (throws `FactsError`) when the sales
 * list was cut off or cannot be read: a payout is never computed from a partial picture.
 */
export async function loadRunInputs(container: MedusaContainer, today: string, sellerIds?: readonly string[]): Promise<RunInputs> {
  const settings = await getAffiliateSettings(container);
  const all = (await sellerService(container).listSellers({ kind: "promoter" }, { take: 2000 })) as unknown as Record<string, unknown>[];
  const rows = all.filter((r) => !r["deleted_at"] && (!sellerIds || sellerIds.includes(String(r["id"]))));
  const pctByCode = new Map(rows.map((r) => [String(r["code"]).toUpperCase(), Number(r["commission_pct"]) || 0]));
  const idByCode = new Map(rows.map((r) => [String(r["code"]).toUpperCase(), String(r["id"])]));
  const payouts = await payoutLites(container, rows.map((r) => String(r["id"])));
  let sales: { orders: SellerFactOrder[]; truncated: boolean };
  try {
    sales = await sellerFactOrders(container, statsDayFilter({ from: null, to: null, store: "web" }));
  } catch {
    throw new FactsError("facts_unreadable");
  }
  if (sales.truncated) throw new FactsError("facts_truncated");
  // Only the purchases that could matter need their state read: the payable ones and those a payout already covers.
  const hold = settings.payout_hold_days;
  const covered = new Set<string>();
  for (const list of payouts.values()) for (const p of list) for (const e of p.orders_snapshot ?? []) covered.add(e.order_id);
  const preFacts = factOrdersOf(sales.orders, pctByCode, new Set());
  const need: string[] = [];
  for (const list of preFacts.values()) for (const f of list) if (f.commission_cents > 0 && (covered.has(f.order_id) || (Date.parse(`${today}T00:00:00Z`) - Date.parse(`${f.date}T00:00:00Z`)) / 86_400_000 > hold)) need.push(f.order_id);
  let terminal: Set<string>;
  try {
    terminal = await loadTerminalIds(container, need);
  } catch {
    throw new FactsError("facts_unreadable");
  }
  return {
    settings,
    sellers: rows.map(planSellerOf),
    rows: new Map(rows.map((r) => [String(r["id"]), r])),
    facts: new Map([...factOrdersOf(sales.orders, pctByCode, terminal)].flatMap(([code, list]) => (idByCode.has(code) ? ([[idByCode.get(code) as string, list]] as Array<[string, FactOrder[]]>) : []))),
    payouts,
    spent_today_cents: await spentToday(container, today),
  };
}

// ── Failure notices ──────────────────────────────────────────────────────────

const REASON_TEXT: Record<"es" | "en", Record<string, string>> = {
  es: {
    insufficient_funds: "Saldo insuficiente en Stripe",
    account_restricted: "La cuenta de la afiliada está restringida en Stripe",
    invalid_account: "La cuenta de Stripe de la afiliada no es válida",
    rate_limited: "Stripe pidió esperar (demasiadas peticiones)",
    network: "No hubo respuesta de Stripe (se reintenta)",
    over_limit: "Supera el tope por pago que configuraste",
    reversed: "Stripe revirtió la transferencia",
    no_longer_payable: "Ya no hay saldo pagable (hubo una devolución o un pago a mano)",
    unknown: "Error desconocido de Stripe",
  },
  en: {
    insufficient_funds: "Not enough balance in Stripe",
    account_restricted: "The affiliate's Stripe account is restricted",
    invalid_account: "The affiliate's Stripe account is not valid",
    rate_limited: "Stripe asked to slow down (too many requests)",
    network: "No answer from Stripe (it will be retried)",
    over_limit: "Over the per-payout ceiling you set",
    reversed: "Stripe reversed the transfer",
    no_longer_payable: "Nothing payable any more (a refund or a manual payout happened)",
    unknown: "Unknown Stripe error",
  },
};

/** A plain-language sentence for the OWNER for a failure code. */
export const failureTextOwner = (code: string | null | undefined, locale: "es" | "en" = "es"): string => REASON_TEXT[locale][String(code ?? "")] ?? REASON_TEXT[locale]["unknown"];

/** What the AFFILIATE reads: kind, never the platform's internals (her payout waits; the óptica is on it). */
export function failureTextAffiliate(code: string | null | undefined, locale: "es" | "en" = "es"): string {
  const c = String(code ?? "");
  const es: Record<string, string> = {
    account_restricted: "Stripe necesita que revises tu cuenta. Entra a «Ver mis depósitos en Stripe» o termina de conectarla.",
    invalid_account: "Tu cuenta de Stripe no se pudo usar. Vuelve a conectarla.",
    reversed: "Stripe revirtió este pago. Escríbenos y lo revisamos.",
  };
  const en: Record<string, string> = {
    account_restricted: "Stripe needs you to review your account. Open «See my deposits in Stripe» or finish connecting it.",
    invalid_account: "Your Stripe account could not be used. Please connect it again.",
    reversed: "Stripe reversed this payment. Write to us and we will look into it.",
  };
  const generic = locale === "en" ? "We could not send this payment yet. We are on it and will try again." : "Todavía no pudimos enviar este pago. Ya lo estamos revisando y se reintentará.";
  return (locale === "en" ? en : es)[c] ?? generic;
}

const money = (cents: number) => `$${(cents / 100).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

/** Who hears about a failed payout: the addresses the owner chose, else the store's administrator emails. */
export async function failureRecipients(container: MedusaContainer, settings?: AffiliateSettings): Promise<string[]> {
  const s = settings ?? (await getAffiliateSettings(container));
  if (s.payout_notify_emails.length) return s.payout_notify_emails;
  try {
    return (await resolveStoreSettings(container)).admin_notification_emails;
  } catch {
    return [];
  }
}

/**
 * A payout failed (or the bank refused a deposit): write it in the audit trail and email the owner. Best effort — the dashboard figure
 * does not depend on it (it counts the failed rows), and a mail that cannot go out is logged, never thrown.
 */
export async function notifyPayoutFailed(container: MedusaContainer, event: { payout_id: string | null; seller_id: string; amount_cents: number; reason: string; kind: "transfer" | "bank" }): Promise<void> {
  const logger = loggerOf(container);
  await recordAudit(container, { actorId: null, action: "affiliate.payout_failed", entity: "referral_payout", entityId: event.payout_id, after: { seller_id: event.seller_id, amount_cents: event.amount_cents, reason: event.reason, kind: event.kind } });
  try {
    const recipients = await failureRecipients(container);
    if (!recipients.length) return;
    const rows = (await sellerService(container).listSellers({ id: event.seller_id }, { take: 1 })) as unknown as Record<string, unknown>[];
    const name = String(rows[0]?.["name"] ?? "");
    const code = String(rows[0]?.["code"] ?? "");
    const locale = resolveEmailLocale(process.env.STORE_NOTIFICATION_LOCALE);
    const reason = failureTextOwner(event.reason, locale);
    const bank = event.kind === "bank";
    const copy =
      locale === "en"
        ? {
            subject: bank ? `Affiliate bank deposit failed: ${name}` : `Affiliate payout failed: ${name} (${money(event.amount_cents)})`,
            title: bank ? "A bank deposit to an affiliate failed" : "An affiliate payout was not made",
            body: bank ? `Stripe could not deposit the money sent to ${name} (${code}) into her bank account. The transfer already left your balance.` : `The automatic payout to ${name} (${code}) for ${money(event.amount_cents)} did not go through.`,
            why: "Reason",
            cta: "Open Referrals → Payments",
          }
        : {
            subject: bank ? `Falló el depósito bancario de una afiliada: ${name}` : `No se pudo pagar a una afiliada: ${name} (${money(event.amount_cents)})`,
            title: bank ? "Falló el depósito bancario a una afiliada" : "No se realizó el pago a una afiliada",
            body: bank ? `Stripe no pudo depositar en su banco el dinero enviado a ${name} (${code}). La transferencia ya salió de tu saldo.` : `El pago automático a ${name} (${code}) por ${money(event.amount_cents)} no se realizó.`,
            why: "Motivo",
            cta: "Abrir Referidos → Pagos",
          };
    const url = `${defaultStorefrontOrigin()}/admin?tab=referrals`;
    const reasonText = bank ? (locale === "en" ? "The bank refused the deposit" : "El banco rechazó el depósito") : reason;
    const bodyHtml = `
      <p style="margin:0 0 12px;font-size:14px;line-height:1.5">${esc(copy.body)}</p>
      <p style="margin:0 0 12px;font-size:14px"><strong>${esc(copy.why)}:</strong> ${esc(reasonText)}</p>
      <p style="margin:16px 0 0"><a href="${esc(url)}" style="display:inline-block;padding:10px 16px;background:#0f2537;color:#ffffff;text-decoration:none;border-radius:8px;font-weight:600;font-size:13px">${esc(copy.cta)}</a></p>`;
    const html = shell(copy.title, copy.body, bodyHtml, locale);
    const text = `${copy.title}\n\n${copy.body}\n${copy.why}: ${reasonText}\n${url}`;
    const notif = container.resolve<INotificationModuleService>(Modules.NOTIFICATION);
    for (const to of recipients) {
      await notif.createNotifications({ to, channel: "email", template: "affiliate-payout-failed-admin", trigger_type: "affiliate.payout_failed", resource_id: event.payout_id ?? event.seller_id, resource_type: "referral_payout", content: { subject: copy.subject, html, text } });
    }
  } catch (e) {
    logger.warn(`[affiliate-payouts] failure email not sent: ${(e as Error).message}`);
  }
}

export function hooksFor(container: MedusaContainer): RunHooks {
  const logger = loggerOf(container);
  return {
    log: (m) => logger.warn(m),
    onFailed: (row) => notifyPayoutFailed(container, { payout_id: row.id, seller_id: row.seller_id, amount_cents: row.amount_cents, reason: row.failure_reason ?? "unknown", kind: "transfer" }),
  };
}

// ── Orchestration ────────────────────────────────────────────────────────────

export interface NamedResult extends ItemResult {
  seller_name: string;
}

export interface RunSummary {
  status: "ok" | "disabled" | "not_configured" | "needs_confirm" | "error";
  trigger: PayoutTrigger;
  mode: "scheduled" | "now";
  today: string;
  error?: string;
  paid: number;
  paid_cents: number;
  failed: number;
  failed_cents: number;
  processing: number;
  skipped_count: number;
  results: NamedResult[];
  reconciled: NamedResult[];
  retried: NamedResult[];
  skipped: Skipped[];
}

const emptySummary = (trigger: PayoutTrigger, mode: "scheduled" | "now", today: string, status: RunSummary["status"]): RunSummary => ({ status, trigger, mode, today, paid: 0, paid_cents: 0, failed: 0, failed_cents: 0, processing: 0, skipped_count: 0, results: [], reconciled: [], retried: [], skipped: [] });

/** The plan for `today`, built from the real data. No money moves. */
export async function previewPayouts(container: MedusaContainer, opts: { mode: "scheduled" | "now"; sellerIds?: readonly string[]; now?: Date }): Promise<{ plan: Plan; inputs: RunInputs }> {
  const today = todayLocal(opts.now);
  const inputs = await loadRunInputs(container, today, opts.sellerIds);
  const plan = planRun({ sellers: inputs.sellers, facts: inputs.facts, payouts: inputs.payouts, settings: planSettingsOf(inputs.settings), today, mode: opts.mode, spent_today_cents: inputs.spent_today_cents });
  return { plan, inputs };
}

/** What `retryPayout` checks, against the live data: is she still payable, connected, within the ceilings. */
export function retryChecker(container: MedusaContainer, inputs: RunInputs, today: string, running: { spent: number }) {
  return async (row: PayoutRow): Promise<RetryCheck> => {
    const seller = inputs.sellers.find((s) => s.id === row.seller_id);
    if (!seller || !seller.eligible) return { ok: false, refusal: "inactive" };
    if (!seller.account_id) return { ok: false, refusal: "not_connected" };
    if (!seller.payouts_enabled) return { ok: false, refusal: "payouts_disabled" };
    const s = inputs.settings;
    if (row.amount_cents > s.max_per_payout_cents) return { ok: false, refusal: "over_limit" };
    // Payable now, WITHOUT this payout (it is failed, so it reserves nothing): it must still fit.
    const pb = payableOf({ orders: inputs.facts.get(seller.id) ?? [], payouts: inputs.payouts.get(seller.id) ?? [], today, hold_days: s.payout_hold_days });
    if (pb.available_cents < row.amount_cents) return { ok: false, refusal: "no_longer_payable" };
    if (running.spent + row.amount_cents > s.max_per_day_cents) return { ok: false, refusal: "daily_cap" };
    running.spent += row.amount_cents;
    return { ok: true, destination: seller.account_id };
  };
}

const named = (results: ItemResult[], names: Map<string, string>): NamedResult[] => results.map((r) => ({ ...r, seller_name: names.get(r.seller_id) ?? "" }));

function tally(sum: RunSummary): RunSummary {
  const all = [...sum.results, ...sum.reconciled, ...sum.retried];
  sum.paid = all.filter((r) => r.status === "paid").length;
  sum.paid_cents = all.filter((r) => r.status === "paid").reduce((a, r) => a + r.amount_cents, 0);
  sum.failed = all.filter((r) => r.status === "failed").length;
  sum.failed_cents = all.filter((r) => r.status === "failed").reduce((a, r) => a + r.amount_cents, 0);
  sum.processing = all.filter((r) => r.status === "processing").length;
  sum.skipped_count = sum.skipped.length + all.filter((r) => r.status === "skipped").length;
  return sum;
}

export interface RunOptions {
  trigger: PayoutTrigger;
  actorId: string | null;
  /** `scheduled` for the daily job; `now` for the owner's button. */
  mode: "scheduled" | "now";
  sellerIds?: readonly string[];
  /** The owner's explicit confirmation to run by hand with the automatic switch off. */
  confirm?: boolean;
  /** Retry earlier failures too (the daily job does; the owner's button does not). */
  retryFailed?: boolean;
  now?: Date;
}

/**
 * One run. Nothing happens unless Stripe is configured; and nothing is paid with the automatic switch off unless the owner confirmed
 * a manual run. Order: settle what a crashed run left `processing`, retry earlier failures (daily job), then plan and pay.
 * Never throws for an expected condition: the summary says what happened.
 */
export async function runPayouts(container: MedusaContainer, opts: RunOptions, stripeOverride?: AffiliateStripe | null): Promise<RunSummary> {
  const today = todayLocal(opts.now);
  const stripe = stripeOverride === undefined ? getAffiliateStripe() : stripeOverride;
  if (!stripe) return emptySummary(opts.trigger, opts.mode, today, "not_configured");
  const settings = await getAffiliateSettings(container);
  if (!settings.auto_payouts_enabled) {
    if (opts.trigger === "auto") return emptySummary(opts.trigger, opts.mode, today, "disabled");
    if (opts.confirm !== true) return emptySummary(opts.trigger, opts.mode, today, "needs_confirm");
  }
  const logger = loggerOf(container);
  const store = pgPayoutStore(container);
  const hooks = hooksFor(container);
  const summary = emptySummary(opts.trigger, opts.mode, today, "ok");
  try {
    const inputs = await loadRunInputs(container, today, opts.sellerIds);
    const names = new Map(inputs.sellers.map((s) => [s.id, s.name]));
    const ctx = { store, stripe, trigger: opts.trigger, actorId: opts.actorId, hooks };

    summary.reconciled = named(await reconcileProcessing({ store, stripe, hooks }), names);

    if (opts.retryFailed) {
      const running = { spent: inputs.spent_today_cents };
      const check = retryChecker(container, inputs, today, running);
      for (const row of await store.listRetryable(MAX_AUTO_ATTEMPTS)) {
        if (opts.sellerIds && !opts.sellerIds.includes(row.seller_id)) continue;
        summary.retried.push(...named([await retryPayout(row, { ...ctx, trigger: "auto", check })], names));
      }
      // What was just paid by a retry is out of the day's room and out of what is payable: re-read before planning.
      Object.assign(inputs, await loadRunInputs(container, today, opts.sellerIds));
    }

    const plan = planRun({ sellers: inputs.sellers, facts: inputs.facts, payouts: inputs.payouts, settings: planSettingsOf(inputs.settings), today, mode: opts.mode, spent_today_cents: inputs.spent_today_cents });
    summary.skipped = plan.skipped;
    summary.results = named(await executeRun(plan, ctx), names);
  } catch (e) {
    summary.status = "error";
    summary.error = e instanceof FactsError ? e.reason : "run_failed";
    logger.error(`[affiliate-payouts] run stopped: ${(e as Error).message}`);
  }
  tally(summary);
  await recordAudit(container, {
    actorId: opts.actorId,
    action: "affiliate.payout_run",
    entity: "affiliate_payout",
    entityId: null,
    after: { trigger: opts.trigger, mode: opts.mode, status: summary.status, error: summary.error ?? null, paid: summary.paid, paid_cents: summary.paid_cents, failed: summary.failed, failed_cents: summary.failed_cents, processing: summary.processing, skipped: summary.skipped_count, today },
  });
  return summary;
}

/** The owner's «retry» of one failed payout (under a new key; no attempts ceiling). */
export async function retryOne(container: MedusaContainer, payoutId: string, actorId: string | null, stripeOverride?: AffiliateStripe | null): Promise<{ status: "not_configured" | "not_found" | "not_failed" | "error"; error?: string } | { status: "done"; result: NamedResult }> {
  const stripe = stripeOverride === undefined ? getAffiliateStripe() : stripeOverride;
  if (!stripe) return { status: "not_configured" };
  const store = pgPayoutStore(container);
  const found = (await pgOf(container)("referral_payout").whereNull("deleted_at").where({ id: payoutId, provider: "stripe_connect" }).first()) as Record<string, unknown> | undefined;
  if (!found) return { status: "not_found" };
  const row = toPayoutRow(found);
  if (row.status !== "failed") return { status: "not_failed" };
  try {
    const today = todayLocal();
    const inputs = await loadRunInputs(container, today, [row.seller_id]);
    const names = new Map(inputs.sellers.map((s) => [s.id, s.name]));
    const check = retryChecker(container, inputs, today, { spent: inputs.spent_today_cents });
    const result = await retryPayout(row, { store, stripe, trigger: "manual", actorId, hooks: hooksFor(container), check });
    await recordAudit(container, { actorId, action: "affiliate.payout_retry", entity: "referral_payout", entityId: payoutId, after: { status: result.status, reason: result.failure_reason ?? null, note: result.note ?? null } });
    return { status: "done", result: { ...result, seller_name: names.get(row.seller_id) ?? "" } };
  } catch (e) {
    loggerOf(container).error(`[affiliate-payouts] retry ${payoutId} stopped: ${(e as Error).message}`);
    return { status: "error", error: e instanceof FactsError ? e.reason : "retry_failed" };
  }
}

// ── The owner's board: what failed ───────────────────────────────────────────

export interface FailedPayoutRow {
  payout_id: string | null;
  seller_id: string;
  seller_name: string;
  /** Dollars. */
  amount: number;
  amount_cents: number;
  reason: string;
  reason_text: string;
  failed_at: string | null;
  /** `transfer`: the payout was not made. `bank`: it was sent but her bank refused the deposit. */
  kind: "transfer" | "bank";
}

export interface AffiliatePayoutsAlert {
  failed: number;
  failed_amount: number;
  rows: FailedPayoutRow[];
}

/**
 * The payouts that need the owner: failed ones (not made) and deposits her bank refused. Derived from the rows themselves, so it clears
 * by itself when a retry succeeds, a manual payout replaces it, or it is discarded. Online store only: affiliates are web commissions.
 */
export async function affiliatePayoutsAlert(container: MedusaContainer, locale: "es" | "en" = "es"): Promise<AffiliatePayoutsAlert> {
  const pg = pgOf(container);
  const [failed, sellers] = await Promise.all([
    pg("referral_payout").whereNull("deleted_at").where({ status: "failed" }).orderBy("failed_at", "desc").limit(200) as unknown as Promise<Array<Record<string, unknown>>>,
    sellerService(container).listSellers({ kind: "promoter" }, { take: 2000 }) as unknown as Promise<Record<string, unknown>[]>,
  ]);
  const by = new Map(sellers.filter((s) => !s["deleted_at"]).map((s) => [String(s["id"]), s]));
  const rows: FailedPayoutRow[] = failed.map((r) => {
    const cents = Number(r["amount_cents"]) || 0;
    return { payout_id: String(r["id"]), seller_id: String(r["seller_id"]), seller_name: String(by.get(String(r["seller_id"]))?.["name"] ?? ""), amount: cents / 100, amount_cents: cents, reason: String(r["failure_reason"] ?? "unknown"), reason_text: failureTextOwner(r["failure_reason"] as string | null, locale), failed_at: isoOf(r["failed_at"]), kind: "transfer" };
  });
  for (const s of by.values()) {
    const pa = s["payout_account"] as Record<string, unknown> | null;
    if (pa?.["bank_payout_failed"] !== true) continue;
    const last = (await pg("referral_payout").whereNull("deleted_at").where({ seller_id: s["id"], status: "paid", provider: "stripe_connect" }).whereNotNull("bank_failed_at").orderBy("bank_failed_at", "desc").first()) as Record<string, unknown> | undefined;
    const cents = Number(last?.["amount_cents"]) || 0;
    rows.push({ payout_id: last ? String(last["id"]) : null, seller_id: String(s["id"]), seller_name: String(s["name"] ?? ""), amount: cents / 100, amount_cents: cents, reason: "bank_failed", reason_text: locale === "en" ? "The bank refused the deposit" : "El banco rechazó el depósito", failed_at: isoOf(last?.["bank_failed_at"]), kind: "bank" });
  }
  rows.sort((a, b) => String(b.failed_at ?? "").localeCompare(String(a.failed_at ?? "")));
  return { failed: rows.length, failed_amount: rows.reduce((a, r) => a + r.amount_cents, 0) / 100, rows };
}

export type { FailureReason };
