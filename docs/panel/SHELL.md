# Carcasa del panel (F3 «Resumen del dueño»)

Código: `apps/capri-storefront/src/admin/` — `AdminShell.jsx`, `GlobalFilterBar.jsx`, `shell-f3.css`, `WelcomeBriefing.jsx`, `AdminDashboard.jsx`. Textos: `i18n/parts/shell.js` (mismas claves en es y en).

## Filtros globales
- **Una sola tienda y un solo buscador** para todo el panel, en la barra fija `.adm-bar` (`GlobalFilterBar`). Cada pestaña declara en `BAR_TABS` qué piezas lleva (`store`, `period`, `export`). La píldora de tienda del encabezado solo sale en pestañas sin selector en la barra.
- El **buscador de precios** vive solo en «Productos y precios» y «Costos» (`FIND_TABS` en `AdminDashboard.jsx`); en el resto no se pinta.
- **Periodo siempre visible.** A ≤ 1280 px, si el selector no cabe, se compacta a un desplegable (`useFits`: un `ResizeObserver` mide el desbordamiento y recuerda el ancho al que se compactó para no parpadear). Nunca se recorta ni se desplaza.
- **Teléfono (≤ 768 px):** a lo sumo 2 filas antes del contenido: la fila del menú/título y una barra con el buscador y el botón **«Filtros»** (resume tienda y periodo). El botón abre un `Drawer` con `<FilterBar scope=[store,period]>` y el menú de exportar.
- Tienda y periodo se leen con `useStoreFilter(me)` y `usePeriodFilter()`. «Todas» = sin filtro; la tienda online es `web`. Las pantallas que consultan datos usan `useAdminQuery` con esos valores en la URL.
- Cada pantalla registra su exportación con `useRegisterExport(menuHandlers({...}))` (una por pantalla; `useRegisterExport(null)` no registra nada, p. ej. «Estado de tienda» con varias tiendas).

## Menú lateral
- Grupos claros (Resumen, Mi trabajo, Tiendas, Comercial, Administración); los nombres **se parten en dos líneas, no se truncan**; el elemento activo lleva barra de color, fondo y `aria-current`.
- Plegado: solo iconos, con marca de activo y aleta (flyout) con el nombre al pasar/enfocar. Todo navegable con teclado.
- «Cuadre» (FC-1) solo aparece en el grupo del dueño y superadmin.

## Resumen de bienvenida (una vez al día)
- `WelcomeBriefing.jsx`: `briefingShown(who)` / `markBriefingShown(who)` guardan en `localStorage` (`adm.welcome.seen` = `{usuario: "AAAA-MM-DD"}` local) con `try/catch`; sin almacenamiento el saludo sale, sin romper nada.
- `AdminDashboard` lo abre solo si no se vio hoy; al abrirlo lo marca. El botón **«Resumen del día»** del pie del menú lo reabre cuando se quiera (no en demo).

## Pantallas migradas en F3
Ejecutivo (`ExecutiveHub`), Estado de tienda (`StoreStatus`), Panel de ventas (`SalesBoard`) y Cuadre (`Reconcile`): `PageHeader` + `KpiRow` (5 y «Ver más») + `Section` + `useAdminQuery`, importes con `Money`/`Pct`/`Delta`. Sin ceros mientras carga; dato anterior atenuado; errores con «Reintentar».
- Ejecutivo: cascada **Ventas → Costo → Ganancia bruta → Margen**; «Ingreso neto» y «Margen de contribución» van en «Ver más». «Resultado» necesita costos fijos mensuales y no sale en esta ruta (está en Resultado por tienda y Estado mensual).
- Estado de tienda obedece al filtro global: una tienda → una pantalla; «Todas» → una sección por tienda física.
- Cuadre: llama a `GET /admin/finance/reconcile`; la franja «Cuadra ✔ / No cuadra ✖ (ver)» del Ejecutivo reutiliza la misma lectura. Solo dueño y superadmin.
- Punto de equilibrio (FC-3): una sola función, `breakEvenCents` (`store-costs.ts`), usada por la cascada, Resultado por tienda y Estado mensual.

## Cómo probar
`node --test src/admin/ui/*.test.mjs src/admin/*.test.mjs`; capturas: `harness/panel-mock` (`node serve.mjs dist 5311` y `node shots.mjs w=1440,390 t=… role=… recon=ok|bad|fail|forbidden`).
