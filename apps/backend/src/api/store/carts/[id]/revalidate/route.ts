import { MedusaRequest, MedusaResponse } from "@medusajs/framework/http";
import type { Logger } from "@medusajs/framework/types";
import {
  ContainerRegistrationKeys,
  QueryContext,
} from "@medusajs/framework/utils";
import {
  refreshCartItemsWorkflow,
  updateLineItemInCartWorkflow,
} from "@medusajs/medusa/core-flows";
import type { Knex } from "@mikro-orm/knex";
import { computeLensBreakdown, type LensSelection } from "../../../../../lib/lens-quote";
import { assertWebBifocalPhoto, BifocalPhotoError, loadRxById } from "../../../../../lib/web-photo-guard";
import { resolveStoreSettings } from "../../../../../lib/store-settings";
import { quoteWebLine, webPriceContext, webProductPrice } from "../../../../../lib/web-pricing";
import { roundWebLensParts, roundWebUsd } from "../../../../../lib/web-rounding";
import { loadProductMetadata } from "../../../../../lib/frame-specs";

/**
 * POST /store/carts/:id/revalidate
 *
 * Re-prices a cart against today's catalog, server-side, without asking the
 * shopper anything.
 *
 * Why this exists: a configured-frame line is added with a `unit_price` computed
 * once, at add time (see ../configured-line/route.ts) — Medusa stores it as a
 * custom price and never touches it again. A cart left open for a week therefore
 * carries last week's frame price, last week's lens matrix and last week's tax
 * rate, and nothing in the flow corrects it. The storefront calls this on cart
 * load and on entering checkout, so the correction is invisible.
 *
 * Everything needed to re-quote is already on the line's metadata (`lens_config`,
 * `prescription_id`), so this recomputes with the SAME code path as the original
 * add — `computeLensAddonCents` plus the variant's calculated price — and never
 * trusts a client-supplied amount.
 *
 * With an online store (lib/online-store.ts) "today's catalog" is THAT STORE's:
 * a configured line is re-quoted in it (lib/web-pricing.ts), and a plain line
 * (a case, an accessory) — which Medusa added at the variant's master price —
 * is moved to the store's price of the model here, since this runs on every
 * cart load and before checkout.
 *
 * Every price is rounded to .00 / .50 (lib/web-rounding.ts) with or without an
 * online store; a plain line is the ONLY place the rounded price of a frame sold
 * alone or of a case reaches the charge (Medusa's add-to-cart prices it at the
 * master figure), so the storefront must call this before checkout.
 *
 * Returns the cart plus a `repriced` list so the storefront can tell the customer
 * a price moved. Changing what someone pays without saying so is the one part of
 * this that must not be silent.
 */

/** Line metadata written by the configured-line route. */
type ConfiguredMeta = {
  kind?: string;
  lens_config?: LensSelection;
  prescription_id?: string | null;
  frame_price?: number;
  lens_addon?: number;
  tax_amount?: number;
  tax_rate?: number;
  price_pretax?: number;
  price_store_id?: string | null;
  /** The line was moved to the web's rounded price (lib/web-rounding.ts) by this route. */
  price_rounded?: boolean;
  promo?: Record<string, unknown> | null;
};

type CartItem = {
  id: string;
  variant_id?: string | null;
  title?: string | null;
  unit_price?: number | null;
  quantity?: number | null;
  metadata?: ConfiguredMeta | null;
};

/** A cart whose payment has already been set in motion must not change price. */
const REPRICEABLE_PAYMENT_STATUS = new Set(["not_paid"]);

/** Money comparison in cents — floats must never decide "did the price change?". */
const cents = (v: number) => Math.round(v * 100);

