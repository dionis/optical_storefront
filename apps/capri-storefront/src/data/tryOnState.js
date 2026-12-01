// Tracks which product's try-on studio is open, OUTSIDE React component state.
//
// ProductCard instances get remounted mid-session whenever the catalog swaps from
// the bundled seed to the live Medusa data: Catalog.jsx/Home.jsx key their product
// grids by `product.slug`, and that string differs between the two sources for the
// SAME physical product (seed: normalized SKU, Medusa: the Store API `handle` —
// see catalogStore.js). A shopper who opens "Solicitar Medidas" right as that swap
// lands got silently kicked back to the catalog mid-measurement, because the key
// change unmounts the old ProductCard (with its local `tryOn` state) and mounts a
// fresh one. Keying this store by the normalized SKU instead survives that remount:
// both sources agree on it — Medusa's product title is the scraper's model_name,
// same code the seed's `sku` field holds (see products.js enrichProducts).
import { useSyncExternalStore } from "react";

const normalize = (sku) => String(sku || "").toLowerCase().replace(/[^a-z0-9]+/g, "");

let openKey = (() => { try { return localStorage.getItem("rubi.tryon.open.v1") || null; } catch { return null; } })();
const subs = new Set();
function emit() {
  for (const f of subs) f();
}

export function productTryOnKey(product) {
  return normalize(product?.sku || product?.name);
}

// La ventana abierta SOBREVIVE a recargar (pedido del dueño: "recargo y me
// sale una ventana distinta"): el probador abierto se apunta en localStorage
// y al recargar la página que lo alberga lo reabre tal cual.
const OPEN_LS_KEY = "rubi.tryon.open.v1";

export function openTryOn(product) {
  openKey = productTryOnKey(product);
  try { localStorage.setItem(OPEN_LS_KEY, openKey); } catch { /* nada */ }
  emit();
}

export function closeTryOn() {
  openKey = null;
  try { localStorage.removeItem(OPEN_LS_KEY); } catch { /* nada */ }
  emit();
}

export function useTryOnOpenKey() {
  return useSyncExternalStore(
    (f) => { subs.add(f); return () => subs.delete(f); },
    () => openKey,
    () => openKey
  );
}

// ── Trabajo de medición en curso, por producto ──────────────────────────────
//
// La misma reapertura mid-remount de arriba resuelve "el modal se cerró solo", pero
// no "me mandó de vuelta a sacarme las fotos": el jobId, phase y las fotos capturadas
// vivían solo en el estado de React de TryOnStudio, así que un remount los perdía
// igual aunque el modal reapareciera. El trabajo en sí sigue corriendo en el
// servidor pase lo que pase con este componente (measure.py no sabe ni le importa si
// algún navegador lo sigue consultando) — guardar el jobId aquí es lo único que le
// falta al componente nuevo para reconectarse a él en vez de empezar de cero.
// Con el presupuesto de reintentos más largo (ver providers.py) un trabajo puede
// tardar minutos en vez de segundos, así que la ventana para que esto ocurra creció.
const measureJobs = new Map();

export function setMeasureJob(product, info) {
  measureJobs.set(productTryOnKey(product), info);
}

export function getMeasureJob(product) {
  return measureJobs.get(productTryOnKey(product)) || null;
}

export function clearMeasureJob(product) {
  measureJobs.delete(productTryOnKey(product));
}


// ── Resultado GENERADO ya terminado, persistido, por producto ───────────────
//
// El trabajo en curso (arriba) sobrevive a un remount, pero el RESULTADO final
// (las imágenes con los espejuelos puestos + los números) vivía solo en el estado
// de React de TryOnStudio: al CERRAR el estudio el componente se desmonta y esa
// generación — que costó segundos/minutos y una petición a Gemini — se perdía, y
// reabrir obligaba a rehacerla. Lo guardamos en localStorage para que reabrir el
// mismo producto restaure la última generación al instante, sin volver a generar.
//
// Las imágenes son data URLs (base64) y pesan; localStorage ronda los ~5 MB por
// origen, así que guardamos como mucho MAX_RESULTS entradas (las más recientes) y,
// si el navegador rechaza por cuota, vamos descartando la más vieja y reintentando.
// v3: aislado por pestaña/sesión en sessionStorage + TTL + firma de rostro/color.
const RESULTS_SS_KEY = "rubi.tryon.results.v3";
const MAX_RESULTS = 4;
const SESSION_TTL_MS = 45 * 60 * 1000;

