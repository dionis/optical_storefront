# Contabilidad del panel (estado final, 6-dic-2026)

Para quién: el dueño, el contador y quien mantenga el servidor. Explica **de dónde sale cada cifra de dinero**, qué reglas del dueño la fijan, qué tan completa es la contabilidad que el sistema lleva y qué le falta. Nada aquí se calcula en el panel: todo sale del servidor (`bk/apps/backend/src/lib/`).

## 1. La cuenta única (T18 · T19 · T21)

Toda pantalla que muestra ventas, costo, comisiones, ganancia o margen toma sus cifras de **un solo módulo**: `lib/finance-waterfall.ts` (puro, en centavos enteros). La misma venta da la misma cifra en todas partes (prueba: `tests/finance-waterfall-parity.test.ts`).

| Línea | Qué es | De dónde sale |
|---|---|---|
| 1 Venta bruta | Lo cobrado por artículos y envío, con impuesto incluido | Hechos de la venta (`sale_fact`, pedido, venta de caja) |
| 2 − Impuesto de ventas | La parte de impuesto de la venta | Tasa de montura de la configuración (`frame_tax_rate`) y reglas de «Productos y precios → Reglas» |
| 3 = **Ingreso neto** | 1 − 2 | |
| 4 − **Costo de lo vendido** | SOLO material: armazón, lente, tratamientos (antirreflejo, fotocromático), laboratorio, empaque, reglas fijas por pedido, recargo de laboratorio, **artículos «por venta» de la tienda** (estuche, paño, bolsa: T19) — o el costo manual que el dueño puso al pedido, que **reemplaza** lo calculado | `lib/costing.ts`, `lib/store-per-sale.ts`, costos de celda y de tratamiento |
| 5 = **Ganancia bruta** | 3 − 4 | |
| 6 − **Gastos variables** | Comisión de vendedores + comisión del cobro + reglas de % del dueño (p. ej. «Reserva para devoluciones» 3 % del ingreso neto) + variables manuales | `commission-pct.ts`, pagos registrados / tarifa de la pasarela (web), reglas del dueño |
| 7 = **Margen de contribución** | 5 − 6 | |
| 8 − **Gastos fijos del mes** | Renta, nómina, servicios… por categoría | Solo existen a nivel de tienda y mes (`store-month-statement.ts`) |
| 9 = **Resultado del mes** | 7 − 8 | |

Reglas que fija el dueño y que cambian las cifras:

- **Comisión del vendedor**: perfil de la persona → ficha del vendedor → % por defecto del dueño (`commission-pct.ts`). Se calcula sobre el ingreso neto.
- **Comisión del cobro**: web = % de lo pagado + tarifa fija de la pasarela; caja = la registrada en cada pago.
- **Reglas de porcentaje** (pestaña Productos y precios → Reglas y comisiones): se aplican sobre el ingreso neto de cada pedido y se redondean por pedido (`percentRuleCents`). La «Reserva para devoluciones» (3 %) es una de ellas, **no** una partida manual.
- **Costo de la montura por tienda**: un interruptor por tienda; apagado, la montura deja de ser costo allí (p. ej. tiendas de consignación).
  - **Dónde está el interruptor** (F11 · parte 0, 6-dic-2026): (1) en **Productos y precios → Monturas**, en la cabecera de cada tienda, bajo su nombre («Costo de montura: se cuenta / no se cuenta»); (2) en **Reglas y comisiones**, tarjeta de arriba **«Qué cuenta como costo en cada tienda»**, fila «Costo de la montura» con un interruptor por tienda (también con «Todas las tiendas» elegido; ya no sale «—»). Los dos escriben lo mismo (`POST /admin/pricing/costs/toggle { kind:"rule", ref_id:"frame_cost:all", store, enabled }`) y se mueven al instante.
  - **Qué hace**: solo decide si el costo de la montura cuenta como costo de lo vendido EN ESA tienda (costo de lo vendido, ganancia y estado de resultados). No cambia precios ni lo que paga el cliente.
  - **Aviso de incoherencia** (solo lectura, no apaga nada): si en una tienda todas las monturas están descontinuadas, ocultas, apagadas para la cadena o a precio 0 y su costo se está contando, sale «En esta tienda no se vende ninguna montura, pero su costo se está contando» con el botón «No contar». Lo decide la persona; el servidor deja en la bitácora quién y cuándo.
