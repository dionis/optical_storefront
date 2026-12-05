import { MedusaRequest, MedusaResponse } from "@medusajs/framework/http";
import {
  ContainerRegistrationKeys,
  QueryContext,
} from "@medusajs/framework/utils";
import { addToCartWorkflow } from "@medusajs/medusa/core-flows";
import type { Knex } from "@mikro-orm/knex";
import { computeLensBreakdown, type LensSelection } from "../../../../../lib/lens-quote";
import { assertWebBifocalPhoto, bifocalPhotoRefusal, loadRxById } from "../../../../../lib/web-photo-guard";
import { resolveStoreSettings } from "../../../../../lib/store-settings";
import { uploadTryonImage } from "../../../../../lib/tryon-image";
import { quoteWebLine, webPriceContext } from "../../../../../lib/web-pricing";
import { roundWebLensParts, roundWebUsd } from "../../../../../lib/web-rounding";

/**
 * POST /store/carts/:id/configured-line
 * Body: { variant_id: string, selection: LensSelection }
 *
 * Adds ONE line item for a frame configured with lenses. The price is computed
 * ENTIRELY server-side (frame's own price + lens add-on from the 2026 matrix); the
 * client never sends a total. The lens selection is stored in the line item
 * metadata so the order/admin can see the configuration.
 *
 * With an online store (lib/online-store.ts) the line is priced IN THAT STORE:
 * its price of the frame, its lens list and its promotions (lib/web-pricing.ts)
 * — what its column says in «Productos y precios». Without one, the master
 * list, as always. Either way every price is rounded to .00 / .50 part by part
 * (frame, lens base, photochromic, AR: lib/web-rounding.ts) BEFORE tax, which is
 * not rounded — the same figure /lens-config/quote shows.
 *
 * Prices are decimal dollars (Medusa v2), so cents are converted at the boundary.
 */
