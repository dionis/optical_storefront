import type { AuthenticatedMedusaRequest } from "@medusajs/framework/http";
import type { INotificationModuleService, Logger, MedusaContainer } from "@medusajs/framework/types";
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils";
import { isValidEmail, isValidName, isValidPhone } from "./field-rules";
import {
  maskPayoutAccount,
  normalizePayoutAccount,
  revealPayoutAccount,
  type PayoutValidationReason,
  type StoredPayoutAccount,
} from "./payout-account";
import { deriveAffiliateCode, parseCustomerDiscountPct } from "./affiliate-core";
import {
  SELLER_STATUSES,
  normalizeSellerCode,
  normalizeSocial,
  parseAttributionDays,
  parseCommissionPct,
  projectSeller,
  type Seller,
} from "./sellers";
import { getStaffScope } from "./staff-scope";
import { takenCodes } from "./staff-code";
import { allowedStorefrontOrigin, defaultStorefrontOrigin } from "./storefront-origin";
import { resolveStoreSettings } from "./store-settings";
import { resolveEmailLocale } from "./email/copy";
import { esc, shell } from "./email/order-confirmation";

/**
 * Shared validation, payout-access gating, and admin notifications for
 * online-store referral promoters (`kind === "promoter"`).
 */

export interface PromoterBody {
  name?: string;
  email?: string | null;
  phone?: string | null;
  photo_url?: string | null;
  code?: string | null;
  commission_pct?: number | string | null;
  attribution_days?: number | string | null;
  payout_account?: Record<string, unknown> | null;
  storefront_origin?: string | null;
  allow_self_edit?: boolean;
  notes?: string | null;
  social?: Record<string, unknown> | null;
  active?: boolean;
  /** F18: % off for the customer who arrives through this promoter's link (0–50). */
  customer_discount_pct?: number | string | null;
  /** F18: `pending` | `approved` | `rejected` (the owner's decision; also via /approve and /reject). */
  status?: string;
}

export type PromoterErrorReason =
  | "name_required"
  | "name_invalid"
  | "email_invalid"
  | "phone_invalid"
  | "photo_invalid"
  | "code_invalid"
  | "code_taken"
  | "commission_invalid"
  | "discount_invalid"
  | "status_invalid"
  | "attribution_days_invalid"
  | "origin_invalid"
  | "not_found"
  | PayoutValidationReason;

export class PromoterInputError extends Error {
  constructor(
    readonly reason: PromoterErrorReason,
    message: string,
    readonly status = 400
  ) {
    super(message);
    this.name = "PromoterInputError";
  }
}

const str = (v: unknown, max = 200): string | null => {
  const s = typeof v === "string" ? v.trim() : "";
  return s ? s.slice(0, max) : null;
};

export function isValidPhotoUrl(v: string): boolean {
  if (v.length > 500) return false;
  if (/^https?:\/\/.+/i.test(v)) return true;
  if (v.startsWith("/")) return true;
  return /^promoters\/[A-Za-z0-9._-]+$/.test(v);
}

export async function promoterCapabilities(container: MedusaContainer, actorId: string | null | undefined) {
  if (!actorId) return { is_admin: true, can_payout: true, can_view_payout_secret: true };
  const scope = await getStaffScope(container, actorId);
  const canPayout = scope.is_admin || scope.privileges.includes("payments.manage");
  return {
    is_admin: scope.is_admin,
    can_payout: canPayout,
    can_view_payout_secret: canPayout,
  };
}

export function attachPromoterPayout(
  projected: Seller,
  rawRow: Record<string, unknown>,
  canViewSecret: boolean
): Seller & { payout_account?: ReturnType<typeof revealPayoutAccount> } {
  if (!canViewSecret) return projected;
  return {
    ...projected,
    payout_account: revealPayoutAccount(rawRow["payout_account"]),
  };
}

