# SPEC F14 — Servidor: listas exactas de «Ahora mismo» y cascada por fila (6-dic-2026)

Árbol: `/home/claude/bk/apps/backend` (Medusa v2, TypeScript; raíz git `/home/claude/bk`). Solo servidor: NO toques el panel (`/home/claude/store/...`), donde trabaja otro agente.

## Contexto
El panel abre, al hacer clic en cualquier tarjeta, una «ventana de detalle» cuya regla contable es: **el Total del desglose coincide al centavo con la cifra de la tarjeta**; si no se puede, no se muestra desglose. Hoy faltan datos del servidor para cumplirla en dos sitios. Lee primero `/home/claude/store/panel/docs-final/CONTABILIDAD.md`, `/home/claude/store/SPEC-F12-ejecutivo-sin-scroll.md` (R4) y el código que se cita abajo.

## 1. Listas exactas de la franja «Ahora mismo» (solo lectura, aditivo)
La franja del Ejecutivo muestra ocho casillas: En laboratorio, Por entregar, Atrasados, Dinero en la calle, Por aprobar, Cajas abiertas, Ventas de ayer, Ventas de hoy. Localiza la ruta y la librería que hoy calculan esas cifras (búscalo: `backlog`, `start-map`, `now`, `strip`; el panel la pide al cargar el Ejecutivo; mira `/home/claude/store/apps/capri-storefront/src/admin/` solo para ver qué ruta llama).
- Añade a ESA MISMA librería una función que devuelva, para una casilla, **las filas exactas que la componen**, calculadas con **el mismo predicado y la misma consulta** que la cifra (refactoriza para que cifra y lista salgan de una sola función: la cifra = `rows.length` o la suma de `rows`; no dos consultas que puedan divergir).
- Ruta nueva `GET /admin/<la-misma-base>/detail?kind=<lab|to_deliver|overdue|street|approvals|open_tills|yesterday|today>&store=<id|all>&limit=&offset=` con el mismo control de acceso y el mismo filtro de tiendas por rol que la ruta de las cifras. Respuesta: `{ kind, store, count, amount_cents, rows: [...], limit, offset }` donde `count`/`amount_cents` son del conjunto completo e idénticos a la cifra de la casilla. Filas mínimas por tipo (sin datos clínicos ni receta): pedidos → `sale_id`/`order_id`, número de ticket, tienda, fecha (ISO) y día de tienda, etapa, días en la etapa, total, saldo, nombre del paciente (dato personal: el panel lo guarda solo en memoria); saldos → igual + `balance_cents`, días de atraso; aprobaciones → id, tipo, quién pide, importe, fecha; cajas → id de sesión, tienda, abierta desde, por quién, efectivo esperado.
- Pruebas jest: para cada `kind`, `count` y `amount_cents` de `/detail` = la cifra de la ruta de la franja con los mismos datos (prueba de igualdad, incluida frontera de medianoche de Texas para ayer/hoy, ventas anuladas, saldo cero, tienda sin datos, rol encargado limitado a su tienda).

## 2. Cascada por fila en los informes de ventas (aditivo)
Hoy las filas de `lib/sales-insights.ts` (por vendedor, por día, por marca… las que alimentan Panel de ventas y Vendedores) no traen la cascada canónica, y el panel rotula su ganancia «Antes de reserva». Añade a cada fila un objeto `waterfall` calculado con **`lib/finance-waterfall.ts`** (la única cascada: Venta bruta − impuesto = Ingreso neto − Costo de lo vendido = Ganancia bruta − Gastos variables de venta = Margen de contribución), con las mismas reglas por tienda (interruptores `store_cost_toggle`, costo por venta, `frame_cost:all`) que usa el resto. Los gastos fijos NO se reparten por fila.
- Invariante con prueba: la suma de `waterfall` de las filas de una dimensión = la cascada total del período (al centavo, repartiendo redondeos de forma determinista y documentada), y esa cascada total = la de `/admin/finance/reconcile`.
- No cambies ni quites ningún campo existente (el panel desplegado los usa); solo añade.
- Amplía `/admin/finance/reconcile` para que compare también «suma de filas por vendedor» contra el total (un camino más en `paths`, aditivo).

## 3. `late_entries` (F10) — endurecer
`lib/late-entries.ts` no se ha probado contra una base real. Revisa el SQL contra los modelos y migraciones (`modules/pos/models/sale.ts`, `modules/sales-analytics/models/sale-fact.ts`, tablas `order`, `user`, `seller`): nombres de columnas, tipos (json vs jsonb en `backdate`), esquemas. Si encuentras un fallo, corrígelo con prueba. Si la base de pruebas del repo permite una prueba de integración real (mira cómo lo hacen otras suites), añádela; si no, dilo.

## Reglas (obligatorias)
- Solo lectura y aditivo: ninguna migración (si creyeras imprescindible una, NO la hagas: descríbela en el informe), ninguna escritura nueva, ningún cambio de cálculo existente, ningún campo eliminado o renombrado. Nada de `purge-orders`, `seed-demo-sales`, `TRUNCATE`/`DROP`.
- Fechas y días en hora de la tienda (America/Chicago) con las utilidades existentes (`localParts`, `sale-date.ts`).
- Comentarios: «Guía en español» en la cabecera de cada módulo nuevo o tocado, y JSDoc en lo exportado.
- Verificación (después del último cambio): `npx tsc --noEmit -p .` limpio; `npm run lint` con 0 errores; `npx jest` completo (≈ 2–3 min; las 3 suites conocidas que no arrancan aquí: tenant-manifest, price-matrix-v2-routes, price-list-2026). Di cuántas pruebas había (1974) y cuántas hay.
- No hagas commit. No toques `.env`, `service-account.json` ni `backend/data/`.

## Entrega
`/home/claude/store/INFORME-F14.md` y mensaje final: rutas y campos nuevos con un ejemplo de respuesta de cada uno (para que el panel los consuma), cambios por archivo, resultados numéricos de la verificación, y «No verificado / dudas» sincera. Añade a `/home/claude/store/panel/docs-final/CONTABILIDAD.md` un apartado «F14» con las definiciones exactas de cada casilla de «Ahora mismo» (qué cuenta y qué no).
