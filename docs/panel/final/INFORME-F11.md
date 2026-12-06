# INFORME F11 (6-dic-2026): sin desplazamiento innecesario

Solo presentación. No se tocó servidor, tienda pública, `.env` ni `package-lock.json`. Sin commit.

## Entregado y verificado
- Etapa 0 pendiente de la Parte 0: interruptores de un clic optimistas (misma `useOptimisticToggle`, `Toggle`, «Reintentar», mismas escrituras) en Tiendas, Vendedores, Referidos y Configuración del punto de venta (método activo y casillas de tienda).
- O1: botón principal siempre a la vista en 21 pantallas/pasos a 1440x900, 1280x720 y 390x844 (21/21 en los tres; `harness/panel-mock/f11-accion-visible.mjs`). Nuevo `ui/ActionBar` (sticky, `safe-area-inset-bottom`, teclado).
- O4: 0 desbordes horizontales en el barrido (4 roles x 3 tamaños; dueño también oscuro e inglés). Cobros: el cobro es ahora un panel lateral.
- O2/O3 parcial: ver tabla.

## Cambios por archivo (apps/capri-storefront/src)
Nuevos: admin/ui/ActionBar.jsx + actionbar.css, admin/ui/usePhone.js, i18n/parts/f11-scroll.js (registrado en parts/admin.js).
Componentes: ui/Tabs.jsx (TabPanel keep), ui/Section.jsx (rememberAs), ui/index.js, DataTable.jsx (25 por página, 12 en teléfono, filas de 2 líneas con «+n»), ui/ui.css, f9-pulido.css (sticky: contenedores sin recorte; pie de Drawer), cash.css (pie de cierre pegado), comercial-f7.css.
Pantallas: Stores, Sellers, Referrals, PosConfig (pestañas + ActionBar en Límites), Setup (pestañas + ActionBar), CatalogSync (pestañas + ActionBar), AiUsage (pestañas), FinanceReport (categorías y reparto plegados), Security (grupos plegados), StoreCosts (cascada plegada, «Añadir costo» en cabecera, ActionBar), StaffProfile (ActionBar), Promotions (ActionBar), PosCash (ActionBar, formulario a la vista), PendingBalances (CollectDrawer, columnas ocultas por defecto), Journal, ReceivablesAging, Costs (Ver más de 25/12/10), SalesBoard (solo la serie abierta), StoreMonthStatement (grupos de gasto plegados), StoreStatement (franjas plegadas), OrdersTab (phoneRank), Patients y PosSales (sin caja de altura fija).
Harness: f9-barrido (h=, ih), f11-accion-visible, f11-probe, f11-estructura, f8-guion (clic en pestañas Perfil, Primeros pasos y Programación).
Docs: SISTEMA-DE-DISENO, PANTALLAS, CAMBIOS-2026-12, PENDIENTES (panel/docs-final).

