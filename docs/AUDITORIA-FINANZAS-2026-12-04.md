# T11 · Auditoría del código de finanzas (costos, gastos, márgenes)

Fecha: 4-dic-2026. Alcance: servidor `apps/backend` y panel `apps/capri-storefront/src/admin` (sólo lectura; no hizo falta tocarlo).
Método: lectura del código y pruebas. **No tuve acceso a la base de datos real**, así que las cifras de las pistas (los 13 centavos, los 97,02, etc.) no las pude reproducir una a una; donde digo «probable» es una deducción del código, y al final de cada pista dejo cómo comprobarlo en un minuto.

---

## PRIMERA PÁGINA — para el dueño

**Lo que está bien.** La aritmética interna es sólida: todo se suma en centavos enteros, las ventas anuladas salen de todos los totales (estado de resultados, tablero de ventas, comisiones), la comisión se calcula sobre la venta sin impuesto y línea por línea, el impuesto de ventas se trata como deuda con el estado y no como ingreso, y el descuento se refleja en el precio cobrado (los márgenes usan lo que de verdad se cobró). La reserva del 3 % para devoluciones y el costo de ventas del estado de resultados son cosas distintas y están bien hechas, sólo les falta rótulo.

**Lo que estaba mal y ya corregí (con pruebas):**
1. **Dos pantallas contaban ventas distintas para el mismo periodo.** `GET /admin/pos/sales` tomaba el «hasta» como medianoche UTC del día anterior y se comía el día completo (por eso faltaban las 8 ventas del 4-dic). Y «Costos y margen» y el tablero de pedidos cortaban el día en hora UTC en vez de hora de Texas: una venta hecha a las 7 pm en Texas aparecía en el Ejecutivo el día 4 y en Costos el día 5. Ahora **todas las pantallas cortan el día en hora de la tienda**, inclusivo en ambos extremos.
2. **La montura que trae el paciente se contaba como «costo sin definir».** Ahora es un **costo definido de 0**, con su propia etiqueta «Montura del paciente». Baja el aviso de «costos sin definir» (en el caso de las 164 ventas, 23 dejan de contar como incompletas por este motivo).
3. **El Resumen de costos no costeaba las ventas como el estado de resultados.** Le faltaban el recargo de laboratorio por graduación alta, la tienda que vendió (costo de montura propio de la tienda y reglas que la tienda apagó con «Se cobra») y el acabado del lente (stock/digital). Eso explica que «materiales» diera menos que el costo de ventas del estado de resultados. La hoja de costo de cada pedido (y su espejo a Google Sheets) tampoco aplicaba las reglas apagadas por tienda. Todo costea ahora con las mismas entradas.

**Lo que NO es un error de cálculo pero te toca decidir a ti:**
- **Antirreflejos y otros tratamientos sin costo (≈39 ventas).** Las reglas de costo sólo conocen `ar-green` y `ar-blue` (códigos viejos); la lista de precios 2026 vende `ar-green-basic`, `ar-green-plus`, `ar-blue-protect`, `adequate`, `crystal`, `flawless`, `blue-uv-445`. **Faltan reglas con esas claves y el panel no deja crearlas** (sólo permite agregar reglas por SKU y «por pedido»). Además la columna «Costo» de Productos y precios → Tratamientos **no la lee ningún cálculo**. Hay que decidir (ver pista 5): que yo conecte esa columna, o que se creen las reglas. No inventé ningún costo.
- **Reglas «Lente (diseño)» y «Material» del panel:** sólo mandan cuando la celda del lente no tiene costo propio en la matriz; si la tiene (caso sv + poly = 6,48), editar la regla no cambia nada. El texto del panel dice «se suman» y no es cierto en ese caso.
- **Gastos fijos de diciembre completos desde el día 1** (−7 138 con 4 días de ventas): es así por diseño, sin prorrateo. Propuestas abajo.
- **Los 13 centavos de noviembre y los 97,02 de costo de ventas:** diferencias de definición (impuesto / reserva / recargo), explicadas abajo, con la consulta para confirmarlas.
- **Reembolsos web parciales** y **ventas con saldo pendiente**: las pantallas no reconocen el ingreso igual (ver pista 9). Propuesta, no cambio.

