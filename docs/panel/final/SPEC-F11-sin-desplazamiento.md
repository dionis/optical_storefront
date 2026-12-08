# SPEC F11 — Menos desplazamiento (6-dic-2026)

## Lo que pidió el dueño (literal)
«Hay que evitar lo más posible hacer scroll innecesario.»

## Qué significa aquí
Desplazarse es necesario cuando la persona recorre una lista larga que pidió ver. Es **innecesario** cuando:
1. hay que bajar para llegar a la acción principal (Guardar, Continuar, Registrar, Cobrar, Exportar) o a la cifra que responde la pregunta de la pantalla;
2. la pantalla apila secciones que rara vez se consultan a la vez;
3. una tabla usa en teléfono una tarjeta de 10 líneas por fila;
4. hay aire, cabeceras o textos de ayuda repetidos antes del contenido;
5. en pantalla ancha el contenido va en una sola columna estrecha con espacio libre al lado;
6. hay doble barra de desplazamiento (página + panel interior) o desplazamiento lateral.

## Medición de partida (build F9, datos simulados, dueño; alto de página / alto de ventana)
1440×900: statement 3.1 · orders 2.8 · journal 2.8 · posconfig 2.7 · security 2.6 · salesboard 2.5 · costs 2.4 · finreport 2.3 · aiusage 2.2 · setup 2.2 · catalogsync 2.1 · storecosts 1.9 · receivablesaging 1.8 · storestatus 1.7 · stores 1.7 · reconcile 1.5 · profile 1.5 · exec 1.3 · resto ≤ 1.3.
390×844: journal 15.4 · orders 14.2 · costs 12.4 · salesboard 9.2 · possales 7.4 · receivablesaging 6.9 · posconfig 5.9 · patients 5.6 · statement 5.2 · aiusage 4.9 · reconcile 4.6 · setup 4.4 · finreport 4.4 · storecosts 4.2 · catalogsync 4.0 · alerts 3.8 · security 3.6 · stores 3.6 · pendingbalances 3.6 · storestatus 3.2 · resto ≤ 3.0.
Repite la medición tú mismo antes de empezar (guárdala como «antes») con `harness/panel-mock/f9-barrido.mjs`, añadiendo 1280×720 (portátil de mostrador) y, en Nueva venta, cada paso del asistente (usa `f6-venta.mjs` como base para llegar a cada paso).

## Objetivos medibles (criterio de aceptación)
- **O1 Acción principal siempre a la vista.** En toda pantalla con formulario o asistente (Nueva venta —todos los pasos—, Caja abrir/cerrar/contar, Cobrar saldo, Configuración, Configuración del POS, Seguridad, Alertas, Sincronización, Equipo/edición, Promociones/edición, Reglas, Costos por tienda, Mi perfil), el botón principal queda en una **barra de acciones pegada abajo** (o en la cabecera pegada arriba) visible sin desplazarse a 1440×900, 1280×720 y 390×844. Un solo patrón reutilizable en `src/admin/ui/` (p. ej. `ActionBar`), con el `SaveButton` existente. En el asistente de venta: total a cobrar + «Continuar/Registrar» siempre visibles.
- **O2 Respuesta en la primera ventana.** En cada pantalla de informe (Ejecutivo, Estado de tienda, Panel de ventas, Cuadre, Estado mensual, Partidas, Estado de resultados, Antigüedad, Descuentos y anulaciones, Caja, Cobros pendientes) las cifras clave (KPI/cascada resumida) y los filtros caben en la primera ventana a 1440×900 y 1280×720.
- **O3 Alto total.** A 1440×900 ninguna pantalla supera **1.6 ventanas** salvo cuando la persona abrió a propósito una sección o pidió «ver más» filas. A 390×844 ninguna supera **3.5 ventanas** en su estado inicial.
- **O4 Cero** desplazamiento lateral de página en cualquier ancho (incluido Cobros pendientes a 1440 con el menú abierto: hallazgo abierto de F9, arréglalo) y cero doble barra vertical.
- **O5** No se pierde información: todo lo que hoy se ve sigue alcanzable en un clic como máximo (pestaña, acordeón, «ver más», panel lateral). Los números no cambian.

