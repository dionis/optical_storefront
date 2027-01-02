// F25/F26 · documentos de venta con la FORMA del contrato C3 (SPEC-F26), sobre doc24.mjs: foto por línea (`image_url`, `image_source`),
// lista de garantías por línea (`warranties`, `warranty_notes`, `warranty_offered`) y montura del cliente (`own_frame_notice`).
// Lo usan f25-tickets.mjs (documentos impresos) y routes25.mjs (documentos del simulador del panel). Importes en dólares.
import { buildDoc } from "./doc24.mjs";

export const OWN_NOTICE = {
  es: "Montura del cliente: nuestro equipo es profesional y trabaja con el mayor cuidado; normalmente no ocurre ningún problema, pero puede pasar, sobre todo con monturas usadas. La óptica no asume responsabilidad material por la montura que trae el cliente, ni por roturas, defectos o daños que ya tenga o que se produzcan durante el montaje.",
  en: "Customer's own frame: our team is professional and works with the greatest care; problems are rare, but they can happen, especially with used frames. The store assumes no material liability for the frame the customer brings, or for breakage, defects or damage it already has or that occurs during mounting.",
};
export const AR_PRICE = 25;
const cents = (v) => Math.round(v * 100);
/** Rellena hasta EXACTAMENTE 240 caracteres (el tope de la letra pequeña) para el peor caso. */
export const max240 = (t) => { let s = t; while (s.length < 240) s += " Conserve este ticket."; return s.slice(0, 239) + "."; };
/** El catálogo de ejemplo de los documentos (contrato C1 de SPEC-F26, con la incluida del añadido). Importes en dólares aquí. */
export const WARR = {
  maker: { applies_to: "catalog_frame", included: true, price: 0, tax: 0, months: 6, expires_on: "2027-06-20", name: { es: "Garantía del fabricante", en: "Manufacturer warranty" },
    text: { es: "Garantía del fabricante de 6 meses sobre la montura por defectos de fabricación, vigente hasta el 20 jun 2027. No cubre golpes, rayones ni mal uso.", en: "6-month manufacturer warranty on the frame against manufacturing defects, valid until Jun 20, 2027. Knocks, scratches and misuse are not covered." } },
  frame: { applies_to: "frame", price: 30, tax: 2.48, months: 12, expires_on: "2027-12-20", name: { es: "Garantía de montura", en: "Frame warranty" },
    text: { es: "Garantía de 12 meses sobre la montura, pagada ($30.00). Vigente hasta el 20 dic 2027. Incluye mantenimiento y cambio según las condiciones de la tienda; no cubre pérdida ni daño intencional.", en: "12-month frame warranty, paid ($30.00). Valid until Dec 20, 2027. Includes maintenance and replacement under the store's terms; loss and intentional damage are not covered." } },
  ar: { applies_to: "ar", price: AR_PRICE, tax: 2.06, months: 12, expires_on: "2027-12-20", name: { es: "Garantía del antirreflejo", en: "Anti-reflective warranty" },
    text: { es: "Garantía de 12 meses del antirreflejo, pagada ($25.00). Vigente hasta el 20 dic 2027. Cubre desprendimiento o cuarteado del tratamiento con uso normal; no cubre rayones ni golpes.", en: "12-month anti-reflective warranty, paid ($25.00). Valid until Dec 20, 2027. Covers peeling or crazing of the coating under normal use; scratches and impacts are not covered." } },
  lenses: { applies_to: "lenses", price: 19.99, tax: 1.65, months: 6, expires_on: "2027-06-20", name: { es: "Garantía de lentes", en: "Lens warranty" },
    text: { es: "Garantía de 6 meses de los lentes, pagada ($19.99). Vigente hasta el 20 jun 2027. Cubre un cambio por adaptación de la graduación; no cubre roturas ni rayones.", en: "6-month lens warranty, paid ($19.99). Valid until Jun 20, 2027. Covers one remake for prescription adaptation; breakage and scratches are not covered." } },
};

/**
 * Opciones de doc24 (lang, color, age, long, taxable, kind…) más:
 *   frame · ar · lenses: garantías de pago · maker: la incluida del fabricante (solo montura del catálogo) · offered: `warranty_offered`
 *   max: nombres de 40 y letra de 240 caracteres · f24: el documento con la forma del servidor de F24 (`line.warranty`, `warranty_text`)
 *   name: nombre del paciente · own: "none" | "only" (la única línea es del cliente) | "second" (dos líneas, la 2.ª del cliente)
 *   photo: URL de la foto (o (i) => URL; null = sin foto) · offCatalog: la línea 0 es montura de la tienda fuera de catálogo · notice: false para quitar el aviso
 */
