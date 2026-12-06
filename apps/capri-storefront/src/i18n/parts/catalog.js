// Diccionario de «Productos» (admin/CatalogManager.jsx + admin/BrandAccordion.jsx),
// la pantalla del grupo Comercial donde el dueño ve el catálogo agrupado en un
// acordeón por marca: cabecera que ya lo resume todo cerrada (logo, modelos,
// colores, rango de precio, costo medio y margen medio) y, dentro, una fila por
// modelo con SKU, colores, medidas, costo de proveedor, precio de venta y el
// interruptor de surtido.
//
// Español primero, inglés con las MISMAS claves (scripts/check-i18n.mjs falla si
// una existe en un idioma y no en el otro).
// ── Mapa del módulo (FD · 6-dic-2026) ──
// Contenido: 11 claves de texto (es y en llevan las mismas; lo comprueba scripts/check-i18n.mjs). Prefijos principales:
//            adm.help.* (7), adm.cm.* (4).
// Registro: se suma al diccionario del panel desde i18n/parts/index.js → i18n/adminDict.js (solo panel; la tienda tiene
//           su propio diccionario en i18n/translations.js).
// Ojo: no borrar claves a mano: varias se componen en código (`t(prefijo + estado)`); la lista de las posiblemente
//      dinámicas está en docs-final/PENDIENTES.md.

const es = {
  "adm.cm.intro":
    "Cada marca es un acordeón que ya se lee cerrado: modelos, colores, precio y margen. Dentro, una fila por modelo con su costo, su precio y si se vende en la tienda elegida.",

  // ── Alcance (el selector de tienda de la barra de arriba) ──
  "adm.cm.scope.needStore":
    "Los interruptores actúan sobre UNA tienda. Elige una arriba para habilitar o deshabilitar marcas y modelos en ella; «Descontinuar» sí afecta a todas.",

  // ── Buscador ──

  // ── Cabecera de la marca (resumen cerrado) ──

  // ── Columnas de la fila de modelo ──


  // ── Costo del proveedor (viene del servidor y se edita a mano) ──
  // El costo por tienda: la segunda capa, la misma que ya tienen los precios.
  // Con «Todas las tiendas» la fila edita el maestro; con una tienda elegida,
  // lo que paga ELLA, y lo que no maneja lo hereda del maestro.
  "adm.cm.costsOffline":
    "El servidor no dio los costos: se enseña la última lista de Capri guardada en el navegador y el costo no se puede editar hasta que vuelva.",
  "adm.cm.noCostHint":
    "Este modelo no tiene costo conocido: sin él no hay margen ni ganancia fiable. Ponlo a mano en el campo de al lado.",


  // ── Interruptor de surtido (expone o oculta en UNA tienda) ──

  // ── Estuches ──

  // ── Descontinuar (saca el modelo del catálogo entero) ──

  // ── Ayuda contextual (HelpTip topic="catalog.assortVsOff") ──
  "adm.help.catalog.assortVsOff.title": "Ocultar en una tienda vs. descontinuar",
  "adm.help.catalog.assortVsOff.short":
    "El interruptor oculta el modelo en UNA tienda. «Descontinuar» lo saca del catálogo entero, en todas.",
  "adm.help.catalog.assortVsOff.what":
    "Son dos cosas distintas que se confunden con facilidad. El interruptor de cada marca y de cada modelo es el SURTIDO de la tienda elegida arriba: decide qué puede vender ese mostrador, y nada más. «Descontinuar» cambia el producto en el catálogo: desaparece de la tienda en línea y de todos los mostradores a la vez.",
  "adm.help.catalog.assortVsOff.how":
    "Elige arriba la tienda sobre la que quieres decidir.\nApaga el interruptor de una marca para que esa tienda no venda ninguno de sus modelos; apaga el de un modelo para quitar solo ese.\nUn modelo manda sobre su marca: si apagas la marca y enciendes un modelo, ese modelo se vende.\nUsa «Descontinuar» solo cuando el modelo deja de existir para el negocio.",
  "adm.help.catalog.assortVsOff.why":
    "Una tienda pequeña no expone las ocho marcas, y una marca apagada también tapa los modelos que el sincronizador añada mañana (la regla se guarda por marca, no modelo a modelo). Descontinuar, en cambio, conserva el historial de ventas pero quita el modelo de todas partes: es la decisión grande.",
  "adm.help.catalog.assortVsOff.example":
    "Trendy es infantil y en el local del centro no se vende: apaga Trendy con la tienda del centro elegida. El modelo DC241 se rompió y el proveedor no lo repone: descontinúalo.",
  "adm.help.catalog.assortVsOff.pitfalls":
    "Con «Todas las tiendas» arriba los interruptores están apagados a propósito: no hay un surtido maestro, y escribir en todas de golpe no se puede deshacer.\nDescontinuar no se nota en los interruptores: el modelo simplemente deja de aparecer en la lista de la marca.",
};

const en = {
  "adm.cm.intro":
    "Each brand is an accordion that already reads closed: models, colours, price and margin. Inside, one row per model with its cost, its price and whether the chosen store sells it.",

  "adm.cm.scope.needStore":
    "The switches act on ONE store. Pick one above to show or hide brands and models in it; “Discontinue” does affect them all.",





  "adm.cm.costsOffline":
    "The server did not return the costs: the last Capri list kept in the browser is shown and the cost cannot be edited until it is back.",
  "adm.cm.noCostHint":
    "This model has no known cost: without it there is no reliable margin or profit. Set it by hand in the field next to it.",





  "adm.help.catalog.assortVsOff.title": "Hiding in one store vs. discontinuing",
  "adm.help.catalog.assortVsOff.short":
    "The switch hides the model in ONE store. “Discontinue” removes it from the whole catalog, everywhere.",
  "adm.help.catalog.assortVsOff.what":
    "They are two different things that are easy to mix up. The switch on each brand and each model is the ASSORTMENT of the store chosen above: it decides what that counter may sell, nothing else. “Discontinue” changes the product in the catalog: it disappears from the online store and from every counter at once.",
  "adm.help.catalog.assortVsOff.how":
    "Pick above the store you want to decide about.\nTurn a brand's switch off so that store sells none of its models; turn a model's switch off to remove just that one.\nA model wins over its brand: turn the brand off and one model on, and that model is sold.\nUse “Discontinue” only when the model stops existing for the business.",
  "adm.help.catalog.assortVsOff.why":
    "A small store does not carry all eight brands, and a brand turned off also covers the models the sync adds tomorrow (the rule is stored per brand, not model by model). Discontinuing, instead, keeps the sales history but removes the model everywhere: it is the big decision.",
  "adm.help.catalog.assortVsOff.example":
    "Trendy is for kids and the downtown shop does not sell it: turn Trendy off with the downtown store selected. Model DC241 broke and the supplier will not restock it: discontinue it.",
  "adm.help.catalog.assortVsOff.pitfalls":
    "With “All stores” above the switches are off on purpose: there is no master assortment, and writing to every store at once cannot be undone.\nDiscontinuing does not show up on the switches: the model simply stops appearing in its brand's list.",
};

export default { es, en };
