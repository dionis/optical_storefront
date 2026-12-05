// Servicios externos que intervienen, tal como los confirma el código del
// storefront (archivo y línea en el informe de T04). Se nombra el proveedor solo
// cuando el código lo confirma; si no, solo su función. Lo usan «Privacidad» y
// «Cookies» (sección de tipo "parties").
export default {
  es: {
    intro: "Estos servicios son de terceros. Cada uno recibe, como en cualquier sitio, tu dirección IP y datos técnicos de tu navegador cuando tu navegador les pide algo.",
    getsLabel: "Qué recibe",
    whereLabel: "Dónde interviene",
    items: [
      { icon: "tarjeta", fn: "Procesador de pagos", vendor: "Stripe", where: "Checkout", gets: "El formulario de pago y los datos de tu tarjeta." },
      { icon: "pin", fn: "Autocompletado de direcciones", vendor: "Google Maps, si la tienda lo tiene activo; si no, Photon / OpenStreetMap", where: "Checkout", gets: "Lo que escribes en el campo de dirección, para sugerirte opciones." },
      { icon: "camion", fn: "Mensajería", vendor: "FedEx", where: "Entrega del pedido", gets: "Los datos necesarios para entregar tu paquete." },
      { icon: "camara", fn: "Detección de rostro del probador", vendor: "jsDelivr y Google Cloud Storage", where: "Probador y medición", gets: "Tu navegador descarga de ahí la librería y el modelo; tus fotos no se envían a estos servicios." },
      { icon: "ojo", fn: "Medición con IA", vendor: null, where: "Medición del probador", gets: "Tus fotos de frente y de perfil y los datos de la montura, que llegan al servicio de medición de la tienda para calcular tus medidas." },
      { icon: "correo", fn: "Avisos por correo, SMS o WhatsApp", vendor: null, where: "Avisos que tú pides", gets: "Tu correo o tu teléfono, solo si pides recibir avisos." },
      { icon: "globo", fn: "Alojamiento de la tienda", vendor: "Vercel", where: "Toda la tienda", gets: "Tus visitas a la web, y reenvía tus solicitudes al servidor de la tienda." },
      { icon: "idioma", fn: "Tipografías", vendor: "Google Fonts", where: "Todas las páginas", gets: "Se descargan de ahí las letras de la tienda." },
      { icon: "foto", fn: "Fotos del catálogo", vendor: "Supabase Storage y el sitio del proveedor (caprioptics.com)", where: "Catálogo y fichas de producto", gets: "Tu navegador descarga de ahí las fotos de los productos." },
      { icon: "chat", fn: "Compartir por WhatsApp", vendor: "WhatsApp", where: "Probador, solo si tú pulsas compartir", gets: "El texto y el enlace que decidas compartir." },
    ],
  },
  en: {
    intro: "These are third-party services. Each one receives, as on any site, your IP address and technical data from your browser when your browser asks it for something.",
    getsLabel: "What it receives",
    whereLabel: "Where it takes part",
    items: [
      { icon: "tarjeta", fn: "Payment processor", vendor: "Stripe", where: "Checkout", gets: "The payment form and your card details." },
      { icon: "pin", fn: "Address autocomplete", vendor: "Google Maps, if the store has it on; otherwise Photon / OpenStreetMap", where: "Checkout", gets: "What you type in the address field, to suggest options." },
      { icon: "camion", fn: "Carrier", vendor: "FedEx", where: "Order delivery", gets: "The details needed to deliver your package." },
      { icon: "camara", fn: "Face detection for the try-on", vendor: "jsDelivr and Google Cloud Storage", where: "Try-on and measuring", gets: "Your browser downloads the library and the model from there; your photos are not sent to these services." },
      { icon: "ojo", fn: "AI measuring", vendor: null, where: "Try-on measuring", gets: "Your front and side photos and the frame data, which reach the store's measuring service to calculate your measurements." },
      { icon: "correo", fn: "Email, SMS or WhatsApp notices", vendor: null, where: "Notices you ask for", gets: "Your email or phone, only if you ask to receive notices." },
      { icon: "globo", fn: "Store hosting", vendor: "Vercel", where: "The whole store", gets: "Your visits to the website, and it forwards your requests to the store's server." },
      { icon: "idioma", fn: "Typefaces", vendor: "Google Fonts", where: "All pages", gets: "The store's fonts are downloaded from there." },
      { icon: "foto", fn: "Catalog photos", vendor: "Supabase Storage and the supplier's site (caprioptics.com)", where: "Catalog and product pages", gets: "Your browser downloads the product photos from there." },
      { icon: "chat", fn: "Sharing via WhatsApp", vendor: "WhatsApp", where: "Try-on, only if you tap share", gets: "The text and link you choose to share." },
    ],
  },
};
