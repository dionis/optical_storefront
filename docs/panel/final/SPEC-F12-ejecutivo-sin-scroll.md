# SPEC F12 — Ejecutivo en una pantalla y «ventana de detalle» estándar (6-dic-2026)

## Lo que pidió el dueño (literal, 6-dic, mirando https://opticaelrancho.com/admin?tab=exec)
«la pantalla ejecutiva se hace scroll innecesario con los acordeones cerrados. Es la pantalla; cuando se muestra, todos los acordeones están cerrados y no se debe hacer scroll. Cuando se dé clic en una de esas cards del ejecutivo debe abrir una ventana emergente con el desglose detallado de esa información y filtrado según se tenga el filtro, es decir por semana, día, mes, año, etc. Es decir, la ventana emergente muestra el detalle exacto de lo que se hace clic. Recuerda código optimizado y reutilizable para crear estándar en el diseño y que el usuario aprenda rápido cada cosa.»

## Estado medido hoy en su pantalla (1920×855 de ventana útil, dueño, Op1, «Semana»)
Alto de página 1051 px → ~200 px de desplazamiento con todo cerrado. Se va en: cabecera de página de 117 px (título + dos líneas de ayuda + chip que repite tienda y fechas que ya están en la barra de filtros), franja «Cuadra» (38), franja «Ahora mismo» (79), 5 KPI (168) + botón «Ver 7 más», y 6–7 acordeones apilados de 56 px + separación (415).

## Resultado que se quiere
### R1 — El Ejecutivo cabe entero, sin desplazamiento vertical, en estado inicial
Criterio (se mide con guion): `document.documentElement.scrollHeight <= innerHeight` en **1920×855, 1536×730, 1440×900, 1366×768 y 1280×720**, con el menú lateral abierto y cerrado, para dueño, supervisor y encargado, con «Todas las tiendas» y con una tienda, en es y en. En teléfono (390×844) no se exige cero, pero ≤ 1,6 ventanas.
Cómo (propuesta; puedes mejorarla si cumples el criterio y el estándar):
1. **Cabecera de una línea**: «Ejecutivo» + «?» (la ayuda larga pasa al «?») + a la derecha el distintivo «Cuadra/No cuadra» (la franja de cuadre deja de ocupar una fila; clic → su ventana de detalle). Se elimina el chip que repite tienda y fechas (ya están en la barra de filtros).
2. **«Ahora mismo»** se queda como franja de una fila (es operación del día); compactar a ≤ 64 px.
3. **KPI**: los 12 indicadores visibles a la vez en una rejilla compacta (p. ej. 6×2 a ≥ 1280 px; 4×3 entre 1024 y 1279), sin botón «Ver 7 más». Tarjeta compacta estándar: etiqueta, cifra, variación vs. período anterior. Alto ≤ 84 px. El orden lo fija la cascada contable: Ventas, Ingreso neto, Costo, Ganancia bruta, Margen, Gastos variables, Margen de contribución, Gastos fijos, Resultado, Por cobrar, Ticket promedio, N.º de ventas (ajusta a los 12 que existen hoy: NO inventes indicadores ni cambies sus fórmulas; solo reordénalos y, si alguno de la lista no existe, no lo crees).
4. **Los acordeones desaparecen como acordeones**: pasan a una **rejilla de tarjetas de sección** (3 columnas a ≥ 1280 px, 2 entre 768 y 1279, 1 en teléfono), cada una con icono, título, y sus 2–3 cifras resumen (las mismas «chips» que hoy lleva la cabecera del acordeón). Alto ≤ 76 px. Nada se expande dentro de la página.
5. La altura sobrante se reparte; si aun así no cabe a 1280×720, reduce separaciones con los tokens de espaciado y pasa las cifras resumen de sección a una sola línea con elipsis; nunca letra < 12 px.

### R2 — Todo lo que parece tarjeta abre su «ventana de detalle»
Clic (o Enter/Espacio) en **cualquier** tarjeta del Ejecutivo —cada casilla de «Ahora mismo», cada KPI, cada tarjeta de sección y el distintivo de cuadre— abre **una ventana emergente** con el desglose exacto de ESA cifra, calculado con **la misma tienda y el mismo período** que la pantalla (Hoy, Ayer, Semana, Sem. pasada, Mes, Mes pasado, Año, Rango). Ninguna tarjeta navega a otra pantalla al primer clic.

