/**
 * Roles of the people who use the panel, and the pure rules around them. No
 * container, no database: src/lib/staff-scope.ts loads the data and
 * src/lib/staff-guard.ts enforces the result on every /admin request.
 *
 * Owner decisions this encodes (docs "Gestión de Tiendas RUBI LENS"):
 *  - owner and superadmin have the same rights: store prices, approving
 *    discounts, configuring alerts. Only the owner names or removes superadmins.
 *  - there is exactly ONE owner. It is the user the last ownership transfer
 *    named (store_setting.owner_user_id, lib/owner-transfer.ts); before any
 *    transfer, the user whose email is STORE_OWNER_EMAIL (set in the deploy);
 *    without it, or when no user has that email, the oldest admin user (the one
 *    created with `medusa user` when the store was set up). `pickOwnerId`.
 *  - ownership moves only between superadmins: the owner or a superadmin hands
 *    it to another active superadmin (`ownerTransferDenied`), and the previous
 *    owner stays as a superadmin (owner's decision, 7-nov-2026).
 *  - admins that existed before roles did keep the access they had: a user with
 *    no assignment rows at all resolves to superadmin. Once someone has rows,
 *    only those rows count, so deactivating every row really removes access.
 */

export const STAFF_ROLES = ["owner", "superadmin", "supervisor", "manager", "seller"] as const;
export type StaffRole = (typeof STAFF_ROLES)[number];

/** Roles that see and do everything in the admin API. */
export const ADMIN_ROLES: ReadonlySet<StaffRole> = new Set<StaffRole>(["owner", "superadmin"]);

/** Roles that can be given through the panel. "owner" is never assigned. */
export const ASSIGNABLE_ROLES: readonly StaffRole[] = ["superadmin", "supervisor", "manager", "seller"];

const RANK: Record<StaffRole, number> = { owner: 5, superadmin: 4, supervisor: 3, manager: 2, seller: 1 };

/** How high a role sits (owner 5 … seller 1); 0 for no role. "Higher privileges" means a larger number. */
export const roleRank = (role: StaffRole | null | undefined): number => (role ? RANK[role] : 0);

/**
 * The owner among the users (ordered oldest first): the one whose email is
 * `ownerEmail` (case-insensitive), else the oldest. Pure; null when no users.
 */
export function pickOwnerId(users: ReadonlyArray<{ id: string; email?: string | null }>, ownerEmail?: string | null): string | null {
  const want = String(ownerEmail ?? "").trim().toLowerCase();
  if (want) {
    const hit = users.find((u) => String(u.email ?? "").trim().toLowerCase() === want);
    if (hit) return hit.id;
  }
  return users[0]?.id ?? null;
}

/** STORE_OWNER_EMAIL, trimmed and lower-cased ("" when unset). */
export const configuredOwnerEmail = (env: NodeJS.ProcessEnv = process.env): string => String(env["STORE_OWNER_EMAIL"] ?? "").trim().toLowerCase();

export function isStaffRole(value: unknown): value is StaffRole {
  return typeof value === "string" && (STAFF_ROLES as readonly string[]).includes(value);
}

export function isAdminRole(role: StaffRole | null | undefined): boolean {
  return role != null && ADMIN_ROLES.has(role);
}

export interface AssignmentLike {
  role: string;
  establishment_id: string | null;
  is_active: boolean;
  discount_limit_pct: number | null;
  can_void: boolean;
}

export interface ResolvedRole {
  /** null = the person has assignments but none is active: no access at all. */
  role: StaffRole | null;
  /** null = every establishment. */
  establishment_ids: string[] | null;
  /** Personal override; null = the role's limit (configured in phase 2). */
  discount_limit_pct: number | null;
  can_void: boolean;
  /** True when the role comes from the "existed before roles" rule. */
  legacy: boolean;
}

