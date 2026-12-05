// Aviso de salud visual. Fuente: fi.rx.s4b y fi.upload.s3b/s2b (guía informativa,
// receta de menos de dos años, visitar primero al optometrista si hay cambios de
// visión, dolores de cabeza o receta antigua; tú confirmas cada valor). No se
// añade ningún síntoma ni consejo clínico que no esté ahí.
export default {
  es: {
    summary: [
      { icon: "info", big: "Informativo", text: "Las guías de la tienda son informativas y no sustituyen el consejo de un profesional de la salud visual." },
      { icon: "calendario", big: "< 2 años", text: "Usa una receta de menos de dos años." },
      { icon: "verificado", big: "Tú confirmas", text: "La lectura automática pre-llena tu receta; tú revisas y confirmas cada valor." },
      { icon: "ojo", big: "Primero, tu optometrista", text: "Si notas cambios de visión o dolores de cabeza, o tu receta es antigua." },
    ],
    visual: {
      kind: "health",
      title: "Cuándo ir primero a tu optometrista",
      boxIntro: "Visita primero a tu optometrista si te pasa alguna de estas cosas:",
      triggers: [
        { icon: "ojo", title: "Notas cambios en tu visión", text: "Ves distinto que antes." },
        { icon: "aviso", title: "Tienes dolores de cabeza", text: "Consulta primero a tu optometrista." },
        { icon: "calendario", title: "Tu receta es antigua", text: "Usa una receta de menos de dos años." },
      ],
      note: "Esta tienda fabrica tus lentes con la receta que te dio tu optometrista. Las guías no sustituyen su consejo.",
    },
    sections: [
      { id: "guias", title: "Las guías son informativas", paras: [
        "Las guías de {brand} —cómo leer tu receta, cómo elegir tu montura, qué significa cada medida— son informativas. **No sustituyen el consejo de un profesional de la salud visual.**",
      ] },
      { id: "receta", title: "Tu receta", paras: [
        "Usa una receta de menos de dos años. Si notas cambios de visión, dolores de cabeza o tu receta es antigua, visita primero a tu optometrista.",
        "Fabricamos tus lentes con la receta que confirmas, para que sean exactamente los que tu optometrista indicó.",
      ] },
      { id: "lectura", title: "La lectura automática", paras: [
        "Cuando subes la foto de tu receta, nuestro sistema la lee y te pre-llena SPH, CYL, EJE, ADD y DIP. Es una ayuda, no un dato ya verificado.",
        "Por eso **tú revisas cada valor y lo confirmas antes de pagar**: tú tienes la última palabra sobre cada número, y nada se fabrica sin tu confirmación.",
      ] },
      { id: "dip", title: "La distancia interpupilar (DIP)", paras: [
        "Si tu receta no incluye la DIP, nuestro medidor con IA la calcula con tu cámara, con corrección de cerca a lejos para que el valor sea el correcto para ver de lejos. También la revisas y la confirmas tú.",
      ] },
      { id: "probador", title: "El probador virtual", paras: [
        "El probador te da una idea de cómo te quedaría una montura; es una simulación visual.",
      ] },
      { id: "garantia", title: "Si tus lentes no corresponden con tu receta", paras: [
        "La garantía de 30 días cubre los lentes que no corresponden con la receta confirmada. Mira cómo reclamar en [Garantía y devoluciones](/politicas/garantia-y-devoluciones) o escríbenos desde la [ventana de contacto](#contact).",
      ] },
    ],
    faq: [
      { q: "¿Las guías de la tienda reemplazan a mi optometrista?", a: "No. Son informativas y no sustituyen el consejo de un profesional de la salud visual." },
      { q: "¿Qué hago si mi receta tiene más de dos años?", a: "Usa una receta de menos de dos años. Si la tuya es antigua, visita primero a tu optometrista." },
      { q: "¿Qué pasa si la lectura automática se equivoca?", a: "Por eso la revisas: puedes corregir cualquier valor, y nada se fabrica hasta que lo confirmas tú." },
      { q: "No tengo mi DIP en la receta, ¿qué hago?", a: "Nuestro medidor con IA la calcula con tu cámara en un minuto, con corrección de cerca a lejos. Revisa el valor y confírmalo." },
      { q: "¿Quién decide qué lentes necesito?", a: "Tu optometrista. Nosotros fabricamos los lentes con la receta que confirmas." },
    ],
  },
  en: {
    summary: [
      { icon: "info", big: "Informational", text: "The store's guides are informational and do not replace the advice of an eye-care professional." },
      { icon: "calendario", big: "< 2 years", text: "Use a prescription under two years old." },
      { icon: "verificado", big: "You confirm", text: "The automatic reading pre-fills your prescription; you review and confirm every value." },
      { icon: "ojo", big: "Optometrist first", text: "If you notice vision changes or headaches, or your prescription is old." },
    ],
    visual: {
      kind: "health",
      title: "When to see your optometrist first",
      boxIntro: "See your optometrist first if any of these happens to you:",
      triggers: [
        { icon: "ojo", title: "You notice changes in your vision", text: "You see differently than before." },
        { icon: "aviso", title: "You have headaches", text: "Check with your optometrist first." },
        { icon: "calendario", title: "Your prescription is old", text: "Use a prescription under two years old." },
      ],
      note: "This store crafts your lenses with the prescription your optometrist gave you. The guides do not replace their advice.",
    },
    sections: [
      { id: "guias", title: "The guides are informational", paras: [
        "{brand}'s guides —how to read your prescription, how to choose your frame, what each measurement means— are informational. **They do not replace the advice of an eye-care professional.**",
      ] },
      { id: "receta", title: "Your prescription", paras: [
        "Use a prescription under two years old. If you notice vision changes, headaches or your prescription is old, see your optometrist first.",
        "We craft your lenses with the prescription you confirm, so they are exactly what your optometrist prescribed.",
      ] },
      { id: "lectura", title: "The automatic reading", paras: [
        "When you upload a photo of your prescription, our system reads it and pre-fills SPH, CYL, AXIS, ADD and PD. It is a help, not an already verified value.",
        "That is why **you review every value and confirm it before paying**: you have the final say on every number, and nothing is crafted without your confirmation.",
      ] },
      { id: "dip", title: "Pupillary distance (PD)", paras: [
        "If your prescription does not include your PD, our AI tool measures it with your camera, with near-to-far correction so the value is right for distance vision. You review and confirm it too.",
      ] },
      { id: "probador", title: "The virtual try-on", paras: [
        "The try-on gives you an idea of how a frame would look on you; it is a visual simulation.",
      ] },
      { id: "garantia", title: "If your lenses do not match your prescription", paras: [
        "The 30-day guarantee covers lenses that do not match the confirmed prescription. See how to claim in [Guarantee & returns](/politicas/garantia-y-devoluciones) or write to us from the [contact window](#contact).",
      ] },
    ],
    faq: [
      { q: "Do the store's guides replace my optometrist?", a: "No. They are informational and do not replace the advice of an eye-care professional." },
      { q: "What do I do if my prescription is more than two years old?", a: "Use a prescription under two years old. If yours is old, see your optometrist first." },
      { q: "What if the automatic reading gets something wrong?", a: "That is why you review it: you can correct any value, and nothing is crafted until you confirm it." },
      { q: "My prescription has no PD. What do I do?", a: "Our AI tool measures it with your camera in a minute, with near-to-far correction. Review the value and confirm it." },
      { q: "Who decides which lenses I need?", a: "Your optometrist. We craft the lenses with the prescription you confirm." },
    ],
  },
};
