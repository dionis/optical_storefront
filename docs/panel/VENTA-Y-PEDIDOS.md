# Venta y pedidos (lote F6)

Pantallas: `pos` (Nueva venta), `orders` (Pedidos), `storeorders` (Pedidos de tienda), `offreq` (Solicitudes sin conexión), `patients` (Pacientes). Repo del panel: `apps/capri-storefront`. El servidor no se tocó en este lote.

Ya construido y usado aquí: sistema `src/admin/ui` (PageHeader, Section, Drawer, FormRow, ErrorState, Skeleton…), `DataTable` con tarjeta móvil y fila de totales, filtro global de tienda y período (`useStoreFilter`, `usePeriodFilter`, `GlobalFilterBar`), exportación en la barra global (`useRegisterExport`), ficha de venta en diferido (`useLazySalePanel`) y `CostBreakdown`.

## 1. Nueva venta (`pos`) — la lógica NO cambió

`PosSale.jsx` (antes 1 498 líneas, ahora 759) conserva TAL CUAL el estado, los efectos, las validaciones (`stepIssues`), la cotización (`quote`), la creación de la venta (`confirmSale`) y el reinicio. Solo se movió lo que se pinta (y las constantes puras) a `src/admin/pos/`, cada archivo con su cabecera:

| Archivo | Qué contiene |
|---|---|
| `posSaleRules.js` | pasos, valores iniciales, límites de la montura a mano, reparto sugerido de pagos, comprobaciones de la receta (puro, sin React) |
| `useKeyboardInset.js`, `OpticalChange.jsx`, `LensPicker.jsx` | ayudas de la pantalla (teclado móvil, cambio óptico, selector de lentes) |
| `PosHead.jsx`, `PosStepper.jsx`, `PosNav.jsx` | cabecera, indicador de pasos y botones Atrás / Siguiente (mismo orden y atajos) |
| `StepCustomer.jsx`, `StepFrame.jsx`, `StepRx.jsx`, `StepLenses.jsx`, `StepPrice.jsx`, `StepPayment.jsx`, `StepDone.jsx` | el cuerpo de cada paso |

Orden de los pasos: Paciente → Montura → Receta → Lentes → Precio y descuento → Pago → Hecho.

### Llamadas de cada paso (todas con el mismo cuerpo que antes)

1. Al abrir: `GET /admin/pos/context` (tiendas, cajas, formas de pago, permisos), `GET /admin/pos/lens-matrix` (lista de lentes de la tienda; si da 404 se usa la lista incluida).
2. Paciente: `GET /admin/pos/customers?q=` (buscador y aviso de duplicado por teléfono / correo), `GET /admin/pos/customers/:id` (ficha del elegido: última receta y resumen de compras).
3. Montura: `GET /admin/pos/products?store=&q=` (catálogo). Tres caminos: de catálogo, propia del paciente (`own_frame`), de la tienda fuera de catálogo (`store_frame`, con precio y costo).
4. Receta y lentes: sin llamadas propias; cada cambio vuelve a cotizar.
5. Precio y descuento: `POST /admin/pos/quote` (el servidor es la única verdad de los importes; con descuento mayor al permitido responde `needs_approval`) y, si hace falta, `POST /admin/pos/discount-approvals` (+ `GET` para ver la decisión).
6. Pago: se reparte entre formas de pago (efectivo, tarjeta, seguro…); `POST /admin/pos/sales` crea la venta con `idempotency_key`, líneas, recetas, pagos y descuento.
7. Hecho: número de venta, bandeja y recibo; «Nueva venta» reinicia todo.

### Prueba de que no cambió (diff de peticiones)

`harness/panel-mock/f6-venta.mjs` ejecuta cuatro ventas seguidas con la API simulada y anota método, URL con consulta y cuerpo de CADA petición (la clave de idempotencia se normaliza): A catálogo + receta + antirreflejo + descuento + pago parcial efectivo y tarjeta; B montura propia del paciente; C montura de tienda fuera de catálogo con costo; D venta con seguro y graduación pendiente. Se grabó con el código original (dos veces, idénticas) y de nuevo con el código nuevo, a 1 440 y a 390 px: **88 peticiones en cada pasada, `diff` vacío en los dos anchos.**

## 2. Pedidos (`orders`) — `OrdersTab.jsx`

Antes vivía dentro de `AdminDashboard.jsx`; ahora es su archivo, cargado en diferido. Misma API: `GET /admin/order-board`, `POST` etapa, guía y nota, ficha de costo.

