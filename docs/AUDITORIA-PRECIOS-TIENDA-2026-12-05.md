# INFORME T08 · Coherencia de precio (tarjeta → ficha → asistente → carrito → pago)

Repo: `/home/claude/store/apps/capri-storefront` (solo tienda). Sin git, sin tocar `src/admin`, backend, `package.json` ni lockfiles. No se cambió ningún precio, regla ni dato.
Las rutas de abajo son relativas a `src/`. Los números de línea son los de HOY (ya con las correcciones).

## 1. Trazado: pantalla → fuente exacta del número

| Pantalla | Archivo:línea | Fuente del número |
|---|---|---|
| Tarjeta (catálogo, marca, buscador, Best sellers) | `components/ProductCard.jsx:233` | `product.price`. Con Medusa = **mínimo** de `variants[].calculated_price.calculated_amount` (`data/medusaCatalog.js:60-67`, `priceOf`; devuelve **0** si ninguna variante trae precio). Sin Medusa o si Medusa falla = precio semilla (ver 8). |
| Listados | Home «collage» `pages/Home.jsx:342`; Catalog usa `ProductCard` (orden por `price`, `pages/Catalog.jsx:122-123`); marca = Catalog; buscador = `Header.jsx` navega a `/catalogo?q=` → `ProductCard`. | Mismo `product.price`. |
| Estuches | `components/CaseCard.jsx:81`, `pages/CaseDetail.jsx:87,103` | `item.price` = `toCase()` → `priceOf` (mínimo de variantes) o semilla `cases.js` (`5.95 + hash%8`). |
| Ficha (PDP) | `pages/ProductDetail.jsx:581` (+ nota «Solo montura · lentes aparte» `pdp.priceNote`) | `product.price`. Tachado (`:578`) solo si `DISCOUNTS_ENABLED` (apagado en `config/features.js`) y `originalPrice` (= `metadata.original_price_cents/100`) > `price`. No hay «desde». |
| Asistente de lentes: montura | `pages/LensProcess.jsx:1176` | `product.price` (mínimo de variantes, no el de la variante del color elegido). |
| Asistente: material / AR / fotocromático | `LensProcess.jsx:735-745` (`basePrice`, `photoPriceOf`, `arPriceOf`) → listas `MaterialChooser.jsx:185`, `ArChooser.jsx:169`, `PhotoChooser.jsx:122` | Matriz **viva** de Medusa `GET /store/lens-config/matrix` (`data/lensCatalog.js`, `adaptLensMatrix`, centavos/100). Si no responde, o mientras llega, tabla empaquetada `data/lensPricing.js` (`BASE`, `PHOTO`, `AR`). Encima se aplica `lensBasePrice/PhotoPrice/ARPrice` de `admin/priceStore.js` (override en `localStorage` **del navegador**; solo existe en el navegador del dueño). `materialInfo.js` NO tiene precios (solo índice de refracción y etiquetas). |
| Asistente: resumen y total | `LensProcess.jsx:776-790` (`clientTotal`), mostrado en `:1011` (`totalText`) | **Total recalculado en el navegador** = montura + material + foto + AR. `serverTotal` (`:673`, `POST /store/lens-config/quote`) se consulta pero **no se muestra** (comentario del código: quedaba desfasado al cambiar selección). El cobro real lo fija el servidor en `addConfiguredFrame` (`:finish`), el cliente nunca manda total. |
| Carrito (panel lateral) | `components/StorePanels.jsx` (línea: `i.total ?? i.unit_price`; total: `cart?.total`) | **Total de Medusa** (`cart.total`; `CartContext.jsx` dice «nunca se recalcula en cliente»). Campos pedidos: `total,item_total,shipping_total,tax_total, items.total/unit_price` (`data/medusaCart.js` `CART_FIELDS`). |
| Checkout (resumen) | `pages/MedusaCheckout.jsx:~651-678` | Líneas = `i.total ?? i.unit_price` de Medusa; Subtotal = `cart.item_total`; Impuestos = `cart.tax_total` (solo si > 0); **Envío = `FEDEX_RATE`** (cotización del servidor `quoted.amount`, o `FLAT_RATE = 30` hasta que llegue la cotización) y **Total = `cart.total` + `pend`** donde `pend = max(0, FEDEX_RATE − cart.shipping_total)` mientras el envío aún no está aplicado al carrito. Botón «Pagar» (`:834`) = `cart.total` (ya refrescado con el envío aplicado). |
| Favoritos (panel y /cuenta) | `StorePanels.jsx:~159`, `pages/AccountPage.jsx:76` | Antes: precio **guardado** el día que se marcó (`localStorage oer_fav`). Ahora: precio vivo del catálogo si está cargado; si no, el guardado. |
| Pedidos | `pages/MyOrders.jsx:375`, `AccountPage.jsx`, `OrderGlassesDetails.jsx` (recibe `money` por prop) | Totales de la orden de Medusa. |

