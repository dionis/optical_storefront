// Términos de compra. Sin razón social, dirección, ley aplicable ni límites de
// responsabilidad: no están en las fuentes (ver «pendiente» en el informe de T04).
// Todo lo afirmado sale de fi.ship/fi.gar/fi.upload/fi.rx/fi.contact, del tenant
// (moneda USD) o del flujo real (compra como invitado, desglose del checkout).
export default {
  es: {
    summary: [
      { icon: "usuario", big: "Sin cuenta", text: "Puedes comprar como invitado, sin crear una cuenta." },
      { icon: "dolar", big: "USD", text: "Los precios se muestran en dólares estadounidenses." },
      { icon: "recibo", big: "Antes de pagar", text: "Ves el total, con el envío y los impuestos desglosados, antes de pagar." },
      { icon: "escudo", big: "30 días", text: "De garantía desde la entrega." },
    ],
    visual: {
      kind: "steps",
      title: "Tu compra, paso a paso",
      intro: "Qué haces tú y qué hacemos nosotros en cada momento.",
      you: "Tú",
      us: "{brand}",
      steps: [
        { icon: "espejuelos", title: "Eliges tus espejuelos", you: "Eliges montura, lentes y tratamientos. Puedes probártelos en el probador virtual.", us: "Te mostramos las opciones de cada modelo, con su precio." },
        { icon: "documento", title: "Confirmas tu receta", you: "Subes la foto de tu receta o escribes los valores, y revisas cada número. Usa una receta de menos de dos años.", us: "Pre-llenamos los valores con una lectura automática. Nada se fabrica sin tu confirmación." },
        { icon: "tarjeta", title: "Revisas el total y pagas", you: "Pagas en el formulario del procesador de pagos.", us: "Te mostramos el total antes de pagar, con el envío y los impuestos desglosados." },
        { icon: "camion", title: "Fabricamos y enviamos", you: "Sigues tu pedido desde Mi cuenta.", us: "Fabricamos tus lentes en unos 10 días hábiles y enviamos con FedEx, solo dentro de Estados Unidos." },
        { icon: "escudo", title: "Recibes y estrenas", you: "Si algo cubierto falla, lo reclamas desde Mi cuenta dentro de tus 30 días.", us: "Respondemos en 24–48 horas hábiles y lo resolvemos con reparación, reemplazo o reembolso." },
      ],
    },
    sections: [
      { id: "alcance", title: "Qué son estos términos", paras: [
        "Explican cómo funciona comprar en {brand}: qué pasa en cada paso y qué se compromete cada parte. Se completan con [Envíos y entregas](/politicas/envios), [Garantía y devoluciones](/politicas/garantia-y-devoluciones) y [Privacidad](/politicas/privacidad).",
      ] },
      { id: "pedido", title: "Tu pedido", paras: [
        "Puedes comprar como invitado, sin crear una cuenta. Si prefieres, también puedes crear una.",
        "Para ver tus pedidos te enviamos un enlace seguro a tu correo; después, tu navegador lo recuerda.",
      ] },
      { id: "precios", title: "Precios y pago", paras: [
        "Los precios se muestran en dólares estadounidenses (USD).",
        "En el checkout ves el desglose —subtotal, envío, impuestos y descuentos, si los hay— antes de pagar. El total final, con envío e impuestos, se confirma antes de pagar.",
        "Tu tarjeta se escribe en el formulario del procesador de pagos.",
      ] },
      { id: "receta", title: "Tu receta y tus lentes", paras: [
        "Los lentes con receta se fabrican con los valores que **tú confirmas**. Antes de pagar revisa cada número: tú tienes la última palabra.",
        "Usa una receta de menos de dos años. Si notas cambios de visión, dolores de cabeza o tu receta es antigua, visita primero a tu optometrista.",
        "Si cancelas cuando tus lentes ya están en producción con tu graduación, ese trabajo se pierde.",
        "Las guías de la tienda son informativas; lee el [Aviso de salud visual](/politicas/aviso-de-salud).",
      ] },
      { id: "envio", title: "Envío y entrega", paras: [
        "Enviamos solo dentro de Estados Unidos, con FedEx. Los lentes con receta se fabrican en unos 10 días hábiles y FedEx llega en unos 4 días. Todo el detalle está en [Envíos y entregas](/politicas/envios).",
      ] },
      { id: "garantia", title: "Garantía, devoluciones y cancelaciones", paras: [
        "Todos los espejuelos tienen 30 días de garantía desde que te llegan. Qué cubre, cómo reclamar y cómo cancelar está en [Garantía y devoluciones](/politicas/garantia-y-devoluciones).",
      ] },
      { id: "resenas", title: "Reseñas que publicas", paras: [
        "Si publicas una reseña, tu nombre, tu texto, tus fotos y la fecha se muestran a todos. Tu correo y tu teléfono, si los das, no.",
        "Puedes editar o borrar tu reseña desde el mismo navegador donde la escribiste.",
      ] },
      { id: "cambios", title: "Sobre esta página", paras: [
        "La fecha «Actualizado el» de arriba indica la última revisión de estos términos. Si tienes dudas, escríbenos desde la [ventana de contacto](#contact).",
      ] },
    ],
    faq: [
      { q: "¿Necesito una cuenta para comprar?", a: "No. Puedes comprar como invitado. Para ver tus pedidos, te enviamos un enlace seguro a tu correo." },
      { q: "¿En qué moneda están los precios?", a: "En dólares estadounidenses (USD)." },
      { q: "¿Dónde veo cuánto pagaré por el envío?", a: "En el checkout, antes de pagar. El total final, con envío e impuestos, se confirma antes de pagar." },
      { q: "¿Qué pasa si mi receta tiene más de dos años?", a: "Usa una receta de menos de dos años. Si la tuya es antigua, o notas cambios de visión o dolores de cabeza, visita primero a tu optometrista." },
      { q: "¿Puedo cancelar mi pedido?", a: "La cancelación se solicita desde tus pedidos y aplica según la política de la tienda. Si el paquete ya salió, se gestiona como devolución cuando lo recibes." },
      { q: "¿Envían fuera de Estados Unidos?", a: "Por ahora no: enviamos solo dentro de Estados Unidos, con FedEx." },
    ],
  },
  en: {
    summary: [
      { icon: "usuario", big: "No account", text: "You can buy as a guest, without creating an account." },
      { icon: "dolar", big: "USD", text: "Prices are shown in U.S. dollars." },
      { icon: "recibo", big: "Before paying", text: "You see the total, with shipping and taxes itemized, before you pay." },
      { icon: "escudo", big: "30 days", text: "Of guarantee from delivery." },
    ],
    visual: {
      kind: "steps",
      title: "Your purchase, step by step",
      intro: "What you do and what we do at each moment.",
      you: "You",
      us: "{brand}",
      steps: [
        { icon: "espejuelos", title: "You choose your glasses", you: "You pick the frame, lenses and treatments. You can try them on in the virtual try-on.", us: "We show you the options for each model, with their price." },
        { icon: "documento", title: "You confirm your prescription", you: "You upload a photo of your prescription or type the values, and review every number. Use a prescription under two years old.", us: "We pre-fill the values with an automatic reading. Nothing is crafted without your confirmation." },
        { icon: "tarjeta", title: "You review the total and pay", you: "You pay in the payment processor's form.", us: "We show you the total before you pay, with shipping and taxes itemized." },
        { icon: "camion", title: "We craft and ship", you: "You follow your order from My account.", us: "We craft your lenses in about 10 business days and ship with FedEx, within the United States only." },
        { icon: "escudo", title: "You receive and enjoy", you: "If something covered fails, you claim it from My account within your 30 days.", us: "We reply within 24–48 business hours and resolve it with a repair, a replacement or a refund." },
      ],
    },
    sections: [
      { id: "alcance", title: "What these terms are", paras: [
        "They explain how buying at {brand} works: what happens at each step and what each side commits to. They go together with [Shipping & delivery](/politicas/envios), [Guarantee & returns](/politicas/garantia-y-devoluciones) and [Privacy](/politicas/privacidad).",
      ] },
      { id: "pedido", title: "Your order", paras: [
        "You can buy as a guest, without creating an account. If you prefer, you can also create one.",
        "To show you your orders we email you a secure link; after that, your browser remembers it.",
      ] },
      { id: "precios", title: "Prices and payment", paras: [
        "Prices are shown in U.S. dollars (USD).",
        "At checkout you see the breakdown —subtotal, shipping, taxes and discounts, if any— before you pay. The final total, with shipping and taxes, is confirmed before you pay.",
        "Your card is typed into the payment processor's form.",
      ] },
      { id: "receta", title: "Your prescription and your lenses", paras: [
        "Prescription lenses are crafted with the values **you confirm**. Before paying, review every number: you have the final say.",
        "Use a prescription under two years old. If you notice vision changes, headaches or your prescription is old, see your optometrist first.",
        "If you cancel when your lenses are already in production with your prescription, that work is lost.",
        "The store's guides are informational; read the [Vision health notice](/politicas/aviso-de-salud).",
      ] },
      { id: "envio", title: "Shipping and delivery", paras: [
        "We ship only within the United States, with FedEx. Prescription lenses are crafted in about 10 business days and FedEx arrives in about 4 days. All the detail is in [Shipping & delivery](/politicas/envios).",
      ] },
      { id: "garantia", title: "Guarantee, returns and cancellations", paras: [
        "Every pair of glasses has a 30-day guarantee from the day it arrives. What it covers, how to claim and how to cancel is in [Guarantee & returns](/politicas/garantia-y-devoluciones).",
      ] },
      { id: "resenas", title: "Reviews you publish", paras: [
        "If you publish a review, your name, text, photos and date are shown to everyone. Your email and phone, if you give them, are not.",
        "You can edit or delete your review from the same browser where you wrote it.",
      ] },
      { id: "cambios", title: "About this page", paras: [
        "The “Updated” date above marks the last review of these terms. If you have questions, write to us from the [contact window](#contact).",
      ] },
    ],
    faq: [
      { q: "Do I need an account to buy?", a: "No. You can buy as a guest. To see your orders, we email you a secure link." },
      { q: "What currency are prices in?", a: "U.S. dollars (USD)." },
      { q: "Where do I see what I will pay for shipping?", a: "At checkout, before you pay. The final total, with shipping and taxes, is confirmed before you pay." },
      { q: "What if my prescription is more than two years old?", a: "Use a prescription under two years old. If yours is old, or you notice vision changes or headaches, see your optometrist first." },
      { q: "Can I cancel my order?", a: "Cancellation is requested from your orders and applies per store policy. If the package already left, it is handled as a return when you receive it." },
      { q: "Do you ship outside the United States?", a: "Not for now: we ship only within the United States, with FedEx." },
    ],
  },
};
