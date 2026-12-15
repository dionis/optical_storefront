# Sistema de diseño del panel (estado final, 6-dic-2026)

Código: `apps/capri-storefront/src/admin/ui/` (componentes y lógica de presentación) y `src/admin/*.css`. Esta guía es lo que hay que leer antes de tocar una pantalla. Los detalles de cada componente están en su propio archivo (cabecera y JSDoc) y, resumidos, en `panel/docs-panel/UI.md`.

## 1. Reglas de oro

1. **La pantalla no calcula dinero.** Pinta lo que el servidor manda (`waterfall`, `statement`, `insights`). Si una cifra no cuadra, se arregla en el servidor (`lib/finance-waterfall.ts`), nunca en la pantalla. Ver `CONTABILIDAD.md`.
2. **Ningún valor suelto.** Tamaños de letra, espaciado, radios, capas y duraciones salen de `ui/tokens.css`; los colores, de las variables `--adm-*` de `admin.css`. Ningún hex nuevo fuera de esos dos archivos (los pocos que quedan en hojas de pantalla son colores de dato, p. ej. etapas de un pedido).
3. **Claro y oscuro salen solos.** Los tonos de dinero (`--adm-pos/neg/warn/info`) se declaran en `.adm-shell` y se derivan de variables que el modo oscuro (`.adm-shell[data-mode="dark"]`) ya redefine.
4. **Sin ceros falsos.** Mientras llega un dato se ve un esqueleto, no «$0.00». Un dato ausente es «—»; el cero real se muestra («$0.00»).
5. **Cifras tabulares**, alineadas a la derecha en tablas, con el mismo formato en todas partes (`ui/format.js`): dinero `$1,234.50`, porcentaje con una decimal `68.7%`, deltas con signo y flecha.
6. **Estado = texto + forma, no solo color.** Los deltas llevan flecha, las insignias llevan punto o icono.

## 2. Tokens (`ui/tokens.css`)

| Familia | Valores | Uso |
|---|---|---|
| Tipografía `--adm-fs-*` | xs 12 · sm 13 · md 14 · lg 16 · xl 20 · kpi 28 px | 12 px es el **mínimo absoluto**. xs: etiquetas, chips, notas; sm: tablas y controles; md: cuerpo; lg: título de sección; xl: título de pantalla (Fraunces); kpi: la cifra de una tarjeta. |
| Interlínea / peso | `--adm-lh-tight` 1.15 · `--adm-lh-base` 1.45 · `--adm-fw-medium` 600 · `--adm-fw-bold` 700 | |
| Espaciado `--adm-sp-*` | 4 · 8 · 12 · 16 · 24 · 32 · 48 px; `--adm-gutter` 16 (móvil) / 24 (≥ 768 px) | Entre secciones 24; dentro de una tarjeta 16. |
| Radios | `--adm-r-sm` 6 · `--adm-r-md` 10 · `--adm-r-lg` 14 · `--adm-r-pill` 999 | Alias de la escala (`--adm-radius` 14 y `--adm-radius-sm` 10 siguen existiendo). |
| Capas | sticky 10 · nav 40 · popover 60 · drawer 80 · modal 100 · toast 120 | |
| Movimiento | `--adm-dur-1/2/3` 120 · 200 · 320 ms; curva `--adm-ease` | Todo detrás de `prefers-reduced-motion` (ver §6). |
| Dato atenuado | `--adm-dim-opacity` .5 | El dato anterior mientras llega el nuevo. |
| Foco | `--adm-ring` (2 px de aire + 2 px de acento) | |

### Colores principales (claro) — `admin.css`

