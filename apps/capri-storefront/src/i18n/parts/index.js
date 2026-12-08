// Diccionarios por función que se mezclan en T (translations.js) al cargar.
// Un archivo por función para que el trabajo en paralelo no toque las mismas
// líneas de translations.js. Cada parte exporta { es: {...}, en: {...} } con las
// mismas claves.
//
// RENDIMIENTO: aquí solo van las partes que usa la TIENDA (portada, catálogo,
// ficha, receta, políticas…). Las del panel y el POS (≈ 600 KB de texto que un
// cliente nunca ve) viven en parts/admin.js y se cargan con el panel
// (i18n/adminDict.js). Antes todo viajaba en el trozo inicial de cada visita:
// el diccionario era el 63 % del JS descargado en la portada.
// Si añades una parte nueva y la usa la tienda, ponla aquí; si es solo del
// panel, en parts/admin.js.
// ── Mapa del módulo (FD · 6-dic-2026) ──
// Contenido: 0 claves de texto (es y en llevan las mismas; lo comprueba scripts/check-i18n.mjs). Prefijos principales: .
// Registro: se suma al diccionario del panel desde i18n/parts/index.js → i18n/adminDict.js (solo panel; la tienda tiene
//           su propio diccionario en i18n/translations.js).
// Ojo: no borrar claves a mano: varias se componen en código (`t(prefijo + estado)`); la lista de las posiblemente
//      dinámicas está en docs-final/PENDIENTES.md.
import posRx from "./pos-rx.js";
import password from "./password.js";
import materialChooser from "./material-chooser.js";
import referrals from "./referrals.js";
import photoChooser from "./photo-chooser.js";
import arChooser from "./ar-chooser.js";
import notFound from "./not-found.js";
import policies from "./policies.js";
import offline from "./offline.js";
import f18AffiliatesStore from "./f18-affiliates-store.js";
import f19PayoutsStore from "./f19-payouts-store.js";

export const PARTS = [posRx, password, materialChooser, referrals, photoChooser, arChooser, notFound, policies, offline, f18AffiliatesStore, f19PayoutsStore];
