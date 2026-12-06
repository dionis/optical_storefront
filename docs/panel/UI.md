# Catálogo de componentes de UI del panel (F2 «Cimientos»)

Código: `apps/capri-storefront/src/admin/ui/` (barril `index.js`). Hoja de estilos: `ui.css` (importa `tokens.css`). Todos los archivos llevan cabecera con propósito, cuándo usarlo y ejemplo; las props están en JSDoc. Aquí va el resumen.

Reglas: solo variables `--adm-*` existentes más los tokens nuevos de `tokens.css`; ningún hex fuera de `tokens.css`; cifras tabulares; foco visible (`--adm-ring`); `prefers-reduced-motion` respetado; claro y oscuro.

## Harness

`harness/ui.html` (con `harness/ui.jsx`) muestra los 10 grupos de componentes con API simulada. Se abre con Vite (`/harness/ui.html`). Parámetros: `lang=es|en`, `mode=light|dark`, `fail=1` (fuerza fallo de la consulta), `open=drawer|modal`.

Capturas en `docs-panel/capturas-ui/`:

| Vista | Archivo |
|---|---|
| 1440 es claro | `ui-1440-es-light.png` |
| 1440 en claro | `ui-1440-en-light.png` |
| 1440 es oscuro | `ui-1440-es-dark.png` |
| 390 es claro | `ui-390-es-light.png` |
| 390 en claro | `ui-390-en-light.png` |
| 390 es oscuro | `ui-390-es-dark.png` |
| Drawer 1440 / 390 | `ov-1440-drawer-light.png`, `ov-390-drawer-light.png` |
| Modal oscuro 1440 / 390 | `ov-1440-modal-dark.png`, `ov-390-modal-dark.png` |
| Menú exportar oscuro | `ov-1440-export-dark.png` |

## Tokens (`tokens.css`)

- En `:root`: `--adm-fs-xs..kpi` (12/13/14/16/20/28), `--adm-sp-1..7`, `--adm-r-sm/md/lg/pill`, `--adm-z-*`, `--adm-dur-1..3`, `--adm-dim-opacity` (.5), `--adm-gutter`.
- En `.adm-shell, .ux-scope` (para que el modo oscuro los recalcule): `--adm-pos/neg/warn/info` con `-soft` y `-line`, `--adm-skel-a/b`, `--adm-ring`.

## Lógica (sin React)

| Módulo | Qué da |
|---|---|
| `format.js` | `fmtMoney`, `fmtMoneyCents`, `fmtInt`, `fmtPct` (una decimal, «68.7%»), `fmtRatio`, `fmtDelta` (money/pct/pt/int), `deltaTone`, `fmtDay`, `fmtDate`, `fmtDateTime`, `fmtRangeLabel`. Ausente = «—»; el cero real se muestra («$0.00»). |
| `dates.js` | Día de la tienda (zona del servidor, America/Chicago): `todayYmd`, `daysAgoYmd`, `ymdIn`, `addDaysYmd`, `monthStartYmd`, `monthEndYmd`, `addMonthsYmd`, `diffDaysYmd`, `eachDayYmd`, `zonedInstant`, `dayBoundsIso`, `lastDaysRange`, `monthToDateRange`, `getStoreTimeZone`/`setStoreTimeZone`. Espeja `board-dates.ts`. |
| `useAdminQuery.js` | `useAdminQuery(path, params, opts)` sobre `adminCache`: `{data, status, loading, refreshing, dim, stale, error, retry, refresh, url}`. Con dato anterior lo deja atenuado (`dim`) en vez de vaciar. Lógica probada vía `createQueryController`. |

## Componentes

### Cifras
- **Money** `v, cur, cents, sign, tone(auto|pos|neg|warn|muted|none), dim`. Nulo = «—».
- **Pct** `v (puntos), ratio, digits, sign, tone, dim`.
- **Delta** `v, kind(pct|money|pt|int), inverse, cur, dim`. Verde/rojo con flecha (no solo color); `inverse` cuando bajar es bueno.
- **KpiCard** `label, value, delta, tone, hint, help, icon, loading, dim, onClick, size`. Tamaño de cifra por container query.
- **KpiRow** `items, max=5, more, loading, dim, label`. Máximo 5 visibles y «Ver más».

### Estructura
- **PageHeader** `title, subtitle, help, actions, meta, back, backLabel, level, icon, id`.
- **Section** `title, subtitle, icon, summary, actions, collapsible, defaultOpen, open/onToggle, flush, level`.
- **Tabs / TabPanel / useTabState** `items[{key,label,count,icon,disabled}], value, onChange, idBase, ariaLabel, variant(underline|pill), right`. Flechas, Inicio/Fin; `useTabState` sincroniza con la URL (`sub`).
- **FormRow** `label, hint, error, required, htmlFor` con hijo o función `(p)=>…` que recibe `id`, `aria-describedby`, `aria-invalid`.

### Estados
- **Badge** `tone(ok|warn|bad|info|gold|neutral|accent), icon, dot, title`.
- **Chip** `label, value, onClick, selected, onRemove, title`.
- **EmptyState** `icon, title, hint, action, compact`.
- **Skeleton** `kind(kpi|row|chart|text), count, rows, lines`.
- **ErrorState** `error, onRetry, title, hint, stale, compact`. `stale` = aviso ámbar con dato viejo debajo.

### Superposiciones y barras
- **Drawer** `open, onClose, title, subtitle, footer, width, side, dismissible`. **Modal** igual con `size(sm|md|lg)`. Ambos sobre **Overlay** (trampa de foco, Esc, devuelve el foco, bloquea scroll; se montan dentro de `.adm-shell`).
- **ExportMenu** `report(kind), onExport(kind), formats, disabled, label`. Carga `ReportDoc` solo al pulsar.
- **ActionMenu** `items[{key,icon,label,onSelect,tone?,disabled?}], label` (F7). Menú «⋯» de acciones secundarias de una fila o tarjeta; teclado completo; hoja inferior en el móvil.
- **FilterBar** `me, scope[search|store|period], lockStore (true o motivo), search, onSearch, searchPlaceholder, end`. Reutiliza `StoreFilter` y el filtro de período global.

### DataTable (ampliado, opt-in)
Las 3 pantallas actuales no cambian. Props nuevas: `pageSize`, `pageSizes`, `densityToggle` (guarda `adm.dt.density`), `cards` (tarjeta móvil de 3 niveles con `level: 0|1|2|3` por columna), `skeleton`, `refreshing`, `error`, `onRetry`.

## Cómo probar
- `node --test src/admin/ui/*.test.mjs src/admin/adminCache.test.mjs` (los tests viven junto al código).
- `harness/ui.html` en Vite para revisar los componentes a mano.

## Pantallas que ya lo usan (F3)
Ejecutivo, Estado de tienda, Panel de ventas y Cuadre: ver `SHELL.md`.
