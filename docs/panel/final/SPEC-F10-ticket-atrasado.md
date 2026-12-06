# SPEC F10 — Mes abierto y ticket atrasado (6-dic-2026)

## Lo que pidió el dueño (literal, 6-dic)
«Los meses, los cierres de mes o el reporte del mes sí tiene que poder modificarse. Porque puede que haya que agregar
algún pedido nuevo que faltó, porque en estas primeras fases hay que ir actualizando los meses anteriores según van
apareciendo los reportes. Hay veces que se pierden algunos comprobantes de venta y demás, y por eso hay que facilitar la
inserción del ticket de venta en el mes que corresponde. Sí es bueno que se maneje con la fecha de Texas.»

## Decisión contable que esto fija
- **Los meses NO se congelan.** No se construye «cierre de mes» que bloquee. Todo informe mensual se recalcula siempre.
- A cambio, el auditor necesita **rastro**: qué ventas entraron en un mes DESPUÉS de terminar ese mes, cuándo y quién.
- El día y el mes son siempre los de la tienda (America/Chicago; `ui/dates.js` en el panel, `sale-date.ts`/`localParts` en el servidor).

## Lo que YA existe (no rehacer; leerlo primero)
- Venta con fecha anterior: servidor `apps/backend/src/lib/sale-date.ts`, `pos-data.ts` (`backdateSale`, `BackdateRecord`),
  `api/admin/pos/sales/route.ts` (`sold_on {date,time,note,money_on,delivered}`), límites por rol en `pos_setting.backdate_limits` (hasta 366 días).
- Panel: `src/admin/SaleDateCard.jsx` (tarjeta en el paso Pago de Nueva venta), `PosSale.jsx`, `pos/StepPayment.jsx`,
  `PosSales.jsx` (ya distingue `backdated`), `SaleDetailPanel.jsx` (muestra el rastro).
- Estado mensual: `StoreMonthStatement.jsx`, `StoreAccounts.jsx`, `FinanceReport.jsx`; servidor `lib/store-month-statement.ts`, `store-accounts.ts`, rutas `/admin/store-costs/statement` y `/accounts`.

Es decir: la capacidad existe, pero está escondida al final de la venta y los informes del mes no ayudan a usarla ni dejan rastro. F10 la hace **fácil y auditable**. No cambia ninguna regla de dinero.

## Parte A — Panel: «Agregar ticket de este mes»
A1. En **Estado mensual de tienda** (StoreMonthStatement), **Partidas** (StoreAccounts), **Estado de resultados** (FinanceReport, cuando el período es un mes) y **Ventas de caja** (PosSales, cuando el filtro es un mes o rango pasado): acción visible en la cabecera (PageHeader actions) **«Agregar ticket atrasado»** (en: “Add a missing ticket”). Solo para roles que hoy pueden abrir Nueva venta (`pos`) y solo si hay una tienda concreta elegida (con «Todas las tiendas» el botón pide elegir tienda: usar el selector existente, no inventar otro).
A2. Al pulsar: abre **Nueva venta** con la fecha ya puesta. Fecha propuesta = último día del mes mostrado, o hoy si el mes mostrado es el actual (entonces no hay atraso y se abre normal). La persona puede cambiar el día dentro de ese mes o a cualquier otro permitido.
   - Cómo pasar la fecha: usar el mecanismo de navegación que ya tenga el panel (estado del shell / parámetro de la pestaña). No poner datos personales en la URL; una fecha `YYYY-MM-DD` y el id de tienda sí pueden ir.
   - Si el rol no puede ir tan atrás (`ctx.backdate_max_days`), el botón sigue visible pero al abrir se explica el límite con el texto existente `adm.sdt.err.tooOld`.
