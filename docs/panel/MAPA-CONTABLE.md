# MAPA-CONTABLE — el panel visto como contador / auditor de sistemas (F1)

Método: lectura de `bk/apps/backend/src` (188 rutas `/admin/*`, `lib/finance-waterfall.ts`, `store-month-statement.ts`, `financial-statement.ts`, `store-costs.ts`, `store-accounts.ts`, modelos `store-cost`, `pos`, `seller`), informes T18/T19/T21, y las pantallas ejecutadas con datos simulados. No se consultó ningún dato real ni servidor real. «Reconcilia» = coincide con la cascada T18/T19/T21; el juez es `GET /admin/finance/reconcile` (**ninguna pantalla del panel lo llama**: solo scripts).

Leyenda: **Existe / Parcial / Falta**.

## A. Mapa por área

| # | Área | Estado | Dónde vive (pantalla + ruta) | ¿Reconcilia con la cascada? | Notas |
|---|---|---|---|---|---|
| 1 | P&L por tienda y consolidado (devengado) | **Existe** | `statement` (Estado mensual, 4 sub-vistas) → `/admin/store-costs/statement`; `finreport` → `/admin/finance/category-report` + `/finance/statement`; `exec` «Resultado por tienda» → `/store-costs/pnl`; `costs` (Rentabilidad) | Sí en `statement` (cascada T21); `exec` y `costs` muestran la cascada con su propia presentación. | Tres presentaciones de la misma cascada; `/pnl` calcula con entradas más antiguas (ver 14). |
| 2 | Flujo de caja: cobros por método, sesiones de caja, depósitos | **Parcial** | `cash` → `/pos/cash-sessions`, `/pos/cash-report`; `exec` «Cobros y caja» (efectivo, tarjetas, Zelle, otros, entradas/salidas, neto) | Es base de caja (cobrado), no devengado: por diseño no cuadra con el P&L; no hay conciliación P&L↔caja. | **Falta**: depósitos al banco y conciliación bancaria; el «neto» de caja solo cubre efectivo físico. |
| 3 | Cuentas por cobrar (antigüedad) | **Parcial** | `pendingbalances` (días de atraso por venta); `pos/insurance-claims` (aseguradoras en `posconfig`/Estado de tienda) | Saldos salen de ventas; Ejecutivo muestra «Por cobrar» | **Falta** reporte de antigüedad (0-30/31-60/61-90/90+) por paciente y por aseguradora, ni estado de cuenta del paciente. |
| 4 | Cuentas por pagar y pagos a proveedores | **Falta** | Solo texto: `cost_item.vendor` libre; «Pagos del mes» en `statement` es el calendario de costos recurrentes, no pagos reales | No | Sin factura de proveedor, vencimiento ni pago real. |
| 5 | Compras / inventario | **Falta** | El catálogo (`products`, `store-assortment`) define qué se vende; el costo entra por ficha y por venta (`/costing/*`) | No | Sin existencias, compras, mermas, rotación ni costo promedio; el COGS es costo estándar al vender. |
| 6 | Impuesto de ventas por jurisdicción | **Parcial** | `products` → Reglas → `/admin/pricing/taxes`; cascada: línea «Impuesto de ventas» en `statement` | Cuadra la línea; | Una tasa de montura global (`frame_tax_rate`), no por condado/estado; sin declaración mensual (Florida/Texas) ni exentos documentados. Fry Family (TX) y El Rancho 39 (FL) tienen reglas distintas: **riesgo alto**. |
| 7 | Comisiones: devengadas vs pagadas | **Parcial** | Devengadas: `sellers`, `exec` Vendedores, `costs`; pagadas: solo para referidos (`referrals` → `/referrals/:id/payouts`) | Devengadas sí (variable de la cascada) | **Falta** pago de comisión a vendedores (lote, fecha, método, anulación). Decisión abierta: comisión de cobro por fecha de venta vs de pago (246,30 vs 221,30). |
| 8 | Nómina | **Falta** | Solo categorías de costo «Sueldos y nómina» / `payroll`, `payroll_taxes` (store-costs.ts:61-62, store-accounts.ts:42) | n/a | **No se encontró ningún «módulo cifrado de nómina»** (ni ruta, ni pantalla, ni modelo) en el panel ni en el backend revisado. El programa lo menciona: confirmar con el dueño dónde está; si existe fuera de estos repos, el panel no lo reporta. |
| 9 | Reembolsos y anulaciones | **Parcial** | `possales` → `/pos/sales/:id/void`, `/restore`, `/delete`; `approvals` (anulaciones por aprobar); `payments/correct` | Decisión abierta: pedidos con reembolso parcial/pago pendiente en la cascada | Sin reporte de anulaciones por vendedor/día ni nota de crédito. |
| 10 | Descuentos y promociones | **Parcial** | Descuentos: `approvals` (`/pos/discount-approvals`), límites por rol en `posconfig`; promociones: `promotions` (`/store-promotions`) | Descuento reduce venta bruta/neta; promoción no tiene costo propio | Sin reporte «descuento dado por vendedor/marca/mes» (solo KPI «Descuentos dados» en Panel de ventas). |
| 11 | Reclamos a seguros | **Parcial** | `/pos/insurance-claims`; tarjeta «Aseguradoras» en Estado de tienda | Saldo de aseguradora aparece como por cobrar | Sin ciclo (enviado/pagado/rechazado) ni antigüedad. |
| 12 | Presupuesto vs real | **Falta** | — | n/a | Sin presupuesto ni meta de gasto por partida (hay meta de ventas por vendedor y objetivo de ganancia 30 % en `costs`). |
| 13 | Punto de equilibrio | **Existe, dos fórmulas** | `statement` (`break_even` `store-month-statement.ts:656/753`, y `financial-statement.ts:757`): fijos ÷ (margen de contribución de la **cascada**, sin redondear). `/store-costs/pnl` → `computePnl` `store-costs.ts:255-272`: fijos ÷ (contribución ÷ ingreso) con entradas propias (`net_sales + envío`, `cogs`, comisiones). | Solo la del estado mensual reconcilia | Mismo concepto, entradas distintas; pueden dar números diferentes para la misma tienda y mes. Decisión: dejar solo la de la cascada. |
| 14 | KPIs: ticket medio, margen por marca/vendedor/tienda, conversión | **Parcial** | Ticket medio y margen: `exec`, `salesboard`; por vendedor: `sellers`; por marca: `exec` Costos y margen | Sí | **Falta conversión** (cotización→venta, cita→venta) y margen por marca consolidado en una vista. |
| 15 | Cierre de mes (bloqueo de período) | **Falta** | `statement` imprime «Emitido…» pero nada bloquea | **No**: los costos se recalculan en cada lectura | Cambiar una regla de costo reescribe el pasado. **Riesgo alto.** |
| 16 | Pista de auditoría | **Parcial** | `audit` (cambios de personas/ajustes) y `oplog` (cada escritura con quién y desde dónde, `docs/OPERATION-LOG.md`) | n/a | Sin «valor anterior → nuevo» en reglas de costo y precio de forma legible; sin vínculo entre un cambio de regla y su efecto en el P&L. |
| 17 | Exportaciones para el contador | **Parcial** | `finreport` (categoría IRS `tax_category`, PDF/Excel/CSV), `statement` (CSV/Imprimir), `FiscalReport.jsx`, `cash` | Sí | Falta libro diario/mayor con cuentas 4100…7900 (el catálogo de cuentas T21 existe: `/store-costs/accounts`), balance general, y formato QuickBooks/CSV de asientos. Hoja de Google: columnas Costo/Margen aún con cifras viejas. |
| 18 | Balance general | **Falta** | — | n/a | No hay activos, pasivos ni patrimonio; sin amortización de activos (hay sub-vista «Amortización» en `statement`: parcial). |