export async function POST(
  req: MedusaRequest,
  res: MedusaResponse
): Promise<void> {
  const { id: cart_id } = req.params as { id: string };
  const body = req.body as {
    variant_id?: string;
    selection?: LensSelection;
    prescription_id?: string | null;
    /**
     * AI try-on render (`data:` URL) for a line WITHOUT a prescription — with one,
     * the render travels on the prescription record instead. Stored in the private
     * bucket; only its key goes into the line metadata.
     */
    tryon_image?: string | null;
  };

  if (!body.variant_id || !body.selection || typeof body.selection.design_code !== "string") {
    res.status(400).json({ error: "Se requieren 'variant_id' y 'selection.design_code'." });
    return;
  }

  const query = req.scope.resolve(ContainerRegistrationKeys.QUERY);
  const pg = req.scope.resolve<Knex>(ContainerRegistrationKeys.PG_CONNECTION);

  // Cart context (region + currency) for the frame price.
  const { data: carts } = await query.graph({
    entity: "cart",
    fields: ["id", "region_id", "currency_code"],
    filters: { id: cart_id },
  });
  const cart = carts?.[0] as { region_id?: string; currency_code?: string } | undefined;
  if (!cart) {
    res.status(404).json({ error: "Carrito no encontrado." });
    return;
  }

  // Frame price — the variant's own server-computed price for the cart's region.
  const { data: variants } = await query.graph({
    entity: "variant",
    fields: ["id", "product_id", "calculated_price.calculated_amount"],
    filters: { id: body.variant_id },
    context: {
      calculated_price: QueryContext({
        region_id: cart.region_id,
        currency_code: cart.currency_code,
      }),
    },
  });
  const variant = variants?.[0] as { product_id?: string | null; calculated_price?: { calculated_amount?: number } } | undefined;
  const masterAmount = Number(variant?.calculated_price?.calculated_amount ?? 0);

  // T16: a photochromic on a bifocal is sold on the web only inside the factory
  // range. The prescription is the one the line points to (stored server-side),
  // never a value the browser sends with the line.
  try {
    await assertWebBifocalPhoto(pg, body.selection, () => loadRxById(pg, body.prescription_id));
  } catch (e) {
    const refusal = bifocalPhotoRefusal(e);
    if (!refusal) throw e;
    res.status(400).json(refusal);
    return;
  }

  // The online store's price of the frame and of the lenses; without an online
  // store, the master's: the variant's price + the master lens matrix.
  let frameAmount = masterAmount;
  let lensCents: number;
  let promo: Record<string, unknown> | null = null;
  let pricedBy: string | null = null;
  try {
    const web = variant?.product_id ? await webPriceContext(req.scope) : null;
    if (web && variant?.product_id) {
      const line = await quoteWebLine(req.scope, web, { productId: variant.product_id, base: masterAmount, selection: body.selection });
      frameAmount = line.frame;
      lensCents = line.lens_cents;
      promo = line.promo as Record<string, unknown> | null;
      pricedBy = web.store.id;
    } else {
      // No online store: the master's frame and lens list, rounded all the same.
      frameAmount = roundWebUsd(masterAmount);
      lensCents = roundWebLensParts(await computeLensBreakdown(pg, body.selection)).total_cents;
    }
  } catch (e) {
    res.status(400).json({ error: (e as Error).message });
    return;
  }

  const preTax = Math.round((frameAmount + lensCents / 100) * 100) / 100;

  // Impuesto: SOLO a "montura sola" (frame-only) SIN receta. La receta (lente
  // graduado) es un producto médico exento. Medusa v2 no puede eximir por línea
  // según metadata (el cálculo de impuestos sólo ve product_id/product_type_id),
  // así que — a la tasa configurable de la tienda — el impuesto se calcula aquí,
  // server-side, y se hornea en el precio. El monto se guarda en metadata para
  // poder mostrarlo como "impuesto incluido" y para contabilidad.
  const isFrameOnly = body.selection.design_code === "frame-only";
  const hasRx = Boolean(body.prescription_id);
  let taxRate = 0;
  let taxAmount = 0;
  let unit_price = preTax;
  if (isFrameOnly && !hasRx) {
    const settings = await resolveStoreSettings(req.scope);
    if (settings.frame_tax_rate > 0) {
      taxRate = settings.frame_tax_rate;
      taxAmount = Math.round(preTax * taxRate * 100) / 100;
      unit_price = Math.round((preTax + taxAmount) * 100) / 100;
    }
  }

  // Un pedido de solo montura no crea receta, y era ahí donde viajaba la imagen
  // del probador: sin esto se perdía. Mejor esfuerzo — nunca bloquea el carrito.
  const tryonImageKey = hasRx ? null : await uploadTryonImage(body.tryon_image);

  await addToCartWorkflow(req.scope).run({
    input: {
      cart_id,
      items: [
        {
          variant_id: body.variant_id,
          quantity: 1,
          unit_price,
          metadata: {
            kind: "configured-frame",
            lens_config: body.selection as unknown as Record<string, unknown>,
            // Reference the prescription by id only — the Rx values (PHI) live in
            // the prescription record, never in cart/order metadata.
            prescription_id: body.prescription_id ?? null,
            frame_price: frameAmount,
            lens_addon: Math.round(lensCents) / 100,
            // Impuesto horneado en el precio (0 salvo montura sola gravada).
            tax_amount: taxAmount,
            tax_rate: taxRate,
            price_pretax: preTax,
            // The store whose price list quoted this line (the online store), and
            // its promotion on it — the till stores the same on its lines.
            price_store_id: pricedBy,
            promo,
            // Clave privada del render del probador (solo sin receta); null si no hay.
            tryon_image_key: tryonImageKey,
          },
        },
      ],
    },
  });

  const { data: updated } = await query.graph({
    entity: "cart",
    fields: ["id", "total", "item_total", "currency_code", "items.*"],
    filters: { id: cart_id },
  });

  res.json({ cart: updated?.[0] ?? null });
}
