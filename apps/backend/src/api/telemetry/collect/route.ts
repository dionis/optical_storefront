import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http";
import { clientIp } from "../../../lib/client-ip";
import {
  COLLECT_MAX_BYTES,
  COLLECT_PER_IP_PER_MIN,
  cleanEvent,
  makeWindowLimiter,
  parseBeaconBody,
  requestOrigin,
  type DropReason,
} from "../../../lib/site-telemetry";
import { bumpCounter, recordSiteEvent } from "../../../lib/site-telemetry-data";
import { reportTenant } from "../../../lib/weekly-report/config";

/**
 * POST /telemetry/collect — F20, the anonymous beacon of the tenant's public sites (shop and business page).
 *
 * Public, outside `/store` (no publishable key). Body ≤ 2 kB, JSON as `application/json` OR `text/plain` (what
 * `sendBeacon` sends without a preflight): `{ site, type, path, ref, lang, w, meta }`. ALWAYS `204` with no body, also when
 * the event is refused — a refusal is counted in `telemetry_dropped` and says nothing to the caller. Origin must be one of
 * the tenant's sites; 120 events/min per IP and 20 000/day per site. The IP feeds only the day's fingerprint and the limiter;
 * it is never stored. See lib/site-telemetry.ts.
 */
const limiter = makeWindowLimiter(COLLECT_PER_IP_PER_MIN, 60_000);

/** Test hook. */
export const resetCollectorLimiter = () => limiter.reset();

/** Reads at most COLLECT_MAX_BYTES of the body (the route runs with the body parser off). null = too big or unreadable. */
async function readBody(req: MedusaRequest): Promise<unknown> {
  if (req.body && typeof req.body === "object" && Object.keys(req.body as object).length) return req.body;
  const chunks: Buffer[] = [];
  let size = 0;
  try {
    for await (const chunk of req as unknown as AsyncIterable<Buffer | string>) {
      const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
      size += buf.length;
      if (size > COLLECT_MAX_BYTES) return null;
      chunks.push(buf);
    }
  } catch {
    return null;
  }
  return Buffer.concat(chunks);
}

export async function POST(req: MedusaRequest, res: MedusaResponse): Promise<void> {
  const cfg = reportTenant();
  const drop = async (reason: DropReason) => {
    await bumpCounter(req.scope, "telemetry_dropped", 1, undefined, cfg.timezone);
    await bumpCounter(req.scope, `telemetry_dropped:${reason}`, 1, undefined, cfg.timezone);
  };
  try {
    const ip = clientIp(req);
    const ua = String(req.headers["user-agent"] ?? "");
    const raw = await readBody(req);
    res.status(204).end();
    if (!limiter.hit(`ip:${ip}`)) return void (await drop("rate"));
    const clean = cleanEvent(parseBeaconBody(raw), { origin: requestOrigin(req.headers as Record<string, unknown>), userAgent: ua, cfg });
    if (!clean.ok) return void (await drop(clean.reason));
    const out = await recordSiteEvent(req.scope, clean.event, { ip, userAgent: ua }, cfg.timezone);
    if (out === "cap") await drop("cap");
  } catch {
    if (!res.headersSent) res.status(204).end();
  }
}
