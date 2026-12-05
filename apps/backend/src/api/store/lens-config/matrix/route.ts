import { MedusaRequest, MedusaResponse } from "@medusajs/framework/http";
import { ContainerRegistrationKeys } from "@medusajs/framework/utils";
import type { Knex } from "@mikro-orm/knex";
import { loadLensMatrix, loadLensMatrixForStore } from "../../../../lib/lens-matrix";
import { onlineStore } from "../../../../lib/online-store";
import { applyLensMatrixDiscounts, indexItemDiscounts } from "../../../../lib/price-matrix";
import { loadItemDiscountsPg } from "../../../../lib/price-matrix-data";
import { BIFOCAL_PHOTO_RULE } from "../../../../lib/web-photo-rule";
import { roundWebLensMatrix } from "../../../../lib/web-rounding";

/**
 * GET /store/lens-config/matrix
 * The full editable 2026 price list (designs × materials base matrix + photochromic
 * + AR options) that drives the storefront lens wizard. Read-only; the total is
 * always recomputed server-side via /store/lens-config/quote.
 *
 * The ONLINE STORE's list when the owner has one (lib/online-store.ts): its own
 * cells, its % over the master and its promotions, exactly as its till reads
 * them from GET /admin/pos/lens-matrix?store=…. Without one, the master list.
 * Both are built by lib/lens-matrix.ts, which never lets `cost_cents` through.
 *
 * Every figure leaves ROUNDED to .00 / .50 (lib/web-rounding.ts), cell by cell
 * with the same rule as /quote and the cart, so what the wizard adds up is what
 * is quoted and charged. Rounded with or without an online store: the rule
 * belongs to the web, not to a store of the panel.
 */
/**
 * T16 — the web shop sells a photochromic on a bifocal only inside the factory
 * range (lib/web-photo-rule.ts). The server enforces it (quote, price,
 * configured-line, revalidate); these are the numbers the browser mirrors, so
 * the storefront does not carry them by hand. The matrix itself is not
 * filtered: it does not know the prescription.
 */
const rules = { bifocal_photo: { ...BIFOCAL_PHOTO_RULE } };

export async function GET(
  req: MedusaRequest,
  res: MedusaResponse
): Promise<void> {
  const pg = req.scope.resolve<Knex>(ContainerRegistrationKeys.PG_CONNECTION);
  const store = await onlineStore(req.scope);
  if (!store) {
    res.json({ ...roundWebLensMatrix(await loadLensMatrix(pg)), rules });
    return;
  }
  const [base, discounts] = await Promise.all([loadLensMatrixForStore(pg, store.id), loadItemDiscountsPg(pg, store.id)]);
  res.json({ ...roundWebLensMatrix(applyLensMatrixDiscounts(base, indexItemDiscounts(discounts), store.id)), rules });
}
