// Envíos y entregas. Cada afirmación sale de fi.ship.* / fi.contact.* (textos del
// dueño) o de lo que el código hace (rastreo por número de pedido en /my-orders).
// Marcado ligero en los textos: **negrita**, [texto](/ruta) y [texto](#contact)
// (abre la ventana de contacto). {brand} = nombre de la tienda.
export default {
  es: {
    summary: [
      { icon: "matraz", big: "≈ 10", unit: "días hábiles", text: "En nuestro laboratorio, si tu pedido lleva receta." },
      { icon: "camion", big: "≈ 4", unit: "días", text: "De transporte con FedEx, desde que sale tu paquete." },
      { icon: "pin", big: "EE. UU.", text: "Por ahora enviamos solo dentro de Estados Unidos." },
      { icon: "recibo", big: "A la vista", text: "El costo del envío aparece en el checkout antes de pagar." },
    ],
    visual: {
      kind: "timeline",
      title: "El recorrido de tu pedido",
      intro: "Así avanza un pedido con receta, desde que lo confirmas hasta que llega a tu puerta.",
      steps: [
        { icon: "verificado", title: "Pedido confirmado", text: "Tu pedido queda confirmado y empieza su recorrido. Puedes seguirlo desde Mi cuenta." },
        { icon: "matraz", title: "En laboratorio", chip: "≈ 10 días hábiles", text: "Si lleva receta, fabricamos tus lentes en nuestro laboratorio." },
        { icon: "camion", title: "Enviado con FedEx", chip: "≈ 4 días", text: "El paquete sale con FedEx y pasa a «en camino» hasta llegar a ti." },
        { icon: "caja", title: "Entregado", chip: "Empieza tu garantía", text: "Llega a tu puerta. Desde ese día cuentan tus 30 días de garantía." },
      ],
      note: "Los tiempos son aproximados. El plazo de entrega de FedEx para tu dirección lo ves en el checkout.",
    },
    sections: [
      { id: "donde", title: "Dónde enviamos", paras: [
        "Por ahora enviamos **solo dentro de Estados Unidos**, siempre con **FedEx**.",
        "Cuando escribes tu dirección en el checkout, ves el costo y el plazo de entrega de FedEx para tu pedido.",
      ] },
      { id: "costo", title: "Cuánto cuesta el envío", paras: [
        "El costo del envío se muestra en el checkout **antes de pagar**, con el desglose de cada mensajería.",
        "El total final, con envío e impuestos, se confirma antes de pagar.",
      ] },
      { id: "tiempos", title: "Cuánto tarda", paras: [
        "Los lentes con receta se fabrican en nuestro laboratorio en unos **10 días hábiles**. Después sale el envío, y FedEx llega en unos **4 días**.",
        "El plazo de FedEx para tu dirección aparece en el checkout.",
      ] },
      { id: "seguimiento", title: "Cómo seguir tu pedido", paras: [
        "Sigue cada etapa —confirmado, en laboratorio, enviado, en camino, entregado— desde [Mi cuenta](/cuenta).",
        "Si lo activas, te avisamos por correo y SMS en cada cambio.",
        "También puedes consultar un pedido con su número y tu correo, sin iniciar sesión, en [Mis pedidos](/my-orders).",
      ] },
      { id: "cancelar", title: "Si necesitas cancelar", paras: [
        "La cancelación se solicita desde tus pedidos y aplica según la política de la tienda. Si el paquete ya salió, se gestiona como devolución cuando lo recibes.",
        "El detalle de cancelaciones, devoluciones y garantía está en [Garantía y devoluciones](/politicas/garantia-y-devoluciones).",
      ] },
      { id: "ayuda", title: "Si necesitas ayuda", paras: [
        "Escríbenos desde la [ventana de contacto](#contact) o abre un caso desde tu pedido en Mi cuenta. Respondemos en 24–48 horas hábiles, y los pedidos en camino tienen prioridad.",
      ] },
    ],
    faq: [
      { q: "¿Envían fuera de Estados Unidos?", a: "Por ahora no: enviamos solo dentro de Estados Unidos, siempre con FedEx." },
      { q: "¿Cuánto cuesta el envío?", a: "Lo ves en el checkout antes de pagar, con el desglose de cada mensajería. El total final, con envío e impuestos, se confirma antes de pagar." },
      { q: "¿Cuánto tarda en llegar un pedido con receta?", a: "Unos 10 días hábiles de laboratorio y, después, unos 4 días de FedEx. En el checkout ves el plazo de FedEx para tu dirección." },
      { q: "¿Cómo sé en qué etapa va mi pedido?", a: "Desde [Mi cuenta](/cuenta) ves cada etapa: confirmado, en laboratorio, enviado, en camino y entregado. Si lo activas, te avisamos por correo y SMS en cada cambio." },
      { q: "¿Puedo cancelar si mi pedido ya salió?", a: "La cancelación se solicita desde tus pedidos. Si el paquete ya salió, se gestiona como devolución cuando lo recibes. Más detalles en [Garantía y devoluciones](/politicas/garantia-y-devoluciones)." },
    ],
  },
  en: {
    summary: [
      { icon: "matraz", big: "≈ 10", unit: "business days", text: "In our lab, if your order includes a prescription." },
      { icon: "camion", big: "≈ 4", unit: "days", text: "In transit with FedEx, from the moment your package leaves." },
      { icon: "pin", big: "U.S. only", text: "For now we ship only within the United States." },
      { icon: "recibo", big: "Up front", text: "The shipping cost shows at checkout before you pay." },
    ],
    visual: {
      kind: "timeline",
      title: "Your order's journey",
      intro: "This is how an order with a prescription moves, from confirmation to your door.",
      steps: [
        { icon: "verificado", title: "Order confirmed", text: "Your order is confirmed and starts its journey. You can follow it from My account." },
        { icon: "matraz", title: "In the lab", chip: "≈ 10 business days", text: "If it has a prescription, we craft your lenses in our lab." },
        { icon: "camion", title: "Shipped with FedEx", chip: "≈ 4 days", text: "The package leaves with FedEx and shows as “in transit” until it reaches you." },
        { icon: "caja", title: "Delivered", chip: "Your guarantee starts", text: "It arrives at your door. From that day your 30-day guarantee counts." },
      ],
      note: "Times are approximate. You see FedEx's delivery time for your address at checkout.",
    },
    sections: [
      { id: "donde", title: "Where we ship", paras: [
        "For now we ship **only within the United States**, always with **FedEx**.",
        "When you enter your address at checkout, you see the FedEx cost and delivery time for your order.",
      ] },
      { id: "costo", title: "What shipping costs", paras: [
        "The shipping cost shows at checkout **before you pay**, itemized per carrier.",
        "The final total, with shipping and taxes, is confirmed before you pay.",
      ] },
      { id: "tiempos", title: "How long it takes", paras: [
        "Prescription lenses are crafted in our lab in about **10 business days**. Then the package ships, and FedEx arrives in about **4 days**.",
        "FedEx's delivery time for your address shows at checkout.",
      ] },
      { id: "seguimiento", title: "How to follow your order", paras: [
        "Follow every stage —confirmed, in lab, shipped, in transit, delivered— from [My account](/cuenta).",
        "If you opt in, we notify you by email and SMS on every change.",
        "You can also look up an order with its number and your email, without signing in, in [My orders](/my-orders).",
      ] },
      { id: "cancelar", title: "If you need to cancel", paras: [
        "Cancellation is requested from your orders and applies per store policy. If the package already left, it is handled as a return when you receive it.",
        "The details on cancellations, returns and the guarantee are in [Guarantee & returns](/politicas/garantia-y-devoluciones).",
      ] },
      { id: "ayuda", title: "If you need help", paras: [
        "Write to us from the [contact window](#contact) or open a case from your order in My account. We reply within 24–48 business hours, and orders in transit get priority.",
      ] },
    ],
    faq: [
      { q: "Do you ship outside the United States?", a: "Not for now: we ship only within the United States, always with FedEx." },
      { q: "How much does shipping cost?", a: "You see it at checkout before you pay, itemized per carrier. The final total, with shipping and taxes, is confirmed before you pay." },
      { q: "How long does an order with a prescription take to arrive?", a: "About 10 business days in the lab and then about 4 days with FedEx. At checkout you see FedEx's delivery time for your address." },
      { q: "How do I know what stage my order is at?", a: "From [My account](/cuenta) you see every stage: confirmed, in lab, shipped, in transit and delivered. If you opt in, we notify you by email and SMS on every change." },
      { q: "Can I cancel if my order already shipped?", a: "Cancellation is requested from your orders. If the package already left, it is handled as a return when you receive it. More details in [Guarantee & returns](/politicas/garantia-y-devoluciones)." },
    ],
  },
};
