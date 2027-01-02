// ─────────────────────────────────────────────────────────────────────────────
// pos/correction.js — lo que se manda al CORREGIR los artículos de una venta (F27). Funciones puras.
//
// El servidor deja como estaba todo lo que no se manda: aquí solo sale lo que la persona cambió. Los importes NO se calculan en el panel
// (los da la vista previa del servidor); aquí solo se comparan textos y se pasan a centavos las dos cifras escritas.
// ── Mapa del módulo (F27) ──
// Usa: nada. Lo usan: EditSaleWindow.jsx, adminF27.test.mjs
// ─────────────────────────────────────────────────────────────────────────────
export const REASONS = ["customer_changed_mind", "entry_mistake", "out_of_stock", "other"];
export const NOTE_MIN_OTHER = 5;
export const NOTE_MAX = 500;
export const SPEC_KEYS = ["brand", "model", "color", "eye_size", "bridge", "temple"];
const SEL_KEYS = ["design_code", "material_code", "photo_code", "ar_code", "finish"];

const text = (v) => (v === null || v === undefined ? "" : String(v));
/** «129.5» → 12950; vacío o no numérico → null. */
export const centsOf = (v) => { const s = text(v).replace(/[$,\s]/g, ""); if (!s) return null; const n = Number(s); return Number.isFinite(n) && n >= 0 ? Math.round(n * 100) : null; };
const num = (v) => Number(text(v).replace(/[$,\s]/g, ""));

/**
 * El estado editable de una línea, con lo vendido.
 * @param {object} view Línea de la vista previa del servidor (`before.lines[]`).
 * @param {object} [docLine] La misma línea en el documento del recibo (medidas y foto).
 * @param {number|null} [costCents] Costo de la montura de la tienda, si quien mira lo puede ver.
 */
export function initLine(view, docLine = null, costCents = null) {
  const specs = docLine?.own_frame || docLine?.frame || {};
  return {
    key: view.line_item_id,
    line_item_id: view.line_item_id,
    kind: view.kind,
    variant_id: view.variant_id,
    title: view.title || docLine?.title || "",
    variant_title: view.variant_title || null,
    image: docLine?.image_url || null,
    selection: Object.fromEntries(SEL_KEYS.map((k) => [k, view[`${k}`] ?? null])),
    warranty_ids: (view.warranties || []).filter((w) => !w.included).map((w) => w.id),
    specs: Object.fromEntries(SPEC_KEYS.map((k) => [k, text(specs[k])])),
    description: text(view.description),
    price: view.kind === "store_frame" && view.frame_list != null ? String(view.frame_list) : "",
    cost: view.kind === "store_frame" && costCents != null ? String(costCents / 100) : "",
    replaced: false,
    photo: null,
  };
}

const sameSet = (a, b) => a.length === b.length && [...a].sort().join("|") === [...b].sort().join("|");
const specsOut = (specs) => Object.fromEntries(Object.entries(specs || {}).filter(([, v]) => text(v).trim() !== "").map(([k, v]) => [k, text(v).trim()]));

/** Lo que se manda de UNA línea, o null si no cambió. */
export function lineBody(base, cur) {
  const out = { line_item_id: cur.line_item_id };
  if (cur.replaced) {
    out.kind = cur.kind;
    out.selection = cur.selection;
    out.warranty_ids = cur.warranty_ids;
    if (cur.kind === "frame") out.variant_id = cur.variant_id;
    else {
      if (cur.kind === "own_frame") out.own_frame = specsOut(cur.specs);
      else out.store_frame = { ...specsOut(cur.specs), price: num(cur.price), cost: num(cur.cost) };
      if (cur.description.trim()) out.description = cur.description.trim();
      if (cur.photo) out.photo = cur.photo;
    }
    return out;
  }
  if (SEL_KEYS.some((k) => text(base.selection[k]) !== text(cur.selection[k]))) out.selection = cur.selection;
  if (!sameSet(base.warranty_ids, cur.warranty_ids)) out.warranty_ids = cur.warranty_ids;
  if (cur.kind !== "frame") {
    const changed = Object.fromEntries(Object.entries(specsOut(cur.specs)).filter(([k, v]) => v !== text(base.specs[k]).trim()));
    if (Object.keys(changed).length) out[cur.kind === "own_frame" ? "own_frame" : "store_frame"] = changed;
  }
  if (cur.kind === "store_frame") {
    const price = centsOf(cur.price), cost = centsOf(cur.cost);
    if (price !== null && price !== centsOf(base.price)) out.frame_price_cents = price;
    if (cost !== null && cost !== centsOf(base.cost)) out.frame_cost_cents = cost;
  }
  return Object.keys(out).length > 1 ? out : null;
}

