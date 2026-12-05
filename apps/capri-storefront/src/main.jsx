import { initPerfHints } from "./lib/seo.js";
import React from "react";
import ReactDOM from "react-dom/client";
import { BrowserRouter } from "react-router-dom";
import App from "./App.jsx";
import { purgeStaleStorage } from "./lib/storageVersion.js";
import { loadLiveFrameMedia } from "./data/frameMediaLive.js";
import { applyCachedBrand, refreshBrand } from "./config/brandRuntime.js";
import { MEDUSA_URL, MEDUSA_PUBLISHABLE_KEY } from "./data/medusa.js";
import "./styles/tokens.css";
import "./styles/index.css";
// T06: ajustes responsive/táctiles (4-dic-2026). Va el último para ganar a las reglas de ETAPA.
import "./styles/responsive-fixes.css";
// T14: tienda sin conexión (aviso, solicitud). Estilos con prefijo of-.
import "./styles/offline.css";

// Antes de renderizar: si el formato de algún dato guardado cambió en un deploy,
// las cachés viejas se borran solas aquí. Tiene que correr antes que cualquier
// módulo las lea (LanguageContext, CartContext y priceStore leen al importarse).
purgeStaleStorage();

// El panel (/admin…) es una ruta perezosa: su trozo empieza a bajar ya, en
// paralelo con el resto del arranque, en vez de esperar a que React la pida
// (en una tableta lenta eran ~250 ms de espera en cascada).
// Y sus primeras lecturas a la API salen a la vez (admin/adminBoot.js), sin esperar a ese trozo.
if (typeof window !== "undefined" && window.location.pathname.startsWith("/admin")) {
  import("./pages/AdminPage.jsx").catch(() => {});
  import("./admin/adminBoot.js").then((m) => m.bootPrefetch()).catch(() => {});
}

// La marca guardada por el dueño en el panel: la última conocida antes del primer
// pintado (sin parpadeo) y la actual en segundo plano.
applyCachedBrand();
refreshBrand({ url: MEDUSA_URL, publishableKey: MEDUSA_PUBLISHABLE_KEY });

// Vistas generadas más nuevas que el build: se piden ya, en paralelo al primer
// render, en vez de esperar a que una ficha las necesite.
loadLiveFrameMedia();

// Preconexiones al backend y al host de imágenes (R2): TLS abierto antes de la
// primera petición — el catálogo y las fichas pintan antes.
initPerfHints();

ReactDOM.createRoot(document.getElementById("root")).render(
  <React.StrictMode>
    <BrowserRouter>
      <App />
    </BrowserRouter>
  </React.StrictMode>
);
