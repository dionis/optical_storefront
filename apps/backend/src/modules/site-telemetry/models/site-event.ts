import { model } from "@medusajs/framework/utils";

/**
 * F20 · one anonymous interaction with one of the tenant's sites (`store`, `landing`, `panel`).
 * No IP, no cookie, no personal data: `visitor` is a DAILY fingerprint (see lib/site-telemetry.ts), `meta` a
 * small whitelisted object. Kept 400 days (job site-telemetry-maintain). Never purged with orders.
 */
export const SiteEvent = model.define("site_event", {
  id: model.id({ prefix: "sev" }).primaryKey(),
  site: model.text(),
  type: model.text(),
  path: model.text().nullable(),
  ref_host: model.text().nullable(),
  source: model.text().default("direct"),
  device: model.text().default("desktop"),
  lang: model.text().nullable(),
  visitor: model.text(),
  meta: model.json().nullable(),
  /** The tenant's calendar day (REPORT timezone) the event happened. */
  day: model.text(),
});
