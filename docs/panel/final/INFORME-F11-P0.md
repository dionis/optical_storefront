# INFORME F11 · Parte 0 — interruptores sin espera y «Costo de la montura» donde se busca

Fecha: 6-dic-2026. Alcance: solo la PARTE 0 de `SPEC-F11-sin-desplazamiento.md`. Solo presentación y momento de la relectura: ningún cálculo, permiso ni servidor cambia; el cuerpo y el orden de cada escritura son idénticos a hoy. Sin commit.

## 1. Inventario de interruptores (qué se volvió inmediato y qué no)

| Interruptor | Dónde | Estado | Nota |
|---|---|---|---|
| Ojo «exponer/ocultar» por tienda | Monturas/Estuches (`PriceMatrix`) | Inmediato (ya parchaba local; ahora sin bloqueo `busy`, cola por clave, error con «Reintentar») | |
| Casilla por tienda de una celda de lente/tratamiento | Lentes/Tratamientos | Inmediato (ya parchaba; ahora sin bloqueo) | |
| Casilla por tienda de una familia (diseño / grupo de tratamientos) | Lentes/Tratamientos | Pasó de «espera POST + relectura» a inmediato | Una relectura silenciosa al quedar todo guardado |
| Marca por tienda | Monturas/Estuches | Pasó a inmediato | Un modelo con regla propia manda sobre la marca: el servidor corrige en la relectura silenciosa |
| «TODAS» (interruptor general de la marca) | Monturas/Estuches | Pasó a inmediato; apagar sigue pidiendo confirmación | Al apagar, la marca baja al bloque «apagadas» (orden existente) |
| Activar/desactivar una celda de lente | Lentes | Inmediato (sin bloqueo) | |
| «Activo» y «Se cobra» de una regla por venta | Reglas → Costos por venta (`CostsSection`) | Pasó de «espera POST + `loadFin`» a inmediato; vuelve atrás con «Reintentar» | Cifras derivadas atenuadas mientras se relee |
| «Activo» y «se cobra en cada venta» de una partida de costo | Reglas → acordeones (`CostRow`) | Ya se movía al instante (autoguardado propio); ahora, si falla, el interruptor vuelve atrás y ofrece «Reintentar» | Lo ESCRITO en otras casillas sigue sin pisarse (diseño de 13-nov). Hay 2 POST por clic **ya en el base** (autoguardado inmediato + el de 1,2 s, dentro del retardo de 1,5 s); no lo toqué |
| «Costo de la montura» (nuevo sitio) | Cabecera de Monturas + tarjeta de Reglas | Nuevo, inmediato | Ver 0.B |
| Persona del equipo: Desactivar/Reactivar | `Team.jsx` (menú «⋯» + confirmación) | Inmediato tras confirmar; error vuelve + «Reintentar» | No es un interruptor de verdad: es una acción de menú |
| Promoción activa/inactiva | `Promotions.jsx` | Inmediato; la lista del servidor (con el estado calculado) la sustituye al llegar | Quité el bloqueo global `busy` de ese botón |
| Alerta «Activa» | `AlertRules.jsx` | **No es click-para-guardar**: es una casilla del cajón y se guarda con «Guardar regla». La casilla ya cambia al instante (estado local). Lo único lento era la lista, que se tapaba con esqueleto tras guardar: ahora se relee en silencio | Un error deja el cajón abierto con lo escrito (no se revierte nada) |
| Método de pago activo, casillas de tienda | `PosConfig.jsx` | **No convertido** | Fuera del tiempo; queda pendiente |
| Tienda activa/inactiva (con confirmación) | `Stores.jsx` | **No convertido** | Pendiente |
| Vendedor / Referido activar-desactivar (menú) | `Sellers.jsx`, `Referrals.jsx` | **No convertido** | Pendiente |
| Interruptor de recargo de laboratorio | `LabSurcharges.jsx` | No aplica: local, se guarda con botón | |
| Interruptor de `Costs.jsx` (`adm-switch`) | `Costs.jsx` | No aplica: local, se guarda con «Guardar» (marca `dirty`) | |
| Horario de tienda | `StoreHoursEditor.jsx` | No aplica: local, se guarda con botón | |
| Casillas de formularios de alta (Team, Setup, CatalogSync) | varios | No aplica: campos de formulario | |

Archivos de la otra agente (`PosSale.jsx`, `pos/*`, `SaleDateCard.jsx`, `StoreMonthStatement.jsx`, `StoreAccounts.jsx`, `FinanceReport.jsx`, `PosSales.jsx`): no los toqué. No encontré en ellos ningún interruptor que guarde con un clic que yo pudiera haber convertido, pero tampoco los audité a fondo: **pendiente de confirmar**.

## 2. Cambios por archivo (todo en `apps/capri-storefront/`)