## B. Las 10 brechas más importantes (orden por riesgo)

| # | Brecha | Riesgo | Propuesta mínima | ¿Migración / datos nuevos? | ¿Decisión del dueño? |
|---|---|---|---|---|---|
| 1 | **Sin cierre de período**: costos y reglas se recalculan en cada lectura; el pasado cambia | Cifras mensuales no auditables, discrepancias con el contador | Tabla `period_close(store, ym, snapshot, closed_by, closed_at)`; al cerrar, congelar el estado mensual (JSON de `statement`) y marcar el mes como «cerrado» en pantalla; reabrir deja rastro | Sí (tabla nueva) | Sí: quién cierra y desde qué día |
| 2 | **`/finance/reconcile` sin pantalla**: nadie ve si las pantallas cuadran | Dos pantallas con cifras distintas sin que nadie lo note | Pestaña «Cuadre» (o banda en Estado de cuenta) que llame a reconcile y muestre ✔/✖ por cifra | No | No |
| 3 | **Impuesto de ventas por jurisdicción** | Declaración incorrecta (TX vs FL) | Tasa por tienda y categoría (montura/lente/examen) + reporte mensual «base gravable e impuesto» por tienda | Sí (tasa por tienda) | Sí: tasas y exentos |
| 4 | **Cuentas por pagar y pagos a proveedores** | No se sabe qué se debe ni se concilia lo pagado | Registro de pago real por partida (fecha, método, referencia) sobre `cost_item`; lista «a pagar» | Sí | No |
| 5 | **Pago de comisiones a vendedores** | Devengado ≠ pagado; disputas | Lote de pago por vendedor y mes (como referidos), anulable | Sí | Sí: base (fecha de venta vs de pago) |
| 6 | **Antigüedad de cuentas por cobrar** (pacientes y aseguradoras) | Cobro tardío invisible, saldo incobrable | Reporte 0-30/31-60/61-90/90+ con exportación | No (se calcula) | No |
| 7 | **Dos fórmulas de punto de equilibrio** | Dos números para lo mismo | Unificar en la de la cascada; `/pnl` la llama | No | Confirmar |
| 8 | **Conciliación de caja con banco / depósitos** | Efectivo sin depósito verificable | Registro de depósito por sesión de caja cerrada | Sí | No |
| 9 | **Compras e inventario** | Costo estándar sin existencias; merma invisible | Fase posterior: entrada de compras y existencias por tienda | Sí (grande) | Sí: ¿se quiere control de inventario? |
| 10 | **Presupuesto vs real y conversión** | Sin meta de gasto; sin saber cuántas cotizaciones se pierden | Presupuesto mensual por categoría (estado mensual con columna «Presupuesto»); cotización guardada → venta | Sí | Sí |