- **Filtros**: tienda y período vienen de la barra global (se quitaron «Desde / Hasta» y los chips 7/30/90 días propios, que contradecían a la barra). Se conservan etapa, estado, tipo (con / sin receta), vendedor y la búsqueda de la lista, ahora con etiqueta visible (`FormRow`). Un enlace a un pedido (`?order=`) o `preset: "all"` (desde Vendedores y Costos) pide SIN fechas, como antes; un aviso lo dice y un botón vuelve al período de la barra.
- **Tabla**: `DataTable` con fila de totales («Total de esta página · N pedidos»; solo si todos van en la misma moneda) y tarjeta móvil: pedido y total arriba; origen, fecha, paciente, entrega, etapa y «Avanzar a» debajo.
- **«Avanzar a»** solo aparece si el pedido tiene a dónde avanzar (antes «Sin cambios disponibles» salía en cada fila: 69 veces con el mock de F6). «En camino» sigue pidiendo la guía.
- **Detalle**: `Drawer` (ya no se despliega dentro de la tabla). Artículos con receta, costo del pedido con los nombres de la cascada (Venta bruta, Ingreso neto, Costo de lo vendido, Ganancia bruta; el costo abre `CostBreakdown`), línea de tiempo, entrega o recogida, cambio de etapa, guía y nota. «Ver ficha de venta» baja `SaleDetailPanel` (diferido) solo al pulsar.
- **Línea de tiempo legible**: la regla genérica `.ord-detail-grid li` pisaba el relleno y el punto tapaba la primera letra («En camino», «Preparado»). Ahora cada etapa y su fecha caben y se parten en dos líneas si no hay ancho.
- **Exportar**: PDF y CSV pasan a la barra global (`useRegisterExport`): la página que se ve, con las mismas columnas del CSV de antes. La paginación sigue en el servidor (20 por página).

## 3. Pedidos de tienda (`storeorders`) — `StoreOrders.jsx`

Para el dueño la pestaña es el Ejecutivo; la lista (`StoreOrdersTable`) es la misma que usa el acordeón «Pedidos y etapas». Cambia solo la tabla: `DataTable` (ordena, elige columnas, fila de totales con las mismas cifras de `salesTotals`, tarjeta móvil de 3 niveles: número y precio, etapa, fecha, paciente, vendedor y saldo). El costo y la ganancia siguen ocultos para quien el servidor no se los manda; la cifra de costo abre `CostBreakdown`. Etapas, «Avanzar» (con confirmación), atrasados y la ficha de venta no cambiaron. Estados de carga y error con `Skeleton` / `ErrorState` («Reintentar»).

## 4. Solicitudes sin conexión (`offreq`) — `OfflineRequests.jsx`

Lo que los clientes dejaron cuando la tienda estaba sin conexión; NO están cobradas. Estados: nueva → contactada → convertida / descartada, con vuelta atrás; nunca se borra. Misma API (`offlineRequestsApi.js`: listar, leer, `POST …/status`). Ahora: `PageHeader`, pestañas de estado con contadores, `DataTable` con tarjeta móvil (cliente y total arriba; fecha, teléfono y estado debajo), y el detalle + los botones de cambio de estado en un `Drawer` (nota, correo, receta plegada solo si el servidor la devolvió). Carga, error con «Reintentar» y paginación igual que antes.

## 5. Pacientes (`patients`) — `Patients.jsx`

Lista con buscador (nombre, teléfono o correo), orden y chips de categoría (VIP, recurrente, nuevo, inactivo, examen vencido) en `DataTable` con tarjeta móvil (paciente y total arriba; compras, última compra y categoría debajo); la ficha (`PatientFile`: datos, compras, graduación, próximo examen) abre en un `Drawer`. **Datos de salud**: la receta se muestra solo donde ya se mostraba y con el mismo permiso (decide el servidor; cada apertura sigue en Auditoría como `patient.view`; no se exporta ni se imprime). **Privacidad en el navegador**: nada de pacientes en `sessionStorage` ni `localStorage`; `adminCache.js` (`MEMORY_ONLY`) deja en memoria `patient`, `customer`, `offline-requests`, `order-board` y las ventas. Comprobado: tras abrir una ficha, ninguna clave de almacenamiento contiene un paciente (solo el directorio de tiendas).

## 6. Arreglo de paso: cajón (`Drawer`) fuera de pantalla en el móvil

`ui/Overlay.jsx` ponía la clase `drawer` al fondo y al panel. La tienda tiene su propia clase global `.drawer` (menú móvil, `position: fixed` + `translateX(-100%)` bajo 900 px), y en el móvil el cajón salía a la izquierda, invisible. Ahora la clase es `ux-drawer` (y `ui.css` se ajustó). Afectaba también a los cajones de depósitos de caja y aprobaciones (F5) a menos de 900 px.

## Capturas y cifras

`panel/capturas-f6/antes` (build original) y `panel/capturas-f6/despues`, a 390 y 1440 px: `orders`, `storeorders`, `offreq`, `patients`, el detalle en cajón de los tres y cada paso del guion de venta (`antes/pos`, `despues/pos`).

Cifras con el mismo mock (período 1-nov → 5-dic), antes → después: Pedidos 102 filas y $29 660.00 → igual; entregados 69, en camino 4, preparados 8, en laboratorio 14 → igual; texto «Sin cambios disponibles» 69 → 0. Con el mismo mock, `Ventas` del Ejecutivo $29 660.00 coincide con la suma de Pedidos.

## Límites conocidos

- El mock de F1–F5 no tenía la forma real de `/admin/order-board` (detalle), de `/admin/patients` ni de `/admin/offline-requests`; en F6 se añadieron esas rutas a `harness/panel-mock/routes7.mjs`. Los costos del pedido salen en $0.00 porque el mock no simula la ficha de costo del pedido.
- Los totales de Pedidos son los de la página (20) porque la paginación es del servidor; el CSV y el PDF exportan también esa página.
- `storeorders` para el dueño se ve como Ejecutivo; la lista en sí se probó dentro del Ejecutivo y con el rol que administra una tienda.
