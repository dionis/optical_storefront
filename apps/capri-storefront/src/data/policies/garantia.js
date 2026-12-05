// Garantía de 30 días, devoluciones y cancelaciones. Fuente: fi.gar.*, fi.ship.s4b,
// fi.contact.* y dos textos del propio flujo de pedidos (orders.cancelWarnLab,
// orders.cancelBlocked.completed). No se promete ningún plazo de reembolso: la
// política publicada no lo fija (ver «pendiente» en el informe).
export default {
  es: {
    summary: [
      { icon: "escudo", big: "30 días", text: "De garantía desde que te llega el pedido." },
      { icon: "chat", big: "24–48 h", unit: "hábiles", text: "Es lo que tardamos en responder tu reclamo." },
      { icon: "verificado", big: "Sin costo", text: "Si el problema está cubierto, lo resolvemos sin costo para ti." },
      { icon: "tarjeta", big: "Mismo medio", text: "Si hay reembolso, vuelve por el mismo medio de pago de tu compra." },
    ],
    visual: {
      kind: "coverage",
      title: "Qué cubre tu garantía",
      intro: "Todos los espejuelos tienen 30 días de garantía desde que te llegan.",
      yesTitle: "Qué cubre",
      yes: [
        "Defectos de fabricación de la montura o de los lentes",
        "Lentes que no corresponden con la receta confirmada",
        "Fallos de montaje del laboratorio",
      ],
      noTitle: "Qué no cubre",
      no: [
        "Golpes y caídas",
        "Rayones por el uso",
        "Calor extremo o productos químicos",
        "Pérdida de la montura",
      ],
      foot: "Los ajustes normales de varillas y plaquetas los puede hacer cualquier óptica local.",
      claimTitle: "Cómo reclamar",
      claim: [
        { icon: "usuario", title: "Entra a Mi cuenta", text: "Con tu correo: te llega un enlace seguro, sin contraseñas." },
        { icon: "recibo", title: "Abre tu pedido", text: "Elige el pedido que tiene el problema." },
        { icon: "chat", title: "Crea un caso de soporte", text: "Cuéntanos qué pasó, con fotos si es posible." },
        { icon: "reloj", title: "Te respondemos", text: "En 24–48 horas hábiles." },
      ],
      resolveTitle: "Cómo se resuelve",
      resolveIntro: "Según el caso, una de estas tres vías:",
      resolve: [
        { icon: "ajustes", title: "Reparación", text: "Arreglamos lo que falló." },
        { icon: "caja", title: "Reemplazo", text: "El reemplazo por defecto de fabricación corre por nuestra cuenta." },
        { icon: "reembolso", title: "Reembolso", text: "Tu dinero vuelve por el mismo medio de pago de la compra." },
      ],
    },
    sections: [
      { id: "garantia", title: "La garantía de 30 días", paras: [
        "Todos los espejuelos tienen **30 días de garantía desde que te llegan**. Queremos que los estrenes con tranquilidad.",
      ] },
      { id: "cubre", title: "Qué cubre", paras: [
        "Si ocurre alguno de estos casos, lo resolvemos sin costo para ti:",
      ], bullets: [
        "Defectos de fabricación de la montura o de los lentes.",
        "Lentes que no corresponden con la receta confirmada.",
        "Fallos de montaje del laboratorio.",
      ] },
      { id: "no-cubre", title: "Qué no cubre", paras: [
        "La garantía no cubre:",
      ], bullets: [
        "Golpes y caídas.",
        "Rayones por el uso.",
        "Exposición a calor extremo o a productos químicos.",
        "La pérdida de la montura.",
      ], after: "Los ajustes normales de varillas y plaquetas los puede hacer cualquier óptica local." },
      { id: "reclamar", title: "Cómo reclamar", paras: [
        "Entra a [Mi cuenta](/cuenta) con tu correo (te llega un enlace seguro, sin contraseñas), abre el pedido y crea un caso de soporte contando qué pasó, con fotos si es posible.",
        "Te respondemos en 24–48 horas hábiles.",
      ] },
      { id: "resolver", title: "Cómo se resuelve", paras: [
        "Según el caso: **reparación, reemplazo o reembolso**. El reemplazo por defecto de fabricación corre por nuestra cuenta.",
        "Tu dinero vuelve por el mismo medio de pago de la compra.",
      ] },
      { id: "cancelar", title: "Cancelaciones y devoluciones", paras: [
        "La cancelación se solicita desde tus pedidos y aplica según la política de la tienda. Si el paquete ya salió, se gestiona como devolución cuando lo recibes. Cualquier caso se abre desde el mismo panel de tus pedidos.",
        "Si tus lentes ya están en producción con tu graduación, cancelar significa que ese trabajo se pierde.",
        "Si tu pedido ya está cerrado y quieres gestionar una devolución, escríbenos desde la [ventana de contacto](#contact).",
      ] },
    ],
    faq: [
      { q: "¿Desde cuándo cuentan los 30 días?", a: "Desde que te llega el pedido, es decir, desde la entrega." },
      { q: "Mis lentes no corresponden con mi receta, ¿qué hago?", a: "Está cubierto: la garantía incluye los lentes que no corresponden con la receta confirmada. Entra a [Mi cuenta](/cuenta), abre el pedido y crea un caso de soporte." },
      { q: "¿La garantía cubre un rayón o una caída?", a: "No. No cubre golpes, caídas ni rayones por el uso, ni la exposición a calor extremo o productos químicos." },
      { q: "¿Cómo recibo mi dinero si hay un reembolso?", a: "Vuelve por el mismo medio de pago que usaste en la compra." },
      { q: "¿Pueden ajustarme la montura?", a: "Los ajustes normales de varillas y plaquetas los puede hacer cualquier óptica local." },
      { q: "¿Puedo cancelar mi pedido?", a: "La cancelación se solicita desde tus pedidos y aplica según la política de la tienda. Si el paquete ya salió, se gestiona como devolución cuando lo recibes." },
    ],
  },
  en: {
    summary: [
      { icon: "escudo", big: "30 days", text: "Of guarantee from the day your order arrives." },
      { icon: "chat", big: "24–48 h", unit: "business", text: "That is how long we take to reply to your claim." },
      { icon: "verificado", big: "No cost", text: "If the problem is covered, we fix it at no cost to you." },
      { icon: "tarjeta", big: "Same method", text: "If there is a refund, it goes back to the payment method you used." },
    ],
    visual: {
      kind: "coverage",
      title: "What your guarantee covers",
      intro: "Every pair of glasses has a 30-day guarantee from the day it arrives.",
      yesTitle: "What it covers",
      yes: [
        "Manufacturing defects in the frame or lenses",
        "Lenses that do not match the confirmed prescription",
        "Lab assembly faults",
      ],
      noTitle: "What it does not cover",
      no: [
        "Impacts and drops",
        "Scratches from use",
        "Extreme heat or chemicals",
        "Losing the frame",
      ],
      foot: "Routine temple and nose-pad adjustments can be done at any local optician.",
      claimTitle: "How to claim",
      claim: [
        { icon: "usuario", title: "Go to My account", text: "With your email: you get a secure link, no passwords." },
        { icon: "recibo", title: "Open your order", text: "Pick the order that has the problem." },
        { icon: "chat", title: "Create a support case", text: "Tell us what happened, with photos if possible." },
        { icon: "reloj", title: "We reply", text: "Within 24–48 business hours." },
      ],
      resolveTitle: "How it is resolved",
      resolveIntro: "Depending on the case, one of these three ways:",
      resolve: [
        { icon: "ajustes", title: "Repair", text: "We fix what failed." },
        { icon: "caja", title: "Replacement", text: "Replacements for manufacturing defects are on us." },
        { icon: "reembolso", title: "Refund", text: "Your money goes back to the payment method you used." },
      ],
    },
    sections: [
      { id: "garantia", title: "The 30-day guarantee", paras: [
        "Every pair of glasses has a **30-day guarantee from the day it arrives**. We want you to enjoy them with peace of mind.",
      ] },
      { id: "cubre", title: "What it covers", paras: [
        "If any of these happens, we fix it at no cost to you:",
      ], bullets: [
        "Manufacturing defects in the frame or lenses.",
        "Lenses that do not match the confirmed prescription.",
        "Lab assembly faults.",
      ] },
      { id: "no-cubre", title: "What it does not cover", paras: [
        "The guarantee does not cover:",
      ], bullets: [
        "Impacts and drops.",
        "Scratches from use.",
        "Exposure to extreme heat or chemicals.",
        "Losing the frame.",
      ], after: "Routine temple and nose-pad adjustments can be done at any local optician." },
      { id: "reclamar", title: "How to claim", paras: [
        "Sign in to [My account](/cuenta) with your email (you get a secure link, no passwords), open the order and create a support case telling us what happened, with photos if possible.",
        "We reply within 24–48 business hours.",
      ] },
      { id: "resolver", title: "How it is resolved", paras: [
        "Depending on the case: **repair, replacement or refund**. Replacements for manufacturing defects are on us.",
        "Your money goes back to the payment method you used for the purchase.",
      ] },
      { id: "cancelar", title: "Cancellations and returns", paras: [
        "Cancellation is requested from your orders and applies per store policy. If the package already left, it is handled as a return when you receive it. Any case is opened from the same orders panel.",
        "If your lenses are already in production with your prescription, canceling means that work is lost.",
        "If your order is already closed and you want to arrange a return, write to us from the [contact window](#contact).",
      ] },
    ],
    faq: [
      { q: "When do the 30 days start?", a: "From the day your order arrives, that is, from delivery." },
      { q: "My lenses do not match my prescription. What do I do?", a: "It is covered: the guarantee includes lenses that do not match the confirmed prescription. Sign in to [My account](/cuenta), open the order and create a support case." },
      { q: "Does the guarantee cover a scratch or a drop?", a: "No. It does not cover impacts, drops or scratches from use, nor exposure to extreme heat or chemicals." },
      { q: "How do I get my money if there is a refund?", a: "It goes back to the same payment method you used for the purchase." },
      { q: "Can you adjust my frame?", a: "Routine temple and nose-pad adjustments can be done at any local optician." },
      { q: "Can I cancel my order?", a: "Cancellation is requested from your orders and applies per store policy. If the package already left, it is handled as a return when you receive it." },
    ],
  },
};