export function buildDoc25(o = {}) {
  const own = o.own || "none";
  const doc = buildDoc({ ...o, warranty: false, long: Boolean(o.long || own === "second") });
  const long = Boolean(o.long || own === "second");
  const lang = o.lang || "es";
  const lines = doc.lines.map((l, i) => {
    const isOwn = own === "only" ? i === 0 : own === "second" && i === 1;
    const off = o.offCatalog && i === 0 && !isOwn;
    const picked = [o.maker && !isOwn && !off ? "maker" : null, o.frame && !isOwn ? "frame" : null, o.ar ? "ar" : null, o.lenses ? "lenses" : null].filter(Boolean);
    const warranties = picked.map((k) => {
      const { text, ...w } = WARR[k];
      return { ...w, included: Boolean(w.included), tax: o.taxable ? w.tax : 0, name: o.max ? { es: `${w.name.es} de cobertura total ampliada XL`.slice(0, 40), en: `${w.name.en} extended full coverage XL`.slice(0, 40) } : w.name };
    });
    const base = isOwn ? 165 : 285;
    const list = warranties.reduce((s2, w) => s2 + cents(w.price), cents(base)) / 100;
    const url = typeof o.photo === "function" ? o.photo(i) : o.photo ?? null;
    const source = isOwn ? "customer_photo" : off ? "store_photo" : "catalog";
    return {
      ...l, list, warranty: undefined, warranties, image_url: url, image_source: url ? source : null,
      tax_amount: warranties.reduce((s2, w) => s2 + cents(w.tax), 0) / 100,
      ...(off ? { frame: { ...l.frame, off_catalog: true, color: "Carey", temple: 140 } } : {}),
      ...(isOwn ? { kind: "own_frame", title: "Ray-Ban Clubmaster clásica dorada con varillas de carey del paciente", variant_title: null, sku: null, frame: null, handling: "patient_own_frame",
        own_frame: { description: "Ray-Ban Clubmaster dorada, varilla izquierda floja", has_photo: Boolean(url), brand: "Ray-Ban", model: "RB3016 Clubmaster", color: "Carey/dorado", eye_size: 51, bridge: 21, temple: 145 } } : {}),
    };
  });
  const wsum = (l) => l.warranties.reduce((s, w) => s + cents(w.price), 0);
  const listTotal = lines.reduce((s, l) => s + cents(l.list), 0) / 100;
  const goods = lines.reduce((s, l) => s + cents(l.list) - wsum(l), 0) / 100;
  const discount = long ? Math.round(goods * 10) / 100 : 0;
  const tax = lines.reduce((s, l) => s + cents(l.tax_amount), 0) / 100;
  const total = (cents(listTotal) - cents(discount) + cents(tax)) / 100;
  const payments = o.payments === 3 && long ? doc.payments.slice(0, 3) : doc.payments.map((p, i) => (long || i ? p : { ...p, amount: Math.round(total / 2) }));
  const paid = payments.reduce((s, p) => s + cents(p.amount), 0) / 100;
  // Las notas: una por garantía distinta, con la letra ya resuelta (C3).
  const notes = [];
  for (const k of ["maker", "frame", "ar", "lenses"]) {
    const found = lines.flatMap((l) => l.warranties).find((w) => w.applies_to === WARR[k].applies_to);
    if (found) notes.push({ name: found.name, text: o.max ? { es: max240(WARR[k].text.es), en: max240(WARR[k].text.en) } : WARR[k].text });
  }
  const out = {
    ...doc,
    lines,
    payments,
    totals: { ...doc.totals, list: listTotal, discount, tax, total, paid, balance: (cents(total) - cents(paid)) / 100 },
    warranty_text: undefined,
    warranty_notes: notes,
    warranty_offered: o.offered ?? (notes.length > 0 || null),
    own_frame_notice: own !== "none" && o.notice !== false ? OWN_NOTICE : null,
    tickets: lines.map((line, i) => ({ ...doc.tickets[i], line })),
    terminal: { ...doc.terminal, printer: o.printer || null },
  };
  if (o.name) out.customer = { ...out.customer, name: o.name };
  return o.f24 ? toF24(out) : out;
}

/** El mismo documento como lo manda hoy el servidor de F24 (solo la garantía de montura: `line.warranty` y `warranty_text`). */
export function toF24(doc) {
  const down = (l) => { const w = l.warranties.find((x) => x.applies_to === "frame"); const { warranties, ...rest } = l; return { ...rest, warranty: w ? { months: w.months, price: w.price, tax: w.tax, expires_on: w.expires_on } : null }; };
  const note = doc.warranty_notes.find((n) => /montura|Frame/i.test(n.name.es + n.name.en) && !/fabricante|Manufacturer/i.test(n.name.es));
  const { warranty_notes, warranty_offered, ...rest } = doc;
  const lines = doc.lines.map(down);
  return { ...rest, lines, tickets: doc.tickets.map((tk, i) => ({ ...tk, line: lines[i] })), warranty_text: lines.some((l) => l.warranty) ? note.text : null };
}