---

## RESUMEN DE VEREDICTOS

| # | Pista | Veredicto | Acción |
|---|---|---|---|
| 1 | Fin de periodo distinto entre pantallas | **Error** (dos rutas) | **Corregido** + pruebas |
| 2 | 13 centavos (Nov) | Diferencia de definición (impuesto) **o** hallazgo a confirmar; no es redondeo por línea | Consulta de comprobación; rotular «con/sin impuesto» (propuesta) |
| 3 | COGS 6 221,46 vs materiales 6 124,44 (+687,95) | Mezcla: **error** (el Resumen costeaba con menos datos) + **diferencia de definición** (reserva 3 %) | **Corregido** lo primero; rotular lo segundo (propuesta) |
| 4 | Montura del paciente = «sin definir» | **Error** | **Corregido** + pruebas |
| 5 | Antirreflejos y 1.61 sin costo | Reglas viejas + panel que no deja crearlas + columna «Costo» de Tratamientos sin leer | **Decisión del dueño** (lista exacta de claves abajo) |
| 6 | Costo del lente sv+poly 6,48 / prog-high 51,75 | Correcto; las reglas del panel son el plan B de la celda | Aclarar el texto del panel (propuesta) |
| 7 | Reglas de marca a 0 | Correcto: un 0 de regla NO es un 0 definido, se marca «sin definir» | Nada |
| 8 | Fijos completos desde el día 1 | Correcto por diseño (sin prorrateo) | Propuesta, no se cambia |
| 9 | Redondeos, descuentos, anuladas, saldos, devoluciones | Correctos salvo 2 huecos (web reembolsada, venta sin ningún pago) | Propuesta |

---

## DETALLE TÉCNICO

### Pista 1 · Fin de periodo entre pantallas

**Tabla ruta × criterio** (antes de corregir → después):

| Ruta | Cómo lee `from`/`to` | Referencia |
|---|---|---|
| `/admin/pos/sales` | **Antes:** `new Date("2026-12-04")` = 00:00 **UTC** del 4 como tope `$lte`: el «hasta» **excluía** su propio día; el «desde» también cortaba en UTC. **Ahora:** día completo en hora de la tienda, ambos extremos inclusivos; fecha inválida → `bad_range` (antes `Invalid Date`). | `lib/pos-data.ts:1921`; `api/admin/pos/sales/route.ts:96-98` |
| `/admin/costing/summary` | **Antes:** `parseBoardDate` → `T23:59:59.999` sin zona = hora del servidor (**UTC**): inclusivo pero día UTC. **Ahora:** día de la tienda. Filtra por `order.created_at`. | `lib/board-dates.ts:24`; `api/admin/costing/summary/route.ts:44-45`; `lib/order-board.ts:822-823` |
| `/admin/order-board` (y `sellers/stats`, `referrals/*`, `store/seller-dashboard`) | Igual que el anterior (comparten `parseBoardDate`): UTC → ahora día de la tienda. | `api/admin/order-board/route.ts:152` |
| `/admin/sales-analytics/*` (summary, sales, timeseries, breakdown, insights, export) | Ya era día de la tienda: `sold_date_local BETWEEN from AND to`, inclusivo. | `lib/sales-analytics.ts:39`, `lib/analytics-route.ts` |
| `/admin/pos/statement` | Día de la tienda, inclusivo: `(created_at AT TIME ZONE tz)::date BETWEEN`. | `lib/pos-statement.ts:368` |
| `/admin/pos/cash-report` | Día de la tienda, `[from 00:00, día siguiente 00:00)` en la zona de la tienda. | `lib/cash-report.ts:459-460` |
| `/admin/store-costs/pnl` y `/breakdown` | Un **mes** `YYYY-MM` por `sold_date_local`; no hay `from/to`. | `api/admin/store-costs/pnl/route.ts:18`, `lib/financial-statement.ts:810` |
| `/admin/finance/statement` y `category-report` | `from`/`to` se ensanchan a meses completos locales. | `api/admin/finance/statement/route.ts:11` |

