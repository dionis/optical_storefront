import { Migration } from "@mikro-orm/migrations";

/**
 * F17 «Para qué se hacen los lentes» (dueño, 7-dic-2026): con una receta multifocal el cliente puede pedir lentes
 * solo para lejos o solo para cerca; la receta se guarda siempre completa.
 *  - `pos_sale.rx_use`: "full" (default: toda la receta) | "distance" | "near" (lib/rx-use.ts).
 *    NOT NULL con DEFAULT 'full': las ventas que ya existen quedan como «receta completa», que es lo que eran.
 * El ajuste de la tienda (`pos_setting.rx_use`) va en CreatePos2RxUse: esa tabla la crea CreatePos2, que por orden
 * de nombre de archivo corre DESPUÉS de esta (tests/migration-order.test.ts).
 * Solo aditiva e idempotente: nada se borra ni se altera. El `down` quita únicamente lo que esta migración añade.
 */
export class CreatePos12 extends Migration {
  async up(): Promise<void> {
    this.addSql(`ALTER TABLE pos_sale ADD COLUMN IF NOT EXISTS rx_use TEXT NOT NULL DEFAULT 'full';`);
  }

  async down(): Promise<void> {
    this.addSql(`ALTER TABLE pos_sale DROP COLUMN IF EXISTS rx_use;`);
  }
}
