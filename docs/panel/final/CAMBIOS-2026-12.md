# Qué cambió en el panel (programa «Panel de premio», 5 a 6-dic-2026)

Resumen por fase. El detalle de cada lote está en `../docs-panel/*.md`; aquí van el resumen y las cifras de cierre (F9 y FD).

## F1 · Auditoría (solo lectura)
Inventario de las 35 pestañas, hallazgos de UX por pantalla, sistema de diseño propuesto, mapa contable (qué lleva el sistema y qué no) y plan de lotes. Documentos en `../` (`INVENTARIO`, `HALLAZGOS-UX`, `MAPA-CONTABLE`, `PLAN-DE-LOTES`, `CODIGO`).

## F2 · Cimientos
Carpeta `src/admin/ui/`: tokens (`tokens.css`), formato de dinero/porcentaje/fecha (`format.js`, `dates.js`), caché con dato anterior atenuado (`useAdminQuery` sobre `adminCache`), cifras (`Money`, `Pct`, `Delta`, `KpiCard`/`KpiRow`), estructura (`PageHeader`, `Section`, `Tabs`, `FormRow`), estados (`Badge`, `Chip`, `EmptyState`, `Skeleton`, `ErrorState`), superposiciones (`Drawer`, `Modal`, `ExportMenu`, `FilterBar`) y `DataTable` ampliado. Página de pruebas en `harness/ui.html`. Detalle: `../docs-panel/UI.md`.

## F3 · Resumen del dueño y carcasa
Una sola tienda y un solo buscador en la barra fija; periodo siempre visible; filtros del celular en un cajón; menú lateral que parte los nombres en dos líneas; resumen de bienvenida una vez al día. Ejecutivo, Estado de tienda, Panel de ventas y Cuadre migrados (5 KPIs + «Ver más»). Detalle: `../docs-panel/SHELL.md`.

## F4 · Finanzas por tienda (dinero)
Una cascada única (T18/T19/T21) en Estado de cuenta, Resultado por tienda, Rentabilidad y Ejecutivo. **Única diferencia de cifras autorizada:** la reserva para devoluciones (3 %) ahora resta: en el mes 2026-11 el margen de contribución pasa de 15,700.67 a 15,007.37 y el resultado de 6,618.06 a 5,924.76 (−693.30). Rentabilidad: «Ingreso neto» dejó de salir en $0.00. Informes nuevos: Antigüedad de cobros, Descuentos y anulaciones, Libro diario. Detalle: `../docs-panel/FINANZAS.md` y `CONTABILIDAD.md`.

## FC · Contabilidad sin decisión del dueño
Cuadre (`GET /admin/finance/reconcile`), antigüedad de cuentas por cobrar, punto de equilibrio unificado (`breakEvenCents`), fechas en la zona de la tienda (una venta de las 19:00 ya no cambia de día), depósitos de efectivo por sesión de caja, descuentos y anulaciones por vendedor, libro diario con las cuentas 4100 a 7900.

## F5 · Caja y cobros diarios
Fila-tarjeta móvil de tres niveles, totales al pie, «Cobrar» siempre visible, distinción entre 0 y sin datos. Detalle: `../docs-panel/CAJA.md`.

## F6 · Venta y pedidos
`PosSale` dividido en pasos **sin cambiar la lógica** (prueba: el guion de cuatro ventas graba las mismas peticiones antes y después). Pedidos con el filtro global; «Sin cambios disponibles» repetido: 69 → 0. Detalle: `../docs-panel/VENTA-Y-PEDIDOS.md`.

## F7 · Comercial
Productos y precios por sub-vista cargada a demanda; Promociones con vista previa del efecto; Vendedores con tarjeta compacta (≈ 40 % más baja); Referidos con `Drawer`; Punto de venta con etiquetas visibles. Prueba: guion de precios y costos con las mismas escrituras. Detalle: `../docs-panel/COMERCIAL.md`.

## F8 · Administración
Patrón común de configuración (`PageHeader`, `Section`, `FormRow`, `SaveButton`); Bitácora = Auditoría + Registro de operaciones; permisos y rutas intactos (16 escrituras idénticas byte a byte). Detalle: `../docs-panel/ADMINISTRACION.md`.

## F9 · Pulido global (este cierre)

Solo presentación y limpieza segura. Ninguna cifra, permiso ni escritura cambió.