## Alto de página en ventanas (barrido dueño, claro, es, espera 1300 ms)
| Pantalla | 1440 antes | 1440 después | 1280 antes | 1280 después | 390 antes | 390 después | O3 |
|---|---|---|---|---|---|---|---|
| statement | 3.20 | 2.83 | 3.99 | 3.53 | 5.46 | 5.06 | falla 1440, 390 |
| costs | 2.42 | 2.42 | 3.08 | 3.08 | 12.38 | 6.68 | falla 1440, 390 |
| security | 2.57 | 2.07 | 3.23 | 2.61 | 3.63 | 3.31 | falla 1440 |
| finreport | 2.28 | 1.95 | 2.85 | 2.43 | 4.39 | 3.12 | falla 1440 |
| journal | 2.78 | 1.95 | 3.47 | 2.44 | 15.38 | 5.24 | falla 1440, 390 |
| patients | 1.19 | 1.84 | 1.33 | 2.29 | 5.57 | 2.09 | falla 1440 |
| salesboard | 2.54 | 1.79 | 3.20 | 2.23 | 9.15 | 4.50 | falla 1440, 390 |
| receivablesaging | 1.78 | 1.78 | 2.22 | 2.22 | 6.94 | 6.94 | falla 1440, 390 |
| storestatus | 1.73 | 1.73 | 2.15 | 2.15 | 3.18 | 3.18 | falla 1440 |
| stores | 1.67 | 1.67 | 2.17 | 2.17 | 3.64 | 3.64 | falla 1440, 390 |
| possales | 1.25 | 1.65 | 1.41 | 2.07 | 7.40 | 2.05 | falla 1440 |
| orders | 2.83 | 1.65 | 3.59 | 2.13 | 14.21 | 2.40 | falla 1440 |
| profile | 1.48 | 1.52 | 1.98 | 2.03 | 3.03 | 3.07 | ok |
| reconcile | 1.52 | 1.52 | 1.92 | 1.92 | 4.62 | 4.62 | falla 390 |
| catalogsync | 2.15 | 1.36 | 2.69 | 1.69 | 3.96 | 2.22 | ok |
| exec | 1.32 | 1.32 | 1.67 | 1.67 | 2.82 | 2.82 | ok |
| storeorders | 1.32 | 1.32 | 1.67 | 1.67 | 2.82 | 2.82 | ok |
| cash | 1.24 | 1.24 | 1.54 | 1.54 | 2.90 | 2.40 | ok |
| storecosts | 1.86 | 1.21 | 2.34 | 1.52 | 4.19 | 3.00 | ok |
| aiusage | 2.20 | 1.16 | 2.82 | 1.52 | 4.91 | 2.31 | ok |
| setup | 2.18 | 1.13 | 2.90 | 1.42 | 4.41 | 1.92 | ok |
| alerts | 1.13 | 1.13 | 1.41 | 1.41 | 3.78 | 1.91 | ok |
| pendingbalances | 1.10 | 1.10 | 1.38 | 1.38 | 3.57 | 2.71 | ok |
| sellers | 1.07 | 1.07 | 1.38 | 1.38 | 2.54 | 2.54 | ok |
| approvals | 1.03 | 1.03 | 1.31 | 1.31 | 1.58 | 1.45 | ok |
| discountsvoids | 1.00 | 1.00 | 1.18 | 1.18 | 2.99 | 2.99 | ok |
| pos | 1.00 | 1.00 | 1.00 | 1.00 | 1.20 | 1.20 | ok |
| mysales | 1.00 | 1.00 | 1.00 | 1.00 | 1.32 | 1.32 | ok |
| posconfig | 2.66 | 1.00 | 3.45 | 1.00 | 5.88 | 1.14 | ok |
| offreq | 1.00 | 1.00 | 1.00 | 1.00 | 1.02 | 1.00 | ok |
| products | 1.00 | 1.00 | 1.00 | 1.00 | 1.00 | 1.00 | ok |
| promotions | 1.00 | 1.00 | 1.00 | 1.00 | 1.47 | 1.47 | ok |
| referrals | 1.00 | 1.00 | 1.38 | 1.38 | 3.00 | 3.00 | ok |
| team | 1.00 | 1.00 | 1.12 | 1.12 | 1.77 | 1.63 | ok |
| logbook | 1.00 | 1.00 | 1.00 | 1.00 | 1.18 | 1.12 | ok |

Nota: a 390 px los tiempos de carga mueven la medida (Pedidos dio 14,2 y 26,2 antes según la espera).

