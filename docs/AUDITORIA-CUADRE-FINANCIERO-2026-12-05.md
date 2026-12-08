# T18 · Cuadre financiero: desglose auditable del costo y una sola cuenta

Fecha: 5-dic-2026. Servidor: `/home/claude/bk/apps/backend`. Panel: `/home/claude/store/apps/capri-storefront/src/admin`.
Método: lectura del código (Fase 1, escrita ANTES de cambiar nada), luego pruebas. **No tuve acceso a la base de datos real ni hice peticiones a servidores reales**:
las cifras de noviembre (142 ventas) vienen de la especificación y NO pude reproducirlas una a una. Donde digo «probable» es una deducción del código; al
final de cada causa dejo cómo comprobarla (la ruta nueva `GET /admin/finance/reconcile` lo hace en vivo).

---

## 0. La cascada única (definición fijada por el ingeniero principal)

| # | Línea | Es |
|---|---|---|
| 1 | Venta bruta | lo cobrado por artículos + envío, con impuesto |
| 2 | − Impuesto de ventas | |
| 3 | = Ingreso neto | |
| 4 | − Costo de lo vendido (**COSTO**) | SOLO materiales (montura, lente, fotocromático, AR, laboratorio, recargo de laboratorio, empaque y reglas fijas por pedido activas, y costos manuales de material del pedido) = lo que hoy es `materials` |
| 5 | = Ganancia bruta (y % sobre ingreso neto) | |
| 6 | − Gastos variables de venta | comisión del vendedor, comisión del cobro, reglas de porcentaje activas del dueño («Reserva para devoluciones»), variables manuales del mes (solo mes/tienda) |
| 7 | = Margen de contribución | |
| 8 | − Costos fijos | solo en el estado de resultados mensual |
| 9 | = Resultado | |

---

## 1. Pantalla → ruta del servidor → función que calcula → línea de la cascada

Fuente de las ventas: dos familias. **(A) tablero de pedidos de Medusa** (`scanBoardWindow`, `lib/order-board.ts:817`, filtra por `order.created_at`
dentro del día de la tienda y la UI excluye los pedidos «terminales»); **(B) `sale_fact`** (una fila por línea vendida; día = `sold_date_local`, solo
`status = 'active'`; `lib/sales-analytics.ts:45-47`).