| Qué | Cifra |
|---|---|
| Tamaños de letra llevados a la escala (12/13/14/16/20/28) | 964 declaraciones `font-size` y 113 atajos `font:`; etiquetas de las gráficas SVG a 12 px; `<small>` ya no baja de 12 px |
| Radios llevados a la escala (6/10/14) | 227 |
| Colores de texto (verde/rojo/ámbar crudos → variantes `-dark` con contraste AA) | 59 declaraciones + 5 tokens ajustados (`--adm-faint`, `--adm-amber-dark`, `--adm-chart-axis`, `--adm-green-dark`, título lateral) + colores de etapa de pedidos y etiqueta VIP |
| Movimiento reducido | Una regla global (`f9-pulido.css`); se descubrió y corrigió que en celular y tableta `html.adm-lite *` (60 ms) la anulaba: elementos con animación > 20 ms con la preferencia activada: 420 → 0 |
| Foco visible | Botones-enlace de `all: unset` y campos: 34 controles sin anillo → 0 |
| Objetivos táctiles en celular | Mínimo 40 px; casillas de 24 px; zona de toque invisible de 40 px en enlaces dentro de tablas. Dueño a 390 px: 257 → 6 incumplimientos (casillas de 24 px); supervisor, encargado y vendedor: 0 |
| Textos de menos de 12 px | Dueño a 390 px: 888 → 0 (incluido el «?» de las ayudas, ahora de 12 px en un círculo de 18). Cuatro roles, 390 y 1440 px, claro y oscuro: 0 |
| Contraste AA en oscuro y con color de tienda | Dueño, oscuro, 1440 px: 93 → 4 textos bajo AA (todos son excepciones de colores que elige el dueño); vendedor, claro: 289 → 19. Tokens nuevos `--adm-red-fill`, `--adm-accent-ink` en claro; chips y encabezados con `--adm-navy-fill`; botón primario con `--st-ink` |
| Aviso que no cabía en el celular | El aviso «La venta se registrará con 5 dato(s) pendiente(s)» (`.dlg`, compartido con la tienda) medía más que un celular de 844 px y sus botones quedaban fuera de la pantalla sin forma de desplazarse. Con el panel en pantalla (`body:has(.adm-shell)`) ahora se limita al alto visible y se desplaza por dentro; la tienda pública no cambia. Lo descubrió el guion F6 a 390 px después de subir los tamaños de letra a la escala |
| Alturas excesivas en celular | Libro diario muestra 50 filas (antes 200); Costos con «ver más» de 25 en 25; Ventas de tienda en páginas de 25 |
| Pantallas fuera del sistema | «Mi perfil»: alineada solo con CSS (campos, foco, deshabilitado, foto) |
| Estados | Pantalla de espera del acceso (`WaitCard`, `role="status"`); Caja, Punto de venta, Tiendas, Equipo, Promociones, Referidos, Mi perfil y Estado de cuenta: el aviso suelto pasó a `ErrorState` con «Reintentar»; sin pantalla en blanco ni «Cargando…» eterno |

### Lo que se borró y cómo se demostró que estaba muerto
- **CSS sin referencia: ~478 reglas y 33 listas de selectores.** Detección con clases escritas, concatenadas, plantillas `t-${x}` y sufijos tras `${}`. Una primera pasada borró clases dinámicas (`adm-team-form`, `exec-grid`, `pm-pill`, `pt-tier`); la huella de estilos calculados de todas las pestañas lo detectó, se restauró y se repitió con la detección corregida. **Prueba final:** huella de estilos antes/después, diferencias de CSS = 0 en todas las pestañas. CSS total: 976,308 → 959,442 bytes.
- **`realAnalytics.js`**: ningún archivo lo importaba (ni estático ni dinámico); sus menciones en comentarios se corrigieron.
- **204 claves de i18n** (es y en): sin referencia literal, sin prefijo dinámico posible; `check-i18n` verde (9,024 claves × 2).
- **No se borró:** `ClinicalHistoryCard.jsx` y `clinical-history.css` (nunca conectados; decisión del dueño), `TryOn.disabled.jsx`, las 1287 claves con posible construcción dinámica ni los 102 `!important`.

### Arranque (cierre eager de `AdminPage`, build de producción)
Ver la tabla en `ARQUITECTURA.md` §7: JS eager 1238 → 1239 KB crudo, 282 → 282 KB gzip; JS total 4490 → 4472 KB; CSS 976,308 → 959,442 bytes; `catalog-data` se queda en el arranque (entra por la tienda pública).

### Barrido final (después del último cambio de F9)
Build de producción final, API simulada, **las 35 pestañas** con los cuatro roles (dueño, supervisor, encargado, vendedor) a 390 y 1440 px, en claro y oscuro (y el dueño en inglés): 0 pantallas con desborde horizontal, 0 pantallas de error, 0 claves sin traducir, 0 textos de menos de 12 px, 0 controles sin anillo de foco, 0 animaciones largas con movimiento reducido. Contraste y objetivos táctiles: ver la tabla.

| Rol · ancho | Textos bajo AA (claro / oscuro) | Objetivos táctiles < 40 px (claro / oscuro) |
|---|---|---|
| Dueño · 390 | 4 / 4 | 6 / 6 |
| Dueño · 1440 | 4 / 4 | 0 / 0 |
| Supervisor · 390 y 1440 | 2 / 2 | 0 / 0 |
| Encargado · 390 y 1440 | 2 / 2 | 0 / 0 |
| Vendedor · 390 | 1 / 1 | 0 / 0 |
| Vendedor · 1440 | 19 / 11 | 0 / 0 |