| Token | Valor | Para qué |
|---|---|---|
| `--adm-ink` / `--adm-navy` | `#1b1f3a` | Texto principal y de marca |
| `--adm-muted` | `#646b7c` | Texto secundario |
| `--adm-faint` | `#666e80` | Texto terciario (antes `#6a7284`; se oscureció para llegar a AA sobre el fondo gris) |
| `--adm-bg` / `--adm-surface` / `--adm-surface-2` | `#f5f6f9` / `#ffffff` / `#f8f9fb` | Fondo de página, tarjeta, cabecera de tabla y campo deshabilitado |
| `--adm-line` / `--adm-line-2` | `#e4e6ec` / `#eff1f5` | Bordes y separadores |
| `--adm-accent` | `#4f5bd5` (la tienda puede poner el suyo: `--st-accent`) | Acción principal, foco, selección |
| `--adm-green-dark` | `#0e6b45` (antes `#10754d`) | Texto «a favor» sobre su fondo suave |
| `--adm-red-dark` | `#b02a37` | Texto «en contra» |
| `--adm-amber-dark` | `#9c6009` (antes `#a1640a`) | Texto «por vigilar» |
| `--adm-blue-dark`, `--adm-gold-dark` | `#3f4ac0`, `#8a5a0c` | Información, dorado como texto |
| `--adm-green/red/amber` | `#1a9d6a`, `#dc3545`, `#d98a0b` | **Solo para rellenos, barras y bordes**, no para texto (ver §3) |
| `--adm-chart-1…6`, `--adm-chart-axis` | acento, `#7d8bbf`, `#a3acc4`, `#c3b48a`, `#6f9bb3`, `#b8bfcf`; eje `#666e80` | Gráficas |

Tonos de dinero (mismo mapa para `Money`, `Delta`, `Badge` y `KpiCard`): `--adm-pos` = verde, `--adm-neg` = rojo, `--adm-warn` = ámbar, `--adm-info` = azul, cada uno con `-soft` y `-line`.

## 3. Contraste (WCAG 2.1 AA) — calculado de los tokens

Mínimos: texto normal 4.5:1, texto grande y componentes de interfaz 3:1. Cálculo con la fórmula de luminancia relativa sobre los valores de `admin.css`/`tokens.css` (script `scratchpad/f9/contrast.mjs`, resultados del 6-dic-2026).

| Par | Claro | Oscuro |
|---|---|---|
| `ink` sobre `surface` | 16.11 | 14.06 |
| `muted` sobre `surface` / `bg` | 5.34 / 4.94 | 7.41 / 7.87 |
| `faint` sobre `surface` / `bg` / `surface-2` | 5.11 / 4.73 / 4.85 | 6.11 / 6.49 / 5.71 |
| `pos` sobre `pos-soft` | 6.00 | 8.39 |
| `neg` sobre `neg-soft` | 5.89 | 7.62 |
| `warn` sobre `warn-soft` | 4.77 | 8.58 |
| `info` sobre `info-soft` | 6.27 | 7.01 |
| `gold-dark` sobre `gold-soft` | 5.48 | 8.43 |
| `accent` sobre `accent-soft` | 4.88 | 4.69 |
| `chart-axis` sobre `surface` | 5.11 | 6.50 |
| `green` (crudo) sobre `surface` | **3.46** (solo relleno/UI) | 7.39 |
| `amber` (crudo) sobre `surface` | **2.77** (no usar como texto) | 8.90 |

Lo que se corrigió en F9: `--adm-faint` (4.46 → 4.73 sobre el fondo), `--adm-amber-dark` (4.49 → 4.77 sobre su fondo suave), `--adm-chart-axis` (3.84 → 5.11), `--adm-green-dark` (a 6.00 para que la insignia «Abierta» pase) y 59 declaraciones que pintaban **texto** con `--adm-green/red/amber` crudos, que ahora usan su variante `-dark`. También se oscurecieron los colores de etapa «Confirmado» y «En laboratorio» de los pedidos (3.72 y 3.86 → 5.5) y la etiqueta VIP de Pacientes (4.2 → 5.2).

