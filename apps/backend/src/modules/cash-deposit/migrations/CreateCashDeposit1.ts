import { Migration } from "@mikro-orm/migrations";

/**
 * Bank deposits of the cash a closed register counted (FC-6, panel batch F5).
 * Additive only: creates ONE new table and its indexes, touches nothing that
 * exists (no column added to cash_session / cash_movement), so the register's
 * figures cannot change. Idempotent.
 *
 * `amount_cents > 0` and the 1–4 digit `account_last4` are also enforced by the
 * database, so a route bug cannot store a full account number. The table joins
 * the operation log right away (docs/OPERATION-LOG.md), like store_promotion.
 */
export class CreateCashDeposit1 extends Migration {
  async up(): Promise<void> {
    this.addSql(`
      CREATE TABLE IF NOT EXISTS cash_deposit (
        id               TEXT PRIMARY KEY,
        cash_session_id  TEXT NOT NULL,
        establishment_id TEXT NOT NULL,
        deposited_on     TEXT NOT NULL CHECK (deposited_on ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'),
        amount_cents     INTEGER NOT NULL CHECK (amount_cents > 0),
        bank             TEXT NOT NULL,
        account_last4    TEXT CHECK (account_last4 IS NULL OR account_last4 ~ '^[0-9]{1,4}$'),
        reference        TEXT,
        note             TEXT,
        status           TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'void')),
        created_by       TEXT,
        updated_by       TEXT,
        void_reason      TEXT,
        voided_by        TEXT,
        voided_at        TIMESTAMPTZ,
        created_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
        updated_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
        deleted_at       TIMESTAMPTZ
      );
    `);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_cash_deposit_session" ON "cash_deposit" ("cash_session_id");`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_cash_deposit_store_day" ON "cash_deposit" ("establishment_id", "deposited_on");`);
    this.addSql(`DO $d$ BEGIN IF to_regprocedure('oplog_attach_all()') IS NOT NULL THEN PERFORM oplog_attach_all(); END IF; END $d$;`);
  }

  async down(): Promise<void> {
    this.addSql(`DROP TABLE IF EXISTS cash_deposit;`);
  }
}
