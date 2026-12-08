// Price overrides set by the store owner from the admin panel.
// The storefront reads these and applies them ON TOP of the base (deterministic) prices,
// so the owner can edit EVERY price: frames (per SKU), lens materials, treatments, lens
// usage/types, shipping, and accessories/cases (per SKU).
// Persisted in localStorage + export/import JSON. For SaaS, persist via backend (this
// module is the single seam — swap load()/save() for API calls).
// ── Mapa del módulo (FD · 6-dic-2026) ──
// Lo usan: PriceImport.jsx, data/cases.js, data/catalogStore.js, data/products.js, pages/LensProcess.jsx,
//          pages/MedusaCheckout.jsx
const KEY = "oer_price_overrides";

const DEFAULT_SHIPPING = {
  standard: 4.95, express: 12.95, freeThreshold: 59,
  // ENTREGA A PRECIO FIJO (dueño, 13-nov-2026): $30 a todo EE. UU., 4 días de
  // tránsito. El precio lo fija el SERVIDOR (lib/shipping-rates.ts) y el
  // checkout muestra el que el servidor cotiza; este número es solo lo que se
  // enseña mientras la cotización no ha llegado.
  fedexRate: 30, fedexEtaDays: 4,
  // Días HÁBILES que el laboratorio tarda en tallar y montar los lentes. Es el
  // tiempo previo a recoger en tienda o a que salga el envío — no incluye el
  // tránsito del transportista (eso son etaMin/etaMax por zona).
  labDays: 10,
  // pickup in store (configurable). Default: main branch on Fry Rd, Katy.
  pickup: {
    enabled: true,
    name: "RUBI LENS",
    address: "Fry Rd, Katy, TX 77449",
    city: "Katy, Texas",
    hours: "Lun–Sáb 9:00–19:00",
    mapsUrl: "https://www.google.com/maps/search/?api=1&query=RUBI+LENS+Fry+Rd+Katy+TX+77449",
  },
  // ship-from origin used to estimate delivery
  origin: { name: "RUBI LENS (Fry Rd)", address: "Fry Rd, Katy, TX 77449", city: "Katy, TX" },
  carriers: ["FedEx", "UPS", "USPS", "DHL", "Consignataria"],
  // configurable shipping zones (destino → transportista, costo y tiempo estimado en días)
  zones: [
    { id: "us", name: "Estados Unidos", carrier: "USPS/UPS", cost: 6.95, etaMin: 3, etaMax: 6 },
    { id: "us-exp", name: "EE.UU. exprés", carrier: "FedEx", cost: 19.95, etaMin: 1, etaMax: 2 },
    { id: "mx", name: "México", carrier: "DHL", cost: 24.95, etaMin: 5, etaMax: 10 },
    { id: "latam", name: "Latinoamérica", carrier: "DHL/FedEx", cost: 34.95, etaMin: 7, etaMax: 14 },
    { id: "cuba", name: "Cuba", carrier: "Consignataria (Va Cuba/Cubamax)", cost: 49.95, etaMin: 10, etaMax: 21 },
    { id: "intl", name: "Resto del mundo", carrier: "DHL/FedEx", cost: 39.95, etaMin: 7, etaMax: 15 },
  ],
};

function load() {
  try { return JSON.parse(localStorage.getItem(KEY)) || {}; } catch { return {}; }
}
function save(o) { try { localStorage.setItem(KEY, JSON.stringify(o)); } catch {} bump(); }

const subs = new Set();
/** Se suscribe a los cambios del almacén de precios fijados a mano; devuelve la función para cancelar. */
export function subscribe(f) { subs.add(f); return () => subs.delete(f); }
function bump() { for (const f of subs) f(); }

/**
 * Precios que el dueño fijó a mano, guardados en localStorage (`oer_price_overrides`); la tienda los aplica
 * encima de los precios base.
 */
export function getOverrides() {
  const o = load();
  return {
    frames: o.frames || {},
    cases: o.cases || {},
    materials: o.materials || {},
    treatments: o.treatments || {},
    usage: o.usage || {},
    shipping: { ...DEFAULT_SHIPPING, ...(o.shipping || {}) },
  };
}

function setIn(group, key, value) {
  const o = load();
  o[group] = o[group] || {};
  if (value === "" || value == null || Number.isNaN(Number(value))) delete o[group][key];
  else o[group][key] = Math.round(Number(value) * 100) / 100;
  save(o);
}
/** Fija el precio de un armazón por SKU. */
export const setFramePrice = (sku, v) => setIn("frames", sku, v);
/** Fija el precio de un estuche por SKU. */
export const setCasePrice = (sku, v) => setIn("cases", sku, v);
/** Fija el precio de un material de lente. */
export const setMaterialPrice = (k, v) => setIn("materials", k, v);
/** Fija el precio de un tratamiento. */
export const setTreatmentPrice = (k, v) => setIn("treatments", k, v);
/** Fija el precio de un uso de lente. */
export const setUsagePrice = (k, v) => setIn("usage", k, v);