| Pantalla del panel | Ruta | Función (archivo:línea) | Fam. | Qué muestra hoy → línea de la cascada |
|---|---|---|---|---|
| Rentabilidad (Costos → Rentabilidad / Ejecutivo → Costos) `Costs.jsx` `Profitability`, `ExecutiveCosts.jsx` | `GET /admin/costing/summary` | `api/admin/costing/summary/route.ts:41-121` → `computeCostSheet` (`lib/costing.ts:602`) → `summarizeCostSheets` (`:1038`) | A | `gross` = `order.total` (incluye envío) → **1**. `materials` → **4**. `percent_items` → parte de **6**. `commission` → **6** (da 0, ver (c)). `cost` = deducciones + materials + percent + commission (`costing.ts:881`) → **no es ninguna línea**: mezcla 4 con 6. `profit`/`margin` = gross − cost (`:525`, `:1110`) → **«ganancia» híbrida: no es 5 ni 7** |
| Detalle de un pedido, «Costo» / «Ganancia del dueño» (Pedidos) `AdminDashboard.jsx:244` `OrderCostMini` | `GET /admin/costing/orders/:id` | `api/admin/costing/orders/[id]/route.ts:38` → `costSheetForOrder` (`costing.ts:1236`) → `computeCostSheet` | A | `cost_total` (= materiales + porcentajes + deducciones por regla + comisión por registro de vendedor) y `margin` = bruto − cost_total → misma mezcla que Rentabilidad |
| Ficha de costo editable (`Costs.jsx` `OrderCostSheet`) | igual | igual | A | Líneas de la ficha + «cascada» propia del panel (`Waterfall`) calculada en el navegador |
| Ejecutivo → Resumen / Vendedores / Productos / por hora (`Executive*.jsx`, `ExecutiveHub.jsx`, `SalesBoard.jsx`) | `GET /admin/sales-analytics/insights` | `lib/sales-insights.ts` `salesInsights` (`:838`) → `lineEconomics` (`:185`) → `totalsOf`/`figures` (`:442`, `:422`) | B | `sales` = total con impuesto → **1** (sin envío web). `net` → **3**. `tax` → **2**. `cost` = materiales + `order_fixed` + recargo → **4**. `fee` → **6**. `commission` → **6**. `profit` = net − cost − fee − commission → **7 antes de reservas y manuales** (se llama «ganancia») |
| Lista de ventas con su margen | `GET /admin/sales-analytics/sales` | `orderEconomics` (`sales-insights.ts:828`) → `lineEconomics` | B | mismas columnas que arriba por venta |
| Mapa de inicio (start map) | `GET /admin/pos/start-map` | `lib/start-map.ts:575` → `lineEconomics` | B | idem insights |
| Estado de resultados de tienda | `GET /admin/store-costs/pnl?month=` `StoreCosts.jsx`, `StoreStatement.jsx` | `monthPnl` (`lib/store-pnl.ts:77`) → `loadLedger` + `ledgerOf` (`financial-statement.ts:350`) → `computePnl` (`store-costs.ts:256`) | B | `net_sales` → **3**, `cogs` → **4**, `payment_fees`, `commissions`, `variable_manual` → **6**, `contribution` (`:261`) → **7 sin reservas**, `fixed` → **8**, `result` → **9** |
| Estado de resultados contable (IRS) `FinancialStatement.jsx` | `GET /admin/finance/statement` | `financialStatement` (`financial-statement.ts:920`) → `statementOf` (`:577`) | B | `revenue` = 3 + envío; `cogs.total_all` (incluye reposiciones de «costos») → 4; `gross_profit` (:611) es otra «ganancia bruta» (resta `cogs.items`); `memo.gross_contribution` = «ganancia» de Ejecutivo; `net_income` → 9 |
| Desglose del PnL / reporte por categoría | `GET /admin/store-costs/breakdown`, `GET /admin/finance/category-report` | `lib/pnl-breakdown.ts:108`, `lib/category-report.ts:181` → `loadLedger` | B | mismo libro mensual |
| Vendedores / comisiones | `GET /admin/sellers/stats` | `sellerStats` (`lib/sellers.ts:866`) → `groupSellerStats`/`saleCommission` (`:756-808`); utilidad por venta vía `orderEconomics` | B | comisión → **6** (neto por línea, mismo redondeo) |
| Mis ventas (vendedor) | `GET /admin/sales-analytics/me` | `lineCommissionCents` (`sales-analytics.ts:~170`) | B | comisión SQL por línea (igual que Ejecutivo) |
| Informe de caja | `GET /admin/pos/cash-report` | `lib/cash-report.ts` | caja | **dinero cobrado por método**, no márgenes; no entra en la cascada (por diseño; no se tocó) |
| Hoja de Google (columnas «Costo»/«Margen» del pedido) | `lib/gsheet-sync.ts:1703` | `costSheetForOrder` → `cost_total`, `margin` | A | las mismas cifras híbridas de Rentabilidad; **no se cambió su valor** (exportación del dueño); queda como decisión (ver §6) |
| Exportaciones CSV/PDF del panel | cliente | `ExportMenu` sobre las mismas respuestas anteriores | — | heredan el rótulo de cada pantalla |

---

## 2. Los descuadres (a)–(f) de la especificación, con su causa

> Todas las cifras de esta tabla son las de producción que dio la especificación (nov-2026, 142 ventas). Las causas son deducciones del código.

