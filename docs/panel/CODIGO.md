# CODIGO — auditoría técnica del panel (F1)

Alcance: `apps/capri-storefront/src/admin` (95 `.jsx` + `.js` + 50 `.css`, ~36 000 líneas) y lo que el panel arrastra. Mediciones: build de Vite en carpeta temporal, grafo de imports (script), grep, y trazado de llamadas en 23 pestañas con Playwright sobre la API simulada. Sin cambios en la app.

## 1. Duplicados

| Tema | Hallazgo | Evidencia | Consolidar en |
|---|---|---|---|
| **Formato de dinero** | 1 canónico (`money(amount, currency, lang)` adminOrders.js:192, ~27 importadores) + al menos 9 locales: `money` AdminDashboard.jsx:130 (`toLocaleString("en-US")` fijo, ignora idioma), `fmt` charts.jsx:66, `usd` pricing/matrix/model.js:42 (centavos→dólares), `usd` en FramesSection.jsx:168/450/872, `fmt` StorePricing.jsx:62, StoreModelDetail.jsx:29, `fmt` PosSale.jsx:174, `money` ExecutiveCosts.jsx:252; 74 `toLocaleString/toFixed(2)` sueltos; 3 `Intl.NumberFormat` | grep | `ui/Money` + `fmtMoney` único |
| **Formato de %** | 5 versiones con redondeos y espacio distintos: Costs.jsx:26 («68.7%»), ExecutiveCosts.jsx:37 (0 dec.) y :40, FinanceReport.jsx:72 y PnlBreakdown.jsx:40 («68.7 %»), SaleDetailPanel.jsx:605. El mismo margen sale como `69%`, `68.7%` o `68.7 %` según pantalla. | grep | `ui/Pct` |
| **Fechas** | `ymd()` definida 8 veces (periodStore.js:50, StoreStatement.jsx:44, StoreOrders.jsx:96 — exportada —, CashReport.jsx:30, AdminDashboard.jsx:137 y Costs.jsx:18 en **UTC** `toISOString` vs las otras en hora local, ExecutiveCosts.jsx:36, PosSales.jsx:40, OperationLog.jsx:385). **Riesgo contable**: las versiones UTC cambian de día a partir de las 19:00 hora de Miami/Houston (UTC-5/-6) y pueden mover una venta de día. `fmtDate/dayLabel/shortDate` en 6 sitios (SaleDetailPanel.jsx:49/52, SaleDocuments.jsx:64, PosSales.jsx:137, PriceMatrix.jsx:498, StoreOrders.jsx:308, SaleDateCard.jsx:60). | grep | `lib/dates.js` (local + zona de la tienda) |
| **Tablas** | `DataTable` completo (DataTable.jsx, 1-45 documenta API) usado por 3 pantallas; 53 archivos con `<table>`; orden duplicado (`useSortable` también en AuditLog.jsx:17,36). | grep | DataTable |
| **fetch + estado** | `adminGet/adminFetch` en 43 archivos; `useCached` (patrón T20 con SWR) solo en 2; 276 `useEffect` en `admin/*.jsx`. Cada pantalla repite `loading/error/data` + efecto + cancelación. | grep | `useAdminQuery(url, opts)` sobre `adminCache.js` |
| **Exportar CSV/PDF/Excel** | Centralizado en `exportUtils.js`, `exportXlsx.js`, `ReportDoc.jsx` (672 l.) + `useRegisterExport` (37 usos), pero con generadores propios: `finance/rulesXlsx.js:26`, FiscalReport, CashReport, botones «Imprimir/CSV» de Estado de cuenta. | grep | un `ExportMenu` |
| **Selector tienda/período** | Global: `StoreFilter.jsx` (27 importadores), `periodStore.js`, `GlobalFilterBar.jsx`. Locales: Estado de cuenta (chips Consolidado/Op1/Op2 + Mes/Rango/Año), Pedidos (Desde/Hasta + chips 7/30/90), Costos, Caja, ExecutiveCosts, OperationLog, Sellers.jsx:92, StoreAccounts.jsx:208. | capturas + grep | `FilterBar` |

## 2. Archivos gigantes (candidatos a dividir)

| Archivo | Líneas | Propuesta |
|---|---|---|
| admin.css | 1 994 (161 KB, 24 `!important`, 99 clases sin uso) | partir en tokens / shell / componentes `ui` / por pantalla |
| PosSale.jsx | 1 498 (chunk 86 KB) | un archivo por paso del asistente (Paciente, Receta, Montura, Lentes, Cobro, Resumen) |
| charts.jsx | 1 312 | un archivo por gráfica (Barras, Línea, Dona, Cascada) |
| SaleDetailPanel.jsx | 1 141 (254 KB chunk + 110 KB CSS en carga inicial) | dividir por pestañas del panel y cargar perezoso |
| StoreOrders.jsx | 812 | tabla + filtros + acciones |
| AdminDashboard.jsx | 781 | sacar `orders` (pantalla de pedidos) a `Orders.jsx`; shell queda en ~300 |
| ReportDoc.jsx | 672 | motor PDF / Excel / CSV |
| SalesBoard.jsx 654, ExecutiveHub.jsx 646, Referrals.jsx 614, OperationLog.jsx 579, SellerPanel.jsx 562, Costs.jsx 553 | | |