export async function validatePromoterBody(
  req: AuthenticatedMedusaRequest<PromoterBody>,
  body: PromoterBody,
  currentRaw: Record<string, unknown> | null,
  opts: { allowPayoutEdit: boolean; allowSelfFieldsOnly?: boolean } = { allowPayoutEdit: true }
): Promise<Record<string, unknown>> {
  const out: Record<string, unknown> = {};
  const isCreate = !currentRaw;

  if (body.name !== undefined || isCreate) {
    const name = str(body.name, 80);
    if (!name) throw new PromoterInputError("name_required", "Promoter name is required.");
    if (!isValidName(name)) throw new PromoterInputError("name_invalid", "The promoter's name has invalid characters.");
    out["name"] = name;
  }

  if (isCreate) {
    const taken = await takenCodes(req.scope);
    const rawCode = str(body.code, 20);
    if (rawCode) {
      const normalized = normalizeSellerCode(rawCode);
      if (!normalized) throw new PromoterInputError("code_invalid", "Referral code must be 3–12 alphanumeric characters.");
      if (taken.has(normalized)) throw new PromoterInputError("code_taken", "Referral code is already in use.", 409);
      out["code"] = normalized;
    } else {
      out["code"] = deriveAffiliateCode(out["name"], taken);
    }
  }

  if (body.email !== undefined) {
    const email = str(body.email, 254)?.toLowerCase() ?? null;
    if (email && !isValidEmail(email)) throw new PromoterInputError("email_invalid", "Invalid email address.");
    out["email"] = email;
  }

  if (body.phone !== undefined) {
    const phone = str(body.phone, 20);
    if (phone && !isValidPhone(phone)) throw new PromoterInputError("phone_invalid", "Invalid phone number.");
    out["phone"] = phone;
  }

  if (body.photo_url !== undefined) {
    if (body.photo_url === null || body.photo_url === "") {
      out["photo_url"] = null;
    } else {
      const photo = str(body.photo_url, 500);
      if (!photo || !isValidPhotoUrl(photo)) {
        throw new PromoterInputError("photo_invalid", "Invalid profile photo URL.");
      }
      out["photo_url"] = photo;
    }
  }

  if (body.social !== undefined) {
    out["social"] = normalizeSocial(body.social);
  }

  if (body.payout_account !== undefined && opts.allowPayoutEdit) {
    const existingAccount = (currentRaw?.["payout_account"] as StoredPayoutAccount | null) ?? null;
    let incoming: unknown = body.payout_account;
    if (opts.allowSelfFieldsOnly && incoming && typeof incoming === "object" && !Array.isArray(incoming)) {
      // F19: the Stripe link (account id, onboarding state, «payouts enabled») is written ONLY by the server (Connect flow and webhook),
      // never by the affiliate: otherwise she could point automatic payouts at any account. She keeps what is stored.
      const r = incoming as Record<string, unknown>;
      if (String(r["method"] ?? "").toLowerCase() === "stripe_connect" && !existingAccount?.stripe_account_id) {
        throw new PromoterInputError("payout_method_invalid", "Connect your Stripe account from the payments card.");
      }
      incoming = {
        ...r,
        stripe_account_id: existingAccount?.stripe_account_id ?? null,
        stripe_account_type: existingAccount?.stripe_account_type ?? null,
        stripe_onboarding_status: existingAccount?.stripe_onboarding_status ?? null,
        payouts_enabled: existingAccount?.payouts_enabled === true,
      };
    }
    const res = normalizePayoutAccount(incoming, existingAccount);
    if (!res.ok) {
      throw new PromoterInputError(res.reason, `Invalid payout account: ${res.reason}.`);
    }
    out["payout_account"] = res.account;
  }

  if (!opts.allowSelfFieldsOnly) {
    if (body.commission_pct !== undefined) {
      const pct = parseCommissionPct(body.commission_pct);
      if (pct === null) throw new PromoterInputError("commission_invalid", "Commission must be between 0 and 100.");
      out["commission_pct"] = pct;
    }
    if (body.customer_discount_pct !== undefined) {
      const pct = parseCustomerDiscountPct(body.customer_discount_pct);
      if (pct === null) throw new PromoterInputError("discount_invalid", "Customer discount must be between 0 and 50.");
      out["customer_discount_pct"] = pct;
    }
    if (body.status !== undefined) {
      if (!(SELLER_STATUSES as readonly string[]).includes(String(body.status))) throw new PromoterInputError("status_invalid", "Status must be pending, approved or rejected.");
      out["status"] = body.status;
      // The owner's decision and `active` move together: only an approved promoter can be active.
      if (body.status === "approved") {
        out["active"] = body.active !== false;
        if (!currentRaw?.["approved_at"]) out["approved_at"] = new Date();
      } else {
        out["active"] = false;
      }
    }
    if (body.attribution_days !== undefined) {
      const days = parseAttributionDays(body.attribution_days);
      if (days === "invalid") {
        throw new PromoterInputError("attribution_days_invalid", "Attribution days must be 1–3650 or indefinite.");
      }
      out["attribution_days"] = days;
    }
    if (body.storefront_origin !== undefined) {
      if (body.storefront_origin === null || body.storefront_origin === "") {
        out["storefront_origin"] = null;
      } else {
        const allowed = allowedStorefrontOrigin(body.storefront_origin);
        if (!allowed) throw new PromoterInputError("origin_invalid", "Unknown storefront origin.");
        out["storefront_origin"] = allowed;
      }
    }
    if (body.allow_self_edit !== undefined) {
      out["allow_self_edit"] = body.allow_self_edit !== false;
    }
    if (body.notes !== undefined) {
      out["notes"] = str(body.notes, 2000);
    }
    if (body.active !== undefined && out["status"] === undefined) {
      out["active"] = body.active !== false;
    }
  }

  return out;
}