function readResults() {
  try {
    const raw = sessionStorage.getItem(RESULTS_SS_KEY);
    return raw ? (JSON.parse(raw) || {}) : {};
  } catch { return {}; }
}

function writeResults(map) {
  // Ordena por recencia y va recortando hasta que quepa (o se rinde en silencio).
  let entries = Object.entries(map).sort((a, b) => (b[1]?.savedAt || 0) - (a[1]?.savedAt || 0));
  if (entries.length > MAX_RESULTS) entries = entries.slice(0, MAX_RESULTS);
  while (entries.length) {
    try {
      sessionStorage.setItem(RESULTS_SS_KEY, JSON.stringify(Object.fromEntries(entries)));
      return true;
    } catch {
      entries.pop(); // descarta la más vieja y reintenta
    }
  }
  try { sessionStorage.removeItem(RESULTS_SS_KEY); } catch { /* nada */ }
  return false;
}

// Reduce una data URL a un JPEG pequeño para que SIEMPRE quepa en localStorage.
// La generación real pesa mucho (2 imágenes grandes + las 2 fotos); guardarla tal
// cual excedía la cuota y el navegador rechazaba TODO el guardado -> el resultado
// se perdía al salir. A tamaño de pantalla la versión reducida se ve igual.
function downscaleForStore(dataUrl, maxPx = 720, quality = 0.72) {
  return new Promise((resolve) => {
    try {
      if (typeof dataUrl !== "string" || !dataUrl.startsWith("data:") ||
          typeof document === "undefined" || typeof Image === "undefined") {
        resolve(dataUrl || null); return;
      }
      const img = new Image();
      img.onload = () => {
        try {
          const scale = Math.min(1, maxPx / Math.max(img.width || 1, img.height || 1));
          const w = Math.max(1, Math.round((img.width || 1) * scale));
          const h = Math.max(1, Math.round((img.height || 1) * scale));
          const cv = document.createElement("canvas");
          cv.width = w; cv.height = h;
          cv.getContext("2d").drawImage(img, 0, 0, w, h);
          resolve(cv.toDataURL("image/jpeg", quality));
        } catch { resolve(dataUrl); }
      };
      img.onerror = () => resolve(dataUrl);
      img.src = dataUrl;
    } catch { resolve(dataUrl || null); }
  });
}

export async function saveMeasureResult(product, payload) {
  const key = productTryOnKey(product);
  if (!key || !payload) return;
  const data = { ...(payload.data || {}) };
  const [fImg, pImg, capF, capS] = await Promise.all([
    downscaleForStore(data.frontImage),
    downscaleForStore(data.profileImage),
    downscaleForStore(payload.frontImg),
    downscaleForStore(payload.sideImg),
  ]);
  data.frontImage = fImg || data.frontImage || null;
  data.profileImage = pImg || data.profileImage || null;
  const slim = {
    ...payload,
    data,
    frontImg: capF || null,
    sideImg: capS || null,
    faceHash: payload.faceHash || (payload.frontImg ? quickHash(payload.frontImg) : null),
    colorName: normalize(payload.colorName || ""),
    savedAt: Date.now(),
  };
  // La receta (si viene) carga sus propias imágenes grandes: fuera del guardado
  // (redundantes con data.frontImage/profileImage y solo abultan la cuota).
  if (slim.prescription) {
    slim.prescription = { ...slim.prescription, frontImage: null, profileImage: null };
  }
  const map = readResults();
  map[key] = slim;
  writeResults(map);
}

