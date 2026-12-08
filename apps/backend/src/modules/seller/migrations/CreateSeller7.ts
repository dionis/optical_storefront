import { Migration } from "@mikro-orm/migrations";

/**
 * F18 · Affiliates (additive only):
 *   - `seller`: status, password hash + recovery token + lockout, customer discount, application dates and note;
 *   - one unique login per email among live promoters that have a password;
 *   - `affiliate_setting`: the owner's program settings (one row, id "default").
 * Existing rows stay `approved` and keep working exactly as before.
 */
export class CreateSeller7 extends Migration {
  async up(): Promise<void> {
    this.addSql(`ALTER TABLE seller ADD COLUMN IF NOT EXISTS status TEXT NOT NULL DEFAULT 'approved';`);
    this.addSql(`ALTER TABLE seller ADD COLUMN IF NOT EXISTS password_hash TEXT;`);
    this.addSql(`ALTER TABLE seller ADD COLUMN IF NOT EXISTS password_set_at TIMESTAMPTZ;`);
    this.addSql(`ALTER TABLE seller ADD COLUMN IF NOT EXISTS reset_token_hash TEXT;`);
    this.addSql(`ALTER TABLE seller ADD COLUMN IF NOT EXISTS reset_expires_at TIMESTAMPTZ;`);
    this.addSql(`ALTER TABLE seller ADD COLUMN IF NOT EXISTS login_failures INTEGER NOT NULL DEFAULT 0;`);
    this.addSql(`ALTER TABLE seller ADD COLUMN IF NOT EXISTS locked_until TIMESTAMPTZ;`);
    this.addSql(`ALTER TABLE seller ADD COLUMN IF NOT EXISTS customer_discount_pct DOUBLE PRECISION NOT NULL DEFAULT 0;`);
    this.addSql(`ALTER TABLE seller ADD COLUMN IF NOT EXISTS applied_at TIMESTAMPTZ;`);
    this.addSql(`ALTER TABLE seller ADD COLUMN IF NOT EXISTS approved_at TIMESTAMPTZ;`);
    this.addSql(`ALTER TABLE seller ADD COLUMN IF NOT EXISTS signup_note TEXT;`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_seller_status" ON "seller" ("status") WHERE deleted_at IS NULL;`);
    // Two accounts with one email could not both log in: the second cannot get a password.
    this.addSql(
      `CREATE UNIQUE INDEX IF NOT EXISTS "IDX_seller_promoter_login_email" ON "seller" (lower(email)) WHERE deleted_at IS NULL AND kind = 'promoter' AND password_hash IS NOT NULL AND email IS NOT NULL;`
    );

    this.addSql(`
      CREATE TABLE IF NOT EXISTS affiliate_setting (
        id                     TEXT PRIMARY KEY,
        signup_enabled         BOOLEAN NOT NULL DEFAULT TRUE,
        auto_approve           BOOLEAN NOT NULL DEFAULT FALSE,
        default_commission_pct DOUBLE PRECISION NOT NULL DEFAULT 10,
        default_discount_pct   DOUBLE PRECISION NOT NULL DEFAULT 0,
        discount_enabled       BOOLEAN NOT NULL DEFAULT FALSE,
        updated_by             TEXT,
        created_at             TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at             TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        deleted_at             TIMESTAMPTZ
      );
    `);
  }

  async down(): Promise<void> {
    this.addSql(`DROP TABLE IF EXISTS affiliate_setting;`);
    this.addSql(`DROP INDEX IF EXISTS "IDX_seller_promoter_login_email";`);
    this.addSql(`DROP INDEX IF EXISTS "IDX_seller_status";`);
    for (const c of ["signup_note", "approved_at", "applied_at", "customer_discount_pct", "locked_until", "login_failures", "reset_expires_at", "reset_token_hash", "password_set_at", "password_hash", "status"]) {
      this.addSql(`ALTER TABLE seller DROP COLUMN IF EXISTS ${c};`);
    }
  }
}