(El conteo del vendedor repite el mismo texto en cada pestaña que lo lleva a su pantalla de inicio; son los textos sobre el color de su tienda. Todos los restantes son las excepciones de `PENDIENTES.md`.) Antes de F9 (dueño, 390 px): 888 textos pequeños, 85 bajo AA, 257 objetivos táctiles y 33 controles sin foco.

## F10 · Mes abierto y ticket atrasado (6-dic-2026)
- **Decisión del dueño: los meses no se congelan.** No se construyó ningún bloqueo de período; está escrito en `store-month-statement.ts` y `StoreMonthStatement.jsx`.
- **Servidor:** `late_entries` (solo lectura) en `GET /admin/store-costs/statement` y el consolidado, módulo nuevo `lib/late-entries.ts` y 17 pruebas. No cambia ningún cálculo, permiso ni cuerpo de escritura.
- **Panel:** botón «Agregar ticket atrasado» en Estado mensual, Partidas, Contabilidad por categorías (un solo mes) y Ventas de caja (mes pasado); franja de fecha fija en todos los pasos de Nueva venta; la tarjeta de fecha gana «Mes pasado», selector de 12 meses y la línea «Entra en el estado de …»; al registrar dice a qué mes entró y ofrece verlo; sección «Entradas posteriores al mes» y insignia «Mes abierto».
- **Escrituras:** los cuerpos de `POST /admin/pos/sales` salen idénticos byte a byte que antes (guiones F6/F7/F8 contra las grabaciones base); lecturas nuevas explicadas en `INFORME-F10.md`.

## FD · Documentación
- **Cabecera «Mapa del módulo»** en los 366 archivos de `src/admin/**`, `src/pages/AdminPage.jsx` e `src/i18n/parts/*`: qué es, pantalla y función, rutas que lee y escribe (sacadas del código), reglas del negocio y su origen, módulos relacionados. Las cabeceras viejas que mencionaban código ya retirado se actualizaron (`realAnalytics`, `AdminDashboard`).
- **JSDoc** en 347 funciones exportadas que no lo tenían.
- **Servidor:** bloque «Guía en español» en 18 módulos de `src/lib/*.ts`.
- **Prueba de que solo son comentarios:** se quitan los comentarios con esbuild (`minify`, sin `legalComments`) y se compara cada archivo antes/después: panel **367 de 367 idénticos**, servidor **193 de 193 idénticos** (18 con texto distinto). Build final igual en tamaño y contenido al de F9 salvo hashes de nombre y `build_id`. CRLF intacto (41 archivos con CRLF, ninguno mezclado).
- Dos tropiezos que las pruebas detectaron y se corrigieron (solo comentarios): una prueba del servidor (`web-photo-guard`) lee el texto de los módulos y falló porque una cabecera nombraba `web-photo-rule`; `check-i18n` falló porque un comentario de ejemplo se leyó como una familia dinámica vacía.
- Esta carpeta (`docs-final/`).

## F11 (6-dic-2026). Sin desplazamiento innecesario

Solo presentación: ningún cálculo, permiso ni cuerpo de escritura cambió. Nuevos: `ui/ActionBar`, `ui/usePhone`, `Section rememberAs`, `TabPanel keep`, `DataTable` compacto en teléfono. Interruptores de un clic optimistas en Tiendas, Vendedores, Referidos y Configuración del punto de venta (mismo `useOptimisticToggle`). Ver `INFORME-F11.md` en la raíz.

## F11b (6-dic-2026). Menos desplazamiento, cierre

Solo presentación. Nuevo `ui/FilterFold`; `DataTable` pagina de a 15 con selector y encabezado pegado; `PageHeader` manda el subtítulo a un «?» en teléfono; detalles plegados en Estado mensual y Reporte financiero; `pricing/FramesSection` sin cajas de 46vh. A 1440 todas las pantallas del simulador quedan en 1,57 ventanas o menos y a 390 en 3,09 o menos. Ver `INFORME-F11b.md`.

## F12 · Ejecutivo sin desplazamiento (6-dic-2026)
El Ejecutivo se ve **entero, sin barra de desplazamiento**, con todo cerrado: cabecera de una línea con el distintivo «Cuadra», «Ahora mismo» en una franja de ≤ 64 px, las doce cifras del período en rejilla compacta (sin «Ver N más») y seis tarjetas de sección en lugar de los acordeones. **Toda tarjeta se abre** en una ventana de detalle estándar (`ui/DetailModal`) con el desglose exacto de esa cifra para la misma tienda y período; la ventana abierta vive en la dirección (`?d=…`). Los cuerpos de los acordeones (pedidos y etapas, cobros y caja, vendedores, costos, tendencias, catálogo) son los de siempre, ahora leídos AL ABRIR: el Ejecutivo cerrado ya no lee la lista de vendedores. **Sin cambios** de cifras, fórmulas, permisos ni escrituras. Detalle, tablas y lo que no se verificó: `../INFORME-F12.md`.


