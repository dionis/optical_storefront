import { MedusaService } from "@medusajs/framework/utils";
import { CashDeposit } from "./models/index";

/** CRUD only — validation, the over-deposit rule and the pending list live in src/lib/cash-deposit.ts. */
export default class CashDepositModuleService extends MedusaService({
  CashDeposit,
}) {}
