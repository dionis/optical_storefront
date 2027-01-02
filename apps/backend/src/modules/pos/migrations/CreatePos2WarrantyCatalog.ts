import { Migration } from "@mikro-orm/migrations";

/**
 * F26 «Catálogo de garantías»:
 *  - tabla `pos_warranty` (lib/frame-warranty.ts);
 *  - `pos_sale.warranty_offered`: si al vender había alguna garantía que ofrecer (NULL en las ventas anteriores);
 *  - siembra de «Garantía de montura» desde el ajuste de F24 `pos_setting.frame_warranty` (lo que falte o esté fuera de
 *    rango toma el valor por defecto de F24: activa, $30, 12 meses, sin impuesto, todas las tiendas, texto de F24; un texto
 *    de más de 240 caracteres no cabe en el ticket y se sustituye por el de F24; sin precio queda oculta). Id fijo: repetir
 *    la migración no duplica ni resucita una borrada.
 * Con el nombre ordenado después de CreatePos2FrameWarranty (la columna que lee) — tests/migration-order.test.ts.
 *  - siembra de «Garantía del fabricante»: incluida (sin costo), 6 meses, monturas del catálogo, todas las tiendas.
 * Solo aditiva e idempotente. La columna `frame_warranty` se queda como está.
 */
const TEXT_ES =
  "Garantía de {months} meses sobre la montura, pagada ({price}). Vigente hasta el {expires}. Incluye mantenimiento y cambio según las condiciones de la tienda; no cubre pérdida ni daño intencional.";
const TEXT_EN =
  "{months}-month frame warranty, paid ({price}). Valid until {expires}. Includes maintenance and replacement under the store''s terms; loss and intentional damage are not covered.";

const MAKER_ES = "Garantía del fabricante de {months} meses sobre la montura por defectos de fabricación, vigente hasta el {expires}. No cubre golpes, rayones ni mal uso.";
const MAKER_EN = "{months}-month manufacturer warranty on the frame against manufacturing defects, valid until {expires}. Knocks, scratches and misuse are not covered.";

const text = (lang: "es" | "en", fallback: string) =>
  `CASE WHEN char_length(btrim(s.w #>> '{text,${lang}}')) > 0 AND char_length(s.w #>> '{text,${lang}}') <= 240 THEN s.w #>> '{text,${lang}}' ELSE '${fallback}' END`;
/** An integer of the stored JSON inside [min, max], else the default. */
const int = (key: string, min: number, max: number, fallback: number) =>
  `CASE WHEN s.w ->> '${key}' ~ '^[0-9]{1,6}$' THEN CASE WHEN (s.w ->> '${key}')::int BETWEEN ${min} AND ${max} THEN (s.w ->> '${key}')::int ELSE ${fallback} END ELSE ${fallback} END`;

export class CreatePos2WarrantyCatalog extends Migration {
  async up(): Promise<void> {
    this.addSql(`CREATE TABLE IF NOT EXISTS pos_warranty (
      id TEXT PRIMARY KEY,
      name JSONB NOT NULL,
      applies_to TEXT NOT NULL,
      price_cents INTEGER NOT NULL DEFAULT 0,
      months INTEGER NOT NULL DEFAULT 12,
      taxable BOOLEAN NOT NULL DEFAULT FALSE,
      text JSONB NOT NULL,
      is_active BOOLEAN NOT NULL DEFAULT TRUE,
      included BOOLEAN NOT NULL DEFAULT FALSE,
      establishment_ids JSONB NULL,
      sort_order INTEGER NOT NULL DEFAULT 0,
      created_by TEXT NULL,
      updated_by TEXT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
      deleted_at TIMESTAMPTZ NULL
    );`);
    this.addSql(`ALTER TABLE pos_sale ADD COLUMN IF NOT EXISTS warranty_offered BOOLEAN NULL;`);
    this.addSql(`INSERT INTO pos_warranty (id, name, applies_to, price_cents, months, taxable, text, is_active, establishment_ids, sort_order)
      SELECT 'poswar_f24_frame',
        jsonb_build_object('es', 'Garantía de montura', 'en', 'Frame warranty'),
        'frame',
        ${int("price_cents", 0, 100000, 3000)},
        ${int("months", 1, 60, 12)},
        COALESCE(s.w ->> 'taxable' = 'true', FALSE),
        jsonb_build_object('es', ${text("es", TEXT_ES)}, 'en', ${text("en", TEXT_EN)}),
        COALESCE(s.w ->> 'enabled' <> 'false', TRUE) AND ${int("price_cents", 0, 100000, 3000)} > 0,
        NULL,
        0
      FROM (SELECT (SELECT frame_warranty FROM pos_setting WHERE id = 'default' AND deleted_at IS NULL) AS w) AS s
      ON CONFLICT (id) DO NOTHING;`);
    this.addSql(`INSERT INTO pos_warranty (id, name, applies_to, price_cents, months, taxable, text, is_active, included, establishment_ids, sort_order)
      VALUES ('poswar_maker_frame',
        jsonb_build_object('es', 'Garantía del fabricante', 'en', 'Manufacturer warranty'),
        'catalog_frame', 0, 6, FALSE,
        jsonb_build_object('es', '${MAKER_ES}', 'en', '${MAKER_EN}'),
        TRUE, TRUE, NULL, 1)
      ON CONFLICT (id) DO NOTHING;`);
  }

  async down(): Promise<void> {
    this.addSql(`ALTER TABLE pos_sale DROP COLUMN IF EXISTS warranty_offered;`);
    this.addSql(`DROP TABLE IF EXISTS pos_warranty;`);
  }
}
