# Pantallas del panel (una ficha por pestaña)

Generado el 2026-12-06 a partir de la lectura del código (cabeceras «Mapa del módulo»), del menú por rol (`navGroupsFor`) y de la matriz de capturas de F9 (4 roles × 390/768/1440/1920 × claro/oscuro, español). Las capturas son del mundo simulado del arnés (`harness/panel-mock`): los números no son datos reales. Imagen grande = 1440 px (arriba de la pantalla), imagen chica = 390 px (celular).

La columna «Quién la ve» sale de comparar, en la matriz, el título que cada rol ve al abrir la pestaña con el que ve el dueño (si no la puede ver, el panel lo lleva a su pantalla de inicio). Roles: **dueño/superadmin** ve todo; **supervisor** y **encargado** ven Mi trabajo + lo suyo de Resumen/Tiendas/Comercial según privilegio; **vendedor** solo Mi trabajo.

## Índice

| Pestaña | Grupo | Quién la ve (en la matriz) |
|---|---|---|
| [Ejecutivo](#exec) (`exec`) | Resumen | dueño/superadmin, supervisor, encargado |
| [Cuadre](#reconcile) (`reconcile`) | Resumen | dueño/superadmin |
| [Antigüedad de cobros](#receivablesaging) (`receivablesaging`) | Mi trabajo | dueño/superadmin, supervisor, encargado, vendedor |
| [Descuentos y anulaciones](#discountsvoids) (`discountsvoids`) | Tiendas | dueño/superadmin |
| [Libro diario](#journal) (`journal`) | Tiendas | dueño/superadmin, encargado |
| [Estado de tienda](#storestatus) (`storestatus`) | Resumen | dueño/superadmin, supervisor, encargado |
| [Panel de ventas](#salesboard) (`salesboard`) | Resumen | dueño/superadmin, supervisor, encargado |
| [Nueva venta](#pos) (`pos`) | Mi trabajo | dueño/superadmin, supervisor, encargado, vendedor |
| [Ventas de tienda](#possales) (`possales`) | Mi trabajo | dueño/superadmin, supervisor, encargado |
| [Caja](#cash) (`cash`) | Mi trabajo | dueño/superadmin, supervisor, encargado, vendedor |
| [Mi panel](#mysales) (`mysales`) | Mi trabajo | dueño/superadmin, supervisor, encargado, vendedor |
| [Cobros pendientes](#pendingbalances) (`pendingbalances`) | Mi trabajo | dueño/superadmin, supervisor, encargado, vendedor |
| [Aprobaciones](#approvals) (`approvals`) | Mi trabajo | dueño/superadmin |
| [Tiendas](#stores) (`stores`) | Tiendas | dueño/superadmin |
| [Resultado por tienda](#storecosts) (`storecosts`) | Tiendas | dueño/superadmin, encargado |
| [Contabilidad por categorías](#finreport) (`finreport`) | Tiendas | dueño/superadmin |
| [Estado de cuenta](#statement) (`statement`) | Tiendas | dueño/superadmin, supervisor, encargado |
| [Punto de venta](#posconfig) (`posconfig`) | Tiendas | dueño/superadmin, encargado |
| [Pedidos](#orders) (`orders`) | Comercial | dueño/superadmin |
| [Solicitudes sin conexión](#offreq) (`offreq`) | Comercial | dueño/superadmin, supervisor, encargado |
| [Pacientes](#patients) (`patients`) | Comercial | dueño/superadmin, supervisor, encargado |
| [Productos y precios](#products) (`products`) | Comercial | dueño/superadmin |
| [Rentabilidad](#costs) (`costs`) | Comercial | dueño/superadmin |
| [Promociones](#promotions) (`promotions`) | Comercial | dueño/superadmin |
| [Vendedores](#sellers) (`sellers`) | Comercial | dueño/superadmin |
| [Referidos / Promotores](#referrals) (`referrals`) | Comercial | dueño/superadmin |
| [Configuración de la óptica](#setup) (`setup`) | Administración | dueño/superadmin |
| [Equipo](#team) (`team`) | Administración | dueño/superadmin |
| [Sincronización](#catalogsync) (`catalogsync`) | Administración | dueño/superadmin |
| [Alertas](#alerts) (`alerts`) | Administración | dueño/superadmin, supervisor |
| [Bitácora](#logbook) (`logbook`) | Administración | dueño/superadmin |
| [Seguridad](#security) (`security`) | Administración | dueño/superadmin |
| [Consumo IA](#aiusage) (`aiusage`) | Administración | dueño/superadmin |
| [Reporte semanal](#weeklyreport) (`weeklyreport`) | Administración | dueño/administrador |
| [Pedidos de tienda](#storeorders) (`storeorders`) | (sin menú: se llega por enlace) | dueño/superadmin, supervisor, encargado (por enlace desde el Ejecutivo) |
| [Mi perfil](#profile) (`profile`) | Mi trabajo | todos (el dueño y el superadmin la abren desde la cabecera, sin entrada de menú) |

---

<a id="exec"></a>
## Ejecutivo (`exec`)

- **Archivo:** `src/admin/ExecutiveHub.jsx` (+ `exec/details.jsx`, `exec/ExecBodies.jsx`, `exec/SectionBodies.jsx`) · **Grupo del menú:** Resumen · **Ve:** dueño/superadmin, supervisor, encargado
- **Ficha:** grupo Resumen · dueño y superadmin; supervisor y encargado (sobre sus tiendas)
- **Cómo se ve (F12):** una pantalla SIN desplazamiento. Cabecera de una línea («Ejecutivo», «?» y, solo dueño/superadmin, el distintivo «Cuadra ✔ / No cuadra ✖») → «Ahora mismo» (ocho casillas, ≤ 64 px) → todas las cifras del período en rejilla (6×2, 4×3 de 1024 a 1279 px) → seis tarjetas de sección (3/2/1 columnas). Nada se expande en la página.
- **Toda tarjeta se abre:** cada casilla de «Ahora mismo», cada cifra, cada sección y el distintivo de cuadre abren una **ventana de detalle** (`ui/DetailModal`) con el desglose de esa cifra para la misma tienda y el mismo período. La ventana abierta vive en la dirección (`?d=ventas`, `?d=pedidos`, `?d=ahora-inLab`, `?d=cuadre`…); recargar la reabre. Ver «Ventana de detalle» en `SISTEMA-DE-DISENO.md`.
- **Lee (cerrado):** `/admin/sales-analytics/insights` (+ período anterior), `/admin/pos/cash-report` (+ período anterior), `/admin/sales-analytics/sales`, `/admin/order-board`, `/admin/pos/start-map`, `/admin/finance/reconcile` (solo dueño). **Solo al abrir una ventana:** `/admin/sellers` (Vendedores, Tendencias, Costos), el desglose de costo (`/admin/costing/summary`), las ventas de ayer u hoy.
- **Escribe:** ninguna desde las cifras; las fichas que se abren encima (venta, vendedor) conservan sus acciones de siempre.
- **Reglas del negocio:**
  - Cascada Ventas → Costo → Ganancia bruta → Margen; «Resultado» necesita fijos mensuales y NO sale aquí (está en Resultado por tienda y Estado mensual).
  - **Exactitud:** el total de cada desglose es la cifra de su tarjeta al centavo; si no cuadra no se pinta un desglose aproximado (aviso estándar + «Abrir en pantalla completa»).
  - «Ahora mismo» no depende del período (lo dice la línea de contexto de su ventana).
- **Módulos relacionados:** `AdminShell.jsx`, `BacklogStrip.jsx`, `CostBreakdown.jsx`, `EmptyPeriod.jsx`, `Executive.jsx`, `ExecutiveCosts.jsx`, `GlobalFilterBar.jsx`, `HelpTip.jsx`, `Reconcile.jsx`

![Ejecutivo a 1440 px](capturas/exec-1440.jpg)

![Ejecutivo a 390 px](capturas/exec-390.jpg)

---

<a id="reconcile"></a>

- **Ahora mismo (F13):** las seis casillas listan sus filas exactas con la ruta `start-map/detail` (paginadas, Total = cifra); sin la ruta (404) muestran cifra + cómo se calcula.

## Cuadre (`reconcile`)

- **Archivo:** `src/admin/Reconcile.jsx` · **Grupo del menú:** Resumen · **Ve:** dueño/superadmin
- **Ficha:** grupo Resumen · solo dueño y superadmin (más la franja «Cuadra ✔» del Ejecutivo)
- **Lee:** `/admin/finance/reconcile`
- **Escribe:** ninguna (solo lectura)
- **Reglas del negocio:**
  - Juez de la cascada: GET /admin/finance/reconcile compara Ejecutivo, pedidos y libro al centavo. Solo dueño y superadmin.
- **Módulos relacionados:** `StoreFilter.jsx`, `icons.jsx`, `periodStore.js`

![Cuadre a 1440 px](capturas/reconcile-1440.jpg)

![Cuadre a 390 px](capturas/reconcile-390.jpg)

---

<a id="receivablesaging"></a>
## Antigüedad de cobros (`receivablesaging`)

- **Archivo:** `src/admin/ReceivablesAging.jsx` · **Grupo del menú:** Mi trabajo · **Ve:** dueño/superadmin, supervisor, encargado, vendedor
- **Ficha:** grupo Mi trabajo · todos los roles
- **Lee:** `/admin/finance/receivables-aging`
- **Escribe:** ninguna (solo lectura)
- **Reglas del negocio:**
  - Antigüedad de saldos: 0–30, 31–60, 61–90 y +90 días; su total es el «Por cobrar» de Cobros pendientes.
- **Módulos relacionados:** `GlobalFilterBar.jsx`, `StoreFilter.jsx`, `periodStore.js`

![Antigüedad de cobros a 1440 px](capturas/receivablesaging-1440.jpg)

![Antigüedad de cobros a 390 px](capturas/receivablesaging-390.jpg)

---

<a id="discountsvoids"></a>
## Descuentos y anulaciones (`discountsvoids`)

- **Archivo:** `src/admin/DiscountsVoids.jsx` · **Grupo del menú:** Tiendas · **Ve:** dueño/superadmin
- **Ficha:** grupo Tiendas · solo dueño y superadmin
- **Lee:** `/admin/finance/discounts-voids`
- **Escribe:** ninguna (solo lectura)
- **Reglas del negocio:**
  - Descuento medio en dos formas: ponderado (Σ descuento ÷ Σ venta) y simple (promedio de los %); anuladas y eliminadas por separado.
- **Módulos relacionados:** `GlobalFilterBar.jsx`, `StoreFilter.jsx`, `periodStore.js`

![Descuentos y anulaciones a 1440 px](capturas/discountsvoids-1440.jpg)

![Descuentos y anulaciones a 390 px](capturas/discountsvoids-390.jpg)

---

<a id="journal"></a>
## Libro diario (`journal`)

- **Archivo:** `src/admin/Journal.jsx` · **Grupo del menú:** Tiendas · **Ve:** dueño/superadmin, encargado
- **Ficha:** grupo Tiendas · dueño y superadmin; privilegio costs.view/manage
- **Lee:** `/admin/store-costs/journal`
- **Escribe:** ninguna (solo lectura)
- **Reglas del negocio:**
  - Libro diario en partida simple: Haber − Debe = resultado del mes, que debe igualar al Estado mensual.
- **Módulos relacionados:** `GlobalFilterBar.jsx`, `StoreFilter.jsx`, `periodStore.js`

![Libro diario a 1440 px](capturas/journal-1440.jpg)

![Libro diario a 390 px](capturas/journal-390.jpg)

---

<a id="storestatus"></a>
## Estado de tienda (`storestatus`)

- **Archivo:** `src/admin/StoreStatus.jsx` · **Grupo del menú:** Resumen · **Ve:** dueño/superadmin, supervisor, encargado
- **Ficha:** grupo Resumen · dueño y superadmin; supervisor y encargado la tienen de inicio
- **Lee:** `/admin/store-status`
- **Escribe:** ninguna (solo lectura)
- **Módulos relacionados:** `GlobalFilterBar.jsx`, `ReportDoc.jsx`, `SortTh.jsx`, `StoreFilter.jsx`, `adminF8.js`, `adminOrders.js`, `icons.jsx`, `useSortable.js`

![Estado de tienda a 1440 px](capturas/storestatus-1440.jpg)

![Estado de tienda a 390 px](capturas/storestatus-390.jpg)

---

<a id="salesboard"></a>

- **Detalle (F13):** las ocho tarjetas se abren en la ventana común. Hoy, Esta semana (lunes → hoy) y Este mes abren «Ventas» de esa tienda y ese tramo; Saldos por cobrar, Aprobaciones y Listos para entregar abren su lista exacta; Anulaciones y Aseguradoras explican por qué no hay desglose.

## Panel de ventas (`salesboard`)

- **Archivo:** `src/admin/SalesBoard.jsx` · **Grupo del menú:** Resumen · **Ve:** dueño/superadmin, supervisor, encargado
- **Ficha:** grupo Resumen · dueño, superadmin, supervisor y encargado
- **Lee:** `/admin/pos/context`, `/admin/sales-analytics/insights`, `/admin/sales-analytics/sales`, `/admin/sales-analytics/summary`
- **Escribe:** ninguna (solo lectura)
- **Reglas del negocio:**
  - La ganancia de series y filas de `insights` se nombra «Antes de reserva» hasta que el servidor mande el `waterfall` por fila.
- **Módulos relacionados:** `CostBreakdown.jsx`, `GlobalFilterBar.jsx`, `HelpTip.jsx`, `SortTh.jsx`, `StoreFilter.jsx`, `adminApi.js`, `adminOrders.js`, `charts.jsx`

![Panel de ventas a 1440 px](capturas/salesboard-1440.jpg)

![Panel de ventas a 390 px](capturas/salesboard-390.jpg)

---

<a id="pos"></a>

- **Detalle (F13):** cada cifra abre la ventana común (Ventas, N.º de ventas, Ticket, Unidades, Costo y, con `waterfall`, Ganancia bruta y su %). Con un filtro propio (vendedor, producto, método de pago, categoría o receta) no hay desglose aproximado. Descuentos, Comisión, Por cobrar y Aseguradoras explican por qué no lo hay. Con cascada del servidor la ganancia se rotula «Ganancia bruta».

## Nueva venta (`pos`)

- **Archivo:** `src/admin/PosSale.jsx` · **Grupo del menú:** Mi trabajo · **Ve:** dueño/superadmin, supervisor, encargado, vendedor
- **Ficha:** grupo Mi trabajo · todos los roles
- **Lee:** `/admin/pos/context`, `/admin/pos/customers`, `/admin/pos/customers/:id`, `/admin/pos/discount-approvals/:id`, `/admin/pos/sales/:id`
- **Escribe:** `POST /admin/pos/discount-approvals`, `POST /admin/pos/prescriptions/ocr`, `POST /admin/pos/quote`, `POST /admin/pos/sales`, `POST /admin/pos/sales/:id/wearing-photo`
- **Reglas del negocio:**
  - F10 · Ticket atrasado: puede abrirse con la fecha puesta desde «Agregar ticket atrasado» (otras pantallas). Una franja fija («Ticket con fecha: … hora de Texas · Cambiar · Quitar») se ve en todos los pasos; al registrar dice a qué mes entró y ofrece «Ver el estado de ese mes». El cuerpo de la venta no cambia (`sold_on` ya existía).
  - El servidor es la única verdad de importes (POST /admin/pos/quote); un descuento por encima del límite del rol devuelve `needs_approval`. La venta se crea con `idempotency_key`.
  - F17 · Uso de la receta: con receta multifocal (adición > 0) y el ajuste activo, el paso Receta ofrece «Los lentes se hacen para…» (receta completa / solo para lejos / solo para cerca). La receta se guarda completa; el uso va en `rx_use` de `POST /admin/pos/quote` y `/sales`. Con «lejos» o «cerca» el paso Lentes ofrece solo visión sencilla y el resumen enseña la «Graduación a fabricar»; cambiar el uso con lentes ya elegidos obliga a elegirlos de nuevo.
- **Módulos relacionados:** `AdminFrameCard.jsx`, `PosFrameCard.jsx`, `SaleDateCard.jsx`, `SaleDetailPanel.jsx`, `adminOrders.js`, `icons.jsx`, `pos/LensPicker.jsx`, `pos/PosHead.jsx`, `pos/RxUseNote.jsx`, `pos/rxUse.js`

![Nueva venta a 1440 px](capturas/pos-1440.jpg)

![Nueva venta a 390 px](capturas/pos-390.jpg)

---

<a id="possales"></a>
## Ventas de tienda (`possales`)

- **Archivo:** `src/admin/PosSales.jsx` · **Grupo del menú:** Mi trabajo · **Ve:** dueño/superadmin, supervisor, encargado
- **Ficha:** grupo Mi trabajo · todos los roles
- **Lee:** `/admin/pos/context`, `/admin/pos/customers`, `/admin/pos/sales`, `/admin/sales-analytics/sales`
- **Escribe:** `POST /admin/pos/sales/:id/restore`
- **Módulos relacionados:** `DataTable.jsx`, `SaleDetailPanel.jsx`, `StoreFilter.jsx`, `adminApi.js`, `adminOrders.js`, `icons.jsx`, `posApi.js`, `ui.jsx`

![Ventas de tienda a 1440 px](capturas/possales-1440.jpg)

![Ventas de tienda a 390 px](capturas/possales-390.jpg)

---

<a id="cash"></a>
## Caja (`cash`)

- **Archivo:** `src/admin/PosCash.jsx` · **Grupo del menú:** Mi trabajo · **Ve:** dueño/superadmin, supervisor, encargado, vendedor
- **Ficha:** grupo Mi trabajo · todos los roles
- **Lee:** `/admin/pos/cash-sessions`, `/admin/pos/context`
- **Escribe:** `POST /admin/pos/cash-sessions`, `POST /admin/pos/cash-sessions/:id/email`, `POST /admin/pos/cash-sessions/:id/movement`
- **Módulos relacionados:** `CashClosePanel.jsx`, `CashDeposits.jsx`, `CashMovementPanel.jsx`, `CashReport.jsx`, `DataTable.jsx`, `HelpTip.jsx`, `SaleDetailPanel.jsx`, `StoreFilter.jsx`

![Caja a 1440 px](capturas/cash-1440.jpg)

![Caja a 390 px](capturas/cash-390.jpg)

---

<a id="mysales"></a>
## Mi panel (`mysales`)

- **Archivo:** `src/admin/MySales.jsx` · **Grupo del menú:** Mi trabajo · **Ve:** dueño/superadmin, supervisor, encargado, vendedor
- **Ficha:** grupo Mi trabajo · todos; es la de inicio del vendedor
- **Lee:** `/admin/sales-analytics/me`, `/admin/sales-analytics/sales`
- **Escribe:** ninguna (solo lectura)
- **Reglas del negocio:**
  - Regla del dueño: el vendedor no ve el estado general de nada, solo sus ventas, lo que va a cobrar y su comisión.
- **Módulos relacionados:** `DataTable.jsx`, `GlobalFilterBar.jsx`, `PendingBalances.jsx`, `StoreFilter.jsx`, `adminOrders.js`, `icons.jsx`, `periodStore.js`

![Mi panel a 1440 px](capturas/mysales-1440.jpg)

![Mi panel a 390 px](capturas/mysales-390.jpg)

---

<a id="pendingbalances"></a>
## Cobros pendientes (`pendingbalances`)

- **Archivo:** `src/admin/PendingBalances.jsx` · **Grupo del menú:** Mi trabajo · **Ve:** dueño/superadmin, supervisor, encargado, vendedor
- **Ficha:** grupo Mi trabajo · todos los roles
- **Lee:** `/admin/pos/context`, `/admin/pos/sales`
- **Escribe:** `POST /admin/pos/sales/:id/payments`
- **Módulos relacionados:** `DataTable.jsx`, `PosSales.jsx`, `StoreFilter.jsx`, `adminOrders.js`, `icons.jsx`, `lateness.js`, `posApi.js`, `ui.jsx`

![Cobros pendientes a 1440 px](capturas/pendingbalances-1440.jpg)

![Cobros pendientes a 390 px](capturas/pendingbalances-390.jpg)

---

<a id="approvals"></a>
## Aprobaciones (`approvals`)

- **Archivo:** `src/admin/PosApprovals.jsx` · **Grupo del menú:** Mi trabajo · **Ve:** dueño/superadmin
- **Ficha:** grupo Mi trabajo · solo dueño y superadmin
- **Lee:** `/admin/establishments`, `/admin/pos/discount-approvals`, `/admin/team`
- **Escribe:** `POST /admin/pos/discount-approvals/:id/decide`
- **Reglas del negocio:**
  - Un descuento por encima del límite del rol necesita aprobación del dueño: Aprobar/Rechazar con nota (decideApproval).
- **Módulos relacionados:** `DataTable.jsx`, `StoreFilter.jsx`, `adminOrders.js`, `adminStores.js`, `adminTeam.js`, `icons.jsx`, `posApi.js`

![Aprobaciones a 1440 px](capturas/approvals-1440.jpg)

![Aprobaciones a 390 px](capturas/approvals-390.jpg)

---

<a id="stores"></a>
## Tiendas (`stores`)

- **Archivo:** `src/admin/Stores.jsx` · **Grupo del menú:** Tiendas · **Ve:** dueño/superadmin
- **Ficha:** grupo Tiendas · dueño y superadmin
- **Lee:** `/admin/establishments`
- **Escribe:** `POST /admin/establishments`, `POST /admin/establishments/:id`
- **Módulos relacionados:** `AddressInput.jsx`, `HelpTip.jsx`, `PriceImport.jsx`, `StoreAssortment.jsx`, `StoreHoursEditor.jsx`, `StorePricing.jsx`, `StoreTerminals.jsx`, `WebShowcaseCard.jsx`

![Tiendas a 1440 px](capturas/stores-1440.jpg)

![Tiendas a 390 px](capturas/stores-390.jpg)

---

<a id="storecosts"></a>
## Resultado por tienda (`storecosts`)

- **Archivo:** `src/admin/StoreCosts.jsx` · **Grupo del menú:** Tiendas · **Ve:** dueño/superadmin, encargado
- **Ficha:** grupo Tiendas · dueño y superadmin; cualquier rol con privilegio costs.view o costs.manage
- **Lee:** `/admin/pos/context`, `/admin/store-costs`, `/admin/store-costs/pnl`
- **Escribe:** `DELETE /admin/store-costs/:id`, `POST /admin/store-costs`, `POST /admin/store-costs/:id`
- **Reglas del negocio:**
  - Resultado por tienda con la cascada única; reserva para devoluciones 3 % como regla de porcentaje del dueño (no es una partida manual).
- **Ventana de contabilidad (F21):** las tarjetas, las celdas de la cascada y «Ver el desglose» abren la misma ventana que «Reglas»: selector de tienda y de período, siete pestañas, salarios a la vista, Imprimir y Exportar.
- **Módulos relacionados:** `CostBreakdown.jsx`, `CostNameInput.jsx`, `DataTable.jsx`, `GlobalFilterBar.jsx`, `PnlBreakdown.jsx`, `Reconcile.jsx`, `SortTh.jsx`, `StoreFilter.jsx`

![Resultado por tienda a 1440 px](capturas/storecosts-1440.jpg)

![Resultado por tienda a 390 px](capturas/storecosts-390.jpg)

---

<a id="finreport"></a>
## Contabilidad por categorías (`finreport`)

- **Archivo:** `src/admin/FinanceReport.jsx` · **Grupo del menú:** Tiendas · **Ve:** dueño/superadmin
- **Ficha:** grupo Tiendas · dueño y superadmin
- **Lee:** `/admin/finance/category-report`
- **Escribe:** ninguna (solo lectura)
- **Módulos relacionados:** `GlobalFilterBar.jsx`, `StoreFilter.jsx`, `adminOrders.js`, `finance/categoryReport.js`, `finance/model.js`, `icons.jsx`, `periodStore.js`

![Contabilidad por categorías a 1440 px](capturas/finreport-1440.jpg)

![Contabilidad por categorías a 390 px](capturas/finreport-390.jpg)

---

<a id="statement"></a>

- **Detalle (F13):** sus cinco cifras abren la ventana común; Ingresos y Costo solo muestran desglose si coinciden con las del Ejecutivo; Gastos, Utilidad e Impuesto explican por qué no lo hay.

## Estado de cuenta (`statement`)

- **Archivo:** `src/admin/StoreStatement.jsx` · **Grupo del menú:** Tiendas · **Ve:** dueño/superadmin, supervisor, encargado
- **Ficha:** grupo Tiendas · dueño y superadmin; supervisor y encargado sobre sus tiendas
- **Lee:** `/admin/pos/context`, `/admin/pos/statement`
- **Escribe:** ninguna (solo lectura)
- **F10:** el Estado mensual (`StoreMonthStatement.jsx`) lleva el botón «Agregar ticket atrasado», la insignia «Mes abierto» con ayuda y la sección plegable «Entradas posteriores al mes» (`late_entries`, solo lectura). El mismo botón está en Contabilidad por categorías (un solo mes) y Ventas de caja (mes pasado).
- **Módulos relacionados:** `GlobalFilterBar.jsx`, `HelpTip.jsx`, `ReportDoc.jsx`, `SaleDetailPanel.jsx`, `SortTh.jsx`, `StoreFilter.jsx`, `StoreMonthStatement.jsx`, `adminOrders.js`

![Estado de cuenta a 1440 px](capturas/statement-1440.jpg)

![Estado de cuenta a 390 px](capturas/statement-390.jpg)

---

<a id="posconfig"></a>
## Punto de venta (`posconfig`)

- **Archivo:** `src/admin/PosConfig.jsx` · **Grupo del menú:** Tiendas · **Ve:** dueño/superadmin, encargado
- **Ficha:** grupo Tiendas · dueño y superadmin; encargado o privilegio payments.manage
- **Lee:** `/admin/pos/context`, `/admin/pos/insurance-claims`, `/admin/pos/payment-methods`, `/admin/pos/settings`
- **Escribe:** `POST /admin/pos/insurance-claims/:id`, `POST /admin/pos/payment-methods`, `POST /admin/pos/payment-methods/:id`, `POST /admin/pos/settings`, `POST /admin/pos/terminals`, `POST /admin/pos/terminals/:id`
- **Reglas del negocio:**
  - F17 · pestaña «Límites y recargos»: tarjeta «Uso de la receta» (solo administrador). Interruptor de cambio inmediato (con «Reintentar» si falla) y uso por defecto del selector «Los lentes se hacen para…». Escribe `POST /admin/pos/settings` con `rx_use: {enabled, default}`. Ajuste global del POS, no por tienda física.
- **Módulos relacionados:** `HelpTip.jsx`, `pos/RxUseNote.jsx`, `LabSurcharges.jsx`, `adminOrders.js`, `icons.jsx`, `posApi.js`

![Punto de venta a 1440 px](capturas/posconfig-1440.jpg)

![Punto de venta a 390 px](capturas/posconfig-390.jpg)

---

<a id="orders"></a>
## Pedidos (`orders`)

- **Archivo:** `src/admin/OrdersTab.jsx` · **Grupo del menú:** Comercial · **Ve:** dueño/superadmin
- **Ficha:** grupo Comercial · dueño y superadmin
- **Lee:** `/admin/costing/orders/:id`, `/admin/order-board`, `/admin/prescriptions/:id`
- **Escribe:** `POST /admin/order-board/:id/note`, `POST /admin/order-board/:id/stage`, `POST /admin/order-board/:id/tracking`
- **Módulos relacionados:** `CostBreakdown.jsx`, `DataTable.jsx`, `GlobalFilterBar.jsx`, `StoreFilter.jsx`, `adminCosting.js`, `adminOrders.js`, `icons.jsx`, `periodStore.js`

![Pedidos a 1440 px](capturas/orders-1440.jpg)

![Pedidos a 390 px](capturas/orders-390.jpg)

---

<a id="offreq"></a>
## Solicitudes sin conexión (`offreq`)

- **Archivo:** `src/admin/OfflineRequests.jsx` · **Grupo del menú:** Comercial · **Ve:** dueño/superadmin, supervisor, encargado
- **Ficha:** grupo Comercial · dueño, superadmin, supervisor y encargado
- **Lee:** `/admin/offline-requests`, `/admin/offline-requests/:id`
- **Escribe:** `POST /admin/offline-requests/:id/status`
- **Módulos relacionados:** `DataTable.jsx`, `adminAuth.js`, `adminOrders.js`, `offlineRequestsApi.js`

![Solicitudes sin conexión a 1440 px](capturas/offreq-1440.jpg)

![Solicitudes sin conexión a 390 px](capturas/offreq-390.jpg)

---

<a id="patients"></a>
## Pacientes (`patients`)

- **Archivo:** `src/admin/Patients.jsx` · **Grupo del menú:** Comercial · **Ve:** dueño/superadmin, supervisor, encargado
- **Ficha:** grupo Comercial · dueño, superadmin, supervisor y encargado
- **Lee:** `/admin/patients`, `/admin/patients/:id`
- **Escribe:** ninguna (solo lectura)
- **Reglas del negocio:**
  - Dato de salud: la receta se muestra solo con el permiso que ya existía y cada apertura queda en Auditoría (`patient.view`); no se exporta ni se imprime; nada de pacientes en localStorage/sessionStorage.
- **Módulos relacionados:** `Accordion.jsx`, `DataTable.jsx`, `StoreFilter.jsx`, `VisualAcuityCard.jsx`, `adminOrders.js`, `icons.jsx`, `posApi.js`

![Pacientes a 1440 px](capturas/patients-1440.jpg)

![Pacientes a 390 px](capturas/patients-390.jpg)

---

<a id="products"></a>
## Productos y precios (`products`)

- **Archivo:** `src/admin/PricingPanel.jsx` · **Grupo del menú:** Comercial · **Ve:** dueño/superadmin
- **Ficha:** grupo Comercial · dueño y superadmin
- **Lee:** ninguna
- **Escribe:** ninguna (solo lectura)
- **Reglas y comisiones (F21):** la tira de indicadores (`acc-strip`: seis tarjetas-botón que leen la cascada, línea de cuenta, fijos abiertos en salarios + demás + compartidos, aviso de salarios, selector de período) y los acordeones con «Configurado» y «Cargado en <período>». Cada tarjeta abre la ventana de contabilidad (`PnlBreakdown.jsx`, la misma de Resultado por tienda). Lee además `GET /admin/store-costs/breakdown` y `GET /admin/finance/rules` con `month` o `from`/`to`.
- **Módulos relacionados:** `StoreFilter.jsx`, `pricing/PriceMatrix.jsx`, `pricing/RulesView.jsx`, `pricing/useSub.js`, `PnlBreakdown.jsx`, `PnlStatement.jsx`, `PnlPeriodPicker.jsx`, `accountingModel.js`
- **Interruptores inmediatos** (F11 · parte 0): los interruptores de Monturas, Estuches, Lentes y Tratamientos (ojo por tienda, marca por tienda, «TODAS», casilla por tienda de lentes/tratamientos) y los de Reglas y comisiones («Activo», «Se cobra») se mueven en el mismo fotograma del clic; la escritura va por detrás, una a la vez por interruptor y en orden; si falla vuelven atrás con el aviso «Reintentar».
- **Costo de la montura** (F11 · parte 0.B): interruptor compacto en la cabecera de cada tienda de **Monturas** («Costo de montura: se cuenta / no se cuenta», con «?») y tarjeta **«Qué cuenta como costo en cada tienda»** arriba de **Reglas y comisiones**. Solo quien edita reglas lo mueve; los demás ven texto. Si la tienda no vende ninguna montura y su costo se cuenta, un aviso de solo lectura con «No contar». Archivos: `pricing/FrameCostSwitch.jsx`, `pricing/frameCost.js`, `pricing/frame-cost.css`. Lee además `GET /admin/finance/rules?store=` por tienda (en paralelo, en segundo plano) y, en Reglas, la matriz de Monturas con caché para el aviso.

![Productos y precios a 1440 px](capturas/products-1440.jpg)

![Productos y precios a 390 px](capturas/products-390.jpg)

---

<a id="costs"></a>
## Rentabilidad (`costs`)

- **Archivo:** `src/admin/Costs.jsx` · **Grupo del menú:** Comercial · **Ve:** dueño/superadmin
- **Ficha:** grupo Comercial · dueño y superadmin
- **Lee:** `/admin/costing/orders/:id`, `/admin/costing/rules`, `/admin/costing/summary`
- **Escribe:** `DELETE /admin/costing/rules/:id`, `PUT /admin/costing/orders/:id`, `PUT /admin/costing/rules`
- **Módulos relacionados:** `CostBreakdown.jsx`, `ExecutiveCosts.jsx`, `Reconcile.jsx`, `StoreFilter.jsx`, `adminAuth.js`, `adminCosting.js`, `adminOrders.js`, `exportUtils.js`

![Rentabilidad a 1440 px](capturas/costs-1440.jpg)

![Rentabilidad a 390 px](capturas/costs-390.jpg)

---

<a id="promotions"></a>
## Promociones (`promotions`)

- **Archivo:** `src/admin/Promotions.jsx` · **Grupo del menú:** Comercial · **Ve:** dueño/superadmin
- **Ficha:** grupo Comercial · dueño y superadmin
- **Lee:** `/admin/establishments`, `/admin/store-promotions`
- **Escribe:** `DELETE /admin/store-promotions/:id`, `POST /admin/store-promotions`, `POST /admin/store-promotions/:id`
- **Reglas del negocio:**
  - Una promoción NO es un descuento: no pide aprobación y la vista previa usa la misma `promoEffect` que la lista, la caja y el recibo.
- **Módulos relacionados:** `adminAuth.js`, `adminOrders.js`, `adminPromotions.js`, `adminStores.js`, `icons.jsx`

![Promociones a 1440 px](capturas/promotions-1440.jpg)

![Promociones a 390 px](capturas/promotions-390.jpg)

---

<a id="sellers"></a>
## Vendedores (`sellers`)

- **Archivo:** `src/admin/Sellers.jsx` · **Grupo del menú:** Comercial · **Ve:** dueño/superadmin
- **Ficha:** grupo Comercial · dueño y superadmin
- **Lee:** `/admin/establishments`, `/admin/pos/terminals`, `/admin/sellers`, `/admin/sellers/stats`
- **Escribe:** `DELETE /admin/sellers/:id`, `PATCH /admin/sellers/:id`, `POST /admin/sellers`, `POST /admin/sellers/:id/rotate-link`
- **Reglas del negocio:**
  - Comisión por defecto del dueño; cada vendedor puede tener la suya; un enlace por red social atribuye la venta al vendedor y a la red.
- **Módulos relacionados:** `AddressChoice.jsx`, `AddressInput.jsx`, `GlobalFilterBar.jsx`, `SellerPanel.jsx`, `StoreFilter.jsx`, `adminAuth.js`, `adminOrders.js`, `adminSellers.js`

![Vendedores a 1440 px](capturas/sellers-1440.jpg)

![Vendedores a 390 px](capturas/sellers-390.jpg)

---

<a id="referrals"></a>
## Referidos / Promotores (`referrals`)

**F19:** tarjeta «Pagos automáticos» (estado de Stripe, interruptor, reglas) y pestaña **Pagos** (Próxima corrida, «Pagar ahora» con confirmación, historial con ventana de detalle, Reintentar / Marcar pagado a mano / Descartar); cada afiliada muestra su estado de Stripe y su preferencia de cobro; la insignia del menú cuenta los pagos sin realizar. Solo con un servidor que ya tenga F19 (si no, nada de esto aparece). **F18:** pestañas Promotores · Solicitudes · Por afiliado · Por canal; tarjeta «Enlace público de afiliados» con ajustes; «Nuevo promotor» en 4 campos con enlace por canal, WhatsApp, correo y QR. Ver `AFILIADOS.md`.

- **Archivo:** `src/admin/Referrals.jsx` · **Grupo del menú:** Comercial · **Ve:** dueño/superadmin
- **Ficha:** grupo Comercial · dueño y superadmin; privilegio referrals.manage
- **Lee:** `/admin/referrals`, `/admin/referrals/:id`, `/admin/referrals/stats`, `/admin/referrals/settings`, `/admin/referrals/payouts` y `/admin/referrals/payouts/preview` (F19)
- **Escribe:** `POST /admin/referrals/payouts/run`, `POST /admin/referrals/payouts/:id/retry`, `POST /admin/referrals/payouts/:id/resolve` (F19: `manual` o `discard`), `DELETE /admin/referrals/:id`, `PATCH /admin/referrals/:id`, `POST /admin/referrals`, `POST /admin/referrals/:id/rotate-link`, `POST /admin/referrals/photo`
- **Módulos relacionados:** `GlobalFilterBar.jsx`, `PayoutAccountFields.jsx`, `ReferralDetailPanel.jsx`, `adminAuth.js`, `adminOrders.js`, `adminReferrals.js`, `adminSellers.js`, `icons.jsx`

![Referidos / Promotores a 1440 px](capturas/referrals-1440.jpg)

![Referidos / Promotores a 390 px](capturas/referrals-390.jpg)

---

<a id="setup"></a>
## Configuración de la óptica (`setup`)

- **Archivo:** `src/admin/Setup.jsx` · **Grupo del menú:** Administración · **Ve:** dueño/superadmin
- **Ficha:** grupo Administración · dueño y superadmin
- **Lee:** `/admin/tenant`, `/admin/tenant/setup`
- **Escribe:** `POST /admin/tenant`
- **Módulos relacionados:** `BrandEditor.jsx`, `adminAuth.js`, `adminOrders.js`, `adminTenant.js`

![Configuración de la óptica a 1440 px](capturas/setup-1440.jpg)

![Configuración de la óptica a 390 px](capturas/setup-390.jpg)

---

<a id="team"></a>
## Equipo (`team`)

- **Archivo:** `src/admin/Team.jsx` · **Grupo del menú:** Administración · **Ve:** dueño/superadmin
- **Ficha:** grupo Administración · dueño y superadmin
- **Lee:** `/admin/establishments`, `/admin/pos/terminals`, `/admin/sellers`, `/admin/team`
- **Escribe:** `DELETE /admin/team/:id`, `DELETE /admin/team/:id/sessions`, `POST /admin/team`, `POST /admin/team/:id/owner`, `POST /admin/team/:id/password`, `POST /admin/team/:id/role`, `POST /admin/team/:id/status`, `POST /admin/team/:id/stores`
- **Reglas del negocio:**
  - Reglas de roles intactas: canEditRole, canRemove, canMakeOwner y grantable (solo el dueño concede superadmin). Eliminar, desactivar y cerrar sesiones piden confirmación.
- **Módulos relacionados:** `DataTable.jsx`, `StaffAvatar.jsx`, `StaffProfile.jsx`, `adminAuth.js`, `adminOrders.js`, `adminSellers.js`, `adminStores.js`, `adminTeam.js`

![Equipo a 1440 px](capturas/team-1440.jpg)

![Equipo a 390 px](capturas/team-390.jpg)

---

<a id="catalogsync"></a>
## Sincronización (`catalogsync`)

- **Archivo:** `src/admin/CatalogSync.jsx` · **Grupo del menú:** Administración · **Ve:** dueño/superadmin
- **Ficha:** grupo Administración · dueño y superadmin
- **Lee:** `/admin/catalog-sync`, `/admin/catalog-sync/runs/:id`
- **Escribe:** `POST /admin/catalog-sync/runs`, `POST /admin/catalog-sync/runs/:id/cancel`, `POST /admin/catalog-sync/settings`
- **Módulos relacionados:** `DataTable.jsx`, `adminAuth.js`, `adminF8.js`, `adminOrders.js`, `catalogSync.js`, `icons.jsx`

![Sincronización a 1440 px](capturas/catalogsync-1440.jpg)

![Sincronización a 390 px](capturas/catalogsync-390.jpg)

---

<a id="alerts"></a>
## Alertas (`alerts`)

- **Archivo:** `src/admin/AlertRules.jsx` · **Grupo del menú:** Administración · **Ve:** dueño/superadmin, supervisor
- **Ficha:** grupo Administración · dueño y superadmin; el supervisor, solo las suyas
- **Lee:** `/admin/pos/context`, `/admin/sales-alerts/deliveries`, `/admin/sales-alerts/rules`, `/admin/team`
- **Escribe:** ninguna (solo lectura)
- **Módulos relacionados:** `DataTable.jsx`, `adminApi.js`, `adminF8.js`, `adminTeam.js`, `icons.jsx`, `posApi.js`

![Alertas a 1440 px](capturas/alerts-1440.jpg)

![Alertas a 390 px](capturas/alerts-390.jpg)

---

<a id="logbook"></a>
## Bitácora (`logbook`)

- **Archivo:** `src/admin/Logbook.jsx` · **Grupo del menú:** Administración · **Ve:** dueño/superadmin
- **Ficha:** grupo Administración · dueño y superadmin (`?tab=audit` y `?tab=oplog` redirigen aquí)
- **Lee:** ninguna
- **Escribe:** ninguna (solo lectura)
- **Reglas del negocio:**
  - Solo lectura. `/admin/audit` y `/admin/operation-log` solo responden a dueño y superadmin.
- **Módulos relacionados:** `AuditLog.jsx`, `OperationLog.jsx`, `adminF8.js`

![Bitácora a 1440 px](capturas/logbook-1440.jpg)

![Bitácora a 390 px](capturas/logbook-390.jpg)

---

<a id="security"></a>
## Seguridad (`security`)

- **Archivo:** `src/admin/Security.jsx` · **Grupo del menú:** Administración · **Ve:** dueño/superadmin
- **Ficha:** grupo Administración · dueño y superadmin
- **Lee:** `/admin/security-status`
- **Escribe:** `POST /admin/maintenance/purge-orders`
- **Reglas del negocio:**
  - Nunca muestra un secreto: el servidor solo dice pasa/no pasa. La zona de peligro exige informe previo y la frase exacta `BORRAR PEDIDOS`.
- **Módulos relacionados:** `adminApi.js`, `adminAuth.js`, `adminOrders.js`, `icons.jsx`

![Seguridad a 1440 px](capturas/security-1440.jpg)

![Seguridad a 390 px](capturas/security-390.jpg)

---

<a id="aiusage"></a>
## Consumo IA (`aiusage`)

- **Archivo:** `src/admin/AiUsage.jsx` · **Grupo del menú:** Administración · **Ve:** dueño/superadmin
- **Ficha:** grupo Administración · dueño y superadmin
- **Lee:** `/admin/ai-usage`
- **Escribe:** `DELETE /admin/ai-usage/alerts/:id`, `DELETE /admin/ai-usage/entries/:id`, `POST /admin/ai-usage/entries`
- **Módulos relacionados:** `adminAuth.js`, `aiUsage.js`, `charts.jsx`, `icons.jsx`, `ui.jsx`

![Consumo IA a 1440 px](capturas/aiusage-1440.jpg)

![Consumo IA a 390 px](capturas/aiusage-390.jpg)

---

<a id="weeklyreport"></a>
## Reporte semanal (`weeklyreport`)

- **Archivo:** `src/admin/WeeklyReport.jsx` (+ `adminWeeklyReport.js`, `f20-weekly-report.css`, textos en `src/i18n/parts/f20-weekly-report.js`) · **Grupo del menú:** Administración · **Ve:** dueño y administrador (los demás roles no tienen la entrada; con un servidor sin F20 la pantalla lo explica y no ofrece nada)
- **Ficha:** envío semanal (interruptor, día y hora, destinatarios con «Copia interna») · semana en curso y semana anterior con cifras por plataforma y su cobertura · descargas de PDF, prueba y muestra · historial de 26 semanas
- **Lee:** `GET /admin/reports/weekly?week=`, `/admin/reports/weekly/history`, `/admin/reports/weekly/settings`, `…/pdf`, `…/sample.pdf`
- **Escribe:** `PATCH /admin/reports/weekly/settings`, `POST /admin/reports/weekly/test` (con confirmación)
- **Módulos relacionados:** `ui/index.js` (Toggle, KpiRow, Section, Tabs, Modal, SaveButton), `DataTable.jsx`, `adminApi.js`
- **Capturas:** a 1440 y 390 px en el informe `INFORME-F20-frente.md` (carpeta temporal de trabajo; no se guardan en el repositorio).

---

<a id="storeorders"></a>
## Pedidos de tienda (`storeorders`)

- **Archivo:** `src/admin/StoreOrders.jsx` · **Grupo del menú:** (sin menú: se llega por enlace) · **Ve:** dueño/superadmin, supervisor, encargado (por enlace desde el Ejecutivo)
- **Ficha:** sin entrada en el menú del dueño (allí se ve el Ejecutivo) · supervisor y encargado
- **Lee:** `/admin/order-board`, `/admin/sales-analytics/sales`
- **Escribe:** `POST /admin/order-board/:id/stage`
- **Módulos relacionados:** `CostBreakdown.jsx`, `DataTable.jsx`, `GlobalFilterBar.jsx`, `SaleDetailPanel.jsx`, `StageBar.jsx`, `StoreFilter.jsx`, `adminApi.js`, `adminAuth.js`

![Pedidos de tienda a 1440 px](capturas/storeorders-1440.jpg)

![Pedidos de tienda a 390 px](capturas/storeorders-390.jpg)

---

<a id="profile"></a>
## Mi perfil (`profile`)

- **Archivo:** `src/admin/StaffProfile.jsx` · **Grupo del menú:** Mi trabajo · **Ve:** todos (el dueño y el superadmin la abren desde la cabecera, sin entrada de menú)
- **Ficha:** todos los roles (en el menú del dueño va oculta: se abre desde la cabecera) y editor de perfil de cada persona en Equipo
- **Lee:** `/admin/team/:id/profile`, `/admin/team/me/profile`
- **Escribe:** `DELETE /admin/team/me/sessions`, `POST /admin/team/:id/profile`, `POST /admin/team/me/profile`, `POST /admin/team/password`
- **Módulos relacionados:** `AddressChoice.jsx`, `AddressInput.jsx`, `adminAuth.js`, `adminTeam.js`, `icons.jsx`

![Mi perfil a 1440 px](capturas/profile-1440.jpg)

![Mi perfil a 390 px](capturas/profile-390.jpg)

## F11. Cambios de estructura por pantalla

Estado de cuenta (mes): grupos de gasto plegados. Estado de cuenta de ventas: franjas plegadas. Configuración de la óptica: pestañas Primeros pasos, Perfil, Marca (Guardar perfil en barra pegada). Punto de venta (configuración): pestañas Terminales, Métodos, Límites y recargos, Reclamaciones. Sincronización de catálogo: pestañas Estado y ejecución, Programación, Historial. Consumo IA: pestañas Saldos y alertas, Consumo, Llamadas. Reporte financiero: categorías y reparto plegados. Seguridad: grupos plegados salvo los que tienen avisos. Costos de tienda: cascada plegada, «Añadir costo» en la cabecera. Cobros pendientes: el cobro se hace en un panel lateral. Caja, Perfil, Promociones: botón principal en barra pegada. Tablero de ventas: solo la serie abierta al inicio. Tiendas, Vendedores, Referidos, Métodos de pago: activar o desactivar se ve al instante (con «Reintentar» si falla).

## F11b. Menos desplazamiento (cierre)

Pedidos: un solo paginador (el del servidor), filtros tras «Filtros (n)» en teléfono, sin «Avanzar a:» vacío. Estado mensual: cifras y cascada a la vista; el detalle línea por línea y los avisos van plegados (el total y «Cuadra» quedan en la cabecera). Reporte financiero: categorías plegadas con «Ver líneas». Costos por tienda: Liquidación y Comisiones plegadas con su cuenta; «Costos registrados» en tarjetas de 2 líneas en teléfono. Seguridad: dos columnas a ≥1200 px. Pacientes y Ventas: 15 filas por página en escritorio. Libro diario, Antigüedad de cobros, Cuadre, Tiendas, Rentabilidad, Tablero de ventas y Estado de tiendas: resúmenes plegados y listas de 2 líneas en teléfono. Alertas: el aviso de error al guardar ofrece «Reintentar».

## F13b · Ventanas de detalle añadidas (6-dic-2026)
- **Estado mensual:** las 8 tarjetas (Ingreso neto, Costo de lo vendido, Ganancia bruta, Gastos variables, Gastos fijos, Total del costo, Resultado, A pagar este mes) abren la ventana con las partes que suman la cifra. El documento de abajo no cambia.
- **Caja:** Debe haber ahora, Fondo inicial, Cobrado en efectivo, Devoluciones, Entradas y Salidas manuales (los movimientos del turno; sin movimientos, «sin desglose»).
- **Cobros pendientes / Antigüedad de saldos:** una fila por venta o por paciente; el Total es la cifra de la tarjeta.
- **Costos por tienda:** las cinco tarjetas y las celdas de la cascada abren la misma ventana común (pestañas Ventas, Ganancia, Costos, Margen, Resultado, Punto de equilibrio).
- **Mi panel:** Hoy, Esta semana y Este mes abren «Mis ventas» del tramo (solo las del propio vendedor: nunca costo, margen ni datos de otra persona). El vendedor ve el panel en pestañas: Resumen · Mis ventas · Cobros pendientes.
- **Rentabilidad:** Pedidos, Venta bruta, Costo de lo vendido (desglose estricto por tipo y pedido) y Ganancia bruta; Margen de contribución sin desglose (el servidor no manda el margen por pedido).
- **Vendedores y Referidos:** cada cifra abre una lista por persona que suma la cifra.
- **Promociones:** no tiene tarjetas de cifras (es una lista editable).

## F15 · Ventanas de detalle: cifras añadidas y «sin desglose» resueltas (6-dic-2026)
- **Aprobaciones POS:** Pendientes (conteo y monto) y «Más antigua» (sin desglose: es una sola fecha, la ventana lo dice).
- **Ventas de tienda:** las cuatro tarjetas desglosan solo si la lista llega entera (el servidor corta en 50 y no avisa de más páginas); con 50 o más ventas dicen «sin desglose» y por qué.
- **Depósitos de caja:** Por depositar, Cierres pendientes y Depositado en el mes (filas por cierre o depósito).
- **Descuentos y anulaciones:** por vendedor, porcentaje (fórmula descuento ÷ lista), anulaciones y borrados (parcial si la lista es más corta que el conteo).
- **Libro diario:** Débito y Crédito por cuenta, Resultado (fórmula) y Líneas (conteo).
- **Costos del Ejecutivo:** Cobrado, Neto y Ganancia (una fila por pedido; parcial si `truncated`), Costo (`CogsBody`), Objetivo (fórmula base neta × %) e Incompletos (conteo).
- **Panel de cada promotor:** Visitas (conteo), Conversión (pedidos ÷ visitantes únicos), Ganado histórico (sin desglose por diseño), Pagado (pagos no anulados ni fallidos), Pendiente (ganado − pagado). Las ventanas se abren sobre el cajón.
- **Las once antes «sin desglose»:** Comisión, Saldo por cobrar, Gastos de operación, Utilidad neta (fórmula), Aprobaciones/Anulaciones/Aseguradoras de Estado de tienda, Descuentos dados, Impuesto cobrado, Deben las aseguradoras y Margen de contribución. Si el servidor no manda el campo F16 (no redesplegado) vuelven a «sin desglose» con su porqué.
- **1440×900:** Pedidos y Rentabilidad ≤ 1,6 ventanas. **1280×720:** Vendedores, Estado mensual, Panel de ventas y Estado de tienda ≤ 1,8.

## F22 · Vector fiscal (Ejecutivo · 14-dic-2026)
Botón «Vector fiscal» en la cabecera del Ejecutivo (sólo si el rol ve costos). Ventana: controles (tienda, período, «Imprimir / guardar PDF», casilla «incluir detalle por persona» sólo si el servidor mandó personas), leyenda, y las secciones Entradas / Impuesto / Salidas / Saldo / Por cobrar / Por tienda / Mes a mes / Puente / Comprobaciones. Los grupos de salidas se pliegan (Salarios siempre abierto). Cada renglón abre «Cómo se calcula» con sus operandos reales y enlaces a lo que lo compone. En el teléfono (390 px) las tablas de varias columnas se desplazan dentro de su caja, sin desbordar la ventana.

## F23 · Vector fiscal y ventanas contables, pulidas (15-dic-2026)
La ventana del Vector fiscal ahora es una franja de 5 tarjetas pulsables más acordeones con resumen (todo cerrado salvo el Saldo; «Abrir todo / Cerrar todo»). Cada cifra de «Por tienda» y «Mes a mes» es un botón que explica su origen con cifras reales y, si es negativa, por qué. Toda ventana de detalle (Vector fiscal, contabilidad F21, Ejecutivo) trae el botón «PDF / Imprimir» y el fondo desenfocado cubre toda la pantalla. El PDF lleva el membrete del negocio y, si se deja marcada «Incluir anexo de cálculo», el anexo «Cómo se calcula cada cifra».

## F23b · Cierre del pulido contable (15-dic-2026)
- **Resultado por tienda:** la tabla (abierta) tiene cada cifra de ventas netas, contribución, fijos, resultado y equilibrio como botón; el globo dice qué es, la fórmula con las cifras de esa tienda y, si es negativa, por qué (con «Ver desglose completo» a la ventana de esa tienda y mes). La ventana de contabilidad abre con «Por qué es negativo» arriba en Margen, Resultado y Estado completo cuando corresponde.
- **Vector fiscal:** explicación con una sola lista; aviso de salarios con tiendas y meses; a ≤ 640 px los controles se pliegan en «Más opciones».
- **Ventanas de detalle:** cada acordeón muestra, cerrado o abierto, su resumen (filas, Total, la mayor).
- **Membrete de los PDF:** nombre comercial, razón social, teléfono, correo y sitio del perfil del negocio, tiendas (una línea cada una) y logo.

## F24 · Color, edad y garantía (20-dic-2026)
- **Nueva venta → Cliente:** la fecha de nacimiento muestra «obligatoria si la venta lleva lentes»; con lentes y sin fecha se vuelve a este paso con el motivo. **Precio:** interruptor de garantía por montura (apagado de fábrica), fila «Garantía de montura · 12 meses $30.00» y total de garantías aparte del descuento. **Resumen:** garantía y totales.
- **Pacientes:** columna «Edad» en la lista; en la ficha, la edad junto al nombre y «12 mar 1979 · 47 años» (o «Edad no registrada»).
- **Detalle de la venta:** edad junto al nombre del paciente; por línea, «Garantía vigente hasta 20 dic 2027» o «Garantía vencida el …».
- **Configuración → Punto de venta → Límites y recargos:** tarjeta «Garantía de montura».
- **Contabilidad / Vector fiscal:** renglón «Garantías de montura» en Entradas; columna «Garantías» en Ventas una a una.
- **Tickets (PDF e impresión):** franja de color arriba con el código en una placa blanca; edad; garantía en letra pequeña.

## Garantías (Productos y precios → Garantías) · F26
Lista con nombre, tipo (incluida / de pago), a qué se aplica, precio, meses, impuesto, tiendas y visible. «+ Garantía» abre el formulario con contador de caracteres y vista previa de hoja y de rollo. Una incluida no lleva precio. Ocultar deja de ofrecerla; las ventas hechas no cambian.

## Ficha de venta → «Editar pedido» (F27)

| Sección | Qué se cambia | Quién |
|---|---|---|
| Paciente y fechas | datos del paciente, entrega, fecha prometida, nota | quien puede corregir la venta |
| Montura y lentes | montura (catálogo, tienda o cliente), lentes, fotocromático, antirreflejo, garantías | dueño o superadministrador |
| Costo y precio | montura de la tienda fuera de catálogo: costo y precio de venta, con ganancia antes → después | costo: «Gestionar costos»; precio: dueño o superadministrador |
| Receta | graduación y agudeza visual | quien puede ver y corregir la receta |
| Pagos | la lista de pagos como debió quedar | dueño o superadministrador |

Lo que el rol no puede tocar se ve con candado y el motivo. Una venta anulada no tiene botón.
