import crypto from "crypto";
import type { Knex } from "@mikro-orm/knex";
import type { INotificationModuleService, Logger, MedusaContainer } from "@medusajs/framework/types";
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils";
import { withStripe } from "./affiliate-connect";
import { notifyPayoutFailed } from "./affiliate-payout-data";
import { accountState, toConnectAccount, type ConnectEvent } from "./affiliate-stripe";
import { recordAudit } from "./audit";
import { resolveEmailLocale } from "./email/copy";
import { esc, shell } from "./email/order-confirmation";
import type { StoredPayoutAccount } from "./payout-account";
import { sellerService } from "./sellers";
import { defaultStorefrontOrigin } from "./storefront-origin";
import type Stripe from "stripe";

/**
 * F19 · What Stripe tells us (the Connect webhook), already verified by `constructEvent`. One entry per Stripe event id: a repeated
 * delivery finds its row in `affiliate_payout_event` and changes nothing. Only the few fields a handler needs are kept
 * (`payload_min`), never a bank detail, never the whole body.
 *
 * Events: `account.updated`, `transfer.reversed`, `payout.failed`, `payout.paid`, `account.application.deauthorized`. Others are stored
 * (so they are not processed twice) and ignored.
 */

const pgOf = (c: MedusaContainer) => c.resolve<Knex>(ContainerRegistrationKeys.PG_CONNECTION);

export const HANDLED_EVENTS = ["account.updated", "transfer.reversed", "payout.failed", "payout.paid", "account.application.deauthorized"] as const;

const str = (v: unknown, max = 120): string | null => (typeof v === "string" && v ? v.slice(0, max) : null);

/** The minimum of an event worth keeping. Pure; reads only the named fields. */
export function payloadMin(ev: ConnectEvent): Record<string, unknown> {
  const o = ev.object;
  const out: Record<string, unknown> = { object_id: str(o["id"]), account: ev.account, livemode: ev.livemode };
  switch (ev.type) {
    case "account.updated":
      out["details_submitted"] = o["details_submitted"] === true;
      out["payouts_enabled"] = o["payouts_enabled"] === true;
      break;
    case "transfer.reversed":
      out["amount"] = Number(o["amount"]) || 0;
      out["reversed"] = o["reversed"] === true;
      break;
    case "payout.failed":
    case "payout.paid":
      out["amount"] = Number(o["amount"]) || 0;
      out["status"] = str(o["status"], 24);
      out["failure_code"] = str(o["failure_code"], 60);
      break;
    default:
      break;
  }
  return out;
}

interface SellerHit {
  id: string;
  name: string;
  email: string | null;
  payout_account: StoredPayoutAccount | null;
}

async function sellerByAccount(container: MedusaContainer, accountId: string | null): Promise<SellerHit | null> {
  if (!accountId) return null;
  const row = (await pgOf(container)("seller").whereNull("deleted_at").where({ kind: "promoter" }).whereRaw("payout_account->>'stripe_account_id' = ?", [accountId]).first()) as Record<string, unknown> | undefined;
  if (!row) return null;
  return { id: String(row["id"]), name: String(row["name"] ?? ""), email: (row["email"] as string | null) ?? null, payout_account: (row["payout_account"] as StoredPayoutAccount | null) ?? null };
}

async function savePA(container: MedusaContainer, s: SellerHit, patch: Parameters<typeof withStripe>[2] | null): Promise<void> {
  const next = patch === null ? null : withStripe(s.payout_account, { name: s.name, email: s.email }, patch);
  await sellerService(container).updateSellers([{ id: s.id, payout_account: next as unknown as Record<string, unknown> | null }] as never);
}

/** Tells the affiliate her bank refused a deposit (best effort; she is the one who can fix it). */
async function emailAffiliateBankFailed(container: MedusaContainer, s: SellerHit): Promise<void> {
  if (!s.email) return;
  try {
    const locale = resolveEmailLocale(process.env.STORE_NOTIFICATION_LOCALE);
    const url = `${defaultStorefrontOrigin()}/promotor`;
    const copy =
      locale === "en"
        ? { subject: "Your bank could not receive a deposit", title: "A deposit to your bank failed", body: "Stripe sent your commission payment but your bank did not accept the deposit. Open your Stripe dashboard from your panel and check your bank details.", cta: "Open my panel" }
        : { subject: "Tu banco no pudo recibir un depósito", title: "Falló un depósito a tu banco", body: "Stripe envió el pago de tu comisión, pero tu banco no aceptó el depósito. Abre tu cuenta de Stripe desde tu panel y revisa los datos de tu banco.", cta: "Abrir mi panel" };
    const html = shell(copy.title, copy.body, `<p style="margin:0 0 12px;font-size:14px;line-height:1.5">${esc(copy.body)}</p><p style="margin:16px 0 0"><a href="${esc(url)}" style="display:inline-block;padding:10px 16px;background:#0f2537;color:#ffffff;text-decoration:none;border-radius:8px;font-weight:600;font-size:13px">${esc(copy.cta)}</a></p>`, locale);
    await container.resolve<INotificationModuleService>(Modules.NOTIFICATION).createNotifications({ to: s.email, channel: "email", template: "affiliate-bank-failed", trigger_type: "affiliate.bank_failed", resource_id: s.id, resource_type: "seller", content: { subject: copy.subject, html, text: `${copy.title}\n\n${copy.body}\n${url}` } });
  } catch (e) {
    container.resolve<Logger>(ContainerRegistrationKeys.LOGGER).warn(`[affiliate-webhook] affiliate email not sent: ${(e as Error).message}`);
  }
}

