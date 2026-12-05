import { model } from "@medusajs/framework/utils";

/**
 * A request the shopper left while the shop's server was unreachable (contract
 * T14: /home/claude/store/CONTRATO-T14-pedido-sin-conexion.md). It is a REQUEST
 * to be contacted, never an order and never a sale: nothing here charges or
 * reserves anything, and nothing converts it automatically. Staff call the
 * customer and sell through the normal till / checkout.
 *
 * `request_id` is the id the browser generated (uuid v4). It is UNIQUE (index
 * IDX_offline_request_request_id, created by the migration) so a retried
 * request cannot be stored twice, even when two retries race.
 *
 * `items` is the validated list as it arrived. Each item may carry
 * `lens_selection`, which can include the prescription: HEALTH DATA. It is never
 * written to a log and the admin list never returns it (lib/offline-request.ts).
 *
 * Never deleted: a request ends as `converted` or `discarded`, it does not go away.
 */
export const OfflineRequest = model.define("offline_request", {
  id: model.id({ prefix: "ofr" }).primaryKey(),
  request_id: model.text(),
  /** new | contacted | converted | discarded */
  status: model.enum(["new", "contacted", "converted", "discarded"]).default("new"),
  name: model.text(),
  phone: model.text(),
  email: model.text().nullable(),
  locale: model.text(),
  items: model.json(),
  /** What the shopper saw as the total (last live price cached by the browser); informational only. */
  shown_total: model.float().nullable(),
  note: model.text(),
  /** The browser's own timestamp of when the request was made. */
  client_created_at: model.dateTime(),
  handled_by: model.text().nullable(),
  handled_at: model.dateTime().nullable(),
});
