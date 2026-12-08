# T21 · Estado mensual de cada tienda (devengado + pagos del mes + amortización)

Fecha: 5-dic-2026. Servidor `/home/claude/bk/apps/backend`, panel `/home/claude/store/apps/capri-storefront/src/admin`.
Sin acceso a la base real ni peticiones a servidores reales: todas las cifras de este informe salen de pruebas con datos de fixture, no de las ventas reales del dueño.

## Fase 1 · Auditoría (escrita al empezar; las secciones 5 en adelante se completaron al terminar)

### 1. Qué muestra hoy cada pantalla
| Pantalla / ruta | Qué enseña | ¿Sirve como estado mensual de tienda? |
|---|---|---|
| `StoreStatement.jsx` (pestaña «Estado de cuenta», `GET /admin/pos/statement`) | **No es un estado de costos**: es el estado de cuenta de VENTAS Y COBROS de una tienda en un período (ventas con sus cobros y saldos, totales por método, vendedor y día, y la liquidación de tiendas familiares/asociadas/consignación). Exporta PDF/Excel. | No. Hay que **conservarlo**: lo usa la liquidación con tiendas no propias. |
| `StoreCosts.jsx` (pestaña «Resultado por tienda», `GET /admin/store-costs/pnl` + `GET /admin/store-costs`) | Resultado del mes por tienda (cascada del `waterfall`), comisiones por vendedor, liquidación, lista editable de costos con su importe «mensual normalizado». | Es la base, pero sin costo de lo vendido por tipo, sin devengo línea a línea, sin pagos del mes ni prorrateo. |
| `FinancialStatement.jsx` (`GET /admin/finance/statement`, desde «Reglas y comisiones») | Estado de resultados por categoría fiscal (Schedule C / 1120-S), por mes/trimestre/año, por tienda y consolidado. | Es contable-fiscal, no un estado operativo de UNA tienda con pagos y amortización. |
| `PnlBreakdown.jsx` / `CostBreakdown.jsx` | Desglose de cada tarjeta; `CostBreakdown` abre el costo de lo vendido por tipo y por pedido (`/admin/costing/summary`). | Se reutiliza tal cual para el botón de desglose. |

### 2. Datos de un artículo de costo (`cost_item`) y lo que NO tiene
Tiene: `establishment_id` (null = compartido), `kind` fixed/variable, `category` (14), `tax_category`, `description`, `amount_cents`, `frequency` (daily, weekly, biweekly, monthly, quarterly, annual, one_time), `amortize_months`, `starts_on`, `ends_on`, `vendor`, `allocation` (percent|sales), `notes`, `attachment_key`, `active`, `per_sale`; «Se cobra» por tienda en `store_cost_toggle`.
**No tiene**: día de pago (solo `starts_on`, que es una fecha de inicio), fecha de vencimiento de factura, estado pagado/pendiente, cuenta por pagar, proveedor como entidad (solo texto), ni ninguna tabla de compras de inventario o pagos de comisiones a vendedores.

### 3. Cómo prorratea el motor (ya existente; no se reimplementó)
`monthlyCharge` = `spreadCents` con redondeo corrido (anual ÷ 12, trimestral ÷ 3, semanal × 52/12, quincenal × 26/12, diario × 365/12, único en su mes o repartido en `amortize_months`). La validez se lee por MES. Compartidos: `allocateShared` (porcentaje fijo o proporcional a ventas). «Por venta» va al costo de lo vendido (T19), nunca a fijos/variables.

### 4. Pruebas de la Fase 1 (jest, `tests/store-month-statement.test.ts`)
- Anual $1,200 → 12 cuotas de $100.00 (enero a diciembre). Verde.
- Anual $1,956 que empieza el 10-mar-2026 → 12 × $163.00 de marzo a febrero, suma $1,956.00; 0 en febrero (antes de empezar). Verde.
- Anual $1,000.00 (no divisible): 83.33 … 83.37, suma exacta 100000 centavos en 12 meses. Verde.
- Único $1,234.57 amortizado a 12 meses desde feb-2026: la suma de los meses es 123457 centavos exactos, 0 al mes 13, equivalente mensual normalizado $102.88. Verde.

