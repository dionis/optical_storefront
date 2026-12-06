// F8: «logbook» sustituye a «audit» y «oplog» en MULTISTORE_TABS.
// What the backend this panel talks to can do (GET /version → `features`).
//
// The storefront can be newer than its backend: develop's panel has the
// multi-store tabs while production's backend (built from main) may not have
// their routes yet. Those tabs are shown only when the backend lists
// "multistore"; an older backend, or one that cannot be reached, gets the panel
// it can actually serve instead of tabs that only show errors.
// ── Mapa del módulo (FD · 6-dic-2026) ──
// Lee: GET /version (rutas detectadas en el código; las de lectura pasan por useAdminQuery/adminCache)
// Usa: adminApi.js, adminCache.js
// Lo usan: adminBoot.js, pages/AdminPage.jsx
import { ADMIN_API_URL } from "./adminApi.js";
import { cachedGet } from "./adminCache.js";

/** Cuánto vale lo ya sabido del backend: cambia con un despliegue, no a cada rato. */
const FEATURES_TTL = 5 * 60_000;

/** Tabs that need the multi-store backend (routes under /admin/pos, /admin/establishments, …). */
export const MULTISTORE_TABS = new Set([
  "pos", "possales", "cash", "mysales", "profile",
  "salesboard", "storecosts", "approvals", "alerts", "stores",
  "posconfig", "logbook", "promotions", "storestatus", "finreport",
]);

/** Llama a `GET /version`. Lectura con caché (adminCache); no se pide de nuevo mientras el dato sea reciente. */
export async function fetchBackendFeatures() {
  try {
    // Una sola petición aunque la pidan el arranque y el panel a la vez (adminCache.js);
    // un fallo no se guarda: la siguiente vez vuelve a preguntar.
    const list = await cachedGet("/version", {
      ttl: FEATURES_TTL,
      fetcher: async () => {
        const res = await fetch(`${ADMIN_API_URL}/version`, { cache: "no-store" });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const body = await res.json();
        return Array.isArray(body?.features) ? body.features : [];
      },
    });
    return new Set(Array.isArray(list) ? list : []);
  } catch {
    return new Set();
  }
}