## F13 · Toda cifra se abre (6-dic-2026)
La ventana de detalle de F12 pasa a ser común (`src/admin/detail/`): **Estado de tienda** (8 tarjetas), **Panel de ventas** (11 cifras) y **Estado de resultados** (5 cifras) abren la misma ventana que el Ejecutivo, con el desglose exacto cuando la cifra coincide con la del Ejecutivo y, si no, con la explicación de por qué no hay desglose. El Ejecutivo: «Ahora mismo» con las seis listas exactas (ruta nueva del servidor, con aviso si el servidor aún no la tiene), cifras en el orden de la cascada contable, ceros con fila Total, bienvenida sin quedar detrás de una ventana. Panel de ventas: «Ganancia bruta» de la cascada cuando el servidor la trae. Pequeño: «1 fila» (singular) en los contadores de tablas. **Sin cambios** de fórmulas, permisos ni escrituras. Detalle, tablas y pendientes: `../INFORME-F13.md`.

## F13b · Cierre del detalle y desplazamiento (6-dic-2026)
Las cifras de **Estado mensual** (8), **Caja** (6 de turno), **Cobros pendientes** (3), **Antigüedad de saldos** (5), **Costos por tienda** (5, ahora con la ventana común), **Mi panel** (3; el vendedor solo ve lo suyo), **Rentabilidad** (5), **Vendedores** (4) y **Referidos** (6) abren la ventana común, con Total = cifra o «sin desglose» con su porqué. El botón «pantalla completa» sale una sola vez. Bitácora (1,93 → 1,39 ventanas con 120 eventos), Seguridad (1,74 → 1,55 con todos los puntos fallando) y Mi panel del vendedor a 390 (5,73 → 2,12; 2,68 y 2,71 en las otras dos pestañas). A 1280×720, cinco de las ocho pantallas quedan ≤ 1,8 y tres en 1,81–1,86. Errores: «Estado de tienda», «Caja» (incluida la vista Movimientos, que se rompía si fallaba la lista de tiendas), «Estado mensual» y «Estado de cuenta» muestran error con «Reintentar» en vez de «sin tienda». Ningún número, fórmula, permiso ni escritura cambió. Detalle y tablas en `INFORME-F13b.md`.

## F16 · Servidor: una sola «aprobación pendiente» y listas para desglosar al centavo (6-dic-2026)
Solo servidor, solo lectura y aditivo (salvo la corrección 1). Sin migraciones ni escrituras nuevas. Contratos exactos: `CONTABILIDAD.md` sección 10 e `../INFORME-F16.md`.
- **Corrección:** «aprobación pendiente» = pendiente Y no vencida, en Estado de tienda, la franja «Ahora mismo» y `GET /admin/pos/discount-approvals?status=pending` (antes Estado de tienda contaba las vencidas: 1 contra 0). Cada fila de aprobaciones lleva `expired`.
- **Estado de tienda:** `pending.void_rows`, `pending.insurance_rows` e `pending.insurance_amount`; la lista y la cifra son la misma lista en memoria.
- **Ventas por pedido:** cada fila añade `tax` y `contribution`; la respuesta añade `totals` del filtro entero (Σ filas de todas las páginas = totals = insights, al centavo; se pide con `totals=1`; sin el parámetro va `null`). `GET /admin/finance/reconcile` añade el camino `sales_rows`.
- **Rentabilidad:** `GET /admin/costing/summary` añade `contribution_margin` por pedido (`null` si falta un costo) y, en `totals`, `contribution_margin`, `contribution_margin_known` y `contribution_partial`.
- **Panel de ventas:** `GET /admin/sales-analytics/summary` añade `insurance_rows` (tope 200, `insurance_rows_partial`).
- Pruebas nuevas: 3 archivos (`f16-store-status`, `f16-sales-rows`, `f16-sales-route`) y bloques añadidos en `start-map-detail` y `costing-summary-parity`.

