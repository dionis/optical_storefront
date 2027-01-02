// ─────────────────────────────────────────────────────────────────────────────
// print/storeMark.js — la MARCA DE TIENDA de todo lo que se imprime (F26 · P4). Funciones puras, sin React.
//
// Regla del dueño: «en todos los lugares donde se imprime un PDF tiene que cargar el color de la óptica». Un documento de UNA tienda lleva
// arriba su franja de color (docBand.js); uno de VARIAS tiendas lleva una tira de fichas, una por tienda, cada una con su color, su código y su
// nombre. printHtml y printElement (exportUtils.js) la ponen solos si el documento no trae ya una marca, así que un documento nuevo no sale sin color.
//
// Qué tiendas: lo que diga quien imprime (`stores`), y si no dice nada, la elegida en el filtro de tienda del panel («Todas» = todas las visibles).
// El directorio de tiendas (con sus colores) lo publica useStoreTheme.js al cargarlas; aquí no se pide nada a la red.
// ── Mapa del módulo (F26) ──
// Usa: print/docBand.js
// Lo usan: exportUtils.js, print/letterhead.js, useStoreTheme.js, CostBreakdown.jsx, adminF26.test.mjs
// ─────────────────────────────────────────────────────────────────────────────
import { BAND_CSS, bandHtml, normalizeColor } from "./docBand.js";

/** La clave del filtro de tienda del panel (la misma de useStoreTheme.js). */
export const ACTIVE_STORE_KEY = "adm_active_store";

let directory = [];
let online = null;

/**
 * Publica las tiendas visibles. `stores`: [{ id, code, name, color }] ya con su color definitivo; `web`: la tienda en línea (misma forma) o null.
 */
export function setStoreDirectory(stores, web = null) {
  directory = (stores || []).filter((s) => s && s.id !== "web" && s.is_active !== false).map(markOf);
  online = web ? markOf(web) : null;
}

/** La ficha mínima de una tienda para marcar papel. */
function markOf(s) {
  return { id: s.id ?? null, code: String(s.code ?? ""), name: String(s.name ?? ""), color: normalizeColor(s.color), kind: s.kind || "" };
}

function activeSelection() {
  try { return globalThis.localStorage?.getItem(ACTIVE_STORE_KEY) || "all"; } catch { return "all"; }
}

/**
 * Las tiendas que marca un documento.
 * @param {undefined|null|false|string|object|Array} sel  undefined/null = la del filtro del panel; "all" = todas; "web"; un id; una tienda
 *   { id?, code, name, color }; una lista de ids o tiendas; false = sin marca.
 * @returns {Array<{id:string|null,code:string,name:string,color:string|null}>}
 */
export function marksFor(sel) {
  if (sel === false) return [];
  if (Array.isArray(sel)) return sel.flatMap((x) => marksFor(x));
  if (sel && typeof sel === "object") {
    const known = directory.find((s) => (sel.id && s.id === sel.id) || (!sel.id && sel.code && s.code === sel.code));
    const own = markOf(sel);
    return [{ ...own, color: own.color || known?.color || null, code: own.code || known?.code || "", name: own.name || known?.name || "" }];
  }
  const key = sel || activeSelection();
  if (key === "all") return directory.slice();
  if (key === "web") return online ? [online] : [];
  const one = directory.find((s) => s.id === key);
  if (one) return [one];
  if (online && online.id === key) return [online];
  return directory.slice();
}

const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

/** La marca ya hecha: franja (una tienda), tira de fichas (varias) o nada. */
export function storeMarkHtml(marks) {
  const list = (marks || []).filter(Boolean);
  if (!list.length) return "";
  if (list.length === 1) return bandHtml({ color: list[0].color, store: list[0], size: "half" });
  const chips = list.map((s) => {
    const bg = s.color || "#000000";
    return `<span class="schip" data-store-chip="${esc(bg)}" style="--bc:${esc(bg)}"><svg class="sc-sw" aria-hidden="true" focusable="false" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10" preserveAspectRatio="none"><rect width="10" height="10" fill="${esc(bg)}"/></svg>`
      + `<b class="sc-code">${esc(s.code || "—")}</b>${s.name ? `<span class="sc-name">${esc(s.name)}</span>` : ""}</span>`;
  }).join("");
  return `<div class="sstrip" data-store-strip="${list.length}">${chips}</div>`;
}

/** ¿El HTML ya trae marca de tienda? */
export const hasStoreMark = (html) => /data-store-(band|strip)=/.test(String(html || ""));

export const STORE_MARK_CSS = `${BAND_CSS}
  .sstrip{display:flex;flex-wrap:wrap;gap:1.6mm 2.4mm;margin:0 0 3mm;-webkit-print-color-adjust:exact;print-color-adjust:exact;break-inside:avoid;page-break-inside:avoid}
  .sstrip .schip{display:inline-flex;align-items:center;gap:1.6mm;box-sizing:border-box;border:.5mm solid var(--bc,#000);border-radius:1.5mm;padding:0 2mm 0 0;background:#fff;color:#000;line-height:1.1;-webkit-print-color-adjust:exact;print-color-adjust:exact;font-family:Arial,Helvetica,sans-serif;overflow:hidden}
  .sstrip .sc-sw{display:block;flex:0 0 auto;width:8mm;height:6.4mm;-webkit-print-color-adjust:exact;print-color-adjust:exact}
  .sstrip .sc-code{font-size:11pt;font-weight:900;color:#000}
  .sstrip .sc-name{font-size:8pt;font-weight:600;color:#000}
`;
