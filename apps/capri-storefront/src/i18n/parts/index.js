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
import posRx from "./pos-rx.js";
import password from "./password.js";
import materialChooser from "./material-chooser.js";
import referrals from "./referrals.js";
import photoChooser from "./photo-chooser.js";
import arChooser from "./ar-chooser.js";
import notFound from "./not-found.js";
import policies from "./policies.js";
import offline from "./offline.js";

export const PARTS = [posRx, password, materialChooser, referrals, photoChooser, arChooser, notFound, policies, offline];
