# T19 · Reglas de costo por tienda: auditoría y corrección

Fecha: 5-dic-2026. Servidor `/home/claude/bk/apps/backend`; panel `/home/claude/store/apps/capri-storefront/src/admin`.
Método: lectura del código y pruebas. **No tuve acceso a datos reales ni hice peticiones a servidores**: lo que digo de producción viene de la especificación; los ejemplos con cifras son de las pruebas o cálculos sobre el código.

## 1. Qué es configurable por tienda y quién lo aplica

Los cuatro caminos: **F** ficha `/admin/costing/orders/:id` · **R** resumen Rentabilidad `/admin/costing/summary` (y `/admin/finance/reconcile` camino «orders») · **I** insights/POS (`lineEconomics`, `sales-insights.ts`; también `start-map.ts`) · **L** libro/estado de resultados (`ledgerOf`, `financial-statement.ts`).

| # | Configuración | Dónde se guarda | Dónde se aplica | ¿Igual en F, R, I, L? |
|---|---|---|---|---|
| a | Artículos «por venta» de Costos de tienda (`cost_item.per_sale`, `establishment_id` = tienda o null = compartido) | `modules/store-cost/models/cost-item.ts:42` | **Antes de T19:** solo L, como gasto variable del mes (`perSaleCharge × sales_count`, `financial-statement.ts` ~507-515 antiguo). **Ahora (T19):** `lib/store-per-sale.ts` `perSaleFor` decide venta por venta; F y R lo reciben como `store_per_sale` en `computeCostSheet` (`costing.ts` `perSaleLines`), I en `sales-insights.ts:340`, L en `financial-statement.ts:440` | **Antes: NO** (F, R e I no lo traían). **Ahora: SÍ** (prueba de paridad) |
| b1 | Interruptores «Se cobra» de las **reglas** de costo, por tienda (`store_cost_toggle`, ref_kind `rule`) | `modules/store-pricing/models/cost-toggle.ts`; escritura `api/admin/pricing/costs/toggle/route.ts` | `rulesInStore` (`costing.ts:1251`, `isEnabled` en `store-cost-toggle.ts:43`) | F, R, L: sí, por la tienda del pedido. I: sí por `l.establishment_id`. **Excepción corregida:** pedidos **web** (ver §3) |
| b2 | Interruptores «Se cobra» de los **artículos** de Costos de tienda (ref_kind `cost`) | misma tabla | **Antes de T19:** solo la vista de precios (`pricing-overview.ts:591`); ningún camino de costos/libro los leía. **Ahora:** `perSaleFor` (artículos por venta) y `ledgerOf` (artículos mensuales; los compartidos se reparten solo entre las tiendas que lo llevan encendido, `allocateShared`) los respetan en los cuatro caminos; motivo «Apagado en esta tienda» (`item_off`) | **Ahora SÍ** (pruebas de paridad) |
| b3 | **Costo de la montura** de la tienda (interruptor nuevo, ref_kind `rule`, ref_id `frame_cost:all`) | misma tabla, sin migración (la ruta acepta cualquier ref_id ≤160) | `frameCostCounts` / `costSheetForOrder` / `ledgerOf` / `lineEconomics` | **SÍ** en F, R, I, L (ver §4b) |
| c | Costo de celda de lente / Tratamientos (AR, fotocromático) | Solo en el maestro: `price-matrix.ts:1268` rechaza `cost` con tienda (`store_not_allowed`); `lens-cost.ts` | `lensCellCostCents` / `treatmentCostCents` sin parámetro de tienda | No varía por tienda; los cuatro usan la misma tabla |
| c2 | **Costo de montura por tienda** (`store_frame_cost_variation`) | `modules/store-pricing/models/frame-cost-variation.ts` | `frameCost(sku, storeId, model)` en `computeCostSheet` (`costing.ts:729`) con la tienda de la venta | F, R, L, I: sí, todos pasan la tienda de la venta; I incluye la tienda en la clave de memo (`sales-insights.ts:251`) |
| d | Recargo de laboratorio (graduación alta) | `pos_setting.lab_surcharges` (global, `pos-settings.ts:31`) | Se proyecta a `sale_fact.lab_surcharge_cents` al vender (`sale-facts.ts`) | Global, no por tienda; los cuatro leen el valor ya grabado en la venta |
| e | Comisión del vendedor | perfil → registro de vendedor → % por defecto del dueño (`commission-pct.ts:20-52`) | `commissionResolverOf` | No es por tienda (por vendedor). F/R/I/L usan el mismo resolutor desde T18 |
| f | Comisión del cobro | `pos_payment_method.fee_pct/fee_fixed_cents` (por medio de pago, no por tienda; `establishment_ids` solo dice dónde se ofrece el medio) | Se graba en cada pago (`pos.ts:648`, `fee_cents`); web: reglas `payment_fee` globales | Los cuatro leen lo grabado (T18) |
| g | Impuesto | `frame_tax_rate` de ajustes del POS (global, `pos-data.ts:895`) | Se graba en la línea (`tax_amount`) | No varía por tienda |
| h | Otro por `establishment_id` | Reglas de precio por tienda (`price-rule`, `price-band-variation`, `item-discount`): afectan el **precio**, no el costo. Comisión de liquidación de tiendas socias (`settlement_pct`): solo en `store-pnl.ts` | — | No afectan el costo de una venta |

