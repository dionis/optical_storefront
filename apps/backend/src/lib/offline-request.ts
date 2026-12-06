/*
 * ── Guía en español (FD · 6-dic-2026) ──
 * Qué es: reglas puras (sin contenedor ni base de datos) de las solicitudes dejadas con el servidor inalcanzable (T14b; contrato
 *   CONTRATO-T14-pedido-sin-conexion.md). Una solicitud NO es un pedido ni una venta: nada aquí cobra, valora o convierte; el personal
 *   contacta al cliente y vende por el flujo normal.
 * Rutas: POST /store/offline-requests (entrada pública idempotente) y /admin/offline-requests (lista, detalle, cambio de estado;
 *   pestaña `offreq`). Estados en OFFLINE_STATUSES; `planStatusChange` valida el cambio; `offlineAccessFor` decide quién ve qué: dueño y superadmin ven todo con la receta; supervisor y encargado ven lista y detalle SIN receta y pueden cambiar el estado (son quienes llaman al cliente); el vendedor es rechazado (`forbidden_role`).
 * Dato de salud: `lens_selection` puede traer la receta; se guarda tal cual, nunca se registra en logs ni sale en la lista; el detalle
 *   la devuelve solo a dueño y superadmin. Módulo: modules/offline-request. Prueba: tests/offline-request.test.ts.
 */
import { z } from "zod";

/**
 * Requests left while the shop's server was unreachable (task T14b, contract
 * /home/claude/store/CONTRATO-T14-pedido-sin-conexion.md). Pure rules — no
 * container, no database — so tests/offline-request.test.ts covers them:
 * validation of the payload, idempotent storing (against a service-shaped
 * object), the status change, and what the panel may see.
 *
 * A request is NOT an order and NOT a sale. Nothing here prices, charges or
 * converts it; staff contact the customer and sell through the normal flow.
 *
 * `lens_selection` can carry the prescription (health data). It is stored as it
 * came, never logged, and never returned by the list; the detail returns it only
 * to whoever may already open prescriptions in the panel (owner and superadmin —
 * /admin/prescriptions/:id has no allowlist entry, so restricted roles never reach it).
 */

export const OFFLINE_STATUSES = ["new", "contacted", "converted", "discarded"] as const;
export type OfflineStatus = (typeof OFFLINE_STATUSES)[number];

export const isOfflineStatus = (v: unknown): v is OfflineStatus =>
  typeof v === "string" && (OFFLINE_STATUSES as readonly string[]).includes(v);

/** Items per request (contract: 1..20). */
export const MAX_OFFLINE_ITEMS = 20;
/** Body ceiling for POST /store/offline-requests (api/middlewares.ts bodyParser). */
export const OFFLINE_BODY_LIMIT = "64kb";

const UUID_V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const money = z.number().min(0).max(10_000_000);

const itemSchema = z.object({
  kind: z.enum(["frame", "case", "configured"]),
  slug: z.string().trim().min(1).max(200),
  title: z.string().trim().min(1).max(300),
  sku: z.string().trim().max(100).nullish().transform((v) => v ?? ""),
  color: z.string().trim().max(100).nullish().transform((v) => v ?? ""),
  qty: z.number().int().min(1).max(10),
  shown_price: money.nullable(),
  lens_summary: z.string().trim().max(300).nullish().transform((v) => v ?? ""),
  // Only toward Medusa (contract): the second destination never receives these.
  variant_id: z.string().trim().max(100).nullable().optional(),
  lens_selection: z.record(z.string(), z.unknown()).nullable().optional(),
});