Nuevos:
- `src/admin/ui/useOptimisticToggle.js` (+ `.test.mjs`, 8 pruebas): `createToggleQueue` (sin React; un carril por clave, una escritura en vuelo por clave, gana el último estado, no envía si el estado deseado ya es el del servidor, `onIdle` una vez al quedar todo quieto, contador `writes()` para descartar relecturas viejas), hooks `useToggleQueue` y `useOptimisticToggle`.
- `src/admin/ui/Toggle.jsx` + `toggle.css`: el interruptor único (sustituye a `.fin-tog`); estado «guardando» sutil (atenuado y pulso, `aria-busy`, nada `disabled`).
- `src/admin/ui/toastRetry.jsx`: `useToastRetry()`, aviso de error con «Reintentar» hecho con el `toast` existente (no toqué `Feedback.jsx`).
- `src/admin/pricing/frameCost.js`: `useFrameCost` (una lectura de `GET /admin/finance/rules?store=` por tienda, en paralelo, con caché, sembrada de `peek`), `useFramesWithoutSales` (la matriz de Monturas con caché, para el aviso en Reglas).
- `src/admin/pricing/FrameCostSwitch.jsx`, `frame-cost.css`: interruptor de cabecera, avisos de incoherencia y `FrameCostCard`.
- `src/admin/pricing/matrix/model.test.mjs` (7 pruebas).
- `src/i18n/parts/f11-switch.js`: 20 claves `adm.f11.*` es/en (ediciones puntuales; solo añadí el import en `parts/admin.js`).
- `harness/panel-mock/f11-switch.mjs`, `f11-capturas.mjs`.

Modificados:
- `pricing/PriceMatrix.jsx`: los 6 manejadores pasan por `useToggleQueue`; se quitaron los bloqueos `disabled={busy===…}` de esos controles; relectura silenciosa única (`reloadAfter`) solo para los que antes releían (marca, familia, TODAS) y descartada si hubo un clic durante la lectura; marca sin modelos con `ruleOv` local; cabecera con `FrameCostSwitch`, franja de avisos, `--pm-h1` dinámico (66 px con el interruptor, 104 px con aviso).
- `pricing/matrix/model.js`: `groupExposure`, `setGroupExposure`, `storesWithoutFrames` (puras).
- `pricing/price-matrix.css`: estado «guardando» de `.pm-sw` y `.pm-eye`.
- `pricing/CostsSection.jsx`: `Toggle` único; `RuleTable` con capa `ov` + cola; fila `frame_cost` quitada de ahí (pasó a la tarjeta); `CostRow` revierte y ofrece «Reintentar» si falla un interruptor.
- `pricing/RulesView.jsx`: `FrameCostCard` arriba del todo; clase `is-revalidating` (cifras derivadas atenuadas, nunca a cero) mientras `loadFin` relee.
- `finance/finance.css`: quitado `.fin-tog`; añadida atenuación `is-revalidating`.
- `Team.jsx`, `Promotions.jsx`, `AlertRules.jsx` (ver inventario).
- `ui/index.js`: exporta lo nuevo.
- Simulador: `harness/finance.jsx` (`enabled` por tienda, como el servidor), `harness/panel-mock/f7-puente.mjs` (opciones `lag` y `fallar`; y la ruta `/admin/store-assortment/` ahora pasa al simulador con estado: antes no persistía y la relectura deshacía las marcas ocultas), `f7-guion.mjs` (el selector de la fila «Costo de la montura» pasa a `frame-cost-toggle-est_02`; las escrituras salen iguales).
- Docs: `panel/docs-final/CONTABILIDAD.md`, `PANTALLAS.md`, `SISTEMA-DE-DISENO.md` (dónde está el interruptor, qué hace, aviso, componentes nuevos). Cabeceras «Mapa del módulo» actualizadas en los archivos tocados.

## 3. 0.B — «Costo de la montura»

- Cabecera de cada tienda en Monturas, bajo el nombre: «Costo de montura: se cuenta / no se cuenta» (en: «Frame cost: counted / not counted») con «?». Quien no puede editar reglas ve solo el texto.
- Reglas y comisiones: tarjeta «Qué cuenta como costo en cada tienda» arriba del todo, fila «Costo de la montura» con un interruptor por tienda, también con «Todas las tiendas» (nunca «—»).
- Aviso de solo lectura «En esta tienda no se vende ninguna montura, pero su costo se está contando» + «No contar», en la cabecera (versión corta «Sin monturas a la venta»), en una franja arriba de la tabla y en la tarjeta. Nunca se apaga solo.
- Misma escritura: `toggleRuleInStore({refId:"frame_cost:all", store, enabled})`. Servidor sin cambios.

## 4. Verificaciones (build final en una carpeta propia; ninguna con `dist`)

