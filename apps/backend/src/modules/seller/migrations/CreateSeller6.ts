import { Migration } from "@mikro-orm/migrations";

/**
 * Online-store referral promoters:
 *   - extends `seller` with `kind`, `photo_url`, `attribution_days`,
 *     `payout_account`, `storefront_origin`, `allow_self_edit`;
 *   - creates `referral_visit` (click/access tracking, deduplicated per session);
 *   - creates `referral_payout` (commission payouts, ready for manual, Stripe Connect
 *     and PayPal Payouts);
 *   - wires operation_log triggers and redaction when the audit module is present.
 */
export class CreateSeller6 extends Migration {
  async up(): Promise<void> {
    this.addSql(`ALTER TABLE seller ADD COLUMN IF NOT EXISTS kind TEXT NOT NULL DEFAULT 'counter';`);
    this.addSql(`ALTER TABLE seller ADD COLUMN IF NOT EXISTS photo_url TEXT;`);
    this.addSql(`ALTER TABLE seller ADD COLUMN IF NOT EXISTS attribution_days INTEGER DEFAULT 30;`);
    this.addSql(`ALTER TABLE seller ADD COLUMN IF NOT EXISTS payout_account JSONB;`);
    this.addSql(`ALTER TABLE seller ADD COLUMN IF NOT EXISTS storefront_origin TEXT;`);
    this.addSql(`ALTER TABLE seller ADD COLUMN IF NOT EXISTS allow_self_edit BOOLEAN NOT NULL DEFAULT TRUE;`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_seller_kind" ON "seller" ("kind") WHERE deleted_at IS NULL;`);

    this.addSql(`
      CREATE TABLE IF NOT EXISTS referral_visit (
        id                 TEXT PRIMARY KEY,
        seller_id          TEXT NOT NULL,
        seller_code        TEXT NOT NULL,
        source             TEXT NOT NULL DEFAULT 'link',
        landing_path       TEXT,
        storefront_origin  TEXT,
        referrer_host      TEXT,
        session_key        TEXT NOT NULL,
        visitor_hash       TEXT NOT NULL,
        converted_order_id TEXT,
        visited_at         TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        created_at         TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at         TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        deleted_at         TIMESTAMPTZ
      );
    `);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_referral_visit_seller_at" ON "referral_visit" ("seller_id", "visited_at" DESC) WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_referral_visit_code_at" ON "referral_visit" ("seller_code", "visited_at" DESC) WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE UNIQUE INDEX IF NOT EXISTS "IDX_referral_visit_session" ON "referral_visit" ("seller_code", "session_key") WHERE deleted_at IS NULL;`);

    this.addSql(`
      CREATE TABLE IF NOT EXISTS referral_payout (
        id                  TEXT PRIMARY KEY,
        seller_id           TEXT NOT NULL,
        amount_cents        INTEGER NOT NULL,
        currency_code       TEXT NOT NULL DEFAULT 'usd',
        method              TEXT NOT NULL,
        provider            TEXT NOT NULL DEFAULT 'manual',
        provider_payout_id  TEXT,
        provider_batch_id   TEXT,
        status              TEXT NOT NULL DEFAULT 'paid',
        failure_reason      TEXT,
        idempotency_key     TEXT,
        account_snapshot    JSONB,
        reference           TEXT,
        period_from         TEXT,
        period_to           TEXT,
        notes               TEXT,
        paid_at             TIMESTAMPTZ,
        created_by_user_id  TEXT,
        created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        deleted_at          TIMESTAMPTZ
      );
    `);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_referral_payout_seller_at" ON "referral_payout" ("seller_id", "paid_at" DESC) WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE UNIQUE INDEX IF NOT EXISTS "IDX_referral_payout_idem" ON "referral_payout" ("idempotency_key") WHERE idempotency_key IS NOT NULL AND deleted_at IS NULL;`);

    // Keep operation_log safe: skip high-volume public clicks, redact payout_account JSON, attach triggers.
    this.addSql(`
      DO $$
      BEGIN
        IF to_regprocedure('oplog_skip_tables()') IS NOT NULL THEN
          CREATE OR REPLACE FUNCTION oplog_skip_tables() RETURNS text[] LANGUAGE sql IMMUTABLE AS $f$
            SELECT ARRAY[
              'operation_log', 'audit_event', 'sale_fact', 'workflow_execution',
              'mikro_orm_migrations', 'script_migrations', 'link_module_migrations',
              'auth_identity', 'provider_identity', 'auth_mfa_factor', 'auth_mfa_recovery_code',
              'auth_password_reset_token', 'auth_verification', 'api_key',
              'cart', 'cart_address', 'cart_line_item', 'cart_line_item_adjustment', 'cart_line_item_tax_line',
              'cart_payment_collection', 'cart_promotion', 'cart_shipping_method', 'cart_shipping_method_adjustment',
              'cart_shipping_method_tax_line', 'payment_session', 'payment_collection', 'payment_collection_payment_providers',
              'notification', 'ai_usage_event', 'order_summary', 'referral_visit'
            ]::text[]
          $f$;
        END IF;

        IF to_regprocedure('oplog_clean(text,jsonb)') IS NOT NULL THEN
          CREATE OR REPLACE FUNCTION oplog_clean(tbl text, j jsonb) RETURNS jsonb LANGUAGE plpgsql IMMUTABLE AS $f$
          DECLARE
            out jsonb := '{}'::jsonb;
            k text;
            v jsonb;
            rx_keep text[] := ARRAY['id','customer_id','kind','rx_number','rx_date','rx_date_approx','source','verified_by_user','previous_prescription_id','worn_source','created_at','updated_at','deleted_at'];
          BEGIN
            IF j IS NULL THEN RETURN NULL; END IF;
            FOR k, v IN SELECT key, value FROM jsonb_each(j) LOOP
              IF k ~* '(password|passwd|secret|token|salt|hash|api_?key|private_?key|cvv|card_?number|recovery|otp|payout_account|account_snapshot)' THEN
                out := out || jsonb_build_object(k, '[redacted]');
              ELSIF tbl = 'prescription' AND NOT (k = ANY (rx_keep)) THEN
                out := out || jsonb_build_object(k, CASE WHEN v = 'null'::jsonb THEN NULL ELSE to_jsonb('[health data]'::text) END);
              ELSIF length(v::text) > 2000 THEN
                out := out || jsonb_build_object(k, jsonb_build_object('_truncated', length(v::text)));
              ELSE
                out := out || jsonb_build_object(k, v);
              END IF;
            END LOOP;
            RETURN out;
          END
          $f$;
        END IF;

        IF to_regprocedure('oplog_attach_all()') IS NOT NULL THEN
          PERFORM oplog_attach_all();
        END IF;
      END
      $$;
    `);
  }

  async down(): Promise<void> {
    this.addSql(`DROP TABLE IF EXISTS referral_payout;`);
    this.addSql(`DROP TABLE IF EXISTS referral_visit;`);
    this.addSql(`DROP INDEX IF EXISTS "IDX_seller_kind";`);
    this.addSql(`ALTER TABLE seller DROP COLUMN IF EXISTS allow_self_edit;`);
    this.addSql(`ALTER TABLE seller DROP COLUMN IF EXISTS storefront_origin;`);
    this.addSql(`ALTER TABLE seller DROP COLUMN IF EXISTS payout_account;`);
    this.addSql(`ALTER TABLE seller DROP COLUMN IF EXISTS attribution_days;`);
    this.addSql(`ALTER TABLE seller DROP COLUMN IF EXISTS photo_url;`);
    this.addSql(`ALTER TABLE seller DROP COLUMN IF EXISTS kind;`);
  }
}
