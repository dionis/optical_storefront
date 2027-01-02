// ─────────────────────────────────────────────────────────────────────────────
// pos/warranty.js — el CATÁLOGO DE GARANTÍAS en el panel (F26): funciones puras, sin React ni red.
//
// El dueño define sus garantías en «Productos y precios → Garantías» (nombre, a qué aplica, precio, meses, impuesto, tiendas, texto del ticket).
// El servidor las cotiza y guarda una foto fija en la línea (contrato C1–C3 de SPEC-F26); aquí solo se ofrecen, se reparten en renglones y se
// NORMALIZA lo que llega en las dos formas: la de F26 (`warranties[]`, `warranty_notes[]`, `warranty_offered`) y la de F24 que sigue en
// producción (`line.warranty`, `warranty_text`, `context.frame_warranty`). Los importes salen siempre del servidor.
// ── Mapa del módulo (F26) ──
// Usa: nada (puro)
// Lo usan: PosSale.jsx, PosSaleSummary.jsx, pos/StepPrice.jsx, pos/LensPicker.jsx, pos/WarrantyOffer.jsx, SaleDocuments.jsx,
//          SaleDetailPanel.jsx, pricing/WarrantiesSection.jsx, Patients.jsx, adminF24/F25/F26 test
// ─────────────────────────────────────────────────────────────────────────────

export const WARRANTY_PRICE_MAX_CENTS = 100000;
export const WARRANTY_MONTHS_MIN = 1;
export const WARRANTY_MONTHS_MAX = 60;
export const WARRANTY_NAME_MAX = 40;
export const WARRANTY_TEXT_MAX = 240;
export const WARRANTY_MARKERS = ["{months}", "{price}", "{expires}"];
export const APPLIES_TO = ["frame", "ar", "lenses"];
/** Las incluidas (gratis, del fabricante) admiten además «solo monturas del catálogo». */
export const APPLIES_TO_INCLUDED = ["catalog_frame", ...APPLIES_TO];
/** Notas completas que caben en el bloque fijo del ticket; las demás se resumen en una línea. */
export const DOC_NOTES_MAX = 2;

/** La garantía de montura de F24 (texto y nombre por defecto, los del servidor). */
export const LEGACY_ID = "legacy-frame";
export const DEFAULT_WARRANTY_NAME = { es: "Garantía de montura", en: "Frame warranty" };
export const DEFAULT_WARRANTY_TEXT = {
  es: "Garantía de {months} meses sobre la montura, pagada ({price}). Vigente hasta el {expires}. Incluye mantenimiento y cambio según las condiciones de la tienda; no cubre pérdida ni daño intencional.",
  en: "{months}-month frame warranty, paid ({price}). Valid until {expires}. Includes maintenance and replacement under the store's terms; loss and intentional damage are not covered.",
};

/** El AVISO DE MONTURA DEL CLIENTE (`own_frame_notice` = { text: { es, en } }, ≤ 500) es un texto fijo del negocio (F25). */
export const NOTICE_TEXT_MAX = 500;
export const DEFAULT_OWN_NOTICE = {
  es: "Montura del cliente: nuestro equipo es profesional y trabaja con el mayor cuidado; normalmente no ocurre ningún problema, pero puede pasar, sobre todo con monturas usadas. La óptica no asume responsabilidad material por la montura que trae el cliente, ni por roturas, defectos o daños que ya tenga o que se produzcan durante el montaje.",
  en: "Customer's own frame: our team is professional and works with the greatest care; problems are rare, but they can happen, especially with used frames. The store assumes no material liability for the frame the customer brings, or for breakage, defects or damage it already has or that occurs during mounting.",
};

/** El texto del aviso como lo usa el panel; `undefined` = servidor anterior a F25 (no se enseña nada). */
export function ownNoticeSetting(raw) {
  if (raw === undefined) return null;
  const t = raw?.text && typeof raw.text === "object" ? raw.text : {};
  const pick = (v, fallback) => (typeof v === "string" && v.trim() && v.length <= NOTICE_TEXT_MAX ? v : fallback);
  return { text: { es: pick(t.es, DEFAULT_OWN_NOTICE.es), en: pick(t.en, DEFAULT_OWN_NOTICE.en) } };
}