- **«Se cobra»** por regla y tienda: si un costo por venta se carga en esa tienda.
- **Costo manual del pedido** (`order.metadata.cost_sheet`): sustituye los materiales calculados; los gastos variables siguen.
- **Redondeo web** (5-dic-2026): los precios de la tienda en línea terminan en .00 o .50; cada parte se redondea por separado (`lib/web-rounding.ts`). Las cajas físicas conservan los centavos exactos.
- **Fotocromático en bifocales** (T16): solo en la web, solo si la receta cumple la regla de `lib/web-photo-rule.ts`.

**Reparto sin perder un centavo**: `allocate` (mayor resto) reparte un total entre partes de modo que la suma de las partes es exactamente el total.

## 2. El juez: `GET /admin/finance/reconcile`

Compara, al centavo, el Ejecutivo, los pedidos y el libro. La pantalla **Cuadre** (solo dueño y superadmin) lo muestra por cifra y la franja «Cuadra ✔ / No cuadra ✖ (ver)» del Ejecutivo y de las pantallas de dinero reutiliza la misma lectura. Si una pantalla no cuadra con el juez, es un defecto: se registra y se corrige en el servidor.

Otras comprobaciones internas: `checks` de `store-accounts.ts` (Σ cuentas de una sección = total de la sección del estado), `reconciliation` de `store-month-statement.ts` (contra `monthPnlOf` y la cascada), línea «Ajuste de cuadre» del Libro diario.

## 3. Plan de cuentas (T21, fijo — los códigos nunca cambian)

| Cuentas | Sección | Contenido |
|---|---|---|
| 4100 | Ingresos | Ventas netas |
| 5100 · 5200 · 5300 · 5400 · 5500 · 5600 · 5800 · 5900 | Costo de lo vendido | Armazones · Lentes · Fotocromático · Antirreflejo · Laboratorio y taller · Materiales por venta · Ajuste de costo a mano · Otros |
| 6100 · 6200 · 6300 · 6900 | Gastos variables | Comisión de vendedores · Comisión de tarjeta · Reglas de porcentaje · Otros variables a mano |
| 7100 … 7900 | Gastos fijos | Una cuenta por categoría del dueño, de 10 en 10 desde 7100: renta, mantenimiento, servicios, sueldos y nómina, seguros, licencias, suscripciones, equipo, suministros, envíos, reparaciones, remakes y garantías, contabilidad; «Otros gastos fijos» = 7900 |

Base de cada cuenta: **devengado** (lo que el período consumió o ganó). `cash_due` = «a pagar según calendario» (partidas por frecuencia y fecha de inicio). **Nada se llama «pagado»**: el sistema no registra pagos reales a proveedores.

## 4. Pantallas de dinero y qué lee cada una

| Pantalla | Ruta del servidor | Módulo que calcula |
|---|---|---|
| Ejecutivo | `/admin/pos/start-map`, `/admin/sales-analytics/*`, `/admin/order-board` | `start-map.ts`, `sales-insights.ts` |
| Resultado por tienda (`storecosts`) | `/admin/store-costs/pnl`, `/admin/store-costs/breakdown` | `store-pnl.ts`, `pnl-breakdown.ts` |
| Estado de cuenta (`statement`) | `/admin/store-costs/statement`, `/accounts`, `/accounts/:code` | `store-month-statement.ts`, `store-accounts.ts` |
| Libro diario (`journal`) | `/admin/store-costs/journal` | `journal.ts` |
| Contabilidad por categorías (`finreport`) | `/admin/finance/category-report`, `/admin/finance/statement` | `financial-statement.ts` |
| Rentabilidad (`costs`) | `/admin/costing/summary`, `/admin/costing/orders/:id` | `costing.ts`, `finance-waterfall-data.ts` |
| Antigüedad de cobros | `/admin/finance/receivables-aging` | `receivables-aging.ts` |
| Descuentos y anulaciones | `/admin/finance/discounts-voids` | `discounts-voids.ts` |
| Cuadre | `/admin/finance/reconcile` | todos los anteriores |
| Caja y depósitos | `/admin/pos/cash-sessions`, `/admin/pos/cash-deposits*` | `cash-deposit.ts`, `cash.ts`, `cash-report.ts` |

