# INFORME F13 — Detalle en todo (6-dic-2026)

Especificación: `SPEC-F13-detalle-en-todo.md`. Verificación hecha sobre el build final (`vite build`, API simulada `mockf1.mjs`, reloj fijo 5-dic-2026 18:00 Texas). Sin commit. Servidor, tienda pública, `.env` y `package-lock.json` sin tocar.

## Alcance: qué se hizo y qué NO

| Parte | Estado |
|---|---|
| A1 «Ahora mismo»: seis listas exactas | HECHO, con la ruta nueva del servidor `GET /admin/pos/start-map/detail` (mensaje del coordinador). Con 404 vuelve a «sin desglose» sin error. |
| A2 cero con fila Total | HECHO |
| A3 bienvenida no queda detrás de `d=` | HECHO (`AdminDashboard.jsx`) |
| A4 orden de los KPI por cascada (y en el export) | HECHO |
| A5 selectores `.ex-kpi` muertos | HECHO (`help.css`) |
| A6 `cogs_by_type` y `commissions` en el simulador | HECHO |
| B1 registro común `detail/` + `ui/DetailModal` | HECHO |
| B2 pantallas | PARCIAL: Estado de tienda, Panel de ventas y Estado de resultados. **Faltan**: Caja, Cobros pendientes y Antigüedad, Costos por tienda, Mi panel, Rentabilidad, Vendedores, Referidos, Promociones (ver inventario). |
| B3 exactitud al centavo | HECHO en lo migrado (guarda `raw` + `exactly`; si no coincide, sin desglose) |
| B4 permisos con 4 roles | PARCIAL: probado en lo migrado con dueño, supervisor y encargado; el vendedor no tiene esas pantallas. No se pudo probar Mi panel (no migrado). |
| B5 sin más desplazamiento | HECHO: alturas idénticas a F12 a 1440 (tabla abajo) |
| C1, C2 | NO HECHO (no se tocó el desplazamiento de Bitácora, Seguridad, Mi panel en teléfono ni las ocho pantallas a 1280×720) |
| C3 Cobros pendientes a 1440 con menú abierto | YA CUMPLE (medido: la tabla cabe, «Días de atraso» y «Cobrar» a la vista, sin desplazamiento horizontal: tabla 1100/1100 px, última columna termina en x=1399 de 1440) |
| Novedades del coordinador (1)–(4) | HECHO. (5) Panel de ventas HECHO; **Vendedores no tiene rótulo «antes de reserva» en el panel** (no hay nada que cambiar; `/admin/sellers/stats` no trae `waterfall`). |

## Cambios por archivo (panel `apps/capri-storefront`)

