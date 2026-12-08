# Informe F10 — Mes abierto y ticket atrasado (6-dic-2026)

Decisión del dueño aplicada: **los meses no se congelan**. No se construyó ningún bloqueo. `late_entries` es de solo lectura e informativo. No se tocó ningún cálculo de dinero, permiso ni cuerpo de escritura. Sin commits; sin servidores de prueba de mi parte al terminar.

## Cambios por archivo

### Servidor (`/home/claude/bk/apps/backend`)
- `src/lib/late-entries.ts` (nuevo): `lateEntriesOf` (regla pura), `emptyLateEntries`, `lateCandidatesQuery`, `loadLateEntries`. Regla: es «posterior» la venta cuyo día de registro (hora de la tienda) cae en un mes posterior al de su fecha. Anuladas: se listan con `voided:true`, no suman (`voided_count` aparte). `days_late` desde el último día del mes. Máximo 200 filas. Cifras de `sale_fact` (activas) con respaldo en el total de la venta.
- `src/lib/store-month-statement.ts`: decisión contable en la cabecera, línea F10 en la Guía, campo opcional `late_entries` y su carga; si la lectura falla devuelve `null` y el resto del estado sale igual.
- `src/api/admin/store-costs/statement/route.ts`: solo comentario.
- `tests/late-entries.test.ts` (nuevo): 17 pruebas.

### Panel (`/home/claude/store/apps/capri-storefront/src`)
- Nuevos: `admin/lateTicket.js` (+ `lateTicket.test.mjs`, 13 pruebas), `admin/lateTicketAccess.js`, `admin/AddLateTicketButton.jsx`, `admin/LateEntriesSection.jsx`, `admin/pos/PosDateStrip.jsx`, `i18n/parts/late-ticket.js` (es + en).
- Editados: `admin/SaleDateCard.jsx` («Mes pasado», selector de 12 meses, líneas «Entra en el estado de …» y «El cobro entra en la caja de hoy»), `admin/pos/PosStepper.jsx` (prop `strip`), `admin/PosSale.jsx` (fecha desde la navegación, una sola `soldOn`, franja, `viewMonth`), `admin/pos/StepDone.jsx` («Entró en el estado de …» + «Ver el estado de ese mes»), `admin/StoreMonthStatement.jsx`, `admin/FinanceReport.jsx`, `admin/PosSales.jsx`, `admin/AdminDashboard.jsx`, `admin/posApi.js` (SALE_READS), `admin/adminCache.js` (`MEMORY_ONLY`), `admin/sale-date.css`, `admin/store-month-statement.css`, `i18n/parts/admin.js` (registro).
- Simulador: `harness/panel-mock/mockf1.mjs` (`late_entries` en el estado; cada POST de venta de un mes pasado suma una entrada) y `harness/panel-mock/f10-ticket.mjs` (nuevo).
- Documentación: `panel/docs-final/CONTABILIDAD.md`, `PANTALLAS.md`, `CAMBIOS-2026-12.md`, `PENDIENTES.md` (el «Cierre de período» sale de las decisiones pendientes y queda como decidido: no se cierra).

## Verificación (build final, hecha DESPUÉS del último cambio)
| Prueba | Resultado |
|---|---|
| `vite build` a `scratchpad/dist-f10` | OK (11.93 s) |
| `check-i18n` | ok, 9075 claves x 2 idiomas |
| eslint no-undef (`src/admin`, `src/i18n`) | 2 avisos, ninguno en archivos de F10: `DecompressionStream` (exportXlsx, ya aceptado) y `setImmediate` en `ui/useOptimisticToggle.test.mjs` (archivo del otro agente) |
| TDZ (use-before-define) | 0 |
| `node --test` panel completo | 153/153 (incluye 13 de `lateTicket`) |
| Servidor `tsc --noEmit` | 0 errores |
| Servidor `npm run lint` | 0 errores, 18 avisos (ya existían) |
| Servidor `jest` completo | 131 suites pasan, 3 no arrancan (conocidas, p. ej. `price-list-2026` lee `../capri-storefront/...`); 1974/1974 pruebas pasan |
| Servidor `jest late-entries` | 17/17 |
| `f10-ticket.mjs` 1440 y 390 | 16/16 y 16/16 |
| Barrido F9, dueño 1440 | 35 pestañas, 0 desbordes, 0 pantallas de error, 0 claves; bajo AA 4; táctiles <40: 0 |
| Barrido F9, dueño 390 | 35 pestañas, 0 fallos duros; bajo AA 4; táctiles <40: 6 |
| Barrido F9, encargado 1440 | 35 pestañas, 0 fallos duros; bajo AA 2 |
| Barrido F9, vendedor 390 | 35 pestañas, 0 fallos duros; bajo AA 1 |

Los conteos del barrido coinciden con los del cierre de F9 (4/4/2/1 bajo AA; 6 táctiles del dueño en 390).

