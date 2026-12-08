import Stripe from "stripe";

/**
 * F19 · The ONLY door to Stripe Connect for the affiliate payouts.
 *
 * A small interface (`AffiliateStripe`) with a real implementation over the `stripe` package and, in the tests, a fake that is
 * INJECTED (`setAffiliateStripe`) — the payout logic never asks "is this a test?". Nothing in this file logs a key, a token, an
 * account link or a Stripe body: errors leave it as a short code (`classifyStripeError`).
 *
 * Environment: `STRIPE_SECRET_KEY` (the same key as the shop), `STRIPE_CONNECT_WEBHOOK_SECRET` (one `whsec_…`, or several separated by
 * commas: Stripe signs the «your account» and the «connected accounts» endpoints with different secrets).
 */

export interface StripeConnectStatus {
  configured: boolean;
  mode: "test" | "live" | null;
}

/** Whether the secret key is there, and which mode it is in (by prefix). The key itself is never exposed. */
export function stripeConnectStatus(env: Record<string, string | undefined> = process.env): StripeConnectStatus {
  const key = String(env.STRIPE_SECRET_KEY ?? "").trim();
  if (/^(sk|rk)_test_/.test(key)) return { configured: true, mode: "test" };
  if (/^(sk|rk)_live_/.test(key)) return { configured: true, mode: "live" };
  return { configured: false, mode: null };
}