**Qué manda el panel** (`periodStore.js`): fechas `YYYY-MM-DD` en hora **del navegador** (`datesOf`, `ymd`). Ejecutivo → `sales-analytics` (local) y `costing/summary` y tablero de pedidos (antes UTC); `StoreStatement` → `statement`; `CashReport` tiene su propio selector; `StoreCosts` usa el mes del **`to`** del periodo (`StoreCosts.jsx:55-56`), mientras `periodStore.monthOf` usa el del `from`. **Ninguna pantalla del panel manda `from/to` a `/admin/pos/sales`** (sólo `store`, `status`, `number`, etc.), así que ese error sólo afectaba a quien consultara la API directamente (como en la auditoría). El que sí se veía en pantalla era el de costing/pedidos: para «Hoy» o «Mes», las ventas de la tarde-noche de Texas (desde las 6 pm, 00:00Z) aparecían en «Costos y margen» el día siguiente, y las de 6 pm–medianoche del día anterior entraban en el día equivocado; el KPI de ventas del Ejecutivo y su acordeón de costos no sumaban lo mismo.

**Corrección:** `parseBoardDate(value, edge, tz = tenant().timezone)` ahora devuelve el primer instante del día de la tienda (`start`) o el último milisegundo (`end` = medianoche siguiente − 1 ms, correcto en días de cambio de hora de 23 y 25 h). Un valor con hora se toma tal cual. `/admin/pos/sales` lo usa y rechaza fechas malas.
**Pruebas:** `tests/board-dates.test.ts` (las 8 ventas del 4-dic, ventas de las 21:00 locales, vecinos fuera, cambio de hora 8-mar y 1-nov, días consecutivos sin hueco ni solape, fecha imposible, ruta de ventas).
**Riesgos que no toqué:** el panel asume que el navegador está en la zona de la tienda (si el dueño abre el panel desde otra zona, «Hoy» sería otro día); el resumen de costos y el tablero leen sólo las 300 órdenes más recientes del rango (`MAX_BOARD_SCAN`, `lib/order-board.ts:176`) y avisan con `truncated` — un rango de varios meses con más de 300 ventas da un resumen **parcial** (avisado). `Costs.jsx` calcula su «desde» con `toISOString()` (UTC), ±1 día en una ventana móvil de 30/90 días; es una aproximación visible, no un total.

### Pista 2 · Los 13 centavos de noviembre

Qué calcula cada cifra:
- **Estado de resultados** «ventas netas» = Σ por línea de `total_cents − tax_cents` de `sale_fact`, sin ventas anuladas (`lib/financial-statement.ts:440-441`, filtro `status = 'active'` en :805). Es **sin impuesto de ventas** a propósito: el impuesto es deuda con el estado (`sales_tax` aparte, :441).
- **Suma de POS** = `pos_sale.total_cents` = Σ `unit_price` en centavos de cada línea, **con** impuesto (`lib/pos-data.ts:930`; el carrito debe totalizar exacto o la venta no se completa, :1554).
- **Resumen de costos** «bruto» = `order.total` de Medusa, también **con** impuesto.
- `sale_fact.total_cents` = `cents(unit_price) × qty`, `tax_cents = cents(tax_amount) × qty` (`lib/sale-facts.ts:63-64`).

Descartado en el código: **no hay redondeo por línea frente a por venta**. Los precios de caja ya son centavos exactos (`dollars(cents(...))`, `lib/pos-data.ts:921`), la venta suma esas mismas líneas, y `sale_fact` las guarda tal cual; el estado de resultados suma enteros. Los totales «20,41 / 14,29 / 32,65» frente a «20,40 / 14,28 / 32,64» no salen de dos redondeos distintos del mismo cálculo en el servidor: son precios distintos que salen de la regla de precios de la tienda (ajuste porcentual `Math.round(v·100)/100` por componente, `lib/store-pricing.ts:61, 283-298`).

