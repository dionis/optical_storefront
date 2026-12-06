# SISTEMA-DE-DISENO — propuesta F1 para el panel

Lo que ya existe se conserva: `:root` de `admin.css:15-70` (tokens `--adm-*`), modo oscuro por `data-mode="dark"` (admin-theme.css:13-63 y 27 reglas más repartidas en 14 CSS), color de cromo por tienda (`data-store-theme`). El problema no es la falta de tokens sino que **no hay escala cerrada** (tipografía, radios, z-index) y **no hay componentes React** para los patrones que se repiten.

## 1. Tokens

### Color (ya existen; claro / oscuro)
Marca: `--adm-navy #1b1f3a` (texto y cromo), `--adm-gold #c9a24a`, acento `--adm-blue #4f5bd5` (se sustituye por el color de la tienda activa). Semánticos con pareja «soft» y «dark» para texto AA: rojo `#dc3545/#b02a37`, verde `#1a9d6a/#10754d`, ámbar `#d98a0b/#8a5a0c`. Neutros: `--adm-ink`, `--adm-muted #646b7c`, `--adm-faint #6a7284` (4,7:1), `--adm-line #e4e6ec`, `--adm-bg #f5f6f9`, `--adm-surface`, `--adm-surface-2`. Oscuro: los mismos nombres se redefinen en `admin-theme.css` (no capturado en esta auditoría).
Reglas nuevas: (a) **prohibido hex literal en componentes** (hoy 141 hex distintos en los CSS del panel); (b) tonos de dinero: `--adm-pos` (verde dark) para ganancia/ingreso, `--adm-neg` (rojo dark) para costo/atraso, `--adm-warn` para pendiente — un solo mapa usado por `Money`, `Delta` y `Badge`.

### Tipografía
Familias: Manrope (cuerpo, `--adm-font`, admin.css:71) y Fraunces (títulos, `--adm-display`); se cargan por `@import` a Google Fonts (admin.css:1): bloqueante y de terceros; propuesta: autoalojar con `font-display: swap`.
Escala propuesta (6 tamaños, hoy ≥12 distintos): `--fs-xs 12` (etiquetas, mínimo absoluto), `--fs-sm 13` (tablas, controles), `--fs-md 14` (cuerpo), `--fs-lg 16` (títulos de sección), `--fs-xl 20` (título de pantalla; Fraunces), `--fs-kpi 28` (cifras). Cifras con `font-variant-numeric: tabular-nums` y siempre en la misma familia (Manrope) — hoy unas cifras son Fraunces (Mi panel, Caja) y otras Manrope (Ejecutivo). Las etiquetas de 10–11 px (94+81+61 usos) pasan a 12 px.

### Espaciado (4/8)
`--sp-1 4`, `--sp-2 8`, `--sp-3 12`, `--sp-4 16`, `--sp-5 24`, `--sp-6 32`, `--sp-7 48`. Gutter de página 16 (móvil) / 24 (escritorio); entre secciones 24; dentro de tarjeta 16.

### Radios, sombras, z-index, movimiento
- Radios: hoy 999/8/10/12/6/3/9/4 px. Propuesta: `--r-sm 6` (chips cuadrados, inputs pequeños), `--r-md 10` (controles — `--adm-radius-sm`), `--r-lg 14` (tarjetas — `--adm-radius`), `--r-pill 999`.
- Sombras: `--adm-shadow-card` (reposo), `--adm-shadow` (hover/menú), `--adm-shadow-lg` (modal). Ya existen; eliminar sombras inline.
- z-index (hoy valores sueltos 1,2,3,5,6,7,30,40,50,60,80,200,400): `--z-sticky 10`, `--z-nav 40`, `--z-popover 60`, `--z-drawer 80`, `--z-modal 100`, `--z-toast 120`.
- Movimiento: `--ease` ya existe (`--adm-ease`); duraciones 120 / 200 / 320 ms; todo detrás de `prefers-reduced-motion` (hoy 23 reglas para 139 transiciones).

## 2. Componentes (API y estado actual)

Convención: un archivo por componente en `src/admin/ui/`, props mínimas, sin estilos globales nuevos (CSS en `ui.css` con tokens). «Duplicados hoy» = implementaciones existentes; «Usarían» = pantallas.