- `vite build`: OK.
- eslint no-undef: solo `DecompressionStream` (permitido). TDZ (`no-use-before-define`): 0 errores. (Ignorado «Definition for rule react-hooks…».)
- `node scripts/check-i18n.mjs`: OK, 9078 claves × 2 idiomas.
- `node --test`: 153 pruebas, 153 pasan, 0 fallan (línea base 138; +8 de la cola, +7 del modelo).
- Barrido `f9-barrido.mjs` (35 pestañas cada uno): owner 1440, owner 390, manager 1440, seller 390: 0 errores, 0 claves crudas, 0 desbordes, 0 textos < 12 px. Hay 1 a 4 avisos de contraste por rol, todos en `pos`, `stores`, `setup`, `storeorders` (no en Productos y precios, no tocados por mí; no los medí contra el base).
- `f7-guion`: escrituras 9 antes / 9 después, idénticas byte a byte. Lecturas 17 → 27 (esperado: el interruptor de la cabecera lee `finance/rules?store=` de las 4 tiendas, la tarjeta y su aviso releen la matriz; `est_02` pasa de 6 a 10 porque se relee tras cada guardado de interruptor). 
- `f8-guion`: escrituras 16 / 16 idénticas; lecturas 66 / 66, mismo conjunto.
- `f11-switch.mjs` (1500 ms de retardo en cada petición, lecturas y escrituras):

| Interruptor | Antes (ms al cambio visible) | Ahora (ms) | Esqueleto | Salto pantalla / control | POST 500 | «Reintentar» |
|---|---|---|---|---|---|---|
| 1 Exposición montura/tienda | 41,8 | 42,7 | no | 0 / 0 px | vuelve | sí |
| 2 «TODAS» de una marca | 1877,8 | 26,0 | no | 0 / 247 px (ver dudas) | vuelve | sí |
| 3 «Se cobra» de una regla | sin cambio en 2,4 s | 3,2 | no | 0 / 0 px | vuelve | sí |
| 4 «Activo» de una partida | 3,1 | 3,3 | no | 0 / 0 px | vuelve (antes no) | sí (antes no) |
| 5 Alerta (casilla del cajón + Guardar) | 1,6 | 1,8 | no | 0 / 0 px | n/a: formulario, el cajón queda abierto con aviso de error | no aplica |
| 6 Persona del equipo (Desactivar, desde «Confirmar») | 1552,4 | 19,4 | no | 0 / 0 px | vuelve | sí |

  Las 6 filas del «Ahora» están por debajo de 100 ms. Una corrida anterior con el barrido corriendo en paralelo dio 157 ms en la fila 6 y 128 ms en la fila 1 (arranque en frío): al repetir sin carga paralela salieron los valores de la tabla.

Capturas (1440 y 390, las miré una por una; no hay texto cortado tras corregir un recorte del aviso en 390): `/home/claude/store/panel/capturas-p0/` (`1-monturas-cabecera-*`, `2-monturas-cabecera-aviso-*`, `2-monturas-franja-aviso-*`, `3-reglas-tarjeta-*` y las de página completa).

## 5. No verificado / dudas

- Los números de ms son del simulador en un solo navegador, medidos con `requestAnimationFrame` (resolución de un fotograma): no son una medida en un teléfono real ni con el servidor real.
- «TODAS»: al apagar, la marca baja al bloque «apagadas» (orden que ya existía): el control se desplaza 247 px dentro de la tabla (la página no se desplaza, `scrollJump` 0). Antes esto pasaba tras la relectura de ~1,9 s; ahora ocurre al instante. No lo cambié.
- Alerta y miembro del equipo no son interruptores de un clic como supone el spec; los traté como están descritos arriba.
- `PosConfig`, `Stores`, `Sellers`, `Referrals` quedan SIN convertir. Los archivos de la otra agente no los audité: pueden tener interruptores pendientes.
- En el simulador el servidor de costos no guarda `active` de las partidas (`/admin/store-costs`), por eso en esa fila el estado final tras la relectura vuelve a `true`; no es un fallo del cambio. El doble POST por clic de «Activo» ya existía antes (lo confirmé en el build base).
- La tarjeta del simulador muestra 3 tiendas (el simulador de finanzas tiene 3; la matriz tiene 4): con datos reales saldrán todas las tiendas activas de `fin.stores`.
- Clics rápidos con los `CostRow` (autoguardado propio): la cola de ese componente no pasa por `useToggleQueue`; un segundo clic dentro del retardo se encola como antes y, si falla ese segundo, no se revierte el interruptor (sí el primero). Las colas nuevas sí cubren clics rápidos (probado con las 8 pruebas unitarias, no con el navegador).
- Lecturas extra (27 vs 17 en el guion f7) son la consecuencia de mostrar el estado en 4 cabeceras y la tarjeta; están en segundo plano y con caché de 60 s, pero no medí su coste en el servidor real.
- No corrí `f6` (POS): es de la otra agente.
- Servidores: ninguno mío queda corriendo.
