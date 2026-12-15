/**
 * F20 · the weekly mail's settings (table `weekly_report_setting`, one row). OFF by default, no recipients: nothing is
 * mailed until the owner turns it on AND names at least one recipient. Pure validation first, SQL after.
 */
import type { MedusaContainer } from "@medusajs/framework/types";
import { ContainerRegistrationKeys } from "@medusajs/framework/utils";
import type { Knex } from "@mikro-orm/knex";

export interface Recipient {
  email: string;
  /** true = gets the internal copy (with the provider-only block). */
  internal: boolean;
}

export interface ReportSettings {
  enabled: boolean;
  recipients: Recipient[];
  send_dow: number;
  send_hour: number;
  updated_by: string | null;
  updated_at: string | null;
}

export const MAX_RECIPIENTS = 6;
export const SETTINGS_ID = "wrst_default";
export const SETTINGS_DEFAULTS: ReportSettings = { enabled: false, recipients: [], send_dow: 1, send_hour: 7, updated_by: null, updated_at: null };

export const isEmail = (v: unknown): v is string => typeof v === "string" && v.length <= 254 && /^[^\s@,;<>()]+@[^\s@,;<>()]+\.[^\s@,;<>()]{2,}$/.test(v.trim());

export type SettingsPatch = Partial<Pick<ReportSettings, "enabled" | "recipients" | "send_dow" | "send_hour">>;

/** Validates what the panel sends. Pure. */
export function parseSettingsPatch(body: unknown, current: ReportSettings = SETTINGS_DEFAULTS): { patch: SettingsPatch; next: ReportSettings } | { reason: string } {
  const b = (body ?? {}) as Record<string, unknown>;
  const patch: SettingsPatch = {};
  if (b.enabled !== undefined) {
    if (typeof b.enabled !== "boolean") return { reason: "enabled_invalid" };
    patch.enabled = b.enabled;
  }
  if (b.send_dow !== undefined) {
    if (!Number.isInteger(b.send_dow) || (b.send_dow as number) < 0 || (b.send_dow as number) > 6) return { reason: "send_dow_invalid" };
    patch.send_dow = b.send_dow as number;
  }
  if (b.send_hour !== undefined) {
    if (!Number.isInteger(b.send_hour) || (b.send_hour as number) < 0 || (b.send_hour as number) > 23) return { reason: "send_hour_invalid" };
    patch.send_hour = b.send_hour as number;
  }
  if (b.recipients !== undefined) {
    if (!Array.isArray(b.recipients)) return { reason: "recipients_invalid" };
    if (b.recipients.length > MAX_RECIPIENTS) return { reason: "recipients_too_many" };
    const seen = new Set<string>();
    const list: Recipient[] = [];
    for (const r of b.recipients as Array<{ email?: unknown; internal?: unknown }>) {
      if (!r || !isEmail(r.email)) return { reason: "recipient_email_invalid" };
      const email = r.email.trim().toLowerCase();
      if (seen.has(email)) return { reason: "recipient_duplicated" };
      seen.add(email);
      list.push({ email, internal: r.internal === true });
    }
    patch.recipients = list;
  }
  const next = { ...current, ...patch };
  if (next.enabled && next.recipients.length === 0) return { reason: "recipients_required" };
  return { patch, next };
}

const pgOf = (c: MedusaContainer) => c.resolve<Knex>(ContainerRegistrationKeys.PG_CONNECTION);

export async function getReportSettings(container: MedusaContainer): Promise<ReportSettings> {
  const r = (await pgOf(container).raw(`SELECT enabled, recipients, send_dow, send_hour, updated_by, updated_at FROM weekly_report_setting WHERE deleted_at IS NULL ORDER BY created_at LIMIT 1`)) as {
    rows: Array<{ enabled: boolean; recipients: unknown; send_dow: number; send_hour: number; updated_by: string | null; updated_at: Date | string | null }>;
  };
  const row = r.rows[0];
  if (!row) return { ...SETTINGS_DEFAULTS };
  const recipients = Array.isArray(row.recipients) ? (row.recipients as Array<{ email?: unknown; internal?: unknown }>).filter((x) => isEmail(x?.email)).map((x) => ({ email: String(x.email).toLowerCase(), internal: x.internal === true })) : [];
  return { enabled: row.enabled === true, recipients, send_dow: Number(row.send_dow), send_hour: Number(row.send_hour), updated_by: row.updated_by ?? null, updated_at: row.updated_at ? new Date(row.updated_at).toISOString() : null };
}

export async function saveReportSettings(container: MedusaContainer, next: ReportSettings, actorId: string | null): Promise<void> {
  await pgOf(container).raw(
    `INSERT INTO weekly_report_setting (id, enabled, recipients, send_dow, send_hour, updated_by)
     VALUES (?, ?, ?::jsonb, ?, ?, ?)
     ON CONFLICT (id) DO UPDATE SET enabled = EXCLUDED.enabled, recipients = EXCLUDED.recipients, send_dow = EXCLUDED.send_dow,
       send_hour = EXCLUDED.send_hour, updated_by = EXCLUDED.updated_by, updated_at = NOW()`,
    [SETTINGS_ID, next.enabled, JSON.stringify(next.recipients), next.send_dow, next.send_hour, actorId]
  );
}
