import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http";
import { ContainerRegistrationKeys } from "@medusajs/framework/utils";
import type { Knex } from "@mikro-orm/knex";
import { reportActor, reportHandler } from "../../../../../lib/weekly-report/route-helpers";

/**
 * GET /admin/reports/weekly/history → { weeks: [{ week_start, generated_at, status, sent_at, sent_to_count, attempts, error }] }
 * The last 26 generated weeks, newest first. status: generated | sent | failed | skipped.
 */
export async function GET(req: AuthenticatedMedusaRequest, res: MedusaResponse): Promise<void> {
  await reportHandler(req, res, async () => {
    await reportActor(req);
    const pg = req.scope.resolve<Knex>(ContainerRegistrationKeys.PG_CONNECTION);
    const r = (await pg.raw(
      `SELECT week_start, generated_at, status, sent_at, jsonb_array_length(sent_to) AS sent_to_count, attempts, error
         FROM weekly_report WHERE deleted_at IS NULL ORDER BY week_start DESC LIMIT 26`
    )) as { rows: Array<{ week_start: string; generated_at: Date | string; status: string; sent_at: Date | string | null; sent_to_count: number; attempts: number; error: string | null }> };
    res.json({
      weeks: r.rows.map((x) => ({
        week_start: x.week_start,
        generated_at: new Date(x.generated_at).toISOString(),
        status: x.status,
        sent_at: x.sent_at ? new Date(x.sent_at).toISOString() : null,
        sent_to_count: Number(x.sent_to_count ?? 0),
        attempts: Number(x.attempts ?? 0),
        error: x.error,
      })),
    });
  });
}
