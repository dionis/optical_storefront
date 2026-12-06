# Documentación final del panel de administración (óptica)

Estado: 6-dic-2026, al cierre del programa «Panel de premio» (F1 a F9, FC y FD). Está escrita en español para quien mantiene el panel o lo opera, no para quien lo usa en el mostrador.

Dónde está el código:
- Panel (React + Vite): `/home/claude/store/apps/capri-storefront` (`src/admin/**`, `src/pages/AdminPage.jsx`, textos en `src/i18n/parts/*`).
- Servidor (Medusa, TypeScript): `/home/claude/bk/apps/backend` (`src/api/admin/**`, reglas puras en `src/lib/`).
- Banco de pruebas con API simulada: `apps/capri-storefront/harness/panel-mock/`.

## Qué leer según lo que necesites

| Si quieres… | Lee |
|---|---|
| Entender cómo está armado el panel (carga, datos, caché, roles, carpetas, i18n, arranque) | [`ARQUITECTURA.md`](ARQUITECTURA.md) |
| Saber qué tamaño de letra, color, espacio o componente usar, y qué es AA | [`SISTEMA-DE-DISENO.md`](SISTEMA-DE-DISENO.md) |
| Saber de dónde sale cada cifra de dinero y por qué cuadra | [`CONTABILIDAD.md`](CONTABILIDAD.md) |
| Ver qué hace cada pestaña, quién la ve, qué lee y qué escribe, con captura | [`PANTALLAS.md`](PANTALLAS.md) |
| Verificar, repetir capturas, correr las pruebas o publicar | [`OPERACION.md`](OPERACION.md) |
| Saber qué cambió y cuánto, lote por lote | [`CAMBIOS-2026-12.md`](CAMBIOS-2026-12.md) |
| Saber qué queda abierto, qué decide el dueño y qué no se pudo comprobar | [`PENDIENTES.md`](PENDIENTES.md) |

Documentos anteriores que siguen vigentes (por lote): `../docs-panel/{UI,SHELL,FINANZAS,CAJA,VENTA-Y-PEDIDOS,COMERCIAL,ADMINISTRACION}.md`. Los de la auditoría inicial (F1) están en `../` (`INVENTARIO`, `HALLAZGOS-UX`, `MAPA-CONTABLE`, `PLAN-DE-LOTES`, `CODIGO`, `PROGRAMA-PANEL`).

## En una página

- El panel tiene **35 pestañas** que se cargan cada una en su propio trozo de JS (`TAB_IMPORTS` en `AdminDashboard.jsx`). Lo ve cada rol según `navGroupsFor` (`AdminShell.jsx`): dueño/superadmin todo; supervisor y encargado, su trabajo y lo de sus tiendas; vendedor, solo Mi panel, Nueva venta, Cobros, Caja y Mi perfil. Ocultar una pestaña es comodidad: el servidor rechaza igual lo que no corresponde.
- **El dinero se calcula en el servidor, una sola vez**, con la cascada T18/T19/T21 (`lib/finance-waterfall.ts`). El panel solo muestra y formatea (`Money`, `Pct`, `Delta`). `GET /admin/finance/reconcile` («Cuadre») es el juez: si dos pantallas no coinciden, es un error.
- **Todo dato pasa por `useAdminQuery`** (caché con dato anterior atenuado, «Reintentar», sin ceros mientras carga). Los datos de personas (pacientes, clientes, ventas) solo viven en memoria.
- **Un solo sistema de diseño** (`src/admin/ui/*` + `tokens.css`): escala de letra 12/13/14/16/20/28 px, radios 6/10/14, claro y oscuro, foco visible, objetivos táctiles de 40 px en celular, movimiento reducido.
- **Cada archivo del panel empieza con un «Mapa del módulo»** (qué es, qué pantalla, qué rutas lee y escribe, reglas del negocio y su origen, módulos relacionados) y cada función exportada lleva su comentario. Los comentarios no cambian el código: está comprobado (ver `CAMBIOS-2026-12.md`).

## Reglas que no se rompen (resumen)

1. Ningún número, permiso ni escritura cambia sin estar pedido.
2. Cuadre al centavo entre pantallas; `reconcile` manda.
3. Sin ceros mientras carga; error con «Reintentar».
4. i18n es/en con las mismas claves (`node scripts/check-i18n.mjs` desde `/home/claude/store`).
5. Antes de entregar: build, eslint `no-undef` y TDZ, `check-i18n`, pruebas, y el recorrido de TODAS las pestañas con los cuatro roles **después** del último cambio (ver `OPERACION.md`).
