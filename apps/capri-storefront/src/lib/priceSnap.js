// Último precio REAL conocido (T14). Cuando el catálogo vivo de Medusa carga bien
// se guarda {ts, frames:{slug:precio}, cases:{slug:precio}} en localStorage.
// Si más tarde Medusa no responde, la tienda enseña ESE precio (como «precio de
// referencia») y, si no hay instantánea o tiene más de 30 días, no enseña
// ninguno («—»): jamás se inventa un número.
//
// Solo números > 0; tamaño acotado; todo con try/catch (almacenamiento
// bloqueado no rompe la tienda).
export const PRICE_SNAP_KEY = "rl_price_snap_v1";
export const LENS_SNAP_KEY = "rl_lens_snap_v1";
export const SNAP_MAX_AGE_MS = 30 * 24 * 3600 * 1000;
const MAX_ENTRIES = 3000;       // por mapa
const MAX_LENS_BYTES = 200 * 1024;

const good = (n) => typeof n === "number" && Number.isFinite(n) && n > 0;

function mapOf(list) {
  const out = {};
  let n = 0;
  for (const p of list || []) {
    if (n >= MAX_ENTRIES) break;
    if (p && p.slug && good(p.price)) { out[String(p.slug)] = Math.round(p.price * 100) / 100; n++; }
  }
  return out;
}

/** Guarda la instantánea. Devuelve true si se guardó. */
export function savePriceSnap(products, cases, storage = globalThis.localStorage, now = Date.now()) {
  try {
    const frames = mapOf(products);
    const cs = mapOf(cases);
    // Nada con precio (p. ej. catálogo sin precios): no pisar una buena con una vacía.
    if (!Object.keys(frames).length && !Object.keys(cs).length) return false;
    storage.setItem(PRICE_SNAP_KEY, JSON.stringify({ ts: now, frames, cases: cs }));
    return true;
  } catch { return false; }
}

/** Instantánea vigente (< 30 días) o null. */
export function loadPriceSnap(storage = globalThis.localStorage, now = Date.now()) {
  try {
    const s = JSON.parse(storage.getItem(PRICE_SNAP_KEY));
    if (!s || typeof s.ts !== "number" || now - s.ts > SNAP_MAX_AGE_MS || s.ts > now + 3600 * 1000) return null;
    return { ts: s.ts, frames: s.frames && typeof s.frames === "object" ? s.frames : {}, cases: s.cases && typeof s.cases === "object" ? s.cases : {} };
  } catch { return null; }
}

const norm = (x) => String(x || "").toLowerCase().replace(/[^a-z0-9]/g, "");

/**
 * Precio guardado para un producto de la semilla. La semilla usa slugs cortos
 * («dc406») y Medusa el handle completo («dc406-di-caprio»): se busca por slug
 * exacto, por slug normalizado/SKU y por prefijo (misma regla que matchProduct).
 * Devuelve un número > 0 o null.
 */
export function snapPriceFor(map, p) {
  if (!map || !p) return null;
  if (good(map[p.slug])) return map[p.slug];
  const keys = [norm(p.slug), norm(p.sku)].filter(Boolean);
  for (const [k, v] of Object.entries(map)) {
    if (!good(v)) continue;
    const nk = norm(k);
    if (keys.includes(nk)) return v;
    if (p.slug && String(k).startsWith(String(p.slug) + "-")) return v;
  }
  return null;
}

/** Aplica la instantánea a una lista de productos de la semilla: precio guardado o null. */
export function repriceFromSnap(list, map) {
  return (list || []).map((p) => {
    const price = snapPriceFor(map, p);
    return { ...p, price, basePrice: price, originalPrice: null };
  });
}

/** Instantánea de la matriz de lentes viva (payload crudo de /store/lens-config/matrix). */
export function saveLensSnap(payload, storage = globalThis.localStorage, now = Date.now()) {
  try {
    const raw = JSON.stringify({ ts: now, payload });
    if (raw.length > MAX_LENS_BYTES) return false;
    storage.setItem(LENS_SNAP_KEY, raw);
    return true;
  } catch { return false; }
}
