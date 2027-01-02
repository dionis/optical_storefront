// ─────────────────────────────────────────────────────────────────────────────
// pos/LensPicker.jsx — elegir los lentes de una línea (diseño, material, acabado, tratamientos).
//
// Dónde se usa: paso «Lentes» (StepLenses.jsx). Tres piezas, movidas tal cual desde PosSale.jsx (F6):
//   · lensPresets(catalog, rxForm)  combinaciones de un toque para la montura del paciente (derivadas
//                                    del catálogo y de la receta; no calculan importes);
//   · LensPresets                   los botones de esas combinaciones;
//   · LensPicker                    los selectores, con las mismas reglas que el asistente web.
// Todos los importes los da el servidor (POST /admin/pos/quote); aquí solo se elige.
// ─────────────────────────────────────────────────────────────────────────────
// ── Mapa del módulo (FD · 6-dic-2026) ──
// Usa: HelpTip.jsx, icons.jsx, pos/posSaleRules.js, data/lensCatalog.js, data/lensPricing.js, i18n/LanguageContext.jsx
// Lo usan: PosSale.jsx, pos/StepLenses.jsx
import { useLang } from "../../i18n/LanguageContext.jsx";
import { defaultFinishFor } from "../../data/lensCatalog.js";
import { FRAME_ONLY, PHOTO_COLORS, arGroupFor } from "../../data/lensPricing.js";
import Icon from "../icons.jsx";
import HelpTip from "../HelpTip.jsx";
import { finishFor, isMulti, maxPower } from "./posSaleRules.js";
import WarrantyOffer from "./WarrantyOffer.jsx";
import { offersFor, toggleWarranty } from "./warranty.js";
import "../f17-rx-use.css";

/**
 * Combinaciones de un toque para la montura que trae el cliente (línea
 * `own_frame`): se derivan del catálogo cargado y solo se ofrecen las que
 * encajan con el tipo de receta (misma regla que el selector: monofocal →
 * visión sencilla; multifocal → bifocal o progresivo) y tienen precio en su
 * acabado por defecto. Rellenan `selection`; el selector de abajo sigue
 * editable. No calculan importes: el total lo da el servidor.
 */
export function lensPresets(catalog, rxForm, multiOffer = isMulti(rxForm)) {
  const { DESIGNS, MATERIALS, PHOTO, AR, FINISHES } = catalog;
  // F17: `multiOffer` = se ofrecen bifocal/progresivo (receta multifocal Y uso «completa»); por defecto, como siempre.
  const multi = multiOffer;
  const power = maxPower(rxForm);
  const recommended = MATERIALS.find((m) => power <= m.maxAbs) || MATERIALS[MATERIALS.length - 1];
  const firstOf = (cat) => DESIGNS.find((d) => d.cat === cat) || null;
  const priced = (design, material) => Boolean(design && material && FINISHES?.[design.id]?.[material.id]?.[defaultFinishFor(design.cat)] != null);
  // El material recomendado; si ese diseño no lo tiene con precio, el primero que sí (de más fino a más grueso no: en orden de lista).
  const materialFor = (design) => (priced(design, recommended) ? recommended : MATERIALS.find((m) => priced(design, m)) || null);
  const build = (id, design, extra = {}) => {
    const material = materialFor(design);
    if (!design || !material) return null;
    return { id, selection: { design_code: design.id, material_code: material.id, photo_code: null, ar_code: null, finish: defaultFinishFor(design.cat), ...extra } };
  };
  const sv = firstOf("sv"); const bif = firstOf("bifocal"); const prog = firstOf("prog");
  const arSv = (AR[arGroupFor(sv)] || [])[0]; const arProg = (AR[arGroupFor(prog)] || [])[0];
  const photoSv = PHOTO.find((p) => p.price && p.price.sv != null);
  const list = multi
    ? [build("bifocal", bif), build("prog", prog), arProg && build("prog_ar", prog, { ar_code: arProg.id })]
    : [build("sv_basic", sv), arSv && build("sv_ar", sv, { ar_code: arSv.id }), photoSv && build("sv_photo", sv, { photo_code: photoSv.id })];
  return list.filter(Boolean);
}

/**
 * Componente React `LensPresets`. Props: line, onChange, catalog, rxForm. El contexto, los datos y las reglas
 * están en la cabecera de este archivo.
 */
