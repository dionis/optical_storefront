// Registro del contenido de los seis documentos. Cada módulo exporta { es, en }
// con la MISMA forma (se comprueba con un script en la verificación de T04).
import { POLICY_DOCS } from "./slugs.js";
import envios from "./envios.js";
import garantia from "./garantia.js";
import privacidad from "./privacidad.js";
import terminos from "./terminos.js";
import cookies from "./cookies.js";
import salud from "./salud.js";
import parties from "./parties.js";

const CONTENT = {
  envios,
  "garantia-y-devoluciones": garantia,
  privacidad,
  terminos,
  cookies,
  "aviso-de-salud": salud,
};

export { POLICY_DOCS, parties };

/** Contenido de un documento en un idioma, o null si el slug no existe. */
export function getPolicyContent(slug, lang) {
  const doc = CONTENT[slug];
  if (!doc) return null;
  return doc[lang] || doc.es;
}

export const hasPolicy = (slug) => Object.prototype.hasOwnProperty.call(CONTENT, slug);
export const getParties = (lang) => parties[lang] || parties.es;
export const ALL_CONTENT = CONTENT;