**Modo oscuro y color de tienda (segunda pasada de F9).** El acento del panel es el color de la tienda (gris `#374151` para el dueño). En oscuro eso dejaba ilegibles cosas que usaban el acento crudo como texto o como fondo con letra oscura. Se corrigió con tokens, sin tocar ningún dato:
- `--adm-accent-ink` (acento como **texto**): en claro, el acento mezclado 85 % con negro; en oscuro, 50 % con blanco. Los enlaces de número de venta (`.pb-num button`, `.pb-link`) y la flecha de la columna ordenada ahora lo usan.
- `--adm-red-fill` (rojo como **fondo** con letra blanca): igual al rojo en claro y `#c4313f` en oscuro (blanco sobre él: 5,44). Lo usan la insignia del menú, `.orq-n.hot`, el botón de peligro `.btn-sm.warn`, `.alloc-neg` y `.so-chip.late.on`.
- Chips activos y encabezados de tabla que eran «navy con letra blanca» usan `--adm-navy-fill` (en oscuro el navy de texto es casi blanco y la letra blanca desaparecía).
- El botón primario (`.ux-btn.primary`) toma la letra de `--st-ink` (la tinta de la tienda) y ya no del color de la tarjeta.
- Flecha de orden sin activar: opacidad .3 → .6; etiqueta VIP en oscuro con `--adm-gold-dark`.
Efecto medido (dueño, 1440 px, oscuro): textos bajo AA de 93 a 4 (los 4 son las excepciones de abajo); vendedor (tienda con color propio), claro: de 289 a 19 (el mismo texto sobre el color de la tienda, repetido en cada pestaña que cae a la pantalla de inicio del vendedor).

**Excepciones conocidas** (no se pueden arreglar sin cambiar el dibujo o el dato): el color elegido por el dueño para la marca (vista previa en Configuración, 2,41), los colores de tienda que elige el dueño para su código (`Op2`, 4,09) y para los textos sobre el acento de la tienda del vendedor (4,09), y el número del paso activo del asistente de venta (3,35), que va sobre el color de marca de la tienda. Se informan en `PENDIENTES.md`.

## 4. Tipografía

- Cuerpo y controles: Manrope (`--adm-font`). Títulos de pantalla, cifras de KPI y títulos de la marca: Fraunces (`--adm-display`).
- Escala cerrada de la §2. En F9 se llevaron a la escala 964 declaraciones de `font-size` y 113 atajos `font:` (los tamaños de 9,5 a 11,5 px subieron a 12; 12,5 → 13; 13,5 → 14; 15 → 16; 18 → 20) y las etiquetas de las gráficas SVG (`charts.jsx`, `AXIS_FS = 12`). `<small>` ya no baja de 12 px (`max(.833em, 12px)`).
- **No cambió**: 3 tamaños de 22 px y los de impresión (`@media print`), que tienen su propia hoja, y los `clamp()` fluidos.

## 5. Componentes (`ui/`)

Importar siempre del barril `ui/index.js`.

| Grupo | Componentes | Nota |
|---|---|---|
| Cifras | `Money`, `Pct`, `Delta`, `KpiCard`, `KpiRow` | `KpiRow` muestra como máximo 5 y «Ver más»; con `dense` muestra todas en rejilla compacta (≤ 84 px). `KpiCard` con `onOpen` se abre en una ventana de detalle. |
| Estructura | `PageHeader`, `Section`, `Tabs`/`TabPanel`/`useTabState`, `FormRow` | `useTabState` guarda la pestaña en `?sub=`. |
| Estados | `Badge`, `Chip`, `EmptyState`, `Skeleton`, `ErrorState` | `ErrorState` siempre trae «Reintentar»; con `stale` deja el dato viejo debajo en ámbar. |
| Capas | `Drawer`, `Modal` (sobre `Overlay`: trampa de foco, Esc, devuelve el foco, bloquea el scroll; con varias capas abiertas solo la de arriba atiende Esc y Tab), `DetailModal` |  La clase es `ux-drawer` (la tienda pública ya usa `.drawer`). |
| Barras y menús | `FilterBar`, `ExportMenu`, `ActionMenu` («⋯») | |
| Cuenta | `Waterfall`, `StatementTable` (+ `waterfallModel.js`) | Subtotal con una raya, total con raya doble, negativos entre paréntesis. |
| Tabla | `DataTable` (fuera de `ui/`): orden, columnas plegables, totales, tarjeta móvil de 3 niveles | Props opt-in `pageSize`, `pageSizes`, `densityToggle`, `cards`. |
| Datos | `useAdminQuery`, `format.js`, `dates.js` | Zona horaria de la tienda (America/Chicago), no UTC. |
| Guardado | `SaveButton` + `useSaveStatus` | Guardar → Guardando… → Guardado / Reintentar (región `role="status"`). |
| Interruptores | `Toggle`, `useToggleQueue`, `useOptimisticToggle`, `useToastRetry` | Cambian en el mismo fotograma del clic (`apply` síncrono), «guardando» sutil (atenuado, sin bloquear), una escritura en vuelo por interruptor y último estado gana, error → vuelve atrás + aviso «Reintentar». `Toggle` reemplaza al `.fin-tog` de finanzas. |

