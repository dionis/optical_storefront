// ─────────────────────────────────────────────────────────────────────────────
// print/docPhotos.js — las FOTOS DE MONTURA de los documentos de venta se descargan e incrustan ANTES de imprimir (F25 · P1).
//
// Para qué sirve: abrir el diálogo de impresión con una foto a medias la deja en blanco en el papel. Aquí cada `image_url` del documento
// se descarga y se convierte en data URL (con un tope total de 8 s); lo que no se puede descargar por CORS se carga como <img> y se
// decodifica; si falla, se reintenta una vez (con la imagen original, sin redimensionar) y, si tampoco, la línea queda SIN foto
// (`image_url: null`): el documento dibuja el icono de montura con «Sin foto», nunca una imagen rota ni un hueco.
// ── Mapa del módulo (F25) ──
// Usa: data/imageUrl.js
// Lo usan: SaleDocuments.jsx, adminF25.test.mjs, harness/panel-mock/f25-tickets.mjs
// ─────────────────────────────────────────────────────────────────────────────
import { resolveImage, resolveImageSized } from "../../data/imageUrl.js";

export const PHOTO_TIMEOUT_MS = 8000;
/** Ancho que se pide al almacén: de sobra para 55 mm impresos a 250 ppp. */
export const PHOTO_WIDTH = 640;

/** Solo lo que un <img> puede cargar de verdad: http(s), data:, blob: o una ruta del propio sitio. Una clave suelta o «undefined/…» no es una foto. */
export const loadableUrl = (url) => typeof url === "string" && /^(https?:\/\/|data:image\/|blob:|\/(?!\/))/i.test(url);

const withDeadline = (promise, ms) => new Promise((resolve, reject) => {
  const h = setTimeout(() => reject(new Error("timeout")), Math.max(0, ms));
  promise.then((v) => { clearTimeout(h); resolve(v); }, (e) => { clearTimeout(h); reject(e); });
});

/** Carga y decodifica en un <img>: lo que demuestra que el navegador puede pintarla. */
function decodeImage(url) {
  const img = new Image();
  img.src = url;
  return img.decode().then(() => url);
}

/** Descarga (CORS) → data URL comprobada. Lanza si la respuesta no es una imagen. */
async function fetchAsDataUrl(url, signal) {
  const res = await fetch(url, { signal, mode: "cors", credentials: "omit" });
  if (!res.ok) throw new Error(`http ${res.status}`);
  const blob = await res.blob();
  if (blob.type && !/^(image\/|application\/octet-stream|binary\/)/i.test(blob.type)) throw new Error("not an image");
  const data = await new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
  // El tipo que dé el almacén puede no ser el de imagen: el navegador lo reconoce por los bytes al decodificar.
  await decodeImage(data);
  return data;
}

const DEPS = { fetchData: fetchAsDataUrl, decode: decodeImage, now: () => Date.now() };

/** Un intento con una URL: data URL si se puede descargar; si no (CORS), la propia URL ya cargada y decodificada. */
async function attempt(url, deadline, deps) {
  const left = () => deadline - deps.now();
  if (left() <= 0) throw new Error("timeout");
  if (/^data:/i.test(url)) { await withDeadline(deps.decode(url), left()); return url; }
  const ctrl = typeof AbortController === "function" ? new AbortController() : null;
  try {
    return await withDeadline(deps.fetchData(url, ctrl?.signal), left());
  } catch (e) {
    ctrl?.abort();
    if (left() <= 0) throw e;
    return withDeadline(deps.decode(url), left());
  }
}

/** El servidor puede mandar ya la URL redimensionada (`/render/image/`, que un almacén sin esa función rechaza): su objeto original. */
export const originalOf = (url) => (url.includes("/storage/v1/render/image/public/") ? url.replace("/storage/v1/render/image/public/", "/storage/v1/object/public/").split("?")[0] : url);

/** Una foto: intento con la versión redimensionada, un reintento con la original; null si no hay manera. */
export async function loadPhoto(raw, deadline, deps = DEPS) {
  const first = resolveImageSized(raw, PHOTO_WIDTH);
  const again = originalOf(resolveImage(raw));
  if (!loadableUrl(first)) return null;
  for (const url of [first, again]) {
    try { return await attempt(url, deadline, deps); } catch { /* se reintenta una vez */ }
  }
  return null;
}

/** ¿Hay alguna foto que preparar? (para el aviso «Preparando fotos…») */
export const docLinesOf = (doc) => [...(doc?.lines || []), ...(doc?.tickets || []).map((tk) => tk.line)].filter(Boolean);

/**
 * El documento con sus fotos incrustadas. Cada URL se descarga una sola vez (la ficha doble y el recibo repiten líneas).
 * La línea cuya foto falla queda con `image_url: null` y `photo_failed: true`.
 */
export async function preparePhotos(doc, { timeoutMs = PHOTO_TIMEOUT_MS, deps } = {}) {
  const d = { ...DEPS, ...(deps || {}) };
  const deadline = d.now() + timeoutMs;
  const urls = [...new Set(docLinesOf(doc).map((l) => l.image_url).filter(Boolean))];
  const loaded = new Map(await Promise.all(urls.map(async (u) => [u, await loadPhoto(u, deadline, d)])));
  const swap = (l) => {
    if (!l || !l.image_url) return l;
    const got = loaded.get(l.image_url) ?? null;
    return got ? { ...l, image_url: got } : { ...l, image_url: null, photo_failed: true };
  };
  return {
    ...doc,
    ...(doc.lines ? { lines: doc.lines.map(swap) } : {}),
    ...(doc.tickets ? { tickets: doc.tickets.map((tk) => ({ ...tk, line: swap(tk.line) })) } : {}),
  };
}