### R3 — Un solo estándar, reutilizable en todo el panel: `ui/DetailModal`
Componente nuevo en `src/admin/ui/` construido sobre el `Modal` existente (clase `ux-drawer`/modal del sistema; NO reutilices `.drawer` de la tienda):
- **Cabecera fija**: icono + título de la tarjeta + la cifra grande tal como se ve en la tarjeta + línea de contexto «Op1 · Fry Family Clinic · Semana · 30 nov – 6 dic 2026 (hora de Texas)» + variación vs. período anterior + botón cerrar. A la derecha `ExportMenu` (PDF/Excel/CSV de lo que se ve) .
- **Cuerpo con desplazamiento propio** (el único sitio donde se desplaza): bloques estándar, en este orden cuando existan: (a) «Cómo se calcula» en una línea, con la fórmula en palabras; (b) **desglose** que suma exactamente la cifra (tabla `DataTable` o `StatementTable`/`Waterfall` existentes), con su **fila Total = cifra de la tarjeta**; (c) evolución por día/semana/mes del período si hay serie; (d) lista de los documentos que la componen (ventas, cobros, pedidos…) paginada con el `DataTable` estándar, y clic en un documento → su ficha existente (`SaleDetailPanel` u otra) apilada encima.
- **Pie fijo**: «Abrir en pantalla completa» (lleva a la pantalla del panel que trata ese tema con los mismos filtros) y «Cerrar».
- Tamaño: ancho `min(1100px, 94vw)`, alto `min(86vh, 900px)`; en teléfono, pantalla completa. Foco atrapado, Esc cierra, vuelve el foco a la tarjeta, `aria-labelledby`, sin salto de desplazamiento del fondo. Abre en < 100 ms con esqueleto del cuerpo si los datos tardan (la cabecera con la cifra aparece ya, porque la cifra ya está en pantalla).
- La URL refleja la ventana abierta con un parámetro corto (p. ej. `d=ventas`) para poder compartir/recargar; sin datos personales.
- Un **registro declarativo** (p. ej. `src/admin/exec/details.js`): `clave → { título i18n, icono, cifra(datos), cargar(filtros), bloques }`. Añadir una tarjeta nueva = añadir una entrada. Documenta el patrón en `docs-final/SISTEMA-DE-DISENO.md` («Ventana de detalle») con un ejemplo, para usarlo luego en Estado de tienda, Panel de ventas, etc. (en F12 solo se exige en el Ejecutivo; no migres otras pantallas).
- Tarjeta clicable estándar: `KpiCard`/tarjeta de sección con `onOpen` → se pinta como botón (rol, foco visible, cursor, indicio «ver detalle» discreto e idéntico en todas: p. ej. una flecha/chevron en la esquina). Así el usuario aprende una sola cosa: «toda tarjeta se abre».

### R4 — Qué muestra cada ventana (reutiliza lo que ya existe; no rehagas cálculos)
- **Secciones** (Pedidos y etapas, Cobros y caja, Vendedores, Costos y margen, Tendencias, Catálogo, y las que haya): el contenido que hoy pinta el cuerpo de su acordeón, tal cual (mismos componentes y mismas peticiones, que ahora se piden al abrir la ventana, no al cargar la página), envuelto en `DetailModal`.
- **KPI**: Ventas → por día + lista de ventas del período; Costo → el desglose existente de `CostBreakdown` (montura, lente, tratamientos, laboratorio, por venta) + ventas con costo sin definir; Ganancia bruta, Margen de contribución y Resultado → la cascada existente (`Waterfall`/`StatementTable`) resaltando esa línea; Margen → la misma cascada en % y por marca si ya existe; Gastos variables/fijos → sus partidas; Por cobrar → saldos pendientes (lo de «Cobros pendientes») del corte; Ticket promedio y N.º de ventas → lista de ventas. Si para una tarjeta el panel ya tiene una ventana «Ver de dónde sale», úsala como cuerpo.
- **Ahora mismo** (En laboratorio, Por entregar, Atrasados, Dinero en la calle, Por aprobar, Cajas abiertas, Ventas de ayer, Ventas de hoy): la lista exacta de esos pedidos/saldos/solicitudes/cajas/ventas. Estas casillas son «ahora», no dependen del período: dilo en la línea de contexto («Ahora mismo · no depende del período»).
- **Cuadre**: el resumen existente de `Reconcile` (rutas comparadas y diferencias).
- **Regla de exactitud (contable, obligatoria)**: en cada ventana, la fila **Total** del desglose coincide al centavo con la cifra de la tarjeta y con la misma cifra en las demás pantallas. Si los datos disponibles no permiten un desglose que sume exacto, NO muestres un desglose aproximado: muestra la cifra, «Cómo se calcula», y el botón a la pantalla completa, y anótalo en el informe.
- **Solo con las rutas que el servidor ya tiene.** No se toca el servidor en F12 (el servidor en vivo va varias versiones por detrás). Si una ruta responde 404/501 en el servidor desplegado, la ventana muestra el `ErrorState` estándar con «Reintentar», no rompe.