## F15 · Detalle final: las cifras que quedaban (6-dic-2026)
Solo panel, solo lectura; ninguna escritura, permiso ni cifra nueva. **28 cifras** de siete pantallas abren ventana (Aprobaciones POS 3, Ventas de tienda 4, Depósitos de caja 3, Descuentos y anulaciones 4, Libro diario 4, Costos del Ejecutivo 6, panel del promotor 6) y **11 antes «sin desglose»** se resuelven con los campos de F16 (Comisión, Saldo por cobrar, Gastos de operación, Utilidad neta, Aprobaciones/Anulaciones/Aseguradoras de Estado de tienda, Descuentos dados, Impuesto cobrado, Deben las aseguradoras, Margen de contribución); si el servidor no manda el campo, vuelven a «sin desglose» con su porqué. Nuevo: `detail/salesRows.js` (suma en centavos, `totals=1` solo en la primera página), `FormulaBody`, `ui/useShortViewport` (reemplaza `DataTable.isShort()`), `over` para ventanas sobre un cajón. Pedidos y Rentabilidad ≤ 1,6 ventanas a 1440×900; Vendedores, Estado mensual, Panel de ventas y Estado de tienda ≤ 1,8 a 1280×720. Ver `../INFORME-F15.md` y los pendientes («Después de F15»).

## F17 · Para qué se hacen los lentes (7-dic-2026)
Con una receta **multifocal** (adición > 0 en algún ojo), en Nueva venta el cliente puede pedir lentes «solo para lejos» o «solo para cerca». La receta se guarda **siempre completa** (misma tabla, mismo historial); lo que cambia es el uso de esa venta: `rx_use` = `full` (por omisión) | `distance` | `near`.
- **Qué cambia según el uso:** `distance` y `near` ofrecen solo visión sencilla (sin bifocal ni progresivo); la «graduación a fabricar» (`working_rx`, se calcula al leer y no se guarda) es la de lejos sin adición, o, en `near`, esfera + la adición de ese ojo, sin adición ni altura de segmento. Si solo hay DP de lejos se deja y se avisa («DP de lejos: ajustar para cerca»).
- **Panel:** selector «Los lentes se hacen para…» en el paso Receta (solo con multifocal y el ajuste activo), con la graduación a fabricar en vivo; el paso Lentes rotula lo que se cotiza; al cambiar el uso con lentes ya elegidos, la línea queda sin lente y se pide elegir de nuevo (no se sustituye nada en silencio); el resumen, el detalle de la venta y la lista de pedidos (insignia «Solo cerca / Solo lejos») muestran el uso (detalle y lista: código escrito, sin probar en el simulador; ver el informe). Impresos: la ficha de laboratorio lleva el rótulo «LENTES SOLO PARA LEJOS/CERCA», la «Graduación a fabricar» primero y la receta completa después como «Referencia»; los recibos llevan el rótulo y NO cifras de receta (regla de siempre: dato de salud). En inglés: «Distance only / Near only / Power to make».
- **Ajuste de tienda:** Punto de venta · Límites: interruptor «Uso de la receta» (apagado = todo como antes de F17) y uso por defecto. Es un ajuste global del POS (`pos_setting.rx_use`), no uno por tienda física: el servidor no tiene hoy ajustes por tienda en esa tabla.
- **Servidor (aditivo):** `pos_sale.rx_use` (texto, `full` por omisión) y `pos_setting.rx_use` (json); migraciones `CreatePos12` y `CreatePos2RxUse`, con `down`. `POST /admin/pos/sales` y `/quote` aceptan `rx_use` (desconocido → 400 `invalid_rx_use`; `near` con receta sin adición → 422 `rx_use_near_needs_add`; ajuste apagado, sin receta, graduación pendiente o monofocal → se normaliza a `full`); un lente que no corresponde al uso → `design_not_for_rx_use`. `rx_use` viaja en `/admin/pos/context`, en la venta, en los documentos (`tickets[].rx_use/working_rx`), en el tablero de pedidos y en el historial del paciente; la acción de auditoría `sale.rx_use` registra el cambio.
- **No cambia:** totales, impuestos, contabilidad, la tienda en línea, el correo-recibo (`renderReceiptEmail` no se tocó).
- **Pruebas:** servidor `rx-use` (45) y `rx-use-route` (15); panel `rxUse.test.mjs` (24) y `scripts/check-rx-use-cases.mjs` (los mismos 16 casos en servidor y panel); guion `harness/panel-mock/f17-uso-receta.mjs`. Detalle y límites en `../../INFORME-F17.md`.