## 5. Ejemplo numérico (mundo simulado, mes 2026-11, todas las tiendas)

| Línea | Valor |
|---|---|
| Ingreso neto | 23,110.00 |
| Costo de lo vendido | 6,080.20 |
| Comisión del cobro / de vendedores | 556.94 / 772.19 |
| Reserva para devoluciones (3 %) | 693.30 |
| **Margen de contribución** | **15,007.37** |
| Gastos fijos (propios 8,989.67 + compartidos 92.94) | 9,082.61 |
| **Resultado del mes** | **5,924.76** |
| Punto de equilibrio | 13,369.00 |

(Antes de F4 la reserva no se restaba y el resultado salía 6,618.06; la única diferencia autorizada fue esa reserva.) Datos de prueba, no del negocio.

## 6. Cobertura: qué lleva el sistema y qué no (mapa del auditor, F1, actualizado)

| Área | Estado | Notas |
|---|---|---|
| P&L por tienda y consolidado (devengado) | Existe | Estado de cuenta, Resultado por tienda, Rentabilidad, Contabilidad por categorías: cuatro presentaciones de la misma cascada |
| Cuadre entre pantallas | Existe (F3) | Pantalla Cuadre |
| Punto de equilibrio | Existe, una fórmula (FC-3) | `breakEvenCents` en `store-costs.ts` |
| Libro diario | Existe (FC-8) | Partida simple de cuentas de resultados (no es libro mayor ni balance) |
| Antigüedad de cuentas por cobrar | Existe (FC-2) | Pacientes y, aparte, aseguradoras |
| Descuentos y anulaciones | Existe (FC-7) | Por vendedor, tienda y mes |
| Depósitos del efectivo de caja | Existe (FC-6) | Papeleta por sesión cerrada; informe contado vs depositado. **No** hay conciliación bancaria |
| Fechas en la zona de la tienda | Existe (FC-4) | Una venta de las 19:00 ya no cambia de día |
| Impuesto de ventas por jurisdicción | **Parcial** | Una sola tasa de montura (`frame_tax_rate`), no por condado/estado; sin declaración mensual (TX vs FL) |
| Comisiones pagadas | **Parcial** | Devengadas sí; pagadas solo para referidos |
| Reembolsos / anulaciones | Parcial | Sin nota de crédito |
| Reclamos a seguros | Parcial | Sin ciclo enviado/pagado/rechazado |
| Cuentas por pagar y pagos a proveedores | **Falta** | `cost_item.vendor` es texto libre; «Pagos del mes» es un calendario, no pagos reales |
| Compras e inventario | **Falta** | El costo es estándar al vender: sin existencias, mermas ni rotación |
| Nómina | **Falta** | Solo las categorías de costo «Sueldos y nómina». **No se encontró ningún módulo cifrado de nómina** en el panel ni en el servidor revisado; el programa lo menciona: confirmar con el dueño dónde está |
| Presupuesto vs real; conversión | **Falta** | Hay meta de ventas por vendedor y objetivo de ganancia del 30 % en Rentabilidad |
| **Cierre de período** | **Decidido: no se cierra** (dueño, 6-dic-2026) | Los meses no se congelan. Un ticket atrasado entra en el mes de su fecha; el estado mensual lo marca «Mes abierto» y lista las «Entradas posteriores al mes» (`late_entries`, solo lectura). Cambiar una regla de costo sigue reescribiendo el pasado, a propósito |
| Balance general | **Falta** | Sin activos, pasivos ni patrimonio |
| Exportación para el contador | Parcial | PDF/Excel/CSV por categoría fiscal (IRS `tax_category`) y libro diario; falta formato de asientos tipo QuickBooks |
| Pista de auditoría | Parcial | Bitácora «Cambios» y «Operaciones»; sin «valor anterior → nuevo» legible en reglas de costo y precio |

