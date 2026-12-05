// Diccionario del panel (/admin), el POS y el portal de vendedores.
//
// Por qué existe: translations.js solo trae lo que ve un cliente de la tienda.
// El texto del panel pesa ~600 KB y lo usa una persona entre mil, así que va en
// un trozo aparte. Importar este módulo (import "../i18n/adminDict.js") mezcla
// esas claves en T al evaluarse, ANTES de que se pinte nada del panel: lo hacen
// AdminPage.jsx y SellerDashboard.jsx, que ya son rutas perezosas.
// t() lee T en cada llamada, así que no hace falta nada más.
import { T } from "./translations.js";
import ADMIN_BASE from "./admin-base.js";
import { ADMIN_PARTS } from "./parts/admin.js";

// Mismo orden que antes: primero el cuerpo base y luego las partes (las partes
// ganan si repiten una clave).
for (const part of [ADMIN_BASE, ...ADMIN_PARTS]) {
  Object.assign(T.es, part.es);
  Object.assign(T.en, part.en);
}