export function resolveRole(input: { isOwner: boolean; assignments: AssignmentLike[] }): ResolvedRole {
  if (input.isOwner) {
    return { role: "owner", establishment_ids: null, discount_limit_pct: null, can_void: true, legacy: false };
  }
  if (input.assignments.length === 0) {
    return { role: "superadmin", establishment_ids: null, discount_limit_pct: null, can_void: true, legacy: true };
  }
  const active = input.assignments.filter((a) => a.is_active && isStaffRole(a.role) && a.role !== "owner");
  if (active.length === 0) {
    return { role: null, establishment_ids: [], discount_limit_pct: null, can_void: false, legacy: false };
  }
  const role = active.reduce<StaffRole>(
    (best, a) => (RANK[a.role as StaffRole] > RANK[best] ? (a.role as StaffRole) : best),
    active[0].role as StaffRole
  );
  const establishment_ids = active.some((a) => a.establishment_id == null)
    ? null
    : [...new Set(active.map((a) => a.establishment_id as string))].sort();
  const limits = active
    .filter((a) => a.role === role && a.discount_limit_pct != null)
    .map((a) => Number(a.discount_limit_pct));
  return {
    role,
    establishment_ids,
    discount_limit_pct: limits.length ? Math.max(...limits) : null,
    can_void: isAdminRole(role) || active.some((a) => a.can_void),
    legacy: false,
  };
}

/**
 * Why `actorRole` may not give `nextRole` to someone whose current role is
 * `targetRole`; null when it is allowed. Reasons are the codes the panel turns
 * into adm.err.team.<reason>.
 */
export function roleChangeDenied(args: {
  actorRole: StaffRole | null;
  targetIsOwner: boolean;
  targetRole: StaffRole | null;
  nextRole: string;
  actorIsTarget: boolean;
}): string | null {
  if (args.targetIsOwner) return "owner_locked";
  if (!isAdminRole(args.actorRole)) return "forbidden_role";
  if (!isStaffRole(args.nextRole) || !ASSIGNABLE_ROLES.includes(args.nextRole)) return "bad_role";
  if (args.actorIsTarget) return "self_role";
  const touchesSuperadmin = args.nextRole === "superadmin" || args.targetRole === "superadmin";
  if (touchesSuperadmin && args.actorRole !== "owner") return "owner_only";
  return null;
}

/**
 * Why `actorRole` may not hand ownership to the target; null when allowed. Reason
 * codes are the panel's adm.err.team.<reason>:
 *   · only the owner and superadmins transfer ownership     → `forbidden_role`
 *   · the target must be someone else                       → `self_owner`
 *   · the target is already the owner                       → `already_owner`
 *   · the target must be an active panel user               → `owner_target_disabled`
 *   · the target must already be a superadmin               → `owner_target_not_superadmin`
 * There is only one owner: the transfer replaces it, never adds one.
 */
export function ownerTransferDenied(args: {
  actorRole: StaffRole | null;
  actorIsTarget: boolean;
  targetIsOwner: boolean;
  targetRole: StaffRole | null;
  targetDisabled: boolean;
}): string | null {
  if (!isAdminRole(args.actorRole)) return "forbidden_role";
  if (args.actorIsTarget) return "self_owner";
  if (args.targetIsOwner) return "already_owner";
  if (args.targetDisabled) return "owner_target_disabled";
  if (args.targetRole !== "superadmin") return "owner_target_not_superadmin";
  return null;
}

/**
 * Why `actorRole` may not set someone else's password; null when allowed. The
 * owner and superadmins may do it for anyone (owner's decision), the owner
 * included. One's own goes through POST /admin/team/password, which asks for the
 * current one.
 */
export function passwordResetDenied(args: { actorRole: StaffRole | null; actorId: string; targetId: string }): "forbidden_role" | "self_password" | null {
  if (!isAdminRole(args.actorRole)) return "forbidden_role";
  if (args.actorId === args.targetId) return "self_password";
  return null;
}

/**
 * The rows that represent `role` limited to `establishmentIds`. Owner and
 * superadmin always cover every store (one row, no establishment); so does any
 * role with no store list. Otherwise one row per distinct store. Writing a
 * person's rows always goes through this, so role and stores cannot drift.
 */
export function assignmentRowsFor(
  role: StaffRole,
  establishmentIds: string[] | null
): Array<{ role: StaffRole; establishment_id: string | null }> {
  const ids = [...new Set((establishmentIds ?? []).filter(Boolean))].sort();
  if (isAdminRole(role) || ids.length === 0) return [{ role, establishment_id: null }];
  return ids.map((establishment_id) => ({ role, establishment_id }));
}