export const offlineRequestSchema = z.object({
  v: z.literal(1),
  id: z.string().regex(UUID_V4),
  created_at: z.iso.datetime({ offset: true }),
  locale: z.enum(["es", "en"]),
  contact: z.object({
    name: z.string().trim().min(2).max(80),
    phone: z.string().trim().min(7).max(20),
    email: z.union([z.literal(""), z.string().trim().max(254).pipe(z.email())]),
  }),
  consent: z.literal(true),
  items: z.array(itemSchema).min(1).max(MAX_OFFLINE_ITEMS),
  shown_total: money.nullable(),
  note: z.string().trim().max(500).nullish().transform((v) => v ?? ""),
  // Anti-bot trap: handled before validation (parseOfflineRequest); when it gets here it is empty.
  website: z.string().max(0).optional(),
});

export type OfflineRequestInput = z.infer<typeof offlineRequestSchema>;
export type OfflineItem = OfflineRequestInput["items"][number];

export type ParsedOfflineRequest =
  | { kind: "honeypot"; id: string | null }
  | { kind: "invalid"; issues: Array<{ path: string; code: string }> }
  | { kind: "ok"; data: OfflineRequestInput };

/**
 * Validates a raw body. A filled `website` wins over everything (a bot's payload
 * may be malformed too): the caller answers 200 and stores nothing. Issues carry
 * a path and a code only — never the value, which may be prescription data.
 */
export function parseOfflineRequest(body: unknown): ParsedOfflineRequest {
  if (body && typeof body === "object" && !Array.isArray(body)) {
    const rec = body as Record<string, unknown>;
    if (typeof rec.website === "string" && rec.website.trim() !== "") {
      const id = typeof rec.id === "string" && UUID_V4.test(rec.id) ? rec.id : null;
      return { kind: "honeypot", id };
    }
  }
  const parsed = offlineRequestSchema.safeParse(body);
  if (parsed.success) return { kind: "ok", data: parsed.data };
  return {
    kind: "invalid",
    issues: parsed.error.issues.slice(0, 20).map((i) => ({ path: i.path.join("."), code: i.code })),
  };
}

// ---------------------------------------------------------------------------
// Storing (idempotent)
// ---------------------------------------------------------------------------

/** The slice of OfflineRequestModuleService this file needs (a fake in tests). */
export interface OfflineRequestStore {
  listOfflineRequests(filter: Record<string, unknown>, config?: Record<string, unknown>): Promise<Array<{ id: string; request_id: string }>>;
  createOfflineRequests(data: Record<string, unknown>): Promise<unknown>;
}

export function toRow(data: OfflineRequestInput): Record<string, unknown> {
  return {
    request_id: data.id,
    status: "new",
    name: data.contact.name,
    phone: data.contact.phone,
    email: data.contact.email || null,
    locale: data.locale,
    items: data.items,
    shown_total: data.shown_total,
    note: data.note,
    client_created_at: new Date(data.created_at),
  };
}

/**
 * Stores the request once per `request_id`. A second arrival — a retry, or a
 * race lost against the unique index — is `duplicate`, never an error. Errors
 * of the insert itself are re-thrown only when no row with that id exists, so a
 * real failure is not mistaken for a duplicate. The error is not inspected or
 * logged here: ORM errors can quote the row, and the row can hold a prescription.
 */
export async function storeOfflineRequest(
  store: OfflineRequestStore,
  data: OfflineRequestInput
): Promise<{ duplicate: boolean }> {
  const exists = async (): Promise<boolean> => (await store.listOfflineRequests({ request_id: data.id }, { take: 1, select: ["id", "request_id"] })).length > 0;
  if (await exists()) return { duplicate: true };
  try {
    await store.createOfflineRequests(toRow(data));
    return { duplicate: false };
  } catch (error) {
    if (await exists()) return { duplicate: true };
    throw error;
  }
}

// ---------------------------------------------------------------------------
// Status change
// ---------------------------------------------------------------------------

export type StatusChange =
  | { kind: "invalid_status" }
  | { kind: "unchanged" }
  | { kind: "change"; patch: { status: OfflineStatus; handled_by: string | null; handled_at: Date } };