Las brechas ordenadas por riesgo y las decisiones que dependen del dueño están en `PENDIENTES.md`.

## 7. Incoherencias de nombre que quedan (y cómo se leen)

- «Ganancia bruta» (después del costo de lo vendido) ≠ «Margen de contribución» (después de variables) ≠ «Resultado del mes» (después de fijos). En Rentabilidad, «Ganancia del dueño» (`adm.cost.ownerProfit`) es un nombre histórico del residuo.
- En el Panel de ventas y en Vendedores, la ganancia de las series se rotula «**Antes de reserva**» porque el servidor aún no manda el `waterfall` por fila.
- El Estado de tienda con «Todas las tiendas» muestra una sección por tienda física; el Estado de cuenta ofrece «Consolidado».
- Las cifras del simulador (p. ej. Venta bruta $29,660 del Ejecutivo del 1-nov al 5-dic frente al Ingreso neto $5,985 de diciembre) **no son comparables**: rangos distintos y datos de prueba.

## 8. Meses abiertos y tickets atrasados (F10, 6-dic-2026)

**Decisión del dueño: los meses no se congelan.** No hay bloqueo de período en el servidor ni en el panel. Una venta con fecha de un mes ya pasado (`sold_on` en `POST /admin/pos/sales`, hasta el límite de días atrás de la tienda) cuenta en ese mes en el estado de resultados, la contabilidad por categorías, las ventas de caja y el libro diario. El cobro entra en la caja del día de la venta, o en la de hoy si se elige «Hoy» (`money_on`).

- **Qué mes es:** siempre el mes en hora de la tienda (America/Chicago), con las utilidades que ya existían (`localParts`, `zonedInstant`).
- **Entradas posteriores al mes** (`late_entries` en `GET /admin/store-costs/statement`, también consolidado): ventas cuyo día de registro cae en un mes posterior al de su fecha. Informativo y de solo lectura; no cambia ninguna cifra. Las ventas anuladas se listan marcadas y no suman al conteo ni a los totales (`voided_count` las cuenta aparte). `days_late` cuenta desde el último día del mes. Máximo 200 filas. Si la lectura falla, el campo viene `null` y el estado sigue igual.
- **Cifras:** bruto y neto salen de `sale_fact` (ventas activas); si no hay fila, del total de la venta.
- **Panel:** «Agregar ticket atrasado» (Estado mensual, Partidas, Contabilidad por categorías con un solo mes, Ventas de caja) abre Nueva venta con la fecha del último día del mes mostrado (hoy si es el mes actual). La franja «Ticket con fecha…» se ve en todos los pasos; «Cambiar» abre la misma tarjeta de fecha, con «Mes pasado» y un selector de 12 meses.

## 9. «Ahora mismo»: qué cuenta cada casilla y qué no (F14, 6-dic-2026)

Las ocho casillas de la franja del Ejecutivo **no dependen del período** (son «ahora») y siguen el filtro de tienda y el alcance del rol. La cifra de cada casilla y la lista de la ventana de detalle salen de **una sola función** (`lib/start-map.ts`: `nowSetsOf` → `nowFigureOf`); `GET /admin/pos/start-map/detail?kind=…&store=…` devuelve esas mismas filas, con `count` y `amount_cents` idénticos a la cifra de la franja. Todo en centavos, días en hora de Texas (America/Chicago).