**Veredicto:** las dos cifras miden cosas distintas por definición: 22 931,43 = **cobrado con impuesto**; 22 931,30 = **venta neta sin impuesto**. Si la diferencia de 0,13 es el impuesto de ventas del mes (el estado de resultados lo muestra como `sales_tax`, y `gross_sales − sales_tax = net_sales`), **la correcta para el estado de resultados es 22 931,30** y no hay error. **No pude confirmar** que los 0,13 sean impuesto: con una tasa normal de impuesto a monturas sueltas 13 centavos al mes sería poquísimo.
**Cómo confirmarlo (SQL, 1 min):**
```sql
-- A: bruto, impuesto y neto del estado de resultados
SELECT SUM(total_cents) bruto, SUM(tax_cents) impuesto, SUM(total_cents-tax_cents) neto
FROM sale_fact WHERE deleted_at IS NULL AND status='active' AND sold_date_local LIKE '2026-11%';
-- B: ventas de caja con la misma regla de día
SELECT SUM(total_cents) FROM pos_sale WHERE deleted_at IS NULL AND status='completed'
AND (created_at AT TIME ZONE 'America/Chicago')::date BETWEEN '2026-11-01' AND '2026-11-30';
-- C: venta por venta, las que no cuadran
SELECT s.number, s.total_cents, f.t FROM pos_sale s
JOIN (SELECT sale_id, SUM(total_cents) t FROM sale_fact WHERE status='active' AND deleted_at IS NULL GROUP BY sale_id) f ON f.sale_id=s.id
WHERE s.total_cents<>f.t;
```
Si `impuesto = 13` centavos → explicado. Si C devuelve filas → hay ventas editadas/re-proyectadas con total distinto: avísame con ese listado, es un hallazgo nuevo.
**Propuesta (no cambiada):** rotular en pantalla «Ventas cobradas (con impuesto)» y «Ventas netas (sin impuesto)».

### Pista 3 · Costo de ventas 6 221,46 vs materiales 6 124,44 (+687,95)

- **Estado de resultados (COGS)** = sólo líneas de grupo *material* de la hoja de costo de cada venta + recargo de laboratorio por graduación alta (`lib/financial-statement.ts:414-436`). Usa la tienda de la venta, las reglas que esa tienda apagó, el acabado del lente y el recargo.
- **Resumen de costos → «materiales»** = `materials_total` de la hoja de cada pedido (mismo concepto). La **reserva para devoluciones 3 %** (687,95) es una regla `order_percent` = grupo *porcentaje*: se calcula sobre la «base neta» (bruto − impuesto − envío − comisión de cobro estimada) en `lib/costing.ts:838-844`, **no** es costo de ventas, y el estado de resultados **no la incluye en ninguna línea**. Sumar 6 124,44 + 687,95 = 6 812,39 mezcla un costo con una reserva.
- **Error encontrado:** el Resumen llamaba `computeCostSheet` con sólo `{total, shipping, tax, paid, items}`: **sin la tienda, sin el recargo de laboratorio, sin reglas apagadas por tienda y sin el acabado del lente** (`api/admin/costing/summary/route.ts` antes de la corrección). La hoja del pedido (`costSheetForOrder`) y el estado de resultados sí los usan. Por eso el Resumen daba **menos** que el estado de resultados. El único componente que siempre empuja en ese sentido es el recargo de laboratorio, así que lo más probable es que los 97,02 sean sobre todo ese recargo; los otros tres (costo de montura por tienda, reglas apagadas, acabado) pueden ir en cualquier sentido. Comprobación: `SELECT SUM(lab_surcharge_cents)/100.0 FROM sale_fact WHERE status='active' AND deleted_at IS NULL AND sold_date_local LIKE '2026-11%';` — si da ≈ 97,02 queda explicado entero.
- **Segundo error del mismo tipo:** la hoja de costo del pedido (`/admin/costing/orders/:id`) y el espejo a Google Sheets llamaban `costSheetForOrder` **sin** `toggles`, aunque el propio código dice que el estado de resultados, el Ejecutivo y la hoja del pedido filtran igual (`lib/costing.ts` `rulesInStore`). Una regla apagada para una tienda seguía contando en la hoja del pedido.
- **Corrección:** el Resumen ahora pasa `establishment_id`, `lab_surcharge` (una sola consulta por lote: `labSurchargesByOrder`, `lib/costing.ts:1270`) y `rulesInStore(rules, tienda, toggles)`; la proyección del tablero lleva `lens.finish` y `own_frame`; las hojas de pedido y Sheets pasan `toggles`.
- **Pruebas:** `tests/costing-summary-parity.test.ts` (recargo, regla apagada sólo en su tienda, acabado digital, montura del paciente) y `labSurchargesByOrder` en `tests/costing.test.ts`; `tests/order-board.test.ts` (proyección).
- **Diferencias de definición que quedan (aceptables, hay que rotularlas):** el Resumen es una vista de **margen por pedido** (comisión de cobro estimada por reglas, base neta, reserva, ganancia objetivo, excluye pedidos terminales: cancelado, reembolsado, pago pendiente) y el estado de resultados es **contable** (comisión real registrada en cada pago, sin reserva). Sus «costo total» y «ganancia» **no tienen por qué coincidir**; deberían rotularse así.