/** Cambia la configuración de envío (tarifas, gratis desde…). */
export function setShipping(patch) {
  const o = load();
  o.shipping = { ...DEFAULT_SHIPPING, ...(o.shipping || {}), ...patch };
  save(o);
}
/** Cambia la configuración de recogida en tienda. */
export function setPickup(patch) {
  const o = load(); const sh = { ...DEFAULT_SHIPPING, ...(o.shipping || {}) };
  o.shipping = { ...sh, pickup: { ...DEFAULT_SHIPPING.pickup, ...(sh.pickup || {}), ...patch } };
  save(o);
}
/** Cambia el origen desde el que se calculan los envíos. */
export function setOrigin(patch) {
  const o = load(); const sh = { ...DEFAULT_SHIPPING, ...(o.shipping || {}) };
  o.shipping = { ...sh, origin: { ...DEFAULT_SHIPPING.origin, ...(sh.origin || {}), ...patch } };
  save(o);
}
function getZones() { const sh = { ...DEFAULT_SHIPPING, ...(load().shipping || {}) }; return Array.isArray(sh.zones) ? sh.zones : DEFAULT_SHIPPING.zones; }
function saveZones(zones) { const o = load(); o.shipping = { ...DEFAULT_SHIPPING, ...(o.shipping || {}), zones }; save(o); }
/** Añade una zona de envío. */
export function addZone() {
  const zones = getZones().slice();
  zones.push({ id: "z" + Date.now(), name: "Nueva zona", carrier: "FedEx", cost: 0, etaMin: 5, etaMax: 10 });
  saveZones(zones);
}
/** Cambia una zona de envío. */
export function updateZone(id, patch) {
  saveZones(getZones().map((z) => (z.id === id ? { ...z, ...patch } : z)));
}
/** Quita una zona de envío. */
export function removeZone(id) { saveZones(getZones().filter((z) => z.id !== id)); }

/** Borra todos los precios fijados a mano (vuelven los base). */
export function resetAll() { try { localStorage.removeItem(KEY); } catch {} bump(); }

// ---- appliers used by the storefront ----
export function applyFrame(sku, base) { const o = load().frames || {}; return sku in o ? o[sku] : base; }
/** Precio de un estuche: el fijado a mano o, si no, el base. */
export function applyCase(sku, base) { const o = load().cases || {}; return sku in o ? o[sku] : base; }
/** Precio de un material: el fijado a mano o, si no, el base. */
export function materialPrice(key, base) { const o = load().materials || {}; return key in o ? o[key] : base; }
/** Precio de un tratamiento: el fijado a mano o, si no, el base. */
export function treatmentPrice(key, base) { const o = load().treatments || {}; return key in o ? o[key] : base; }
/** Precio de un uso: el fijado a mano o, si no, el base. */
export function usagePrice(key, base) { const o = load().usage || {}; return key in o ? o[key] : base; }
/** Configuración de envío vigente (la de fábrica con los cambios del dueño encima). */
export function shipping() { return { ...DEFAULT_SHIPPING, ...(load().shipping || {}) }; }

// ---- lens price list 2026 (matriz base + fotocromáticos + antirreflejos) ----
// overrides bajo load().lens con claves: b:<design>:<mat> · p:<id>:<cat> · a:<id>
export function lensBasePrice(designId, matId, base) {
  const o = load().lens || {}; const k = `b:${designId}:${matId}`; return k in o ? o[k] : base;
}
/** Precio del fotocromático de un diseño y categoría: el fijado a mano o, si no, el base. */
export function lensPhotoPrice(id, cat, base) {
  const o = load().lens || {}; const k = `p:${id}:${cat}`; return k in o ? o[k] : base;
}
/** Precio del antirreflejo de un diseño: el fijado a mano o, si no, el base. */
export function lensARPrice(id, base) {
  const o = load().lens || {}; const k = `a:${id}`; return k in o ? o[k] : base;
}
/** Fija el precio base de un diseño de lente en un material. */
export const setLensBase = (designId, matId, v) => setIn("lens", `b:${designId}:${matId}`, v);
/** Fija el precio del fotocromático de un diseño y categoría. */
export const setLensPhoto = (id, cat, v) => setIn("lens", `p:${id}:${cat}`, v);
/** Fija el precio del antirreflejo de un diseño. */
export const setLensAR = (id, v) => setIn("lens", `a:${id}`, v);

// ---- export / import ----
/**
 * La lista tal como está guardada en ESTE navegador (incluye `lens`, que
 * getOverrides no devuelve). Es lo que la pestaña Tiendas envía al servidor
 * para convertirla en precio base real (/admin/store-pricing/import).
 */
export function rawOverrides() { return load(); }

/** Descarga los precios fijados a mano como JSON. */
export function exportJSON() {
  const blob = new Blob([JSON.stringify(load(), null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url; a.download = "precios-oer.json"; a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
/** Carga precios desde un JSON exportado antes (lanza si no es JSON válido). */
export function importJSON(text) {
  const data = JSON.parse(text);
  if (typeof data !== "object" || !data) throw new Error("JSON inválido");
  save(data);
}
