// Dónde se usa: App.jsx (rutas diferidas de la tienda) y admin/AdminErrorBoundary.jsx
// (pestañas del panel).
//
// Por qué existe: cada despliegue cambia el nombre de los trozos de código
// (Sellers-jwZ1twv2.js → Sellers-OTRO.js) y el servidor deja de tener los
// anteriores. Una pestaña abierta desde antes sigue pidiendo los viejos, así que
// al entrar a una pantalla que aún no había cargado salía «Failed to fetch
// dynamically imported module» y la pantalla no se podía mostrar. Lo reportó el
// dueño el 4-dic-2026: le pasaba «a cada rato» en el panel, que es justo donde
// lib/buildVersion.js NO recarga solo (no quiere interrumpir una venta a medias).
//
// La cura es recargar la página: el HTML nuevo trae los nombres nuevos. Aquí es
// seguro hacerlo incluso en el panel, porque el fallo ocurre al ENTRAR a una
// pantalla que no llegó a pintarse (no hay nada escrito en ella) y la pestaña
// activa va en la URL (?tab=), así que se vuelve al mismo sitio.
//
// Cortacircuitos: una sola recarga por trozo cada dos minutos. Si tras recargar
// el trozo sigue sin llegar (sin conexión, despliegue a medias), no se entra en
// bucle: se deja que la pantalla enseñe su aviso con el botón «Actualizar».

const KEY = "oer_chunk_reload";
const WINDOW_MS = 2 * 60 * 1000;

/** ¿El error es de un trozo de código que no se pudo descargar? (Chrome, Firefox y Safari lo dicen distinto.) */
export function isChunkError(error) {
  const msg = String((error && (error.message || error)) || "");
  return /Failed to fetch dynamically imported module|error loading dynamically imported module|Importing a module script failed|Unable to preload CSS/i.test(msg);
}

/**
 * Recarga la página una vez para curar un trozo caducado.
 * Devuelve true si la recarga está en marcha; false si ya se intentó hace poco
 * (o no hay sessionStorage) y toca enseñar el aviso.
 */
export function reloadForChunk(error) {
  if (!isChunkError(error) || typeof window === "undefined") return false;
  const what = String(error.message || error).slice(-160);
  try {
    const prev = JSON.parse(sessionStorage.getItem(KEY) || "null");
    if (prev && prev.what === what && Date.now() - prev.at < WINDOW_MS) return false;
    sessionStorage.setItem(KEY, JSON.stringify({ what, at: Date.now() }));
  } catch {
    return false; // sin memoria entre recargas, mejor no arriesgar un bucle
  }
  window.location.reload();
  return true;
}

/**
 * Envoltorio para import() diferidos: si el trozo caducó, recarga y deja la
 * promesa en espera (la página se va a recargar; no hay nada que pintar).
 */
export function withChunkReload(importer) {
  return () => importer().catch((error) => {
    if (reloadForChunk(error)) return new Promise(() => {});
    throw error;
  });
}
