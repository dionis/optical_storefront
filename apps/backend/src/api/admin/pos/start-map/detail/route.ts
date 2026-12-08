/*
 * ── Guía en español (FD · 6-dic-2026 · F14) ──
 * Qué es: la ruta GET /admin/pos/start-map/detail, que devuelve LAS FILAS EXACTAS de una casilla de la franja «Ahora mismo» del
 *   Ejecutivo (en laboratorio, por entregar, atrasados, dinero en la calle, por aprobar, cajas abiertas, ventas de ayer y de hoy).
 * Reglas: solo lectura; el mismo control de acceso y el mismo filtro de tiendas por rol que /admin/pos/start-map (posScope +
 *   resolveStartScope: dueño y superadmin todo, supervisor y encargado sus tiendas, vendedor lo suyo y los saldos de su tienda).
 *   `count` y `amount_cents` son los del conjunto completo y coinciden al centavo con la cifra de la casilla (salen de la misma
 *   función, lib/start-map.ts nowSetsOf / nowFigureOf). Los nombres de pacientes son datos personales: el panel guarda esta
 *   respuesta SOLO en memoria.
 * Quién la usa: la ventana de detalle de cada casilla de «Ahora mismo» (panel, exec/details).
 */
import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http";
import { listEstablishments } from "../../../../../lib/establishments";
import { PosError } from "../../../../../lib/pos-data";
import { posHandler, posScope } from "../../../../../lib/pos-route";
import { startDetail } from "../../../../../lib/start-map";

/**
 * GET /admin/pos/start-map/detail?kind=<lab|to_deliver|overdue|street|approvals|open_tills|yesterday|today>&store=<id|web|all>&limit=&offset=
 *
 * The exact rows behind one box of the strip «Ahora mismo» (lib/start-map.ts startDetail):
 *   { kind, store, count, amount_cents, balance_cents, rows: [...], limit, offset, partial }
 * `count` / `amount_cents` are of the WHOLE set and equal the box's figure in /admin/pos/start-map (never of the page);
 * `rows` is one page (limit 1…200, default 50; offset ≥ 0), newest first. Errors with `reason` (adm.err.pos.<reason>):
 * `bad_kind` (400), `forbidden_store` and `forbidden_role` (403). Read only.
 */
export async function GET(req: AuthenticatedMedusaRequest, res: MedusaResponse): Promise<void> {
  await posHandler(req, res, async () => {
    const scope = await posScope(req);
    if (!scope.role) throw new PosError("forbidden_role", 403);
    const q = req.query as Record<string, unknown>;
    res.json(await startDetail(req.scope, scope, await listEstablishments(req.scope), String(q.kind ?? "").trim(), String(q.store ?? "").trim(), { limit: q.limit, offset: q.offset }));
  });
}