const num = (v) => (Number.isFinite(Number(v)) ? Number(v) : 0);
const int = (v) => Math.round(num(v));
export const bilingual = (v, lang) => (v && typeof v === "object" ? v[lang] || v.es || v.en || "" : String(v ?? ""));

/**
 * Lo que la tienda ofrece: `context.warranties` (F26, ya filtradas por tienda y ordenadas) o, con el servidor de F24, su único ajuste de montura
 * convertido en una entrada. Sin ninguna de las dos cosas: lista vacía (no se ofrece nada).
 */
export function catalogFromContext(ctx, storeId = null) {
  const here = (w) => !storeId || !Array.isArray(w.establishment_ids) || w.establishment_ids.includes(storeId);
  if (Array.isArray(ctx?.warranties)) return ctx.warranties.filter((w) => w && w.id && w.is_active !== false && APPLIES_TO_INCLUDED.includes(w.applies_to) && here(w));
  const f = ctx?.frame_warranty;
  if (!f || f.enabled === false) return [];
  return [{ id: LEGACY_ID, applies_to: "frame", name: DEFAULT_WARRANTY_NAME, price_cents: int(f.price_cents ?? 3000), months: int(f.months ?? 12), taxable: f.taxable === true }];
}

/** ¿Esta línea (del asistente) puede llevar una garantía de este tipo? */
export function lineAllows(appliesTo, line) {
  if (!line) return false;
  const sel = line.selection || {};
  const lenses = Boolean(sel.design_code) && sel.design_code !== "frame-only";
  if (appliesTo === "frame") return (line.kind === "frame" || line.kind === "store_frame") && !line.is_case;
  if (appliesTo === "catalog_frame") return line.kind === "frame" && !line.is_case;
  if (appliesTo === "ar") return lenses && Boolean(sel.ar_code);
  return appliesTo === "lenses" && lenses;
}
/** Lo que se OFRECE (palomita): solo las de pago. */
export const offersFor = (catalog, line, appliesTo) => (catalog || []).filter((w) => !w.included && w.applies_to === appliesTo && lineAllows(appliesTo, line));
/** Las incluidas que el servidor adjunta solas a esta línea (solo para enseñarlas). */
export const includedFor = (catalog, line) => (catalog || []).filter((w) => w.included && lineAllows(w.applies_to, line));
/** Las elegidas en la línea que siguen existiendo en el catálogo y que la línea todavía puede llevar, en el orden del catálogo. */
export const chosenIn = (catalog, line) => (catalog || []).filter((w) => !w.included && (line?.warranty_ids || []).includes(w.id) && lineAllows(w.applies_to, line));
export function toggleWarranty(line, id, on) {
  const rest = (line.warranty_ids || []).filter((x) => x !== id);
  return { ...line, warranty_ids: on ? [...rest, id] : rest };
}
/** Lo que se manda por línea en la cotización y la venta. Con el servidor de F24: `warranty: true`. */
export function apiWarranty(catalog, line) {
  const chosen = chosenIn(catalog, line);
  if (!chosen.length) return {};
  return chosen.some((w) => w.id === LEGACY_ID) ? { warranty: true } : { warranty_ids: chosen.map((w) => w.id) };
}

/** Las garantías de una línea COTIZADA, en cualquiera de las dos formas. */
export function quotedWarranties(ql) {
  const list = Array.isArray(ql?.warranties) ? ql.warranties : ql?.warranty ? [{ id: LEGACY_ID, applies_to: "frame", name: DEFAULT_WARRANTY_NAME, ...ql.warranty }] : [];
  return list.map((w) => ({ id: w.id, applies_to: w.applies_to, name: w.name || DEFAULT_WARRANTY_NAME, included: w.included === true, months: int(w.months), priceCents: int(w.price_cents), taxCents: int(w.tax_cents) }));
}