export function LensPresets({ line, onChange, catalog, rxForm, multi = isMulti(rxForm) }) {
  const { t } = useLang();
  const presets = lensPresets(catalog, rxForm, multi);
  if (!presets.length) return null;
  const sel = line.selection;
  const active = (p) => ["design_code", "material_code", "photo_code", "ar_code"].every((k) => (sel[k] || null) === (p.selection[k] || null)) && (sel.finish || finishFor(catalog, sel.design_code)) === p.selection.finish;
  return (
    <div className="pos-presets" role="group" aria-label={t("adm.pos.preset.title")}>
      <span className="pos-presets-ttl"><Icon name="sparkles" size={14} /> {t("adm.pos.preset.title")}</span>
      <div className="pos-presets-row">
        {presets.map((p) => (
          <button key={p.id} type="button" className={active(p) ? "on" : ""} aria-pressed={active(p)} onClick={() => onChange({ ...line, touched: true, selection: { ...sel, ...p.selection } })}>
            {t(`adm.pos.preset.${p.id}`)}
          </button>
        ))}
      </div>
      <small className="muted">{t("adm.pos.preset.hint")}</small>
    </div>
  );
}

/** Diseño, material y tratamientos de una línea, con las mismas reglas que el asistente web. */
export function LensPicker({ line, onChange, catalog, rxForm, noRx, rxPending = false, multi = isMulti(rxForm), warranties = [], money = null }) {
  const { t, lang } = useLang();
  const { DESIGNS, MATERIALS, BASE_MATERIALS, PHOTO, AR, FINISHES } = catalog;
  const L = (o) => (o ? o[lang] ?? o.es : "");
  const sel = line.selection;
  const design = sel.design_code === "frame-only" ? FRAME_ONLY : DESIGNS.find((d) => d.id === sel.design_code) || null;
  const cat = design?.cat;
  const allowedMatSet = sel.design_code && sel.design_code !== "frame-only" && BASE_MATERIALS?.[sel.design_code] ? new Set(BASE_MATERIALS[sel.design_code]) : null;
  const availMaterials = allowedMatSet ? MATERIALS.filter((m) => allowedMatSet.has(m.id)) : MATERIALS;
  const power = maxPower(rxForm);
  const recommended = availMaterials.find((m) => power <= m.maxAbs) || availMaterials[availMaterials.length - 1];
  const photos = PHOTO.filter((p) => cat && p.price && p.price[cat] != null);
  const ars = design && sel.design_code !== "frame-only" ? AR[arGroupFor(design)] || [] : [];
  const set = (patch) => onChange({ ...line, selection: { ...sel, ...patch } });
  // Filtro por tipo de receta: monofocal → solo visión sencilla; multifocal → bifocal o progresivo.
  // Con la graduación pendiente todavía no se sabe si es monofocal o multifocal: se ofrecen todos.
  const designs = noRx ? [] : rxPending ? DESIGNS : DESIGNS.filter((d) => (multi ? d.cat !== "sv" : d.cat === "sv"));
  // Stock o tallado digital: solo donde el diseño admite los dos (visión
  // sencilla y bifocal). Un acabado sin precio en la lista se ve pero no se
  // elige: el servidor lo rechazaría con `finish_unavailable`.
  const priced = (sel.material_code && FINISHES?.[sel.design_code]?.[sel.material_code]) || { stock: null, digital: null };
  const finishOptions = cat && cat !== "prog" ? ["stock", "digital"] : [];
  const finish = sel.finish || finishFor(catalog, sel.design_code);
  return (
    <div className="pos-lens">
      <label>
        <span>{t("adm.pos.lens.design")}<HelpTip topic="pos.step.lenses" /></span>
        <select value={sel.design_code} onChange={(e) => set({ design_code: e.target.value, material_code: e.target.value === "frame-only" ? null : sel.material_code || recommended?.id, photo_code: null, ar_code: null, finish: finishFor(catalog, e.target.value) })}>
          {sel.design_code === "" && <option value="" disabled>{t("adm.f17.pickLens")}</option>}
          {line.kind !== "own_frame" && <option value="frame-only">{t("adm.pos.lens.frameOnly")}</option>}
          {designs.map((d) => <option key={d.id} value={d.id}>{L(d.label)}</option>)}
        </select>
      </label>
      {sel.design_code !== "frame-only" && (
        <>
          <label>
            <span>{t("adm.pos.lens.material")}<HelpTip topic="pos.step.lenses" /></span>
            <select
              value={sel.material_code || ""}
              onChange={(e) => {
                const material_code = e.target.value || null;
                // Un material sin precio para el acabado elegido vuelve a stock, que es lo que la lista siempre tiene.
                const cell = material_code && FINISHES?.[sel.design_code]?.[material_code];
                const keep = !cell || finishOptions.length === 0 || cell[finish] != null;
                set({ material_code, ...(keep ? {} : { finish: "stock" }) });
              }}
            >
              <option value="">—</option>
              {availMaterials.map((m) => <option key={m.id} value={m.id}>{L(m.label)}{m.id === recommended?.id ? " ★" : ""}</option>)}
            </select>
          </label>
          <label>
            <span>{t("adm.pos.lens.finish")}<HelpTip topic="pos.step.lenses" /></span>
            {finishOptions.length ? (
              <div className="pos-rx-type" role="radiogroup" aria-label={t("adm.pos.lens.finish")}>
                {finishOptions.map((f) => {
                  const unpriced = sel.material_code ? priced[f] == null : false;
                  return (
                    <button
                      key={f}
                      type="button"
                      role="radio"
                      aria-checked={finish === f}
                      className={finish === f ? "on" : ""}
                      disabled={unpriced}
                      title={unpriced ? t("adm.pos.lens.finishUnpriced") : undefined}
                      onClick={() => set({ finish: f })}
                    >
                      {t(`adm.pos.lens.finish.${f}`)}
                    </button>
                  );
                })}
              </div>
            ) : (
              <span className="pos-picked" title={t("adm.pos.lens.finishProg")}>{t("adm.pos.lens.finish.digital")}</span>
            )}
          </label>
          {/* Fotocromático elegido = recuadro con color (dueño, 15-nov-2026: «se me olvida si tiene foto»). */}
          <label className={`pos-lens-photo ${sel.photo_code ? "on" : ""}`}>
            <span>{t("adm.pos.lens.photo")}<HelpTip topic="pos.step.lenses" />{sel.photo_code && <b className="pos-photo-flag">{t("adm.pos.lens.photoOn")}</b>}</span>
            <select value={sel.photo_code || ""} onChange={(e) => set({ photo_code: e.target.value || null })}>
              <option value="">{t("adm.pos.lens.none")}</option>
              {photos.map((p) => <option key={p.id} value={p.id}>{L(p.label)} · {p.colors.map((c) => PHOTO_COLORS[c]?.[lang] || c).join("/")}</option>)}
            </select>
          </label>
          <label>
            <span>{t("adm.pos.lens.ar")}<HelpTip topic="pos.step.lenses" /></span>
            <select value={sel.ar_code || ""} onChange={(e) => set({ ar_code: e.target.value || null })}>
              <option value="">{t("adm.pos.lens.none")}</option>
              {ars.map((a) => <option key={a.id} value={a.id}>{L(a.label)}</option>)}
            </select>
          </label>
          {/* F26: las garantías del antirreflejo, junto al antirreflejo elegido; las de lentes, junto a los lentes. */}
          {money && [...offersFor(warranties, line, "ar"), ...offersFor(warranties, line, "lenses")].map((w) => (
            <WarrantyOffer key={w.id} warranty={w} on={(line.warranty_ids || []).includes(w.id)} onChange={(v) => onChange(toggleWarranty(line, w.id, v))} money={money} />
          ))}
        </>
      )}
      {sel.design_code !== "frame-only" && recommended && <small className="muted">{t("adm.pos.lens.recommended", { m: L(recommended.label) })}</small>}
    </div>
  );
}

/**
 * F17: lo que se está cotizando, arriba del paso Lentes. Con receta multifocal y «solo para lejos / cerca»:
 * «Visión sencilla · solo para lejos (receta multifocal)»; con «completa»: «Receta completa (multifocal) · bifocal o
 * progresivo». Con receta monofocal no se añade nada.
 */
export function RxUseLabel({ multi, use }) {
  const { t } = useLang();
  if (!multi) return null;
  return <p className={`pos-rxuse-label ${use === "full" ? "plain" : ""}`} data-testid="rx-use-label" data-use={use}><Icon name="eye" size={14} /> {t(`adm.f17.lensLabel.${use}`)}</p>;
}