### Hardcodes de precio que el cliente puede ver (archivo:línea)

1. `data/lensPricing.js` — `BASE` (matriz diseño×material), `PHOTO`, `AR_SV`, `AR_BIFPROG`: **tienen fuente viva** (la matriz de Medusa) y solo se ven como primer pintado/respaldo. Riesgo: si la matriz viva tarda o falla, el cliente ve estos números, que pueden diferir de lo que cobra el servidor.
2. `data/capriPrices.js` × `FRAME_MARKUP` (`config/features.js`, ×3) en `data/products.js:109-111,137`; y los SKU sin lista usan `15.95 + hash(sku)%30` (`products.js:102-108`): precio **semilla/respaldo**, visible solo si Medusa no responde (ver 8). **Hardcode sin fuente viva en ese escenario.**
3. `data/cases.js:5` — estuche `5.95 + hash(sku)%8`: precio inventado por hash, visible solo si Medusa no responde. **Hardcode sin fuente.**
4. `pages/MedusaCheckout.jsx:73` `FLAT_RATE = 30` — envío fijo, solo hasta que llega la cotización del servidor; el dueño lo fijó el 13-nov-2026 (comentario). **Tiene fuente (servidor), el 30 es el respaldo.**
5. `admin/priceStore.js` `DEFAULT_SHIPPING` (`standard 4.95`, `express 12.95`, `freeThreshold 59`, zonas 6.95…49.95, `fedexRate 30`): solo lo leería `components/ShippingEstimator.jsx`, que **no se usa en ninguna pantalla** (código muerto). El checkout solo lee `labDays` y `fedexEtaDays`. Los valores 4.95/59/etc. contradicen el flujo real ($30 fijo, gratis desde $100) pero no se ven.
6. `i18n/translations.js:287,1339` `pdp.lensesFrom` «lentes desde $6.95»: **clave sin uso** (no la llama ningún componente). Si alguien la activa, enseñaría un precio que no existe en la lista 2026 (mínimo real: SV CR-39 = $60). Anotado, no tocado.
7. `i18n/translations.js:816-817,1868-1869` `ship.freeHint/freeApplied` con `${n}`: reciben el umbral por parámetro; sin uso hoy.
8. `fi.ship.s2b` (política de envíos, pie de página) afirma «Lo que ves ahí es exactamente lo que se cobra». Cierto solo si se cumple lo de la sección 4.
9. Comentarios con cifras (`medusaCatalog.js:190` «~$18», etc.): no visibles.

## 2. Formato de dinero: sitios que formateaban por su cuenta (antes)