### (a) Tres «ganancias» con el mismo nombre
- Rentabilidad / pedido: `margin = gross − cost_total` (`costing.ts:525`) = 22 931,43 − (6 221,46 + 687,95) = **16 022,02**. Mezcla materiales con una reserva y NO descuenta comisión ni cobro.
- Ejecutivo: `profit = net − cost − fee − commission` (`sales-insights.ts:295`) = **14 854,89** (línea 7 sin reserva y sin variables manuales).
- Estado de resultados: `contribution = net − cogs − (fees + commissions + variable_manual)` (`store-costs.ts:261`) = **14 749,89**, y después `result` (**6 040,89**) tras los fijos 8 709.
Cada una es una línea distinta de la cascada; ninguna pantalla las rotulaba por su nombre. La diferencia Ejecutivo − estado de resultados cuadra exacta con lo explicado en (b) y (e): 14 854,89 − 14 749,89 = **105,00** = 130,00 (variables manuales, solo en el estado de resultados) − 25,00 (cobro más bajo en el estado de resultados). Ejecutivo y estado de resultados coinciden en comisión (1 608,65) y en ingreso neto (22 931,30) y en costo (6 221,46).

### (b) Comisión del cobro 246,30 (Ejecutivo) vs 221,30 (estado de resultados): 25,00 exactos
Ambas usan el mismo dato (`pos_sale_payment.fee_cents`) pero **asignan el mes de forma distinta**:
- Ejecutivo suma las comisiones de TODOS los pagos de las ventas del periodo (por fecha de la **venta**): `saleFeesQuery` `sales-insights.ts:755-761`, usado en `lineEconomics` `:270`.
- El estado de resultados suma las comisiones de los pagos cuya **fecha de pago** cae en el mes local (`sumFeesByStore`, `financial-statement.ts:89-99`; consulta de pagos `:845-853`).
Una venta de noviembre cuyo saldo se pagó en diciembre (o un abono de octubre de una venta de noviembre) cae en meses distintos. Es la causa **probable** de los 25,00 (una comisión de 25,00 ≈ un cobro de ~860 con tarjeta al 2,9 %). Otras diferencias que también podrían sumar: el estado de resultados ignora pagos sin `establishment_id` (`:94-95`) y el Ejecutivo incluye los de cualquier tienda.
Para los pedidos **web** además las fórmulas difieren: Ejecutivo `round(order.gross × %) + fijo` sobre el total SIN envío (`sales-insights.ts:270`); el libro `round((gross + envío) × %) + fijo` (`financial-statement.ts:449`).
**¿Cuál es la correcta?** Para el costo de UN pedido (lo que se audita al hacer clic) la única consistente es la **por venta**: todas las comisiones de los pagos de esa venta, estén en el mes que estén; y la suma de pedidos del periodo = suma por venta. El estado de resultados por fecha de pago responde a otra pregunta (caja). **Decisión del dueño** (§6): fecha de venta (adoptada en `waterfall`) o fecha de pago.

### (c) Comisión de vendedor 0 en Rentabilidad y 1 608,65 en las otras
Causa (con alta confianza, coincide con el comentario del propio código):
1. Rentabilidad busca el vendedor con `o.seller_code` → `sellerByCode.get(...)` (`costing/summary/route.ts:73`, `costing.ts:1246`).
2. `seller_code` del tablero es `metadata.seller_code` (`order-board.ts:550`), que en una venta de **caja** NO se escribe a propósito: `lib/pos-data.ts:1498-1501` guarda `seller_id` y `staff_code` («NOT seller_code: ... es el vendedor de referidos»). Por eso toda venta de caja llega con `seller_code = null` y la ficha le calcula comisión 0.
3. Las otras pantallas leen `seller_id` y `seller_code` de `sale_fact` y resuelven el % con `commissionResolverOf` (`lib/commission-pct.ts:44-52`): perfil → registro de vendedor → % por defecto del dueño (`:21-38`). Ese % por defecto (`loadDefaultCommissionPct`) ni existe en la ficha.
Además la base es distinta: la ficha usa `net_base × %` (`costing.ts:864`, neto menos envío+impuesto+cobro por regla) y el libro `(total − impuesto)` por línea redondeado línea a línea (`financial-statement.ts:139`).

### (d) «Reserva para devoluciones» (3 %): costo en Rentabilidad y pedido, ausente en el estado de resultados
- La ficha suma toda regla `order_percent` activa (menos `payment_fee` y `profit_target`) como `percent_total` y la mete en `cost_total` (`costing.ts:853-881`).
- `ledgerOf` la excluye por diseño (comentario `financial-statement.ts:56-59`: «son presupuestos, no costos incurridos») y `lineEconomics` ni la mira (`sales-insights.ts:185`).
Valor en noviembre: 687,95 (3 % sobre una base ≈ 22 931,67; ver la nota de base en (g)).