## 6. Accesibilidad y adaptación (lo que F9 dejó medido)

- **Foco visible** en todo control. `ui.css` define el anillo; `f9-pulido.css` §2 cubre los botones-enlace que se escribían con `all: unset` (`.brk-link`, `.pb-num button`, `.pb-link`, `.rc-link`, `.cb-trigger`, `.bl-go`) y los campos. Medido: 34 controles sin anillo → 0.
- **Objetivos táctiles ≥ 40 px en teléfono (≤ 768 px)**: altura mínima de 40 px en botones, selects y campos; casillas y opciones de 24 px con 8 px de aire; los enlaces-botón de una frase o tabla conservan su dibujo y ganan una zona de toque invisible (`::after`) de 40 px. Medido en el dueño a 390 px, todas las pestañas: 257 → 6 incumplimientos (casillas de 24×24 en «Punto de venta» y «Contabilidad por categorías», justo en el mínimo de WCAG 2.2 · 2.5.8; el resto de roles: 0).
- **`prefers-reduced-motion: reduce`**: una regla global sobre `html .adm-shell *` (con `html` delante porque en celular y tableta `html.adm-lite *` fijaba 60 ms con más peso) deja transiciones y animaciones en 1 ms (antes solo 23 reglas sueltas cubrían 139 `transition`). Medido con la preferencia activada, 4 roles a 390 y 1440 px: 0 elementos con animación > 20 ms (a 390/768 px eran 420 hasta esa corrección).
- **Avisos más altos que la pantalla** (`.dlg`): `f9-pulido.css` §6 los limita al alto visible (`100dvh - 40px`) y los desplaza por dentro, solo con el panel en pantalla.
- **Teclado**: pestañas con flechas/Inicio/Fin; menús y cajones con trampa de foco y Esc; el buscador global con Ctrl K.
- **Textos < 12 px**: de 888 elementos (dueño, 390 px, todas las pestañas) a **0** en los cuatro roles, a 390 y 1440 px, en claro y oscuro. El signo «?» de las ayudas en línea (era el último grupo, de 8 a 11 px) ahora mide 12 px dentro de un círculo de 18 px.

## 7. Patrones de pantalla

1. **Lectura** (Resumen, informes): `PageHeader` → `KpiRow` (≤ 5) → `Section`s plegables → `DataTable` con totales. Datos con `useAdminQuery` (dato anterior atenuado, «Reintentar»).
2. **Configuración** (Administración): `PageHeader` con acción principal visible y secundarias en `ActionMenu` → una `Section` por bloque → `FormRow` con etiqueta visible → `SaveButton` por formulario.
3. **Lista + ficha**: `DataTable` (tarjeta de 3 niveles en el teléfono) y la ficha en un `Drawer`.
4. **Asistente** (Nueva venta): un archivo por paso en `admin/pos/`; la lógica y las llamadas siguen en `PosSale.jsx`.
5. **Hojas de imprimir/PDF**: viven aparte (`@media print`, `SaleDocuments.PRINT_CSS`, `ReportDoc.jsx`) y no siguen la escala del panel.

## 8. Cómo añadir algo nuevo sin romper el sistema

1. ¿Existe un componente en `ui/`? Úsalo. Si no, ponlo en `ui/` con cabecera (qué es, cuándo usarlo, ejemplo) y añádelo al barril.
2. CSS: variables `--adm-*` y tokens; ningún `px` suelto en `font-size`, `border-radius` ni `z-index`; sin `!important` (si hace falta, es que hay un problema de especificidad con `admin.css`: ver `PENDIENTES.md`).
3. Textos: claves `adm.*` en `i18n/parts/<tema>.js`, **las mismas en es y en** (`node scripts/check-i18n.mjs`). Plurales con `tPlural`.
4. Probar a 390 y 1440 px, claro y oscuro, con `harness/panel-mock/f9-barrido.mjs` (ver `OPERACION.md`).

