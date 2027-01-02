import type { MedusaContainer } from "@medusajs/framework/types";
import { POS_MODULE } from "../modules/pos";
import type PosModuleService from "../modules/pos/service";
import { DEFAULT_THRESHOLDS, type Thresholds } from "./optical-change";
import { normalizeSurcharges, surchargesDenied, type LabSurcharge } from "./lab-surcharge";
import { backdateLimitsDenied, normalizeBackdateLimits, type BackdateLimits } from "./sale-date";
import { normalizeRxUseSetting, rxUseSettingDenied, type RxUseSetting } from "./rx-use";
import { normalizeOwnFrameNotice, ownFrameNoticeDenied, type OwnFrameNotice } from "./own-frame-notice";

/**
 * Point-of-sale settings set by the owner or a superadmin (single row).
 *
 *  - Discount limits per role (HU-16). Owner's decision: configurable between
 *    0 % and 50 %, starting at seller 10 %, manager 15 %, supervisor 20 %; the
 *    owner and superadmins have no limit. A personal limit on the person's
 *    assignment (staff_assignment.discount_limit_pct) overrides the role's.
 *  - Optical change thresholds (HU-123): from how much change the "daño
 *    óptico" is flagged as significant, agreed by the owner with the optometrist.
 */

export const SETTING_ID = "default";
export const LIMITED_ROLES = ["seller", "manager", "supervisor"] as const;
export type LimitedRole = (typeof LIMITED_ROLES)[number];
export type DiscountLimits = Record<LimitedRole, number>;

export const DEFAULT_DISCOUNT_LIMITS: DiscountLimits = { seller: 10, manager: 15, supervisor: 20 };
export const MAX_DISCOUNT_LIMIT = 50;

export interface PosSettings {
  discount_limits: DiscountLimits;
  optical_thresholds: Thresholds;
  /** Lab surcharges for high powers (lib/lab-surcharge.ts). */
  lab_surcharges: LabSurcharge[];
  /** Days back each role may date a sale (lib/sale-date.ts). */
  backdate_limits: BackdateLimits;
  /** F17: lenses only for distance / near with a multifocal prescription (lib/rx-use.ts). */
  rx_use: RxUseSetting;
  /** F25: the disclaimer of a frame the customer brought (lib/own-frame-notice.ts). */
  own_frame_notice: OwnFrameNotice;
  updated_by: string | null;
}

const clampPct = (v: unknown, fallback: number): number => {
  const n = Number(v);
  return Number.isFinite(n) ? Math.min(MAX_DISCOUNT_LIMIT, Math.max(0, Math.round(n * 100) / 100)) : fallback;
};

export function normalizeLimits(raw: unknown): DiscountLimits {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  return {
    seller: clampPct(r.seller, DEFAULT_DISCOUNT_LIMITS.seller),
    manager: clampPct(r.manager, DEFAULT_DISCOUNT_LIMITS.manager),
    supervisor: clampPct(r.supervisor, DEFAULT_DISCOUNT_LIMITS.supervisor),
  };
}

export function normalizeThresholds(raw: unknown): Thresholds {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const pick = (k: keyof Thresholds, max: number) => {
    const n = Number(r[k]);
    return Number.isFinite(n) && n > 0 && n <= max ? n : DEFAULT_THRESHOLDS[k];
  };
  return { se: pick("se", 5), cyl: pick("cyl", 5), axis: pick("axis", 90), axisMinCyl: pick("axisMinCyl", 5), add: pick("add", 5) };
}

/** Validation of an owner's edit; returns a reason code or null. */
export function settingsDenied(body: { discount_limits?: unknown; optical_thresholds?: unknown; lab_surcharges?: unknown; backdate_limits?: unknown; rx_use?: unknown; own_frame_notice?: unknown }): string | null {
  if (body.own_frame_notice !== undefined) {
    const bad = ownFrameNoticeDenied(body.own_frame_notice);
    if (bad) return bad;
  }
  if (body.rx_use !== undefined) {
    const bad = rxUseSettingDenied(body.rx_use);
    if (bad) return bad;
  }
  if (body.backdate_limits !== undefined) {
    const bad = backdateLimitsDenied(body.backdate_limits);
    if (bad) return bad;
  }
  if (body.lab_surcharges !== undefined) {
    const bad = surchargesDenied(body.lab_surcharges);
    if (bad) return bad;
  }
  if (body.discount_limits !== undefined) {
    const r = body.discount_limits as Record<string, unknown> | null;
    if (!r || typeof r !== "object") return "bad_limits";
    for (const role of LIMITED_ROLES) {
      if (r[role] === undefined) continue;
      const n = Number(r[role]);
      if (!Number.isFinite(n) || n < 0 || n > MAX_DISCOUNT_LIMIT) return "bad_limits";
    }
  }
  if (body.optical_thresholds !== undefined) {
    const r = body.optical_thresholds as Record<string, unknown> | null;
    if (!r || typeof r !== "object") return "bad_thresholds";
    for (const [k, max] of [["se", 5], ["cyl", 5], ["axis", 90], ["axisMinCyl", 5], ["add", 5]] as const) {
      if (r[k] === undefined) continue;
      const n = Number(r[k]);
      if (!Number.isFinite(n) || n <= 0 || n > max) return "bad_thresholds";
    }
  }
  return null;
}