### (e) Variables manuales (130) solo en el estado de resultados
`bucketSum(e,"variable")` → `variable_manual` (`store-pnl.ts:77`, `computePnl` `store-costs.ts:257`). Rentabilidad y Ejecutivo trabajan por pedido/línea y no leen `cost_item`. No son un error: es dato mensual/por tienda (los ítems «por venta» sí dependen de cuántas ventas hay en el mes: `financial-statement.ts:470-480`).

### (f) Bruto vs neto de impuesto con la misma etiqueta «ventas»
Rentabilidad `gross` = `order.total` (con impuesto y con envío); Ejecutivo `sales` = Σ `total_cents` con impuesto y **sin** envío; `net` = `sales − tax`; estado de resultados `net_sales`. En noviembre: 22 931,43 vs 22 931,30 → 0,13 de impuesto. Observación: la ficha de Rentabilidad dedujo 0 de impuesto (su `cost` = 6 909,41 = 6 221,46 + 687,95 exactamente, sin 0,13), mientras `sale_fact` registra 0,13: el impuesto de la ficha es `order.tax_total` de Medusa (`order-board.ts:572`), el de `sale_fact` es `metadata.tax_amount × cantidad` por línea (`sale-facts.ts` `factFromLine`). Dos fuentes de impuesto. No lo pude confirmar sin datos.


---

## 2b. Ampliación (evidencia de la venta Op2-000035 = pedido #151, total 243,00, cobrado 143,00 con tarjeta, saldo 100,00)

| Vista | Costo | Ganancia | Cómo se obtiene (código) |
|---|---|---|---|
| Detalle de venta del POS, «Para la dirección» | «Costo real» **66,19** | 176,81 (72,8 %) | el panel suma `cost + fee` en el navegador: `SaleDetailPanel.jsx:601` `costOf = cost + fee`. `cost` = 61,74 (materiales: montura 16,99 + lente prog-mid 34,75 + laboratorio 10,00) y `fee` = 4,45 = comisión registrada del pago de 143,00 |
| Pedidos (detalle) | «Costo» **69,03** | «Ganancia del dueño» 173,97 | `cost_total` de la ficha (`costing.ts:881`) = 61,74 + reserva 7,29 (3 % de 243,00, regla `reserva_devoluciones`) |
| POS «Comisión» **0,00** | | | `commission` de `lineEconomics` (`sales-insights.ts:294`): vendedor RR01 sin % en perfil ni en registro de vendedor y sin «comisión por defecto» → `resolveCommissionPct` devuelve null (`commission-pct.ts:21-38`) → 0. Es la **comisión del vendedor** (se rotula así) |

Confirmación de tu lectura: 66,19 = 61,74 + 4,45 es cierto, **pero el 4,45 no lo calcula el POS sobre el total**: es `pos_sale_payment.fee_cents`, fijado al registrar cada pago con `paymentFee(m, importe)` (`lib/pos.ts:589-590`, llamado en `pos.ts:648`) = `round(importe × fee_pct/100) + fee_fixed_cents` del **medio de pago** (`modules/pos/models/payment-method.ts:27-28`), sobre lo **efectivamente cobrado en ese pago** (143,00 × 2,9 % = 4,147 → 4,15 + 0,30 = **4,45**) y solo en los medios con tasa configurada (efectivo/Zelle = 0 si así están configurados). Esa ya es la forma contablemente correcta (devengo cobro por cobro, base = lo cobrado, solo medios que cobran). Lo que está mal es que (1) el panel lo suma dentro de «Costo» (`SaleDetailPanel.jsx:601`, KPI «Costo real», `ExecutiveHub.jsx:263` `realCost = cost + fee`, texto de ayuda `help.js:1597`), y (2) las demás vistas calculan la comisión de otro modo.