/**
 * /admin routes a non-admin role may call. Everything else under /admin is
 * refused for them: Medusa's own admin API (products, orders, customers,
 * settings) would otherwise be fully open to any signed-in user.
 *
 * The point-of-sale routes are open to every role, and each of them limits the
 * request to the user's own stores and, where the document's permission matrix
 * says so, to the role (lib/pos-route.ts). Some routes are open to a person
 * only with a privilege the owner granted them (PRIVILEGED_ALLOWED).
 */
const RESTRICTED_ALLOWED: ReadonlyArray<{ method: string; path: RegExp }> = [
  { method: "GET", path: /^\/admin\/me\/scope$/ },
  { method: "GET", path: /^\/admin\/team\/me$/ },
  { method: "POST", path: /^\/admin\/team\/password$/ },
  { method: "GET", path: /^\/admin\/users\/me$/ },
  { method: "GET", path: /^\/admin\/team\/me\/profile$/ },
  { method: "POST", path: /^\/admin\/team\/me\/profile$/ },
  // "Cerrar sesión en todos mis equipos": any role, only on oneself.
  { method: "DELETE", path: /^\/admin\/team\/me\/sessions$/ },
  // lens-matrix: the price list the till picks lenses from (store prices, never costs; lib/lens-matrix.ts).
  { method: "GET", path: /^\/admin\/pos\/(context|products|sales|customers|settings|terminals|discount-approvals|insurance-claims|lens-matrix|warranties)$/ },
  { method: "POST", path: /^\/admin\/pos\/(quote|sales|discount-approvals|terminals|prescriptions\/ocr)$/ },
  { method: "GET", path: /^\/admin\/pos\/(sales|customers|discount-approvals)\/[^/]+$/ },
  // Correcting a sale's details: the route lets in the person who made it and anyone above their role (lib/sale-permissions.ts).
  // Deleting, restoring and moving a sale are deliberately NOT here: owner and superadmin only.
  { method: "POST", path: /^\/admin\/pos\/sales\/[^/]+$/ },
  { method: "POST", path: /^\/admin\/pos\/sales\/[^/]+\/(payments|deliver|void|receipt|documents)$/ },
  { method: "GET", path: /^\/admin\/pos\/sales\/[^/]+\/documents$/ },
  // The photo of the patient wearing the frame (lib/pos-wearing-photo.ts) and the
  // photo of a store frame off the catalog (lib/store-frame-photo.ts): the routes
  // let in whoever may correct the sale (lib/sale-permissions.ts), own stores only.
  { method: "GET", path: /^\/admin\/pos\/sales\/[^/]+\/wearing-photo$/ },
  { method: "POST", path: /^\/admin\/pos\/sales\/[^/]+\/(wearing-photo|store-frame-photo)$/ },
  { method: "DELETE", path: /^\/admin\/pos\/sales\/[^/]+\/wearing-photo$/ },
  { method: "POST", path: /^\/admin\/pos\/terminals\/[^/]+$/ },
  // Deleting a till: the route lets in admins and the store's manager only.
  { method: "DELETE", path: /^\/admin\/pos\/terminals\/[^/]+$/ },
  { method: "POST", path: /^\/admin\/pos\/insurance-claims\/[^/]+$/ },
  { method: "GET", path: /^\/admin\/pos\/cash-sessions$/ },
  // «Ahora mismo» (F14): the cifras and, under /detail, the exact rows of each box; both scope to the person (lib/start-map.ts).
  { method: "GET", path: /^\/admin\/pos\/start-map(\/detail)?$/ },
  // Cash movements report and the store statement: each route scopes to the person's stores (lib/pos-route.ts).
  { method: "GET", path: /^\/admin\/pos\/(cash-report|statement)$/ },
  { method: "POST", path: /^\/admin\/pos\/cash-sessions(\/[^/]+\/(movement|close))?$/ },
  // Store register: one session's ledger + audit trail, its opening / closing document, and re-sending it to the owner.
  // Approving a difference (POST …/approve) is deliberately NOT here: owner and superadmin only (the route checks is_admin).
  { method: "GET", path: /^\/admin\/pos\/cash-sessions\/[^/]+(\/document)?$/ },
  { method: "POST", path: /^\/admin\/pos\/cash-sessions\/[^/]+\/email$/ },
  // Bank deposits of the cash a closed register counted (lib/cash-deposit.ts): read, record and edit follow the closing's rule (own stores);
  // voiding one (POST …/:id/void) is deliberately NOT here: owner and superadmin only (the route checks is_admin).
  { method: "GET", path: /^\/admin\/pos\/cash-deposits(\/(pending|report))?$/ },
  { method: "POST", path: /^\/admin\/pos\/cash-deposits(\/[^/]+)?$/ },
  // Store status: the route lets in admins, supervisors and managers, for their stores.
  { method: "GET", path: /^\/admin\/store-status$/ },
  // Patient files: the routes let in supervisors and managers, patients of their stores only.
  { method: "GET", path: /^\/admin\/patients(\/[^/]+)?$/ },
  // Order board (the stage of each sale in «Pedidos»): the route lets in
  // supervisors and managers for their stores, slim rows only and without
  // money (boardAccessFor, lib/order-board.ts); a seller gets forbidden_role.
  // The single order (the sale sheet's stage block) follows the same rule in
  // its own route; its writes (stage, tracking, note) stay admin-only.
  { method: "GET", path: /^\/admin\/order-board$/ },
  { method: "GET", path: /^\/admin\/order-board\/[^/]+$/ },
  // The panel's single search bar: every role, each scoped by lib/omni-search.ts
  // (a seller finds only their own sales and no colleague or store).
  { method: "GET", path: /^\/admin\/search$/ },
  // Dashboards: every role, each scoped by lib/analytics-route.ts (a seller sees their own).
  { method: "GET", path: /^\/admin\/sales-analytics\/(summary|insights|breakdown|timeseries|sales|export|me)$/ },
  // F4 · FC-2 «Antigüedad de cuentas por cobrar»: abierta a los mismos roles que «Cobros pendientes»; la ruta acota por tienda
  // y deja las aseguradoras solo a quien gestiona la tienda (managesStore).
  { method: "GET", path: /^\/admin\/finance\/receivables-aging$/ },
  // Requests left while the server was down (T14b): the routes let in admins, supervisors and managers
  // (offlineAccessFor, lib/offline-request.ts); only admins get the prescription in the detail.
  { method: "GET", path: /^\/admin\/offline-requests(\/[^/]+)?$/ },
  { method: "POST", path: /^\/admin\/offline-requests\/[^/]+\/status$/ },
  // Alert rules: the routes let in admins and supervisors only (lib/alerts-route.ts).
  { method: "GET", path: /^\/admin\/sales-alerts\/(rules|deliveries)$/ },
  { method: "POST", path: /^\/admin\/sales-alerts\/rules(\/[^/]+)?$/ },
];