| Sitio | Formato anterior | Diferencia |
|---|---|---|
| `ProductCard.jsx`, `CaseCard.jsx`, `CaseDetail.jsx`, `ProductDetail.jsx`, `Home.jsx` | `"$" + x.toFixed(2)` inline | sin dato → `$0.00` o `NaN` si `price` undefined |
| `LensProcess.jsx` `money` | `"$" + Number(n\|\|0).toFixed(0)` | **redondeaba a dólares enteros** (`$89.50` → «$90») en listas y líneas de resumen, mientras montura y total usaban 2 decimales: las líneas podían no sumar el total |
| `LensProcess.jsx` total/botón (6 sitios) | `$${total.toFixed(2)}` | `$0.00`-equivalente si no hay precio de montura |
| `StorePanels.jsx`, `AccountPage.jsx`, `MedusaCheckout.jsx`, `MyOrders.jsx` | 4 copias de `"$"+(Number(n)\|\|0).toFixed(2)` | dato ausente → `$0.00` |
| `ShippingEstimator.jsx` | copia propia | código muerto, no tocado |
| `lib/seo.js` (JSON-LD) | `price.toFixed(2)` / `String(price\|\|"")` | con precio 0 publicaba oferta `0.00` |
| `pages/SellerDashboard.jsx` | `money` de `admin/adminOrders.js` (Intl) | portal de vendedor, depende de `src/admin`: fuera de alcance, no tocado |

Sin separador de miles en ninguna pantalla (consistente; no se cambió). No hay `Intl.NumberFormat` en la tienda de cliente.

## 3. Impuesto y envío: dónde aparecen por primera vez

- Antes del checkout: tarjeta, ficha, asistente y carrito **no muestran** envío ni impuesto. Solo texto genérico: franja superior «Envío FedEx en 4 días a todo EE. UU.» (`prop.ship.sub`), carrito «Envío a todo EE.UU.» (`trust.ship`), política de envíos del pie.
- Checkout: «Subtotal», «Envío» (`—` hasta completar la dirección; entonces `FedEx · $30` o lo cotizado), «Impuestos» (solo si `cart.tax_total > 0`) y, si la montura sola lleva impuesto «horneado» en el precio del servidor, «Impuesto incluido» (suma de `metadata.tax_amount`) — informativo.
- El «Total» del carrito lateral es `cart.total` sin aclarar que el envío aún no está sumado; el del checkout sí desglosa.

## 4. Carrito y checkout: ¿Medusa o recalculado? ¿Qué pasa si difieren?

- Carrito lateral: Medusa (`cart.total`). Correcto.
- Checkout: líneas, subtotal, impuesto y botón «Pagar» = Medusa. **Excepción deliberada**: la línea de envío y el total del resumen antes de aplicar el método de envío usan la tarifa (`FEDEX_RATE`) para enseñar «el número final real desde el principio». Cuando el método ya está aplicado, `pend` suma 0 y el total es el de Medusa.
- Casos límite que NO se tocaron (cambian lo que ve el cliente respecto de lo que se cobra y no son evidentes sin el backend; ver pendientes P2 y P3):
  - Si `cart.shipping_total` ya está aplicado pero es distinto de la cotización nueva (cliente cambia de dirección o quita una línea), la línea «Envío» enseña la cotización y el total suma `cart.total` + diferencia; al pagar se re-aplica el método y el botón muestra el `cart.total` real.
  - Envío gratis (cotización 0): la línea enseña `$0.00` (existe la clave `checkout.free` = «Gratis» sin uso).
- Asistente de lentes vs carrito: el asistente enseña su propio total (no el de `/quote`); diferirá del carrito si el precio de la **variante** elegida ≠ `product.price` (mínimo), o si la matriz viva cambió entre medio, o si el servidor hornea impuesto en monturas solas.

## 5. Estuches/accesorios

`CaseCard`/`CaseDetail` usan `item.price` (mínimo de variantes Medusa; semilla por hash si Medusa falla). Botón «Añadir · $x» ahora sin cifra si no hay precio. No hay accesorios aparte. No existe flujo de estuche dentro del asistente.

## 6. Fallback cuando Medusa no responde