### Pista 4 · Montura del paciente = «costo sin definir»

- **Causa:** una línea de montura del paciente no tiene SKU, marca ni costo; `computeCostSheet` no la distinguía de «montura desconocida» y la marcaba `frame:?`, `amount 0`, `undefined_cost: true` (rama «sin proveedor ni regla», `lib/costing.ts:781`). El tablero de ventas (`lineEconomics`) la eximía a mano con `category === "own_frame"` (`lib/sales-insights.ts`, ahora innecesario).
- **Corrección:** `CostOrderLike.items[].own_frame?: boolean`. Si es `true`, la hoja crea **una** línea `frame:own-frame` (mantiene el emparejamiento línea↔artículo por posición), `kind frame_brand`, grupo *material*, etiqueta **«Montura del paciente»**, importe 0, `undefined_cost: false` (`lib/costing.ts:709-725`). Alimentado desde: proyección del tablero (`metadata.kind === "own-frame"`, `lib/order-board.ts:335`: hoja de pedido, Resumen, Sheets), `sale_fact.category = 'own_frame'` en el estado de resultados (`lib/financial-statement.ts`, se agregó la columna al `SELECT`) y en `lineEconomics`. Así queda **un solo criterio** en las cuatro rutas. El costo de ventas no cambia (era 0 y sigue en 0); cambia el aviso de incompletas.
- **Pruebas:** `tests/costing.test.ts` — la prueba que documentaba el comportamiento anterior se **reemplazó** («the patient's own frame costs the shop nothing…»), más: sin la marca sigue «sin definir» y el resumen por concepto; `tests/order-board.test.ts`; `tests/costing-summary-parity.test.ts`. Las pruebas existentes del tablero (`tests/accounting-audit.test.ts:154`) siguen pasando sin la exención manual.

### Pista 5 · Antirreflejos y 1.61 sin costo

Cómo resuelve el código el costo de un tratamiento (`lib/costing.ts`):
1. **Fotocromático y AR siempre salen de una regla por clave exacta** `lens_photo:<código>` / `lens_ar:<código>` (minúsculas): `idx.get(...)` (`:808-823`). Sin regla → línea de 0 marcada «sin definir». No hay búsqueda por alias ni por prefijo.
2. El costo por opción de la lista 2026 (`lens_ar_option.cost_cents`, `lens_photo_option.cost_*_cents`, migraciones `UpgradeLensListOptionCost9` y `…PhotoCostByCategory10`; es la columna «Costo» de Productos y precios → Tratamientos, `lib/treatment-data.ts:84-95`, `lib/price-matrix-data.ts:454-480`) **no la lee ningún cálculo de costos**. Sólo la lee la propia tabla de la matriz. La celda del lente (`lens_base_price.cost_cents`) sí se lee (`lib/lens-cost.ts`), pero esa celda es sólo diseño × material.
3. Las reglas se sembraron una sola vez, con los códigos que había entonces (`FALLBACK_LENS_CATALOG`: `ar-green`, `ar-blue`; `lib/costing.ts:260`), y `seedCostRulesIfEmpty` sólo siembra si la tabla está vacía (`:1148`). Los códigos actuales de la lista 2026 (`scripts/seed-lens-2026.ts:49-57`) nunca recibieron regla.
4. El panel (`Costs.jsx`, ver `RULE_GROUPS`) sólo deja **editar** reglas existentes de lentes y **agregar** reglas por SKU de montura y «por pedido». **No hay botón para crear una regla `lens_ar`, `lens_photo`, `lens_material` o `lens_design` nueva.** La API sí las acepta (`PUT /admin/costing/rules` con `kind: "lens_ar"`).

Así que el fallo **no** es «busca una clave vieja»: las reglas del dueño están viejas y el panel no deja ponerlas al día. **No inventé ningún costo.**

**Reglas que faltan (clave exacta, tipo `lens_ar`, importe lo pone el dueño con su proveedor):**
`ar-green-basic`, `ar-green-plus`, `ar-blue-protect`, `adequate`, `crystal`, `flawless`, `blue-uv-445`.
Aparte, hay ventas con `ar-adecuate` (no existe en la lista; parece un código mal escrito de una venta antigua): o se crea una regla con esa clave exacta o se corrige el dato de la venta. Y `lens_material` `1.61` no está en la lista 2026 (materiales: `cr39`, `poly`, `1.67`, `1.74`): o se carga el costo de la celda diseño×1.61 en Productos y precios → Lentes, o se crea la regla `lens_material` `1.61`. Hoy el panel **no puede** crear estas reglas; hay que hacerlo por la API o decidir una de las dos opciones de abajo.

**Decisión del dueño (propongo la opción A):**
- **A.** Que el cálculo lea como respaldo el «Costo» que ya se escribe en Tratamientos (sólo cuando no haya regla; una regla escrita siempre manda). Convierte líneas «sin definir» en definidas con datos que tú ya escribiste, sin inventar nada; cambia cifras de ventas pasadas. ~40 líneas y pruebas. Antes habría que mirar si esa columna está llena y es confiable.
- **B.** Que el panel pueda crear reglas de tratamiento / material / diseño a partir del catálogo (filas en 0 «sin definir» para cada opción activa).

### Pista 6 · Costo del lente

Orden real (`lib/costing.ts:786-826`), por línea con lente:
1. Si la **celda** (diseño, material, acabado) tiene `cost_cents` en la matriz (`lens_base_price`), esa cifra **reemplaza** a las reglas `lens_design` y `lens_material` (una sola línea `lens_design:<diseño>`): sv + poly = **6,48** es la celda stock sv/poly.
2. Si la celda no tiene costo (`null`): se suman las reglas `lens_design` + `lens_material`: prog-high + poly = 45 + 6 = **51,75** incluye 0,75 más (p. ej. otra línea por pedido o recargo); la composición exacta de esa venta no la pude ver sin sus datos.
3. Fotocromático y AR: siempre se **suman** por regla de clave exacta (pista 5).
4. Una celda con costo **0** también reemplaza a las reglas y queda «sin definir» (`lib/lens-cost.ts:58`): cuidado al borrar un costo dejándolo en 0 en vez de vacío.

**Veredicto:** correcto y consistente entre estado de resultados, Resumen (ahora con el acabado) y tablero. **Las reglas `lens_design`/`lens_material` del panel están vivas sólo como plan B**: si la celda tiene costo, editarlas **no cambia nada**; y el texto del panel dice «se suman según lo que eligió el paciente» (`i18n/admin-base.js:466`), que engaña. Propuesta: cambiar ese texto y marcar esas reglas «sólo si la celda no tiene costo». No lo toqué (decisión de producto).

### Pista 7 · Reglas de marca a 0

Orden real para la **montura** (`lib/costing.ts:700-790`): 1) costo de montura fuera de catálogo tecleado en caja; 2) costo por **modelo/SKU**: variación de **esa tienda** → fila maestra (edición del dueño o lista del proveedor) → lista compilada (`lib/frame-cost.ts:360, 530`); 3) regla `frame_sku`, y luego `frame_brand`; 4) desconocido.
Un modelo sin costo propio cuya marca tiene regla a 0 cae en el paso 3 y `lineFromRule` marca `undefined_cost: amount === 0` (`lib/costing.ts:500`): **se informa como «sin definir», no como 0 definido**, y cuenta en el aviso de incompletas. Por eso el Resumen muestra costo para Flexure, Grande y Peachtree (sus modelos están en la lista del proveedor, paso 2) y no para Millennial/Trendy/Simplylite/ProRx/estuches (modelos sin costo). **Veredicto: correcto**, cumple la norma «nunca 0 en silencio». Nota: el margen de esas ventas sí se muestra con costo de montura 0 (y la bandera de incompleta); es un margen **provisional**, correcto avisarlo. Una regla de marca a 0 con un modelo sin costo no se convierte nunca en margen del 100 % «válido».

