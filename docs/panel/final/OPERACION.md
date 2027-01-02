# Operación: cómo se verifica, se repite una captura y se publica

Todo lo de aquí se corre desde el contenedor de trabajo. No usa git, no escribe datos y no habla con servidores reales: el panel se prueba contra una API simulada (`harness/panel-mock/mockf1.mjs`).

## 1. Verificación estándar antes de entregar

Panel, desde `/home/claude/store/apps/capri-storefront`:

```bash
./node_modules/.bin/vite build                    # build de producción
node --test                                       # pruebas unitarias del panel (125 al cierre de F9)
# eslint: variable sin declarar (solo se admite DecompressionStream)
npx eslint --no-config-lookup -c <carpeta-temporal>/eslint.undef.mjs src | grep no-undef
# eslint: uso antes de declarar (TDZ) — el build NO lo detecta y rompe la pantalla al pintarse. Debe salir vacío
npx eslint --no-config-lookup -c <carpeta-temporal>/eslint.tdz.mjs src | grep no-use-before-define
```

Los dos archivos `eslint.*.mjs` son configuraciones de una sola regla (`no-undef`; `no-use-before-define` con variables y funciones) con los globales de navegador. Si no existen, se recrean en minutos con `eslint` plano y `languageOptions.globals`.

Desde `/home/claude/store`:

```bash
node scripts/check-i18n.mjs        # las claves de i18n: es y en con las mismas, y toda clave citada en src existe
node scripts/check-vercel-config.mjs
```

Ojo con `check-i18n`: escanea **también los comentarios** de `src`. Un ejemplo escrito como `t("adm.x.")` en un comentario cuenta como una «familia dinámica» y, si no hay claves con ese prefijo, falla. En comentarios, escribir ejemplos con claves reales o sin el patrón `t("…")`. `check-vercel-config.mjs` falla con `ENOENT … apps/vto-web/src` en este contenedor porque esa carpeta no está; no tiene relación con el panel.

Servidor, desde `/home/claude/bk/apps/backend`:

```bash
npx tsc --noEmit -p .
npm run lint        # 0 errores (hay avisos antiguos en financial-statement.ts y store-month-statement.ts)
npx jest            # 1957 pruebas; 3 suites no arrancan por rutas ausentes en este contenedor (ver PENDIENTES.md)
```

Hay una prueba de servidor que **lee el texto** de los módulos: `tests/web-photo-guard.test.ts` busca el nombre del módulo `web-photo-rule` en todo `src` para asegurar que solo lo importan cinco rutas. Por eso una cabecera de comentario no puede nombrar ese módulo.

## 2. Banco de pruebas con API simulada (`harness/panel-mock/`)

Se usa Playwright instalado en `/opt/npm-tools/node_modules/playwright/index.mjs`. Las dependencias del panel no cambian.

1. Compilar el panel: `./node_modules/.bin/vite build --outDir <carpeta>`.
2. Servirlo: `node harness/panel-mock/serve.mjs <carpeta> <puerto> &`. Usar una ruta normalizada (sin `..`): con `..` los archivos de `assets` no cargan.
3. Lanzar el guion con `BASE=http://127.0.0.1:<puerto>`. La sesión se inyecta en `sessionStorage` bajo `oer_admin_session` como JSON `{user, token, exp}` (el guion lo hace solo).

Roles del simulador: `owner`, `supervisor`, `manager` (encargado), `seller` (vendedor). El mundo simulado trae 142 pedidos y datos del mes 2026-11.

| Script | Para qué | Salida |
|---|---|---|
| `f9-barrido.mjs role= w= mode=light\|dark lang=es\|en out=informe.json [shots=carpeta] [tabs=a,b]` | Recorre TODAS las pestañas que ve un rol a un ancho. Mide desborde horizontal, altura, claves sin traducir, pantalla de error, texto < 12 px, contraste WCAG, objetivos táctiles < 40 px (≤ 768), foco visible y movimiento con `prefers-reduced-motion` | JSON + capturas |
| `f9-matriz.mjs out=carpeta shots=1 conc=2` | Lanza el barrido para 4 roles × 390/768/1440/1920 × claro/oscuro (+ inglés del dueño). Tarda unos 30 minutos | una carpeta con JSON por combinación y `shots/` |
| `f9-estilos.mjs rec out=huella.json.gz w=1440` y `f9-estilos.mjs cmp antes.json.gz despues.json.gz` | Huella de estilos calculados de todas las pestañas. Demuestra que una limpieza de CSS no cambió ningún estilo | diferencias (debe ser 0) |
| `f9-estados.mjs out=estados.json [tabs=…]` | Carga lenta, error y vacío de cada pestaña: ninguna cifra en cero mientras carga, ninguna pantalla en blanco, «Reintentar» en error | JSON |
| `shots.mjs w=1440,390 t=<pestañas> role=… dir=…` | Capturas sueltas (F3 a F5) | PNG |
| `f17-uso-receta.mjs [only=1440,390] [shots=carpeta]` | F17: tres ventas con receta multifocal («solo cerca», «solo lejos», «completa») + el ajuste de la tienda apagado/encendido; comprueba selector, lentes ofrecidos, cuerpo enviado (`rx_use` y receta completa), resumen, ficha de laboratorio y recibos impresos (se lee el iframe de impresión). Usa `routes17.mjs` del simulador | consola OK/FALLA, `f17-resultados.json` y capturas |
| `f6-venta.mjs`, `f7-guion.mjs`, `f8-guion.mjs` | Guiones de «no cambió nada»: graban todas las peticiones del panel; las escrituras deben ser idénticas byte a byte antes y después | JSON + comparadores `f7-comparar.mjs`, `f8-comparar.mjs` |

Cómo se invocan los tres guiones de no-regresión:

