import { Migration } from "@mikro-orm/migrations";

/**
 * F25: ajuste de la tienda `pos_setting.own_frame_notice` = { text } — aviso de montura del cliente (lib/own-frame-notice.ts;
 * NULL = el texto por defecto). Con el nombre ordenado después de CreatePos2, que crea pos_setting
 * (tests/migration-order.test.ts). Solo aditiva e idempotente.
 */
export class CreatePos2WarrantyNotice extends Migration {
  async up(): Promise<void> {
    this.addSql(`ALTER TABLE pos_setting ADD COLUMN IF NOT EXISTS own_frame_notice JSONB;`);
  }

  async down(): Promise<void> {
    this.addSql(`ALTER TABLE pos_setting DROP COLUMN IF EXISTS own_frame_notice;`);
  }
}
