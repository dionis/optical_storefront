import { model } from "@medusajs/framework/utils";

/**
 * A bank DEPOSIT of the cash a closed register counted (FC-6, panel batch F5;
 * lib/cash-deposit.ts). One row per deposit slip: a session may have several
 * (the cash goes to the bank in two trips) and the sum of the active ones may
 * never exceed what the session counted.
 *
 * It is a record, not a movement: nothing here touches `cash_movement` or the
 * session's expected / counted / difference, so the register's figures do not
 * change. The owner reads "counted vs deposited" from it.
 *
 * `bank` is free text; `account_last4` holds AT MOST the last four digits of the
 * account (never the whole number). `deposited_on` is the store's own calendar
 * day, "YYYY-MM-DD".
 *
 * Never deleted and never edited into silence: a wrong deposit is VOIDED with a
 * reason (status `void`), and the figures simply stop counting it.
 */
export const CashDeposit = model.define("cash_deposit", {
  id: model.id({ prefix: "cdep" }).primaryKey(),
  cash_session_id: model.text(),
  establishment_id: model.text(),
  deposited_on: model.text(),
  amount_cents: model.number(),
  bank: model.text(),
  account_last4: model.text().nullable(),
  reference: model.text().nullable(),
  note: model.text().nullable(),
  /** active | void */
  status: model.enum(["active", "void"]).default("active"),
  created_by: model.text().nullable(),
  updated_by: model.text().nullable(),
  void_reason: model.text().nullable(),
  voided_by: model.text().nullable(),
  voided_at: model.dateTime().nullable(),
});