export function getMeasureResult(product, { faceHash, colorName } = {}) {
  const key = productTryOnKey(product);
  if (!key) return null;
  const map = readResults();
  const entry = map[key] || null;
  if (!entry) return null;
  if (Date.now() - (entry.savedAt || 0) > SESSION_TTL_MS) {
    delete map[key];
    writeResults(map);
    return null;
  }
  if (faceHash && entry.faceHash) {
    const matches = Array.isArray(faceHash)
      ? faceHash.includes(entry.faceHash)
      : entry.faceHash === faceHash;
    if (!matches) return null;
  }
  if (colorName && entry.colorName && entry.colorName !== normalize(colorName)) {
    return null;
  }
  return entry;
}

export function clearMeasureResult(product) {
  const key = productTryOnKey(product);
  if (!key) return;
  const map = readResults();
  if (map[key]) { delete map[key]; writeResults(map); }
}

export function clearAllMeasureResults() {
  try { sessionStorage.removeItem(RESULTS_SS_KEY); } catch { /* nada */ }
  try { sessionStorage.removeItem(GEN_SS_KEY); } catch { /* nada */ }
}


// ── Fotos de rostro (frontal + lateral) REUTILIZABLES entre monturas ─────────
//
// Una vez que el cliente se tomó las dos fotos, sirven para CUALQUIER montura: no
// tiene sentido volver a pedírselas cada vez que prueba otro espejuelo. Se guardan
// una sola vez (globales, no por producto) y se reutilizan hasta que el cliente
// pida "Tomar las fotos de nuevo". Son data URLs; se reducen antes de guardar para
// no reventar la cuota de localStorage.
// v2: invalida fotos cacheadas junto con la generación gemini.
const FACE_SS_KEY = "rubi.tryon.face.v3";

export async function saveFacePhotos({ frontImg, sideImg }) {
  try {
    if (!frontImg || !sideImg) return;
    const [f, s] = await Promise.all([
      downscaleForStore(frontImg, 1536, 0.90),
      downscaleForStore(sideImg, 900, 0.82),
    ]);
    const storedFront = f || frontImg;
    sessionStorage.setItem(FACE_SS_KEY, JSON.stringify({
      frontImg: storedFront,
      sideImg: s || sideImg,
      frontHash: quickHash(storedFront),
      rawFrontHash: quickHash(frontImg),
      savedAt: Date.now(),
    }));
  } catch { /* cuota u otro: se ignora y seguirá pidiendo las fotos */ }
}

export function getFacePhotos() {
  try {
    const raw = sessionStorage.getItem(FACE_SS_KEY);
    const o = raw ? JSON.parse(raw) : null;
    if (!o || !o.frontImg || !o.sideImg) return null;
    if (Date.now() - (o.savedAt || 0) > SESSION_TTL_MS) {
      sessionStorage.removeItem(FACE_SS_KEY);
      return null;
    }
    return o;
  } catch { return null; }
}

export function clearFacePhotos() {
  try { sessionStorage.removeItem(FACE_SS_KEY); } catch { /* nada */ }
}


// ── Caché de GENERACIÓN por firma (fotos + espejuelo + color) ────────────────
//
// La IA que "pone" los espejuelos en la cara es cara (segundos/minutos + una
// petición al proveedor). Si el cliente vuelve a pulsar "Calcular mis medidas"
// con las MISMAS dos fotos, el MISMO espejuelo (SKU) y el MISMO color, el
// resultado sería idéntico: no hay que re-generar, se devuelve lo guardado.
// La clave es una FIRMA estable derivada de (sku, color, hash de cada foto).
// Guardamos varias (LRU) para que alternar entre colores tampoco re-genere.
// v2: invalida generaciones cacheadas del motor "gemini" (cara genérica).
const GEN_SS_KEY = "rubi.tryon.gen.v3";
const MAX_GEN = 8;

// Hash rápido y estable (djb2) de una cadena larga (la data URL de una foto).
function quickHash(s) {
  s = String(s || "");
  let h = 5381;
  for (let i = 0; i < s.length; i++) h = (((h << 5) + h) + s.charCodeAt(i)) >>> 0;
  return (h >>> 0).toString(36) + ":" + s.length.toString(36);
}

export function photoHash(dataUrl) {
  return dataUrl ? quickHash(dataUrl) : null;
}

