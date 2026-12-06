# Arquitectura del panel (`/admin`) — estado final, 6-dic-2026

Panel React + Vite dentro de `apps/capri-storefront` (la tienda pública y el panel se construyen juntos), que habla con el servidor Medusa de `bk/apps/backend` por rutas `/admin/*`. ≈ 55 000 líneas en `src/admin/` (158 `.jsx`, 58 `.js`, 9 `.mjs` de prueba y 66 `.css`) más 74 archivos de textos en `src/i18n/parts/`.

## 1. De la URL a la pantalla

```
/admin  →  pages/AdminPage.jsx      (login con fondo de marca, primera contraseña, monta el dashboard)
        →  admin/AdminDashboard.jsx (elige la pestaña de ?tab=&sub=, LEGACY_TABS, comprueba el rol,
                                     TAB_IMPORTS → carga la pantalla en diferido)
        →  admin/AdminShell.jsx     (menú por grupos según rol, cabecera, barra global, modo claro/oscuro)
        →  admin/AdminErrorBoundary (si una pestaña falla al pintar: aviso con «Reintentar»)
        →  <pantalla>.jsx           (una por pestaña; 35 entradas en TAB_IMPORTS)
```

- **Pestañas**: 35 en `TAB_IMPORTS` (cada una es un `import()` distinto → un trozo de JS propio). La pestaña de la URL empieza a bajar mientras se pinta el armazón. `?tab=pricing` → `products`; `?tab=audit` y `?tab=oplog` → `logbook` (`LEGACY_TABS`). Sub-vistas con `?sub=`.
- **Roles y menús** (`navGroupsFor` en `AdminShell.jsx`): el dueño y el superadmin ven los cinco grupos (Resumen, Mi trabajo, Tiendas, Comercial, Administración); el vendedor ve solo Mi panel, Nueva venta, Cobros pendientes, Antigüedad de cobros, Caja y Mi perfil; el supervisor y el encargado ven Mi trabajo + Estado de tienda, Ejecutivo, Panel de ventas, Estado de cuenta, Pedidos de tienda, Solicitudes sin conexión y Pacientes, y según el rol o un privilegio: Alertas (supervisor, las suyas), Punto de venta (encargado o `payments.manage`), Resultado por tienda y Libro diario (`costs.view`/`costs.manage`), Referidos (`referrals.manage`). **Ocultar una pestaña es comodidad**: el servidor rechaza igualmente toda ruta fuera del alcance del rol (`lib/staff-guard.ts`).
- **Resumen de bienvenida**: una vez al día por persona (`localStorage` `adm.welcome.seen`); el botón «Resumen del día» lo reabre.

## 2. Datos: de la ruta a la pantalla

| Pieza | Archivo | Qué hace |
|---|---|---|
| Cliente HTTP | `adminApi.js` | `adminGet/adminFetch/adminUpload…`; sesión en `sessionStorage` `oer_admin_session` (JWT con `exp`); un 401 limpia la sesión; los errores traen `reason` y se traducen con claves `adm.err.*`. |
| Caché SWR | `adminCache.js` | Solo GET, por ruta + consulta. Sirve el dato guardado y lo refresca en segundo plano (`stale-while-revalidate`). **Datos de personas** (`patient`, `customer`, `offline-requests`, `order-board`, ventas) van **solo en memoria** (`MEMORY_ONLY`), nunca en `sessionStorage`/`localStorage`. Toda escritura invalida por prefijo con UNA llamada `invalidate([...])`. |
| Hook de lectura | `ui/useAdminQuery.js` | `{data, status, loading, refreshing, dim, stale, error, retry, refresh}`; con dato anterior lo deja atenuado (`dim`) en vez de vaciar. `fresh: true` obliga a ir a la red (caja y cobros, regla T20). |
| Precarga | `bootQueries.js` + `adminBoot.js` | Lecturas de referencia (tiendas, vendedores, configuración; `REFERENCE_TTL` 5 min) y del Ejecutivo que se lanzan mientras carga el armazón; recuerda en `localStorage` si la persona era dueño (solo una pista de rendimiento). |
| API por módulo | `posApi.js`, `adminTeam.js`, `adminSellers.js`, `adminReferrals.js`, `adminPromotions.js`, `adminStores.js`, `adminTenant.js`, `adminCosting.js`, `offlineRequestsApi.js`… | Envoltorios de una ruta cada uno; cada escritura dice qué lecturas invalida. |
| Filtros globales | `GlobalFilterBar.jsx`, `StoreFilter.jsx` (`useStoreFilter`), `periodStore.js` (`usePeriodFilter`) | UNA tienda, UN período y UN buscador (Ctrl K) para todo el panel; cada pestaña declara en `BAR_TABS` qué piezas lleva. |
| Exportar | `exportUtils.js`, `exportXlsx.js`, `ReportDoc.jsx`, `useRegisterExport` | PDF/Excel/CSV desde la barra global; una exportación por pantalla. `ReportDoc` solo se carga al pulsar. |
| Fechas | `ui/dates.js` | Día de la tienda en su zona (America/Chicago), espejo de `board-dates.ts`. |