(Resto del informe: ver secciones 5 a 10 al final.)

---

## Entrega

### 5. Estructura del estado (`GET /admin/store-costs/statement?store=<id>|all&month=YYYY-MM` o `&from=&to=`)
Un solo documento, todo calculado en `lib/store-month-statement.ts` (puro) + `lib/store-period.ts` (carga y suma). Dinero en dólares.
- **A · Estado de resultados (devengado)**: venta bruta → impuesto → ingreso neto → costo de lo vendido (una línea por tipo: montura, lente, fotocromático, AR, laboratorio, por venta, otros; con unidades, ventas y promedio; más el «ajuste por costo escrito a mano» aparte) → ganancia bruta → gastos variables (comisión de vendedores, comisión de cobro, reglas de porcentaje, variables a mano con sus costos) → margen de contribución → gastos fijos por categoría con cada costo en su línea (ciclo n de N, tu parte si es compartido) → resultado. Más **Total del costo del mes** = costo de lo vendido + variables + fijos. Cada línea trae % del ingreso, mes (o período) anterior y variación.
- **B · Pagos del mes (caja)** y **C · Prorrateo/amortización** (mes n de N, devengado hasta hoy, por devengar, próximo pago).
- **D · Metadatos y cuadre**: `ok_reconciles` + `checks` contra `monthPnlOf` (la función detrás de `/admin/store-costs/pnl`) y la cascada, al centavo. Una diferencia se REPORTA, nunca se oculta.
- **Ampliación del dueño**: `store=all` (consolidado = suma de tiendas; el costo compartido cuenta UNA vez), rango `from/to` (hasta 12 meses; «este año» = enero a hoy) con el período anterior de igual largo. Rutas nuevas `GET /admin/store-costs/accounts` (plan de cuentas fijo: 4100 ventas; 5100-5900 costo de lo vendido; 6100-6900 variables; 7100-7900 fijos, una cuenta por categoría) y `GET /admin/store-costs/accounts/:code` (costos, conceptos y ventas paginadas con id de pedido, enlazables a `CostBreakdown`). Por cuenta: `accrued`, `cash_due`, `by_store[]`, `by_month[]`, conteo, variación vs período anterior, % de ventas y del costo. El detalle suma la cuenta al centavo (`detail_reconciles`); si el detalle por venta no cuadrara lo dice (`sales_reconciles`), no se fuerza. Mismos privilegios que el resultado por tienda (`costs.view`/`costs.manage`) y alcance de tiendas de la persona.

### 6. Regla exacta del dinero «a pagar según calendario» (sección B)
| Frecuencia | Qué se paga en el mes |
|---|---|
| mensual | su importe, cada mes de su vigencia (día de `starts_on`, ajustado al fin de mes) |
| diario | importe × días del mes desde `starts_on` |
| semanal / quincenal | importe × ocurrencias `starts_on + 7k` / `+ 14k` que caen en el mes |
| trimestral / anual | el importe ENTERO solo en el mes que es aniversario de 3 / 12 meses de `starts_on`; 0 los demás |
| único | el importe entero en el mes de `starts_on`, aunque se amortice en N meses |
La vigencia se lee por mes (como el motor). Costos «por venta» no tienen pago propio (son costo de lo vendido). Un costo compartido paga la parte de la tienda con los MISMOS pesos que usó el devengado. **Palabras**: nunca «Pagado»: «Devengado», «A pagar según calendario», «Consumido en N ventas».

### 7. Datos que faltan: decisiones del dueño (no inventadas)
1. **Día de pago real** de cada costo (hoy se estima con el día de `starts_on`).
2. **Pagos reales a proveedores / cuentas por pagar**: el sistema no los registra; material, comisiones de vendedores y comisión de tarjeta se muestran devengados/consumidos, sin «a pagar». Registrarlos sería un módulo nuevo.
3. **Compras de inventario** y **pago de comisiones a vendedores**: sin registro; no entran en «a pagar».
4. **Punto de equilibrio**: el del estado se calcula con el margen de contribución del propio estado (solo ventas netas); el `break_even` de `/pnl` usa una fórmula anterior y puede diferir. A decidir cuál es la oficial.
5. Costos compartidos marcados «variables» se cuentan entre los fijos (regla vigente del estado de resultados); se avisa en una nota.