**Las dos fórmulas de comisión del cobro que existen**
| | Tienda (caja) | Web |
|---|---|---|
| Base | lo cobrado en cada pago (`amount_cents` del pago) | el total del pedido sin envío en Ejecutivo (`sales-insights.ts:270`); total + envío en el libro (`financial-statement.ts:449`) |
| Tasa / fijo | `fee_pct` y `fee_fixed_cents` de cada medio de pago (configuración de «Medios de pago»; por pago) | reglas de costo `order_percent:payment_fee` (% sobre el total, por defecto 2,9) y `payment_fixed` (fijo por pedido, por defecto 0,30), suma de las reglas activas |
| Cuándo | se graba al cobrar y no cambia si luego cambia la tasa | se recalcula en cada lectura con las reglas de hoy |
| Efectivo / Zelle | solo si el medio tiene tasa > 0 | no distingue medio: aplica a todo el pedido |
| La ficha del pedido (`costing.ts:682-694`) | **no usa lo registrado**: aplica las reglas web (si están activas) a TODO pedido, incl. tienda, sobre el total y no sobre lo cobrado | |
Por tanto el caso 246,30 vs 221,30 de (b) sigue explicado por la fecha (venta vs pago) y no por la fórmula de tienda; pero tu hipótesis es correcta en que la **ficha/Rentabilidad** usaría base total (no cobrado) si la regla estuviera activa (en noviembre no lo estaba: su costo no incluye deducciones).
**Propuesta contable adoptada en `waterfall`:** tienda = suma de las comisiones registradas de los pagos de la venta (devengadas sobre lo cobrado, por medio); web = regla de pasarela sobre lo que pagó el cliente. Queda como **decisión del dueño** si algún día la comisión web debe distinguir medios.

**Regla nueva (coordinador): «Costo» = solo materiales en TODA vista** (aquí 61,74). Reserva 7,29, comisión del cobro 4,45 y comisión del vendedor van aparte como gastos variables.

### Dónde aparece «costo» hoy y qué se hace (resumen; el estado final está en §8)
Pedidos `OrderCostMini`; ficha `OrderCostSheet`; Rentabilidad (filas y KPI) `Costs.jsx`; Ejecutivo KPI «Costo real» `ExecutiveHub.jsx:263/468`; Ejecutivo → Costos `ExecutiveCosts.jsx`; Tablero de ventas / lista de ventas (columna Costo) `SalesBoard.jsx`; detalle de venta del POS `SaleDetailPanel.jsx:745/939`; Vendedores (utilidad); estado de resultados / costos de tienda `StoreCosts.jsx`, `StoreStatement.jsx` (COGS); Reporte `report.js` («Costo real»); hoja de Google.

---

## 3. Otros descuadres hallados

