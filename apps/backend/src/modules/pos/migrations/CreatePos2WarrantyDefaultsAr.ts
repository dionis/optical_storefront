import { Migration } from "@mikro-orm/migrations";

/**
 * F28 · «Garantía de antirreflejo» sembrada en el catálogo (dueño, 29-dic-2026: cuando la óptica pone el espejuelo, el ticket
 * lleva la garantía del marco y la del antirreflejo): incluida (sin costo), 12 meses, lentes con antirreflejo, todas las tiendas.
 * El dueño cambia nombre, meses y texto, la oculta o la borra en Productos y precios → Garantías. Id fijo: repetir la migración
 * no duplica ni resucita una borrada. Con el nombre ordenado después de CreatePos2WarrantyCatalog (la tabla que llena).
 * Solo aditiva e idempotente.
 */
const AR_ES = "Garantía de {months} meses sobre el antirreflejo por defectos del tratamiento (desprendimiento o cuarteado), vigente hasta el {expires}. No cubre rayones, golpes ni mal uso.";
const AR_EN = "{months}-month warranty on the anti-reflective coating against coating defects (peeling or crazing), valid until {expires}. Scratches, knocks and misuse are not covered.";

export class CreatePos2WarrantyDefaultsAr extends Migration {
  async up(): Promise<void> {
    this.addSql(`INSERT INTO pos_warranty (id, name, applies_to, price_cents, months, taxable, text, is_active, included, establishment_ids, sort_order)
      VALUES ('poswar_ar_included',
        jsonb_build_object('es', 'Garantía de antirreflejo', 'en', 'Anti-reflective warranty'),
        'ar', 0, 12, FALSE,
        jsonb_build_object('es', '${AR_ES}', 'en', '${AR_EN}'),
        TRUE, TRUE, NULL, 2)
      ON CONFLICT (id) DO NOTHING;`);
  }

  async down(): Promise<void> {
    // Additive only: the owner's catalog is never undone.
  }
}