- `src/admin/detail/registry.jsx` (movido de `exec/details.jsx`): entradas de KPI reordenadas por cascada con `raw` numérico; `NOW_BODY`; `BODY`; cabecera F13.
- `src/admin/detail/useDetailContext.jsx` (nuevo): el contexto del Ejecutivo como gancho, con `scope` opcional {from, to, storeId, label}.
- `src/admin/detail/DetailHost.jsx` (nuevo): `useDetail` → `dt.card(spec)` / `dt.render()`; comprueba `raw` contra la cifra del registro; contexto montado solo con la ventana abierta.
- `src/admin/detail/bodies/ExecBodies.jsx`, `SectionBodies.jsx` (movidos), `ScreenBodies.jsx` (nuevo: «Listos para entregar»), `NowBodies.jsx` (nuevo, reescrito con la ruta `start-map/detail`: `NowDetailBody`, paginación 50, aviso de lista parcial, 404 → sin desglose).
- `src/admin/ExecutiveHub.jsx`: usa el gancho; sin lógica propia de lecturas.
- `src/admin/StoreStatus.jsx`: 8 tarjetas por `useDetail` (hoy/semana/mes con su propio tramo; saldos, aprobaciones, listos con lista exacta; anulaciones y aseguradoras sin desglose con su porqué).
- `src/admin/SalesBoard.jsx`: 11 cifras por `useDetail` (scope = tienda y período del tablero; con filtro propio, sin desglose); `withCascade()` usa `waterfall` cuando viene en total, serie y todas las filas («Ganancia bruta» y costo de la cascada); si falta, rótulo antiguo.
- `src/admin/FinanceReport.jsx`: 5 cifras por `useDetail` (Ingresos→«net», Costo→«cost»: solo con desglose si coinciden con el Ejecutivo; Gastos, Utilidad, Impuesto: sin desglose con porqué).
- `src/admin/ui/DetailModal.jsx` (+`DetailTable`, `total` opcional, `total.inline`), `ui/index.js`, `ui/detail-modal.css` (aviso de lista parcial, paginador).
- `src/admin/AdminDashboard.jsx` (A3), `src/admin/help.css` (A5), `src/admin/adminCache.js` (`start-map/detail` en MEMORY_ONLY), `src/admin/DataTable.jsx` y `PosCash.jsx` («1 fila» con `tPlural`; antes «1 filas»).
- `src/i18n/parts/f13-detail.js` (nuevo, registrado en `parts/admin.js`), `parts/report.js` (`adm.tbl.rows.one`). check-i18n: 9191 claves × 2 idiomas.
- Rutas de importación actualizadas por el traslado: BacklogStrip, CostBreakdown, Reconcile, exec.css.
- Harness: `mockf1.mjs` (A6; `start-map/detail`; `mode.detail` ok/404/partial; `mode.cascade`; series con costo), `routes3.mjs` (las aprobaciones respetan `store`, como el servidor), `f12-ejecutivo.mjs` (parte **f** nueva: la ruta en 200/404/parcial; verdicts nuevos), `f13-detalle.mjs` (nuevo: barrido de tarjetas de una pantalla).
- Docs: `panel/docs-final/SISTEMA-DE-DISENO.md`, `PANTALLAS.md`, `CAMBIOS-2026-12.md`, `PENDIENTES.md`.

## Inventario de tarjetas de las pantallas migradas

Leyenda: EXACTO = ventana con desglose cuyo Total = cifra al centavo · SIN = sin desglose (cifra + cómo se calcula + pantalla completa, o solo el porqué) · N.A.

| Pantalla | Tarjeta | Estado | Nota |
|---|---|---|---|
| Ejecutivo | 12 KPI | EXACTO (ya F12) | 180 combinaciones, 3 de ellas «$0.00» con Total $0.00 |
| Ejecutivo | Ahora mismo ×6 | EXACTO con la ruta; SIN con 404 | + aviso sin Total si `partial` |
| Ejecutivo | Ayer / Hoy | EXACTO (F12) | |
| Estado de tienda | Hoy, Semana, Mes | EXACTO | ventana «Ventas» con el tramo de la tarjeta |
| Estado de tienda | Saldos por cobrar, Aprobaciones, Listos | EXACTO | 12 ventas · $1,502.81 en est_01 |
| Estado de tienda | Anulaciones, Aseguradoras | SIN | no hay lectura que liste/sume lo mismo |
| Panel de ventas | Ventas, N.º, Ticket, Unidades, Costo | EXACTO | sin filtros propios |
| Panel de ventas | Ganancia bruta y % | EXACTO con `waterfall`; SIN con el rótulo antiguo | |
| Panel de ventas | Descuentos, Comisión, Por cobrar, Aseguradoras | SIN | porqué en cada ventana |
| Panel de ventas | cualquiera con filtro propio | SIN | aviso «filtros propios» |
| Estado de resultados | Ingresos, Costo | EXACTO solo si = Ejecutivo | con el simulador son cifras distintas → SIN |
| Estado de resultados | Gastos, Utilidad, Impuesto | SIN | porqué |
| Estado de cuenta (`statement`) | 7 cifras | N.A. por diseño | es un documento imprimible; su propia lista de ventas es el desglose |
| Caja, Cobros pendientes, Antigüedad, Costos por tienda, Mi panel, Rentabilidad, Vendedores, Referidos, Promociones | todas | **PENDIENTE (no migradas)** | `useDetail` + registro listos |

