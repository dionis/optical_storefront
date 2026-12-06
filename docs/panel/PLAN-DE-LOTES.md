# PLAN-DE-LOTES — F2..Fn (propuesta de la auditoría F1)

Orden por valor para el dueño: primero lo financiero y lo de uso diario. Cada lote = 4–6 pantallas, un solo estilo, verificación con capturas antes/después en 1440 y 390 + `GET /admin/finance/reconcile` + build/lint/eslint + paridad es/en. Reglas del programa en todos: cascada T18/T19/T21, sin ceros mientras carga, datos viejos atenuados, «Reintentar», teclado, 390–1920.

## F2 — Cimientos (sin cambiar pantallas)

Archivos a crear en `apps/capri-storefront/src/admin/ui/` (todo nuevo; no se toca nada existente salvo exportar desde ellos):
1. `tokens.css` — escala de tipografía, espaciado, radios, z-index, movimiento (SISTEMA-DE-DISENO §1), apoyada en `--adm-*` existentes; sin hex nuevo.
2. `format.js` — `fmtMoney`, `fmtPct`, `fmtDelta`, `fmtDate*` (local/zona de tienda) que envuelven `adminOrders.js:money`; test unitario (`format.test.mjs`).
3. `dates.js` — `ymdLocal`, rangos; sustituye a las 8 `ymd`. (Test en límites 19:00.)
4. `useAdminQuery.js` — sobre `adminCache.js` (SWR, dim de datos viejos, `loading/refreshing/error/retry`), test.
5. `Money.jsx`, `Pct.jsx`, `Delta.jsx`.
6. `PageHeader.jsx`, `Section.jsx`, `KpiCard.jsx` + `KpiRow.jsx`.
7. `Badge.jsx`, `Chip.jsx`, `EmptyState.jsx`, `Skeleton.jsx`, `ErrorState.jsx`.
8. `Tabs.jsx`, `FormRow.jsx`, `Drawer.jsx`/`Modal.jsx`, `ExportMenu.jsx`.
9. `FilterBar.jsx` — fusiona `GlobalFilterBar` (un solo selector de tienda/período/búsqueda; `lockStore`).
10. `ui.css` — estilos con tokens; `DataTable.jsx` existente se amplía (paginación, densidad, tarjeta móvil de 3 niveles, loading/error) sin romper sus 3 usos.
11. Página de pruebas `harness/ui.html` + `ui.jsx` (el repo ya tiene `harness/*.html`) con todos los componentes en es/en, claro/oscuro, 390/1440.
12. Quitar de la carga inicial: `useSalePanel` perezoso (AdminDashboard.jsx:21), `seed/analytics` fuera de producción, i18n por idioma (CODIGO §4). Opcional: separar entrada CSS del panel.
**Riesgo**: bajo (solo añade). **Verificación**: build, tests nuevos, capturas del harness, tamaño de arranque medido en navegador (antes/después).

## Lotes de pantallas