## F11. Sin desplazamiento innecesario

Componentes y reglas nuevos (todos en `src/admin/ui/`, estilos con tokens; reglas globales en `f9-pulido.css`):

- **`ActionBar`**: barra de acciones pegada abajo (`position: sticky`, no `fixed`), respeta `env(safe-area-inset-bottom)` y el teclado del teléfono (`--pos-kb`). Uso: `<ActionBar summary label>{botones}</ActionBar>` dentro del formulario o panel. Un contenedor con `overflow: hidden` rompe el sticky: `f9-pulido.css` suelta el recorte de `.adm-card`, `.ux-section`, `.dt` que contengan una barra. El pie de un `Drawer` (`.f8-foot`) también queda pegado.
- **`usePhone()`**: `matchMedia("(max-width: 768px)")`; sirve para páginas de 12 filas en teléfono.
- **`Section rememberAs="clave"`**: la sección plegable recuerda abierta/cerrada en `localStorage` (`adm.sec.<clave>`, con try/catch).
- **`TabPanel keep`**: el panel se monta al visitarlo por primera vez y luego se conserva oculto (las lecturas de una pestaña se aplazan hasta abrirla).
- **`DataTable`**: sin `pageSize` ni `maxHeight`, pagina de 25 en escritorio y de 12 en teléfono; en teléfono cada fila son 2 líneas (título e importe, y dos datos), el resto detrás de «+n» (`phoneRank` ordena los datos). Ya no hay cajas de altura fija con desplazamiento interior (Pacientes, Ventas).
- Regla: ninguna pantalla con formulario deja su botón principal fuera de la ventana; verificado con `harness/panel-mock/f11-accion-visible.mjs`.

### F11b. Menos desplazamiento: piezas y patrones nuevos

- **`FilterFold`** (`ui/FilterFold.jsx`): en teléfono pliega los filtros tras un botón «Filtros (n)» (n = filtros activos; el buscador queda fuera, a la vista); en escritorio no cambia nada. Se usa en toda lista con más de 3 filtros (Pedidos). Es solo presentación: los filtros siguen siendo los mismos controles.
- **`DataTable`**: la paginación de serie es de **15** filas (antes 25) con selector 15/25/50/100 en escritorio, recordado por persona en `adm.dt.size.<id>`; 12 filas en teléfono. Con `pageSize={0}` la tabla no pagina (la pantalla ya trae las filas paginadas del servidor: Pedidos); así no hay dos paginadores.
- **Encabezado de tabla pegado**: `.dt-wrap.fits` (el componente detecta con `ResizeObserver` que la tabla cabe a lo ancho y suelta el recorte `overflow`) deja `thead th { position: sticky }` bajo la barra superior. Si la tabla es más ancha que la página, vuelve al desplazamiento horizontal sin encabezado pegado. Las cajas con `maxHeight` interior desaparecieron de `FramesSection`.
- **`PageHeader`**: en teléfono el subtítulo pasa a un `HelpTip` junto al título (la frase sigue a un toque).
- **Patrones de resumen**: (1) «detalle plegado con el total en la cabecera» (Estado mensual y Reporte financiero: se ven la cascada y los totales, las líneas se abren con «Ver detalle»; la elección se recuerda en `adm.sms.detail` y `adm.frp.lines`); (2) secciones `Section` plegadas con un chip de cuenta en `summary` (Costos por tienda: Liquidación y Comisiones); (3) dos columnas con `column-count: 2` a ≥1200 px (Seguridad); (4) ayuda larga dentro de `<details>` o de un «?».
- Regla verificada con `harness/panel-mock/f11-primera-ventana.mjs`: en los 11 informes los filtros y la fila de cifras clave quedan completos dentro de la primera ventana a 1440x900 y 1280x720.
- Teclado de `Tabs` (flechas, Inicio, Fin, `tabindex` itinerante, `role` tablist/tab/tabpanel) verificado con `harness/panel-mock/f11-tabs-teclado.mjs`.

