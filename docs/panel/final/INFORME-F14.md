# INFORME F14 (servidor) - 6-dic-2026

## Rutas y campos nuevos
- `GET /admin/pos/start-map/detail?kind=lab|to_deliver|overdue|street|approvals|open_tills|yesterday|today&store=<id|all>&limit=&offset=` (limit 50, max 200). Mismo control de acceso y filtro por rol/tienda que `/admin/pos/start-map`. `kind` desconocido: 400 `bad_kind`; tienda no permitida: 403 `forbidden_store`.
  Respuesta: `{kind, store, count, amount_cents, balance_cents, rows, limit, offset, partial}`. `count` y `amount_cents` son del conjunto completo e identicos a la cifra de la franja (misma funcion `nowSetsOf`/`nowFigureOf`).
  Fila de pedido: `{kind:"sale", sale_id, order_id, number, display_id, channel, store_id, store_code, store_name, sold_at, sold_date_local, stage, stage_since, days_in_stage, promised_on, days_overdue, total_cents, balance_cents, patient_name}`. Aprobaciones: id, tipo, quien pide, monto, fecha. Cajas: session id, tienda, abierta desde, por quien, efectivo esperado.
- `series[].waterfall` (insights), `compare[].gross_profit` y `contribution`, `breakdowns[dim].partition` y `.rest` (grupos > 100 filas). Las filas ya traian `waterfall`; ahora hay prueba que fija el invariante.
- `/admin/finance/reconcile`: `paths.insights_by_seller` (suma de filas por vendedor vs total).

## Cambios por archivo (backend)
- `src/lib/start-map.ts`: conjuntos unicos `nowSetsOf`, `nowFigureOf`, `startDetail`, `periodSales`, `pendingLists`; la franja se arma desde los mismos conjuntos.
- `src/api/admin/pos/start-map/detail/route.ts` (nuevo).
- `src/lib/staff-roles.ts`: lista permitida incluye `/detail`.
- `src/lib/finance-waterfall.ts`: `partsOfWaterfall`, `sumWaterfalls`.
- `src/lib/sales-insights.ts`: waterfall de serie, compare, rest, partition, `rowsWaterfall`, `seriesWaterfall`. Redondeo: mayor resto por linea (`allocate`, desempate por indice) antes de agrupar.
- `src/api/admin/finance/reconcile/route.ts`: camino extra.
- `src/lib/late-entries.ts`: solo se exporta `staffNames`.
- Tests nuevos: `tests/start-map-detail.test.ts` (22), `tests/sales-insights-waterfall.test.ts` (20).
- Fuera del repo: `/home/claude/store/F14-verificacion-pg/` (verificacion en Postgres 16 real con migraciones reales). `CONTABILIDAD.md`: seccion 9 (F14) agregada al final.

## Verificacion (tras el ultimo cambio)
- `npx tsc --noEmit -p .`: limpio.
- `npm run lint`: 0 errores, 18 warnings (igual que la base).
- `npx jest`: 2016 pruebas pasan (base 1974, +42). 133 suites ok, 3 no inician (tenant-manifest, price-matrix-v2-routes, price-list-2026; conocidas, leen el storefront).
- Postgres real: las ocho consultas corren contra el esquema real; frontera de medianoche Texas, anuladas y saldo cero verificados.

## late_entries (F10)
Revisado contra migraciones y modelos en PG real: sin fallas de SQL ni de tipos (backdate jsonb, columnas user/seller/order/sale_fact, frontera Texas, anuladas). Sin cambios de logica.

## No verificado / dudas
- El panel debe agregar `/admin/pos/start-map/detail` a MEMORY_ONLY (lleva nombres de pacientes; la regex actual no lo cubre).
- El panel puede activar `hasWf`/"Antes de reserva": filas y serie ya traen waterfall.
- `days_in_stage` es aproximado (historial de etapas, si no `created_at`).
- Convencion de `amount_cents`: to_deliver/lab usan el valor total, el por cobrar va en `balance_cents`.
- `seller` no se soporta en detail. `/admin/sellers/stats` no tiene waterfall.
- `payment_method` no es particion (`partition:false`). `rest` solo con >100 grupos.
- Ayer/hoy de la franja ahora salen de `periodSales`; aprobaciones/cajas leen filas en vez de conteos.
- No hay suite con BD real en el repo; la verificacion PG es externa. Rutas de admin de start-map se prueban con mocks de economia, no BD real.
- `staffNames` traga errores en silencio; la ruta display_name de staff_profile no se probo en BD real.
- Sin migracion necesaria. Sin commit.