| # | Hallazgo | Dónde | Efecto |
|---|---|---|---|
| g | **Base de las reglas de porcentaje**: la ficha las aplica sobre `net_base = gross − envío − impuesto − cobro por regla` (`costing.ts:853-856`), no sobre el ingreso neto. | `costing.ts` | Si hay regla de cobro o de envío activas la «reserva» cambia; en noviembre parece que ninguna estaba (el costo no incluye deducciones). |
| h | **Costo manual del pedido** (`metadata.cost_sheet`): lo honran la ficha y Rentabilidad; el libro y Ejecutivo lo ignoran (`sales-insights.ts:38-40`). Con `manual`, la ficha además ignora el recargo de laboratorio (`costing.ts:620-647`). | `costing.ts`, `sales-insights.ts`, `financial-statement.ts` | El mismo pedido tiene dos costos según la pantalla. La definición de hoy dice que el costo manual es costo de material del pedido: debe contar en todas. |
| i | **Conjunto de ventas distinto**: Rentabilidad deja fuera los pedidos «terminales» (cancelado, reembolsado total o parcial, **pago pendiente**; `order-status.ts:84-87` y `costing/summary/route.ts:68`); el libro y Ejecutivo solo dejan fuera las **anuladas** (`status='voided'`, `sale-facts.ts:185-189`). Una venta con saldo sin ningún pago, o con un reembolso parcial, entra en unas y no en otras. En noviembre las dos coinciden (142 ventas) pero es latente. | `costing/summary/route.ts:68` | Totales distintos con otro mes. |
| j | **Web**: el estado de resultados de tienda NO incluye pedidos web a menos que exista la tienda en línea (`financial-statement.ts:799-809`); Ejecutivo/Rentabilidad sí los incluyen siempre. | `store-pnl.ts` | Latente (nov. coincide). |
| k | **Envío web**: Rentabilidad lo cuenta en la bruta (`order.total`); `sale_fact` no tiene línea de envío, así que Ejecutivo no lo cuenta; el libro lo suma aparte como ingreso (`shipping_income`). La ficha además lo resta como «pass-through» (`costing.ts:660-667`) cuando existe la regla `shipping:actual`. | varios | Latente. |
| l | **Día y zona horaria**: todas cortan el día en la zona de la tienda (`board-dates.ts:parseBoardDate`, `sale_fact.sold_date_local`). Una sola grieta: el tablero filtra por `order.created_at` y los hechos por `pos_sale.created_at` (`sale-facts.ts:saleInstantOf`), unos milisegundos más tarde; a las 23:59:59.9 podría caer en días distintos. Despreciable. El cobro SÍ difiere por fecha de pago (ver (b)). | — | — |
| m | **Redondeos**: ficha redondea cada línea a centavos y cada regla porcentual por pedido; el libro y Ejecutivo redondean la comisión **por línea** (`Math.round`) y el cobro/fijo por venta repartido por mayor resto (`allocateCents`). El % de la reserva de la ficha se redondea por pedido. Las diferencias son de ±1 centavo por pedido. | — | Por eso la prueba nueva fija UNA regla de redondeo. |
| n | **Ventas con saldo**: cuentan íntegras como venta en B (`pos_sale.paid/balance` solo informa lo cobrado); en A cuentan si el pago está al menos autorizado. | — | Ver (i). |
| o | **Seguros**: la parte cubierta por la aseguradora forma parte del total de la venta; no se descuenta nada en ninguna pantalla. No es descuadre entre pantallas. | — | — |
| p | **Texto del panel**: dice que las reglas de lente y material «se suman» y que AR y fotocromático usan reglas; en realidad la celda de la matriz manda y las reglas son respaldo (`costing.ts:791-813`), y el costo de Tratamientos manda sobre la regla de AR/fotocromático (`:827-835`). | `i18n/parts/costs.js` | Se corrige en la Fase 3. |

---

## 4. Verificación numérica de la tabla de noviembre con la cascada

Con los valores de la especificación y SIN inventar nada:

- Ingreso neto 22 931,30; costo de lo vendido (cogs) **6 221,46** (los tres caminos coinciden) → Ganancia bruta **16 709,84** (72,87 %).
- Variables (según el camino): cobro 246,30 (venta) / 221,30 (pago), comisión 1 608,65, reserva 3 % ≈ 687,95, manuales 130 (solo mes).
- Contribución **canónica** (cobro por venta, reserva incluida, sin manuales) = 16 709,84 − 246,30 − 1 608,65 − 687,95 = **14 166,94** (el paso intermedio 14 854,89 coincide con el «profit» de Ejecutivo). Con los manuales del mes (estado de resultados): 14 036,94; y el resultado tras fijos 8 709: 5 327,94. Si el cobro fuera el del estado de resultados (221,30) saldría 14 191,94 antes de manuales. Estas son las cifras que la ruta nueva debería reproducir; **no pude verificarlas contra la base** (la base real de la reserva podría variar unos centavos por redondeo por pedido).

---

## 5. Lo que se propone corregir (Fase 2) y lo que NO

Corregir (cálculo, no negocio): una sola fórmula de comisión del cobro (por venta; web con la fórmula del libro sobre lo que pagó el cliente incl. envío), una sola de comisión de vendedor (perfil → registro → defecto; neto por línea redondeado por línea; también en la ficha y Rentabilidad), reglas de porcentaje y costo manual en TODOS los caminos, envío web en la bruta de todos. Nuevo bloque `waterfall` en cada respuesta; los campos antiguos **no cambian de valor** y se marcan obsoletos.
NO corregir sin dueño: ver §6 (todas las decisiones de negocio).

## 6. Decisiones del dueño (no inventadas)