### 8. Pruebas (jest) y cifras
- `tests/store-month-statement.test.ts` (23): anual $1,200 = 12 × $100; anual $1,956 desde 10-mar = 12 × $163; $1,000 anual 83.33…83.37 exacto; único amortizado exacto; caja trimestral/anual/único/semanal (nov-2026 = 4, dic-2026 = 5 ocurrencias)/quincenal/diario; costo apagado en la tienda no suma; compartido 60/40 (720 + 480 = 1,200 al año; caja de la tienda con los mismos pesos); mes sin ventas; costo por tipo (montura 40, lente 20, foto 7, AR 5, lab 6, por venta 3 = 81); cuadre al centavo con `monthPnlOf`; una diferencia se reporta; privilegios de la ruta.
- `tests/store-accounts.test.ts` (10): plan fijo con códigos únicos; consolidado = suma de tiendas por cuenta y a pagar; suma de cuentas por sección = total del estado (todas/A/B, 3 meses) y `ok_reconciles` del estado con el pnl; rango = suma de sus meses (cuentas, `by_month`, `by_store`), período anterior jun-ago; compartido una sola vez (contador $1,200/año: 100 al mes consolidado = 60 + 40; caja 0 en nov y $1,200 en enero); detalle = cuenta para TODAS las cuentas; ventas paginadas (5 ventas, suma $1,250); rangos inválidos/tienda fuera de alcance rechazados; conteo de costos distintos.
- Suite completa: 125 suites / 1,885 tests en verde; 3 suites conocidas siguen sin arrancar (`tenant-manifest`, `price-matrix-v2-routes`, `price-list-2026`, ajenas a esto). `tsc --noEmit` limpio.

### 9. Qué cambió en código existente (sin cambiar ninguna cifra que ya cuadraba)
`financial-statement.ts`: `cogs_lines` con `qty`/`orders`, `undefined_lines`, `OrderAcct` (solo con `collectOrders`), `cogsTypeOfConcept` exportada, `loadLedger` devuelve `activeStoreIds/netByMonthStore/toggles`. `store-pnl.ts`: `monthPnl` = `monthPnlOf(await loadLedger(...))` (misma aritmética, ahora reutilizable puro). `staff-roles.ts`: regex de las rutas nuevas. Panel: `StoreStatement.jsx` ahora es un selector «Estado mensual» (nuevo, por defecto) | «Ventas y cobros» (el de siempre, intacto como `SalesStatement`, necesario para liquidar tiendas asociadas); la elección se recuerda en `localStorage` (con try/catch). Nuevos: `StoreMonthStatement.jsx`, `StoreAccounts.jsx`, `storeMonthStatementModel.js`, `store-month-statement.css`, i18n `adm.sms.*` (214 claves idénticas es/en).

### 10. Qué NO se verificó
- **Nada contra la base ni el servidor reales**: el panel se probó con API simulada cuyas respuestas se generaron con el propio código del servidor sobre datos de fixture (2 tiendas, ventas ago-dic 2026). Las cifras de las capturas son de fixture.
- La pantalla «Ventas y cobros» (la de siempre) con la API simulada no se pudo ver: la simulación no devuelve su forma completa y revienta (`address` indefinido) por la simulación, no por este cambio; el selector sí se ve. No se probó con datos reales.
- Impresión: se comprobó el HTML/CSS carta renderizado a PDF (3 páginas) con Chromium; no el diálogo real de impresión ni una impresora.
- Contraste/modo oscuro y lectores de pantalla: solo revisión de código (roles, `aria-expanded`, `aria-selected`, flechas entre pestañas probadas), no auditoría.
- Rendimiento con meses de ventas reales (el rango de 12 meses con muchas tiendas arma un documento por tienda y mes en memoria).
- Recorrido de las 31 pestañas del panel con API simulada: ninguna lanza error de página; pestañas de otros módulos no se revisaron visualmente.

Capturas: `/home/claude/store/shots/t21/` (estado-390/1280/1440, partida-390/1440 (+`-abierta-` con Renta y Estuches abiertos), partida-anio-1280, pagos, amortizacion, estado-en-1280, estado-carta.pdf).