| Casilla (`kind`) | Cuenta | No cuenta | Cifra (`count` / `amount_cents`) |
|---|---|---|---|
| **En laboratorio** (`lab`) | Venta de caja **completada**, no entregada, cuyo pedido aún no llegó a «listo/enviado» (etapa confirmado o laboratorio; si el pedido no se pudo leer, cuenta aquí: lado conservador). **Más** los pedidos web pagados en confirmado o laboratorio (últimos 120 días, máx. 200) | Anuladas; pedido cancelado o reembolsado; ya entregadas; pedidos web entregados, cancelados o sin pagar | N.º de ventas / **valor** de esas ventas (`total_cents`). `balance_cents` = lo que aún deben (la web no debe nada) |
| **Por entregar** (`to_deliver`) | Completada, no entregada, con el pedido ya en etapa «listo» o posterior; más pedidos web empacados o en camino | Lo mismo que arriba | N.º de ventas / valor; `balance_cents` = «por cobrar» |
| **Atrasados** (`overdue`) | Venta **completada con saldo > 0** cuya fecha prometida ya pasó (`promised_on < hoy`), entregada o no | Saldo cero; sin fecha prometida; promesa de hoy o futura; anuladas | N.º de saldos / **suma de saldos** |
| **Dinero en la calle** (`street`) | Toda venta **completada con saldo > 0** (entregada o no) en las tiendas que la persona puede cobrar | Saldo cero; anuladas; seguros (el saldo del cliente no incluye lo que debe la aseguradora) | N.º de saldos / suma de saldos |
| **Por aprobar** (`approvals`) | Descuentos pendientes de decisión del dueño (`status = pending`) y **no vencidos** | Aprobados, rechazados, usados, vencidos | N.º de solicitudes / suma de lo que piden perdonar (lista − precio acordado) |
| **Cajas abiertas** (`open_tills`) | Cajas de tienda sin `closed_at` | Cajas cerradas (con o sin diferencia por aprobar) | N.º de cajas / efectivo que su libro espera ahora (apertura + entradas − salidas) |
| **Ventas de ayer** (`yesterday`) | Pedidos con línea vendida AYER en hora de la tienda (`sale_fact.sold_date_local`), activos | **Anuladas**; el día cambia a las 00:00 de Texas, no a las 00:00 UTC | N.º de pedidos / suma de sus líneas (impuesto incluido) |
| **Ventas de hoy** (`today`) | Igual, con el día de hoy en hora de la tienda | Igual | Igual |

Alcance por rol (igual que la franja): dueño y superadmin todo (`store` acota a una tienda o a la web); supervisor y encargado, sus tiendas (la web y otras tiendas dan 403 `forbidden_store`); vendedor, sus propias ventas en laboratorio/ayer/hoy y sus propias aprobaciones, más los saldos y las cajas de su tienda. «Días en la etapa» se cuenta desde la última vez que el historial de etapas del pedido registra la etapa actual; si no la registra (etapa deducida), desde que se hizo la venta. Los nombres de pacientes son datos personales: el panel guarda esta respuesta solo en memoria.

### Cascada por fila (F14)

Cada fila de cada dimensión de `GET /admin/sales-analytics/insights` (`rows` y `breakdowns[dim].rows`: vendedor, tienda, producto, marca, categoría, diseño/material/fotocromático/AR de lente, terminal), cada punto de la serie (`series[].waterfall`) y el total llevan `waterfall` (la cascada de la sección 1; los gastos fijos no se reparten por fila). Los redondeos (comisión por línea, reglas de %, tarifa, envío, costo manual, artículos «por venta») se reparten por mayor resto entre las líneas de cada pedido **antes** de agrupar: la suma de las filas de una dimensión (más `rest`, los grupos que pasan de 100 filas) es la cascada total del período, al centavo. `payment_method` no es una partición (una venta pagada de dos maneras cuenta en ambos métodos): `partition: false`. El Cuadre compara además la suma por vendedor con el total (`paths.insights_by_seller`).

## 10. F16 (6-dic-2026): una sola «aprobación pendiente» y las listas que faltaban para desglosar al centavo

Todo es **solo lectura y aditivo** salvo el punto 1 (corrección pedida). Ninguna migración, escritura ni permiso nuevo. Dólares con 2 decimales salvo donde se dice «centavos».

**1. Aprobación pendiente = `status` pending Y no vencida.** Una sola función (`isLiveApproval`, `lib/pos-data.ts`) la define; la usan Estado de tienda (`pending.approvals` y el aviso «aprobaciones pendientes»), la franja «Ahora mismo» (`start-map`, y su detalle `kind=approvals`) y `GET /admin/pos/discount-approvals?status=pending`. Antes Estado de tienda contaba también las vencidas (decía 1 y la franja 0). Sin filtro de estado la lista de aprobaciones sigue devolviendo las vencidas, y cada fila lleva `expired: boolean` (`true` = venció sin usarse; su `status` se muestra como `expired`). Aprobar una vencida ya se rechazaba (409 `approval_expired`: la sentencia lleva `expires_at > now()`); no se cambió.