## 2. Qué se corrigió

1. **La tienda de la venta manda**, no la pantalla ni el usuario. `orderStoreId` / `saleStoreId` (`store-per-sale.ts`, `finance-waterfall-data.ts`): venta de caja = su `establishment_id`; pedido web = la tienda en línea si existe, si no ninguna. Las rutas F, R y `reconcile` costean cada pedido con las reglas **de esa tienda** (`rulesInStore(…, storeId)`) y el filtro `store` de la pantalla solo decide qué pedidos se listan, nunca con qué reglas se costean. I lo hace con `ctx.onlineStoreId` + `storeOf`.
2. **Reglas globales** (sin tienda) aplican a todas salvo que la tienda las tenga apagadas (igual que antes). **Pedido web sin tienda en línea configurada**: solo reglas globales y **ningún** artículo por venta (así lo trataba el libro: la entidad «web» no recibe costos de tienda).
3. **Ficha** (`GET /admin/costing/orders/:id`): añade `store: {id, code, name}`, `skipped_for_store` (reglas apagadas en la tienda con «Apagada en esta tienda… no se cobra», y artículos por venta que la venta no llevó con su motivo) y el `basis` de la línea por venta dice «Costo por venta de la tienda Op2 (Costos de tienda)».
4. **Panel** `CostBreakdown.jsx`: tienda en la cabecera del desglose, sección plegada «No aplican en esta tienda (n)», tipo «Por venta (estuche, limpiador…)» y su origen (es/en). Además corregí un fallo de T18: el desglose agregado esperaba `cogs_by_type` como objeto y el servidor lo manda como arreglo (la tabla por tipo salía en 0 con aviso de descuadre); ahora acepta ambos.
5. **`GET /admin/finance/reconcile`**: cada camino trae `per_sale_total`, `per_sale_exempt_own_frame`, `per_sale_exempt_no_frame`; nuevo `by_store` por camino (`cogs`, `per_sale_total`, `sales`, exentas). `per_sale_total` entra en la comparación de `ok`.

## 3. ¿Algún camino aplicaba reglas de una tienda a ventas de otra?

**No encontré ninguno entre tiendas de caja**: F, R, I y L ya costeaban cada venta de caja con su propia tienda (los interruptores y el costo de montura por tienda se resuelven con el `establishment_id` de la venta; I además lo incluye en la clave de memo).

**Sí encontré un caso con los pedidos web cuando existe una tienda en línea** (`financial-statement.ts`: el libro le da al pedido web `establishment_id = tienda en línea`, por tanto sus interruptores, su costo de montura y sus costos de tienda). F, R e I lo costeaban como pedido sin tienda: reglas globales y costo de montura del maestro. Ejemplo (derivado del código, no de datos reales): la tienda en línea apaga una regla fija de $1.50; un pedido web de montura de $20 costaba **$21.50** en Rentabilidad/Ejecutivo y **$20.00** en el libro. Ahora los cuatro dan $20.00. Si el dueño no tiene tienda en línea, no cambia nada.

## 4. Montura propia del paciente (regla nueva del dueño)

- Fuente que usa el servidor: `sale_fact.category` ∈ {`frame`, `case`, `own_frame`} (`sale-facts.ts:87`, a partir de `metadata.kind` de la línea: `own-frame` → `own_frame`; `store-frame` y `configured-frame` → `frame`; producto de colección `case` → `case`). La ficha usa la misma señal (`own_frame` de la línea; `frame:own-frame` en la ficha). No se adivina por texto.
- **Regla (`perSaleVerdict`)**: la venta lleva el cargo solo si tiene **al menos una línea que no sea `own_frame` ni `case`** (montura de catálogo o de tienda fuera de catálogo). Solo montura propia → exenta («El cliente trajo su montura: no se entrega estuche ni limpiador»). Solo accesorios/sin montura → exenta («La venta no incluye montura de la tienda…»). Montura propia **más** una montura de la tienda en el mismo pedido → lleva el cargo.
- Aparece en `skipped_for_store` de la ficha y en la sección plegada del panel.