## 3. Textos (i18n)

- `src/i18n/adminDict.js` junta `admin-base.js` y las 74 partes de `src/i18n/parts/` (es + en, **las mismas claves**; `node scripts/check-i18n.mjs` lo comprueba: 9 024 claves en cada idioma tras la limpieza de F9). Idioma en `localStorage` `oer_lang`.
- Las claves se llaman `adm.<tema>.<cosa>`; varios módulos las **componen** en código (`t("adm.stage." + estado)`), así que una clave sin referencia literal puede estar viva. Las que quedan sin referencia literal pero con posible construcción dinámica están listadas en `PENDIENTES.md` (anexo A) y **no se borran a mano**.
- Plurales con `tPlural(t, clave, n)` → `clave.one` / `clave.other`.

## 4. Estilos

Orden de capas (de general a particular), todo con variables `--adm-*`:

1. `ui/tokens.css` — escala cerrada (tipografía, espaciado, radios, capas, movimiento).
2. `admin.css` — tokens de color (claro y oscuro), armazón, controles, tablas y pantallas históricas.
3. `ui/ui.css` (+ `ui/statement.css`) — los componentes de `ui/`.
4. `shell-f3.css`, `admin-f8.css` y las hojas de cada pantalla (`cash.css`, `patients.css`, `pricing.css`, …), importadas desde su componente.
5. `responsive.css`, `polish.css`, `screens.css` — capas de corrección históricas.
6. `f9-pulido.css` — la última: movimiento reducido, foco visible, objetivos táctiles, `<small>` y la alineación de «Mi perfil».

Modo oscuro: `.adm-shell[data-mode="dark"]` (clave `adm_color_mode` = claro/oscuro/sistema). Ver `SISTEMA-DE-DISENO.md`.

## 5. Pantallas y componentes compartidos

- Cada pantalla tiene su ficha en `PANTALLAS.md` (qué lee, qué escribe, quién la ve).
- Compartidos: `DataTable.jsx` (orden, columnas, totales, tarjeta móvil), `SaleDetailPanel.jsx` (ficha de venta, diferida con `ui/useLazySalePanel`), `CostBreakdown.jsx` (de dónde sale un costo), `OmniSearch` (buscador global), `charts.jsx` (gráficas SVG sin librerías), `HelpTip.jsx` (ayuda «?»).
- El asistente de venta vive en `admin/pos/` (un archivo por paso); la lógica y las llamadas siguen en `PosSale.jsx`.
- Matriz de precios: `admin/pricing/**` (45 archivos); es el trozo más pesado y se divide por sub-vista.

## 6. Servidor (solo lo que el panel toca)

`bk/apps/backend/src/`: rutas `api/admin/**`, reglas puras en `lib/`, modelos en `modules/`. Los módulos de dinero y sus relaciones están en `CONTABILIDAD.md` §4; cada archivo de `lib/` que importa para el panel lleva en su cabecera «Guía en español» (qué es, quién lo usa, reglas del negocio).

## 7. Carga inicial (arranque) — F9

El panel arranca con el «cierre eager» de `AdminPage` (lo que se descarga antes de pintar el armazón). Medido con `closure.mjs` sobre el build de producción de Vite:

| Medida (build de producción) | Antes de F9 | Después de F9+FD | Cambio |
|---|---|---|---|
| JS eager de `AdminPage` (crudo) | 1238 KB | 1239 KB | +1 KB (el aviso de espera `WaitCard`) |
| JS eager de `AdminPage` (gzip) | 282 KB | 282 KB | 0 |
| `catalog-data` dentro del cierre eager | sí (378 KB) | sí (378 KB) | sin cambio (ver abajo) |
| Chunks JS | 125 | 125 | 0 |
| JS total (todos los chunks) | 4490 KB | 4472 KB | -18 KB (`realAnalytics.js` y código muerto) |
| JS total en bytes | 4 597 886 | 4 579 486 | -18 400 |
| CSS total en bytes | 976 308 | 959 442 | -16 866 (-1,7 %) por reglas CSS sin referencia |
| Claves i18n | 9228 | 9024 | -204 claves sin referencia (es y en) |

Los comentarios de FD no cuestan nada: el build los elimina (el bundle de producción es idéntico salvo los hashes de nombre y el `build_id`).

Por qué `catalog-data` (378 KB) **no** se pudo sacar del arranque del panel sin tocar la tienda pública: entra por `index` (el punto de entrada común) ← `App.jsx` ← `data/catalogStore.js` ← `data/products.js`, que es la tienda pública. Los dos importadores propios del panel (`PosFrameCard.jsx`, `seed.js`) son irrelevantes porque `index` ya lo trae. Sacarlo exige separar la entrada del panel de la de la tienda (ver `PENDIENTES.md`). El i18n **no** se parte por idioma (fuera del alcance de F9).

## 8. Pruebas y utilidades

Ver `OPERACION.md`: `node --test` del panel (89 pruebas más las de `ui/`), `check-i18n`, ESLint (`no-undef`, TDZ), banco de pruebas Playwright con API simulada (`harness/panel-mock/`) y los guiones de «no cambió nada» de F6, F7 y F8.
