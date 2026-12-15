// Privacidad. Fuentes: fi.upload.s4b (receta = dato de salud), fi.contact.*,
// fi.rx.* y lo que el código hace de verdad (checkout, cuenta, probador, reseñas,
// referidos). NO se promete ningún plazo de conservación ni de borrado, no se
// citan leyes y no se afirma que «no vendemos datos»: eso no está en las fuentes.
export default {
  es: {
    summary: [
      { icon: "candado", big: "Dato de salud", text: "Tu receta la usa el equipo del laboratorio para fabricar tus lentes. La lectura automática la hace un servicio externo de inteligencia artificial." },
      { icon: "tarjeta", big: "Stripe", text: "Tu tarjeta se escribe en el formulario del procesador de pagos, no en nuestras páginas." },
      { icon: "camara", big: "Tú decides", text: "La cámara se usa solo en el probador y la medición, y solo si la activas tú." },
      { icon: "escudo", big: "Sin publicidad", text: "No cargamos herramientas de analítica ni de publicidad de terceros." },
    ],
    visual: {
      kind: "data",
      title: "Qué dato, para qué y quién lo ve",
      intro: "Cada fila es un tipo de dato que puedes darnos. Verás que casi todo lo decides tú, paso a paso.",
      cols: { what: "Qué dato", why: "Para qué", who: "Quién lo ve" },
      rows: [
        { icon: "usuario", title: "Tu contacto", eg: "Correo, nombre y teléfono", why: "Procesar tu pedido y avisarte de su avance, si lo activas.", who: ["El equipo de la tienda"] },
        { icon: "pin", title: "Tu dirección de entrega", eg: "Calle, ciudad, estado y código postal", why: "Calcular el envío y entregar tu pedido.", who: ["El equipo de la tienda", "FedEx, para entregar"], note: "Mientras la escribes, un servicio de autocompletado recibe lo que tecleas." },
        { icon: "documento", title: "Tu receta", eg: "La foto, los valores (SPH, CYL, EJE, ADD, DIP) y para quién es", why: "Fabricar exactamente los lentes que indicó tu optometrista.", who: ["El equipo del laboratorio", "Servicio de lectura automática (IA)"], note: "Es un dato de salud: se guarda en almacenamiento privado, con enlaces temporales de acceso. Si eliges la lectura automática, la foto pasa por un servicio externo de inteligencia artificial que extrae los valores.", strong: true },
        { icon: "tarjeta", title: "Tu pago", eg: "Número de tarjeta y datos de facturación", why: "Cobrar tu compra.", who: ["El procesador de pagos (Stripe)"], note: "El formulario de Stripe se rellena con el nombre y la dirección que ya diste, para ahorrarte tiempo." },
        { icon: "camara", title: "Tus fotos del probador", eg: "Foto de frente y de perfil, y las medidas que salen de ellas", why: "Mostrarte cómo te quedan los espejuelos y medir tu DIP y tus alturas.", who: ["Tu navegador, donde se detecta tu rostro", "El servicio de medición con IA, cuando pides medir", "El equipo de la tienda, si el resultado se guarda"], note: "Si pruebas para otra persona, el nombre que escribas se guarda junto al resultado." },
        { icon: "estrella", title: "Tus reseñas", eg: "Nombre, calificación, texto y hasta 3 fotos; opcionalmente correo y teléfono", why: "Publicar tu opinión sobre un producto.", who: ["Todos ven: nombre, texto, fotos y fecha", "Solo la tienda: correo, teléfono y tus preferencias de avisos"] },
        { icon: "chat", title: "Tus mensajes de soporte", eg: "Lo que escribes y el pedido al que se refiere", why: "Resolver tu caso.", who: ["El equipo de la tienda"] },
        { icon: "enlace", title: "Enlace de vendedor", eg: "El código del vendedor o promotor del enlace por el que llegaste", why: "Acreditarle la venta si compras.", who: ["El equipo de la tienda", "El vendedor o promotor, que solo ve tus iniciales"] },
      ],
    },
    sections: [
      { id: "datos", title: "Qué datos usamos y para qué", paras: [
        "Usamos lo necesario para que tu compra funcione: tus datos de contacto y de entrega, tu receta, tu pago y, si decides usarlo, el probador. La tabla de arriba lo resume.",
        "Puedes comprar como invitado, sin crear una cuenta. Si creas una, guardamos tu correo, tu nombre y tu teléfono para mostrarte tus pedidos.",
        "Para ver tus pedidos te enviamos un enlace seguro a tu correo; después, tu navegador lo recuerda para que no tengas que pedirlo otra vez.",
      ] },
      { id: "receta", title: "Tu receta es un dato de salud", paras: [
        "La receta es un dato de salud: se guarda en **almacenamiento privado**, con enlaces temporales de acceso, y **la usa el equipo del laboratorio** para fabricar tus lentes. Si eliges la lectura automática, la foto pasa por un servicio externo de inteligencia artificial que extrae los valores. No la usamos para publicidad.",
        "Nuestro sistema lee la foto de tu receta y pre-llena los valores. Tú revisas cada uno y lo confirmas antes de pagar; nada se fabrica sin tu confirmación.",
        "Mientras armas tu pedido, los valores que escribes (no la foto) pueden quedar guardados en tu navegador para que no los pierdas. Se borran cuando el pedido queda confirmado, o solos a los 7 días si dejas la compra a medias. En un equipo compartido, si abandonas la compra, bórralos al terminar; en [Cookies y almacenamiento](/politicas/cookies) te explicamos cómo.",
      ], callout: "Si no tienes la distancia interpupilar (DIP) en tu receta, puedes medirla con tu cámara. Esa medición usa tus fotos como se explica en la siguiente sección." },
      { id: "camara", title: "Cámara y fotos del probador", paras: [
        "El probador y la medición te piden permiso para usar tu cámara; también puedes subir tus fotos. La detección de tu rostro ocurre en tu propio navegador.",
        "Cuando pides la medición, tus fotos de frente y de perfil viajan al servicio de medición con IA de la tienda, que calcula tu DIP y tus alturas. El resultado —la foto de frente con la montura y las medidas— puede guardarse para que el equipo de la tienda lo vea.",
        "Si pides que te avisemos cuando termine la medición, usamos el correo o el WhatsApp que indiques para avisarte.",
        "Tus fotos y los resultados de las últimas pruebas se guardan en tu navegador solo mientras la pestaña esté abierta.",
      ] },
      { id: "terceros", title: "Servicios externos que intervienen", type: "parties", paras: [] },
      { id: "control", title: "Lo que tú controlas", paras: [], bullets: [
        "Puedes decir que no al permiso de cámara, o subir fotos en su lugar.",
        "Eliges si quieres recibir avisos de tu pedido por correo y por SMS.",
        "Las ofertas por correo o SMS al dejar una reseña son opcionales.",
        "Puedes borrar lo que tu navegador guarda de esta tienda. Al cerrar sesión se borran de tu navegador tu cuenta y tu sesión de pedidos.",
        "Si tienes preguntas sobre tus datos, escríbenos desde la [ventana de contacto](#contact).",
      ] },
      { id: "esta-pagina", title: "Sobre esta página", paras: [
        "La fecha «Actualizado el» de arriba indica la última revisión de esta política. Si algo de lo que ves aquí no coincide con lo que te pide la tienda, avísanos desde la [ventana de contacto](#contact).",
      ] },
    ],
    faq: [
      { q: "¿Quién puede ver mi receta?", a: "El equipo del laboratorio, para fabricar tus lentes. La receta es un dato de salud: se guarda en almacenamiento privado, con enlaces temporales de acceso. Si usas la lectura automática, la foto pasa por un servicio externo de inteligencia artificial que extrae los valores." },
      { q: "¿Guardan los datos de mi tarjeta?", a: "Tu tarjeta se escribe en el formulario del procesador de pagos (Stripe). En tu navegador, esta tienda nunca guarda datos de pago." },
      { q: "¿Usan analítica o publicidad de terceros?", a: "En esta versión del sitio no cargamos herramientas de analítica ni de publicidad de terceros. Los únicos servicios externos que intervienen son los de la sección «Servicios externos que intervienen». Aparte, la tienda cuenta en su propio servidor, de forma anónima, las páginas vistas y algunos pasos de la compra (ver un producto, añadir al carrito, empezar el pago, buscar): no usa cookies ni identificadores en tu navegador, no guarda tu dirección IP y no incluye tu nombre, tu receta ni lo que escribes. Si tu navegador tiene activado «No rastrear» o Global Privacy Control, no se envía nada." },
      { q: "¿Qué pasa con las fotos que uso en el probador?", a: "Tu rostro se detecta en tu navegador. Si pides la medición, tus fotos de frente y de perfil llegan al servicio de medición con IA de la tienda, y el resultado puede guardarse para que lo vea el equipo. En tu navegador, las fotos duran solo lo que dura la pestaña." },
      { q: "¿Quién ve mi reseña?", a: "Todos ven tu nombre, tu texto, tus fotos y la fecha. Tu correo y tu teléfono, si los das, solo los ve la tienda." },
      { q: "¿Cómo pregunto por mis datos?", a: "Escríbenos desde la [ventana de contacto](#contact)." },
    ],
  },
  en: {
    summary: [
      { icon: "candado", big: "Health data", text: "Your prescription is used by the lab team to craft your lenses. Automatic reading is done by an outside artificial-intelligence service." },
      { icon: "tarjeta", big: "Stripe", text: "Your card is typed into the payment processor's form, not into our pages." },
      { icon: "camara", big: "Your call", text: "The camera is used only in the try-on and measuring, and only if you turn it on." },
      { icon: "escudo", big: "No ads", text: "We do not load third-party analytics or advertising tools." },
    ],
    visual: {
      kind: "data",
      title: "What data, what for and who sees it",
      intro: "Each row is a kind of data you may give us. You will see that you decide almost all of it, step by step.",
      cols: { what: "What data", why: "What for", who: "Who sees it" },
      rows: [
        { icon: "usuario", title: "Your contact details", eg: "Email, name and phone", why: "To process your order and keep you posted on its progress, if you opt in.", who: ["The store team"] },
        { icon: "pin", title: "Your delivery address", eg: "Street, city, state and ZIP code", why: "To calculate shipping and deliver your order.", who: ["The store team", "FedEx, to deliver"], note: "While you type it, an address autocomplete service receives what you type." },
        { icon: "documento", title: "Your prescription", eg: "The photo, the values (SPH, CYL, AXIS, ADD, PD) and who it is for", why: "To craft exactly the lenses your optometrist prescribed.", who: ["The lab team", "Automatic reading service (AI)"], note: "It is health data: it is stored privately, behind temporary access links. If you choose automatic reading, the photo goes through an outside artificial-intelligence service that extracts the values.", strong: true },
        { icon: "tarjeta", title: "Your payment", eg: "Card number and billing details", why: "To charge your purchase.", who: ["The payment processor (Stripe)"], note: "Stripe's form is filled in with the name and address you already gave, to save you time." },
        { icon: "camara", title: "Your try-on photos", eg: "A front and a side photo, and the measurements taken from them", why: "To show you how the glasses look on you and to measure your PD and heights.", who: ["Your browser, where your face is detected", "The AI measuring service, when you ask to measure", "The store team, if the result is saved"], note: "If you try on for someone else, the name you type is saved with the result." },
        { icon: "estrella", title: "Your reviews", eg: "Name, rating, text and up to 3 photos; optionally email and phone", why: "To publish your opinion about a product.", who: ["Everyone sees: name, text, photos and date", "Only the store: email, phone and your notice preferences"] },
        { icon: "chat", title: "Your support messages", eg: "What you write and the order it refers to", why: "To solve your case.", who: ["The store team"] },
        { icon: "enlace", title: "Seller link", eg: "The code of the seller or promoter whose link brought you here", why: "To credit them the sale if you buy.", who: ["The store team", "The seller or promoter, who sees only your initials"] },
      ],
    },
    sections: [
      { id: "datos", title: "What data we use and what for", paras: [
        "We use what is needed for your purchase to work: your contact and delivery details, your prescription, your payment and, if you choose to use it, the try-on. The table above sums it up.",
        "You can buy as a guest, without creating an account. If you create one, we keep your email, name and phone to show you your orders.",
        "To show you your orders we email you a secure link; after that, your browser remembers it so you do not have to ask for it again.",
      ] },
      { id: "receta", title: "Your prescription is health data", paras: [
        "A prescription is health data: it is stored in **private storage**, behind temporary access links, and **the lab team uses it** to craft your lenses. If you choose automatic reading, the photo goes through an outside artificial-intelligence service that extracts the values. We do not use it for advertising.",
        "Our system reads the photo of your prescription and pre-fills the values. You review each one and confirm it before paying; nothing is crafted without your confirmation.",
        "While you build your order, the values you type (not the photo) may stay saved in your browser so you do not lose them. They are erased once your order is confirmed, or on their own after 7 days if you leave the purchase half-done. On a shared device, if you abandon a purchase, clear them when you finish; [Cookies & storage](/politicas/cookies) explains how.",
      ], callout: "If your prescription does not include your pupillary distance (PD), you can measure it with your camera. That measuring uses your photos as explained in the next section." },
      { id: "camara", title: "Camera and try-on photos", paras: [
        "The try-on and the measuring ask your permission to use your camera; you can also upload your photos. Your face is detected in your own browser.",
        "When you ask to measure, your front and side photos travel to the store's AI measuring service, which calculates your PD and heights. The result —the front photo with the frame and the measurements— may be saved so the store team can see it.",
        "If you ask us to notify you when the measuring is done, we use the email or WhatsApp you give to notify you.",
        "Your photos and the results of your latest tries stay in your browser only while the tab is open.",
      ] },
      { id: "terceros", title: "Outside services involved", type: "parties", paras: [] },
      { id: "control", title: "What you control", paras: [], bullets: [
        "You can say no to the camera permission, or upload photos instead.",
        "You choose whether to receive order notices by email and by SMS.",
        "Offers by email or SMS when you leave a review are optional.",
        "You can clear what your browser keeps from this store. When you sign out, your account and your order session are removed from your browser.",
        "If you have questions about your data, write to us from the [contact window](#contact).",
      ] },
      { id: "esta-pagina", title: "About this page", paras: [
        "The “Updated” date above marks the last review of this policy. If something you read here does not match what the store asks of you, tell us from the [contact window](#contact).",
      ] },
    ],
    faq: [
      { q: "Who can see my prescription?", a: "The lab team, to craft your lenses. A prescription is health data: it is stored privately, behind temporary access links. If you use automatic reading, the photo goes through an outside artificial-intelligence service that extracts the values." },
      { q: "Do you keep my card details?", a: "Your card is typed into the payment processor's form (Stripe). In your browser, this store never saves payment data." },
      { q: "Do you use third-party analytics or advertising?", a: "In this version of the site we do not load third-party analytics or advertising tools. The only outside services involved are those in the “Outside services involved” section. Separately, the store counts on its own server, anonymously, page views and a few shopping steps (viewing a product, adding to the cart, starting checkout, searching): it uses no cookies or identifiers in your browser, does not store your IP address and never includes your name, your prescription or anything you type. If your browser has “Do Not Track” or Global Privacy Control turned on, nothing is sent." },
      { q: "What happens to the photos I use in the try-on?", a: "Your face is detected in your browser. If you ask to measure, your front and side photos reach the store's AI measuring service, and the result may be saved for the team to see. In your browser, the photos last only as long as the tab does." },
      { q: "Who sees my review?", a: "Everyone sees your name, text, photos and date. Your email and phone, if you give them, are seen only by the store." },
      { q: "How do I ask about my data?", a: "Write to us from the [contact window](#contact)." },
    ],
  },
};