1. **Comisión del cobro: ¿por fecha de venta o por fecha de pago?** `waterfall` usa por venta (única que cuadra por pedido). El campo viejo `payment_fees` del estado de resultados sigue por fecha de pago.
2. **Base de las reglas de porcentaje** («reserva»): se usó el ingreso neto (línea 3). La ficha vieja usa neto − envío − cobro por regla; coinciden mientras no haya reglas de envío ni de cobro activas.
3. **¿La reserva del 3 % es un gasto de venta (línea 6) o una provisión que no debe restar del resultado?** Se siguió la especificación (línea 6). Si el dueño además carga el alquiler como «porcentaje» y como gasto fijo, se duplicaría.
4. **Pedidos con reembolso parcial o pago pendiente**: ¿cuentan como venta? Rentabilidad hoy NO; los libros SÍ. No se tocó el conjunto; `reconcile` lista las ventas que difieren.
5. **Pedidos web sin tienda en línea** en el estado de resultados.
6. **Columnas «Costo» y «Margen» de la hoja de Google**: siguen con las cifras viejas (mezcla).
7. **Costo manual del pedido**: ahora cuenta como costo de materiales en todos los caminos (según la definición dada).

## 7. Lo que no se verificó

Todo lo que dependa de datos reales: la causa exacta de los 25,00 del cobro, de los 0,13 de impuesto y que la reserva sea 3 % de la base del ingreso neto. La ruta `GET /admin/finance/reconcile` los separa en vivo (lista las ventas cuyo cobro cambia de mes, las ventas fuera del conjunto común y las diferencias de impuesto).


## 8. Qué se corrigió

Servidor (`/home/claude/bk/apps/backend`): cascada única en `lib/finance-waterfall.ts` (pura) y `finance-waterfall-data.ts` (datos); la usan la ficha del pedido (`GET /admin/costing/orders/:id`), el resumen de Rentabilidad (`/admin/costing/summary`), Insights/POS (`sales-insights.ts`) y el libro/estado de resultados (`financial-statement.ts`, `store-pnl.ts`). «Costo» = solo materiales; comisión del cobro, del vendedor, reservas y manuales son gastos variables con nombre propio. Nueva ruta de verificación en vivo `GET /admin/finance/reconcile`. Campos viejos intactos (marcados OBSOLETE en comentarios); solo se añadieron `waterfall`, `cogs`, `cogs_by_type`, `basis*`, `unit`.

Panel (`/home/claude/store/apps/capri-storefront/src/admin`): componente único `CostBreakdown.jsx` (+ `cost-breakdown.css`), textos `i18n/parts/cost-breakdown.js` (57 claves es = 57 en, registrado el último en `ADMIN_PARTS`). Rótulos unificados: Costo, Ganancia bruta, Margen de contribución, Comisión del vendedor, Comisión del cobro, Reserva para devoluciones. Texto de `adm.cost.g.lenses.hint` corregido (la regla es respaldo; AR/fotocromático mandan con el costo de Tratamientos). El POS ya no suma `cost + fee` (era el 66,19).

## 9. Pruebas con números

- Servidor: `tsc` limpio; jest completo 121 suites pasan, 1823 pruebas; fallan solo las 3 suites que ya fallaban antes (tenant-manifest, price-matrix-v2-routes, price-list-2026).
- `tests/finance-waterfall-parity.test.ts` (8 pruebas): las mismas 6 órdenes pasan por Insights, libro y ficha del pedido; coinciden al centavo en bruto, impuesto, neto, costo, ganancia bruta, comisión, cobro, reserva y contribución. Valores calculados a mano: bruto 792,00, impuesto 7,00, neto 785,00, costo 31,00+21,00+39,00+1,00+31,00+25,00. Caso Op2-000035: costo 61,74, cobro 4,45, reserva 7,29, comisión 0, costo viejo de Pedidos 69,03.
- Panel: `vite build` correcto. Playwright (Chrome, API simulada, servidor `vite preview` iniciado y cerrado por PID, sin servidores reales) con la pantalla Rentabilidad: se abre el desglose desde la fila (pedido) y desde la tarjeta (agregado), en 390x844 y 1280x800. Pedido: suma de líneas 67,00 = costo del desglose $67,00 = costo de la fila; agregado: suma por tipo 67,00 = $67,00; sin avisos de descuadre, 1 línea «sin definir» en ámbar, sin desbordamiento horizontal. Capturas en `/home/claude/store/shots/t18/` (rentabilidad-*, desglose-pedido-*, desglose-agregado-*).