**2. Estado de tienda (`GET /admin/store-status`, `status.pending`).** `void_rows` y `insurance_rows` salen de la MISMA lista en memoria de la que sale la cifra: `void_rows.length === voids` e `insurance_rows.length === insurance_claims` siempre.
- `void_rows[] = { sale_id, number, display_id|null, total, requested_at, seller_name|null }` — ventas completadas con anulación pedida y aún no confirmada, la más antigua primero. Dólares.
- `insurance_rows[] = { claim_id, sale_id, number|null, display_id|null, insurer, amount_due, status, created_at }` — reclamaciones `pending` o `submitted`, la más reciente primero. `amount_due` = lo que cubre la aseguradora (`covered`), dólares. Sin datos de salud ni de receta.
- `insurance_amount` = Σ `amount_due` de `insurance_rows`. **Diferencia con el `insurance_due` de arriba:** `insurance_due` es una suma SQL de todas las reclamaciones abiertas de la tienda (no depende del período; el nombre `month` solo viene de que se lee del resumen del mes), sin tope; las filas salen de `listClaims`, que lee a lo sumo las 500 más recientes. Coinciden salvo que la tienda tenga más de 500 abiertas.
- Límite conocido (ya existía): `voids`, `with_balance` y `ready` se calculan sobre las 300 ventas completadas más recientes de la tienda.

**3. Ventas por pedido (`GET /admin/sales-analytics/sales`).** Cada fila añade `tax` (impuesto de la venta) y `contribution` (margen de contribución, línea 7 de la cascada, = `waterfall.contribution`; `null` sin permiso de ganancia, igual que `profit`). `discount` ya existía y es la misma definición que `summary.current.discount` (Σ `discount_cents`). `tax` y `discount` no se ocultan a nadie: no son costo. El envío que pagó un cliente web está dentro de `contribution` (la cascada parte de la venta bruta + envío) pero no dentro de `total` ni `net`.
La respuesta añade `totals` sobre TODO el filtro (no la página): `{ count, gross, tax, net, discount, commission, contribution, waterfall, truncated }`. `gross` = `summary.current.total` = `insights.totals.sales`; `net` = bruto − impuesto; `commission` = `insights.totals.commission`; `contribution` = `insights.totals.waterfall.contribution`; `waterfall` = la cascada total del filtro (igual a `insights.totals.waterfall`). `commission` es `null` sin acceso a comisiones; `contribution` y `waterfall`, sin acceso a ganancia. `totals=1` (o `true`) en la consulta lo pide; sin el parámetro va `totals: null` (costear todo el filtro cuesta como una consulta de insights, y las listas que ya existían no deben encarecerse). `truncated: true` si el filtro pasa de 50 000 líneas (la comisión y la contribución cubren entonces las más recientes, igual que insights). Σ de las filas de todas las páginas = `totals`, al centavo: cada fila es la suma, en centavos enteros, de las líneas de un pedido, y los redondeos (tarifa, costos fijos, reglas de %, envío, costo manual, artículos «por venta») ya se repartieron por mayor resto entre las líneas de cada pedido antes de sumar; los totales usan las mismas líneas y el mismo costeo (`costedLines`). Al sumar filas en el navegador, redondee cada una a centavos antes de sumar.
**El juez:** `GET /admin/finance/reconcile` añade el camino `paths.sales_rows` (cada pedido del período costeado página por página como lo hace la ruta de ventas, y sumado) y `sales_rows_info` `{ orders, pages }`. Se compara con `insights` en bruta, impuesto, neto, costo, comisión y margen de contribución como los demás caminos (`differences.sales_rows`).

