# HALLAZGOS-UX — F1 auditoría del panel

Base: capturas reales en `capturas/<pestaña>-1440.png` y `-390.png` (32 pestañas × 2) tomadas con la API simulada (`harness/panel-mock/`; datos: 2 tiendas + web, 4 vendedores, ~150 ventas del 20-oct al 5-dic-2026, cascada T18/T19/T21). Severidad: **alta** (confunde o esconde dinero/decisión), **media** (fricción repetida), **baja** (pulido). «Ev.» = evidencia (captura o archivo:línea).

**Límites honestos**: los datos son simulados (no son los del negocio); algunas pantallas quedan finas por falta de fixture (`products` sin artículos, `storeorders` = Ejecutivo para el dueño, `profile`, `security`, `setup`, `oplog`, `team`, `offreq` con datos mínimos); no se capturó modo oscuro; no se midió contraste con herramienta (solo visual y lectura de tokens); no se probó teclado/lector de pantalla en vivo (solo lectura de código: 467 `aria-label/role` en `admin/*.jsx`). Artefactos del simulador (claves `adm.ss.att.undefined`, `adm.sync.status.done`, fechas «—» en listas de ventas y cobros pendientes, ids de pedido recortados «rder_100») NO se cuentan como fallos de la app.

## A. Top 15 problemas transversales

| # | Problema | Sev. | Ev. | Arreglo propuesto |
|---|---|---|---|---|
| 1 | **Dos selectores de tienda y dos buscadores a la vez** en cada pantalla: pastilla de tienda + buscador «Buscar producto para editar precio…» en la barra superior, y de nuevo selector + «Buscar venta, pedido, paciente… Ctrl K» en la barra de filtros. El buscador de precios aparece en pantallas sin relación (Pedidos, Equipo, Caja). | alta | `exec-1440`, `orders-1440`, `team-1440`; i18n `adm.findPrice` admin-base.js:60 | Un solo selector (barra de filtros); el buscador de precios solo en `products`; un buscador global. |
| 2 | **Selector de período recortado**: el control segmentado (Hoy/Ayer/Semana/Mes/…/Rango) hace scroll interno hacia la opción activa y oculta las anteriores; a 1440 «Hoy/Ayer/Semana» no se ven. | media | `exec-1440` (barra), filter-bar.css:30 (`overflow-x:auto`) | Quitar overflow, mostrar siempre todas; en estrecho, convertir en desplegable. |
| 3 | **Filtros propios que contradicen los globales**: Pedidos tiene su Desde/Hasta y chips 7/30/90 días; Estado de cuenta tiene «Tienda: Consolidado/Op1/Op2» y «Período» propios mientras arriba el filtro global dice Op1 y el mismo rango; Estado de tienda muestra «Mostrando Op2 · El Rancho 39» con el filtro en «Todas las tiendas». | alta | `orders-1440`, `statement-1440`, `storestatus-390` | Una sola `FilterBar` global; las pantallas la leen; si una pantalla necesita «una tienda», lo dice y bloquea el selector en esa tienda con explicación. |
| 4 | **Seis estilos de tabla**: cabecera navy (Costos registrados), cabecera clara (FinanceReport), tabla suelta del acordeón, tabla-tarjeta en móvil, etc. Solo 3 pantallas usan `DataTable`; 53 archivos hacen `<table>` a mano. | alta | `storecosts-1440` vs `finreport-1440` vs `statement-1440`; INVENTARIO §3 | Migrar a `DataTable` única (SISTEMA-DE-DISENO). |
| 5 | **Fila de 10 KPIs apretada**: etiquetas truncadas («EFECTIVO EN CA…», «GANANCIA BRUT…»), delta en 3–4 líneas, «?» minúsculo en cada tarjeta. A 390 son 10 tarjetas de 2 columnas sin jerarquía (el resultado no destaca sobre «Unidades»). | alta | `exec-1440`, `exec-390` | `KpiRow` con 4–5 KPIs primarios (Venta, Cobrado, Ganancia bruta, Margen, Por cobrar) y el resto en «ver más»; delta en una línea. |
| 6 | **Diseño tipográfico inconsistente**: títulos de pantalla en serif con línea decorativa («Tiendas ———», «Punto de venta ———») en unas y sin línea y sin serif en otras; cifras a veces en serif (Mi panel, Caja) y a veces sans (Ejecutivo). Al menos 12 tamaños de fuente distintos (10, 10,5, 11, 11,5, 12, 12,5, 13, 13,5, 14, 15, 16, 17) (172 usos de 12 px, 151 de 13, 130 de 12,5, 94 de 11, 81 de 11,5, 61 de 10,5…). | media | `posconfig-1440`, `exec-1440`, `mysales-390`; CSS (grep font-size) | Escala de 6 tamaños y un solo `PageHeader`. |
| 7 | **Móvil = lista de pares etiqueta/valor**: cada fila de ventas/cobros es una tarjeta de 8 pares; lo importante (total, saldo, acción) queda enterrado y la lista de 12 filas mide ~3 pantallas. | media | `possales-390`, `pendingbalances-390` | Fila-tarjeta de 3 niveles: título (n.º + paciente), cifra clave a la derecha, resto en «Ver más». |
| 8 | **Carga/errores**: solo algunas pantallas usan el patrón T20 (SWR, «Reintentar», sin ceros mientras carga). 43 archivos llaman `adminGet/adminFetch` directo con su propio `useState(loading/error)`; solo 2 usan `useCached`. Riesgo de ceros falsos y de errores mudos. | alta | grep `adminGet` (43) vs `useCached` (2); `mysales-390` muestra «$0.00» en HOY/ESTA SEMANA (dato simulado, pero la pantalla no distingue «0» de «sin datos») | `useAdminQuery` único + `Skeleton`/`ErrorState`. |
| 9 | **Modal de bienvenida en cada carga** (por diseño `briefingShown()` → false). | media | WelcomeBriefing.jsx:313, AdminDashboard.jsx:665; `bienvenida-1440` | Una vez al día por persona, y botón «Resumen del día» en el menú. |
| 10 | **Mucho scroll en cabecera antes del contenido** en 390: barra superior + buscador + selector tienda + selector período + rango (5 filas ≈ 230 px) antes del título. | media | `exec-390`, `possales-390`, `cash-390` | Barra de filtros plegable «Filtros (Todas · 1 nov–5 dic)». |
| 11 | **Acordeones con resumen en chips duplican la cifra** que ya muestran los KPIs y los chips usan 5 colores distintos sin código (rojo/verde/gris/ámbar). | media | `exec-1440` «Pedidos y etapas», «Cobros y caja» | Chips solo para estado; cifras en texto. |
| 12 | **Pantallas de formularios largos sin jerarquía** (Punto de venta, Tiendas, Equipo): todo en un lienzo, campos sin etiqueta visible (inputs vacíos de comisión), 6 botones por fila de persona. | media | `posconfig-1440`, `team-1440`, `stores-1440` | `Section` + `FormRow`; acciones secundarias en menú «⋯». |
| 13 | **Menú**: etiquetas truncadas («Contabilidad por categorías»), «Solicitudes sin conexión» desalineado, grupos con nombres distintos al título de pantalla («Rentabilidad» = `costs`, «Resumen» = `exec`). | baja | `stores-1440`, `orders-1440` | Nombre único por pantalla (menú = título), máx. 22 caracteres o tooltip. |
| 14 | **Accesibilidad**: iconos «?» y botones de icono sin texto visible; foco no verificado en filas clicables; solo 12 archivos con `aria-live/role=status` (cargas y toasts); 23 reglas `prefers-reduced-motion` para 139 `transition`. Contraste: token `--adm-faint` documentado 4.7:1 (admin.css:44) pero texto de 10–11 px en chips y etiquetas de KPI. | media | admin.css:44; grep | Mínimo 12 px; foco visible; `aria-live` en cargas. |
| 15 | **Texto es/en**: pluralización «1 partidas»; copy largo y técnico en subtítulos («Cada acordeón resume antes de abrirse»); claves sin traducir solo aparecen con datos inesperados. | baja | `finreport-1440`; i18n admin-base.js | Plural con ICU simple; subtítulos ≤ 100 caracteres. |