/** Routes a non-admin may call only with a privilege granted to them (lib/staff-profile.ts). */
const PRIVILEGED_ALLOWED: ReadonlyArray<{ method: string; path: RegExp; privilege: string }> = [
  { method: "GET", path: /^\/admin\/pos\/payment-methods$/, privilege: "payments.manage" },
  { method: "POST", path: /^\/admin\/pos\/payment-methods(\/[^/]+)?$/, privilege: "payments.manage" },
  // Costs (E13): edited with costs.manage, read with costs.view or costs.manage.
  { method: "GET", path: /^\/admin\/store-costs(\/pnl|\/breakdown|\/statement|\/journal|\/accounts(\/\d{4})?)?$/, privilege: "costs.view" },
  { method: "GET", path: /^\/admin\/store-costs(\/pnl|\/breakdown|\/statement|\/journal|\/accounts(\/\d{4})?)?$/, privilege: "costs.manage" },
  // F22 · Vector fiscal: the same reading rule as the store result (costScope); receivables inside follow lib/receivables-aging-data.ts.
  { method: "GET", path: /^\/admin\/finance\/fiscal-vector$/, privilege: "costs.view" },
  { method: "GET", path: /^\/admin\/finance\/fiscal-vector$/, privilege: "costs.manage" },
  { method: "POST", path: /^\/admin\/store-costs(\/[^/]+)?$/, privilege: "costs.manage" },
  { method: "DELETE", path: /^\/admin\/store-costs\/[^/]+$/, privilege: "costs.manage" },
  // Frame costs and the price band: the guard lets the privilege in, and
  // lib/frame-cost-route.ts repeats the check per route (read with either
  // privilege, write with costs.manage). Without these entries that second
  // check never ran for a manager: the guard refused first (audit 5-nov-2026).
  { method: "GET", path: /^\/admin\/pricing\/frames\/(costs|band)$/, privilege: "costs.view" },
  { method: "GET", path: /^\/admin\/pricing\/frames\/(costs|band)$/, privilege: "costs.manage" },
  { method: "POST", path: /^\/admin\/pricing\/frames\/(cost|band)$/, privilege: "costs.manage" },
  // What the shop paid for the store frame of a sale (T09): the route also checks costs.manage and lib/sale-permissions.ts saleEditDenied.
  { method: "POST", path: /^\/admin\/pos\/sales\/[^/]+\/store-frame-cost$/, privilege: "costs.manage" },
  // F27: correcting a sale's articles is the owner's and superadmins'; «Gestionar costos» reaches it for the frame's cost alone (the route checks).
  { method: "POST", path: /^\/admin\/pos\/sales\/[^/]+\/lines(\/preview)?$/, privilege: "costs.manage" },
  // Online-store referral promoters: authorized team members with `referrals.manage`
  // can manage promoters, photos, links and view stats/activity; payouts stay admin / payments.manage.
  { method: "GET", path: /^\/admin\/referrals(\/stats|\/(?!payouts$)[^/]+(\/activity)?)?$/, privilege: "referrals.manage" },
  { method: "POST", path: /^\/admin\/referrals(\/photo|\/[^/]+\/(rotate-link|approve|reject))?$/, privilege: "referrals.manage" },
  { method: "PATCH", path: /^\/admin\/referrals\/[^/]+$/, privilege: "referrals.manage" },
  { method: "DELETE", path: /^\/admin\/referrals\/[^/]+$/, privilege: "referrals.manage" },
  { method: "GET", path: /^\/admin\/referrals\/[^/]+\/payouts$/, privilege: "payments.manage" },
  { method: "POST", path: /^\/admin\/referrals\/[^/]+\/payouts(\/[^/]+\/void)?$/, privilege: "payments.manage" },
  // F19 · automatic payouts: the plan, the history, running now, retrying and closing a failed one. Money: payments.manage (each route checks it again).
  { method: "GET", path: /^\/admin\/referrals\/payouts(\/preview)?$/, privilege: "payments.manage" },
  { method: "POST", path: /^\/admin\/referrals\/payouts\/(run|[^/]+\/(retry|resolve))$/, privilege: "payments.manage" },
];