/** Las garantías de una línea de DOCUMENTO o de detalle de venta (importes en dólares), en cualquiera de las dos formas. */
export function docLineWarranties(line) {
  const list = Array.isArray(line?.warranties) ? line.warranties : line?.warranty ? [{ applies_to: "frame", name: DEFAULT_WARRANTY_NAME, ...line.warranty }] : [];
  return list.map((w) => ({ applies_to: w.applies_to || "frame", name: w.name || DEFAULT_WARRANTY_NAME, included: w.included === true, months: int(w.months), price: num(w.price ?? num(w.price_cents) / 100), tax: num(w.tax ?? num(w.tax_cents) / 100), expires_on: w.expires_on || null }));
}
/** Las notas (letra pequeña, ya resueltas al vender) del documento. */
export function docWarrantyNotes(doc) {
  if (Array.isArray(doc?.warranty_notes)) return doc.warranty_notes.filter((n) => n && n.text);
  return doc?.warranty_text ? [{ name: DEFAULT_WARRANTY_NAME, text: doc.warranty_text }] : [];
}
/** Una entrada por garantía distinta (la misma en dos líneas se junta y suma), con su nota si la hay. */
export function docWarrantyEntries(lines, notes = []) {
  const out = new Map();
  for (const l of lines || []) {
    for (const w of docLineWarranties(l)) {
      const k = [w.applies_to, bilingual(w.name, "es"), w.months, w.expires_on, w.included].join("|");
      const e = out.get(k);
      if (e) { e.price += w.price; e.tax += w.tax; e.count += 1; } else out.set(k, { ...w, count: 1 });
    }
  }
  const used = new Set();
  // Las incluidas van primero (dueño, 26-dic).
  return [...out.values()].sort((a, b) => Number(b.included) - Number(a.included)).map((e) => {
    const note = notes.find((n) => !used.has(n) && bilingual(n.name, "es") === bilingual(e.name, "es"));
    if (note) used.add(note);
    return { ...e, note: note ? note.text : null };
  });
}

/** El borrador del formulario de la pestaña (dólares y texto). */
export const warrantyDraftOf = (w, lang = "es") => (w
  ? { included: w.included === true, name_es: w.name?.es || "", name_en: w.name?.en || "", applies_to: w.applies_to, price: (int(w.price_cents) / 100).toFixed(2), months: String(w.months), taxable: Boolean(w.taxable), es: w.text?.es || "", en: w.text?.en || "", all_stores: !w.establishment_ids, establishment_ids: w.establishment_ids || [], is_active: w.is_active !== false }
  : { included: false, name_es: "", name_en: "", applies_to: "frame", price: "", months: "12", taxable: false, es: "", en: "", all_stores: true, establishment_ids: [], is_active: true });

const priceCentsOf = (v) => {
  const s = String(v ?? "").replace(/[$,\s]/g, "");
  const n = Number(s);
  return s && Number.isFinite(n) ? Math.round(n * 100) : null;
};
/** Errores del borrador: { campo: clave de i18n }. Vacío = se puede guardar. */
export function warrantyDraftProblems(d) {
  const out = {};
  // Basta escribirlo en un idioma (dueño, 29-dic-2026): el otro lleva las mismas palabras hasta que se traduzca.
  const noName = !String(d.name_es ?? "").trim() && !String(d.name_en ?? "").trim();
  for (const k of ["name_es", "name_en"]) {
    const v = String(d[k] ?? "").trim();
    if ((noName && k === "name_es") || v.length > WARRANTY_NAME_MAX) out[k] = "adm.f26.err.name";
  }
  // Una incluida no se cobra: su precio es $0 y el campo queda bloqueado.
  if (!d.included) {
    const cents = priceCentsOf(d.price);
    if (cents === null || cents < 0 || cents > WARRANTY_PRICE_MAX_CENTS) out.price = "adm.f24.cfg.errPrice";
    else if (d.is_active && cents === 0) out.price = "adm.err.pos.warranty_price_required";
  }
  const months = Number(d.months);
  if (!Number.isInteger(months) || months < WARRANTY_MONTHS_MIN || months > WARRANTY_MONTHS_MAX) out.months = "adm.f24.cfg.errMonths";
  const noText = !String(d.es ?? "").trim() && !String(d.en ?? "").trim();
  for (const k of ["es", "en"]) {
    const v = String(d[k] ?? "").trim();
    if (noText && k === "es") out[k] = "adm.f26.err.textRequired";
    else if (v.length > WARRANTY_TEXT_MAX) out[k] = "adm.err.pos.warranty_text_too_long";
  }
  if (!d.all_stores && !d.establishment_ids.length) out.stores = "adm.f26.err.stores";
  if (!(d.included ? APPLIES_TO_INCLUDED : APPLIES_TO).includes(d.applies_to)) out.applies_to = "adm.f26.err.applies";
  return out;
}
export const warrantyDraftBody = (d) => ({
  name: { es: String(d.name_es).trim() || String(d.name_en).trim(), en: String(d.name_en).trim() || String(d.name_es).trim() },
  applies_to: d.applies_to,
  included: Boolean(d.included),
  price_cents: d.included ? 0 : priceCentsOf(d.price),
  months: Number(d.months),
  taxable: Boolean(d.taxable),
  text: { es: String(d.es).trim() || String(d.en).trim(), en: String(d.en).trim() || String(d.es).trim() },
  establishment_ids: d.all_stores ? null : d.establishment_ids,
  is_active: Boolean(d.is_active),
});

