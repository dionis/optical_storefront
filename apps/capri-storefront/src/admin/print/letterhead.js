// ─────────────────────────────────────────────────────────────────────────────
// print/letterhead.js — el MEMBRETE único de los documentos que salen del panel en PDF (F23).
//
// Para qué sirve: el Vector fiscal, la ventana de contabilidad (F21), el Informe fiscal y las ventanas de detalle del Ejecutivo imprimen con el
// mismo encabezado profesional: logo del negocio, nombre (y razón social), datos de contacto, tiendas incluidas (con dirección y teléfono cuando es
// una sola), período, zona horaria, fecha de emisión, quién lo emite, título del documento y, en cada página, «Página n de N» más la nota de
// presentación de gestión. NADA del cliente va como literal: todo sale de los datos que el panel ya tiene (marca del inquilino, contexto del POS, tiendas,
// sesión); si un dato no existe, se omite — nunca se inventa.
//
// El logo es el MISMO recurso que usa el estado de la tienda (StoreStatement: `TENANT.logo`, y nunca el logo genérico del repositorio: ese
// es de otra marca). Se incrusta como imagen de datos (data:) para que la impresión aislada (iframe) la tenga antes de abrir el diálogo.
//
// Uso (asíncrono porque lee el contexto del POS y el logo):
//   const lh = await buildLetterhead({ t, lang, title, subtitle, items, storeId, fv, me, tz });   // { html, css, business }
//   printHtml({ html: lh.html + cuerpo, css: BASE_CSS + lh.css + css + pageRule(...), title, lang });
// ── Mapa del módulo (F23) ──
// Usa: config/tenant.js, adminApi.js (sesión), posApi.js (contexto del POS: tiendas, zona horaria), ui/dates.js
// Lo usan: FiscalVector.jsx / fiscalVectorPrint.js, PnlBreakdown.jsx / pnlPrint.js, FiscalReport.jsx, ui/DetailModal.jsx (impresión de cualquier ventana)
// ─────────────────────────────────────────────────────────────────────────────
import { TENANT } from "../../config/tenant.js";
import { getSession } from "../adminApi.js";
import { posContext } from "../posApi.js";
import { fetchTenantProfile } from "../adminTenant.js";
import { normalizeColor } from "./docBand.js";
import { STORE_MARK_CSS, marksFor, storeMarkHtml } from "./storeMark.js";

