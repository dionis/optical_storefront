# INFORME F12 — Ejecutivo en una pantalla y ventana de detalle (6-dic-2026)

Especificación: `SPEC-F12-ejecutivo-sin-scroll.md`. Verificación final hecha por el ingeniero principal sobre el build final (API simulada).

## Hecho
- `ui/DetailModal`, `ui/SectionCard`, `ui/Overlay`, `KpiCard`/`KpiRow` densos con `onOpen`; registro declarativo `src/admin/exec/details.jsx` (12 KPI, 6 secciones, 8 casillas de «Ahora mismo», cuadre); cuerpos en `exec/ExecBodies.jsx` y `exec/SectionBodies.jsx`, cargados al abrir. Ventana abierta reflejada en la URL (`d=`).
- `ExecutiveHub.jsx`: cabecera de una línea, franja «Ahora mismo» compacta, 12 KPI a la vista, secciones como tarjetas. Código y CSS de acordeones borrados.

## Verificado (build final)
- vite build; eslint no-undef (solo `DecompressionStream`, `setImmediate` de un test) y TDZ 0; check-i18n 9122 × 2; node --test 153/153.
- Sin desplazamiento: 132/132 combinaciones (5 tamaños × menú abierto/cerrado × 3 roles × todas/una tienda × es/en); teléfono 1239 px (≤ 1,6 ventanas).
- Cifra de la ventana = total del desglose: 108 combinaciones (tarjeta × Hoy/Mes/Año × 3 tiendas): 96 exactas, 9 sin desglose (muestran cifra + cómo se calcula + pantalla completa), 3 «por cobrar = $0.00» sin fila Total porque la lista está vacía.
- Recarga con `d=`: 28/28. Teclado: 4/4.
- Barrido f9: dueño 1440 y 390, vendedor 390, encargado 1440, supervisor 1440 oscuro: 35 pantallas cada uno, 0 errores, 0 claves crudas, 0 desbordes, 0 textos < 12 px.
- F10 16/16; acción principal visible 21/21.
- Ajuste final del ingeniero principal: ventana a `min(1320px, 96vw)` y el cuerpo no desborda a lo ancho (tabla de pedidos y tira de etapas se desplazan dentro de su bloque).

## No verificado / pendiente
- «Ahora mismo»: solo Ventas de ayer y de hoy traen lista exacta; En laboratorio, Por entregar, Atrasados, Dinero en la calle, Por aprobar y Cajas abiertas muestran cifra + cómo se calcula + pantalla completa.
- Costo: el simulador no trae el reparto por tipo; el desglose con datos reales no se ha visto.
- R5 no cumplido: el Ejecutivo cerrado pide las mismas 17 lecturas que antes.
- No se re-corrieron las comparaciones de escrituras F6/F7/F8 (F12 no toca formularios; F10, que recorre la venta completa, pasa).
- Si se abre un enlace con `d=` el primer día, la bienvenida queda detrás de la ventana de detalle.
- Orden de los KPI: no sigue estrictamente la cascada contable.
- Sin revisar: ventanas en inglés, oscuro y teléfono, una por una; paginación con listas largas; grano semanal/mensual de las series.