## F18 · Afiliados (frente: panel del dueño y tienda · 7-dic-2026)
- **Panel · Referidos / Promotores:** «Nuevo promotor» en 4 campos (nombre, email, teléfono, comisión) y «Crear y copiar enlace»; tarjeta con el enlace corto `/r/CÓDIGO`, un botón por canal (`/r/CÓDIGO/<canal>`), envío por WhatsApp (wa.me) y correo (mailto) y QR. Pestañas Promotores · Solicitudes (n) · Por afiliado · Por canal. Tarjeta «Enlace público de afiliados» (`/afiliados`) con ajustes: aceptar solicitudes, aprobar automáticamente, comisión y descuento por defecto. Aprobar (con comisión y descuento) y rechazar (con confirmación). El código solo se elige al crear. El campo «descuento al cliente» va deshabilitado con su explicación mientras el servidor lo tenga apagado.
- **Tienda:** `/r/:code/:canal?` (alias fb, ig, tt, yt, wa…), canal a `track` y a la metadata del carrito (`referral_source` y `seller_source`), aviso con el descuento solo si el servidor devuelve `discount_pct` > 0, `POST /store/affiliates/discount` como mejor esfuerzo; `/afiliados` (registro con contraseña), `/afiliados/clave` (nueva contraseña), `/promotor` (acceso con email y contraseña, recuperación, panel con clics, compras, ventas, ganado, por cobrar, por canal, filtro de fechas y enlace por canal; sin datos de clientes). Seguridad: la contraseña solo va en el cuerpo de un POST; el token solo en `sessionStorage`.
- **Degradación:** con un servidor sin F18 el panel oculta la tarjeta del enlace público y «Por canal» dice «sin desglose»; el panel de la promotora no inventa el desglose.
- **Pruebas:** `harness/panel-mock/f18-afiliados.mjs` (184 comprobaciones a 1440 y 390 px contra `routes18.mjs`) y `src/data/affiliates.test.mjs`. Detalle y límites en `INFORME-F18-frente.md`.

## F19 · Pagos automáticos a afiliadas (frente: panel del dueño y tienda · 7-dic-2026)
Contrato: `SPEC-F19-pagos-automaticos-afiliados.md` Parte S (el servidor se escribió a la vez; lo que el frente **supone** está en `INFORME-F19-frente.md`). El panel **nunca calcula ni manda el importe de un pago automático**: «Pagar ahora» manda solo `{ seller_ids, confirm: true }`, el reintento va sin cuerpo y el servidor decide cuánto. Nunca se pide ni se muestra un dato bancario (eso ocurre en Stripe).
- **Tienda · `/afiliados`:** sección «¿Cómo quieres cobrar?» (cada mes el día 1–28 · cada semana el día · cuando junte $ con el mínimo y el tope del servidor) y el texto de Stripe; envía `payout_pref`. Con F19 se oculta la opción «transferencia bancaria» (ya no se piden datos bancarios).
- **Tienda · `/promotor`:** tarjeta «Mis pagos» con la conexión a Stripe en 3 pasos (Conectar → En revisión → Lista para cobrar), disponible para cobrar, próximo pago (fecha o el motivo), preferencia editable e historial con estado; un pago que falló dice su motivo en palabras llanas y **nunca** se ve como pagado. Al volver de Stripe (`?stripe=return`) consulta el estado.
- **Panel · Referidos:** tarjeta «Pagos automáticos» (Stripe: no configurado / modo de prueba / en vivo; webhook sí o no; interruptor de respuesta inmediata, apagado y con explicación si Stripe no está configurado; días de espera, mínimo, topes y correos de aviso) y pestaña **Pagos** (Próxima corrida con a quién se paga y a quién no y por qué; «Pagar ahora» con confirmación que muestra total y afiliadas; historial con filtros; cada fila abre la ventana de detalle con las compras que cubre; «Reintentar», «Marcar pagado a mano» —con confirmación— y «Descartar»). Cada afiliada muestra su estado de Stripe y su preferencia.
- **Aviso rojo «Pagos a afiliados sin realizar (n) · $»:** en Estado de tienda (tienda en línea y «todas»), como píldora en el encabezado del Ejecutivo (no le quita altura) y como insignia del menú Referidos. Su ventana de detalle suma al centavo.
- **Estado de cuenta (solo tienda en línea):** bloque «Afiliados» (devengado, pagado en el período, pendiente al cierre, fallidos y por afiliada; cada cifra abre su detalle). Es una lectura: no cambia la cascada ni la utilidad.
- **Degradación:** con un servidor sin F19 no hay tarjeta, pestaña, aviso ni bloque y `/promotor` conserva su tarjeta antigua de pagos; con rutas a medias el panel lo dice y no ofrece lo que el servidor ignoraría.
- **Pruebas:** `harness/panel-mock/f19-pagos.mjs` (243 comprobaciones a 1440 y 390 px contra `routes19.mjs`), `src/data/affiliatePayouts.test.mjs` y `src/admin/adminPayouts.test.mjs`. Detalle y límites en `INFORME-F19-frente.md`.