## Verificación (build final, API simulada)

| Prueba | Resultado |
|---|---|
| vite build | ok |
| eslint no-undef | solo `DecompressionStream`, `setImmediate` (los dos de siempre) |
| check-i18n | ok 9191 × 2 |
| node --test | 153/153 |
| f12 (a) sin desplazamiento | 132/132 |
| f12 (b) cifra = total | 180 combinaciones: 177 ok + 3 «por cobrar $0.00» con Total $0.00 (verificadas aparte tras corregir el verdict del guion); 0 fallas |
| f12 (c) teclado | 4/4 · (e) recarga con `d=` 28/28 |
| f12 (f) ruta `start-map/detail` | 36/36 (6 casillas × todas/est_01 × 200 / 404 / parcial) |
| Estado de tienda | 8 tarjetas × (dueño todas, est_01, web; encargado est_01; supervisor todas): 0 fallas; Anulaciones y Aseguradoras SIN |
| Panel de ventas | dueño todas (con y sin cascada), encargado est_01 (ve ganancia y costo), supervisor Hoy (no ve ganancia, costo ni comisión) |
| f9 barrido (35 pantallas) | dueño 1440, 390, inglés, 1280×720 oscuro; encargado 1440; supervisor 1440 oscuro; vendedor 390: 0 errores, 0 claves crudas, 0 desbordes, 0 textos < 12 px |
| f11 acción visible | 21/21 · f10 ticket 16/16 · F6 1440 y 390: 63 escrituras idénticas a la grabación base, 0 errores |

Alturas (ventanas) a 1440, dueño, antes (F12) → después (F13): Estado de tienda 1,57→1,57; Panel de ventas 1,54→1,54; Estado de resultados 1,26→1,26; Estado de cuenta 1,57→1,57; Perfil 1,52→1,52; Cuadre 1,48→1,48; Antigüedad 1,46→1,46; Ejecutivo 1,00→1,00. Máximo del barrido: 1,57 (dueño), 1,62 (encargado), 3,09 a 390 (dueño), 5,02 (vendedor 390, igual que F12).

Capturas en `/home/claude/store/panel/capturas-f13/` (180 ventanas del Ejecutivo y las de esta entrega: saldos de Estado de tienda, Panel de ventas margen, «Ahora mismo» con la ruta, sin la ruta y con lista parcial). Vistas una por una: las citadas; el resto del lote del Ejecutivo se revisó por el verdict numérico, no una por una.

## No verificado / dudas

1. **Siete pantallas de B2 sin migrar** (arriba) y **C1/C2 sin hacer**: falta de tiempo; el orden de prioridad de la especificación se respetó (Estado de tienda, Panel de ventas, Estado de resultados).
2. La ruta `start-map/detail` solo se probó contra el simulador (que replica las definiciones del servidor); no contra el servidor real (aún no desplegado).
3. Paginación de más de 50 filas: código escrito, no ejercitado (las listas del simulador tienen ≤ 21 filas).
4. F7 y F8 (comparación de escrituras con dev Vite en 5420) **no se re-corrieron**: F13 no toca formularios ni escrituras; F6 y F10 sí pasan.
5. «Ganancia bruta» del Panel de ventas con `waterfall` solo vista con el simulador (cascada sintética sin impuesto); con datos reales hay que comprobar que costo y ganancia coinciden con el Estado de resultados. El período anterior sin cascada omite la variación (no mezcla definiciones).
6. En la ventana «sin desglose» el botón «Abrir en pantalla completa» aparece dos veces (aviso y pie): repetido, no incorrecto; mejora pendiente.
7. En el simulador «Aprobaciones» y «Cajas abiertas» de la web muestran cifras de todas las tiendas (comportamiento previo del simulador); la ventana coincide con la tarjeta.
8. Contraste bajo (2 elementos: `pos-step-n`, avatar de tienda) y 64 en el vendedor a 390: idénticos a F12, no corregidos.
9. Una sola ejecución de cada guion; no se repitió para medir variabilidad.
