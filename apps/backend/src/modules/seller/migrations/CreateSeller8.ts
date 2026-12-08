import { Migration } from "@mikro-orm/migrations";

/**
 * F19 · Automatic affiliate payouts with Stripe Connect (additive only):
 *   - `seller.payout_pref`: how the affiliate chose to be paid ({ schedule, day?, weekday?, threshold_cents? });
 *   - `referral_payout`: attempts, cycle, trigger, failed_at, bank_failed_at, orders_snapshot (the purchases a payout covers);
 *     one live payout per (seller, cycle) — the idempotency key already has its unique index since CreateSeller6;
 *   - `affiliate_setting`: the owner's switch and limits (everything off / conservative by default);
 *   - `affiliate_payout_event`: what Stripe told us (one row per Stripe event id: protects against repeated webhooks).
 * Nothing is dropped or rewritten; existing rows keep working exactly as before.
 */
export class CreateSeller8 extends Migration {
  async up(): Promise<void> {
    this.addSql(`ALTER TABLE seller ADD COLUMN IF NOT EXISTS payout_pref JSONB;`);

    this.addSql(`ALTER TABLE referral_payout ADD COLUMN IF NOT EXISTS attempts INTEGER NOT NULL DEFAULT 0;`);
    this.addSql(`ALTER TABLE referral_payout ADD COLUMN IF NOT EXISTS cycle TEXT;`);
    this.addSql(`ALTER TABLE referral_payout ADD COLUMN IF NOT EXISTS "trigger" TEXT;`);
    this.addSql(`ALTER TABLE referral_payout ADD COLUMN IF NOT EXISTS failed_at TIMESTAMPTZ;`);
    this.addSql(`ALTER TABLE referral_payout ADD COLUMN IF NOT EXISTS bank_failed_at TIMESTAMPTZ;`);
    this.addSql(`ALTER TABLE referral_payout ADD COLUMN IF NOT EXISTS orders_snapshot JSONB;`);
    // Two runs can never create two live payouts for the same seller and cycle (a voided one frees the cycle).
    this.addSql(
      `CREATE UNIQUE INDEX IF NOT EXISTS "IDX_referral_payout_cycle" ON "referral_payout" ("seller_id", "cycle") WHERE cycle IS NOT NULL AND deleted_at IS NULL AND status <> 'voided';`
    );
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_referral_payout_status" ON "referral_payout" ("status", "provider") WHERE deleted_at IS NULL;`);

    this.addSql(`ALTER TABLE affiliate_setting ADD COLUMN IF NOT EXISTS auto_payouts_enabled BOOLEAN NOT NULL DEFAULT FALSE;`);
    this.addSql(`ALTER TABLE affiliate_setting ADD COLUMN IF NOT EXISTS payout_hold_days INTEGER NOT NULL DEFAULT 30;`);
    this.addSql(`ALTER TABLE affiliate_setting ADD COLUMN IF NOT EXISTS payout_min_cents INTEGER NOT NULL DEFAULT 2500;`);
    this.addSql(`ALTER TABLE affiliate_setting ADD COLUMN IF NOT EXISTS max_per_payout_cents INTEGER NOT NULL DEFAULT 50000;`);
    this.addSql(`ALTER TABLE affiliate_setting ADD COLUMN IF NOT EXISTS max_per_day_cents INTEGER NOT NULL DEFAULT 200000;`);
    this.addSql(`ALTER TABLE affiliate_setting ADD COLUMN IF NOT EXISTS payout_notify_emails TEXT;`);

    this.addSql(`
      CREATE TABLE IF NOT EXISTS affiliate_payout_event (
        id               TEXT PRIMARY KEY,
        payout_id        TEXT,
        seller_id        TEXT,
        type             TEXT NOT NULL,
        stripe_event_id  TEXT NOT NULL,
        payload_min      JSONB,
        created_at       TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at       TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        deleted_at       TIMESTAMPTZ
      );
    `);
    this.addSql(`CREATE UNIQUE INDEX IF NOT EXISTS "IDX_affiliate_payout_event_stripe" ON "affiliate_payout_event" ("stripe_event_id");`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_affiliate_payout_event_seller" ON "affiliate_payout_event" ("seller_id", "created_at" DESC) WHERE deleted_at IS NULL;`);
    this.addSql(`
      DO $$
      BEGIN
        IF to_regprocedure('oplog_attach_all()') IS NOT NULL THEN
          PERFORM oplog_attach_all();
        END IF;
      END
      $$;
    `);
  }

  async down(): Promise<void> {
    // Only what this migration created.
    this.addSql(`DROP TABLE IF EXISTS affiliate_payout_event;`);
    for (const c of ["payout_notify_emails", "max_per_day_cents", "max_per_payout_cents", "payout_min_cents", "payout_hold_days", "auto_payouts_enabled"]) {
      this.addSql(`ALTER TABLE affiliate_setting DROP COLUMN IF EXISTS ${c};`);
    }
    this.addSql(`DROP INDEX IF EXISTS "IDX_referral_payout_status";`);
    this.addSql(`DROP INDEX IF EXISTS "IDX_referral_payout_cycle";`);
    for (const c of ["orders_snapshot", "bank_failed_at", "failed_at", "\"trigger\"", "cycle", "attempts"]) {
      this.addSql(`ALTER TABLE referral_payout DROP COLUMN IF EXISTS ${c};`);
    }
    this.addSql(`ALTER TABLE seller DROP COLUMN IF EXISTS payout_pref;`);
  }
}