export async function POST(
  req: MedusaRequest,
  res: MedusaResponse
): Promise<void> {
  const { id: cart_id } = req.params as { id: string };

  const query = req.scope.resolve(ContainerRegistrationKeys.QUERY);
  const pg = req.scope.resolve<Knex>(ContainerRegistrationKeys.PG_CONNECTION);

  const { data: carts } = await query.graph({
    entity: "cart",
    fields: [
      "id",
      "region_id",
      "currency_code",
      "completed_at",
      "payment_collection.status",
      "items.id",
      "items.variant_id",
      "items.title",
      "items.unit_price",
      "items.quantity",
      "items.metadata",
    ],
    filters: { id: cart_id },
  });
  const cart = carts?.[0] as
    | {
        region_id?: string;
        currency_code?: string;
        completed_at?: Date | null;
        payment_collection?: { status?: string } | null;
        items?: CartItem[];
      }
    | undefined;

  if (!cart) {
    res.status(404).json({ error: "Cart not found.", reason: "cart_not_found" });
    return;
  }

  // An order already exists, or a payment session is live: the amount is either
  // settled or committed to the gateway. Report the cart untouched rather than
  // moving money out from under an in-flight payment.
  const paymentStatus = cart.payment_collection?.status;
  const locked =
    Boolean(cart.completed_at) ||
    (paymentStatus != null && !REPRICEABLE_PAYMENT_STATUS.has(paymentStatus));

  const repriced: Array<{
    item_id: string;
    title: string | null;
    from: number;
    to: number;
  }> = [];
  // Lines whose configuration no longer prices — a lens design or material the
  // owner retired since. We leave these exactly as they are: deleting a
  // customer's line, or guessing a price for it, is worse than flagging it.
  // `reason` is set only when the line stopped being valid for a known rule
  // (T16: a photochromic on a bifocal outside the factory range).
  const stale: Array<{ item_id: string; title: string | null; reason?: string }> = [];

  // Todo el repricing va en try/catch: en producción este endpoint corría en
  // paralelo con otros workflows del MISMO carrito (añadir línea, refresh del
  // panel) y el control de versiones de Medusa tumbaba la petición con un 500.
  // Un revalidate que no pudo correr NO es un error del cliente: se responde
  // el carrito tal cual con `degraded: true` y se reintentará en la próxima
  // entrada al checkout.
  let degraded = false;
  try {
  if (!locked) {
    const settings = await resolveStoreSettings(req.scope);
    // The online store's price list, when the owner has one (null = master).
    const web = await webPriceContext(req.scope);

    for (const item of cart.items ?? []) {
      const md = (item.metadata ?? {}) as ConfiguredMeta;
      if (md.kind !== "configured-frame" || !md.lens_config || !item.variant_id) {
        // Plain variant lines: Medusa prices them (refreshCartItemsWorkflow
        // below) at the variant's master price. With an online store, its
        // price of the model is what the shopper pays — rounded (without an
        // online store: the master's price, rounded).
        if (item.variant_id && md.kind !== "configured-frame") {
          const { data: plain } = await query.graph({
            entity: "variant",
            fields: ["id", "product_id", "calculated_price.calculated_amount"],
            filters: { id: item.variant_id },
            context: { calculated_price: QueryContext({ region_id: cart.region_id, currency_code: cart.currency_code }) },
          });
          const pv = plain?.[0] as { product_id?: string | null; calculated_price?: { calculated_amount?: number } } | undefined;
          const master = pv?.calculated_price?.calculated_amount;
          if (typeof master === "number" && (pv?.product_id || !web)) {
            let target = roundWebUsd(master);
            if (web && pv?.product_id) {
              const metadata = await loadProductMetadata(pg, [pv.product_id]);
              target = webProductPrice(web, { id: pv.product_id, metadata: metadata.get(pv.product_id) ?? null }, master).price;
            }
            const current = Number(item.unit_price ?? 0);
            // Untouched while the web charges the master's price and the line
            // carries it: the line stays a regular Medusa-priced line. A line
            // this route moved before (store or rounding mark) is always re-checked.
            if (cents(current) !== cents(target) && (cents(target) !== cents(master) || md.price_store_id || md.price_rounded)) {
              await updateLineItemInCartWorkflow(req.scope).run({
                input: {
                  cart_id,
                  item_id: item.id,
                  update: { unit_price: target, metadata: { ...md, price_store_id: web?.store.id ?? null, price_rounded: true, repriced_at: new Date().toISOString() } as unknown as Record<string, unknown> },
                },
              });
              repriced.push({ item_id: item.id, title: item.title ?? null, from: current, to: target });
            }
          }
        }
        continue;
      }

      // Frame price — today's server-computed price for this cart's region.
      const { data: variants } = await query.graph({
        entity: "variant",
        fields: ["id", "product_id", "calculated_price.calculated_amount"],
        filters: { id: item.variant_id },
        context: {
          calculated_price: QueryContext({
            region_id: cart.region_id,
            currency_code: cart.currency_code,
          }),
        },
      });
      const variant = variants?.[0] as { product_id?: string | null; calculated_price?: { calculated_amount?: number } } | undefined;
      const master = variant?.calculated_price?.calculated_amount;
      if (typeof master !== "number") {
        // The variant no longer prices for this region (unpublished, price
        // removed). Same policy as an unknown lens design: flag, don't guess.
        stale.push({ item_id: item.id, title: item.title ?? null });
        continue;
      }

      // The online store's price of the frame and the lenses; the master's without one.
      let calculated = master;
      let lensCents: number;
      let promo: Record<string, unknown> | null = null;
      let pricedBy: string | null = null;
      try {
        // T16: same rule as the add. A line that no longer meets it is flagged
        // as `stale` (left as it is, never deleted or repriced in silence).
        await assertWebBifocalPhoto(pg, md.lens_config, () => loadRxById(pg, md.prescription_id));
        if (web && variant?.product_id) {
          const line = await quoteWebLine(req.scope, web, { productId: variant.product_id, base: master, selection: md.lens_config });
          calculated = line.frame;
          lensCents = line.lens_cents;
          promo = line.promo as Record<string, unknown> | null;
          pricedBy = web.store.id;
        } else {
          // No online store: the master's frame and lens list, rounded all the same.
          calculated = roundWebUsd(master);
          lensCents = roundWebLensParts(await computeLensBreakdown(pg, md.lens_config)).total_cents;
        }
      } catch (e) {
        stale.push({ item_id: item.id, title: item.title ?? null, ...(e instanceof BifocalPhotoError ? { reason: e.reason } : {}) });
        continue;
      }

      const preTax = Math.round((calculated + lensCents / 100) * 100) / 100;

      // Same rule as the original add: only a frame-only line WITHOUT a
      // prescription is taxed, at the store's current rate (which is itself
      // admin-editable and may have moved since the line was added).
      const isFrameOnly = md.lens_config.design_code === "frame-only";
      const hasRx = Boolean(md.prescription_id);
      let taxRate = 0;
      let taxAmount = 0;
      let unit_price = preTax;
      if (isFrameOnly && !hasRx && settings.frame_tax_rate > 0) {
        taxRate = settings.frame_tax_rate;
        taxAmount = Math.round(preTax * taxRate * 100) / 100;
        unit_price = Math.round((preTax + taxAmount) * 100) / 100;
      }

      const current = Number(item.unit_price ?? 0);
      if (cents(current) === cents(unit_price)) continue;

      await updateLineItemInCartWorkflow(req.scope).run({
        input: {
          cart_id,
          item_id: item.id,
          update: {
            unit_price,
            metadata: {
              ...md,
              frame_price: calculated,
              lens_addon: Math.round(lensCents) / 100,
              tax_amount: taxAmount,
              tax_rate: taxRate,
              price_pretax: preTax,
              price_store_id: pricedBy,
              promo,
              // Breadcrumb for support: this line's price is no longer the one
              // the customer first saw, and this is when it moved.
              repriced_at: new Date().toISOString(),
            } as unknown as Record<string, unknown>,
          },
        },
      });

      repriced.push({
        item_id: item.id,
        title: item.title ?? null,
        from: current,
        to: unit_price,
      });
    }

    // Re-price plain variant lines and recompute totals/taxes. Configured lines
    // carry a custom price, which this workflow leaves alone by design — so it
    // cannot undo the quotes above.
    await refreshCartItemsWorkflow(req.scope).run({
      input: { cart_id, force_refresh: true },
    });
  }
  } catch (error) {
    degraded = true;
    const logger = req.scope.resolve<Logger>(ContainerRegistrationKeys.LOGGER);
    logger.warn(`[revalidate] cart ${cart_id} reprice skipped: ${(error as Error).message}`);
  }

  const { data: updated } = await query.graph({
    entity: "cart",
    fields: ["id", "total", "item_total", "currency_code", "items.*"],
    filters: { id: cart_id },
  });

  res.json({
    cart: updated?.[0] ?? null,
    repriced,
    stale,
    locked,
    degraded,
  });
}