/**
 * Best-effort admin notification email when a promoter updates their own
 * payout account from `/promotor`. Uses `shell()` so active brand palette applies.
 */
export async function notifyAdminsPayoutChanged(
  container: MedusaContainer,
  promoter: { id: string; name: string; code: string },
  beforeRaw: unknown,
  afterRaw: unknown
): Promise<void> {
  const logger = container.resolve<Logger>(ContainerRegistrationKeys.LOGGER);
  try {
    const settings = await resolveStoreSettings(container);
    const recipients = settings.admin_notification_emails;
    if (!recipients.length) return;
    const locale = resolveEmailLocale(process.env.STORE_NOTIFICATION_LOCALE);
    const before = maskPayoutAccount(beforeRaw);
    const after = maskPayoutAccount(afterRaw);
    const copy =
      locale === "en"
        ? {
            subject: `Promoter payout account updated: ${promoter.name} (${promoter.code})`,
            title: "A promoter updated their payout account",
            body: `Promoter ${promoter.name} (${promoter.code}) changed their payout details from their self-service portal.`,
            prev: "Previous destination",
            next: "New destination",
            none: "None",
            cta: "Open Referrals / Promoters",
          }
        : {
            subject: `Cuenta de pago actualizada por promotor: ${promoter.name} (${promoter.code})`,
            title: "Un promotor actualizó su cuenta de pago",
            body: `El promotor ${promoter.name} (${promoter.code}) modificó sus datos de cobro desde su portal de autoservicio.`,
            prev: "Destino anterior",
            next: "Nuevo destino",
            none: "Ninguno",
            cta: "Abrir Referidos / Promotores",
          };
    const url = `${defaultStorefrontOrigin()}/admin?tab=referrals`;
    const bodyHtml = `
      <p style="margin:0 0 12px;font-size:14px;line-height:1.5">${esc(copy.body)}</p>
      <table role="presentation" cellpadding="0" cellspacing="0" style="width:100%;border-collapse:collapse;margin:12px 0">
        <tr><td style="padding:6px 0;color:#64748b;font-size:13px">${esc(copy.prev)}</td><td style="padding:6px 0;text-align:right;font-size:13px">${esc(before?.summary ?? copy.none)}</td></tr>
        <tr><td style="padding:6px 0;color:#64748b;font-size:13px">${esc(copy.next)}</td><td style="padding:6px 0;text-align:right;font-weight:700;font-size:13px">${esc(after?.summary ?? copy.none)}</td></tr>
      </table>
      <p style="margin:16px 0 0"><a href="${esc(url)}" style="display:inline-block;padding:10px 16px;background:#0f2537;color:#ffffff;text-decoration:none;border-radius:8px;font-weight:600;font-size:13px">${esc(copy.cta)}</a></p>
    `;
    const html = shell(copy.title, copy.body, bodyHtml, locale);
    const text = `${copy.title}\n\n${copy.body}\n${copy.prev}: ${before?.summary ?? copy.none}\n${copy.next}: ${after?.summary ?? copy.none}\n${url}`;
    const notif = container.resolve<INotificationModuleService>(Modules.NOTIFICATION);
    for (const to of recipients) {
      await notif.createNotifications({
        to,
        channel: "email",
        template: "promoter-payout-changed-admin",
        trigger_type: "promoter.payout_change",
        resource_id: promoter.id,
        resource_type: "seller",
        content: { subject: copy.subject, html, text },
      });
    }
  } catch (error) {
    logger.warn(`[referrals] payout-change admin email failed: ${(error as Error).message}`);
  }
}

export function sanitizeProjectedForResponse(row: Record<string, unknown>, canViewSecret: boolean) {
  return attachPromoterPayout(projectSeller(row), row, canViewSecret);
}