## Herramientas permitidas (por orden de preferencia)
1. **Pestañas dentro de la pantalla** (`ui/Tabs`) para secciones que no se comparan entre sí (ya se hizo en Precios y Bitácora). Candidatas: statement (Resumen · Costos del mes · Vencimientos · Entradas posteriores), posconfig, security, setup, catalogsync, aiusage, storecosts, salesboard, finreport.
2. **Secciones plegables** (`ui/Section` con `collapsible`) recordando el estado por usuario en `localStorage` (solo preferencia visual; try/catch). Estado inicial: abierta la primera, cerradas las de consulta ocasional, con resumen de una línea en la cabecera plegada (la cifra clave), como ya hace Ejecutivo.
3. **Dos columnas en ancho ≥ 1200 px** para formularios y para pares resumen|detalle; maestro–detalle con `Drawer` en vez de expandir filas hacia abajo.
4. **Tablas densas**: fila de 36–40 px, cabecera pegada (`position: sticky`), paginación de 25 (ya existe en varias; unificar en `DataTable`), y columna de acciones en `ActionMenu`. El desplazamiento de una tabla larga es de la página, nunca de una caja interior con altura fija, salvo dentro de un `Drawer`.
5. **Teléfono**: filas de lista compactas de 2 líneas (dato principal + importe a la derecha; secundario debajo) en vez de tarjetas con una línea por columna; el resto de columnas en el detalle al tocar. Esto es lo que baja orders/journal/costs/possales/patients/receivablesaging de 7–15 ventanas a ≤ 3.5 junto con la paginación (10–15 por página en teléfono).
6. **Recortar aire y repetición**: un solo texto de ayuda por pantalla (el resto, al icono «?» existente), cabecera de página de una línea en teléfono, márgenes verticales con los tokens de espaciado (no inventar valores), filtros en una sola fila con `FilterBar` (plegables en teléfono tras un botón «Filtros (n)»).
No permitido: reducir letra por debajo de 12 px, objetivos táctiles por debajo de 40 px en teléfono, quitar el foco visible, esconder cifras sin acceso, zoom/escala CSS, ni cajas con `overflow:auto` de altura fija para «cumplir» el número.

## Reglas (obligatorias)
- Solo presentación. Ningún cálculo, permiso ni cuerpo de escritura cambia. Guiones `f6-venta.mjs` (1440 y 390), `f7-guion.mjs`, `f8-guion.mjs`, `f10-ticket.mjs`: escrituras idénticas byte a byte contra las grabaciones base. Las **lecturas** pueden llegar más tarde (una pestaña no abierta puede no pedir sus datos: eso además acelera), pero no puede aparecer ninguna lectura nueva ni perderse ninguna al abrir cada pestaña; documenta las diferidas.
- Quién ve qué no cambia (menú por los 4 roles idéntico al de F9).
- Reutiliza `src/admin/ui/`; lo nuevo va ahí, documentado en `docs-final/SISTEMA-DE-DISENO.md`. Estilos nuevos con tokens; si hacen falta reglas globales, a `f9-pulido.css` con su comentario.
- i18n es/en para todo texto nuevo (plurales con `tPlural`); no cites claves inexistentes ni en comentarios.
- Accesibilidad de F9 intacta: 0 textos < 12 px, 0 controles sin foco, táctil ≥ 40 px en teléfono, movimiento reducido, contraste igual o mejor. Pestañas y acordeones con roles ARIA y teclado (flechas en pestañas, Enter/Espacio en acordeón).
- La barra de acciones pegada no debe tapar contenido (reservar el alto abajo) ni el teclado en teléfono debe taparla (usar `position: sticky`, no `fixed`, dentro del área de contenido; respeta `env(safe-area-inset-bottom)`).
- Comentarios: cabecera «Mapa del módulo» al día en cada archivo tocado.
- No tocar la tienda pública, `.env`, `package-lock.json`, ni el servidor (F11 no necesita servidor). No hagas commit. No dejes servidores de prueba corriendo.