export const esc = (s) => String(s ?? "").replace(/[<>&"]/g, (c) => ({ "<": "&lt;", ">": "&gt;", "&": "&amp;", '"': "&quot;" }[c]));

/** Logos que trae el repositorio (son de otra marca): sin el del inquilino, el documento va con el NOMBRE y sin imagen. */
const GENERIC_LOGOS = ["/logo-oficial.png", "/logo-rubilens.png"];
/** La dirección del logo de ESTA óptica, o null. */
export function brandLogoUrl() {
  const l = TENANT.logo;
  return l && !GENERIC_LOGOS.includes(l) ? l : null;
}

const logoCache = new Map();
/** El logo como imagen de datos (listo para el iframe aislado). Si no se puede leer, la dirección absoluta; sin logo, null. */
export async function logoDataUrl(url = brandLogoUrl()) {
  if (!url) return null;
  if (String(url).startsWith("data:")) return url;
  if (logoCache.has(url)) return logoCache.get(url);
  let out = null;
  try {
    const abs = new URL(url, window.location.href).href;
    try {
      const r = await fetch(abs, { credentials: "omit" });
      if (r.ok) {
        const blob = await r.blob();
        out = await new Promise((res) => { const fr = new FileReader(); fr.onload = () => res(String(fr.result)); fr.onerror = () => res(null); fr.readAsDataURL(blob); });
      }
    } catch { /* red o CORS: se cae a la dirección */ }
    if (!out) out = abs;
  } catch { out = null; }
  logoCache.set(url, out);
  return out;
}

/** Quien emite el documento: la persona en sesión (nombre, o correo). */
export function issuerName(me) {
  const s = (() => { try { return getSession() || {}; } catch { return {}; } })();
  return me?.display_name || me?.name || me?.email || s.display_name || s.name || s.email || s.user?.email || s.user?.name || "";
}

/** «hora de Chicago»: la ciudad sale del nombre de la zona IANA (nunca un nombre fijo). */
export const cityOf = (tz) => String(tz || "").split("/").pop().replace(/_/g, " ");

/** La fecha de emisión, en la zona del negocio. */
export function issuedText(lang, tz, date = new Date()) {
  try { return new Intl.DateTimeFormat(lang === "en" ? "en-US" : "es-US", { dateStyle: "long", timeStyle: "short", ...(tz ? { timeZone: tz } : {}) }).format(date); } catch { return date.toLocaleString(); }
}

/**
 * El perfil del negocio (el mismo que lee «Configuración», GET /admin/tenant) como los campos del membrete. Sólo usa lo que el perfil devuelve:
 * nombre comercial, razón social, teléfono de atención, correo y sitio. Vacío si no hay perfil.
 * @param {object|null} raw Respuesta de `GET /admin/tenant`: { profile, effective }.
 */
export function businessFromProfile(raw) {
  const p = raw?.profile || {}, e = raw?.effective || {};
  const site = String(e.storefrontUrl || "").replace(/^https?:\/\//, "").replace(/\/+$/, "");
  const out = {
    name: p.display_name || e.name || "", legal_name: e.legalName || p.legal_name || "",
    phone: p.support_phone || "", email: e.supportEmail || p.support_email || "", website: site,
  };
  return Object.fromEntries(Object.entries(out).filter(([, v]) => v));
}

let profileCache = null; // { at, value }
/** Quitar la caché del perfil (pruebas, o tras guardar la configuración). */
export function resetBusinessProfile() { profileCache = null; }
/**
 * El perfil del negocio, con caché en memoria (los éxitos duran la sesión; un fallo —401/403 para quien no es dueño, o la red— se recuerda 60 s). Nunca lanza ni
 * muestra error: sin perfil, el membrete sigue con lo que haya.
 */
export async function loadBusinessProfile(fetcher = fetchTenantProfile) {
  const now = Date.now();
  if (profileCache && (profileCache.ok || now - profileCache.at < 60000)) return profileCache.value;
  try {
    const value = businessFromProfile(await fetcher());
    profileCache = { at: now, ok: true, value };
    return value;
  } catch {
    profileCache = { at: now, ok: false, value: {} };
    return {};
  }
}

/**
 * Los datos del negocio que existan: nombre de marca, razón social, número fiscal, sitio, teléfono, correo y dirección. Fuentes (de menor a mayor prioridad):
 * el contexto del POS (`ctx.business`), el perfil del negocio (`profile`, de `businessFromProfile`) y lo que trae el documento del servidor (`fv.business`); sin nada, la marca del inquilino. Lo que falte se omite.
 */
export function businessOf({ ctx = null, fv = null, profile = null } = {}) {
  const b = { ...(ctx?.business || {}), ...(profile || {}), ...(fv?.business || {}) };
  const brand = b.name || TENANT.name || "";
  const legal = b.legal_name && b.legal_name !== brand ? b.legal_name : null;
  return {
    name: brand, brand, legal: legal || null,
    taxId: b.tax_id || b.ein || b.fiscal_id || null,
    site: b.website || b.site || b.url || TENANT.site || null,
    phone: b.phone || null, email: b.email || null, address: b.address || null,
  };
}

/** Las tiendas que entran en el documento (con dirección y teléfono si el panel los tiene). `storeId` null = todas las que ve quien emite. */
export function storesOf({ ctx = null, fv = null, storeId = null } = {}) {
  const list = (ctx?.stores?.length ? ctx.stores : fv?.scope?.stores) || [];
  const rows = list.filter((s) => s && s.id !== "web" && (!storeId || s.id === storeId));
  return rows.map((s) => ({ id: s.id, code: s.code || "", name: s.name || "", address: s.address || "", phone: s.phone || "", color: normalizeColor(s.color) }));
}

/**
 * El membrete (HTML) y su CSS.
 * @param {object} p
 * @param {string|null} p.logo Imagen de datos (o dirección) del logo.
 * @param {{name:string,legal?:string|null,taxId?:string|null,site?:string|null,phone?:string|null,email?:string|null,address?:string|null}} p.business
 * @param {string} p.title Título del documento.
 * @param {string} [p.subtitle]
 * @param {Array<[string,string]>} [p.items] Pares «etiqueta, valor» (período, zona horaria, emitido…); los vacíos se omiten.
 * @param {Array<{id?:string,code?:string,name?:string,address?:string,phone?:string,color?:string|null}>} [p.stores] Tiendas incluidas: una sola lleva arriba su franja
 *   de color; varias, una tira de fichas con el color de cada una bajo el membrete (F26). Sin tiendas, la(s) del filtro del panel.
 * @param {(k:string, p?:object)=>string} p.t
 */
export function letterheadHtml({ logo, business, title, subtitle = "", items = [], stores = [], t }) {
  const contact = [business.taxId ? `${t("adm.f23.lh.taxId")} ${business.taxId}` : "", business.site, business.phone, business.email].filter(Boolean);
  const storeName = (x) => [x.code, x.name].filter(Boolean).join(" · ");
  const storeFull = (x) => [storeName(x), [x.address, x.phone].filter(Boolean).join(" · ")].filter(Boolean).join(" — ");
  const storesLabel = stores.length === 1 ? t("adm.f23.lh.store") : t("adm.f23.lh.stores");
  // Hasta 6 tiendas: una línea compacta por tienda («código · nombre — dirección · teléfono»); con más, sólo los nombres.
  const storesHtml = !stores.length ? "" : stores.length <= 6
    ? `<div class="lh2-stores"><b>${esc(storesLabel)}:</b><ul>${stores.map((x) => `<li>${esc(storeFull(x))}</li>`).join("")}</ul></div>`
    : `<div class="lh2-stores"><b>${esc(storesLabel)}:</b> ${esc(stores.map(storeName).join(", "))} (${stores.length})</div>`;
  const all = items.filter(([, v]) => v !== undefined && v !== null && String(v).trim() !== "");
  // F26: el color de la(s) tienda(s) siempre sale: franja arriba (una) o tira bajo el membrete (varias).
  const marks = marksFor(stores.length ? stores : undefined);
  const band = marks.length === 1 ? storeMarkHtml(marks) : "";
  const strip = marks.length > 1 ? storeMarkHtml(marks) : "";
  return `${band}<header class="lh2">
<div class="lh2-top"><div class="lh2-brand">${logo ? `<img class="lh2-logo" src="${esc(logo)}" alt="">` : ""}<div class="lh2-name"><h1>${esc(business.name)}</h1>${business.legal ? `<p class="lh2-legal">${esc(business.legal)}</p>` : ""}${business.address ? `<p class="lh2-c">${esc(business.address)}</p>` : ""}${contact.length ? `<p class="lh2-c">${contact.map(esc).join(" · ")}</p>` : ""}</div></div>
<div class="lh2-doc"><h2>${esc(title)}</h2>${subtitle ? `<p>${esc(subtitle)}</p>` : ""}</div></div>
${storesHtml}${all.length ? `<dl class="lh2-meta">${all.map(([k, v]) => `<div><dt>${esc(k)}</dt><dd>${esc(v)}</dd></div>`).join("")}</dl>` : ""}
</header>${strip}`;
}

export const LETTERHEAD_CSS = `${STORE_MARK_CSS}
.lh2{border-bottom:2.5pt solid #1F2A44;padding-bottom:6pt;margin-bottom:6pt}
.lh2-top{display:flex;justify-content:space-between;align-items:flex-start;gap:16pt}
.lh2-brand{display:flex;align-items:center;gap:10pt;min-width:0}
.lh2-logo{display:block;max-height:34pt;max-width:120pt;width:auto;height:auto;object-fit:contain}
.lh2-name h1{margin:0;font-size:15pt;line-height:1.15;color:#1F2A44;letter-spacing:.005em}
.lh2-legal{margin:1pt 0 0;font-size:8.6pt;color:#374151}.lh2-c{margin:1pt 0 0;font-size:8pt;color:#4B5563}
.lh2-doc{text-align:right;flex:0 1 46%}.lh2-doc h2{margin:0;font-size:12.5pt;line-height:1.2;color:#111827;font-weight:700}.lh2-doc p{margin:2pt 0 0;font-size:8.6pt;color:#374151}
.lh2-stores{margin:5pt 0 0;font-size:8.3pt;line-height:1.3;color:#111827}.lh2-stores b{color:#1F2A44}.lh2-stores ul{margin:1pt 0 0;padding:0;list-style:none}.lh2-stores li{margin:0;overflow-wrap:anywhere}
.lh2-meta{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:2pt 16pt;margin:6pt 0 0;padding:0}
.lh2-meta div{display:flex;gap:5pt;font-size:8.3pt;line-height:1.3;min-width:0}.lh2-meta dt{flex:0 0 auto;margin:0;font-weight:700;color:#1F2A44}.lh2-meta dt::after{content:":"}.lh2-meta dd{margin:0;color:#111827;min-width:0;overflow-wrap:anywhere}`;

/** La base común de un documento impreso (tipografía y reinicio). */
export const BASE_CSS = `*{box-sizing:border-box;-webkit-print-color-adjust:exact;print-color-adjust:exact}
body{margin:0;font:9.5pt/1.38 -apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif;color:#111827;font-variant-numeric:tabular-nums}`;

const cssStr = (x) => `"${String(x).replace(/["\\]/g, "\\$&").replace(/\r?\n/g, "\\A ")}"`;
/** «Página {n} de {total}» → contenido CSS con los contadores de página. */
const pageContent = (tpl) => {
  const out = [];
  String(tpl).split(/(\{n\}|\{total\})/).forEach((p) => {
    if (p === "{n}") out.push("counter(page)");
    else if (p === "{total}") out.push("counter(pages)");
    else if (p) out.push(`"${p.replace(/["\\]/g, "\\$&")}"`);
  });
  return out.join(" ");
};
/**
 * La regla @page: carta, márgenes y el pie de cada página — a la izquierda `footText` (negocio · tienda · período y la nota de presentación de
 * gestión) y a la derecha «Página n de N».
 */
export const pageRule = (pageTpl, footText = "", { size = "Letter portrait" } = {}) => `@page{size:${size};margin:13mm 12mm 17mm;${footText ? `@bottom-left{content:${cssStr(footText)};white-space:pre-wrap;width:68%;font:7.5pt/1.3 -apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif;color:#4B5563;vertical-align:top;padding-top:3mm}` : ""}@bottom-right{content:${pageContent(pageTpl)};font:8.5pt -apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif;color:#374151}}`;

/**
 * Arma el membrete con los datos del panel. Lee el contexto del POS (con caché) y el logo; nunca falla: sin contexto, usa lo que haya.
 * @param {object} p
 * @param {(k:string,p?:object)=>string} p.t
 * @param {string} p.lang
 * @param {string} p.title
 * @param {string} [p.subtitle]
 * @param {Array<[string,string]>} [p.items] Se ponen después de la(s) tienda(s).
 * @param {string|null} [p.storeId] null = todas las tiendas visibles; `false` = no nombrar tiendas.
 * @param {object|null} [p.fv] Documento del servidor con `business` / `scope.stores`.
 * @param {object|null} [p.me]
 * @param {string} [p.tz]
 * @param {boolean} [p.withIssue=true] Añade «Zona horaria», «Emitido» y «Emitido por».
 * @param {Date} [p.at]
 */
export async function buildLetterhead({ t, lang, title, subtitle = "", items = [], storeId = null, fv = null, me = null, tz = "", withIssue = true, at = new Date() }) {
  let ctx = null;
  try { ctx = await posContext(); } catch { ctx = null; }
  const logo = await logoDataUrl();
  const profile = await loadBusinessProfile();
  const business = businessOf({ ctx, fv, profile });
  const stores = storeId === false ? [] : storesOf({ ctx, fv, storeId });
  const zone = tz || fv?.timezone || ctx?.timezone || "";
  const issue = withIssue ? [
    ...(zone ? [[t("adm.f23.lh.tz"), t("adm.f21.tzLabel", { city: cityOf(zone) })]] : []),
    [t("adm.f23.lh.issued"), issuedText(lang, zone, at)],
    ...(issuerName(me) ? [[t("adm.f23.lh.issuer"), issuerName(me)]] : []),
  ] : [];
  return { html: letterheadHtml({ logo, business, title, subtitle, items: [...items, ...issue], stores, t }), css: LETTERHEAD_CSS, business, logo, stores, ctx };
}