| Lote | Pantallas | Cambios concretos | Componentes | Riesgo | Verificación |
|---|---|---|---|---|---|
| **F3 — Resumen del dueño** | `exec`, `storestatus`, `salesboard`, barra superior/menú (shell) | Quitar buscador de precios duplicado y selector duplicado; período siempre visible; KPIs 5 primarios + «ver más»; Estado de tienda obedece al filtro; resumen del día 1 vez al día | PageHeader, KpiRow, Section, FilterBar, Money, Delta, Skeleton/ErrorState | medio (pantalla más usada) | capturas, `reconcile`, mismas cifras antes/después |
| **F4 — Finanzas por tienda** | `statement`, `finreport`, `storecosts`, `costs`, `stores` (bloque Resultado) | Una cascada visual única (la de T21) usada por Estado, Rentabilidad y Ejecutivo; un solo selector; tabla única; «1 partidas»; banda «Cuadra con reconcile ✔» (ver FC-1) | DataTable, KpiRow, Money/Pct, Tabs, Section, ExportMenu | **alto** (dinero) | reconcile y comparar a mano 3 meses del simulador y 1 real con el dueño |
| **F5 — Caja y cobros diarios** | `cash`, `pendingbalances`, `possales`, `mysales`, `approvals` | Fila-tarjeta móvil de 3 niveles; totales al pie; «Cobrar» siempre visible; distinguir 0 de sin datos | DataTable, Badge, Drawer, EmptyState, Skeleton | medio | capturas 390, flujo cobrar saldo |
| **F6 — Venta y pedidos** | `pos`, `orders`, `storeorders`, `offreq`, `patients` | Dividir PosSale en pasos (sin cambiar lógica); Pedidos usa filtro global; quitar «Sin cambios disponibles» repetido | FilterBar, DataTable, FormRow, Drawer (SaleDetailPanel perezoso), Tabs | **alto** (PosSale 1 498 l.) | prueba de venta completa (T14/T15), capturas |
| **F7 — Comercial** | `products`, `promotions`, `sellers`, `referrals`, `posconfig` | Productos: dividir por sub-vista (lazy); Vendedores: tarjeta compacta (redes plegables); Punto de venta: FormRow con etiquetas visibles | Section, FormRow, Tabs, Chip, DataTable | medio-alto (matriz de precios con 45 archivos) | pruebas de matriz existentes + capturas con datos reales |
| **F8 — Administración** | `setup`, `team`, `catalogsync`, `alerts`, `audit`, `oplog`, `security`, `aiusage`, `profile` | Patrón de configuración común; acciones secundarias en menú «⋯»; fusionar `audit` y `oplog` en una bitácora con dos filtros | Section, FormRow, DataTable, Badge, Modal | bajo | capturas, permisos por rol |
| **F9 — Pulido global** | todo | Escala tipográfica aplicada; retirar `!important` y CSS muerto; i18n huérfano; contraste AA y foco; modo oscuro verificado; 1920 | tokens | medio | barrido a 390/768/1440/1920, claro/oscuro |

## FC — Contabilidad que NO necesita decisión del dueño
- **FC-1** Pantalla/banda de **Cuadre** que llama `GET /admin/finance/reconcile` (MAPA §B2).
- **FC-2** Reporte de **antigüedad de cuentas por cobrar** (pacientes y aseguradoras), exportable (B6).
- **FC-3** Unificar **punto de equilibrio** en la fórmula de la cascada (B7).
- **FC-4** Unificar fechas a hora local de la tienda (corrige las dos `ymd` UTC) y un solo formato de %.
- **FC-5** Registro de **pago real de costos** (fecha, método, referencia) y lista «a pagar» (B4) — requiere migración pero no decisión.
- **FC-6** Registro de **depósito** por sesión de caja (B8).
- **FC-7** Reporte «descuentos y anulaciones por vendedor y mes».
- **FC-8** Exportación de **libro diario** con las cuentas 4100…7900 ya definidas en T21.

## Necesitan decisión del dueño (no hacer sin él)
Cierre de período (quién y desde cuándo), impuesto por jurisdicción, base de comisión (venta vs pago), reserva 3 %, presupuesto, inventario, nómina (¿dónde está el módulo cifrado?), Google Sheet Costo/Margen.

## FD — Documentación
- Crear `docs/panel/`: `README.md` (mapa del panel = INVENTARIO), `SISTEMA-DE-DISENO.md`, `DATOS-Y-CACHE.md` (adminCache + useAdminQuery), `ROLES.md` (navGroupsFor), `CONTABLE.md` (cascada y reconcile).
- Cabecera explicativa en todo módulo nuevo y en `ReferralDetailPanel.jsx` (único sin ella); mantener el estilo actual (dónde se usa, reglas del dueño).
- Copiar el banco de pruebas a `harness/panel-mock/` y documentar `node shots.mjs` para repetir las capturas en cada lote.