## 10. Verificación del panel y vistas con «costo» (regla 4)

| Vista | Archivo | Desglose |
|---|---|---|
| Pedidos (mini ficha del detalle) | AdminDashboard.jsx `OrderCostMini` | Sí (pedido) |
| POS: detalle de venta, tarjeta COSTO (2 lugares) | SaleDetailPanel.jsx | Sí (pedido) |
| Rentabilidad: filas | Costs.jsx | Sí (pedido) |
| Rentabilidad: tarjeta de total | Costs.jsx | Sí (agregado) |
| Ficha de costo del pedido: subtotal y cascada | Costs.jsx | Sí; cascada leída de `waterfall` |
| Analítica (tablero de ventas): tarjeta Costo | SalesBoard.jsx | Sí (agregado) |
| Resumen ejecutivo: KPI Costo | ExecutiveHub.jsx | Sí (agregado) |
| Resumen ejecutivo > Costos: KPI Costo | ExecutiveCosts.jsx | Sí (agregado) |
| Pedidos de tienda: columna y total | StoreOrders.jsx | Sí en filas; el total solo corrige la cifra |
| Lista POS: columna Costo | PosSales.jsx | Solo cifra corregida (sin botón) |
| Estado de resultados (COGS del mes) | StoreCosts.jsx | Sí (agregado del mes: por tipo y por pedido); el desglose por celda ya existía (PnlBreakdown) |
| Vendedores | SellerPanel.jsx | No muestra costo; sin cambio |

Limitaciones: (1) en ExecutiveHub, ExecutiveCosts y Rentabilidad la tarjeta de costo dejó de ser un botón de navegación (para no anidar botones); (2) la acción «Definir» de las líneas sin definir no está conectada en el modal (solo aparece «sin definir»); (3) la Ganancia objetivo y el precio sugerido de la ficha siguen con las cifras viejas (decisión del dueño); (4) solo Rentabilidad se probó en el navegador; las demás vistas compilan pero no se abrieron con Playwright; (5) el modal agregado de Analítica y del hub se compara con el costo mostrado y avisa si no coincide (filtros distintos pueden dar aviso legítimo).

## 11. Antes → después

Venta Op2-000035 (pedido #151; total 243,00; cobrado 143,00 con tarjeta):

| Pantalla | Antes | Después | Por qué |
|---|---|---|---|
| POS «Costo real» → «Costo» | 66,19 | 61,74 | ya no suma el cobro (4,45) |
| Pedidos «Costo» | 69,03 | 61,74 | la reserva (7,29) pasa a gasto variable |
| POS «Ganancia» → «Ganancia bruta» | 176,81 (243−66,19) | 181,26 | neto 243,00 − costo 61,74 |
| Pedidos «Ganancia del dueño» → «Ganancia bruta» | 173,97 (243−69,03) | 181,26 | idem |
| Comisión del cobro | dentro del costo | 4,45 | línea variable propia |
| Reserva para devoluciones | dentro del costo | 7,29 | línea variable propia |
| Comisión del vendedor | 0,00 | 0,00 | RR01 sin % configurado y sin % por defecto: no se inventó |
| Margen de contribución | no existía | 169,52 | 181,26 − 4,45 − 7,29 |

Noviembre completo: con la cascada el costo es 6 221,46 en todas las pantallas; ganancia bruta 16 709,84 (72,87 %); contribución canónica 14 166,94 (cobro 246,30, comisión 1 608,65, reserva ≈ 687,95, sin manuales). Esas cifras salen de la tabla de la especificación y no pude reproducirlas contra la base (sin datos). Qué cambia en cada pantalla: las que sumaban cobro/reserva al costo bajan el costo y suben la ganancia en esa cantidad; el estado de resultados conserva su cobro por fecha de pago (decisión 1 de §6), de ahí que su contribución difiera de la canónica hasta que el dueño decida.
