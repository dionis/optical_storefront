# Administración (lote F8, 6-dic-2026)

Pantallas: Configuración de la óptica (`setup`), Equipo (`team`), Sincronización (`catalogsync`), Alertas (`alerts`), Bitácora (`logbook`, antes `audit` + `oplog`), Seguridad (`security`), Consumo IA (`aiusage`) y Mi perfil (`profile`).
Capturas antes/después a 390 y 1440 px: `capturas-f8/antes` y `capturas-f8/despues`. Código: `apps/capri-storefront/src/admin/`.

## Regla de oro del lote
Solo cambió la presentación. Ninguna regla de permisos, ningún rol-ve-qué (salvo fusionar dos entradas de menú en una para los mismos roles), ninguna confirmación, ninguna llamada ni cuerpo al servidor. Prueba: `harness/panel-mock/f8-guion.mjs` graba las 16 escrituras de un guion (alta de miembro, cambio de rol, tiendas, desactivar/reactivar, cerrar sesiones, contraseña temporal, perfil de óptica, puesta en marcha, sincronización lanzar/detener/programar, regla de alerta nueva y editada, recarga de IA, perfil propio); `f8-comparar.mjs` compara antes y después: **idénticas byte a byte** (`capturas-f8/guion-despues/comparacion.txt`). Las contraseñas de prueba se registran solo como longitud y prefijo de hash.

## Patrón común de configuración
`PageHeader` (título, subtítulo, acción principal visible; secundarias en `ActionMenu` «⋯») → una `Section` por bloque → `FormRow` con etiqueta visible y ayuda corta → botón guardar por formulario con estado (`SaveButton` + `useSaveStatus`: Guardar → Guardando… → Guardado / Reintentar, región `role="status"`). El botón NO guarda por sí mismo: la pantalla llama a su misma función de siempre.
- **Configuración**: «Primeros pasos» con insignia por paso (En orden / Falta / Sin comprobar) y un solo «Guardar perfil» (contacto, redes y recogida son UNA escritura `POST /admin/tenant`; partirla cambiaría el cuerpo). Marca (BrandEditor) intacta.
- **Seguridad**: solo lectura salvo la «Zona de peligro» (informe previo, frase exacta `BORRAR PEDIDOS`, mismo POST). Nunca se muestra un secreto: el servidor solo dice pasa/no pasa.
- **Consumo IA**: solo la cabecera pasa a `PageHeader` (acción «Anotar recarga» visible). Formularios y borrados sin tocar.
- **Mi perfil**: solo la cabecera. `StaffProfile.jsx` (contraseña, foto, dirección) NO se tocó: no se pudo garantizar sin riesgo.

## Equipo y roles
Lista en `DataTable` (tarjetas en móvil; tocar la fila abre la ficha), rol y estado con `Badge`. «Añadir persona» y «Editar» abren un `Drawer` (`ux-drawer`): alta, o ficha (rol, tiendas/ficha de vendedor, perfil) con acciones secundarias en `ActionMenu` (desactivar/reactivar, contraseña temporal, hacer dueño, cerrar sesiones, eliminar). Conservan su confirmación exacta: eliminar, desactivar, cerrar sesiones. El cambio de rol se guarda al elegir (como antes, sin confirmación). Reglas intactas: `canEditRole`, `canRemove`, `canMakeOwner`, `grantable` (solo el dueño da superadmin). Las contraseñas temporales siguen siendo campos de texto (diseño previo: el dueño se la entrega a la persona); no se precargan ni se registran.

### Qué rol ve qué pantalla de Administración (de `navGroupsFor`, medido en el panel con los cuatro roles)
| Pantalla | Dueño / superadmin | Supervisor | Encargado | Vendedor |
|---|---|---|---|---|
| Configuración de la óptica | sí | no | no | no |
| Equipo | sí | no | no | no |
| Sincronización del catálogo | sí | no | no | no |
| Alertas | sí | sí (solo las suyas) | no | no |
| Bitácora (Cambios + Operaciones) | sí | no | no | no |
| Seguridad | sí | no | no | no |
| Consumo IA | sí | no | no | no |
| Mi perfil | desde la cabecera | sí | sí | sí |

Ocultar es comodidad: el servidor decide (`/admin/audit` y `/admin/operation-log` solo dueño y superadmin). Antes: Auditoría y Registro de operaciones eran dos entradas (mismos roles); ahora una, «Bitácora». Tablas completas: `capturas-f8/menu-antes.json` y `menu-despues.json` (el menú de supervisor, encargado y vendedor no cambió).

## Bitácora
Una pantalla con dos pestañas (`?sub=`): **Cambios** (antes Auditoría: `DataTable`, buscador, filtros por persona, tipo y fecha además del período global, detalle antes/después en `Drawer`) y **Operaciones** (antes Registro de operaciones, sin cambios internos: orden/búsqueda en servidor, exportación). `?tab=audit` → `logbook&sub=changes`; `?tab=oplog` → `logbook&sub=ops` (`LEGACY_TABS`). Solo lectura.

## Sincronización del catálogo
Estado claro (última corrida, próxima, servicio), progreso con porcentaje, historial en `DataTable`, «Guardar programación» con estado. Estados del servidor: `queued, running, succeeded, partial, failed, canceled` (migración CreateCatalogSync1); cualquier otro (p. ej. `done`) se lee con `syncStatusLabel` (alias o frase legible), nunca la clave cruda. Motivos (`error_reason`) y fases con respaldo legible. Estado de tienda: `adm.ss.att.*` ya cubre los 7 avisos del servidor; un aviso nuevo se lee como frase.

## Alertas
Lista priorizada (activas primero, luego severidad alta · media · baja con `Badge`; la severidad solo ordena y pinta, ver `adminF8.js`), acción «Nueva regla» siempre visible, crear/editar en `Drawer`.

## Rutas (lectura / escritura)
Lectura: `GET /admin/tenant/setup`, `/admin/tenant`, `/admin/tenant/brand`, `/admin/security-status`, `/admin/maintenance/purge-orders` (informe), `/admin/team`, `/admin/team/me`, `/admin/establishments`, `/admin/sellers`, `/admin/catalog-sync`, `/admin/catalog-sync/runs/:id`, `/admin/sales-alerts/rules`, `/admin/sales-alerts/deliveries`, `/admin/audit?action=&store=`, `/admin/operation-log`, `/admin/ai-usage`.
Escritura: `POST /admin/team`, `/admin/team/:id/role|stores|status|password`, `DELETE /admin/team/:id` y `/admin/team/:id/sessions`, `POST /admin/team/me/profile`, `POST /admin/tenant`, `POST /admin/maintenance/purge-orders`, `POST /admin/catalog-sync/runs`, `…/runs/:id/cancel`, `…/settings`, `POST /admin/sales-alerts/rules[/:id]`, `POST /admin/ai-usage/entries|alerts` y sus borrados. La Bitácora y Seguridad (salvo la zona de peligro) no escriben.

## Archivos nuevos
`admin/adminF8.js` (+test), `admin/Logbook.jsx`, `admin/admin-f8.css`, `admin/ui/SaveButton.jsx`, `i18n/parts/admin-f8.js`.
