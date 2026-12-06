// «Antirreflejo» (paso 1 de tratamientos) en la tienda online:
// components/ArChooser.jsx, dentro del flujo de receta /recetas/:slug.
// Petición del dueño (4-dic-2026). Los nombres y precios de los tratamientos
// salen del catálogo del panel, no de aquí; las líneas descriptivas, de
// data/lensEducation.js. Los beneficios y usos solo dicen lo que ese texto respalda.
// ── Mapa del módulo (FD · 6-dic-2026) ──
// Contenido: 33 claves de texto (es y en llevan las mismas; lo comprueba scripts/check-i18n.mjs). Prefijos principales:
//            lens.ax.* (33).
// Registro: se suma al diccionario del panel desde i18n/parts/index.js → i18n/adminDict.js (solo panel; la tienda tiene
//           su propio diccionario en i18n/translations.js).
// Lo usan: components/ArChooser.jsx
// Ojo: no borrar claves a mano: varias se componen en código (`t(prefijo + estado)`); la lista de las posiblemente
//      dinámicas está en docs-final/PENDIENTES.md.
export default {
  es: {
    "lens.ax.title": "Antirreflejo",
    "lens.ax.sub": "Menos reflejos y más nitidez en tus lentes.",
    "lens.ax.without": "Sin antirreflejo · más reflejo",
    "lens.ax.with": "Con antirreflejo · más claridad",
    "lens.ax.sceneAlt": "Montura partida: a la izquierda el lente sin antirreflejo con reflejos y brillo, a la derecha el lente con antirreflejo, más claro",
    "lens.ax.benefits": "Beneficios",
    "lens.ax.options": "Opciones de antirreflejo para tu lente",
    "lens.ax.none": "Ninguno",
    "lens.ax.noneDesc": "Sin tratamiento antirreflejo.",
    "lens.ax.included": "Incluido",
    "lens.ax.uses": "Ideal para",
    "lens.ax.bBlue": "Filtra parte de la luz azul de las pantallas",
    "lens.ax.bFatigue": "Pensado para quien siente fatiga visual",
    "lens.ax.bScreens": "Para muchas horas frente a pantallas",
    "lens.ax.bUv": "Protección UV añadida",
    "lens.ax.bGlare": "Menos reflejos y brillos molestos",
    "lens.ax.bClear": "Mejor visión y mejor estética",
    "lens.ax.bDaily": "Ideal para uso diario y conducción",
    "lens.ax.bScratch": "Máxima resistencia a rayaduras",
    "lens.ax.bRepel": "Repele agua, polvo y huellas",
    "lens.ax.bLast": "Lentes que lucen bien y duran más",
    "lens.ax.bGen1": "Menos reflejos, más nitidez",
    "lens.ax.bGen2": "Mejor aspecto del lente en fotos y videollamadas",
    "lens.ax.bGen3": "Más comodidad al conducir de noche",
    "lens.ax.uComputer": "Ideal para computadora",
    "lens.ax.uScreens": "Uso diario de pantallas",
    "lens.ax.uFatigue": "Para la fatiga visual",
    "lens.ax.uUv": "Protección UV adicional",
    "lens.ax.uDaily": "Uso diario",
    "lens.ax.uDriving": "Conducción",
    "lens.ax.uValue": "Mejor costo-beneficio",
    "lens.ax.uClean": "Fácil de limpiar",
    "lens.ax.uDurable": "Mayor durabilidad",
  },
  en: {
    "lens.ax.title": "Anti-reflective",
    "lens.ax.sub": "Less glare and sharper vision through your lenses.",
    "lens.ax.without": "No anti-reflective · more glare",
    "lens.ax.with": "With anti-reflective · more clarity",
    "lens.ax.sceneAlt": "Split frame: on the left the lens without anti-reflective, with glare and shine; on the right the lens with anti-reflective, clearer",
    "lens.ax.benefits": "Benefits",
    "lens.ax.options": "Anti-reflective options for your lens",
    "lens.ax.none": "None",
    "lens.ax.noneDesc": "No anti-reflective treatment.",
    "lens.ax.included": "Included",
    "lens.ax.uses": "Ideal for",
    "lens.ax.bBlue": "Filters some of the blue light from screens",
    "lens.ax.bFatigue": "Made for anyone who feels eye strain",
    "lens.ax.bScreens": "For long hours in front of screens",
    "lens.ax.bUv": "Added UV protection",
    "lens.ax.bGlare": "Less glare and annoying shine",
    "lens.ax.bClear": "Better vision and better looks",
    "lens.ax.bDaily": "Ideal for daily use and driving",
    "lens.ax.bScratch": "Top scratch resistance",
    "lens.ax.bRepel": "Repels water, dust and fingerprints",
    "lens.ax.bLast": "Lenses that look good and last longer",
    "lens.ax.bGen1": "Less glare, sharper vision",
    "lens.ax.bGen2": "Better-looking lenses in photos and video calls",
    "lens.ax.bGen3": "More comfort when driving at night",
    "lens.ax.uComputer": "Ideal for computer work",
    "lens.ax.uScreens": "Everyday screen use",
    "lens.ax.uFatigue": "For eye strain",
    "lens.ax.uUv": "Extra UV protection",
    "lens.ax.uDaily": "Everyday use",
    "lens.ax.uDriving": "Driving",
    "lens.ax.uValue": "Best value",
    "lens.ax.uClean": "Easy to clean",
    "lens.ax.uDurable": "Longer lasting",
  },
};
