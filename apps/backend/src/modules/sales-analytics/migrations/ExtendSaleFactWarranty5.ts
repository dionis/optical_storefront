import { Migration } from "@mikro-orm/migrations";

/**
 * F25: la línea puede llevar dos garantías (montura y antirreflejo) y solo una declarada como gravable. `warranty_untaxed_cents`
 * = lo de `warranty_cents` que no lleva impuesto cuando la otra parte sí (0 en todo lo demás y en todas las ventas anteriores),
 * para que las ventas gravables no cuenten la que no lo es (lib/frame-warranty.ts taxableNetCents). Solo aditiva e idempotente.
 */
export class ExtendSaleFactWarranty5 extends Migration {
  async up(): Promise<void> {
    this.addSql(`ALTER TABLE sale_fact ADD COLUMN IF NOT EXISTS warranty_untaxed_cents INTEGER NOT NULL DEFAULT 0;`);
  }

  async down(): Promise<void> {
    this.addSql(`ALTER TABLE sale_fact DROP COLUMN IF EXISTS warranty_untaxed_cents;`);
  }
}
