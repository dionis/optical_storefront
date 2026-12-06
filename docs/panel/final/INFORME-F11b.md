# INFORME F11b. Menos desplazamiento (cierre)

Solo presentación: ningún cálculo, permiso ni cuerpo de escritura cambió. Sin commit. Compilación en `scratchpad/dist-f11b`.

## Cambios por archivo
- `DataTable.jsx`: 15 filas de serie, selector 15/25/50/100 (recordado), `pageSize={0}` sin paginar, encabezado pegado con detector `fits`.
- `ui/FilterFold.jsx` (nuevo), `ui/PageHeader.jsx` (subtítulo a «?» en teléfono), `f9-pulido.css`, `i18n/parts/f11b-scroll.js` (nuevo).
- `OrdersTab.jsx`, `orders-f6.css`: un paginador, filtros plegados, sin «Avanzar a:» vacío.
- `Patients.jsx`, `PosSales.jsx`, `Security.jsx`, `PosCash.jsx`, `StoreMonthStatement.jsx`, `Costs.jsx`, `Journal.jsx`, `ReceivablesAging.jsx`, `SalesBoard.jsx`, `FinanceReport.jsx`, `Stores.jsx`, `WebShowcaseCard.jsx`, `PriceImport.jsx`, `Reconcile.jsx` y CSS asociados: resúmenes plegados, listas de 2 líneas, dos columnas.
- `StoreCosts.jsx`: Liquidación y Comisiones en `Section` plegada con cuenta; «Costos registrados» con `cards` y niveles.
- `AlertRules.jsx`: el error al guardar usa `useToastRetry` (misma escritura, «Reintentar»).
- `pricing/FramesSection.jsx`: se quitó `maxHeight="46vh"` (2 tablas).
- Cabeceras «Mapa del módulo» actualizadas en los archivos tocados.
- Harness: `mockf1.mjs` (Pedidos pagina con limit/offset; por eso el «antes» de Pedidos no es comparable con el informe F11), `f11-primera-ventana.mjs`, `f11-tabs-teclado.mjs`, `f11b-*.mjs`, `f11-switch.mjs` (cuenta botones Reintentar en el guardado fallido).

## Altura de página en ventanas (antes = fin de F11, después = final; dueño, simulador, misma espera 1300 ms)

| Pantalla | 1440 antes | 1440 después | 1280 antes | 1280 después | 390 antes | 390 después |
|---|---|---|---|---|---|---|
| exec | 1.32 | 1.27 | 1.67 | 1.61 | 2.82 | 2.53 |
| reconcile | 1.52 | 1.48 | 1.92 | 1.88 | 4.62 | 1.14 |
| receivablesaging | 1.78 | 1.46 | 2.22 | 1.81 | 6.94 | 3.09 |
| discountsvoids | 1.00 | 1.00 | 1.18 | 1.16 | 2.99 | 2.90 |
| journal | 1.95 | 1.32 | 2.44 | 1.65 | 5.24 | 2.07 |
| storestatus | 1.73 | 1.57 | 2.15 | 1.93 | 3.18 | 2.66 |
| salesboard | 1.79 | 1.54 | 2.23 | 1.91 | 4.50 | 2.66 |
| pos | 1.00 | 1.00 | 1.00 | 1.00 | 1.20 | 1.20 |
| possales | 1.65 | 1.26 | 2.07 | 1.57 | 2.05 | 2.01 |
| cash | 1.24 | 1.00 | 1.54 | 1.16 | 2.40 | 1.76 |
| mysales | 1.00 | 1.00 | 1.00 | 1.00 | 1.32 | 1.32 |
| pendingbalances | 1.10 | 1.09 | 1.38 | 1.37 | 2.71 | 2.70 |
| approvals | 1.03 | 1.01 | 1.31 | 1.29 | 1.45 | 1.40 |
| stores | 1.67 | 1.00 | 2.17 | 1.18 | 3.64 | 1.83 |
| storecosts | 1.21 | 1.04 | 1.52 | 1.31 | 3.00 | 1.84 |
| finreport | 1.95 | 1.26 | 2.43 | 1.57 | 3.12 | 1.96 |
| statement | 2.83 | 1.57 | 3.53 | 1.97 | 5.06 | 2.61 |
| posconfig | 1.00 | 1.00 | 1.00 | 1.00 | 1.14 | 1.11 |
| orders | 1.65 | 1.40 | 2.13 | 1.82 | 2.40 | 2.89 |
| offreq | 1.00 | 1.00 | 1.00 | 1.00 | 1.00 | 1.00 |
| patients | 1.84 | 1.30 | 2.29 | 1.62 | 2.09 | 2.00 |
| products | 1.00 | 1.00 | 1.00 | 1.00 | 1.00 | 1.00 |
| costs | 2.42 | 1.57 | 3.08 | 2.00 | 6.68 | 2.53 |
| promotions | 1.00 | 1.00 | 1.00 | 1.00 | 1.47 | 1.30 |
| sellers | 1.07 | 1.07 | 1.38 | 1.38 | 2.54 | 2.54 |
| referrals | 1.00 | 1.00 | 1.38 | 1.38 | 3.00 | 3.00 |
| setup | 1.13 | 1.13 | 1.42 | 1.41 | 1.92 | 1.83 |
| team | 1.00 | 1.00 | 1.12 | 1.11 | 1.63 | 1.62 |
| catalogsync | 1.36 | 1.33 | 1.69 | 1.66 | 2.22 | 2.06 |
| alerts | 1.13 | 1.08 | 1.41 | 1.35 | 1.91 | 1.75 |
| logbook | 1.00 | 1.00 | 1.00 | 1.00 | 1.12 | 1.09 |
| security | 2.07 | 1.19 | 2.61 | 1.51 | 3.31 | 2.69 |
| aiusage | 1.16 | 1.16 | 1.52 | 1.52 | 2.31 | 2.21 |
| storeorders | 1.32 | 1.27 | 1.67 | 1.58 | 2.82 | 2.53 |
| profile | 1.52 | 1.52 | 2.03 | 2.03 | 3.07 | 3.05 |