## B. Por pantalla

Cada bloque: qué se ve → hallazgos (sev.).

### Resumen
- **exec** (`exec-1440/390`): bloque «Ahora mismo» (8 tarjetas de alerta) + 10 KPIs + 5 acordeones. Densidad alta; jerarquía débil: «Ahora mismo» y KPIs compiten. (alta) KPIs truncados y delta en varias líneas. (media) «Ver de dónde sale» repetido en cada tarjeta del resultado por tienda; tabla de comisiones con cabecera «VENTAS NETAS» desalineada respecto a sus valores. (media) Texto de fecha duplicado: «Todas las tiendas · 2026-11-01 → 2026-12-05» en ISO, mientras otras pantallas usan 11/01/2026. (baja)
- **storestatus** (`storestatus-*`): tarjetas HOY/SEMANA/MES bien (hoy oscuro). (alta) Con filtro «Todas las tiendas» muestra una sola tienda. (media) Título de sección con regla decorativa y botón refrescar suelto; «Pendientes 13» y «Vendedores hoy» son tarjetas con altura distinta en 390.
- **salesboard** (`salesboard-*`): el mejor ejemplo de jerarquía: KPIs + gráfica + tabla. (media) Aviso ámbar «4 líneas sin costo» dentro del título pero sin enlace a la lista exacta («Definir costos» sí); gráfica de 35 barras con eje X de 4 etiquetas legible; tabla en 390 corta la columna «N.º de ventas». (media) Leyenda e interruptor Ventas/Ganancia solapan el título en 390.