**4. Rentabilidad (`GET /admin/costing/summary`; no existe un `/admin/costing/orders` de lista: `orders[]` de esta ruta es la lista).** Cada pedido añade `contribution_margin` (dólares): el margen de contribución de su cascada; `null` cuando `undefined_costs > 0` (falta el costo de una montura o lente y la cifra saldría alta). `totals` añade `contribution_margin` (la del período entero = `waterfall.contribution`, con el valor calculado de los pedidos sin costo incluidos), `contribution_margin_known` (Σ solo de las filas no nulas) y `contribution_partial` (`true` si alguna fila es `null`; entonces `known` ≠ total y el panel no debe afirmar que el desglose suma). Con `contribution_partial: false`: Σ filas = `known` = `contribution_margin` = `waterfall.contribution`, al centavo.

**5. Panel de ventas (`GET /admin/sales-analytics/summary`).** Añade `insurance_rows[] = { claim_id, sale_id, display_id|null, number|null, insurer, amount_due }` — las reclamaciones abiertas (`pending`/`submitted`) de las tiendas del filtro que suma `insurance_due`, la más reciente primero. Con `insurance_rows_partial: false`, Σ `amount_due` = `insurance_due` al centavo. Más de 200: se devuelven 200 y `insurance_rows_partial: true` (las filas ya no suman la cifra: el panel no debe desglosar). Para un vendedor `insurance_due` es 0 y no hay filas.

## 11. F19 (7-dic-2026): bloque «Afiliados» del estado de cuenta de la tienda en línea
Lo escribe el servidor (`SPEC-F19` §S7) y el panel solo lo pinta (`src/admin/AffiliatesStatement.jsx`, dentro de Estado de cuenta → pestaña «Estado»). **Solo se muestra cuando la tienda elegida es la tienda en línea**; las tiendas físicas y el consolidado no lo llevan.
- **Contenido (`affiliates` en `GET /admin/store-costs/statement`):** devengado en el período (la parte de promotores de la línea de comisiones que ya cuenta la cascada; **no se suma otra vez**), pagado en el período (pagos `paid` por fecha de pago), pendiente al cierre, fallidos y la lista por afiliada. Importes en centavos (`*_cents`) o dólares; el panel acepta ambos.
- **Regla de exactitud:** la suma por afiliada = el total de cada cifra, al centavo. Si no cuadra, el bloque lo dice y la ventana de detalle muestra «sin desglose»; nunca se inventa.
- **No cambia** la cascada, el resultado ni el juez de cuadre. «Fallidos» es una lectura: la comisión de esos pagos sigue contando como pendiente hasta que se reintente, se marque pagada a mano o se descarte.
- Si el servidor aún no manda el bloque, la pantalla lo dice («el servidor todavía no manda el bloque de Afiliados…»).


## 12. F21 (14-dic-2026): una sola cuenta a la vista, rubro a rubro

**La cuenta única que muestra el panel** (tira de «Reglas» y ventana de contabilidad): ventas netas − costo de lo vendido = ganancia bruta; − variables (comisión de vendedores + comisión del cobro + reglas por % + variables manuales) = **contribución**; − fijos del mes (salarios + demás fijos propios + su parte de los compartidos) = **resultado**. El punto de equilibrio es fijos ÷ (contribución ÷ ventas netas). Las reglas por % (p. ej. «Reserva para devoluciones» 3 %) RESTAN en la contribución y el resultado. «Contribución antes de reglas» y «resultado antes de reglas» existen en el servidor con nombre propio y el panel NO los muestra como contribución ni resultado.

**Cada fórmula con las cifras de Op2, diciembre 2026:** ventas netas 4,215.50 · costo de lo vendido 843.10 · ganancia bruta 3,372.40 · variables 686.43 (comisión 203.93 + cobros 129.96 + regla 3 % 126.47 + manuales 226.07) · contribución 2,685.97 (63.72 %) · fijos 2,885.71 (propios 2,456.23 + compartidos 429.48) · resultado −199.74 · equilibrio 2,885.71 ÷ 0.6372 = 4,528.98.

