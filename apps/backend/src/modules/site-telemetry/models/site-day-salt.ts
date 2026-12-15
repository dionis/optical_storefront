import { model } from "@medusajs/framework/utils";

/** F20 · the salt of one day's visitor fingerprints. Created at the day's first event, deleted when the day is over. */
export const SiteDaySalt = model.define("site_day_salt", {
  id: model.id({ prefix: "ssl" }).primaryKey(),
  day: model.text(),
  salt: model.text(),
});
