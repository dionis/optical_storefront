# Comercial (F7) — Productos y precios · Promociones · Vendedores · Referidos · Punto de venta

Código en `apps/capri-storefront/src/admin/`. Textos nuevos: `i18n/parts/comercial-f7.js` (es y en, mismas claves). Nada de servidor, datos ni migraciones se tocó.

## 1. Cómo se fijan precios y costos (Productos y precios, `products`)
- **Precio** = lo que paga el paciente en esa tienda. **Costo** = lo que cuesta el artículo (proveedor o laboratorio); con él se calcula la ganancia.
- **Maestro vs. variación de la tienda.** El maestro vale para todas las tiendas; una tienda puede tener su variación y, si no la tiene, hereda. La etiqueta bajo el título dice cuál se edita (`Maestro · todas las tiendas` o `Variación de Op2 · …`) y sale del selector de tienda de la barra. En la matriz, cada precio lleva una píldora de origen: EXACTO (fijado a mano) · MARCA · REGLA · BANDA · MAESTRO.
- **Sub-vistas** (`?sub=`): Monturas, Estuches, Lentes, Tratamientos (la matriz, `pricing/PriceMatrix.jsx`) y «Reglas y comisiones» (`pricing/RulesView.jsx`). Cada una es un trozo de carga diferida; los diálogos de alta/edición/importación de la matriz también.
- **«Se cobra»** (Reglas y comisiones, con una tienda elegida): decide si un costo por venta se carga en esa tienda. La fila **«Costo de la montura»**: apagada, la montura deja de ser costo de esa tienda.
- **Antirreflejo y fotocromático:** su costo sale de la pestaña Tratamientos; la regla de costo por venta con ese nombre es solo respaldo.
- **Comisiones:** comisión por defecto (con ella nace cada vendedor y se paga a quien vende sin % propio) y % por vendedor; se guardan al salir de la casilla.

| Pantalla | Lee | Escribe |
|---|---|---|
| Matriz (Monturas/Estuches/Lentes/Tratamientos) | `GET /admin/pricing/matrix`, `/admin/catalog/brands`, `/admin/store-assortment/*` | `POST /admin/pricing/matrix/cell` (precio, costo, descuento por celda), `/matrix/toggle`, `/matrix/import`, altas de marca/montura/tratamiento (`/admin/catalog/*`, `/admin/pricing/treatments`) |
| Reglas y comisiones | `GET /admin/pricing/overview?store=`, `GET /admin/finance/rules?store=` | `POST /admin/pricing/costs/toggle`, `/admin/pricing/commissions`, `/admin/pricing/frames/rule`, `/admin/pricing/frames/band`, `/admin/pricing/taxes`, `POST /admin/store-costs`, `PUT /admin/costing/rules`, `POST /admin/finance/rules/import` |
| Promociones | `GET /admin/store-promotions`, `GET /admin/establishments` | `POST /admin/store-promotions[/:id]`, `DELETE /admin/store-promotions/:id` |
| Vendedores | `GET /admin/sellers`, `/admin/sellers/stats`, `/admin/establishments`, `/admin/pos/terminals` | `POST /admin/sellers`, `PATCH/DELETE /admin/sellers/:id`, `POST /admin/sellers/:id/rotate-link` |
| Referidos / Promotores | `GET /admin/referrals`, `/admin/referrals/stats`, `/admin/referrals/:id/activity` | `POST/PATCH/DELETE /admin/referrals[/:id]`, rotate-link, liquidaciones (`/payouts`, `/void`) |
| Punto de venta (config.) | `GET /admin/pos/context`, `/admin/pos/payment-methods`, `/admin/pos/settings`, `/admin/pos/insurance-claims` | `PATCH/POST /admin/pos/terminals`, `/admin/pos/payment-methods`, `POST /admin/pos/settings`, estado de cada reclamo |

## 2. Qué cambió
- **Productos y precios:** `PageHeader` + `Tabs` + ayuda corta plegable («Cómo se leen los precios y los costos»: precio, costo, maestro, «Se cobra», AR/fotocromático, costo de la montura) + etiqueta de alcance. Carga diferida por sub-vista. Matriz: píldoras de origen de 8,5 a 10 px, leyenda de 11 a 12 px, anillo de foco visible y «guardando» con indicador (las cabeceras fijas, cifras tabulares alineadas a la derecha, ✓ al guardar y el motivo del error junto a la casilla ya existían). **Ninguna lógica de edición ni de guardado cambió.**
- **Promociones:** `PageHeader`, formulario con `FormRow` (etiquetas visibles, ayuda del tipo bajo el campo), **vista previa del efecto** (usa la misma `promoEffect` de la lista, la caja y el recibo), estado y vigencia con `Badge`. La explicación «promoción ≠ descuento» queda plegada.
- **Vendedores:** tarjeta compacta (contacto, etiquetas de tienda/comisión, cifras del período); enlaces y las 8 redes plegados en «Enlaces y redes»; «Editar» visible y el resto en «⋯» (`ui/ActionMenu.jsx`). Tarjeta ~40 % más baja (4 vendedores: 2 189 → 1 328 px a 1440; 5 516 → 3 369 a 390).
- **Referidos:** misma tarjeta; el detalle pasó del modal propio al `Drawer` (foco atrapado, Esc, pantalla completa en móvil).
- **Punto de venta:** `PageHeader`, un `Section` por bloque, `FormRow` con etiqueta visible (antes «%» y «$» solo como marcador), «Desactivar punto» y «Enviada/Rechazada» en «⋯».
- **Nuevo componente:** `ui/ActionMenu.jsx` (menú «⋯», teclado completo). También `harness/panel-mock/f7-*.mjs` (pruebas).

## 3. Pruebas de «no cambió nada»
`harness/panel-mock/f7-guion.mjs` ejecuta en la app real (con el simulador de precios de `harness/matrix-mock.js` + `finance.jsx`, vía `f7-puente.mjs`) el guion: precio de DC401 en Op2, costo de DC401, costo del fotocromático Grey, precio de un lente en Op1, «Se cobra» de una regla (apagar y encender), «Costo de la montura» (apagar y encender) y comisión de una vendedora. `f7-comparar.mjs` compara antes/después: **9 escrituras idénticas byte a byte**. `f7-cifras.mjs cmp` compara todas las cifras visibles. `f7-capturas.mjs` hace las capturas (`capturas-f7/antes`, `capturas-f7/despues`, `capturas-f7/tabs`).