| Componente | Props (API) | Duplicados hoy (archivo:línea) | Lo usarían |
|---|---|---|---|
| **PageHeader** | `title, subtitle?, help?, actions?, meta?` (meta = «Todas las tiendas · 1 nov–5 dic»), `back?` | `.adm-top-sec` (admin.css:272) + `<h2>`/`<h1>` propio en cada pantalla (Ejecutivo, Tiendas «———», Punto de venta) | las 32 |
| **KpiCard / KpiRow** | `KpiCard{label, value, delta?, tone?, hint?, help?, loading?, onClick?, size}`; `KpiRow{items, max=5, more=true}` | `ex-kpi` ExecutiveHub.jsx:100-113; `cost-kpi` Costs.jsx:450; `sel-stat` Sellers.jsx:130; tarjetas KPI de SalesBoard, StoreMonthStatement y HOY/SEMANA/MES de StoreStatus (clases propias en sales-board.css, store-month-statement.css) | exec, salesboard, storestatus, costs, sellers, statement, mysales, cash, referrals |
| **Section / Card** | `Section{title, subtitle?, icon?, summary?, collapsible?, defaultOpen?, actions?, children}` | `adm-card` (admin.css), Accordion.jsx, tarjetas de Estado de tienda, `sm-card` | todas |
| **DataTable** | ya existe (DataTable.jsx:1-45): `id, cols, rows, rowKey, totals, defaultSort, onRowClick, expanded, dense, sticky, maxHeight, right(export)`; falta: `pagination`, `density` conmutable, `loading/error` integrados, tarjeta móvil de 3 niveles | 53 archivos con `<table>` manual; solo 3 usan DataTable (PendingBalances, PosSales, StoreCosts); AuditLog con useSortable propio | orders, sellers, referrals, patients, audit, oplog, finreport, statement, storeorders, aiusage, team… |
| **Money / Pct / Delta** | `Money{v, cur?, sign?, tone?, dim?}`, `Pct{v, digits=1}`, `Delta{v, kind:"money"|"pct"|"pt", inverse?}` | `money()` adminOrders.js:192 (canónico); `money` AdminDashboard.jsx:130 (toLocaleString); `fmt` charts.jsx:66; `fmt` SaleDetailPanel.jsx:49 (fechas); `usd()` pricing/matrix/model.js:42 (centavos); `usd` FramesSection.jsx:168/450/872; `fmt` StorePricing.jsx:62, StoreModelDetail.jsx:29; `fmt` PosSale.jsx:174; `money` ExecutiveCosts.jsx:252; `pct()` en 5 versiones: Costs.jsx:26 (1 decimal, «68.7%»), ExecutiveCosts.jsx:37 (0 decimales) y :40 (`pct1`), FinanceReport.jsx:72 («68.7 %» con espacio), PnlBreakdown.jsx:40 (con espacio), SaleDetailPanel.jsx:605; 74 `toLocaleString/toFixed(2)` sueltos | todas |
| **FilterBar** | `<FilterBar scope={["store","period","search"]} />`: lee/escribe `StoreFilter` + `periodStore`; `lockStore?` con motivo | GlobalFilterBar.jsx + filtros propios en AdminDashboard.jsx (Pedidos), StoreStatement.jsx, Costs.jsx:18, CashReport.jsx:30, ExecutiveCosts.jsx:36, OperationLog.jsx:385, PosSales.jsx:40 | todas con datos |
| **Tabs** | `Tabs{items, value, onChange, urlParam="sub"}` con `role=tablist` | tabs de Estado de cuenta, Productos, Caja, Estado de tienda, Ventas (cada una con su CSS) | statement, products, cash, salesboard |
| **Badge / Chip** | `Badge{tone, icon?, children}` (estado) y `Chip{label, value}` (resumen) | `adm-chip` (clases, sin componente), chips de acordeón, etapa de pedido (`StageBar.jsx`), «Sin ficha de vendedor» | todas |
| **EmptyState** | `EmptyState{icon, title, hint?, action?}` | EmptyPeriod.jsx (solo período); `<p className="muted">` suelto en ≥20 pantallas | todas las listas |
| **Skeleton** | `Skeleton{lines, kind:"kpi"|"row"|"chart"}`; regla: nunca mostrar `0` mientras carga | `ex-kpi skel` ExecutiveHub.jsx:112 y spinners propios | todas |
| **ErrorState** | `ErrorState{error, onRetry}` con «Reintentar» y datos viejos atenuados (patrón T20 adminCache.js:27) | cada pantalla con su `useState(err)` | todas |
| **Drawer / Modal** | `Drawer{open, onClose, title, width, footer}`, `Modal{…}` con foco atrapado y Esc | SaleDetailPanel.jsx (1141 l.), ReferralDetailPanel, CashClosePanel, help-modal, WelcomeBriefing, ImportDialog, FrameDialog | ventas, referidos, cajas, precios |
| **Toolbar de exportación** | `ExportMenu{report, formats:["pdf","xlsx","csv"]}` + `useRegisterExport` | `exportUtils.js`, `exportXlsx.js`, `ReportDoc.jsx`, `finance/rulesXlsx.js`, FiscalReport, CashReport, botones «Imprimir / CSV» propios de Estado de cuenta | todas con tabla |
| **FormRow** | `FormRow{label, hint?, error?, required?, children}` (label visible, `htmlFor`, `aria-describedby`) | `<label className="…">` repetido en StoreCosts.jsx:343-364, PosConfig, Setup, Team, Stores | formularios |

## 3. Criterios «premium» (revisión de cada pantalla)
1. Un solo título, un solo filtro de tienda y período, un solo buscador. 2. La cifra que importa se ve en 2 segundos (máx. 5 KPIs por fila). 3. Cero ceros mientras carga; datos viejos atenuados al refrescar; error con «Reintentar». 4. Misma cifra = mismo número en todas las pantallas (cascada T18); la fuente de cada número es clicable. 5. Tablas con cabecera pegada, totales al pie, columnas elegibles y exportación con las mismas columnas. 6. Móvil: la fila es una tarjeta de 3 niveles, sin scroll horizontal. 7. Texto mínimo 12 px, foco visible, contraste AA, `prefers-reduced-motion`. 8. es y en con las mismas claves; plural correcto. 9. Estados vacíos que dicen qué hacer. 10. Nada recarga lo que ya está en caché (SWR).