## F12. Ventana de detalle: toda tarjeta se abre

**Regla:** una tarjeta de cifra no salta de pantalla ni se expande en la página: se abre en una ventana con el desglose exacto de ESA cifra, para la misma tienda y el mismo período. Una sola pieza para todo el panel.

**Piezas** (`src/admin/ui/`, exportadas por el barril):

- **`DetailModal`** (sobre `Modal`): cabecera fija (icono, título, cifra grande tal como se ve en la tarjeta, variación, línea de contexto «Op1 · Fry Family Clinic · Semana · 30 nov – 6 dic 2026 (hora de Texas)», `ExportMenu` y «×»); cuerpo con desplazamiento propio (`DetailHow` «Cómo se calcula» y luego los bloques); pie fijo con «Abrir en pantalla completa» y «Cerrar». Tamaño `min(1100px, 94vw) × min(86vh, 900px)`; en teléfono, pantalla completa. Foco atrapado, Esc, el foco vuelve a la tarjeta, `aria-labelledby`.
- **`DetailBlock`** (un bloque del cuerpo), **`DetailHow`**, **`DetailNoExact`** (aviso estándar cuando una cifra no se puede desglosar al centavo) y **`exactly(partes, cifra)`** (¿suman las partes la cifra, al centavo?).
- **`KpiCard onOpen`** y **`SectionCard`/`SectionCards`**: las dos formas de tarjeta clicable; las dos llevan el mismo indicio (flecha en la esquina, `.ux-open-hint`) y `aria-haspopup="dialog"`. Sección: alto ≤ 76 px, 3 columnas a ≥ 1280 px, 2 de 768 a 1279, 1 en teléfono.

**Regla de exactitud (contable):** el total del desglose es la cifra de la tarjeta al centavo (`exactly`). Si no cuadra, o la lista quedó truncada, NO se pinta un desglose aproximado: la cifra, «Cómo se calcula» y «Abrir en pantalla completa» (`DetailNoExact`). Las ventanas se alimentan de lecturas que ya existen; ninguna cifra se calcula en la ventana.

**Receta para añadir una tarjeta (Ejecutivo):** una entrada en `exec/details.jsx` (`KPI_DEFS` o `SECTION_DEFS`: `id`, `slug`, `icon`, `label`, `how`, `Body`, `value`, `delta`, `full`…) y su cuerpo en `exec/ExecBodies.jsx` o `exec/SectionBodies.jsx`; las dos claves de texto en `i18n/parts/f12-detail.js`. La tarjeta y la cabecera de su ventana salen de la MISMA entrada (`describe`), así que la cifra no puede diferir. La ventana abierta vive en la dirección (`?d=<slug>`).

**Otras pantallas:** `<DetailModal open onClose icon title figure delta context how exportReport full>` + bloques; sin registro si es una sola ventana.

Verificado con `harness/panel-mock/f12-ejecutivo.mjs` (sin desplazamiento, cifra = total, teclado, peticiones, recarga con `d`).


## F13. Ventana de detalle común: «toda cifra se abre»

