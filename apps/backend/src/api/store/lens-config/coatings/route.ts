import { MedusaRequest, MedusaResponse } from "@medusajs/framework/http";
import { ContainerRegistrationKeys } from "@medusajs/framework/utils";
import type { Knex } from "@mikro-orm/knex";
import { listCompatCoatingOptions } from "../../../../lib/lens-compat";
import { roundWebCents } from "../../../../lib/web-rounding";

/**
 * GET /store/lens-config/coatings?usage_type=single_vision_distance
 *
 * Legacy contract, served from the 2026 price matrix — see src/lib/lens-compat.ts.
 * Photochromics/Transitions map to `type: "photochromic"`, anti-reflective coatings
 * to `anti_reflective` (or `blue_light` for the blue-filter ones). The matrix prices
 * no `polarized` or `tint` coating, so those types are never returned.
 *
 * Photochromic prices depend on the lens design category, which a single legacy
 * number cannot express: `price_modifier_cents` is the cheapest applicable price and
 * `price_by_category` carries the real per-category amounts.
 *
 * Every figure leaves rounded to .00 / .50 like every web price (lib/web-rounding.ts);
 * a category that is N/A (null) stays N/A.
 */
export async function GET(
  req: MedusaRequest,
  res: MedusaResponse
): Promise<void> {
  const pg = req.scope.resolve<Knex>(ContainerRegistrationKeys.PG_CONNECTION);
  const usage_type = req.query["usage_type"] as string | undefined;

  const coatings = await listCompatCoatingOptions(pg, usage_type);
  const round = (v: number | null) => (v == null ? null : roundWebCents(v));
  res.json({
    coatings: coatings.map((c) => ({
      ...c,
      price_modifier_cents: roundWebCents(c.price_modifier_cents),
      price_by_category: c.price_by_category
        ? { sv: round(c.price_by_category.sv), bifocal: round(c.price_by_category.bifocal), prog: round(c.price_by_category.prog) }
        : null,
    })),
  });
}
