# SPEC F13 — La ventana de detalle en todo el panel y cierre de lo pendiente de F12 (6-dic-2026)

## Encargo del dueño (literal)
«Sigue adelantando el panel administrativo hasta que no haya más nada que hacerle.» y, de antes: «cuando se dé clic en una de esas cards … debe abrir una ventana emergente con el desglose detallado de esa información y filtrado según se tenga el filtro … código optimizado y reutilizable para crear estándar en el diseño y que el usuario aprenda rápido cada cosa»; «Hay que evitar lo más posible hacer scroll innecesario»; «los números deben ser coincidentes en todas las ventanas».

Lee antes: `/home/claude/store/SPEC-F12-ejecutivo-sin-scroll.md` (estándar `ui/DetailModal`, registro declarativo, regla de exactitud: sigue todo vigente), `/home/claude/store/INFORME-F12.md`, `/home/claude/store/panel/PROGRAMA-PANEL.md` (regla 5), `panel/docs-final/SISTEMA-DE-DISENO.md` (sección F12), `CONTABILIDAD.md`, `PENDIENTES.md` (sección 0).

## A. Cerrar F12 en el Ejecutivo
A1. **«Ahora mismo» con lista exacta** en las seis casillas que hoy no la tienen: En laboratorio, Por entregar, Atrasados, Dinero en la calle, Por aprobar, Cajas abiertas. La cifra de la casilla sale de una ruta del servidor: localiza de qué ruta y con qué definición (lee el código del servidor en `/home/claude/bk/apps/backend/src` SOLO para entender; no lo cambies) y arma la lista con las rutas que YA existen (tablero de pedidos, cobros pendientes, aprobaciones, sesiones de caja…). Regla de exactitud: n.º de filas = cifra, o suma = importe, al centavo. Si con las rutas existentes una casilla no puede cuadrar, déjala como está (sin desglose) y explica exactamente qué dato falta del servidor (para un lote posterior de servidor).
A2. «Por cobrar $0.00» y cualquier cifra en cero: la ventana muestra el estado vacío estándar con la fila Total $0.00 (no una tabla sin total).
A3. Enlace con `d=` + bienvenida del día: la bienvenida no debe quedar detrás de una ventana de detalle (si hay `d=`, la bienvenida no se muestra en esa carga).
A4. Orden de los 12 indicadores según la cascada contable: Ventas → Ingreso neto → Costo → Ganancia bruta → Margen → Margen de contribución → Cobrado → Por cobrar → Efectivo en caja → N.º de ventas → Unidades → Ticket medio (usa los que existen; no cambies fórmulas). Mismo orden en la exportación.
A5. Borra los selectores `.ex-kpi` muertos de `help.css` (demostrado por búsqueda).
A6. Simulador: añade `cogs_by_type` y `commissions` a `mockf1.mjs` para que «Costo» y «Reglas y comisiones» se puedan probar (ediciones puntuales).

## B. El mismo estándar en las demás pantallas con tarjetas de cifras
Objetivo: en TODO el panel, una tarjeta con una cifra (KpiCard, casilla de franja, tarjeta resumen) **se abre** y muestra su `DetailModal` con el mismo esqueleto (cifra + tienda · período en hora de Texas + cómo se calcula + desglose con Total = cifra + documentos + exportar + pantalla completa). Así el usuario aprende una sola cosa.
B1. Generaliza el registro: mueve lo reutilizable de `src/admin/exec/details.jsx` a un módulo común (p. ej. `src/admin/detail/registry.jsx` + `detail/bodies/*`), de modo que una pantalla declare `tarjeta → clave de detalle` y reutilice los mismos cuerpos (Ventas, Costo, Ganancia bruta, Cobrado, Por cobrar, etc.). Una misma cifra (p. ej. «Costo») abre LA MISMA ventana desde cualquier pantalla.
B2. Aplícalo, por este orden, a: **Estado de tienda** (storestatus), **Panel de ventas** (salesboard), **Estado mensual** (statement: sus 8 KPI) y **Estado de resultados** (finreport), **Caja** (cash: tarjetas del turno), **Cobros pendientes** y **Antigüedad** (tarjetas resumen), **Costos por tienda**, **Mi panel** del vendedor (mysales: sus cifras, respetando que el vendedor solo ve lo suyo), **Rentabilidad** (costs), **Vendedores**, **Referidos**, **Promociones** (si tienen tarjetas de cifras). Donde ya exista un «Ver de dónde sale»/`CostBreakdown`/panel propio, úsalo como cuerpo dentro del `DetailModal` (no dos patrones distintos para lo mismo). Lista en el informe TODAS las tarjetas del panel y su estado: con detalle exacto / sin desglose (por qué) / no aplica.
B3. Regla de exactitud idéntica a F12: Total del desglose = cifra de la tarjeta, al centavo; si no se puede con los datos disponibles, sin desglose aproximado (cifra + cómo se calcula + pantalla completa).
B4. Permisos: la ventana solo muestra lo que ese rol ya puede ver en la pantalla completa correspondiente (no abras por la ventana datos que el rol no ve: p. ej. costos y márgenes a un vendedor). Compruébalo con los 4 roles.
B5. Sin desplazamiento extra: añadir la apertura no puede hacer crecer ninguna pantalla; si una pantalla tenía su detalle desplegado en la página y ahora va a la ventana, la página se acorta (mide antes/después).

