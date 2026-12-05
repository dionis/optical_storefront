import { Migration } from "@mikro-orm/migrations";

/**
 * Requests left while the shop's server was unreachable (task T14b). Additive
 * only: creates ONE new table and its indexes, touches nothing that exists.
 *
 * The unique index on request_id is what makes the endpoint idempotent under a
 * race (two retries of the same browser id arriving together): the second insert
 * fails and the route answers "duplicate". It is deliberately NOT partial on
 * deleted_at, so a soft-deleted row still blocks a re-insert of the same id.
 */
export class CreateOfflineRequest1 extends Migration {
  async up(): Promise<void> {
    this.addSql(`
      CREATE TABLE IF NOT EXISTS offline_request (
        id                 TEXT PRIMARY KEY,
        request_id         TEXT NOT NULL,
        status             TEXT NOT NULL DEFAULT 'new' CHECK (status IN ('new', 'contacted', 'converted', 'discarded')),
        name               TEXT NOT NULL,
        phone              TEXT NOT NULL,
        email              TEXT,
        locale             TEXT NOT NULL,
        items              JSONB NOT NULL,
        shown_total        NUMERIC,
        note               TEXT NOT NULL DEFAULT '',
        client_created_at  TIMESTAMPTZ NOT NULL,
        handled_by         TEXT,
        handled_at         TIMESTAMPTZ,
        created_at         TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at         TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        deleted_at         TIMESTAMPTZ
      );
    `);
    this.addSql(`CREATE UNIQUE INDEX IF NOT EXISTS "IDX_offline_request_request_id" ON "offline_request" ("request_id");`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_offline_request_status_created" ON "offline_request" ("status", "created_at");`);
  }

  async down(): Promise<void> {
    this.addSql(`DROP TABLE IF EXISTS offline_request;`);
  }
}