## F20 · Reporte semanal automático (frente: tienda y panel · 10-dic-2026)
Contrato: `SPEC-F20-reporte-semanal.md` Parte S (el servidor lo escribe otro agente a la vez; lo que el frente **supone** está en `INFORME-F20-frente.md`). El PDF lo arma el servidor; el panel solo configura, lee el modelo JSON, descarga y envía pruebas. Guía de uso: `REPORTE-SEMANAL.md`.
- **Tienda · medición anónima (`src/data/telemetry.js`):** `track(tipo, meta)` a `POST {MEDUSA}/telemetry/collect` con `sendBeacon` (o `fetch keepalive`), sin cookies ni almacenamiento, respeta «No rastrear» (y Global Privacy Control), nunca lanza, ruta sin query (`/r/CÓDIGO` se reduce a `/r`), `ref` solo el host y solo en la primera página de la visita. Eventos: `pageview` por cambio de ruta, `product_view` (ficha de montura y de estuche), `add_to_cart` (solo cuando el carrito del servidor aceptó la línea; una «solicitud sin conexión» no cuenta), `checkout_start`, `search {has_results}` (el texto buscado nunca viaja) y `affiliate_signup_view`. No se mide en `/admin*`, `/vendedor`, `/promotor` ni `/dev`, ni en localhost salvo la bandera `window.__OER_TELEMETRY_DEV__` o `VITE_TELEMETRY_DEV=true`.
- **Panel · «Reporte semanal»** (Administración, solo dueño y administrador): interruptor de envío (apagado de serie; inmediato, patrón F10; solo se enciende con destinatarios guardados), día y hora, hasta 6 destinatarios con la marca «Copia interna», aviso si el servidor no tiene proveedor de correo; pestañas «Semana en curso» (parcial, sin variaciones) y «Semana anterior» con resumen y las cuatro plataformas, cada bloque con su cobertura y «Sin datos» + motivo cuando `available:false`; **Descargar PDF** (cliente / interno), **Enviar prueba a…** (siempre pide confirmación; un solo correo; no marca la semana como enviada), **Ver muestra** y historial de 26 semanas con descarga.
- **Replicable (principio 7):** ningún nombre de cliente en el código nuevo; el nombre de cada sitio y de cada sucursal salen del modelo (`sites[].label`, `rows[].name`), moneda y zona de `tenant`. Ver «Para replicar en otro cliente» en `REPORTE-SEMANAL.md`.
- **Degradación:** con un servidor sin F20 (404) la pantalla lo explica y no ofrece ninguna acción ni pide el modelo.
- **Pruebas:** `harness/panel-mock/f20-reporte.mjs` (164 comprobaciones a 1440 y 390 px contra `routes20.mjs`, incluida una segunda configuración de otra óptica con `MOCK_F20_TENANT=b`), `src/data/telemetry.test.mjs` (9) y `src/admin/adminWeeklyReport.test.mjs` (6). Detalle y límites en `INFORME-F20-frente.md`.