## C. Restos de desplazamiento (medidos en vivo con datos reales a 1440×900)
C1. **Bitácora** (1,9 ventanas) y **Seguridad** (1,7) a ≤ 1,6; **«Mi panel» del vendedor en teléfono** (5 ventanas) a ≤ 3,5 (pasa sus bloques secundarios a pestañas o a ventana de detalle).
C2. A 1280×720 intenta ≤ 1,8 en statement, costs, profile, storestatus, salesboard, reconcile, orders, receivablesaging (sin trampas).
C3. Cobros pendientes a 1440 con el menú abierto: «Días» y «Cobrar» visibles sin desplazamiento lateral (columna de acción pegada a la derecha u ocultar columnas secundarias tras «+n»).

## Reglas (obligatorias)
- Ningún número, fórmula, permiso ni escritura cambia. El servidor NO se toca. Tampoco la tienda pública, `.env` ni `package-lock.json`. No hagas commit.
- Reutiliza `src/admin/ui/`; código nuevo mínimo y sin duplicar; documenta el patrón generalizado en `docs-final/SISTEMA-DE-DISENO.md`. i18n es/en (plurales con `tPlural`; no cites claves inexistentes ni en comentarios). Cabecera «Mapa del módulo» y JSDoc en lo nuevo o tocado.
- Accesibilidad de F9 intacta. Datos de personas solo en memoria (`MEMORY_ONLY`).
- Trabajas solo en el árbol (commit limpio). Build a tu carpeta (`--outDir /tmp/claude-0/-home-claude/033d650d-3964-59e7-bbc3-968cfcd596d8/scratchpad/dist-f13 --emptyOutDir`), puertos libres. **Corre los guiones largos de uno en uno, en primer plano o esperando a que terminen; no los mates; no reconstruyas el build mientras corren.** No dejes servidores corriendo; si usas `pkill`, solo los tuyos.
- Si no alcanza para todo: A completo → B1 + B2 en el orden dado (cada pantalla completa y verificada antes de pasar a la siguiente) → C. Di exactamente qué quedó fuera.

## Verificación (DESPUÉS del último cambio, con el build final; guarda los JSON de resultado)
1. vite build; eslint no-undef (solo `DecompressionStream` y `setImmediate` del test) y TDZ 0 (`/tmp/claude-0/-home-claude/033d650d-3964-59e7-bbc3-968cfcd596d8/scratchpad/eslint.undef.mjs`, `eslint.tdz.mjs`); `cd /home/claude/store && node scripts/check-i18n.mjs`; `node --test`.
2. `f12-ejecutivo.mjs` partes a, b, c, e (el reloj va fijado en el guion): a 132/132; b sin FALLAN y con las seis casillas de «Ahora mismo» exactas (o justificadas); e 28/28.
3. Guion nuevo `f13-detalle.mjs`: para cada pantalla de B2 y cada rol que la ve, recorre TODAS las tarjetas clicables (del DOM), abre, y comprueba título, línea de contexto (tienda + período), cifra de cabecera = cifra de la tarjeta, Total = cifra donde hay desglose; cierra con Esc y el foco vuelve. Con 2 períodos y 2 tiendas. Además, prueba de permisos: como vendedor, ninguna ventana muestra costo, margen ni datos de otra persona. Entrega la tabla pantalla × tarjeta × resultado.
4. Barrido `f9-barrido.mjs` 4 roles × (390, 1280×720, 1440) + dueño oscuro e inglés: 0 errores, 0 claves crudas, 0 desbordes, 0 textos < 12 px, 0 sin foco; tabla de alto antes/después de las pantallas tocadas. `f11-accion-visible.mjs` 21/21. `f10-ticket.mjs` 16/16. F6 (1440 y 390), F7, F8: escrituras idénticas a `/tmp/claude-0/-home-claude/033d650d-3964-59e7-bbc3-968cfcd596d8/scratchpad/f9/base/` (F7/F8/f11-switch necesitan el Vite de desarrollo en 5420).
5. Capturas en `/home/claude/store/panel/capturas-f13/` de cada pantalla tocada y de al menos una ventana por pantalla (1440; y 390 para 4 de ellas). Míralas una por una.

## Entrega
`/home/claude/store/INFORME-F13.md` (escríbelo aunque el lote quede parcial) y mensaje final con: cambios por archivo, inventario de tarjetas del panel con su estado, tablas de verificación con números, y «No verificado / dudas» sincera. Actualiza `docs-final/SISTEMA-DE-DISENO.md`, `PANTALLAS.md`, `CAMBIOS-2026-12.md`, `PENDIENTES.md`.
