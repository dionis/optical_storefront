import { model } from "@medusajs/framework/utils";

/** F20 · "the server was alive" every 5 minutes (job site-heartbeat), with the deployed commit. Gaps > 12 min = down. */
export const SiteHeartbeat = model.define("site_heartbeat", {
  id: model.id({ prefix: "shb" }).primaryKey(),
  at: model.dateTime(),
  commit: model.text().nullable(),
});
