// Cookies y almacenamiento del navegador. TODO sale de leer el código
// (grep localStorage|sessionStorage|document.cookie): la tienda no escribe
// cookies propias; guarda en localStorage/sessionStorage. Cada tarjeta lleva el
// nombre técnico real de la clave. Duraciones: solo las que fija el código
// (24 h del pago pendiente, 45 min de las fotos del probador, 30 días por defecto
// del referido); el resto «hasta que borres los datos del sitio».
// Insignias: necessary / preference / other (referido y contador local no son ni lo uno ni lo otro).
export default {
  es: {
    summary: [
      { icon: "galleta", big: "0", unit: "cookies propias", text: "Esta tienda no crea cookies propias: guarda lo que necesita en el almacenamiento de tu navegador." },
      { icon: "almacen", big: "14", unit: "elementos", text: "Es todo lo que guarda en tu navegador, y está explicado abajo, uno por uno." },
      { icon: "tarjeta", big: "0", unit: "datos de pago", text: "Nunca guardamos datos de pago en tu navegador." },
      { icon: "escudo", big: "Sin publicidad", text: "No cargamos herramientas de analítica ni de publicidad de terceros." },
    ],
    visual: {
      kind: "storage",
      title: "Qué guarda esta tienda en tu navegador",
      intro: "Cada tarjeta es un elemento real, con su nombre técnico, para qué sirve y cuánto dura.",
      filterAria: "Filtrar por tipo",
      all: "Todas",
      whereLabel: "Dónde",
      keysLabel: "Nombre técnico",
      keepsLabel: "Cuánto dura",
      tipLabel: "Consejo",
      items: [
        { badge: "necessary", icon: "carrito", name: "Tu carrito", why: "Guarda el identificador de tu carrito para que no se vacíe al recargar o volver más tarde.", where: "localStorage", keys: ["oer_medusa_cart"], keeps: "Hasta que completes el pedido o borres los datos del sitio." },
        { badge: "necessary", icon: "reloj", name: "Pago por confirmar", why: "Si tu pago se confirmó pero el pedido aún no se creó (por ejemplo, cerraste la pestaña), esta marca ayuda a recuperarlo. Solo guarda el número del carrito y la hora; nunca datos de pago.", where: "localStorage", keys: ["oer_pending_order"], keeps: "Se descarta al confirmarse el pedido o pasadas 24 horas." },
        { badge: "necessary", icon: "llave", name: "Sesión de pedidos", why: "Recuerda que ya comprobaste tu correo, para que veas tus pedidos sin pedir otro enlace.", where: "localStorage", keys: ["oer_order_access"], keeps: "Hasta que caduque la sesión que emite el servidor, o hasta que cierres sesión." },
        { badge: "necessary", icon: "usuario", name: "Tu cuenta", why: "Si creas una cuenta o inicias sesión, recuerda tu correo (y tu nombre y tu teléfono, si los diste) para mostrarte como conectado.", where: "localStorage", keys: ["oer_user"], keeps: "Hasta que cierres sesión." },
        { badge: "necessary", icon: "estrella", name: "Reseñas que escribiste", why: "Una clave que demuestra que tú escribiste una reseña, para que puedas editarla o borrarla desde este navegador.", where: "localStorage", keys: ["oer_review_tokens"], keeps: "Hasta que borres los datos del sitio; sin ella ya no podrás editar esa reseña." },
        { badge: "necessary", icon: "ajustes", name: "Actualizaciones de la tienda", why: "Evita recargas en bucle cuando hay una versión nueva de la tienda y apunta qué versión del almacenamiento usas.", where: "localStorage y sessionStorage", keys: ["oer_storage_version", "oer_chunk_reload", "oer_build_reload_attempt"], keeps: "La versión, hasta que borres los datos del sitio; las marcas de recarga, mientras la pestaña esté abierta." },
        { badge: "preference", icon: "idioma", name: "Idioma", why: "Recuerda si ves la tienda en español o en inglés.", where: "localStorage", keys: ["oer_lang"], keeps: "Hasta que lo cambies o borres los datos del sitio." },
        { badge: "preference", icon: "corazon", name: "Favoritos", why: "Guarda tu lista de favoritos.", where: "localStorage", keys: ["oer_fav"], keeps: "Hasta que los quites o borres los datos del sitio." },
        { badge: "preference", icon: "sonido", name: "Sonidos", why: "Recuerda si silenciaste los sonidos suaves de la tienda.", where: "localStorage", keys: ["oer_sfx_muted"], keeps: "Hasta que lo cambies o borres los datos del sitio." },
        { badge: "preference", icon: "espejuelos", name: "Tu progreso de compra", why: "Recuerda lo que ya elegiste en el asistente de lentes (tipo de lente, material, tratamientos y, si los escribiste, los valores de tu receta y el nombre de la persona) y los datos de contacto y de dirección del checkout, para que no tengas que repetirlos. Nunca guarda datos de pago ni la foto de tu receta.", where: "localStorage", keys: ["rl_lens_<producto>", "rl_checkout_form", "rl_checkout_notify", "rl_whofor", "rl_whofor_name", "rl_resume"], keeps: "Hasta que terminas la compra: al confirmarse el pedido se borra. Si la dejas a medias, la receta, el nombre del paciente y los datos del checkout se borran solos a los 7 días.", tip: "Si abandonas la compra en un equipo compartido, borra los datos del sitio al terminar." },
        { badge: "preference", icon: "camara", name: "Probador virtual", why: "Recuerda qué probador tenías abierto y guarda tus fotos de frente y de perfil y los resultados para que no repitas la prueba. También lleva la cuenta de las pruebas de la sesión.", where: "localStorage y sessionStorage", keys: ["rubi.tryon.open.v1", "rubi.tryon.face.v3", "rubi.tryon.results.v3", "rubi.tryon.gen.v3", "rubi.tryon.attempts.v1"], keeps: "Las fotos y los resultados duran lo que la pestaña y caducan a los 45 minutos; el probador abierto se recuerda hasta que lo cierres." },
        { badge: "preference", icon: "foto", name: "Aspecto y portada", why: "Recuerda los colores y el logo de la tienda y el último orden de la portada, para que la página abra sin parpadeos.", where: "localStorage y sessionStorage", keys: ["tenant_brand_v1", "web_showcase_v1", "web_showcase_seed_v1"], keeps: "Se actualiza en cada visita; el orden al azar dura lo que la pestaña." },
        { badge: "other", icon: "enlace", name: "Enlace de vendedor", why: "Si llegaste por el enlace de un vendedor o promotor, guarda su código para acreditarle la venta si compras.", where: "localStorage y sessionStorage", keys: ["rl_ref", "rl_ref_sid"], keeps: "Hasta que venza el plazo de ese enlace (por defecto, 30 días)." },
        { badge: "other", icon: "navegador", name: "Contador de visitas", why: "Cuenta, solo dentro de tu navegador, cuántas veces entras, ves un producto, lo añades al carrito o lo marcas como favorito. No se envía a ningún servidor ni a terceros.", where: "localStorage y sessionStorage", keys: ["oer_daily", "oer_access_logged"], keeps: "Hasta que borres los datos del sitio." },
      ],
    },
    sections: [
      { id: "que-es", title: "Cookies y almacenamiento, en palabras simples", paras: [
        "Las cookies y el almacenamiento del navegador son pequeños espacios donde una página guarda datos en tu dispositivo. **localStorage** se queda hasta que lo borras; **sessionStorage** se borra al cerrar la pestaña.",
      ] },
      { id: "tienda", title: "Lo que hace esta tienda", paras: [
        "Esta tienda **no crea cookies propias**: guarda lo que necesita en el almacenamiento de tu navegador, y todo está explicado en las tarjetas de arriba.",
        "En esta versión del sitio no cargamos herramientas de analítica ni de publicidad de terceros. El contador de visitas se queda en tu navegador y no se envía a ningún sitio. Aparte, la tienda cuenta en su propio servidor, de forma anónima, las páginas vistas y algunos pasos de la compra (ver un producto, añadir al carrito, empezar el pago, buscar): no usa cookies ni identificadores en tu navegador, no guarda tu dirección IP y no incluye tu nombre, tu receta ni lo que escribes. Si tu navegador tiene activado «No rastrear» o Global Privacy Control, no se envía nada.",
        "Los datos de pago nunca se guardan en tu navegador.",
      ] },
      { id: "terceros", title: "Servicios externos", type: "parties", paras: [
        "Los servicios de esta lista son de terceros y funcionan con sus propias reglas: lo que ellos guarden en tu navegador no lo controla esta tienda. Consulta sus avisos si quieres saber más.",
      ] },
      { id: "borrar", title: "Cómo borrar lo guardado", paras: [
        "Puedes borrar los datos del sitio desde la configuración de tu navegador (busca «cookies y datos de sitios»).",
        "Si lo haces, tu navegador olvidará tu carrito guardado, tu idioma, tus favoritos y tu sesión de pedidos; para volver a ver tus pedidos, pediremos un enlace nuevo a tu correo.",
        "Cerrar sesión desde [Mi cuenta](/cuenta) borra de tu navegador tu cuenta y tu sesión de pedidos.",
        "En un equipo compartido, además de cerrar sesión, borra los datos del sitio al terminar, sobre todo si escribiste tu receta o tus datos de entrega.",
      ] },
    ],
    faq: [
      { q: "¿Esta tienda usa cookies?", a: "No crea cookies propias. Guarda lo que necesita en el almacenamiento de tu navegador (localStorage y sessionStorage), y todo está explicado arriba." },
      { q: "¿Se guarda mi receta en mi navegador?", a: "Los valores que escribes en el asistente de lentes pueden quedar guardados en tu navegador (no la foto de la receta) para que no los pierdas. Se quedan hasta que borres los datos del sitio; en un equipo compartido, bórralos al terminar." },
      { q: "¿Se guarda mi tarjeta?", a: "No. Tu tarjeta se escribe en el formulario del procesador de pagos, y en tu navegador esta tienda nunca guarda datos de pago." },
      { q: "¿Mis fotos del probador se quedan guardadas?", a: "Solo en la pestaña: tus fotos y los resultados duran mientras la pestaña esté abierta y caducan a los 45 minutos." },
      { q: "¿Cómo lo borro todo?", a: "Desde la configuración de tu navegador, borra los datos de este sitio. Si solo quieres salir de tu cuenta, usa «cerrar sesión» en [Mi cuenta](/cuenta)." },
    ],
  },
  en: {
    summary: [
      { icon: "galleta", big: "0", unit: "own cookies", text: "This store does not create its own cookies: it keeps what it needs in your browser's storage." },
      { icon: "almacen", big: "14", unit: "items", text: "That is everything it keeps in your browser, explained below, one by one." },
      { icon: "tarjeta", big: "0", unit: "payment data", text: "We never save payment data in your browser." },
      { icon: "escudo", big: "No ads", text: "We do not load third-party analytics or advertising tools." },
    ],
    visual: {
      kind: "storage",
      title: "What this store keeps in your browser",
      intro: "Each card is a real item, with its technical name, what it is for and how long it lasts.",
      filterAria: "Filter by type",
      all: "All",
      whereLabel: "Where",
      keysLabel: "Technical name",
      keepsLabel: "How long",
      tipLabel: "Tip",
      items: [
        { badge: "necessary", icon: "carrito", name: "Your cart", why: "Keeps your cart's identifier so it does not empty when you reload or come back later.", where: "localStorage", keys: ["oer_medusa_cart"], keeps: "Until you complete the order or clear the site data." },
        { badge: "necessary", icon: "reloj", name: "Payment to confirm", why: "If your payment was confirmed but the order was not created yet (for example, you closed the tab), this mark helps recover it. It only holds the cart number and the time; never payment data.", where: "localStorage", keys: ["oer_pending_order"], keeps: "Dropped once the order is confirmed or after 24 hours." },
        { badge: "necessary", icon: "llave", name: "Orders session", why: "Remembers that you already verified your email, so you can see your orders without asking for another link.", where: "localStorage", keys: ["oer_order_access"], keeps: "Until the session the server issues expires, or until you sign out." },
        { badge: "necessary", icon: "usuario", name: "Your account", why: "If you create an account or sign in, it remembers your email (and your name and phone, if you gave them) to show you as signed in.", where: "localStorage", keys: ["oer_user"], keeps: "Until you sign out." },
        { badge: "necessary", icon: "estrella", name: "Reviews you wrote", why: "A key that proves you wrote a review, so you can edit or delete it from this browser.", where: "localStorage", keys: ["oer_review_tokens"], keeps: "Until you clear the site data; without it you can no longer edit that review." },
        { badge: "necessary", icon: "ajustes", name: "Store updates", why: "Prevents reload loops when there is a new version of the store, and notes which storage version you use.", where: "localStorage and sessionStorage", keys: ["oer_storage_version", "oer_chunk_reload", "oer_build_reload_attempt"], keeps: "The version, until you clear the site data; the reload marks, while the tab is open." },
        { badge: "preference", icon: "idioma", name: "Language", why: "Remembers whether you view the store in Spanish or English.", where: "localStorage", keys: ["oer_lang"], keeps: "Until you change it or clear the site data." },
        { badge: "preference", icon: "corazon", name: "Favorites", why: "Keeps your favorites list.", where: "localStorage", keys: ["oer_fav"], keeps: "Until you remove them or clear the site data." },
        { badge: "preference", icon: "sonido", name: "Sounds", why: "Remembers whether you muted the store's soft sounds.", where: "localStorage", keys: ["oer_sfx_muted"], keeps: "Until you change it or clear the site data." },
        { badge: "preference", icon: "espejuelos", name: "Your purchase progress", why: "Remembers what you already chose in the lens wizard (lens type, material, treatments and, if you typed them, your prescription values and the person's name) and the contact and address details from checkout, so you do not have to repeat them. It never saves payment data or the photo of your prescription.", where: "localStorage", keys: ["rl_lens_<product>", "rl_checkout_form", "rl_checkout_notify", "rl_whofor", "rl_whofor_name", "rl_resume"], keeps: "Until you finish your purchase: it is erased once the order is confirmed. If you leave it half-done, the prescription, the patient name and the checkout details erase themselves after 7 days.", tip: "If you abandon a purchase on a shared device, clear the site data when you finish." },
        { badge: "preference", icon: "camara", name: "Virtual try-on", why: "Remembers which try-on you had open and keeps your front and side photos and the results so you do not repeat the try. It also counts the session's tries.", where: "localStorage and sessionStorage", keys: ["rubi.tryon.open.v1", "rubi.tryon.face.v3", "rubi.tryon.results.v3", "rubi.tryon.gen.v3", "rubi.tryon.attempts.v1"], keeps: "Photos and results last as long as the tab does and expire after 45 minutes; the open try-on is remembered until you close it." },
        { badge: "preference", icon: "foto", name: "Look and home page", why: "Remembers the store's colors and logo and the last order of the home page, so the page opens without flickering.", where: "localStorage and sessionStorage", keys: ["tenant_brand_v1", "web_showcase_v1", "web_showcase_seed_v1"], keeps: "Refreshed on every visit; the random order lasts as long as the tab does." },
        { badge: "other", icon: "enlace", name: "Seller link", why: "If you arrived through a seller's or promoter's link, it keeps their code to credit them the sale if you buy.", where: "localStorage and sessionStorage", keys: ["rl_ref", "rl_ref_sid"], keeps: "Until that link's window ends (30 days by default)." },
        { badge: "other", icon: "navegador", name: "Visit counter", why: "Counts, only inside your browser, how many times you visit, view a product, add it to the cart or favorite it. It is not sent to any server or to third parties.", where: "localStorage and sessionStorage", keys: ["oer_daily", "oer_access_logged"], keeps: "Until you clear the site data." },
      ],
    },
    sections: [
      { id: "que-es", title: "Cookies and storage, in plain words", paras: [
        "Cookies and browser storage are small spaces where a page keeps data on your device. **localStorage** stays until you clear it; **sessionStorage** is erased when you close the tab.",
      ] },
      { id: "tienda", title: "What this store does", paras: [
        "This store **does not create its own cookies**: it keeps what it needs in your browser's storage, and everything is explained in the cards above.",
        "In this version of the site we do not load third-party analytics or advertising tools. The visit counter stays in your browser and is not sent anywhere. Separately, the store counts on its own server, anonymously, page views and a few shopping steps (viewing a product, adding to the cart, starting checkout, searching): it uses no cookies or identifiers in your browser, does not store your IP address and never includes your name, your prescription or anything you type. If your browser has “Do Not Track” or Global Privacy Control turned on, nothing is sent.",
        "Payment data is never saved in your browser.",
      ] },
      { id: "terceros", title: "Outside services", type: "parties", paras: [
        "The services in this list are third parties and work under their own rules: what they keep in your browser is not controlled by this store. Check their notices if you want to know more.",
      ] },
      { id: "borrar", title: "How to clear what is kept", paras: [
        "You can clear the site data from your browser's settings (look for “cookies and site data”).",
        "If you do, your browser will forget your saved cart, your language, your favorites and your orders session; to see your orders again, we will ask you for a new link by email.",
        "Signing out from [My account](/cuenta) removes your account and your orders session from your browser.",
        "On a shared device, besides signing out, clear the site data when you finish, especially if you typed your prescription or your delivery details.",
      ] },
    ],
    faq: [
      { q: "Does this store use cookies?", a: "It does not create its own cookies. It keeps what it needs in your browser's storage (localStorage and sessionStorage), and everything is explained above." },
      { q: "Is my prescription saved in my browser?", a: "The values you type in the lens wizard may stay saved in your browser (not the photo of the prescription) so you do not lose them. They stay until you clear the site data; on a shared device, clear them when you finish." },
      { q: "Is my card saved?", a: "No. Your card is typed into the payment processor's form, and in your browser this store never saves payment data." },
      { q: "Do my try-on photos stay saved?", a: "Only in the tab: your photos and results last while the tab is open and expire after 45 minutes." },
      { q: "How do I clear everything?", a: "From your browser's settings, clear this site's data. If you only want to leave your account, use “sign out” in [My account](/cuenta)." },
    ],
  },
};