## C. Incoherencias de nombre/cifra vistas

- **Mismo % con 3 formatos** (68.7% / 69% / 68.7 %): CODIGO.md §1.
- **Fechas UTC vs locales** en AdminDashboard.jsx:137 y Costs.jsx:18: una venta registrada después de las 19:00 hora local puede contarse en el día siguiente en esas dos pantallas y no en las demás.
- **«Ganancia» vs «Resultado» vs «Margen»**: en Ejecutivo «Ganancia bruta» y «Margen»; en Estado de cuenta «Resultado del mes» y «Ganancia bruta»; en Rentabilidad «Ganancia del dueño» (`adm.cost.ownerProfit`). Tres nombres para el residuo; la cascada T18 define uno (ganancia bruta antes de variables/fijos; resultado después de fijos).
- **Estado de tienda** con «Todas las tiendas» muestra una tienda; Estado de cuenta ofrece «Consolidado» mientras el filtro global dice una tienda.
- Decisiones abiertas ya conocidas que afectan cifras: reserva 3 % (¿gasto o provisión?), base de reservas, web sin tienda en línea, costo manual.
- Cifras del simulador (p. ej. Venta bruta $29 660 en Ejecutivo vs Ingreso neto $5 985 en el Estado de diciembre) **no son comparables**: rangos distintos (1 nov–5 dic vs mes) y datos de prueba; no son hallazgo.

## D. No evaluado
Reconcile real contra datos reales; correo/PDF de documentos; exportación Excel/PDF abierta en archivo; módulos fuera de los dos repos (posible nómina cifrada); tasa fiscal vigente por condado; hoja de Google (columnas Costo/Margen).