## 4b. Interruptor «La montura no es costo en esta tienda» (Fry Family, Op1)

- **Mecanismo:** el mismo de las reglas por tienda: `store_cost_toggle` con `ref_kind: "rule"`, `ref_id: "frame_cost:all"`, se edita con `POST /admin/pricing/costs/toggle` y el mismo control del panel. **Sin migración y sin tocar datos de la tienda.** Por defecto encendido (la montura cuesta, como hoy).
- **Fila en el panel:** `GET /admin/finance/rules?store=<id>` devuelve en `rules[]` una fila sintética `kind: "frame_cost"`, `match_key: "all"`, etiqueta «Costo de la montura (proveedor, marca o montura de tienda)», sin monto, con `enabled`. Texto de ayuda es/en en `adm.fin.frameCost.*`.
- **Qué cubre cuando está apagado:** costo de proveedor, regla `frame_brand` y montura de tienda fuera de catálogo; **no** la montura «sin definir» (sigue marcada como sin costo definido). Motivo en «No aplican»: «En esta tienda la montura no es costo de la óptica».
- **Cuatro caminos:** F (`frame_cost_off`, `frames_skipped`), R, I y L aplican el mismo criterio por la tienda de la venta. `reconcile.by_store[tienda].frame_cost_skipped` trae monto y n.º de ventas.
- **Independiente del cargo por venta:** apagar la montura no apaga el artículo «por venta» (estuche, bolsa). Si Fry Family no entrega estuche, el dueño apaga o borra ese artículo para esa tienda (decisión suya).
- **Ejemplo Op1-000114:** montura 8.50 + lente 33.50 + laboratorio 10.00 = **52.00**; con el interruptor apagado: **43.50**. En el mes, el resultado de Op1 sube por la suma de los costos de proveedor de las monturas de sus ventas (8.50 por cada venta como esa), lo que corrige los resultados negativos de esa tienda. Op1 hoy no tiene artículo por venta, así que no lleva los $2.
- **Interruptores «Se cobra» de artículos ya apagados:** cuántos hay apagados hoy y su efecto no se puede saber sin leer datos. `reconcile.items_off` lo da en vivo por tienda con su equivalente mensual; el resultado del libro puede cambiar donde haya alguno apagado (antes se ignoraban).

## 5. A qué ventas aplica exactamente el cargo por venta

Venta activa (no anulada) en `sale_fact`, de la tienda del artículo (o de cualquier tienda si el artículo es compartido), cuyo **mes local de la venta** esté dentro de `starts_on`/`ends_on` del artículo (vigencia por mes, `inValidity`, igual que `perSaleCharge`), artículo activo, importe > 0, con montura de la tienda. `kind` fixed/variable no importa. Orden de cuenta idéntico al libro: venta = pedido; en Ejecutivo con filtro parcial se reparte por `coverage` como el resto de costos por pedido. Artículos `per_sale: false` y fijos mensuales no se tocan.

**Sin doble conteo**: en el libro el bloque de costos mensuales hace `if (it.per_sale) continue` (`financial-statement.ts:533`); el cargo entra **solo** por `cogs` (nuevo `cogs.per_sale`, incluido en `cogs.total`). `memo.per_sale_items` = `cogs.per_sale`; `memo.variable_items` ya no lo incluye. «Reglas y comisiones» sigue viendo lo que paga cada tienda por artículo (`per_sale_items` en `itemChargesOf`). Los artículos ya no salen en la tabla de gastos de `pnl-breakdown` ni de `category-report` (salen en el COGS como «Por venta»).

## 6. Cambio en el estado de resultados mensual

- **Traslado puro** (todas las ventas llevan el cargo): resultado idéntico. Prueba «antes en variables = ahora en costo»: con 2 ventas con montura, antes variables 2 × $2 y COGS sin cargo; ahora COGS +$4 y variables 0 → mismo `result` y misma `contribution`.
- **El resultado SÍ cambia** donde antes se cobraba a ventas que ahora quedan exentas: sube en **$2 por cada venta con montura propia o sin montura**. Ejemplo de prueba: tienda A con 4 ventas (2 con montura de tienda, 1 con montura propia, 1 con solo un accesorio) y artículo de $2: antes el libro cobraba 4 × $2 = $8.00; ahora $4.00 (solo las 2 con montura de tienda): el resultado del mes sube **$4.00**. Con producción: la diferencia de noviembre será $2 × (ventas exentas); `reconcile` la da como `per_sale_exempt_own_frame` y `per_sale_exempt_no_frame` por tienda. **No pude estimar cuántas ventas de noviembre son exentas** (no hay datos); lo verá el dueño en vivo.
- El estado de resultados contable (IRS): el cargo pasó de gasto «supplies» (línea 22) a costo de lo vendido (línea 4); el resultado neto no cambia por el traslado.