/** The webhook secrets, in order (a comma-separated list is allowed). Only `whsec_…` values count. */
export function connectWebhookSecrets(env: Record<string, string | undefined> = process.env): string[] {
  return String(env.STRIPE_CONNECT_WEBHOOK_SECRET ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter((s) => s.startsWith("whsec_"));
}

export const webhookConfigured = (env: Record<string, string | undefined> = process.env): boolean => connectWebhookSecrets(env).length > 0;

// ── The interface ────────────────────────────────────────────────────────────

export interface ConnectAccount {
  id: string;
  details_submitted: boolean;
  payouts_enabled: boolean;
  charges_enabled: boolean;
  /** `active` | `inactive` | `pending` | undefined (when Stripe does not report it). */
  transfers_capability: string | null;
  requirements_currently_due: number;
  requirements_past_due: number;
  /** Set when Stripe disabled the account (`requirements.past_due`, `rejected.*`, …): a short code, no details. */
  disabled_reason: string | null;
}

export interface CreateTransferInput {
  /** Cents, positive integer. */
  amount: number;
  currency: "usd";
  destination: string;
  transfer_group: string;
  metadata: Record<string, string>;
  /** Goes to Stripe as the `Idempotency-Key`: the same key never moves money twice. */
  idempotencyKey: string;
}

export interface TransferResult {
  id: string;
  amount: number;
  reversed: boolean;
}

/** What the webhook handler reads out of an event. A deliberately narrow view: no bank data ever gets here. */
export interface ConnectEvent {
  id: string;
  type: string;
  /** The connected account the event is about (Connect events), when there is one. */
  account: string | null;
  livemode: boolean;
  /** `data.object` as a plain object; handlers read only the few fields they need. */
  object: Record<string, unknown>;
}

export interface AffiliateStripe {
  createExpressAccount(input: { email: string | null; country: "US"; metadata: Record<string, string>; idempotencyKey: string }): Promise<{ id: string }>;
  createAccountLink(input: { account: string; refreshUrl: string; returnUrl: string }): Promise<{ url: string }>;
  retrieveAccount(accountId: string): Promise<ConnectAccount>;
  createTransfer(input: CreateTransferInput): Promise<TransferResult>;
  createLoginLink(accountId: string): Promise<{ url: string }>;
  /**
   * The transfer already created for one of our payouts (matched by `metadata.payout_id` inside its transfer group), or null.
   * Used before sending a SECOND transfer for a payout whose first answer we never saw (the idempotency key lives only 24 h).
   */
  findTransfer(input: { destination: string; transfer_group: string; payout_id: string }): Promise<TransferResult | null>;
  /** Verifies the signature and returns the event; throws `StripeSignatureError` on a bad one. Never trusts the body without it. */
  constructEvent(rawBody: Buffer | string, signature: string | undefined): ConnectEvent;
}

export class StripeSignatureError extends Error {
  constructor() {
    super("Invalid Stripe signature.");
    this.name = "StripeSignatureError";
  }
}

// ── Error → short code ───────────────────────────────────────────────────────

export const FAILURE_REASONS = [
  "insufficient_funds",
  "account_restricted",
  "invalid_account",
  "rate_limited",
  "network",
  "over_limit",
  "reversed",
  "no_longer_payable",
  "unknown",
] as const;
export type FailureReason = (typeof FAILURE_REASONS)[number];

/**
 * Turns whatever the Stripe SDK threw into one of a few codes. Reads only `type`, `code`, `statusCode` — never the message (it can
 * carry account ids and amounts), which is never stored or logged. Pure.
 */
export function classifyStripeError(err: unknown): FailureReason {
  const e = (err ?? {}) as { type?: unknown; code?: unknown; statusCode?: unknown; rawType?: unknown };
  const type = String(e.type ?? e.rawType ?? "");
  const code = String(e.code ?? "");
  const status = Number(e.statusCode ?? 0);
  if (code === "balance_insufficient" || code === "insufficient_funds") return "insufficient_funds";
  if (code === "transfers_not_allowed" || code === "account_closed" || code === "platform_account_required" || code === "account_restricted") return "account_restricted";
  if (code === "account_invalid" || code === "resource_missing" || code === "invalid_account" || code === "account_country_invalid_address") return "invalid_account";
  if (type === "StripeRateLimitError" || code === "rate_limit" || status === 429) return "rate_limited";
  if (type === "StripeConnectionError" || type === "StripeAPIError" || (status >= 500 && status < 600) || /^(ECONNRESET|ETIMEDOUT|ENOTFOUND|ECONNREFUSED|EAI_AGAIN)$/.test(code)) return "network";
  if (type === "StripePermissionError") return "account_restricted";
  return "unknown";
}

/**
 * True when we cannot know whether Stripe created the transfer (the connection dropped, Stripe answered 5xx): the payout must NOT be
 * marked failed and sent again under a new key — it stays `processing` and is reconciled with the SAME key. A 4xx answer, a card
 * error, a rate limit: Stripe refused, nothing was created. Pure.
 */
export function isIndeterminateError(err: unknown): boolean {
  const e = (err ?? {}) as { type?: unknown; statusCode?: unknown; code?: unknown };
  const status = Number(e.statusCode ?? 0);
  if (status >= 400 && status < 500) return false;
  const type = String(e.type ?? "");
  if (type === "StripeConnectionError" || type === "StripeAPIError") return true;
  if (status >= 500) return true;
  if (/^(ECONNRESET|ETIMEDOUT|ENOTFOUND|ECONNREFUSED|EAI_AGAIN|EPIPE)$/.test(String(e.code ?? ""))) return true;
  return classifyStripeError(err) === "unknown" && !status;
}

/** Failure codes that may heal by themselves, so a retry makes sense. The rest wait for a person. */
export const RETRYABLE_REASONS: ReadonlySet<FailureReason> = new Set<FailureReason>(["insufficient_funds", "rate_limited", "network", "account_restricted", "unknown"]);

// ── Mapping an account to what we store ──────────────────────────────────────

export type OnboardingStatus = "not_started" | "pending" | "complete";

/**
 * What we keep of a Stripe account: `complete` only when she finished the form AND transfers are active; `payouts_enabled` = money
 * can be sent to her (transfers active) and Stripe can deposit it (payouts enabled). `requirements_due` is a plain boolean. Pure.
 */
export function accountState(a: Pick<ConnectAccount, "details_submitted" | "payouts_enabled" | "transfers_capability" | "requirements_currently_due" | "requirements_past_due" | "disabled_reason">): {
  status: OnboardingStatus;
  payouts_enabled: boolean;
  requirements_due: boolean;
} {
  const transfersOk = a.transfers_capability === null || a.transfers_capability === "active";
  const complete = a.details_submitted && transfersOk && !a.disabled_reason;
  return {
    status: complete ? "complete" : "pending",
    payouts_enabled: complete && a.payouts_enabled,
    requirements_due: a.requirements_currently_due > 0 || a.requirements_past_due > 0,
  };
}

// ── The real implementation ──────────────────────────────────────────────────

const count = (v: unknown): number => (Array.isArray(v) ? v.length : 0);

export function toConnectAccount(a: Stripe.Account): ConnectAccount {
  const transfers = (a.capabilities as Record<string, string> | undefined)?.["transfers"];
  const disabled = a.requirements?.disabled_reason ?? null;
  return {
    id: a.id,
    details_submitted: Boolean(a.details_submitted),
    payouts_enabled: Boolean(a.payouts_enabled),
    charges_enabled: Boolean(a.charges_enabled),
    transfers_capability: transfers ?? null,
    requirements_currently_due: count(a.requirements?.currently_due),
    requirements_past_due: count(a.requirements?.past_due),
    // `requirements.pending_verification` and the like are not a restriction: only a real disabling reason is.
    disabled_reason: disabled && /^(rejected|listed|platform_paused|under_review)/.test(disabled) ? disabled : null,
  };
}

/**
 * The Stripe client over the official package. `secretKey` / `webhookSecrets` come from the environment at the call site; nothing is
 * read from a global here so the class is testable with a fake `Stripe`.
 */
export class RealAffiliateStripe implements AffiliateStripe {
  private readonly stripe: Stripe;
  constructor(
    secretKey: string,
    private readonly webhookSecrets: readonly string[],
    stripe?: Stripe
  ) {
    this.stripe = stripe ?? new Stripe(secretKey, { maxNetworkRetries: 1, timeout: 20_000, appInfo: { name: "optica-affiliate-payouts" } });
  }

  async createExpressAccount(input: { email: string | null; country: "US"; metadata: Record<string, string>; idempotencyKey: string }): Promise<{ id: string }> {
    const acct = await this.stripe.accounts.create(
      {
        type: "express",
        country: input.country,
        ...(input.email ? { email: input.email } : {}),
        capabilities: { transfers: { requested: true } },
        metadata: input.metadata,
      },
      { idempotencyKey: input.idempotencyKey }
    );
    return { id: acct.id };
  }

  async createAccountLink(input: { account: string; refreshUrl: string; returnUrl: string }): Promise<{ url: string }> {
    const link = await this.stripe.accountLinks.create({ account: input.account, refresh_url: input.refreshUrl, return_url: input.returnUrl, type: "account_onboarding" });
    return { url: link.url };
  }

  async retrieveAccount(accountId: string): Promise<ConnectAccount> {
    return toConnectAccount(await this.stripe.accounts.retrieve(accountId));
  }

  async createTransfer(input: CreateTransferInput): Promise<TransferResult> {
    const t = await this.stripe.transfers.create(
      { amount: input.amount, currency: input.currency, destination: input.destination, transfer_group: input.transfer_group, metadata: input.metadata },
      { idempotencyKey: input.idempotencyKey }
    );
    return { id: t.id, amount: t.amount, reversed: Boolean(t.reversed) };
  }

  async createLoginLink(accountId: string): Promise<{ url: string }> {
    const l = await this.stripe.accounts.createLoginLink(accountId);
    return { url: l.url };
  }

  async findTransfer(input: { destination: string; transfer_group: string; payout_id: string }): Promise<TransferResult | null> {
    const list = await this.stripe.transfers.list({ destination: input.destination, transfer_group: input.transfer_group, limit: 100 });
    const hit = list.data.find((t) => t.metadata?.["payout_id"] === input.payout_id && !t.reversed);
    return hit ? { id: hit.id, amount: hit.amount, reversed: Boolean(hit.reversed) } : null;
  }

  constructEvent(rawBody: Buffer | string, signature: string | undefined): ConnectEvent {
    if (!signature || !this.webhookSecrets.length) throw new StripeSignatureError();
    for (const secret of this.webhookSecrets) {
      try {
        const ev = this.stripe.webhooks.constructEvent(rawBody, signature, secret);
        return {
          id: ev.id,
          type: ev.type,
          account: (ev as { account?: string }).account ?? null,
          livemode: Boolean(ev.livemode),
          object: ((ev.data?.object as unknown as Record<string, unknown>) ?? {}) as Record<string, unknown>,
        };
      } catch {
        // try the next secret
      }
    }
    throw new StripeSignatureError();
  }
}

// ── Resolver (injection) ─────────────────────────────────────────────────────

let injected: AffiliateStripe | null = null;

/** Tests (and nothing else) install a fake here; `null` goes back to the real one. */
export function setAffiliateStripe(client: AffiliateStripe | null): void {
  injected = client;
}

/**
 * The client in force: the injected one, else the real one built from the environment, else `null` (Stripe not configured: the
 * whole module stays quiet). Callers that move money pass the result through; they never read the environment themselves.
 */
export function getAffiliateStripe(env: Record<string, string | undefined> = process.env): AffiliateStripe | null {
  if (injected) return injected;
  if (!stripeConnectStatus(env).configured) return null;
  return new RealAffiliateStripe(String(env.STRIPE_SECRET_KEY).trim(), connectWebhookSecrets(env));
}
