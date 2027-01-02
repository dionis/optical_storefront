import type { Logger, MedusaContainer } from "@medusajs/framework/types";
import { ContainerRegistrationKeys } from "@medusajs/framework/utils";
import { AUDIT_MODULE } from "../modules/audit";
import type AuditModuleService from "../modules/audit/service";

/**
 * Audit log (HU-72, HU-97): insert-only. Every write is best-effort — an audit
 * hiccup is logged, never allowed to undo the change it records.
 *
 * Never put prescription values or insurance data in `before`/`after`.
 */
export const AUDIT_ACTIONS = [
  "price.change",
  "price.import",
  "role.change",
  "owner.transfer",
  "password.change",
  "password.reset",
  "password.reset_requested",
  "session.revoke",
  "stores.change",
  "privileges.change",
  "profile.change",
  "user.deactivate",
  "user.reactivate",
  "discount.request",
  "discount.approve",
  "discount.reject",
  "sale.void",
  "sale.void_request",
  "sale.deliver",
  // After the sale (lib/pos-sale-admin.ts): details corrected, hidden, brought back, moved to another store.
  "sale.edit",
  "sale.delete",
  "sale.restore",
  "sale.move",
  // F27: the frame, lenses / treatments or warranties corrected (lib/sale-lines-correction-data.ts).
  "sale.lines_corrected",
  // The patient wearing the frame (lib/pos-wearing-photo.ts): taken / replaced / removed, and each time it is shown.
  "sale.wearing_photo",
  "sale.wearing_photo_view",
  "payment.method",
  "payment.collect",
  // A registration mistake in the payments of a sale (lib/payment-correction-data.ts).
  "payment.correct",
  "insurance.paid",
  "document.print",
  "document.email",
  "cost.change",
  "cash.open",
  "cash.close",
  "cash.approve",
  // Bank deposits of the cash a closed register counted (lib/cash-deposit.ts).
  "cash.deposit",
  "cash.deposit_edit",
  "cash.deposit_void",
  "settings.change",
  "alert.rule",
  "assortment.change",
  "catalog.sync",
  "catalog.create",
  // v2 (docs/PRICE-MATRIX.md): a model, a brand or a treatment edited / removed from «Productos y precios».
  "catalog.update",
  "catalog.delete",
  "ai_credit.change",
  "ai_alert.change",
  "tenant.profile",
  "tenant.bootstrap",
  "tenant.brand",
  // Opening a patient file (docs/PATIENTS.md): who read whose health data. No values stored.
  "patient.view",
  // Promotions per store (lib/promotions-data.ts): created / edited / switched on or off, removed.
  "promotion.change",
  "promotion.delete",
  // Opening hours of a store (Tiendas → Horario).
  "store.hours",
  // A sale recorded with an earlier date (lib/sale-date.ts): the day chosen, the real day, the note.
  "sale.backdate",
  "sale.rx_use",
  // Online-store referral promoters & payouts.
  "promoter.create",
  "promoter.update",
  "promoter.delete",
  "promoter.self_update",
  "promoter.payout_change",
  "referral.payout_create",
  "referral.payout_void",
  // F18 · Affiliates: a public application, the owner's decision on it, password set/reset, program settings. No payment data, no passwords.
  "affiliate.apply",
  "promoter.approve",
  "promoter.reject",
  "affiliate.password",
  "affiliate.settings",
  // F19 · Automatic payouts (Stripe Connect). Ids, cents and short codes only: never an account link, a key or a Stripe body.
  "affiliate.stripe_connect",
  "affiliate.payout_pref",
  "affiliate.payout_run",
  "affiliate.payout_failed",
  "affiliate.payout_retry",
  "affiliate.payout_resolve",
  "affiliate.stripe_event",
  // F20 · access log of the panel (lib/access-log.ts): who signed in, and the typed email of a failed attempt. NEVER the password.
  "auth.login_ok",
  "auth.login_fail",
] as const;
export type AuditAction = (typeof AUDIT_ACTIONS)[number];

export interface AuditInput {
  actorId: string | null;
  action: AuditAction;
  entity: string;
  entityId?: string | null;
  establishmentId?: string | null;
  before?: unknown;
  after?: unknown;
}

const json = (v: unknown): Record<string, unknown> | null =>
  v === undefined || v === null ? null : (JSON.parse(JSON.stringify(v)) as Record<string, unknown>);

export async function recordAudit(container: MedusaContainer, input: AuditInput): Promise<void> {
  try {
    await container.resolve<AuditModuleService>(AUDIT_MODULE).createAuditEvents({
      actor_user_id: input.actorId,
      action: input.action,
      entity: input.entity,
      entity_id: input.entityId ?? null,
      establishment_id: input.establishmentId ?? null,
      before: json(input.before),
      after: json(input.after),
    });
  } catch (e) {
    container
      .resolve<Logger>(ContainerRegistrationKeys.LOGGER)
      .error(`[audit] could not record ${input.action} on ${input.entity} ${input.entityId ?? ""}: ${(e as Error).message}`);
  }
}

export interface AuditRow {
  id: string;
  actor_user_id: string | null;
  establishment_id: string | null;
  action: string;
  entity: string;
  entity_id: string | null;
  before: unknown;
  after: unknown;
  created_at: string;
}

export async function listAudit(
  container: MedusaContainer,
  filters: { action?: string; entity?: string; entityId?: string; establishmentIds?: string[] | null },
  take = 200
): Promise<AuditRow[]> {
  const where: Record<string, unknown> = {};
  if (filters.action) where.action = filters.action;
  if (filters.entity) where.entity = filters.entity;
  if (filters.entityId) where.entity_id = filters.entityId;
  if (filters.establishmentIds) where.establishment_id = filters.establishmentIds;
  const rows = await container
    .resolve<AuditModuleService>(AUDIT_MODULE)
    .listAuditEvents(where as never, { take, order: { created_at: "DESC" } });
  return rows.map((r) => ({
    id: r.id,
    actor_user_id: r.actor_user_id ?? null,
    establishment_id: r.establishment_id ?? null,
    action: r.action,
    entity: r.entity,
    entity_id: r.entity_id ?? null,
    before: r.before ?? null,
    after: r.after ?? null,
    created_at: String(r.created_at),
  }));
}
