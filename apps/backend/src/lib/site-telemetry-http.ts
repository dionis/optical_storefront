/** F20 · CORS of `/telemetry/*`: only the tenant's own sites, POST only, no credentials. Three arguments (middleware-arity test). */
import type { MedusaNextFunction, MedusaRequest, MedusaResponse } from "@medusajs/framework/http";
import { allowedCorsOrigin, requestOrigin } from "./site-telemetry";
import { reportTenant } from "./weekly-report/config";

export function telemetryCors(req: MedusaRequest, res: MedusaResponse, next: MedusaNextFunction): void {
  const origin = allowedCorsOrigin(requestOrigin({ origin: req.headers.origin }), reportTenant());
  if (origin) {
    res.setHeader("Access-Control-Allow-Origin", origin);
    res.setHeader("Vary", "Origin");
    res.setHeader("Access-Control-Allow-Methods", "POST,OPTIONS");
    res.setHeader("Access-Control-Allow-Headers", "Content-Type");
    res.setHeader("Access-Control-Max-Age", "86400");
  }
  if (req.method === "OPTIONS") {
    res.status(204).end();
    return;
  }
  next();
}