/**
 * Any status to any other is allowed (staff correct mistakes: a "converted"
 * mis-click must be undoable), the same status again changes nothing and keeps
 * who handled it first. A real change stamps the person and the time. Nothing
 * here deletes: there is no "delete" status.
 */
export function planStatusChange(
  current: string,
  next: unknown,
  actorId: string | null,
  now: Date = new Date()
): StatusChange {
  if (!isOfflineStatus(next)) return { kind: "invalid_status" };
  if (current === next) return { kind: "unchanged" };
  return { kind: "change", patch: { status: next, handled_by: actorId, handled_at: now } };
}

// ---------------------------------------------------------------------------
// What the panel sees
// ---------------------------------------------------------------------------

/**
 * Who reads the panel routes, like order-board (lib/order-board.ts boardAccessFor):
 * owner and superadmin everything including the prescription in the detail;
 * supervisor and manager the list and the detail without it, and may change the
 * status (they are the ones who call the customer); a seller is refused.
 */
export function offlineAccessFor(scope: { is_admin: boolean; role: string | null }):
  | { allowed: true; rx: boolean }
  | { allowed: false; reason: "forbidden_role" } {
  if (scope.is_admin) return { allowed: true, rx: true };
  if (scope.role === "supervisor" || scope.role === "manager") return { allowed: true, rx: false };
  return { allowed: false, reason: "forbidden_role" };
}

interface RawRow {
  id: string;
  request_id: string;
  status: string;
  name: string;
  phone: string;
  email: string | null;
  locale: string;
  items: unknown;
  shown_total: number | string | null;
  note: string;
  client_created_at: Date | string;
  handled_by: string | null;
  handled_at: Date | string | null;
  created_at: Date | string;
}

const iso = (v: Date | string | null | undefined): string | null => (v == null ? null : new Date(v).toISOString());

/** Items as the panel shows them: `lens_selection` replaced by a flag unless `withRx`. */
export function itemsForPanel(items: unknown, withRx: boolean): Array<Record<string, unknown>> {
  if (!Array.isArray(items)) return [];
  return items.map((raw) => {
    const { lens_selection, ...rest } = (raw ?? {}) as Record<string, unknown>;
    const has = lens_selection != null && typeof lens_selection === "object";
    return withRx ? { ...rest, has_lens_selection: has, lens_selection: has ? lens_selection : null } : { ...rest, has_lens_selection: has };
  });
}

/** One row for the panel. `withRx` is only ever true for the detail of an admin. */
export function panelRow(row: RawRow, withRx: boolean): Record<string, unknown> {
  return {
    id: row.id,
    request_id: row.request_id,
    status: row.status,
    name: row.name,
    phone: row.phone,
    email: row.email,
    locale: row.locale,
    items: itemsForPanel(row.items, withRx),
    shown_total: row.shown_total == null ? null : Number(row.shown_total),
    note: row.note,
    client_created_at: iso(row.client_created_at),
    created_at: iso(row.created_at),
    handled_by: row.handled_by,
    handled_at: iso(row.handled_at),
  };
}

/** Count per status, zeros included, from `{status, n}` rows. */
export function countsByStatus(rows: Array<{ status: string; n: number | string }>): Record<OfflineStatus, number> {
  const out: Record<OfflineStatus, number> = { new: 0, contacted: 0, converted: 0, discarded: 0 };
  for (const r of rows) if (isOfflineStatus(r.status)) out[r.status] = Number(r.n) || 0;
  return out;
}

export const OFFLINE_PAGE_DEFAULT = 20;
export const OFFLINE_PAGE_MAX = 100;

export function pageWindow(limit: unknown, offset: unknown): { limit: number; offset: number } {
  const l = Math.floor(Number(limit));
  const o = Math.floor(Number(offset));
  return {
    limit: Number.isFinite(l) && l > 0 ? Math.min(OFFLINE_PAGE_MAX, l) : OFFLINE_PAGE_DEFAULT,
    offset: Number.isFinite(o) && o > 0 ? o : 0,
  };
}