## 3. CSS global vs por pantalla y `!important`
- 53 `!important` en `admin/*.css` (admin.css 16, sale-detail 5, help-modal 4, cash-report 4, tables 3, store-month-statement 3); ~102 si se suma `pricing/**` (`price-matrix.css` 32). Casi todos son parches de especificidad entre `admin.css` y los CSS de pantalla (`responsive.css`, `polish.css`, `screens.css` son capas de corrección).
- CSS por pantalla se importa desde el componente, pero el chunk `AdminPage` trae igualmente `admin.css` completo, `tables.css`, `responsive.css`, `polish.css`, `screens.css` y el CSS de la tienda pública (`index-*.css` 369 KB).
- 191 clases candidatas sin uso (prueba por subcadena; ver INVENTARIO §4).

## 4. Peso y carga diferida
- Cierre eager de `/admin` ≈ 1,4 MB JS + diccionario 928 KB (270 KB gz) + 497 KB CSS.
- **Ahorros estimados** (sin tocar comportamiento):
  1. Diccionario i18n: cargar por idioma y por grupo de pestañas (`admin-base.js` 246 KB fuente + partes; hoy es+en de las 32 pantallas) → −500 a −650 KB sin gzip (−150 KB gz).
  2. `useSalePanel` importado estático en AdminDashboard.jsx:21 arrastra `SaleDetailPanel` (254 KB + 110 KB CSS) al arranque → `lazy()` en el primer clic: −250 KB JS y −110 KB CSS en frío.
  3. `analytics.js` → `seed.js` → `data/products.js` (catalog-data 386 KB) por restos del modo demo (`ensureSeed` AdminDashboard.jsx:3) → quitar demo del bundle de producción: −380 KB (**verificar con traza de red real: solo se midió el grafo**).
  4. CSS de la tienda pública en el panel (369 KB) → separar entrada `admin` de la pública: −300 KB aprox.
  5. Fuentes por `@import` a Google (admin.css:1) bloqueantes → autoalojar y `preload`: mejor primer pintado.
  - Total estimado de carga inicial: de ≈2,8 MB crudos a ≈1,0–1,3 MB (−55 %). Estimación de grafo, no medida en navegador real.
- Candidatos a lazy dentro de pestañas: `charts.jsx` (28 KB) en Ejecutivo/SalesBoard; `PricingPanel` ya es lazy pero trae 224 KB: dividir por sub-vista (Monturas / Estuches / Lentes / Tratamientos / Reglas); `qrcode` (39 KB) solo en Vendedores/Referidos; `ReportDoc` solo al exportar.

## 5. Llamadas a la API por pantalla
Trazado con simulador (primer pintado): 3–5 llamadas por pestaña (`/version`, `team/me`, `establishments`, `pos/start-map` son del shell), `posconfig` 11 (mayor), `sellers` y `approvals` repiten una ruta (`/admin/sellers`, `/admin/pos/discount-approvals`). No se detectaron cascadas largas en serie en las pantallas trazadas, pero **Ejecutivo, Estado de tienda, Pedidos y Estado de cuenta (las que más consultas hacen) no quedaron en el trazado final**: no evaluado con rigor. Sospecha por lectura: `exec` pide `sales-analytics/{insights,sales,summary}`, `order-board`, `sellers/stats` y `products` en el mismo montaje (ExecutiveHub.jsx + hijos) y cada acordeón vuelve a pedir su parte al abrirse. Re-render evidente: KPIs de Ejecutivo se recalculan en cada cambio del período (sin `useMemo` por tarjeta).
- `bootQueries.js` precarga; `adminCache.js` ofrece SWR (`cachedGet … swr`, `invalidate`, `useRefreshBump`) pero 43 archivos lo ignoran.

## 6. Estado de documentación por módulo
- Casi todos los módulos tienen cabecera explicativa (en español, con «Dónde se usa» y reglas del dueño): de 95 `.jsx/.js` en `admin/`, **solo `ReferralDetailPanel.jsx`** carece de comentario inicial. Muy buenas: DataTable.jsx, adminCache.js, AdminShell.jsx.
- `docs/panel/` **no existe** (hay `docs/PRICE-MATRIX.md`, `docs/PATIENTS.md`, `docs/PROMOCIONES.md`, `docs/OPERATION-LOG.md` referenciados desde el código; el panel como conjunto no tiene mapa). → FD.
- Comentarios con reglas del dueño incrustadas en código (p. ej. AdminShell.jsx:60-75) son útiles, pero deberían estar también en un doc legible.
- 496 claves i18n huérfanas y ~15 archivos con restos de «demo» (`adm.demoBanner`, `adm.clearDemo`): ruido.