### Pista 8 · Gastos fijos completos desde el día 1

Cálculo: cada gasto fijo cuenta **su mes entero** si el mes está dentro de su vigencia (`inValidity`, por mes, no por día; `lib/store-costs.ts:157`), con la frecuencia normalizada a mes (`MONTHLY_FACTOR`, `spreadCents` con redondeo acumulado para que el año sume exacto, :150) y los gastos compartidos repartidos entre tiendas por porcentaje o por ventas (`allocateShared`). `computePnl` los resta enteros (`lib/store-costs.ts:256`, `lib/financial-statement.ts:482`). **No hay prorrateo por días**, ni de ventas ni de gastos, ni siquiera en el mes de alta o baja de un gasto (un gasto que empieza el día 28 carga el mes completo). El panel no rotula el mes en curso como parcial.
**Veredicto:** correcto por diseño (es contabilidad mensual, y los cierres de meses completos cuadran). Lo engañoso es leer un mes **en curso** como si fuera un resultado.
**Propuestas (decide el dueño):** (a) rotular el mes actual «mes en curso: gastos completos, ventas hasta hoy»; (b) añadir una línea «gastos prorrateados a hoy» sólo informativa (fijos × días transcurridos / días del mes) sin tocar el resultado oficial; (c) mostrar el **punto de equilibrio** y las ventas que faltan; (d) prorrateo por días en alta/baja de un gasto (cambia cifras de meses ya cerrados: no hacerlo sin decidirlo).