A3. En **Nueva venta**, cuando hay fecha atrasada (venga de A2 o la ponga la persona): una **franja fija bajo la cabecera, visible en todos los pasos**: «Ticket con fecha: sábado 14 de noviembre de 2026 (hora de Texas) · Cambiar · Quitar». «Cambiar» abre la misma `SaleDateCard` (reutilizar, no duplicar) en un `Drawer`/`Modal` del sistema (`ux-drawer`). La tarjeta del paso Pago sigue ahí y refleja el mismo estado (un solo estado `soldOn`).
A4. La tarjeta de fecha gana un atajo **«Mes pasado»** y un selector de **mes** rápido (los últimos 12 meses) que coloca el último día de ese mes; y muestra debajo, en una línea, a qué **mes contable** irá la venta: «Entra en el estado de noviembre de 2026». Si `money_on` = «hoy», segunda línea: «El cobro entra en la caja de hoy (diciembre)» — es decir, deja claro que la venta va a un mes y el cobro puede ir a otro. No cambiar los valores por defecto existentes.
A5. Tras registrar una venta atrasada: el aviso de éxito dice a qué mes entró y ofrece «Ver el estado de ese mes» (vuelve a la pantalla de origen con ese mes). Invalidar la caché (`adminCache.invalidate`) de los prefijos de finanzas/estado/partidas/ventas para que el mes se vea ya actualizado (ver cómo lo hacen hoy las escrituras; añadir los prefijos que falten).
A6. Mismo acceso desde el **detalle de una venta/pedido** no hace falta. No tocar la tienda pública.

## Parte B — Rastro: «Entradas posteriores al mes»
B1. Servidor (solo lectura, aditivo): en la respuesta de `/admin/store-costs/statement` (y en el consolidado) añadir
```
late_entries: { count, gross_cents, net_cents, items: [{ sale_id, display_id, sold_date_local, recorded_at, recorded_by_name, days_late, gross_cents, money_on, note }] }
```
   Definición: ventas del mes (por su fecha de venta en día de tienda) cuyo `backdate.recorded_at` (o equivalente real que guarde `pos_sale.backdate`) cae **después del último día de ese mes** en hora de tienda. Ventas anuladas: se listan con `voided: true` y no suman. `items` limitado a 200, ordenado por `recorded_at` desc; `count` y totales son del conjunto completo.
   - Leer primero qué guarda de verdad `pos_sale.backdate` y usar esos campos; no inventar columnas. **Sin migración** salvo que sea imprescindible (si lo fuera: solo aditiva y avisarlo en el informe).
   - Nada de datos del paciente en esta lista (solo número de ticket, fechas, importe, quién registró).
   - Pruebas jest: mes sin entradas tardías; venta atrasada dentro del mismo mes (no cuenta); venta registrada el mes siguiente (cuenta); anulada; frontera de medianoche de Texas (23:30 del último día vs 00:30 del primero, con horario de verano y de invierno); consolidado = suma de tiendas.
B2. Panel: en el Estado mensual, una `Section` compacta **«Entradas posteriores al mes»**: cerrada si `count` = 0 (una sola línea: «Este mes no ha recibido ventas después de terminar»), y si hay: «3 ventas por $412.00 se agregaron después de terminar el mes» + tabla `DataTable` (ticket, fecha de venta, registrada el, días después, importe, quién, nota) con clic en el ticket → detalle de venta existente. Exportable con el `ExportMenu` existente.
B3. En el mismo estado, junto al título del mes, un `Badge` neutro **«Mes abierto»** con ayuda: «Los meses no se cierran: si se agrega o anula una venta de este mes, estas cifras cambian. Abajo se ve qué entró después.» Nada que suene a bloqueo.
B4. El juez `/admin/finance/reconcile` no cambia. Las cifras del estado no cambian: `late_entries` es informativo (es un subconjunto de ventas ya contadas). Demostrarlo con una prueba: totales del estado idénticos con y sin el campo.

