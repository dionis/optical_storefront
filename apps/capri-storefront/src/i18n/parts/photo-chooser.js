// «Fotocromático» (paso 2 de tratamientos) en la tienda online:
// components/PhotoChooser.jsx, dentro del flujo de receta /recetas/:slug.
// Petición del dueño (4-dic-2026): «si selecciona gris se ponga gris y si
// selecciona marrón se ponga el marrón, y multilingüe». Los nombres de color
// salen de PHOTO_COLORS (data/lensPricing.js), no de aquí.
// ── Mapa del módulo (FD · 6-dic-2026) ──
// Contenido: 19 claves de texto (es y en llevan las mismas; lo comprueba scripts/check-i18n.mjs). Prefijos principales:
//            lens.px.* (19).
// Registro: se suma al diccionario del panel desde i18n/parts/index.js → i18n/adminDict.js (solo panel; la tienda tiene
//           su propio diccionario en i18n/translations.js).
// Lo usan: components/PhotoChooser.jsx, pages/LensProcess.jsx
// Ojo: no borrar claves a mano: varias se componen en código (`t(prefijo + estado)`); la lista de las posiblemente
//      dinámicas está en docs-final/PENDIENTES.md.
export default {
  es: {
    "lens.px.title": "Lentes que se adaptan a la luz",
    "lens.px.sub": "Se oscurecen solos al aire libre y se aclaran en interiores.",
    "lens.px.indoor": "En interiores · transparentes",
    "lens.px.sun": "Al sol · oscuros",
    "lens.px.sceneAlt": "Montura con lentes fotocromáticos de color {c}: transparentes en interiores y oscuros al sol",
    "lens.px.benefits": "Beneficios",
    "lens.px.b1": "Se oscurecen con la luz del sol",
    "lens.px.b2": "Protección UV integrada",
    "lens.px.b3": "Mayor comodidad visual",
    "lens.px.b4": "Prácticos para todo el día",
    "lens.px.options": "Opciones de fotocromático",
    "lens.px.none": "Ninguno",
    "lens.px.noneDesc": "Sin tecnología fotocromática.",
    "lens.px.included": "Incluido",
    "lens.px.famDesc": "Se oscurecen con la luz del sol y se aclaran en interiores.",
    "lens.px.colors": "Colores disponibles",
    "lens.px.na": "No disponible para este lente",
    // T16: fotocromático en bifocal solo en el rango de fábrica (los números vienen del servidor).
    "lens.px.bifocalRule": "En bifocales, el fotocromático solo está disponible sin cilindro, con esfera de {sphMin} a {sphMax} y adición hasta {addMax}.",
    "lens.px.removed": "Quitamos el fotocromático de tu selección. En bifocales solo está disponible sin cilindro, con esfera de {sphMin} a {sphMax} y adición hasta {addMax}.",
  },
  en: {
    "lens.px.title": "Lenses that adapt to the light",
    "lens.px.sub": "They darken on their own outdoors and clear up indoors.",
    "lens.px.indoor": "Indoors · clear",
    "lens.px.sun": "In the sun · dark",
    "lens.px.sceneAlt": "Frame with {c} photochromic lenses: clear indoors and dark in the sun",
    "lens.px.benefits": "Benefits",
    "lens.px.b1": "Darken in sunlight",
    "lens.px.b2": "Built-in UV protection",
    "lens.px.b3": "Greater visual comfort",
    "lens.px.b4": "Practical all day long",
    "lens.px.options": "Photochromic options",
    "lens.px.none": "None",
    "lens.px.noneDesc": "No photochromic technology.",
    "lens.px.included": "Included",
    "lens.px.famDesc": "They darken in sunlight and clear up indoors.",
    "lens.px.colors": "Available colors",
    "lens.px.na": "Not available for this lens",
    "lens.px.bifocalRule": "On bifocals, photochromic is only available with no cylinder, a sphere from {sphMin} to {sphMax} and an addition up to {addMax}.",
    "lens.px.removed": "We removed the photochromic from your selection. On bifocals it is only available with no cylinder, a sphere from {sphMin} to {sphMax} and an addition up to {addMax}.",
  },
};