```bash
BASE=http://127.0.0.1:<p> AYUDA=http://127.0.0.1:5420 node f6-venta.mjs out=peticiones.json w=1440   # y w=390
node serve.mjs <dist> 5431 &   # F7 necesita además Vite en 5420 sirviendo harness/finance.html (el simulador de precios)
BASE=http://127.0.0.1:5431 AYUDA=http://127.0.0.1:5420 node f7-guion.mjs out=peticiones.json
node serve.mjs <dist> 5441 &
BASE=http://127.0.0.1:5441 node f8-guion.mjs ui=despues out=peticiones.json
```

Cada guion se compara contra su grabación «antes» (en F9: la carpeta `base/` del trabajo de F9, no incluida en el repo). Para F6 se comparan las llamadas por método; F7 y F8 tienen su comparador.

## 3. Cómo se prueba que un cambio fue solo de comentarios

Se quitan los comentarios con esbuild (`transform` con `minify` y `legalComments: "none"`) a la versión anterior y a la nueva de cada archivo y se comparan; deben salir idénticas. En FD: 367 de 367 archivos del panel y 193 de 193 del servidor (18 con cabecera nueva). Sirve igual para el CSS (una huella de estilos calculados) o para el build (mismo tamaño y mismo contenido salvo hashes de nombre y `build_id`).

## 4. Publicar

No se hace desde aquí: el programa prohíbe git. El panel se publica con el flujo habitual del repo (GitHub + Vercel). Antes de publicar, pasar la verificación del apartado 1 y el recorrido de todas las pestañas con los cuatro roles **después del último cambio**.

## 5. Mantener la documentación

- Cada archivo nuevo de `src/admin/**` lleva su «Mapa del módulo» (qué es, pantalla, rutas que lee y escribe, reglas y su origen, relacionados).
- Cada función exportada lleva JSDoc.
- Si cambias qué lee o escribe una pantalla, actualiza su cabecera, su ficha en `PANTALLAS.md` y, si toca dinero, `CONTABILIDAD.md`.

## 6. En el mostrador: «solo para lejos / solo para cerca» (F17)

Si el cliente trae receta multifocal pero quiere lentes solo para ver de lejos o solo para leer: en el paso Receta se escribe la receta completa como siempre y, debajo, se marca «Solo para lejos» o «Solo para cerca». La pantalla enseña la graduación que se va a fabricar; en el paso Lentes solo salen lentes de visión sencilla. La ficha de laboratorio sale con el rótulo grande «LENTES SOLO PARA LEJOS/CERCA» y la graduación a fabricar primero; el recibo del cliente lleva el rótulo, sin cifras de receta. Si se cambia de opinión después de elegir lentes, se vuelve al paso Receta, se cambia la opción y se elige otra vez el lente (el panel no lo sustituye solo). El dueño puede apagar esto en Punto de venta · Límites y recargos · «Uso de la receta».

## 7. Garantía de montura, edad y color en los tickets (F24)
- **Prender, apagar o cambiar el precio de la garantía:** Configuración → Punto de venta → pestaña «Límites y recargos» → tarjeta «Garantía de montura» (dueño y superadmin). Precio de fábrica $30.00 por 12 meses, sin impuesto propio; los textos de la letra pequeña se editan en español e inglés con vista previa.
- **En el mostrador:** en el paso Precio, el interruptor «Garantía de 12 meses para la montura» viene apagado; se enciende solo si el cliente la paga. No aparece con montura propia. La garantía no lleva descuento.
- **Fecha de nacimiento:** con lentes es obligatoria (el laboratorista decide según la edad). Sin ella la venta no avanza al precio.
- **Edad en el ticket:** la ficha de laboratorio siempre trae la edad en un recuadro grande; «Edad: no registrada» (recuadro rojo discontinuo) significa que hay que pedir la fecha de nacimiento al paciente.
- **Color en el ticket:** la franja de arriba es el color de la tienda que lo emite; sirve para reconocerlo al archivarlo. Si una tienda no tiene color, la franja es negra. Se imprime el color siempre, también en el rollo térmico de 80 mm: una térmica monocromática lo muestra en tonos de gris o negro (el código, en su placa blanca, se lee igual); una impresora a color o el PDF muestran el color real.
- **Si el color no sale:** en el cuadro de impresión del navegador, activar «Gráficos de fondo»; aun apagado, el borde de la franja conserva el color.
- **Contabilidad:** la garantía de montura cuenta como venta del mes en que se vende. Si el contador decide diferirla, es decisión suya; en el sistema NO se difiere nada.

## Garantías y avisos (F25/F26)
- Antes de publicar el panel nuevo, el servidor F26 debe estar publicado y su migración corrida (el panel lee el catálogo en cada venta).
- Configurar en Productos y precios → Garantías: la de montura (sembrada), la del fabricante (incluida, 6 meses) y, si se quiere, la de antirreflejo (no se siembra).
- Si un ticket debe salir con el color de una tienda y sale otro, revise el color en Tiendas → Editar.

## Corregir un pedido ya registrado (F27)

1. Abra la venta y pulse «Editar pedido».
2. Elija la sección, cambie lo necesario y lea la comparación antes → después.
3. Elija el motivo y guarde. Si el laboratorio ya tiene la orden, marque la confirmación y reimprima la ficha.
4. Los pagos no se mueven solos: si queda saldo a favor del cliente, devuélvalo en la sección Pagos; si falta, cóbrelo.

La venta conserva número, fecha y mes: las cifras de ese mes cambian. No se agregan ni se quitan artículos enteros; para eso se anula y se registra de nuevo.

Publicación: primero el servidor (con la migración `CreatePos2SaleCorrection`), después el panel. Antes de producción, haga una corrección de prueba en una copia de la base.