- Con `VITE_USE_MEDUSA=true` (así está `.env`): catálogo vacío + `loading` hasta que responde; si falla o devuelve vacío → **semilla** (`catalogStore.js doLoad`): precio = costo Capri × 3 (`capriPrices.js`), o `15.95 + hash%30` si el SKU no está en la lista; estuches `5.95 + hash%8`. Es un **número fijo inventado**, no 0 ni vacío, y sin ningún aviso al cliente. El comprar falla después (`cart.noVariant`/error de carrito), así que la tienda enseña precios que no podrá cobrar.
- Sin Medusa (`USE_MEDUSA` falso): `catalog.json` no trae precio; se calcula igual (semilla ×3 + overrides `priceStore`).
- Asistente: matriz empaquetada `lensPricing.js` (ver hardcode 1).
- Medusa responde pero sin precio de variante: `priceOf` = 0 → antes `$0.00`; ahora `—` (corrección C2).

## 7. Correcciones hechas (Fase 2) y por qué

- **C1 · Una sola función de dinero**: nuevo `lib/money.js` (`formatMoney`, `formatMoneyCompact`, `listPrice`, `hasMoney`). Reemplaza las 4 copias locales y los `toFixed` inline de todas las pantallas de cliente. Mismo formato visible (`$109.99`) salvo lo de C3/C2.
- **C2 · Nunca `$0.00`/`NaN` por falta de dato**: sin precio de lista se muestra `—` (el vacío que la tienda ya usa para «sin precio» en las listas del asistente y en el envío del checkout) en tarjeta, ficha, estuche, collage, favoritos, línea de montura del asistente. En el asistente, si falta el precio de la montura, el total muestra `—` y el botón «Comprar ahora» va sin cifra (antes enseñaba un total que dejaba fuera la montura). Un 0 real (envío gratis) sigue siendo `$0.00`. JSON-LD (`lib/seo.js`): sin precio no se publica `offers`.
- **C3 · Redondeo del asistente**: `toFixed(0)` ya no redondea a dólares. Listas (material/AR/fotocromático): `$90` si es entero, `$89.50` si tiene centavos. Líneas del resumen del asistente: 2 decimales (igual que la montura y el total) para que sumen exactamente. Con la lista actual (todo entero) la única diferencia visible es `$200` → `$200.00` en el resumen; el total y las listas no cambian.
- **C4 · Favoritos con precio de hoy** (panel y /cuenta): enseñan el precio vivo del catálogo cargado en vez del guardado el día que se marcó (era el precio al que ya no se vendía y distinto del que luego cobra «Añadir al carrito»). Sin catálogo cargado, se conserva el guardado.
- **C5 · Carrito lateral**: línea con `i.total ?? i.unit_price` (igual que el checkout) y total tomado de `cart.total` directo (antes `?? 0` → `$0.00`).

## 8. Archivos tocados

Creado: `src/lib/money.js`.
Editados: `src/components/ProductCard.jsx` (**CRLF conservado**, 0 LF sueltos), `src/pages/AccountPage.jsx` (**CRLF conservado**, 0 LF sueltos), `src/components/CaseCard.jsx`, `src/components/StorePanels.jsx`, `src/pages/CaseDetail.jsx`, `src/pages/ProductDetail.jsx`, `src/pages/Home.jsx`, `src/pages/LensProcess.jsx`, `src/pages/MedusaCheckout.jsx`, `src/pages/MyOrders.jsx`, `src/lib/seo.js` (estos, LF; no tenían CRLF). Edición por bytes con Python; verificado fin de línea antes/después. `Header.jsx` y el resto de archivos CRLF no se tocaron. No se tocó i18n (no hizo falta check-i18n; además `scripts/check-i18n.mjs` no existe en `/home/claude/store/scripts/`). `dist/` se regeneró con el build.

## 9. Pendientes para decisión del dueño (NO hechos)