**Cómo leer la ventana:** abre en la pestaña de la tarjeta; arriba la cifra, debajo «Cómo se calcula» con las cifras reales; el selector de tienda y de período cambia todas las pestañas; la última fila de cada pestaña es «Total = cifra» y es la cifra grande. Una fila «Ajuste» solo aparece si un detalle no suma su línea (o si el servidor trae su propio ajuste: material anotado a mano, cobros de otro mes). «Estado completo» es lo que se imprime. Los salarios van siempre abiertos como grupo; si no hay ninguno registrado, el aviso lo dice y el resultado no descuenta sueldos (no se estima nada).

**Acordeones:** «Configurado» = lo escrito (promedio de un mes); «Cargado en <período>» = lo que la cuenta cobra de verdad. Lo que no está en ningún acordeón (costo del catálogo, cargos de cobro, reglas por %) se ve en Costos → «Cómo se relaciona con los acordeones»; la suma de ambos = costos totales (el servidor lo comprueba: `accordions_check.diff_cents = 0`).

## 13. F22 (14-dic-2026): el vector fiscal, de entradas a saldo
`GET /admin/finance/fiscal-vector?month=YYYY-MM | from&to [&store]` (servidor: `fiscal-vector.ts`). **Saldo = entradas (ventas con impuesto) − impuesto de venta cobrado − salidas** y es el «Resultado» de la cascada de F21. Reglas de lectura: entradas verdes con `+`; salidas rojas con `−`; el saldo es lo único con signo (rojo si es negativo); lo **por cobrar** es ámbar con `○` y NO se resta (la venta ya entró). La relación cobrado / por cobrar se calcula sobre ventas BRUTAS del período (con impuesto). Las reglas por porcentaje son reserva/provisión, no un pago a un tercero. **Puente:** saldo de gestión + reglas % + costo manual + diferencia de fecha de cargos ± comisiones/ingresos = utilidad neta del Informe fiscal. **Comprobaciones:** 43 identidades en `explain.checks`; las de tipo `data` (p. ej. cobrado + por cobrar = ventas brutas) pueden fallar con datos reales y se muestran como aviso. Detalle por persona (`receivables.people`) nunca va al PDF salvo la casilla explícita.

## 14. F23 (15-dic-2026): imprimir y explicar
- El estado de contabilidad (F21) y el Vector fiscal imprimen con el mismo membrete y el mismo botón «PDF / Imprimir»; con «Incluir anexo de cálculo» el PDF suma el anexo «Cómo se calcula cada cifra» (una nota por total, subtotal y grupo, con las cifras reales del período).
- Ninguna cifra se calcula en el navegador: el resumen de cada acordeón y la explicación de un saldo negativo (las salidas que más pesan y lo que falta para el punto de equilibrio) usan sólo lo que entrega el servidor; el navegador ordena y calcula porcentajes de presentación.
- La ayuda «Con tus cifras» termina en «Ver el desglose completo», que abre la ventana de esa cifra para la tienda y el período a la vista.

## 15. F23b (15-dic-2026): por qué es negativo, en todas partes
- La explicación de una cifra negativa tiene una sola forma (`whyShape`): las salidas de mayor a menor, cada una con su % de las **ventas netas sin impuesto**, y «Para llegar a cero faltan $X de ventas (punto de equilibrio $Y)» con `break_even.gap` / `value` del servidor. Con margen ≤ 0 se dice «no hay punto de equilibrio: cada venta deja menos de lo que cuesta».
- Si el servidor no entrega el equilibrio de una tienda en el Vector fiscal no se calcula: queda el enlace a la ventana de contabilidad. En la tira de «Resultado por tienda» (sólo la cifra del equilibrio) el faltante es la diferencia de las dos cifras que la pantalla ya muestra.
- Nunca se muestra `contribution_before_rules` ni `result_before_rules`.
- Aviso de salarios: `salaries.registered:false` del agregado significa «alguna tienda sin sueldos»; el detalle (tiendas y meses) sale de `by_store`.
- Regla de pantalla: `registered:false` NO significa «cero sueldos». Si el total de salarios es mayor que cero, los sueldos registrados se listan y se restan como siempre, y el aviso nombra sólo las tiendas donde faltan; «no hay salarios / no se descuenta ningún sueldo» sólo se escribe cuando el importe de salarios es cero.