/**
 * The only /admin routes a person WITHOUT an active role (deactivated, or every
 * assignment switched off) may still call: who they are — so the panel can show
 * the «access deactivated» card instead of a dashboard — and signing out their
 * own sessions. Everything else, the till routes included, is 403 `inactive`:
 * the allowlist above is for people who work in a store, not for someone shown
 * the door whose token has not expired yet (QA roles 5-nov-2026).
 */
const INACTIVE_ALLOWED: ReadonlyArray<{ method: string; path: RegExp }> = [
  { method: "GET", path: /^\/admin\/team\/me$/ },
  { method: "GET", path: /^\/admin\/users\/me$/ },
  { method: "DELETE", path: /^\/admin\/team\/me\/sessions$/ },
];

export function isAllowedForInactiveUser(method: string, url: string): boolean {
  const path = url.split("?")[0].replace(/\/+$/, "") || "/";
  const m = method.toUpperCase();
  return INACTIVE_ALLOWED.some((r) => r.method === m && r.path.test(path));
}

/**
 * F20: the weekly report (/admin/reports/weekly/*) is deliberately NOT in any allowlist above: only owner and superadmin
 * reach it (the routes re-check it too). tests/weekly-report-*.test.ts keeps it that way.
 */
export function isAllowedForRestrictedRole(method: string, url: string, privileges: readonly string[] = []): boolean {
  const path = url.split("?")[0].replace(/\/+$/, "") || "/";
  const m = method.toUpperCase();
  if (RESTRICTED_ALLOWED.some((r) => r.method === m && r.path.test(path))) return true;
  return PRIVILEGED_ALLOWED.some((r) => r.method === m && r.path.test(path) && privileges.includes(r.privilege));
}