### Pista 9 · Revisión general

- **Redondeos.** Ledger, tablero y comisiones: **centavos enteros** (`Math.round`, `allocateCents` y `allocateShared` con mayor resto para que las partes sumen exacto, `lib/sales-insights.ts`, `lib/store-costs.ts`). La comisión se redondea **por línea** igual en el estado de resultados (`lib/financial-statement.ts:127`) y en el tablero (`lib/sales-insights.ts:294`), y en SQL con `ROUND` (`lib/sales-analytics.ts`). El Resumen de costos, en cambio, trabaja en dólares con `round2` en cada paso y la comisión **por pedido** sobre otra base (bruto − impuesto − envío − comisión de cobro estimada): por definición no coincide al centavo con la del estado de resultados (rotular).
- **Descuentos y promociones.** El margen usa el precio **cobrado**: `sale_fact.total_cents` es el `unit_price` ya con descuento y promoción; el descuento se guarda aparte sólo como dato (`lib/sale-facts.ts:68`). Correcto.
- **Anuladas / borradas.** Salen de todo: tablero (`sale_fact.status = 'active'`, `lib/sales-analytics.ts:40`), estado de resultados (`lib/financial-statement.ts:805`), comisiones, comisión de cobro de la venta anulada (`sumFeesByStore`). El Resumen de costos excluye los pedidos terminales (cancelado). La venta anulada pasa a «voided» también si la orden se cancela (`lib/sale-facts.ts:166`). Una venta anulada **después** de cerrar el mes cambia ese mes al recalcular (no hay mes «congelado»): advertencia de proceso, no de código.
- **Saldos pendientes: ¿ingreso al vender o al cobrar?** Estado de resultados, tablero, comisiones y estado de cuenta (`pos-statement`): **al vender** (devengado, por fecha de venta). La **caja** (`cash-report`): **al cobrar** (por fecha de cada pago). Es coherente y está rotulado por pantalla. **Hueco:** el Resumen de costos y el tablero de pedidos excluyen como «pago pendiente» las órdenes sin ningún pago autorizado (`lib/order-status.ts:63, 87`): una venta de caja sin anticipo contaría en el estado de resultados y en el tablero pero **no** en el Resumen de costos. Propuesta: que el Resumen use el mismo criterio devengado que el resto (cambia cifras; decisión tuya).
- **Devoluciones / reembolsos.** Ventas de caja: se anulan completas (salen de todo). **Hueco web:** una orden web **reembolsada pero no cancelada** sigue como venta activa en el estado de resultados y el tablero (`lib/sale-facts.ts:166` sólo marca anulada si `order.status === "canceled"`), mientras el Resumen la excluye (`partially_refunded`/`refunded` = terminal). No hay modelo de devolución parcial: la «reserva del 3 %» es la única provisión. Propuesta: marcar como anulada/ajustada en `sale_fact` una orden web reembolsada; no lo hice porque cambia ingresos.
- **Comisiones.** Sobre venta neta sin impuesto, por línea, porcentaje del perfil → ficha del vendedor → defecto (`lib/commission-pct.ts`); coherente entre estado de resultados y tablero (`tests/accounting-audit.test.ts`).
- **Dos cortes de día por milisegundos** (`order.created_at` en tablero/Resumen frente a `pos_sale.created_at` en el resto): puede separar una misma venta en dos días sólo si ocurre a menos de ~200 ms de la medianoche; ya documentado en `tests/accounting-coherence.test.ts`.

