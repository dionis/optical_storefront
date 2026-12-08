# INVENTARIO del panel (/admin) — F1 auditoría

Fecha: 2026-12-05. Fuente: lectura de `apps/capri-storefront/src/admin` (95 `.jsx`, ~36 000 líneas con CSS), build de Vite en carpeta temporal, grafo de imports (script), y 32 pantallas ejecutadas con API simulada (`apps/capri-storefront/harness/panel-mock/` (rutas de fixtures T21 y puerto del servidor estático dependen del scratchpad: ajustar en `shots.mjs`)). Nada del código de la app fue modificado.

Cómo leer: las columnas «Rutas» son **heurísticas** (cadenas `/admin/...` halladas en el archivo y sus imports propios; un componente compartido puede arrastrar rutas que la pantalla no llama). El tamaño de chunk es el JS **minificado sin gzip** del chunk lazy de la pestaña (`—` = va en el chunk principal). El CSS propio es el CSS importado por la pestaña (la mayoría de CSS global del panel entra por `AdminPage`).

## 1. Estructura del shell

- Ruta `/admin` → `pages/AdminPage.jsx` → `admin/AdminDashboard.jsx` (781 l.) → `AdminShell.jsx` (menú por grupos `NAV_GROUPS`, AdminShell.jsx:24-76; `navGroupsFor(me)` por rol, AdminShell.jsx:97-137).
- 31 pestañas perezosas (`TAB_IMPORTS` en AdminDashboard.jsx) + `orders` (inline en AdminDashboard.jsx, chunk principal) + `profile`. `LEGACY_TABS` redirige (`?tab=pricing` → `products`). Enlace profundo `?tab=&sub=`.
- Barra superior: título + marca ADMIN + selector de tienda (pastilla) + buscador de producto + idioma + modo oscuro + usuario + Salir. Barra global (GlobalFilterBar.jsx): buscador Ctrl K + selector de tienda (`StoreFilter.jsx`) + período (`periodStore.js`) + exportar (PDF/Excel/CSV vía `useRegisterExport`).
- Roles (AdminShell.jsx): dueño/superadmin ven todo; vendedor solo `mysales, pos, pendingbalances, cash, profile`; supervisor y encargado: grupo Mi trabajo + `storestatus, exec, salesboard, storeorders, offreq, patients` (+ `statement`, `alerts`, `posconfig`, `storecosts`, `referrals` según rol/privilegio).
- Modal de bienvenida (`WelcomeBriefing.jsx`) en CADA carga: `briefingShown()` devuelve false por diseño.

## 2. Pestañas (32)

