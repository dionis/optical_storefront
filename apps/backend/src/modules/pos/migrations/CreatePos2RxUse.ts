import { Migration } from "@mikro-orm/migrations";

/**
 * F17 «Para qué se hacen los lentes»: el ajuste de la tienda, `pos_setting.rx_use` = { enabled, default }
 * (lib/rx-use.ts). NULL = los valores por defecto: activo y «toda la receta». Con el nombre ordenado después de
 * CreatePos2, que crea pos_setting (tests/migration-order.test.ts). Solo aditiva e idempotente.
 */
export class CreatePos2RxUse extends Migration {
  async up(): Promise<void> {
    this.addSql(`ALTER TABLE pos_setting ADD COLUMN IF NOT EXISTS rx_use JSONB;`);
  }

  async down(): Promise<void> {
    this.addSql(`ALTER TABLE pos_setting DROP COLUMN IF EXISTS rx_use;`);
  }
}