`f10-ticket.mjs` comprueba: botón y insignia «Mes abierto»; sección con resumen; con «Consolidado» avisa y no abre la venta; franja con el 30 de noviembre «hora de Texas», Cambiar y Quitar; la tarjeta con «Entra en el estado de noviembre de 2026» y 12 meses; la franja en el último paso; el `POST /admin/pos/sales` lleva `sold_on.date = 2026-11-30` y es uno solo; «Entró en el estado de noviembre…» con «Ver el estado de ese mes»; al volver el estado se pide de nuevo (2 → 3 lecturas) y la sección muestra $545.00 (la venta nueva incluida); 0 errores de página.

## Comparación de los guiones contra las grabaciones base (`scratchpad/f9/base`)
| Guion | Escrituras | Lecturas |
|---|---|---|
| F6 1440 | 18 antes / 18 después, **idénticas byte a byte** | 0 distintas de 16 |
| F6 390 | 18 / 18, **idénticas** | 0 distintas de 16 |
| F7 | 9 / 9, **idénticas** | 17 antes / 27 después en 5 rutas de precios y reglas (`/admin/finance/rules`, `/admin/pricing/matrix?section=frames`) |
| F8 (`ui=despues`) | 16 / 16, **idénticas** | 66 / 66, mismo conjunto |
| F10 (nuevo) | 1 POST de venta, con `sold_on.date` del mes | el estado se vuelve a pedir tras registrar |

Las lecturas nuevas de F7 vienen de la pantalla de precios (`PricingPanel`, `pricing/*`, `Toggle`), que el otro agente está cambiando en paralelo. Mi cambio solo amplía `SALE_READS` (invalidación tras escribir una venta) y `pricing/*` no importa `posApi`; con todo, no pude probarlo aislando mi código porque el árbol compartido tiene sus cambios. Las escrituras de F7 salen idénticas.

## Capturas (`/home/claude/store/panel/capturas-f10/`, 1440 y 390)
`1-estado`, `2-venta-franja`, `3-tarjeta-fecha`, `4-pago`, `5-hecha`, `6-estado-despues`. En `2-venta-franja-390` queda a la vista el aviso de «elige una tienda» que mi guion provoca a propósito al pulsar el botón con «Consolidado»; no es un fallo de la pantalla.

## Dónde se tomó la opción más conservadora
1. **Ventas de caja no tiene filtro de período propio**: el botón sale cuando el período global es de un mes pasado y aviso en pantalla de que la lista no se filtra por él.
2. **`MEMORY_ONLY` incluye ahora `store-costs/statement`** (la nota es texto libre de una persona; así no se guarda en el almacenamiento del navegador).
3. **`late_entries: null` si falla la lectura**, sin tumbar el estado mensual.
4. **Anuladas**: se muestran marcadas y no suman; añadí `voided_count`.
5. **`days_late`** desde el último día del mes de la venta.
6. **Cifras** de `sale_fact` (activas), con respaldo en `pos_sale.total_cents`.
7. **`late` viaja en la navegación interna**, no en la URL (recargar la pantalla de Nueva venta pierde la fecha).
8. **`SALE_READS` ampliada** para que, tras registrar, se vuelvan a pedir el estado mensual, partidas, libro y finanzas.
9. **Botón con rango o año**: usa el último mes del tramo.
10. Sin tienda concreta (Consolidado) el botón avisa en lugar de abrir la venta.

## No verificado / dudas
- **`loadLateEntries` no se probó contra una base de datos real**: solo con un `pg` simulado y el SQL generado por knex (`toSQL`). Hace falta verlo con datos de Medusa/Postgres.
- **`node scripts/check-vercel-config.mjs` no corre**: falla porque falta `apps/vto-web/src` en este entorno (no tiene que ver con F10).
- **Las 3 suites de jest que no arrancan** ya no arrancaban antes (rutas hacia `capri-storefront` fuera de este árbol).
- **F7: lecturas de más** en precios/reglas, atribuidas al trabajo paralelo en `PricingPanel`, no demostrado (ver arriba).
- **No se probó en navegador real ni con la API real**: todo el recorrido usa la API simulada. La sección «Entradas posteriores» se vio por texto en el resumen; no revisé su tabla desplegada en capturas.
- **Barrido de oscuro y de inglés**: solo claro y español, y solo los cuatro roles/anchos pedidos.
- **Procesos ajenos**: al empezar con `pkill -f serve.mjs` pude haber cerrado un servidor estático del otro agente; al terminar cerré el Vite de 5420 (arrancado desde la carpeta del panel a las 08:48, lo di por mío). Si el otro agente lo necesitaba, hay que volver a lanzarlo. No toqué los de 5461/5462.

## Para la memoria (lo que aprendí y de dónde)
- Decisión contable del dueño (6-dic-2026, en el encargo y en la especificación F10): los meses no se congelan; un ticket atrasado entra en el mes de su fecha.
- `scripts/check-i18n.mjs` y `check-vercel-config.mjs` están en `/home/claude/store/scripts`, no en la carpeta del panel; el segundo necesita `apps/vto-web` (falta aquí). Visto al ejecutarlos.
- El eslint utilizable está en `/home/claude/bk/node_modules/.bin/eslint`, con `--no-config-lookup --no-inline-config -c <config>`. Visto al ejecutarlo.
- Los guiones F7/F8 del simulador necesitan el Vite del panel en 5420 (`AYUDA`); F6/F7/F8 y barrido se comparan con `scratchpad/f9/base/*.json`.
