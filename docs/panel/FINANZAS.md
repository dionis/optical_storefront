# Finanzas por tienda (lote F4)

Una sola cuenta, escrita siempre igual, en todas las pantallas de dinero por tienda.

## La cascada canónica
Venta bruta → impuesto → **Ingreso neto** → **Costo de lo vendido** → **Ganancia bruta** → gastos variables (Comisión de vendedores, Comisión del cobro, Reserva para devoluciones, Gastos variables manuales) → **Margen de contribución** → **Gastos fijos del mes** → **Resultado del mes**.
Los nombres viven en `src/i18n/parts/finance-f4.js` (`adm.wf.*`); el modelo puro en `src/admin/ui/waterfallModel.js`; los componentes en `ui/Waterfall.jsx` y `ui/StatementTable.jsx` (subtotal con una raya, total con raya doble, negativos entre paréntesis, cifras tabulares). Las cifras salen del `waterfall` del servidor tal cual: la pantalla no calcula dinero.

## Pantallas migradas
| Pantalla | Qué cambió |
|---|---|
| Resultado por tienda (`storecosts`) | Cascada con `Waterfall` por tienda y total, tarjetas de 5, banda «Cuadra», el costo abre `CostBreakdown`. |
| Rentabilidad (`costs`) | Usa la tienda y el período de la barra global (se quitaron los chips 30d/90d/Año/Todo propios), cascada del período y por pedido, banda «Cuadra». |
| Estado mensual (`statement`) | Mismas cifras; tabla con `StatementTable`, nombres canónicos, un solo formato de % y banda «Cuadra». |
| Panel de ventas / Vendedores | Plurales («1 venta») y un solo formato de %. La ganancia se nombra «Antes de reserva» (ver pendientes). |
| `finreport` | Solo plural y % (es una matriz por categoría, no una cascada). |

## Antes / después (mismo mundo simulado, mismas peticiones)
Resultado por tienda, mes 2026-11, todas las tiendas:
| Línea | Antes | Después |
|---|---|---|
| Ingreso neto | 23,110.00 | 23,110.00 |
| Costo de lo vendido | 6,080.20 | 6,080.20 |
| Comisión del cobro / de vendedores | 556.94 / 772.19 | 556.94 / 772.19 |
| Reserva para devoluciones | no se restaba | 693.30 |
| Margen de contribución | 15,700.67 | **15,007.37** |
| Gastos fijos (propios 8,989.67 + compartidos 92.94) | 9,082.61 | 9,082.61 |
| Resultado del mes | 6,618.06 | **5,924.76** |
| Punto de equilibrio | 13,369.00 | 13,369.00 |

La única diferencia autorizada es la reserva (y los variables manuales): 15,700.67 − 693.30 = 15,007.37 y 6,618.06 − 693.30 = 5,924.76. Op1 y Op2 cambian igual (−388.68 y −304.62).
Rentabilidad (todo el período, 142 pedidos): Venta bruta 41,282.00 y Costo 10,618.40 iguales; «Ganancia bruta» 28,458.74 → 30,663.60 (antes era neto − costo − comisiones, ahora la de la cascada); «Ingreso neto» salía $0.00 por leer un campo viejo y ahora es 41,282.00.
Estado mensual, Panel de ventas, Vendedores y Tiendas: ninguna cifra cambió (comparado por cifra en pantalla).

## Informes nuevos (solo lectura, exportables a PDF · Excel · CSV desde la barra)
- **Antigüedad de cobros** (`receivablesaging`, `GET /admin/finance/receivables-aging`): saldos abiertos por tramo (0–30, 31–60, 61–90, +90), por tienda, por paciente y, aparte, por aseguradora. Su total es el «Por cobrar» de Cobros pendientes y de «Dinero en la calle»; con período también el del Ejecutivo. Ejemplo: 2,420.17 = 1,524.24 + 895.93 + 0.00 + 0.00; aseguradoras 534.08 aparte.
- **Descuentos y anulaciones** (`discountsvoids`, `GET /admin/finance/discounts-voids`, solo dueño): por vendedor, tienda y mes, con el % medio ponderado y el simple. Ejemplo: 10 ventas con descuento = 100.00 (3.0 % ponderado, 3.2 % simple); 6 anuladas = 1,860.00; 4 eliminadas = 1,380.00.
- **Libro diario** (`journal`, `GET /admin/store-costs/journal`): una línea por venta y cuenta y por costo y mes, en partida simple. Haber − Debe = resultado y se compara con el Estado mensual. Ejemplo: Haber 27,500.00 − Debe 14,488.74 = 13,011.26, igual al estado.

## Cómo se verificó
vite build, eslint `no-undef` (solo `DecompressionStream`), `check-i18n`, `node --test` (89 pruebas del panel + 5 del mock F4), servidor `tsc` y `lint` limpios y `jest` completo (1934 pruebas; 3 suites que ya no arrancaban por una ruta de `lensPricing.js`). Capturas a 390 y 1440 en `panel/capturas-f4/antes` y `despues`.

## Pendiente
- El desglose `/admin/store-costs/breakdown` (PnlBreakdown) sigue explicando el modelo viejo: sus pestañas Resultado y Margen no se abren desde Resultado por tienda.
- Objetivo de ganancia y brecha de Rentabilidad siguen el reparto por %, no la cascada.
- Panel de ventas y Vendedores: las series y filas de `insights` no traen `waterfall`; se nombran «Antes de reserva» hasta que el servidor las mande.
- `finreport` no es una cascada: falta su migración a PageHeader/KpiRow.
- La pestaña Tiendas no tiene bloque de resultado en dinero.