---

## ARCHIVOS TOCADOS (todo en `apps/backend`; el panel y `package.json`/lockfiles sin tocar; sin git)

Código:
- `src/lib/board-dates.ts` (CRLF conservado) — día completo en la zona de la tienda.
- `src/api/admin/pos/sales/route.ts` — `from`/`to` inclusivos en hora de la tienda; error `bad_range`.
- `src/lib/costing.ts` — `own_frame` («Montura del paciente»), `OWN_FRAME_LABEL`, `labSurchargesByOrder`, `costSheetForOrder(…, labSurcharge?)`.
- `src/lib/order-board.ts` — la proyección lleva `own_frame` y `lens.finish`.
- `src/lib/financial-statement.ts` — lee `category` y marca la montura del paciente.
- `src/lib/sales-insights.ts` — quita la exención manual, usa `own_frame`.
- `src/api/admin/costing/summary/route.ts` — tienda, recargo, reglas por tienda.
- `src/api/admin/costing/orders/[id]/route.ts` (CRLF conservado) y `src/lib/gsheet-sync.ts` — pasan `toggles`.

Pruebas:
- Nuevas: `tests/board-dates.test.ts`, `tests/costing-summary-parity.test.ts`.
- Actualizadas: `tests/costing.test.ts` (la prueba que documentaba «montura del paciente = sin definir» se reemplazó; añadidas las de `labSurchargesByOrder`), `tests/order-board.test.ts`.

## VERIFICACIÓN
- `npx jest` completo: 113 suites pasan, **1 710 pruebas verdes**; sólo fallan las 3 que no arrancan por archivos ausentes en esta copia (`tenant-manifest`, `price-list-2026`, `price-matrix-v2-routes`).
- `npx tsc --noEmit -p .`: sin errores. ESLint de los archivos tocados: sin errores (1 aviso previo en `gsheet-sync.ts:1720`, ajeno).
- Panel: **sin cambios**, no hizo falta `vite build`.