## Orden de trabajo sugerido (entregas parciales verificables)
1. `ActionBar` + asistente de Nueva venta + Caja + Cobros (lo que usa el mostrador todos los días).
2. Lista compacta de teléfono y paginación unificada en `DataTable` → orders, journal, costs, possales, patients, receivablesaging, salesboard.
3. Informes: statement, finreport, storecosts, salesboard, reconcile, storestatus (pestañas/acordeones, O2).
4. Administración: posconfig, security, setup, catalogsync, aiusage, alerts, stores, profile (pestañas + dos columnas + ActionBar).
5. Repaso de aire/ayudas/filtros en todas y medición final.

## Verificación antes de entregar (DESPUÉS del último cambio, con el build final)
1. `./node_modules/.bin/vite build`; eslint no-undef (solo `DecompressionStream`) y TDZ (ninguno) con las configuraciones de `/tmp/claude-0/-home-claude/033d650d-3964-59e7-bbc3-968cfcd596d8/scratchpad/eslint.undef.mjs` y `eslint.tdz.mjs` (ignora «Definition for rule react-hooks…»); `cd /home/claude/store && node scripts/check-i18n.mjs`; `node --test`.
2. Barrido `f9-barrido.mjs` del build final (mata antes cualquier `serve.mjs` y usa un puerto nuevo): 4 roles × (390, 1280×720, 1440) × claro; dueño también en oscuro y en inglés: 0 errores, 0 claves crudas, 0 desbordes, 0 textos < 12 px, 0 sin foco.
3. **Tabla antes/después** de alto de página (en ventanas) por pantalla a 390, 1280×720 y 1440, y lista de las que no cumplen O3 con el motivo.
4. Guion nuevo `f11-accion-visible.mjs`: para cada pantalla de O1 y cada paso del asistente, comprueba con `getBoundingClientRect` que el botón principal está dentro de la ventana sin desplazarse, en los tres tamaños. Entrega la tabla.
5. Guiones F6/F7/F8/F10: comparación de escrituras y de lecturas.
6. Capturas antes/después (1440 y 390) de las 12 pantallas que más bajan y de cada paso de Nueva venta, en `/home/claude/store/panel/capturas-f11/`. Mira tú mismo las capturas: nada cortado, tapado ni amontonado.

## Entrega
`/home/claude/store/INFORME-F11.md` y mensaje final: cambios por archivo, tablas de medición, resultados numéricos de cada verificación, y «No verificado / dudas». Actualiza `docs-final/SISTEMA-DE-DISENO.md`, `PANTALLAS.md`, `CAMBIOS-2026-12.md`, `PENDIENTES.md`.

---
# PARTE 0 (PRIORITARIA, hacer y verificar ANTES del resto) — Interruptores inmediatos y «Costo de la montura» a la vista

## Lo que dijo el dueño (6-dic, literal)
- «CUANDO SE DA CLIC EN UN SWITCH HAY UN RETARDO MUY GRANDE EN QUE COJA EL CAMBIO»
- «no veo donde apagar las monturas para fry family clinic … EN LA PANTALLA QUE TENGO ABIERTA [Productos y precios → Monturas] PARA FRY FAMILY EL PRECIO DE VENTA ES CERO Y ESTÁ APAGADO QUE SE COBRE»

Medido en vivo: una lectura de `/admin/finance/rules` tarda ~1.8 s; hoy el interruptor espera al POST y a la relectura antes de moverse.

