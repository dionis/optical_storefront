import { model } from "@medusajs/framework/utils";

/** F20 · a week's report: the model (`data`) and what happened when it was mailed. One row per week. */
export const WeeklyReport = model.define("weekly_report", {
  id: model.id({ prefix: "wrep" }).primaryKey(),
  week_start: model.text(),
  generated_at: model.dateTime(),
  data: model.json(),
  sent_at: model.dateTime().nullable(),
  sent_to: model.json().nullable(),
  status: model.text().default("generated"),
  error: model.text().nullable(),
  attempts: model.number().default(0),
});
