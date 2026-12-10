import { model } from "@medusajs/framework/utils";

/** F20 · cheap per-day counters (`http_5xx`, `rate_limited`, `auth_fail_panel`…). Atomic `ON CONFLICT DO UPDATE`. */
export const SiteCounterDay = model.define("site_counter_day", {
  id: model.id({ prefix: "scd" }).primaryKey(),
  day: model.text(),
  key: model.text(),
  count: model.number().default(0),
});