## F21 · Contabilidad a la vista (frente: panel · 14-dic-2026)
Contrato: `SPEC-F21-desglose-contable.md` Parte P; el servidor (Parte S) está en `INFORME-F21-servidor.md`. Pedido del dueño (14-dic): que cada tarjeta de «Reglas» (ventas netas, fijos, margen de contribución, punto de equilibrio, resultado) se abra en el desglose rubro a rubro, para cualquier tienda, imprimible, con los salarios a la vista, con filtro por mes o intervalo y con ayudas que usen las cifras REALES.
- **Qué estaba mal:** la tira mezclaba dos cuentas. Margen % y resultado salían de la cuenta vieja (sin reglas por %: Op2 66.7 % y −73.27) y el punto de equilibrio de la cascada (63.7 %, −199.74, 4,528.98). La diferencia es la regla «Reserva para devoluciones» 3 % = 126.47. Ahora **todo sale de la cascada** (`waterfall`); sin ella cada tarjeta dice «—», nunca la cuenta vieja.
- **Tira de Reglas:** ventas netas, ganancia bruta, fijos del mes, margen de contribución (% y $), punto de equilibrio, resultado; cada tarjeta es un botón (`aria-haspopup="dialog"`) que abre la ventana en su pestaña. Debajo, «La cuenta: ventas netas − costo de lo vendido − variables = contribución; − fijos = resultado» con las cifras reales (chip «Ajuste» si algo no cuadra) y «Los fijos se abren así: salarios + demás fijos + parte de compartidos = fijos». Selector de período (este mes, mes pasado, trimestre, año en curso, últimos 12, a medida; máx. 24 meses). Con un servidor que aún no entiende períodos queda apagado y lo dice.
- **Ventana de contabilidad (`PnlBreakdown.jsx`, UNA sola para «Reglas» y «Resultado por tienda»):** ventana estándar centrada con el fondo borroso y oscurecido; selector de tienda y de período propios; pestañas Ingreso neto · Ganancia bruta · Costos · Margen de contribución · Resultado · Punto de equilibrio · Estado completo (cascada entera + mes a mes + ventas una a una). Cada pestaña: cifra grande, «Cómo se calcula» con las cifras reales, filas rubro a rubro y la fila «Total = cifra» (`data-testid="dm-total"`). Costos explica «Cómo se relaciona con los acordeones» (configurado/cargado y lo que no está en ninguno).
- **Salarios siempre explícitos (añadido del dueño, 14-dic 19:13):** los fijos se abren en **Salarios** (sueldos y, aparte, impuestos sobre nómina) + demás fijos propios + su parte de compartidos, con subtotal que cuadra, en la línea bajo la tira y en las pestañas Costos, Resultado, Estado completo y la impresión. Sin salarios registrados en la tienda/período: aviso «No hay salarios registrados en <período>: el resultado no descuenta sueldos» con enlace al acordeón de costos fijos. Nunca se estima un salario. La ayuda del Resultado lo dice con las cifras.
- **Imprimir:** el botón imprime SOLO el documento contable (Estado completo, todas las secciones, sin pestañas ni botones): encabezado con negocio, tienda, período, «hora de <ciudad de la zona>», fecha de emisión y quien emite; Letter, márgenes sobrios, filas que no se parten, cifras tabulares, pie con «Documento contable interno» y «n / total» de página. Excel, CSV y PDF salen del menú Exportar estándar de la ventana.
- **Acordeones que suman:** cada cabecera dice **Configurado** y **Cargado en <período>** de la tienda en vista (nunca una suma de importes unitarios con la etiqueta «mensual»; «Costos por venta» dice «por venta × ventas del período»). Las pastillas por tienda ahora son lo cargado, así que suman la cabecera. «Ver en la cuenta» abre la línea en la ventana.
- **Ayudas con cifras reales:** cada indicador muestra su fórmula y debajo «Con tus cifras — <tienda>, <período>» (p. ej. Op2: «Fijos $2,885.71 ÷ (contribución $2,685.97 ÷ ventas netas $4,215.50 = 63.72 %) = $4,528.98»). Sin cifras: «Ejemplo ilustrativo». Con el servidor de hoy el % sale a un decimal y se avisa que está redondeado.
- **Degradación:** con el servidor de hoy (sin período, sin `explain`, sin ventas una a una, sin acordeones) la ventana trabaja con el mes en curso y el desglose actual y oculta lo que no llega, sin errores.
- **Arreglo ajeno encontrado:** `cost-breakdown.css` ocultaba `body > *` en TODA impresión mientras el CSS estuviera cargado; ahora solo cuando existe su propio panel (`body:has(.cb-wrap)`).
- **Pruebas:** `src/admin/accountingModel.test.mjs` (16), `harness/panel-mock/f21-contabilidad.mjs` (197 comprobaciones a 1440 y 390 px contra `routes21.mjs`, con el servidor nuevo y el viejo, impresión a PDF, teclado, es/en, salarios).

## F22 · Vector fiscal (frente: panel · 14-dic-2026)
- **Qué hay:** en el Ejecutivo, para quien ve costos (dueño), un botón **«Vector fiscal»** abre una ventana con todo el período en un solo documento: ENTRADAS (verde, `+`), impuesto de venta cobrado (rojo, `−`, no es ingreso), SALIDAS (rojo, `−`: costo de lo vendido, comisiones, cargos de cobro, reglas %, otros variables, **salarios** y demás fijos por renglón fiscal), **SALDO** (`=`, rojo si es negativo) y **POR COBRAR en la calle** (ámbar, `○`, informativo: no se resta). Además por tienda, mes a mes, puente a la presentación fiscal y comprobaciones.
- **Todo se pulsa:** cada fila, subtotal y total es un botón real (teclado: Tab/Enter/Esc, el foco vuelve a la fila) y explica con las cifras REALES que calculó el servidor (`explain.rows`); «Ver partidas» abre por encima la ventana de contabilidad de F21 en la pestaña que indica `rows_ref.tab`.
- **PDF:** «Imprimir / guardar PDF» arma un documento carta con membrete, leyenda, resumen, notas numeradas enlazadas a un anexo «Cómo se calcula cada cifra» y «Página n de N». Colores + signo + etiqueta (legible en blanco y negro). **Sin nombres de pacientes** salvo que el dueño marque «incluir detalle por persona» y el servidor los haya entregado a su rol.
- **El navegador no hace cuentas contables:** sólo presenta, ordena y verifica que las filas sumen (muestra la diferencia si no). Las comprobaciones de tipo `data` que fallan salen como aviso ámbar, no como error del sistema.
- **Servidor sin F22:** la ruta contesta 404 → la ventana lo explica y no muestra ninguna cifra. Bloque sin datos (por cobrar no disponible, salarios no registrados) → «sin datos» con su motivo.
- **Archivos:** `src/admin/FiscalVector.jsx`, `fiscalVectorModel.js`, `fiscalVectorPrint.js`, `fiscalVectorApi.js`, `fiscal-vector.css`, textos es/en en `src/i18n/parts/f22-fiscal-vector.js`; simulador `harness/panel-mock/routes22.mjs`; guion `harness/panel-mock/f22-vector-fiscal.mjs`.