## Acción principal visible (scrollY=0; formularios abiertos con un clic se miden donde queda el usuario)
OK    venta-1-cliente                    top 541 bottom 589 / 900  alto 48  pág 1.00
OK    venta-2-montura                    top 592 bottom 640 / 900  alto 48  pág 1.00
OK    venta-3-receta                     top 842 bottom 890 / 900  alto 48  pág 1.46
OK    venta-4-lentes                     top 689 bottom 737 / 900  alto 48  pág 1.00
OK    venta-5-precio                     top 695 bottom 745 / 900  alto 50  pág 1.00
OK    venta-6-pago (Confirmar)           top 842 bottom 890 / 900  alto 48  pág 1.94
OK    venta-7-hecha (Nueva venta)        top 459 bottom 491 / 900  alto 32  pág 1.00
OK    caja-cerrar (botón)                top 317 bottom 349 / 900  alto 32  pág 1.24
OK    caja-cierre (confirmar cierre)     top 674 bottom 706 / 900  alto 32  pág 1.24
OK    caja-movimiento (Registrar)        top 679 bottom 711 / 900  alto 32  pág 1.39
OK    cobros-cobrar (confirmar)          top 856 bottom 888 / 900  alto 32  pág 1.10
OK    setup-guardar-perfil               top 791 bottom 823 / 900  alto 32  pág 1.02
OK    posconfig-guardar (límites)        top 767 bottom 799 / 900  alto 32  pág 1.20
OK    alertas-guardar-regla              top 661 bottom 693 / 900  alto 32  pág 1.13
OK    sync-guardar-programacion          top 646 bottom 678 / 900  alto 32  pág 1.00
OK    equipo-edicion (guardar/añadir)    top 856 bottom 888 / 900  alto 32  pág 1.00
OK    promos-edicion (guardar)           top 860 bottom 892 / 900  alto 32  pág 1.43
OK    reglas (acción principal)          top 183 bottom 215 / 900  alto 32  pág 1.00
OK    costos-tienda (añadir costo)       top 185 bottom 217 / 900  alto 32  pág 1.21
OK    costos-tienda-form (Guardar)       top 860 bottom 892 / 900  alto 32  pág 1.72
OK    perfil-guardar                     top 860 bottom 892 / 900  alto 32  pág 1.52


Idéntico resultado 21/21 a 1280x720 y 390x844 (logs en scratchpad/f11/accion-*.log).

## Verificaciones (build final)
- vite build OK. eslint no-undef: solo DecompressionStream y setImmediate (admitidos). TDZ: 0. check-i18n: 9086 claves x 2 idiomas OK. node --test: 153/153.
- Barrido f9 (4 roles x 390/1280x720/1440, dueño además oscuro y en inglés; 15 corridas x 35 pantallas): 0 errores, 0 claves crudas, 0 desbordes, 0 textos <12 px, 0 sin foco. Filas de contraste bajo (1 a 19 por corrida, la mayor en vendedor 1440) no se compararon con la base.
- Guiones: F6 1440 y 390: 18 escrituras IDENTICAS, 0 lecturas distintas. F7: 9 escrituras idénticas a la corrida post-F10, 0 lecturas distintas. F8: 16 escrituras IDENTICAS a base y a post-F10; 1 lectura aplazada (`/admin/tenant/brand`, la pestaña Marca de Configuración se pide al abrirla). F10: 16/16 a 1440 y a 390. f11-switch: 6 interruptores sin esqueleto; el nº 5 (alerta con Guardar) no revierte con 500, como en la Parte 0.
- Lecturas aplazadas por pestañas: Setup Marca, PosConfig (Métodos, Límites, Reclamaciones), CatalogSync (Programación, Historial), AiUsage (Consumo, Llamadas).
- Capturas antes/después de las 12 pantallas con mayor caída y de cada paso de Nueva venta: panel/capturas-f11/{antes,despues,accion-1440,accion-390}.

## No verificado / dudas
- NO se cumple O3 en todas: a 1440 siguen sobre 1,6 ventanas statement, costs, security, finreport, journal, patients, salesboard, receivablesaging, storestatus, stores, possales, orders (ver tabla); a 390 sobre 3,5: statement, costs, security(sí 3,31 ok), journal, salesboard, receivablesaging, stores, reconcile. No se tocaron receivablesaging, storestatus, stores ni reconcile. Patients y PosSales subieron a 1440 (25 filas de página en vez de caja de 62vh).
- Pedidos en teléfono muestra dos paginadores (el del servidor de 20 y el de la tabla de 12): confuso; no corregido.
- Filtros de Pedidos en teléfono siguen abiertos (sin «Filtros (n)»); «Avanzar a:» se ve vacío en las filas de Pedidos a 390 (revisar).
- O2 (cifras y filtros en la primera ventana) no se midió pantalla a pantalla.
- No se hizo la comprobación de teclado/ARIA de Tabs con lector; PosNav no se pasó a ActionBar; `FramesSection` conserva maxHeight 46vh; sin cabeceras de tabla pegadas.
- Contraste: no hay comparación con la base.
- check-vercel-config no corre aquí (falta apps/vto-web/src).
- Servidores 5601, 5602 y 5420 cerrados.