- **Un solo estándar.** `ui/DetailModal` (cabecera con cifra + «tienda · período (hora de Texas)» + «Cómo se calcula» + exportar; cuerpo con desplazamiento propio; pie fijo con «Abrir en pantalla completa») y un **registro común** `src/admin/detail/`: `registry.jsx` (entradas declarativas: 12 KPI, 6 secciones, «Ahora mismo», cuadre), `useDetailContext.jsx` (las lecturas del Ejecutivo, con `scope` {from, to, storeId, label} opcional), `DetailHost.jsx` (`useDetail`: `dt.card(spec)` + `dt.render()`) y `bodies/*` (los cuerpos, cargados al abrir). La misma cifra abre la misma ventana desde cualquier pantalla.
- **Cómo la usa una pantalla** (3 líneas): `const dt = useDetail({ me, go })`; a cada tarjeta `...dt.card({ id, key, figure, raw, scope, how, why, full })`; `{dt.render()}` al final. `key` = entrada del registro (sales, net, cost, profit, margin, contribution, paid, balance, cashNet, count, units, ticket); sin `key` ni `Body` la ventana dice por qué no hay desglose (`why`).
- **Regla de exactitud.** El cuerpo solo se pinta si su cifra, con la tienda y el período de la tarjeta, es la de la tarjeta al centavo (`raw`); si no, `DetailNoExact` (cifra + cómo se calcula + pantalla completa). Nunca un desglose aproximado. Una pantalla con filtros propios (vendedor, producto, método de pago…) pasa sin `key`.
- **Piezas nuevas:** `DetailTable` (tabla estándar de la ventana; `total` opcional: se omite solo con lista parcial; `total.inline` para «N ventas · $X»), `exactly(parts, figure)`. Listas largas: paginadas de 50 en 50 (Anterior/Siguiente), con el Total del conjunto completo.
- **«Ahora mismo»** (seis casillas con lista): `GET /admin/pos/start-map/detail` (`count` y `amount_cents` del conjunto completo = la cifra de la casilla); `partial:true` → aviso y sin Total; 404 (servidor sin la ruta) → «sin desglose», sin error. La ruta es MEMORY_ONLY (pacientes).
- **Ganancia:** cuando la respuesta de `/admin/sales-analytics/insights` trae `waterfall` en total, serie y filas, el Panel de ventas rotula «Ganancia bruta» (cascada) y usa el costo de la cascada; si falta en algún punto queda el rótulo «antes de reserva».

## F13b. Ventana de detalle: las cifras que faltaban (6-dic-2026)
Cierra lo que F13 dejó parcial. Mismas reglas: **Total = cifra, al centavo, o «sin desglose» con su porqué**; un solo patrón de ventana (`DetailModal`); el botón «Abrir en pantalla completa» sale **una sola vez** (el pie; el aviso de «sin desglose» ya no lo repite).
- **Ventanas «lite»** (`dt.card({ …, lite: true, Body, bodyProps })` en `src/admin/detail/DetailHost.jsx`): la pantalla ya leyó TODOS los datos y los pasa en `bodyProps`; la ventana no pide nada al servidor. `full` puede ser `{ tab, params }` o `{ label, run }` (una acción de la propia pantalla). Pensadas para cifras que no existen en el Ejecutivo.
- **Cuerpos comunes** (`detail/bodies/ScreenBodies.jsx`, registrados en `BODY`): `LinesBody` (partes con signo que suman la cifra: Estado mensual, Caja), `RowsBody` (una fila por pedido, venta, persona…; `count` = clave plural cuando la cifra es un conteo) y `SellerSalesBody` (Mi panel: las ventas propias del tramo, leídas al abrir).
- **`detailContext(t, lang, { store, label, from, to })`** (`ui/DetailModal.jsx`): la línea de contexto estándar «tienda · período · de – a (hora de Texas)».
- **`StatKpi` y `peopleCard`** (`detail/StatKpi.jsx`): la tarjeta `.cost-kpi` de Vendedores y Referidos con el indicio «ver detalle» y su ventana por persona.
- **Costos por tienda** ya no abre un cajón aparte: `PnlBreakdown` es el cuerpo de un `DetailModal` (pestañas dentro, «Ver las ventas» en el pie).
- **Estado mensual:** sus 8 tarjetas son botones con ventana; el documento imprimible no cambia y la ventana no se imprime.
- **Errores:** si la lista de tiendas falla NO se dice «sin tienda»: `ErrorState` con «Reintentar» (`useStoreTheme` expone `failed` y `retryStores()`; Estado de tienda, Caja, Estado mensual y Estado de cuenta).
- **Ventana baja (≤ 760 px de alto, escritorio):** `ui/tokens.css` aprieta el espaciado (`--adm-sp-4/5/6`), `admin.css` el pie, y `DataTable` pagina de 10 en 10 por defecto (la persona puede elegir más filas). No se oculta nada ni se baja el texto.
- **Seguridad:** «Cómo arreglarlo» va plegado por punto (`<details>`); **Mi panel del vendedor:** pestañas internas Resumen · Mis ventas · Cobros pendientes; **Bitácora:** 15 filas por página (elegible).

