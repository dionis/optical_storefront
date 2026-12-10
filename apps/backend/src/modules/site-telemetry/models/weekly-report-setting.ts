import { model } from "@medusajs/framework/utils";

/** F20 · the single row of settings of the weekly mail. OFF by default, no recipients. */
export const WeeklyReportSetting = model.define("weekly_report_setting", {
  id: model.id({ prefix: "wrst" }).primaryKey(),
  enabled: model.boolean().default(false),
  recipients: model.json().default([] as never),
  send_dow: model.number().default(1),
  send_hour: model.number().default(7),
  updated_by: model.text().nullable(),
});