/**
 * The discount limit that applies to a person: their personal limit if they
 * have one, else their role's; null = no limit (owner, superadmin).
 */
export function discountLimitFor(
  scope: { is_admin: boolean; role: string | null; discount_limit_pct: number | null },
  limits: DiscountLimits
): number | null {
  if (scope.is_admin) return null;
  if (scope.discount_limit_pct !== null && scope.discount_limit_pct !== undefined) return scope.discount_limit_pct;
  if (scope.role && (LIMITED_ROLES as readonly string[]).includes(scope.role)) return limits[scope.role as LimitedRole];
  return 0;
}

const svc = (c: MedusaContainer) => c.resolve<PosModuleService>(POS_MODULE);

export async function getPosSettings(container: MedusaContainer): Promise<PosSettings> {
  const [row] = await svc(container).listPosSettings({ id: SETTING_ID }, { take: 1 }).catch(() => []);
  return {
    discount_limits: normalizeLimits(row?.discount_limits),
    optical_thresholds: normalizeThresholds(row?.optical_thresholds),
    lab_surcharges: normalizeSurcharges((row as { lab_surcharges?: unknown } | undefined)?.lab_surcharges),
    backdate_limits: normalizeBackdateLimits((row as { backdate_limits?: unknown } | undefined)?.backdate_limits),
    rx_use: normalizeRxUseSetting((row as { rx_use?: unknown } | undefined)?.rx_use),
    own_frame_notice: normalizeOwnFrameNotice((row as { own_frame_notice?: unknown } | undefined)?.own_frame_notice),
    updated_by: (row?.updated_by as string | null) ?? null,
  };
}

export async function savePosSettings(
  container: MedusaContainer,
  patch: { discount_limits?: unknown; optical_thresholds?: unknown; lab_surcharges?: unknown; backdate_limits?: unknown; rx_use?: unknown; own_frame_notice?: unknown },
  actorId: string | null
): Promise<{ before: PosSettings; after: PosSettings }> {
  const before = await getPosSettings(container);
  const after: PosSettings = {
    discount_limits: patch.discount_limits !== undefined ? normalizeLimits({ ...before.discount_limits, ...(patch.discount_limits as object) }) : before.discount_limits,
    optical_thresholds: patch.optical_thresholds !== undefined ? normalizeThresholds({ ...before.optical_thresholds, ...(patch.optical_thresholds as object) }) : before.optical_thresholds,
    lab_surcharges: patch.lab_surcharges !== undefined ? normalizeSurcharges(patch.lab_surcharges) : before.lab_surcharges,
    backdate_limits: patch.backdate_limits !== undefined ? normalizeBackdateLimits({ ...before.backdate_limits, ...(patch.backdate_limits as object) }) : before.backdate_limits,
    rx_use: patch.rx_use !== undefined ? normalizeRxUseSetting({ ...before.rx_use, ...(patch.rx_use as object) }) : before.rx_use,
    own_frame_notice: patch.own_frame_notice !== undefined ? normalizeOwnFrameNotice({ text: { ...before.own_frame_notice.text, ...((patch.own_frame_notice as { text?: object }).text ?? {}) } }) : before.own_frame_notice,
    updated_by: actorId,
  };
  const s = svc(container);
  const [row] = await s.listPosSettings({ id: SETTING_ID }, { take: 1 });
  const data = {
    discount_limits: after.discount_limits as unknown as Record<string, unknown>,
    optical_thresholds: after.optical_thresholds as unknown as Record<string, unknown>,
    lab_surcharges: after.lab_surcharges as unknown as Record<string, unknown>,
    backdate_limits: after.backdate_limits as unknown as Record<string, unknown>,
    rx_use: after.rx_use as unknown as Record<string, unknown>,
    own_frame_notice: after.own_frame_notice as unknown as Record<string, unknown>,
    updated_by: actorId,
  };
  if (row) await s.updatePosSettings({ id: SETTING_ID, ...data });
  else await s.createPosSettings({ id: SETTING_ID, ...data });
  return { before, after };
}
