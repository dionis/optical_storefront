import { Migration } from "@mikro-orm/migrations";

/**
 * F20 · weekly report: the measurement tables. ADDITIVE ONLY: creates six new tables and replaces the
 * operation log's skip list (a function) with the same list plus the tables below.
 *
 * Why the skip list: the operation log tags every write with the caller's IP (lib/operation-log-context.ts).
 * A telemetry insert would copy the visitor's IP into `operation_log` — exactly what F20 promises never to store —
 * and a table of millions of rows has no business in a row-level log. `site_*` and `weekly_report` are skipped;
 * `weekly_report_setting` (who gets the mail) stays logged.
 *
 * Retention: site_event 400 days (job site-telemetry-maintain); site_heartbeat 60 days; site_day_salt one day.
 */
export class CreateSiteTelemetry1 extends Migration {
  async up(): Promise<void> {
    this.addSql(`
      CREATE TABLE IF NOT EXISTS site_event (
        id          TEXT PRIMARY KEY,
        site        TEXT NOT NULL,
        type        TEXT NOT NULL,
        path        TEXT,
        ref_host    TEXT,
        source      TEXT NOT NULL DEFAULT 'direct',
        device      TEXT NOT NULL DEFAULT 'desktop',
        lang        TEXT,
        visitor     TEXT NOT NULL,
        meta        JSONB,
        day         TEXT NOT NULL,
        created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        deleted_at  TIMESTAMPTZ
      );
    `);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_site_event_site_day" ON "site_event" ("site", "day");`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_site_event_site_type_day" ON "site_event" ("site", "type", "day");`);
    this.addSql(`
      CREATE TABLE IF NOT EXISTS site_day_salt (
        id          TEXT PRIMARY KEY,
        day         TEXT NOT NULL,
        salt        TEXT NOT NULL,
        created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        deleted_at  TIMESTAMPTZ
      );
    `);
    this.addSql(`CREATE UNIQUE INDEX IF NOT EXISTS "IDX_site_day_salt_day" ON "site_day_salt" ("day");`);
    this.addSql(`
      CREATE TABLE IF NOT EXISTS site_heartbeat (
        id          TEXT PRIMARY KEY,
        at          TIMESTAMPTZ NOT NULL,
        commit      TEXT,
        created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        deleted_at  TIMESTAMPTZ
      );
    `);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_site_heartbeat_at" ON "site_heartbeat" ("at");`);
    this.addSql(`
      CREATE TABLE IF NOT EXISTS site_counter_day (
        id          TEXT PRIMARY KEY,
        day         TEXT NOT NULL,
        key         TEXT NOT NULL,
        count       INTEGER NOT NULL DEFAULT 0,
        created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        deleted_at  TIMESTAMPTZ
      );
    `);
    this.addSql(`CREATE UNIQUE INDEX IF NOT EXISTS "IDX_site_counter_day_key" ON "site_counter_day" ("day", "key");`);
    this.addSql(`
      CREATE TABLE IF NOT EXISTS weekly_report (
        id            TEXT PRIMARY KEY,
        week_start    TEXT NOT NULL,
        generated_at  TIMESTAMPTZ NOT NULL,
        data          JSONB NOT NULL,
        sent_at       TIMESTAMPTZ,
        sent_to       JSONB,
        status        TEXT NOT NULL DEFAULT 'generated' CHECK (status IN ('generated', 'sent', 'failed', 'skipped')),
        error         TEXT,
        attempts      INTEGER NOT NULL DEFAULT 0,
        created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        deleted_at    TIMESTAMPTZ
      );
    `);
    this.addSql(`CREATE UNIQUE INDEX IF NOT EXISTS "IDX_weekly_report_week" ON "weekly_report" ("week_start");`);
    this.addSql(`
      CREATE TABLE IF NOT EXISTS weekly_report_setting (
        id          TEXT PRIMARY KEY,
        enabled     BOOLEAN NOT NULL DEFAULT FALSE,
        recipients  JSONB NOT NULL DEFAULT '[]'::jsonb,
        send_dow    INTEGER NOT NULL DEFAULT 1,
        send_hour   INTEGER NOT NULL DEFAULT 7,
        updated_by  TEXT,
        created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        deleted_at  TIMESTAMPTZ
      );
    `);

    // Keep the visitors' IP (carried by the operation log's write tag) out of the operation log.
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
              'notification', 'ai_usage_event', 'order_summary', 'referral_visit',
              'site_event', 'site_day_salt', 'site_heartbeat', 'site_counter_day', 'weekly_report'
            ]::text[]
          $f$;
        END IF;
      END
      $$;
    `);
    // If the hourly job attached triggers before this ran, take them off these tables.
    for (const t of ["site_event", "site_day_salt", "site_heartbeat", "site_counter_day", "weekly_report"]) {
      this.addSql(`DROP TRIGGER IF EXISTS oplog_row ON ${t};`);
      this.addSql(`DROP TRIGGER IF EXISTS oplog_truncate ON ${t};`);
    }
  }

  async down(): Promise<void> {
    this.addSql(`DROP TABLE IF EXISTS weekly_report_setting;`);
    this.addSql(`DROP TABLE IF EXISTS weekly_report;`);
    this.addSql(`DROP TABLE IF EXISTS site_counter_day;`);
    this.addSql(`DROP TABLE IF EXISTS site_heartbeat;`);
    this.addSql(`DROP TABLE IF EXISTS site_day_salt;`);
    this.addSql(`DROP TABLE IF EXISTS site_event;`);
  }
}