Objetivo O3: 1440 <= 1,6 y 390 <= 3,5. Cumplido en las 35 pantallas del simulador (máximos: 1440 statement/storestatus/costs 1,57; 390 receivablesaging 3,09). Excepción de sentido contrario: Pedidos a 390 sube de 2,40 a 2,89 porque el simulador ahora devuelve 20 filas de servidor en vez de todas (sigue bajo 3,5).

## Primera ventana (O2), `f11-primera-ventana.mjs`
11 informes (exec, storestatus, salesboard, reconcile, statement, storecosts, finreport, receivablesaging, discountsvoids, cash, pendingbalances): filtros y cifras clave completos dentro de la primera ventana, 11/11 a 1440x900 y 11/11 a 1280x720 (filtros hasta y=89, o 286 en Estado mensual; cifras hasta y=601 como máximo). No hubo nada que corregir.

## Acción visible (`f11-accion-visible.mjs`)
21/21 a 1440x900, 1280x720 y 390x844. `PosNav` cumple, no se tocó.

## Verificaciones (compilación final)
- vite build OK. eslint no-undef: solo `DecompressionStream` y `setImmediate`. TDZ: 0. check-i18n: 9093 claves x 2 idiomas OK. node --test: 153/153.
- Barrido f9: 16 corridas (4 roles x 390/1280/1440, dueño oscuro y en inglés a 1440 y 390) x 35 pantallas = 560: 0 errores, 0 claves crudas, 0 desbordes, 0 textos < 12 px, 0 sin foco, 0 pantallas de error.
- F6 1440 y 390: 18 escrituras IDÉNTICAS a la base, 0 lecturas distintas. F7: 9 escrituras idénticas a la base y a F11; lecturas iguales a F11 (27) y distintas a la base pre-F11 (carga diferida de F11). F8: 16 escrituras idénticas a base y a F11; 1 lectura aplazada (`/admin/tenant/brand`) como en F11. F10: 16/16 a 1440 y a 390.
- f11-switch: 6 interruptores sin esqueleto; con 500 vuelven los 5 interruptores. El nº 5 (alerta con Guardar) no revierte (es un formulario) y ahora su aviso de error trae «Reintentar» (1 botón) y el cajón sigue abierto.
- Tabs (`f11-tabs-teclado.mjs`): logbook, posconfig, setup, aiusage, catalogsync: role tablist/tab/tabpanel, 1 seleccionada, tabindex 0 solo en la activa, flechas, Inicio y Fin correctos; 0 fallas.
- Encabezado de tabla pegado: en Pacientes, tras desplazarse, el `th` queda fijo en y=94 (bajo la barra).
- Capturas antes/después de 15 pantallas a 1440 y 390: `panel/capturas-f11b/{antes,despues}`.

## No verificado / dudas
- Todo se midió con el simulador (102 ventas). Con datos reales (cifras en vivo del dueño) hay que repetir; las tablas con DataTable pagan de a 15, las hechas a mano se plegaron, pero no se probó con listas largas porque el simulador no escala filas.
- `FramesSection`: su vista (Reglas y comisiones) revienta en el simulador, también en la compilación anterior (falta `commissions`), así que el cambio solo se verificó por compilación. El encabezado de tiendas con «Costo de montura» vive en `PriceMatrix` (`.pm-scroll`, caja interior de F7, no tocada) y el simulador devuelve 0 artículos, así que tampoco se pudo comprobar visualmente.
- «Avanzar a:» vacío en Pedidos a 390: estaba en la compilación de antes (fin de F11); no se corrió la compilación pre-F11, probablemente ya existía por la etiqueta `data-label` de las tarjetas.
- A 1280x720 (no es objetivo) quedan sobre 1,6: statement 1,97, costs 2,00, profile 2,03, storestatus 1,93, salesboard 1,91, reconcile 1,88, receivablesaging 1,81, orders 1,82, journal 1,65, patients 1,62.
- Perfil sigue en 1,52 a 1440 (sin cambios). Contraste no comparado con la base.
- Servidores 5701, 5702 y 5420 cerrados.