## 7. Ejemplo Op2-000035

Montura de catálogo 16.99 + lente 34.75 + laboratorio 10.00 = **61.74**. Si su tienda tiene el artículo activo y vigente: + 2.00 → **63.74** (ganancia bruta 181.26 → 179.26; margen de contribución 169.52 → 167.52). Si la venta fuera con montura propia: 61.74 − 16.99 (la montura propia cuesta 0) y el cargo no se aplica.

## 8. Pruebas

- `tests/finance-waterfall-parity.test.ts`: de 8 a 24 pruebas. Tres tiendas: **A** (artículo $2 + laboratorio encendido), **B** (sin artículo + una regla fija apagada por interruptor), **C** (artículo con vigencia que no cubre noviembre) + pedido web sin tienda + una venta de diciembre. Verificado: montura de catálogo +$2; de tienda fuera de catálogo +$2; propia $0 y listada en «No aplican»; accesorio solo $0; igualdad al centavo entre Ejecutivo, libro, ficha y `waterfallOfOrder` (costo por venta, por tienda y total, y exentas); mismas ventas con filtro de una tienda y con todas: idénticas; Σ por tienda = total; orden con ficha manual (cargo encima del costo manual).
- Ajustes a pruebas existentes (`financial-statement.test.ts`, `online-store.test.ts`, `pnl-breakdown.test.ts`): el cargo pasa de `opex.supplies` / `costs` a `cogs.per_sale` (cambio intencionado de T19); las identidades Ejecutivo = libro se mantienen.
- `npx tsc --noEmit -p .` limpio. `npx jest`: **121 suites pasan, 1839 pruebas** (base 121 / 1823); fallan solo las 3 suites de siempre (tenant-manifest, price-matrix-v2-routes, price-list-2026).
- Panel: `vite build` correcto; eslint `no-undef` sin errores en los archivos tocados. Recorrido con Playwright (API simulada, servidor de desarrollo por PID, sin servidores reales) de la pantalla de reglas por tienda a 390 y 1280: la fila «Costo de la montura» aparece, el interruptor envía `{kind:rule, ref_id:frame_cost:all, store:est_01, enabled:false}`, sin desborde horizontal ni errores de página. Capturas en `/home/claude/store/shots/t19/rules-frame-390.png` y `rules-frame-1280.png`. En el banco de pruebas los textos salen como claves (`adm.*`) porque las traducciones no se cargan allí; la fila de montura no está maquetada con su etiqueta final, solo comprobé presencia y funcionamiento. Pruebas nuevas: paridad de los cuatro caminos, `frame_cost:all` apagado, artículo por venta apagado, artículo mensual apagado.

## 9. Decisiones del dueño / dudas (no inventadas)

1. **Interruptor «Se cobra» de los artículos**: ahora se respeta en los cuatro caminos (antes el libro lo ignoraba). Cambio que puede mover el resultado mensual donde haya artículos apagados; `reconcile.items_off` lo cuantifica.
2. **Ventas sin montura de la tienda** (solo accesorios `case`; servicios o cualquier otra cosa que no sea `own_frame`/`case` cuenta como montura porque así lo proyecta `sale-facts.ts`): hoy exentas. Su número no se puede estimar sin datos.
3. **Montura propia + montura de la tienda en el mismo pedido**: lleva el cargo (una sola vez por venta, no por línea).
4. **Pedido web sin tienda en línea**: sin cargo por venta (como el libro). Con tienda en línea: la tienda en línea decide (reglas, costo de montura, interruptores y artículos).
5. **Columnas «Costo»/«Margen» de la hoja de Google** (`gsheet-sync.ts` → `costSheetForOrder`) **no incluyen el cargo por venta**: no se tocó (como la decisión 6 de T18). Si el dueño quiere el dos dólares ahí, hay que pasar `opts.storePerSale` en esa llamada.
6. **Un cambio de mes de vigencia o de la montura** reescribe el pasado (el costo se calcula en cada lectura, como el resto de reglas).
7. `by_store` del Ejecutivo usa la clave «web» para todo pedido web, mientras el libro lo agrupa en la tienda en línea si existe: la suma total cuadra, el reparto por clave puede diferir en ese caso.

## 10. No verificado

Todo lo que dependa de datos reales (número de ventas exentas, que las tres tiendas tengan su artículo vigente, tienda en línea configurada o no). La ruta `GET /admin/finance/reconcile?from&to` lo muestra en vivo (`ok`, `by_store`, `per_sale_total`, exentas).