## F15. Ventanas de detalle: las 28 cifras que faltaban y las once «sin desglose» (6-dic-2026)
Mismas reglas de F13/F13b (Total = cifra al centavo, o «sin desglose» con su porqué; nunca una tabla aproximada). Lo nuevo:
- **Cuerpos comunes nuevos** (`detail/bodies/ScreenBodies.jsx`): `RowsBody` pagina de 50 en 50 y admite `note`, `foot`, `why` y `partial`; `FormulaBody` muestra una fórmula con sus términos y su resultado (conversión, objetivo, utilidad neta, pendiente = ganado − pagado); `SalesFieldBody` desglosa un campo de la lista de ventas (`salesField`) con «Resto (n ventas)» cuando pasa de 500 filas. `CogsBody` (costo de lo vendido) se exporta de `CostBreakdown.jsx` y lo usan Rentabilidad y los Costos del Ejecutivo.
- **`detail/salesRows.js`:** `breakdown({ sales, totals, field, raw, complete })` suma en centavos; devuelve «parcial» si la lista no está completa o `totals.truncated === true`. `useSalesPages` pide `totals=1` solo en la primera página (200 filas por página, hasta 25).
- **Conteos con total visible:** `DocsBlock` pinta «Total · N» (`ux-dtotline`) cuando la cifra es un conteo o unidades; así el conteo se comprueba contra las filas.
- **`ui/useShortViewport`:** el gancho único de «ventana baja» (≤ 760 px de alto). `DataTable.isShort()` ya no existe; las gráficas del Panel de ventas lo usan para bajar de 230 a 190 px de alto.
- **Ventana sobre un cajón:** `dt.card({ …, over: true })` sube la ventana por encima de un `Drawer` (el panel de cada promotor). Esc cierra primero la ventana y el foco vuelve a la tarjeta.
- **CSS:** `ui/detail-modal.css` añade `.ux-dtotline`, `.ux-dformula` y `.ux-dnote2`. Los ajustes de ventana baja que van en `tokens.css` necesitan el prefijo `html` (`tokens.css` se carga antes que `ui.css` y `statement.css`).
- **Ventana baja, ajustes nuevos:** «Cómo funciona» de Vendedores va plegado (`Section collapsible`, `rememberAs="sellers.how"`); «Entradas tardías» vacío de Estado mensual es una sola línea; «Distribución del costo» de Rentabilidad va plegada. No se bajó ninguna fuente ni objetivo táctil.

## F23. Patrón estándar: tarjeta, ventana, acordeones con resumen, PDF con membrete
1. Toda tarjeta con una cifra es un botón (`aria-haspopup="dialog"`) que abre `DetailModal` al frente con el fondo desenfocado en toda la pantalla.
2. La ventana trae la cifra grande, «Cómo se calcula» con cifras reales y el desglose en acordeones (`DetailBlock` = `Accordion` del panel) con su resumen (total, filas, frase), cuya suma es la cifra (`data-testid="dm-total"`). Sin desglose del servidor: «sin desglose» con el motivo.
3. «PDF / Imprimir» es el botón estándar del encabezado; el documento sale con el membrete único (`print/letterhead.js`) y «Página n de N».
4. Una cifra suelta (celda de tabla, saldo negativo) usa `ExplainFigure`: globo con qué significa, de dónde sale y, si es negativa, por qué.

## F23b. Complementos al patrón F23
- Texto sólo para lector de pantalla: `.ux-sr` (`ui/ui.css`). No usar `sr-only` (no existe en las hojas comunes).
- `DetailBlock` sin `summary` propio lo arma de su tabla (`ui/blockSummary.js`): «N filas · Total · la mayor: X %». Con `summary` propio manda el propio.
- Velo de ventanas: con `html.adm-lite` (reducir movimiento) conserva `backdrop-filter` si NO es táctil; en táctil ligera o con `prefers-reduced-transparency` no hay desenfoque y el velo es más opaco (`responsive.css`).
- Controles de ventanas contables: `WindowControls.jsx`; a ≤ 640 px, tienda y período en una fila y el resto en `<details>` «Más opciones».