## Reglas (obligatorias)
- No cambia ningún cálculo, permiso, ni el cuerpo de las escrituras existentes: `POST /admin/pos/sales` envía exactamente lo mismo que hoy para la misma venta (el `sold_on` ya existía). Volver a correr los guiones `harness/panel-mock/f6-venta.mjs`, `f7-guion.mjs`, `f8-guion.mjs` contra las grabaciones base y entregar la comparación (escrituras idénticas; lecturas nuevas explicadas).
- Añadir al simulador (`harness/panel-mock/mockf1.mjs`) `late_entries` y un guion nuevo `f10-ticket.mjs`: desde Estado mensual de noviembre → «Agregar ticket atrasado» → venta mínima → comprobar que el `POST` lleva `sold_on.date` del mes y que al volver el estado se vuelve a pedir.
- i18n: todas las cadenas en es y en (`src/i18n/parts/*`), plurales con `tPlural`. No citar claves inexistentes ni en comentarios.
- Reutilizar `src/admin/ui/` (PageHeader, Section, Badge, DataTable, Drawer, ExportMenu, format, dates). Nada de estilos sueltos; lo nuevo, mínimo, a `f9-pulido.css` o a la hoja de la pantalla.
- Sin desplazamiento extra: la franja de A3 es de una línea; la sección B2 cerrada ocupa una línea. A 390 px todo cabe sin desborde.
- Comentarios: cabecera «Mapa del módulo» actualizada en cada archivo tocado, y la decisión contable («los meses no se congelan», dueño 6-dic-2026) escrita en `store-month-statement.ts` y `StoreMonthStatement.jsx`.
- Datos de personas siguen solo en memoria (regla `MEMORY_ONLY` de adminCache).
- Prohibido: migraciones destructivas, `purge-orders`, `seed-demo-sales`, tocar `.env`, tocar la tienda pública, commits (no hagas commit: lo reviso yo).

## Verificación antes de entregar (regla 5 del programa, DESPUÉS del último cambio)
1. `./node_modules/.bin/vite build` (en `/home/claude/store/apps/capri-storefront`).
2. eslint no-undef (`npx eslint --no-config-lookup -c /tmp/claude-0/-home-claude/033d650d-3964-59e7-bbc3-968cfcd596d8/scratchpad/eslint.undef.mjs src` → solo `DecompressionStream`; ignora los errores «Definition for rule react-hooks…») y TDZ (`…/scratchpad/eslint.tdz.mjs` → ningún `no-use-before-define`).
3. `cd /home/claude/store && node scripts/check-i18n.mjs`.
4. `node --test` en el front.
5. Servidor (`/home/claude/bk/apps/backend`): `npx tsc --noEmit -p .`, `npm run lint` (0 errores), `npx jest` (las 3 suites conocidas que no arrancan: tenant-manifest, price-matrix-v2-routes, price-list-2026).
6. Barrido Playwright con API simulada del build final: servir `dist` con `node harness/panel-mock/serve.mjs <dist> <puerto libre>` y `BASE=http://127.0.0.1:<puerto> node f9-barrido.mjs role=… w=… mode=…` para dueño 1440 y 390, encargado 1440, vendedor 390: 0 pantallas de error, 0 claves crudas, 0 desbordes, 0 textos < 12 px. **Ojo: mata antes cualquier `serve.mjs` viejo y usa un puerto nuevo.**
7. Capturas (1440 y 390) de: Estado mensual con el botón y la sección; Nueva venta con la franja; la tarjeta de fecha con el selector de mes. En `/home/claude/store/panel/capturas-f10/`.

## Entrega
Informe en `/home/claude/store/INFORME-F10.md` y en tu mensaje final: qué cambió por archivo, resultado de cada verificación con números, comparación de guiones, y una sección «No verificado / dudas» sincera. Actualiza `/home/claude/store/panel/docs-final/CONTABILIDAD.md`, `PANTALLAS.md`, `CAMBIOS-2026-12.md` y `PENDIENTES.md` (quitar «cierre de mes» de decisiones pendientes: decidido que no se congela).