/** Las líneas cambiadas. `base` y `cur` van en el mismo orden. */
export const linesBody = (base, cur) => cur.map((l, i) => lineBody(base[i], l)).filter(Boolean);

/** ¿Lo único que cambia es el costo? (no exige motivo del cliente ni confirmación del laboratorio). */
export const costOnly = (lines) => lines.length > 0 && lines.every((l) => Object.keys(l).every((k) => k === "line_item_id" || k === "frame_cost_cents"));

/** El mensaje grande de la comparación: quién le debe a quién. */
export function moneyMessage(preview) {
  const diff = Math.round((Number(preview?.diff?.total) || 0) * 100);
  const balance = Math.round((Number(preview?.after?.totals?.balance) || 0) * 100);
  if (balance < 0) return { key: "credit", value: -balance / 100, balance: balance / 100 };
  if (diff > 0) return { key: "pays", value: diff / 100, balance: balance / 100 };
  if (diff < 0) return { key: "less", value: -diff / 100, balance: balance / 100 };
  return { key: "same", value: 0, balance: balance / 100 };
}

/** ¿Se puede guardar? Devuelve el primer impedimento o null. */
export function blocker({ lines, preview, reason, note, ack, approved }) {
  if (!lines.length) return "nothing";
  if (!preview) return "preview";
  if (costOnly(lines)) return null;
  if (!reason) return "reason";
  if (reason === "other" && note.trim().length < NOTE_MIN_OTHER) return "note";
  if (preview.requires_ack && !ack) return "ack";
  if (preview.needs_approval && !approved) return "approval";
  return null;
}

/** El cuerpo de «aplicar»: exactamente lo que se vio en la vista previa. */
export function applyBody({ lines, preview, reason, note, ack, approvalId = null }) {
  const only = costOnly(lines);
  return {
    lines,
    reason: only ? "cost_fix" : reason,
    ...(!only && note.trim() ? { note: note.trim() } : {}),
    expected_total_cents: preview.expected_total_cents,
    ...(preview.requires_ack && ack ? { ack_in_lab: true } : {}),
    ...(approvalId ? { approval_id: approvalId } : {}),
  };
}

/** Garantías pagadas que se vuelven a cobrar a otro precio en una línea recotizada: [{ name, before, after }]. */
export function repricedWarranties(preview) {
  const out = [];
  for (const a of preview?.after?.lines || []) {
    if (!a.changed) continue;
    const b = (preview.before.lines || []).find((x) => x.line_item_id === a.line_item_id);
    for (const w of a.warranties || []) {
      const was = (b?.warranties || []).find((x) => x.id === w.id);
      if (!w.included && was && Math.round(was.price * 100) !== Math.round(w.price * 100)) out.push({ name: w.name, before: was.price, after: w.price });
    }
  }
  return out;
}

const CHANGE_LIST = { Lentes: "DESIGNS", Lenses: "DESIGNS", Material: "MATERIALS", "Fotocromático": "PHOTO", Photochromic: "PHOTO", Antirreflejo: "AR", "Anti-reflective": "AR", Acabado: "FINISH", Finish: "FINISH" };
const FINISH = { stock: "Stock", digital: { es: "Tallado digital", en: "Digital surfacing" } };
/** Los cambios del servidor nombran los lentes por su código de lista («sv», «ar-…»): se enseñan con su nombre. */
export function humanizeChange(line, catalog, lang) {
  const m = /^([^:]+): (.*) → (.*)$/.exec(line || "");
  const list = m && CHANGE_LIST[m[1]];
  if (!list) return line;
  const all = list === "AR" ? Object.values(catalog?.AR || {}).flat() : list === "FINISH" ? [] : catalog?.[list] || [];
  const name = (code) => {
    if (list === "FINISH") { const f = FINISH[code]; return f ? (typeof f === "string" ? f : f[lang] || f.es) : code; }
    if (code === "solo montura / frame only") return lang === "en" ? "frame only" : "solo montura";
    const label = all.find((x) => x.id === code)?.label;
    return label ? label[lang] || label.es || code : code;
  };
  return `${m[1]}: ${name(m[2])} → ${name(m[3])}`;
}
