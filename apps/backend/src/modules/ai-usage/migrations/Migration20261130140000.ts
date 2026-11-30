import { Migration } from "@mikro-orm/migrations";

/** Adds optional end-to-end generation duration (ms) to AI usage events. */
export class Migration20261130140000 extends Migration {
  async up(): Promise<void> {
    this.addSql(`ALTER TABLE IF EXISTS ai_usage_event ADD COLUMN IF NOT EXISTS duration_ms INTEGER;`);
  }

  async down(): Promise<void> {
    this.addSql(`ALTER TABLE IF EXISTS ai_usage_event DROP COLUMN IF EXISTS duration_ms;`);
  }
}