| Pestaña | Grupo de menú | Rol que la ve | Componente | Archivos propios (cierre de imports) | Líneas | Rutas de servidor (heurístico) | CSS propio | Chunk JS |
|---|---|---|---|---|---|---|---|---|
| `exec` | Resumen | dueño, superadmin; supervisor/encargado | `ExecutiveHub.jsx` | 17 (5633 l.) | 647 | order-board, pos/start-map, products, products/…, sales-analytics/insights, sales-analytics/sales, sales-analytics/summary, sellers/stats | seller-panel.css (10 KB), sales-board.css (8 KB), tables.css (6 KB), ex-costs.css (8 KB), accordion.css (3 KB), backlog-strip.css (8 KB) | 38.70 KB |
| `catalogsync` | Administración | dueño, superadmin | `CatalogSync.jsx` | 3 (890 l.) | 414 | (vía hijos / ver nota) | catalog-sync.css (5 KB) | 13.63 KB |
| `team` | Administración | dueño, superadmin | `Team.jsx` | 9 (1460 l.) | 493 | costing/rules, costing/rules/:x, finance/category-report, finance/rules, finance/rules/import, finance/statement, pricing/commissions, pricing/costs/toggle, pricing/taxes, store-costs, store-costs/:x | — | 17.76 KB |
| `stores` | Tiendas | dueño, superadmin | `Stores.jsx` | 19 (2952 l.) | 245 | web-channel, web-showcase | store-hours.css (2 KB), web-showcase.css (2 KB) | 52.13 KB |
| `security` | Administración | dueño, superadmin | `Security.jsx` | 1 (192 l.) | 192 | maintenance/purge-orders, security-status | — | 5.82 KB |
| `setup` | Administración | dueño, superadmin | `Setup.jsx` | 2 (418 l.) | 230 | (vía hijos / ver nota) | setup.css (2 KB) | 13.84 KB |
| `profile` | Mi trabajo (oculto en menú dueño) | todos | `StaffProfile.jsx` | 5 (840 l.) | 399 | (vía hijos / ver nota) | — | 12.10 KB |
| `audit` | Administración | dueño, superadmin | `AuditLog.jsx` | 3 (260 l.) | 157 | audit${qs | screens.css (8 KB), tables.css (6 KB), accordion.css (3 KB) | 5.01 KB |
| `pos` | Mi trabajo | todos | `PosSale.jsx` | 16 (3712 l.) | 1499 | store-promotions, store-promotions/… | promotions.css (3 KB), pos-tablet.css (10 KB), pos-frame-card.css (6 KB), pos-frame-modes.css (4 KB) | 86.74 KB |
| `possales` | Mi trabajo | todos | `PosSales.jsx` | 5 (902 l.) | 414 | sales-analytics/sales | screens.css (8 KB), tables.css (6 KB), accordion.css (3 KB) | 17.24 KB |
| `approvals` | Mi trabajo (solo dueño/superadmin) | dueño, superadmin | `PosApprovals.jsx` | 2 (212 l.) | 147 | (vía hijos / ver nota) | screens.css (8 KB), accordion.css (3 KB) | 6.47 KB |
| `posconfig` | Tiendas | dueño, superadmin; encargado o payments.manage | `PosConfig.jsx` | 2 (349 l.) | 255 | (vía hijos / ver nota) | lab-surcharges.css (1 KB) | 17.74 KB |
| `alerts` | Administración | dueño, superadmin; supervisor (las suyas) | `AlertRules.jsx` | 1 (187 l.) | 187 | sales-alerts/deliveries, sales-alerts/rules, sales-alerts/rules/… | — | 10.40 KB |
| `aiusage` | Administración | dueño, superadmin | `AiUsage.jsx` | 2 (1756 l.) | 443 | (vía hijos / ver nota) | ai-usage.css (4 KB) | 20.61 KB |
| `oplog` | Administración | dueño, superadmin | `OperationLog.jsx` | 1 (580 l.) | 580 | operation-log, operation-log/… | operation-log.css (8 KB) | 20.57 KB |
| `offreq` | Comercial | dueño, superadmin, supervisor, encargado | `OfflineRequests.jsx` | 2 (261 l.) | 226 | offline-requests, offline-requests/… | offline-requests.css (3 KB) | 8.76 KB |
| `promotions` | Comercial | dueño, superadmin | `Promotions.jsx` | 2 (245 l.) | 214 | store-promotions, store-promotions/… | promotions.css (3 KB), store-hours.css (2 KB) | 10.91 KB |
| `salesboard` | Resumen | dueño, superadmin, supervisor, encargado | `SalesBoard.jsx` | 3 (2006 l.) | 655 | sales-analytics/insights, sales-analytics/sales, sales-analytics/summary | sales-board.css (8 KB), tables.css (6 KB) | 27.87 KB |
| `storestatus` | Resumen | dueño, superadmin; supervisor, encargado (inicio) | `StoreStatus.jsx` | 3 (525 l.) | 422 | store-status | screens.css (8 KB), tables.css (6 KB), accordion.css (3 KB) | 23.62 KB |
| `mysales` | Mi trabajo | todos (vendedor: inicio) | `MySales.jsx` | 8 (1475 l.) | 288 | sales-analytics/me${storeParam, sales-analytics/sales | roles.css (1 KB), screens.css (8 KB), tables.css (6 KB), accordion.css (3 KB) | 12.57 KB |
| `cash` | Mi trabajo | todos | `PosCash.jsx` | 6 (2456 l.) | 282 | pos/cash-report | cash.css (13 KB), screens.css (8 KB), tables.css (6 KB), cash-report.css (5 KB) | 56.10 KB |
| `storecosts` | Tiendas | dueño, superadmin; quien tenga privilegio costs.view/manage | `StoreCosts.jsx` | 6 (1205 l.) | 435 | store-costs, store-costs${storeOnly, store-costs/:x, store-costs/breakdown, store-costs/pnl | pnl-breakdown.css (6 KB), screens.css (8 KB), tables.css (6 KB) | 34.08 KB |
| `finreport` | Tiendas | dueño, superadmin | `FinanceReport.jsx` | 4 (733 l.) | 386 | costing/rules, costing/rules/:x, finance/category-report, finance/rules, finance/rules/import, finance/statement, pricing/commissions, pricing/costs/toggle, pricing/taxes, store-costs, store-costs/:x | finance-report.css (10 KB) | 21.26 KB |
| `statement` | Tiendas | dueño, superadmin; supervisor, encargado | `StoreStatement.jsx` | 5 (1395 l.) | 514 | store-costs/accounts, store-costs/statement | screens.css (8 KB), store-statement.css (7 KB), store-month-statement.css (18 KB), tables.css (6 KB) | 70.16 KB |
| `storeorders` | sin menú de dueño: se añade a supervisor/encargado | supervisor, encargado | `StoreOrders.jsx` | 3 (886 l.) | 813 | order-board, sales-analytics/sales | tables.css (6 KB) | 28.45 KB |
| `pendingbalances` | Mi trabajo | todos | `PendingBalances.jsx` | 7 (1187 l.) | 250 | sales-analytics/sales | roles.css (1 KB), screens.css (8 KB), tables.css (6 KB), accordion.css (3 KB) | 9.52 KB |
| `patients` | Comercial | dueño, superadmin, supervisor, encargado | `Patients.jsx` | 3 (480 l.) | 340 | (vía hijos / ver nota) | patients.css (9 KB), accordion.css (3 KB) | 14.19 KB |
| `costs` | Comercial (Rentabilidad) | dueño, superadmin | `Costs.jsx` | 5 (2321 l.) | 554 | (vía hijos / ver nota) | ex-costs.css (8 KB), accordion.css (3 KB) | 31.43 KB |
| `sellers` | Comercial | dueño, superadmin | `Sellers.jsx` | 14 (4344 l.) | 338 | costing/rules, costing/rules/:x, finance/category-report, finance/rules, finance/rules/import, finance/statement, order-board, pos/start-map, pricing/commissions, pricing/costs/toggle, pricing/taxes, sales-analytics/insights, sales-analytics/sales, sales-analytics/summary, sellers/stats, store-costs, store-costs/:x | screens.css (8 KB), seller-panel.css (10 KB), sales-board.css (8 KB), tables.css (6 KB) | 21.24 KB |
| `referrals` | Comercial | dueño, superadmin; privilegio referrals.manage | `Referrals.jsx` | 6 (1283 l.) | 615 | referrals, referrals/photo, referrals/stats, referrals/… | referrals.css (5 KB), screens.css (8 KB) | 33.35 KB |
| `products` | Comercial | dueño, superadmin | `PricingPanel.jsx` | 45 (11786 l.) | 404 | catalog-sync, catalog-sync/runs, catalog-sync/runs/…, catalog-sync/settings, catalog/brands, catalog/brands/${seg, catalog/frames, catalog/frames/${seg, catalog/uploads, costing/rules, costing/rules/:x, finance/category-report, finance/rules, finance/rules/import, finance/statement, pricing/commissions, pricing/costs/toggle, pricing/frames/across, pricing/frames/band, pricing/frames/cost, pricing/frames/costs, pricing/frames/override, pricing/frames/rule, pricing/lens-designs, pricing/lens-designs/${seg, pricing/lens-materials, pricing/lenses, pricing/matrix, pricing/overview, pricing/taxes, pricing/treatments, pricing/treatments/${seg, products, products/${seg, products/…, store-costs, store-costs/:x | price-matrix.css (41 KB), FinancialStatement.css (3 KB), pnl-breakdown.css (6 KB), pricing-across.css (3 KB), tables.css (6 KB), ex-costs.css (8 KB), accordion.css (3 KB) | 224.57 KB |
| `orders` | Comercial | dueño, superadmin | `AdminDashboard.jsx` | 1 (782 l.) | 782 | (vía hijos / ver nota) | — | — KB |

Notas de la tabla:
- `products` (Productos y precios): `PricingPanel.jsx` es el chunk más pesado de una pestaña (224 KB JS + `pricing.css`/`price-matrix.css` ~116 KB CSS, 45 archivos propios en `admin/pricing/**`). Contiene 5 sub-vistas (Monturas, Estuches, Lentes, Tratamientos, Reglas y comisiones).
- `exec` (Resumen/Ejecutivo) arrastra `SellerPanel`, `SalesBoard`, `StoreOrders`, `ExecutiveCosts`, `charts.jsx` como acordeones: es la pantalla con más código compartido.
- `storeorders` no tiene entrada en el menú del dueño; para el dueño `?tab=storeorders` cae en Ejecutivo (capturas `storeorders-*` = Ejecutivo; ver limitaciones). Solo supervisor/encargado lo ven.
- `orders` (Pedidos) vive dentro de `AdminDashboard.jsx:~600-780` (782 l. el archivo): mezcla shell y pantalla.
- Hijos compartidos que NO son pestaña pero son pantallas: `SaleDetailPanel` (1141 l., 253 KB chunk, panel lateral de venta), `CostBreakdown`, `PnlBreakdown`, `ReferralDetailPanel`, `CashClosePanel`, `OmniSearch`, `StoreMonthStatement`, `StoreAccounts`, `StoreModelDetail`, `StorePricing`, `StoreAssortment`, `StoreHoursEditor`, `StoreTerminals`, `WebStoreCard`, `WebShowcaseCard`, `RulesIO` (finance/).

## 3. Componentes y utilidades compartidos (quién los usa)

| Pieza | Archivo | Usuarios (nº de archivos que lo importan) | Comentario |
|---|---|---|---|
| `DataTable` (orden, columnas plegables, totales, fila expandible, export) | DataTable.jsx (con useColumns, useSortable, SortTh) | **3** pantallas: PendingBalances, PosSales, StoreCosts | Existe y es completo, pero 53 archivos pintan `<table>` a mano |
| `SortTh` + `useSortable` | SortTh.jsx, useSortable.js | DataTable, AuditLog, ReportDoc (sortRows) | |
| `money()` | adminOrders.js:192 | ~27 archivos | formateador canónico, pero hay 6 más (§CODIGO) |
| Caché + SWR | adminCache.js (`cachedGet`, `useCached`, `invalidate`, `useRefreshBump`) | `useCached` solo 2 archivos; 43 archivos llaman `adminGet/adminFetch` directo | patrón T20 no adoptado por todas |
| Filtro de tienda | StoreFilter.jsx + `useActiveStore` | 27 archivos | |
| Período global | periodStore.js | GlobalFilterBar + pantallas con rango | Pedidos, Costos, Caja, Estado de cuenta tienen además su propio selector de fechas |
| Exportar | exportUtils.js, exportXlsx.js, ReportDoc.jsx (672 l.), `useRegisterExport` (37 usos) | casi todas | CSV/PDF/Excel centralizados; hay generadores propios en `finance/rulesXlsx.js`, FiscalReport, CashReport |
| Acordeón | Accordion.jsx | Ejecutivo | |
| Ayuda «?» | help-modal / `Help` | todas | iconos «?» repetidos en cada KPI |
| Gráficas | charts.jsx (1312 l.) | SalesBoard, Ejecutivo, SellerPanel | SVG propio, sin librería |
| Estado vacío | EmptyPeriod.jsx | pocas; el resto escribe su propio `<p className="muted">` | |
| Error boundary | AdminErrorBoundary.jsx | AdminDashboard | |
| Botón/chip/badge | clases `adm-chip`, `adm-btn`… en admin.css | global | sin componente React |

Componentes que **no existen** como pieza compartida: PageHeader, KpiCard/KpiRow, Section/Card, FilterBar unificada, Tabs, Badge, Skeleton, ErrorState, Drawer/Modal genérico, FormRow (ver SISTEMA-DE-DISENO.md).

## 4. Código muerto

Medido con grafo de imports desde `pages/AdminPage.jsx` (script de la auditoría). Candidatos; confirmar antes de borrar.

- **Archivos sin importar**: `admin/ClinicalHistoryCard.jsx` + `admin/clinical-history.css`; `admin/realAnalytics.js`; `components/TryOn.disabled.jsx`. Tests fuera del grafo: `admin/adminCache.test.mjs`, `lib/*.test.mjs` (correcto: son de test).
- **Claves i18n sin uso**: es = en = 7 209 claves `adm.*` (paridad correcta). ~496 candidatas sin referencia literal; son familias enteras: `adm.exec.*` antiguo (title, demoNote, allClear, alertPay…), `adm.cat.*`, `adm.kpi.h.*`, `adm.price.costs/lenses`, `adm.cm.*`, `adm.import*/adm.reset*/adm.demoBanner/adm.clearDemo/adm.real.*` (restos del modo demo). Se excluyeron 2 431 claves que casan con prefijos dinámicos (`t(\`adm.ss.att.${kind}\`)`), por eso la cifra real puede ser menor. Lista completa en el scratchpad `f1/i18n-unused.json` (copiada a `apps/capri-storefront/harness/panel-mock/` (rutas de fixtures T21 y puerto del servidor estático dependen del scratchpad: ajustar en `shots.mjs`)).
- **CSS sin uso (candidatos por prueba de subcadena, falsos positivos posibles con clases dinámicas)**: 191 clases; la mayor parte en `admin.css` (99 de 620: `adm-side-logo`, `adm-tip-pop`, `adm-grid-3`, `adm-txt`, `adm-search`, `exec-chip`, `pp-tag`, `adm-prodlist*`…). `clinical-history.css` entero. Detalle por archivo en `css.json`.
- **Rutas de servidor que el panel no llama** (26 de 188; el resto sí aparece en el código del panel): `ai-usage/ingest`, `catalog-sync/worker/{claim,runs/:id/finish,progress}` (son del worker, no del panel: correcto), `frame-media/*` (11 rutas, las usa un script/worker, no el panel), `ocr-settings`, `me/scope`, `store-settings`, `tryon-results`, `sales-analytics/{breakdown,export,timeseries}`, `pricing/matrix/{cell,import,toggle}` (probablemente se llaman con rutas armadas dinámicamente: verificar), y **`finance/reconcile`: el juez de la cascada no tiene ninguna pantalla** (solo scripts).
- Restos del modo demo en producción: `admin/seed.js` + `analytics.js` arrastran `data/products.js` (catalog-data 386 KB) al arranque del panel.

## 5. Peso de arranque (build de producción)

| Pieza | KB (sin gzip) |
|---|---|
| Diccionario admin `admin-*.js` (es+en, todas las pestañas) | 928 (270 gz) |
| `SaleDetailPanel` (cargado en frío por import estático de `useSalePanel` en AdminDashboard) | 254 + CSS 110 |
| catalog-data | 387 |
| index | 197 |
| i18n | 165 |
| vendor + deps | 157 + 145 |
| AdminPage | 61 |
| qrcode | 39 |
| **Cierre eager de /admin** | **≈ 1,4 MB JS + ~0,9 MB diccionario + CSS: `admin-*.css` 128 KB + `index-*.css` 369 KB (CSS de la tienda pública cargado también en el panel)** |