### Mi trabajo
- **pos** (`pos-*`): asistente en 6 pasos, paso 1 «Paciente»; formulario largo con campos grandes (touch OK). (media) Pasos 4–6 cortados fuera de pantalla en 390 (círculos con scroll horizontal). (baja) Campo fecha usa control nativo `mm/dd/yyyy` mezclado con `es`. PosSale.jsx 1 498 líneas: difícil de mantener.
- **possales** (`possales-390`): filtros arriba, tabla→tarjetas. (media) Ver problema 7. (media) Aviso «Costo, comisión y ganancia no se pudieron completar» sin acción.
- **cash** (`cash-*`): clara y buena jerarquía (fondo, cobrado, debe haber en ámbar). (media) Texto explicativo de 7 líneas fijo arriba; (baja) iconos de «abrió/cerró» vacíos con guión (dato simulado).
- **mysales** (`mysales-390`): minimalista, correcto para vendedor. (media) KPI de HOY en negro, SEMANA y MES blancos: bien; 0 vs sin datos ver #8.
- **pendingbalances** (`pendingbalances-390`): tarjetas con «Cobrar» verde, días de atraso en rojo. (media) Fecha «—» (simulado) y sub-fecha en gris: fecha duplicada. Buen uso de color para urgencia.
- **approvals**: tabla simple con 5 llamadas incluyendo duplicado de `discount-approvals` (probe). (baja)
- **profile**: formulario de cuenta. (baja) sin hallazgos relevantes con datos simulados.

### Tiendas
- **stores** (`stores-1440`): página larga (≈1 800 px): alta de tienda, tienda online, vitrina, lista, precios del dueño. (media) 5 bloques con mismo peso visual; 16 colores de tienda sin etiqueta; botones «Precios/Catálogo/Horario/Editar/Desactivar» 5 por fila.
- **storecosts** (`storecosts-1440`): tabla navy distinta de las demás (#4). (media) Formulario de partida con 4 `<select>` nativos sin etiqueta visible (StoreCosts.jsx:343-364). 
- **finreport** (`finreport-1440`): bien estructurada (por categoría IRS, columnas por tienda). (media) «1 partidas». (baja) Cabecera diferente al resto.
- **statement** (`statement-1440`): Estado mensual y 4 sub-pestañas (Estado, Por partida, Pagos del mes, Amortización) + «Ventas y cobros». Muy completa: Ingreso neto, Costo del vendido, Ganancia bruta, Gastos variables/fijos, Resultado. (alta) Selector de tienda propio vs global (#3). (media) Botón Excel desactivado sin explicar; «Cómo leer este estado» colapsado es útil pero oculto. (baja) Fecha emitida con hora y zona «America/Chicago · USD».
- **posconfig** (`posconfig-1440`): (media) inputs de comisión sin etiqueta («%», «$» como placeholder), checkboxes Op1/Op2 sueltos, bloque «Límites de descuento por rol» y «Daño óptico» con campos vacíos; mucho espacio muerto a la derecha.

### Comercial
- **orders** (`orders-1440`): tabla ancha con chips de etapa (buena lectura de estado). (media) Filtros propios (#3), «Avanzar a: Sin cambios disponibles» repetido en cada fila (ruido). Exportar CSV/PDF aquí y en barra global: duplicado.
- **offreq, patients, promotions, sellers, referrals**: `sellers-1440`: tarjetas de vendedor con 8 filas de redes sociales (todas con enlace y contador) ocupan 3× la altura que necesitan (media); el KPI «Comisiones» en tarjeta oscura/serif, distinto a los otros 3 (baja). Ranking del período útil. `team`: 6 botones por persona (media).
- **products** (`products-1440`): sin datos en el simulador (estado vacío «Todavía no hay artículos» correcto y claro); 5 sub-pestañas, leyenda EXACTO/MARCA/COSTO/REGLA/BANDA/MAESTRO en 8 px (baja). **No se pudo evaluar la matriz de precios con datos**. Chunk 224 KB + 116 KB CSS: la pantalla más pesada.
- **costs** (Rentabilidad): ver cascada de Costs.jsx:278-299; usa su propia cascada visual, distinta de la T18 en Ejecutivo y en Estado de cuenta (3 presentaciones de la misma cascada). (alta, consistencia contable)

### Administración
- **setup, team, catalogsync, alerts, audit, oplog, security, aiusage**: (media) pantallas de configuración sin patrón común; `audit`/`oplog` son dos bitácoras casi iguales (cambios de personas vs. escrituras en base) con filtros distintos.

## C. Navegación
- Dueño: 5 grupos (Resumen, Mi trabajo, Tiendas, Comercial, Administración) y 31 pestañas: los **flujos diarios del dueño (¿cómo voy hoy? ¿quién me debe? ¿cuánto gané?)** están repartidos en Resumen, Mi trabajo, Tiendas y Comercial (alta).
- Sin migas ni título de sección activo; sub-vistas por `?sub=` sin pestañas visibles en Ejecutivo (acordeones).

## D. Responsive (390–1920)
- 390: no hay desbordamiento horizontal de página en ninguna de las 32 (medido). Sí hay scroll interno (pasos del POS, tabla de salesboard).
- 1440: contenido ancho máx. ~1 160 px dentro de 1 440; a 1920 queda espacio vacío lateral (no capturado a 1920: **no evaluado**).
