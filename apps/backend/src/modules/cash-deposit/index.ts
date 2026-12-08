import CashDepositModuleService from "./service";
import { Module } from "@medusajs/framework/utils";

// Module names must be camelCase — a dash here breaks resolution at runtime.
export const CASH_DEPOSIT_MODULE = "cashDeposit";

export default Module(CASH_DEPOSIT_MODULE, {
  service: CashDepositModuleService,
});