### R5 — Rendimiento
- El Ejecutivo cerrado debe pedir MENOS que hoy: lo que solo servía al cuerpo de un acordeón se pide al abrir su ventana (con `useAdminQuery`, caché y SWR existentes). Entrega la lista de peticiones al cargar antes/después.
- Sin ceros falsos ni saltos de diseño al cargar (esqueletos del tamaño final).

## Reglas (obligatorias)
- Ningún número, fórmula, permiso ni escritura cambia. Quién ve qué en el Ejecutivo sigue igual por rol (si un rol no veía una sección, no ve su tarjeta).
- Reutiliza `src/admin/ui/` (Modal/Drawer, KpiCard/KpiRow, Section, DataTable, Waterfall/StatementTable, ExportMenu, Money/Pct/Delta, Badge, Skeleton/ErrorState, format, dates) y `CostBreakdown`. Código nuevo mínimo, sin duplicar; borra el código de acordeón del Ejecutivo que quede sin uso (demostrado por búsqueda de referencias).
- i18n es/en para todo texto (plurales con `tPlural`); no cites claves inexistentes ni en comentarios. Cabecera «Mapa del módulo» y JSDoc en cada archivo nuevo o tocado.
- Accesibilidad de F9 intacta (≥ 12 px, foco visible, táctil ≥ 40 px en teléfono, movimiento reducido, contraste).
- Datos de personas solo en memoria (regla `MEMORY_ONLY` de adminCache).
- No toques el servidor, la tienda pública, `.env` ni `package-lock.json`. No hagas commit. Build a tu carpeta (`--outDir /tmp/claude-0/-home-claude/033d650d-3964-59e7-bbc3-968cfcd596d8/scratchpad/dist-f12 --emptyOutDir`), puertos libres; no dejes servidores corriendo.

## Verificación (DESPUÉS del último cambio, con el build final)
1. vite build; eslint no-undef (solo `DecompressionStream` y `setImmediate` del test) y TDZ 0 con `/tmp/claude-0/-home-claude/033d650d-3964-59e7-bbc3-968cfcd596d8/scratchpad/eslint.undef.mjs` y `eslint.tdz.mjs`; `cd /home/claude/store && node scripts/check-i18n.mjs`; `node --test`.
2. Guion nuevo `harness/panel-mock/f12-ejecutivo.mjs` (API simulada; amplía `mockf1.mjs` con ediciones puntuales si falta algún dato):
   a. **Sin desplazamiento**: tabla de `scrollHeight` vs `innerHeight` en los 5 tamaños × menú abierto/cerrado × 3 roles × todas/una tienda × es/en. Todo debe cumplir R1.
   b. **Cada tarjeta abre su ventana**: recorre TODAS las tarjetas clicables (lista obtenida del DOM, no escrita a mano), hace clic, comprueba: se abre un `DetailModal`, el título coincide con la tarjeta, la línea de contexto muestra la tienda y el período elegidos, la **cifra de cabecera = cifra de la tarjeta** y, donde hay desglose, **Total = cifra** (comparación numérica al centavo). Repite con al menos 3 períodos (Hoy, Mes, Año) y 2 tiendas. Entrega la tabla tarjeta × período con ✔/✖.
   c. Teclado: Tab llega a cada tarjeta, Enter abre, Esc cierra y el foco vuelve a la tarjeta.
   d. Peticiones al cargar el Ejecutivo: antes y después.
   e. Recarga con el parámetro de ventana en la URL: se reabre la misma ventana.
3. Barrido `f9-barrido.mjs` 4 roles × (390, 1280×720, 1440) + dueño oscuro e inglés: 0 errores, 0 claves crudas, 0 desbordes, 0 textos < 12 px, 0 sin foco. Guiones F6 (1440 y 390), F7, F8, F10: escrituras idénticas a las grabaciones base (`/tmp/claude-0/-home-claude/033d650d-3964-59e7-bbc3-968cfcd596d8/scratchpad/f9/base/`); F7/F8/f11-switch necesitan el Vite de desarrollo en 5420.
4. Capturas en `/home/claude/store/panel/capturas-f12/`: Ejecutivo cerrado en los 5 tamaños + 390; y cada ventana de detalle a 1440 (y 3 de ellas a 390). Míralas tú una por una: nada cortado, amontonado ni con barras dobles; que se vea como un producto de primera, coherente con el resto del panel.

## Entrega
`/home/claude/store/INFORME-F12.md` y mensaje final: cambios por archivo, tablas de la verificación (sin desplazamiento; tarjeta × período; peticiones), resultados numéricos del resto, y «No verificado / dudas» sincera (incluye qué tarjetas quedaron sin desglose exacto y por qué). Actualiza `docs-final/SISTEMA-DE-DISENO.md` (patrón «Ventana de detalle»), `PANTALLAS.md`, `CAMBIOS-2026-12.md`, `PENDIENTES.md`.
