// Los seis documentos del Centro de políticas: orden, icono y ruta. Solo datos
// ligeros (sin texto), para que el pie de página —que está en el bundle inicial—
// pueda listar los enlaces sin arrastrar el contenido de cada documento.
// Los nombres y frases viven en i18n/parts/policies.js (pol.doc.<slug>.*).
export const POLICY_DOCS = [
  { slug: "envios", icon: "camion" },
  { slug: "garantia-y-devoluciones", icon: "escudo" },
  { slug: "privacidad", icon: "candado" },
  { slug: "terminos", icon: "documento" },
  { slug: "cookies", icon: "galleta" },
  { slug: "aviso-de-salud", icon: "ojo" },
];

export const POLICY_SLUGS = POLICY_DOCS.map((d) => d.slug);
export const policyPath = (slug) => `/politicas/${slug}`;
