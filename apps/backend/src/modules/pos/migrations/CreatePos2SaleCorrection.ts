import { Migration } from "@mikro-orm/migrations";

/** F27 «Corregir montura y lentes»: el historial de correcciones de artículos (modules/pos/models/sale-correction.ts). Solo aditiva e idempotente. */
export class CreatePos2SaleCorrection extends Migration {
  async up(): Promise<void> {
    this.addSql(`CREATE TABLE IF NOT EXISTS pos_sale_correction (
      id TEXT PRIMARY KEY,
      sale_id TEXT NOT NULL,
      order_id TEXT NULL,
      actor_id TEXT NULL,
      reason TEXT NOT NULL,
      note TEXT NULL,
      before JSONB NOT NULL,
      after JSONB NOT NULL,
      before_total_cents INTEGER NOT NULL,
      after_total_cents INTEGER NOT NULL,
      changes JSONB NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
      deleted_at TIMESTAMPTZ NULL
    );`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_pos_sale_correction_sale" ON pos_sale_correction (sale_id, created_at);`);
  }

  async down(): Promise<void> {
    this.addSql(`DROP TABLE IF EXISTS pos_sale_correction;`);
  }
}