## 0.A Interruptores optimistas (todo el panel)
1. Inventario: localiza TODOS los controles que guardan al hacer clic (componente `Toggle`, casillas «Se cobra»/«Activo»/«C/venta», interruptores de exposición por tienda y el «TODAS» de marca en Monturas/Estuches/Lentes/Tratamientos, reglas, partidas de costo, alertas, equipo activo, promociones activas, vendedores, referidos, configuración…). Entrega la lista en el informe.
2. Comportamiento único (hazlo en un solo sitio reutilizable de `src/admin/ui/`, p. ej. `useOptimisticToggle` + el `Toggle` existente):
   - el control cambia **en el mismo fotograma** del clic (medido: < 100 ms hasta el cambio visual);
   - mientras guarda: estado sutil «guardando» (sin bloquear el resto de la pantalla ni recargar la tabla, sin esqueletos, sin perder el desplazamiento ni el foco);
   - si el servidor responde error: vuelve a su posición anterior y avisa con el `toast` de error existente + «Reintentar»;
   - clics rápidos repetidos sobre el mismo control: se envía el último estado, en orden (no carreras: nunca queda la pantalla distinta del servidor);
   - tras guardar: actualizar el dato en la caché local (`adminCache`) y **revalidar en segundo plano** lo que dependa de él, sin tapar la pantalla. Las cifras derivadas (p. ej. «Mensual») pueden ponerse al día cuando llegue la revalidación, mostrando mientras el valor anterior atenuado, nunca un cero.
3. El cuerpo y el orden de cada escritura son idénticos a hoy (guiones F7/F8 byte a byte). Lo único que puede cambiar es que la relectura posterior va en segundo plano.
4. Prueba nueva `f11-switch.mjs` en el simulador con 1500 ms de retardo artificial en POST y GET: para 6 interruptores representativos (exposición de montura por tienda, «TODAS», regla «Se cobra», partida «Activo», alerta, miembro activo) mide ms hasta el cambio visual (< 100), comprueba que no aparece esqueleto ni salto de desplazamiento, y que con POST 500 el control vuelve atrás y sale el aviso.

## 0.B «Costo de la montura» donde el dueño lo busca
Contexto contable: el interruptor por tienda `frame_cost:all` (T19) decide si el costo de la montura cuenta como costo de lo vendido en esa tienda. Hoy solo aparece en Reglas y comisiones → «Costos por venta» → fila suelta con una casilla, y con «Todas las tiendas» muestra «—». El dueño lo buscó en la tabla de Monturas, en la columna de la tienda, y no lo encontró. (Estado real desde hoy 6-dic: Fry Family = apagado, lo apagó el ingeniero por instrucción del dueño.)
1. **Monturas (PricingPanel, pestaña Monturas):** en la cabecera de la columna de cada tienda, bajo el nombre, un interruptor compacto con texto: «Costo de montura: se cuenta» / «no se cuenta» (en: “Frame cost: counted / not counted”), con ayuda «?»: «Apagado = en esta tienda la montura no es costo de la óptica (la pone el cliente o la clínica). No cambia precios ni lo que se cobra al cliente; solo el costo de lo vendido y la ganancia.» Usa la MISMA escritura existente (`toggleRuleInStore({ refId: "frame_cost:all", store, enabled })`), optimista (0.A). Solo quien hoy puede editar reglas; los demás lo ven como texto.
2. **Reglas y comisiones:** saca la fila a una tarjeta propia arriba del todo, «Qué cuenta como costo en cada tienda», con una fila «Costo de la montura» y **un interruptor por tienda** (las 4 a la vez, también con «Todas las tiendas» elegido; nunca «—»). Mismo control `Toggle` que el resto (no una casilla distinta).
3. **Aviso de incoherencia (solo lectura):** si en una tienda TODAS las monturas están apagadas/ocultas en la tabla (o todas a precio 0) y su «Costo de montura» está en «se cuenta», mostrar en esa cabecera y en la tarjeta un `Badge` de advertencia: «En esta tienda no se vende ninguna montura, pero su costo se está contando» con el botón «No contar». No apagarlo solo: lo decide la persona (queda en la bitácora quién y cuándo).
4. No cambies ningún cálculo del servidor. Si para pintar el estado en Monturas hace falta una lectura que hoy no trae el dato, reutiliza `GET /admin/finance/rules` (ya trae `rules[].enabled` por tienda consultada) con caché; evita 4 lecturas en serie (en paralelo y en segundo plano, sin frenar la tabla).
5. Añade a `docs-final/CONTABILIDAD.md` y `PANTALLAS.md` dónde está el interruptor y qué hace.