// Firma de una medición: misma firma ⇒ misma generación (no re-generar).
export function measureSignature({ frontImg, sideImg, sku, colorName } = {}) {
  if (!frontImg || !sideImg) return null;
  return [normalize(sku), normalize(colorName), quickHash(frontImg), quickHash(sideImg)].join("~");
}

function readGen() {
  try {
    const raw = sessionStorage.getItem(GEN_SS_KEY);
    return raw ? (JSON.parse(raw) || {}) : {};
  } catch { return {}; }
}

function writeGen(map) {
  let entries = Object.entries(map).sort((a, b) => (b[1]?.savedAt || 0) - (a[1]?.savedAt || 0));
  if (entries.length > MAX_GEN) entries = entries.slice(0, MAX_GEN);
  while (entries.length) {
    try { sessionStorage.setItem(GEN_SS_KEY, JSON.stringify(Object.fromEntries(entries))); return true; }
    catch { entries.pop(); }
  }
  try { sessionStorage.removeItem(GEN_SS_KEY); } catch { /* nada */ }
  return false;
}

// Devuelve los datos (medidas + imágenes IA) guardados para esa firma, o null.
export function getCachedGeneration(sig) {
  if (!sig) return null;
  const map = readGen();
  const hit = map[sig];
  if (!hit || !hit.data) return null;
  if (Date.now() - (hit.savedAt || 0) > SESSION_TTL_MS) {
    delete map[sig];
    writeGen(map);
    return null;
  }
  // "Toca" la entrada para que la LRU la considere reciente.
  try { hit.savedAt = Date.now(); map[sig] = hit; writeGen(map); } catch { /* nada */ }
  return hit.data;
}

// Guarda la generación bajo su firma (imágenes reducidas para no reventar la cuota).
export async function saveCachedGeneration(sig, data) {
  if (!sig || !data) return;
  try {
    const d = { ...data };
    const [f, p] = await Promise.all([
      downscaleForStore(d.frontImage),
      downscaleForStore(d.profileImage),
    ]);
    d.frontImage = f || d.frontImage || null;
    d.profileImage = p || d.profileImage || null;
    const map = readGen();
    map[sig] = { data: d, savedAt: Date.now() };
    writeGen(map);
  } catch { /* cuota u otro: se ignora */ }
}

export function clearCachedGenerations() {
  try { sessionStorage.removeItem(GEN_SS_KEY); } catch { /* nada */ }
}

// ── Limpieza de cachés obsoletas en localStorage (v1 y v2) ───────────────────
try {
  localStorage.removeItem("rubi.tryon.results.v1");
  localStorage.removeItem("rubi.tryon.gen.v1");
  localStorage.removeItem("rubi.tryon.face.v1");
  localStorage.removeItem("rubi.tryon.results.v2");
  localStorage.removeItem("rubi.tryon.gen.v2");
  localStorage.removeItem("rubi.tryon.face.v2");
} catch { /* nada */ }

// ── Límite de pruebas por SESIÓN ─────────────────────────────────────────────
//
// Cada vez que el cliente GENERA una prueba nueva (la IA monta los espejuelos y
// calcula las medidas, es decir, un acierto de caché NO cuenta) se suma un intento.
// Al llegar a MAX_ATTEMPTS no se permiten más simulaciones en esa sesión. Se guarda
// en sessionStorage: cuenta por pestaña/sesión y se reinicia al cerrarla (a propósito,
// "en una misma sección"). Si sessionStorage no está disponible, nunca bloquea.
const ATTEMPTS_KEY = "rubi.tryon.attempts.v1";
export const MAX_ATTEMPTS = 10;

export function getAttempts() {
  try { return Number(sessionStorage.getItem(ATTEMPTS_KEY)) || 0; } catch { return 0; }
}

export function bumpAttempts() {
  try {
    const n = getAttempts() + 1;
    sessionStorage.setItem(ATTEMPTS_KEY, String(n));
    return n;
  } catch { return 0; }
}

export function attemptsReached() {
  return getAttempts() >= MAX_ATTEMPTS;
}