const MONTHS = {
  es: ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"],
  en: ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"],
};
/** «2027-12-20» → «20 dic 2027» / “Dec 20, 2027” (igual que el servidor); lo que no sea una fecha vuelve como llegó. */
export function warrantyDate(ymd, lang) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(ymd ?? ""));
  if (!m || Number(m[2]) < 1 || Number(m[2]) > 12) return String(ymd ?? "");
  const name = MONTHS[lang === "en" ? "en" : "es"][Number(m[2]) - 1];
  return lang === "en" ? `${name} ${Number(m[3])}, ${m[1]}` : `${Number(m[3])} ${name} ${m[1]}`;
}
/** Los marcadores {months}, {price}, {expires} sustituidos; cualquier otra llave se deja como está (nunca falla). Mismo resultado que el servidor. */
export function fillWarrantyText(template, v, lang) {
  const values = { months: String(v.months), price: `$${(Math.round(v.price_cents) / 100).toFixed(2)}`, expires: warrantyDate(v.expires_on, lang) };
  return String(template ?? "").replace(/\{(months|price|expires)\}/g, (_all, k) => values[k]);
}

/** Vigente o vencida a un día dado (ambos «YYYY-MM-DD»; la garantía vale hasta el día de vencimiento incluido). Sin fecha: null. */
export function warrantyStatus(expiresOn, today) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(expiresOn ?? "")) || !/^\d{4}-\d{2}-\d{2}$/.test(String(today ?? ""))) return null;
  return expiresOn >= today ? "active" : "expired";
}

const cents = (dollars) => Math.round((Number(dollars) || 0) * 100);

/**
 * La cotización repartida para enseñar cada garantía como renglón propio. La línea cotizada trae `list` y `unit_price` con las garantías
 * DENTRO; aquí se separan. Nada se recalcula: son restas de centavos de lo que el servidor mandó.
 */
export function splitQuote(quote) {
  const lines = (Array.isArray(quote?.lines) ? quote.lines : []).map((l, index) => {
    const items = quotedWarranties(l).filter((w) => !w.included); // las incluidas son gratis: sin renglón de precio
    const price = items.reduce((s, w) => s + w.priceCents, 0);
    const tax = items.reduce((s, w) => s + w.taxCents, 0);
    return { index, items, priceCents: price, taxCents: tax, listCents: cents(l.list) - price, taxAmountCents: cents(l.tax_amount) - tax, totalCents: cents(l.unit_price) - price - tax };
  });
  const sum = lines.reduce((s, l) => s + l.priceCents, 0);
  const warrantyCents = quote?.warranty_cents != null && Number.isFinite(Number(quote.warranty_cents)) ? Math.round(Number(quote.warranty_cents)) : sum;
  const rows = new Map();
  for (const l of lines) for (const w of l.items) {
    if (w.included) continue; // gratis: no hace renglón de precio
    const r = rows.get(w.id);
    if (r) { r.cents += w.priceCents; r.count += 1; } else rows.set(w.id, { id: w.id, name: w.name, months: w.months, cents: w.priceCents, count: 1 });
  }
  return { warrantyCents, taxCents: lines.reduce((s, l) => s + l.taxCents, 0), lines, rows: [...rows.values()], listWithoutCents: Math.round(Number(quote?.list_cents) || 0) - warrantyCents };
}