export interface HandleResult {
  seller_id: string | null;
  payout_id: string | null;
  /** False for an event type we do not act on. */
  acted: boolean;
}

/** Applies one verified event. Throws on a data error (the route then forgets the dedupe row so Stripe's retry runs it again). */
export async function applyConnectEvent(container: MedusaContainer, ev: ConnectEvent): Promise<HandleResult> {
  const pg = pgOf(container);
  switch (ev.type) {
    case "account.updated": {
      const s = await sellerByAccount(container, ev.account ?? str(ev.object["id"]));
      if (!s) return { seller_id: null, payout_id: null, acted: false };
      const st = accountState(toConnectAccount(ev.object as unknown as Stripe.Account));
      await savePA(container, s, { stripe_onboarding_status: st.status, payouts_enabled: st.payouts_enabled });
      return { seller_id: s.id, payout_id: null, acted: true };
    }
    case "transfer.reversed": {
      const transferId = str(ev.object["id"]);
      const row = transferId ? ((await pg("referral_payout").whereNull("deleted_at").where({ provider_payout_id: transferId }).first()) as Record<string, unknown> | undefined) : undefined;
      if (!row) return { seller_id: null, payout_id: null, acted: false };
      if (row["status"] === "paid") {
        await pg("referral_payout").where({ id: row["id"] }).update({ status: "failed", failure_reason: "reversed", failed_at: new Date(), updated_at: new Date() });
        await notifyPayoutFailed(container, { payout_id: String(row["id"]), seller_id: String(row["seller_id"]), amount_cents: Number(row["amount_cents"]) || 0, reason: "reversed", kind: "transfer" });
      }
      return { seller_id: String(row["seller_id"]), payout_id: String(row["id"]), acted: true };
    }
    case "payout.failed": {
      const s = await sellerByAccount(container, ev.account);
      if (!s) return { seller_id: null, payout_id: null, acted: false };
      await savePA(container, s, { bank_payout_failed: true });
      const last = (await pg("referral_payout").whereNull("deleted_at").where({ seller_id: s.id, provider: "stripe_connect", status: "paid" }).orderBy("paid_at", "desc").first()) as Record<string, unknown> | undefined;
      // The transfer already left: the payout stays `paid`, with a note of when her bank refused the deposit.
      if (last) await pg("referral_payout").where({ id: last["id"] }).update({ bank_failed_at: new Date(), updated_at: new Date() });
      await notifyPayoutFailed(container, { payout_id: last ? String(last["id"]) : null, seller_id: s.id, amount_cents: Number(last?.["amount_cents"]) || 0, reason: "bank_failed", kind: "bank" });
      await emailAffiliateBankFailed(container, s);
      return { seller_id: s.id, payout_id: last ? String(last["id"]) : null, acted: true };
    }
    case "payout.paid": {
      const s = await sellerByAccount(container, ev.account);
      if (!s || s.payout_account?.bank_payout_failed !== true) return { seller_id: s?.id ?? null, payout_id: null, acted: false };
      await savePA(container, s, { bank_payout_failed: false });
      return { seller_id: s.id, payout_id: null, acted: true };
    }
    case "account.application.deauthorized": {
      const s = await sellerByAccount(container, ev.account);
      if (!s) return { seller_id: null, payout_id: null, acted: false };
      // She disconnected us: no transfer can reach that account any more. Forget it so she can connect a new one.
      await savePA(container, s, { stripe_account_id: null, stripe_onboarding_status: "not_started", payouts_enabled: false, bank_payout_failed: false });
      return { seller_id: s.id, payout_id: null, acted: true };
    }
    default:
      return { seller_id: null, payout_id: null, acted: false };
  }
}

export type WebhookOutcome = { status: 200; duplicate: boolean; handled: boolean } | { status: 500 };

/**
 * Records the event once, then applies it. A repeated event id answers 200 and does nothing. If applying throws, the row is removed
 * again (so Stripe's automatic retry is processed) and the outcome is 500.
 */
export async function processConnectEvent(container: MedusaContainer, ev: ConnectEvent): Promise<WebhookOutcome> {
  const pg = pgOf(container);
  const logger = container.resolve<Logger>(ContainerRegistrationKeys.LOGGER);
  const id = `apev_${crypto.randomBytes(10).toString("hex")}`;
  const now = new Date();
  const inserted = (await pg("affiliate_payout_event")
    .insert({ id, payout_id: null, seller_id: null, type: ev.type.slice(0, 80), stripe_event_id: ev.id, payload_min: JSON.stringify(payloadMin(ev)), created_at: now, updated_at: now, deleted_at: null })
    .onConflict("stripe_event_id")
    .ignore()
    .returning("id")) as Array<{ id: string }>;
  if (!inserted.length) return { status: 200, duplicate: true, handled: false };
  try {
    const out = await applyConnectEvent(container, ev);
    if (out.seller_id || out.payout_id) await pg("affiliate_payout_event").where({ id }).update({ seller_id: out.seller_id, payout_id: out.payout_id, updated_at: new Date() });
    await recordAudit(container, { actorId: null, action: "affiliate.stripe_event", entity: "affiliate_payout_event", entityId: id, after: { type: ev.type, acted: out.acted, seller_id: out.seller_id, payout_id: out.payout_id } });
    return { status: 200, duplicate: false, handled: out.acted };
  } catch (e) {
    logger.error(`[affiliate-webhook] ${ev.type} ${ev.id}: ${(e as Error).message}`);
    await pg("affiliate_payout_event").where({ id }).delete().catch(() => undefined);
    return { status: 500 };
  }
}