- **P1 · Precio por variante/color**: tarjeta, ficha y asistente muestran el **mínimo** de las variantes (`priceOf`), pero el carrito cobra la variante del color elegido. Si algún color cuesta más, el cliente ve un número y paga otro. Corregirlo exige guardar el precio por color en `medusaCatalog.colorsOf` y mostrar «desde» o el del color: cambia lo que se muestra y no puedo comprobar los datos reales sin Medusa. Habría que revisar en Medusa si hay productos con variantes a precios distintos.
- **P2 · Total del asistente vs `/quote`**: el asistente enseña su cálculo local; el total de `POST /lens-config/quote` se pide y se descarta. Mostrar el del servidor (cuando corresponda a la selección actual) garantizaría lo que se cobra. No evidente: el propio código documenta que quedaba desfasado; requiere decidir qué enseñar mientras llega.
- **P3 · Checkout: línea de envío y total previo**: enseñar `cart.shipping_total` cuando ya hay método aplicado y no sumar `pend` en ese caso (lo de Medusa es lo que se cobra). Hoy solo difiere en casos límite (cambio de dirección/línea tras cotizar). Además, «Gratis» en vez de `$0.00` cuando la cotización es 0 (clave `checkout.free` ya existe).
- **P4 · Respaldo de catálogo**: con Medusa caído, la tienda enseña precios semilla (×3 del costo Capri, y números por hash para SKU/estuches sin lista) que nunca coinciden con lo que se cobra. Opciones: mostrar «Precio al agregar»/`—` en modo respaldo, o no mostrar catálogo. Es decisión de producto.
- **P5 · Matriz empaquetada de lentes** (`lensPricing.js`): se ve hasta que llega la matriz viva y si falla. Valorar ocultar precios hasta tener la viva.
- **P6 · Claves sin uso con precios** (`pdp.lensesFrom` «desde $6.95», `ShippingEstimator`, `DEFAULT_SHIPPING.zones/freeThreshold 59`): eliminar o corregir para que nadie las active por error.
- **P7 · Texto «Lo que ves ahí es exactamente lo que se cobra»** (`fi.ship.s2b`): válido solo si se resuelven P1–P3.
- **P8 · Impuesto**: no se ve impuesto hasta el checkout, y la montura sola puede llevarlo horneado en el precio del servidor (`metadata.tax_amount`, «Impuesto incluido»). Si es así, el precio de la tarjeta de montura sola ≠ lo que se cobra. No verificable aquí (no hay backend en el repo).

## 10. Qué se verificó de verdad y qué no

Verificado:
- `./node_modules/.bin/vite build` sin errores (antes y después de las ediciones).
- `lib/money.js` probado con node: `109.99→$109.99`, `0→$0.00`, `null/undefined/""/NaN→—`, `listPrice(0)→—`; compacto `90→$90`, `89.5→$89.50`, `6.95→$6.95`.
- `vite preview` + Playwright (Chromium), 390×844 y 1440×900, producto DC406, red externa bloqueada y Medusa simulada (mismo mecanismo que T06: ruta del carrito `cart_t08` devuelve un carrito de prueba; catálogo y matriz → 404 → semilla y matriz empaquetada). Resultado: tarjeta `$62.97`, ficha `$62.97`, asistente Montura `$62.97` + material `$200.00` + foto `+ $90.00` + AR `+ $80.00` = total y botón `$432.97`; carrito lateral (línea y total) `$432.97`; checkout subtotal/total `$432.97`, envío `—`. Sin errores de página. Capturas y `resultado.json` en `/home/claude/store/shots/t08/` (`{390x844,1440x900}-{1-tarjeta,2-ficha,3-asistente-resumen,4-carrito,5-checkout-resumen}.png`). Servidor cerrado por PID (11594); `pgrep` confirma que no queda ninguno.
- CRLF conservado en los dos archivos que lo tenían y se editaron.

NO verificado:
- Que el carrito mostrado coincida con lo que cobra el backend real: el carrito del test es un mock cuyos importes calculé yo (montura + matriz empaquetada). Demuestra formato y consistencia de pantallas, no el cálculo del servidor.
- Matriz viva, precios por variante, impuesto horneado, cotización de envío: no hay backend ni red; solo lectura de código.
- El estado «sin precio» (`—`) se probó a nivel de función, no renderizado con un producto real sin precio.
- Favoritos con precio vivo: compilado, no ejercitado en el navegador.
- Español probado en pantalla; el inglés no cambia (no se tocó texto).
