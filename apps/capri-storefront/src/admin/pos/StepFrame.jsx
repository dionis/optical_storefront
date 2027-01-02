// ─────────────────────────────────────────────────────────────────────────────
// pos/StepFrame.jsx — paso 2 «Montura» de Nueva venta.
//
// Dónde se usa: PosSale.jsx. De dónde sale la montura (decisión del dueño, 9-nov-2026): del catálogo (se busca
// y se cobra al precio de la lista), de la tienda fuera de catálogo (se describe, con precio y costo) o la que
// trae el paciente (se describe y no se cobra). Una sola montura por venta.
// Movido TAL CUAL desde PosSale.jsx (F6, 6-dic-2026): el JSX es el mismo, y el estado, los efectos,
// las validaciones y las llamadas al servidor siguen en PosSale.jsx, que le pasa lo que necesita por props.
// ─────────────────────────────────────────────────────────────────────────────
// ── Mapa del módulo (FD · 6-dic-2026) ──
// Usa: HelpTip.jsx, PosCapture.jsx, PosFrameCard.jsx, PosFramePhoto.jsx, PosFrameSearch.jsx, icons.jsx,
//      pos/posSaleRules.js, i18n/LanguageContext.jsx
// Lo usan: PosSale.jsx
import { useLang } from "../../i18n/LanguageContext.jsx";
import Icon from "../icons.jsx";
import HelpTip from "../HelpTip.jsx";
import PosFrameSearch from "../PosFrameSearch.jsx";
import PosFramePhoto from "../PosFramePhoto.jsx";
import PosCapture from "../PosCapture.jsx";
import PosFrameCard from "../PosFrameCard.jsx";
import { FRAME_MODES, OWN_SIZE, STORE_COST_MAX, STORE_PRICE_MAX, ownSizeBad, storeCostBad, storePriceBad } from "./posSaleRules.js";

/**
 * Componente React `StepFrame`. Props: lines, setLines, frameMode, setFrameMode, ownTried, setOwnTried, store,
 * m, addFrame, setFrameListOpen, viewFrame, own, setOwn, nameBad, priceBad, costBad, addOwn, onOwnPhoto. El
 * contexto, los datos y las reglas están en la cabecera de este archivo.
 */
export default function StepFrame({ ownNotice = null, lines, setLines, frameMode, setFrameMode, ownTried, setOwnTried, store, m, addFrame, setFrameListOpen, viewFrame, own, setOwn, nameBad, priceBad, costBad, addOwn, onOwnPhoto }) {
  const { t, lang } = useLang();
  // F25: con montura del cliente, el vendedor le lee el aviso (el mismo que sale en todos los documentos).
  const showNotice = ownNotice && (lines.length ? lines.some((l) => l.kind === "own_frame") : frameMode === "own");
  return (
    <>
      {/* Una sola montura por venta: del inventario o la del cliente. Elegida una, las dos vías se cierran hasta quitarla. */}
      {lines.length === 0 ? (
        <>
          {/* ¿De dónde sale la montura? Tres formas, una sola montura por venta. */}
          <p className="pos-frame-mode-title">{t("adm.pos.fm.label")}<HelpTip topic="pos.ownFrame" /></p>
          <div className="pos-frame-mode" role="radiogroup" aria-label={t("adm.pos.fm.label")}>
            {FRAME_MODES.map((fm) => (
              <button key={fm.key} type="button" role="radio" aria-checked={frameMode === fm.key} className={frameMode === fm.key ? "on" : ""} onClick={() => { setFrameMode(fm.key); setOwnTried(false); }}>
                <Icon name={fm.icon} size={18} />
                <span><b>{t(`adm.pos.fm.${fm.key}`)}</b><small>{t(`adm.pos.fm.${fm.key}.hint`)}</small></span>
              </button>
            ))}
          </div>
          {frameMode === "catalog" && ownTried && <div className="pos-frame-missing" role="alert"><Icon name="alert" size={15} /> {t("adm.pos.fm.pickFirst")}</div>}
          {frameMode === "catalog" && <PosFrameSearch storeId={store?.id} money={m} onAdd={addFrame} onOpenChange={setFrameListOpen} onView={viewFrame} />}
          {frameMode !== "catalog" && (
            <div className={`pos-own ${frameMode === "store" ? "is-store" : ""}`}>
              {/* Marca, modelo, color y las 3 medidas de la varilla (ancho del lente – puente – varilla) para el laboratorio. */}
              <div className="pos-own-grid">
                <label className={nameBad ? "err" : ""}><span>{t("adm.pos.own.brand")}{frameMode === "store" && <i className="pos-req"> *</i>}</span><input maxLength={60} aria-invalid={nameBad || undefined} value={own.brand} onChange={(e) => setOwn((o) => ({ ...o, brand: e.target.value }))} placeholder={t("adm.pos.own.brandPh")} autoCapitalize="words" enterKeyHint="next" /></label>
                <label className={nameBad ? "err" : ""}>{t("adm.pos.own.model")}<input maxLength={60} aria-invalid={nameBad || undefined} value={own.model} onChange={(e) => setOwn((o) => ({ ...o, model: e.target.value }))} placeholder={t("adm.pos.own.modelPh")} autoCapitalize="characters" enterKeyHint="next" /></label>
                <label>{t("adm.pos.own.color")}<input maxLength={40} value={own.color} onChange={(e) => setOwn((o) => ({ ...o, color: e.target.value }))} placeholder={t("adm.pos.own.colorPh")} autoCapitalize="sentences" enterKeyHint="next" /></label>
              </div>
              {nameBad && <small className="field-err pos-own-err" role="alert">{t(frameMode === "store" ? "adm.err.pos.store_frame_needs_name" : "adm.pos.own.needDescription")}</small>}
              <fieldset className="pos-own-size">
                <legend>{t("adm.pos.own.size")} <small className="muted">{t("adm.pos.own.sizeHint")}</small></legend>
                {Object.keys(OWN_SIZE).map((k) => (
                  <label key={k} className={ownSizeBad(k, own[k]) ? "err" : ""}>
                    {t(`adm.pos.own.${k}`)}
                    <span className="pos-own-mm">
                      <input inputMode="decimal" maxLength={5} value={own[k]} placeholder={OWN_SIZE[k][2]} aria-invalid={ownSizeBad(k, own[k]) || undefined}
                        onChange={(e) => setOwn((o) => ({ ...o, [k]: e.target.value.replace(/[^\d.,]/g, "") }))} enterKeyHint="next" />
                      <small>mm</small>
                    </span>
                    {ownSizeBad(k, own[k]) && <small className="field-err" role="alert">{t("adm.pos.own.range", { min: OWN_SIZE[k][0], max: OWN_SIZE[k][1] })}</small>}
                  </label>
                ))}
              </fieldset>
              {frameMode === "store" && (
                <label className={`pos-store-price ${priceBad ? "err" : ""}`}>
                  <span>{t("adm.pos.store.price")}<i className="pos-req"> *</i></span>
                  <span className="pos-money-in"><b>$</b>
                    <input inputMode="decimal" maxLength={9} value={own.price} placeholder="0.00" aria-invalid={priceBad || undefined}
                      onChange={(e) => setOwn((o) => ({ ...o, price: e.target.value.replace(/[^\d.]/g, "") }))} enterKeyHint="done" />
                  </span>
                  {storePriceBad(own.price) ? <small className="field-err" role="alert">{t("adm.pos.store.priceRange", { max: STORE_PRICE_MAX })}</small> : priceBad ? <small className="field-err" role="alert">{t("adm.pos.store.priceMissing")}</small> : <small className="muted">{t("adm.pos.store.priceHint")}</small>}
                </label>
              )}
              {/* Costo de la montura (T09): lo que pagó la óptica. Obligatorio, el 0 vale; no sale en el recibo. */}
              {frameMode === "store" && (
                <label className={`pos-store-price pos-store-cost ${costBad ? "err" : ""}`}>
                  <span>{t("adm.pos.store.cost")}<i className="pos-req"> *</i></span>
                  <span className="pos-money-in"><b>$</b>
                    <input inputMode="decimal" maxLength={9} value={own.cost} placeholder="0.00" aria-invalid={costBad || undefined}
                      onChange={(e) => setOwn((o) => ({ ...o, cost: e.target.value.replace(/[^\d.]/g, "") }))} enterKeyHint="done" />
                  </span>
                  {storeCostBad(own.cost) ? <small className="field-err" role="alert">{t("adm.pos.store.costRange", { max: STORE_COST_MAX })}</small> : costBad ? <small className="field-err" role="alert">{t("adm.pos.store.costMissing")}</small> : <small className="muted">{t("adm.pos.store.costHint")}</small>}
                </label>
              )}
              <label>{t("adm.pos.own.notes")}<input maxLength={160} value={own.description} onChange={(e) => setOwn((o) => ({ ...o, description: e.target.value }))} placeholder={t(frameMode === "store" ? "adm.pos.store.notesPh" : "adm.pos.own.placeholder")} autoCapitalize="sentences" enterKeyHint="done" /></label>
              {/* Cámara trasera o galería; vista previa con «Repetir foto». La foto se reduce en photoDataUrl (imagePrep). */}
              {frameMode === "store" && <span className="pos-store-photo-title">{t("adm.pos.store.photoTitle")}</span>}
              <PosCapture onFile={onOwnPhoto} preview={own.photo} cameraLabel={t("adm.pos.own.photo")} fileLabel={t("adm.pos.own.file")}
                onClear={() => setOwn((o) => ({ ...o, photo: null }))} previewAlt={t("adm.pos.own.tag")} />
              <small className="muted">{t(frameMode === "store" ? "adm.pos.store.hint" : "adm.pos.own.hint")}</small>
              <button type="button" className="btn-sm primary" onClick={addOwn}>{t(frameMode === "store" ? "adm.pos.store.save" : "adm.pos.own.save")}</button>
            </div>
          )}
        </>
      ) : <small className="muted">{t("adm.pos.frame.onlyOne")}</small>}
      {showNotice && (
        <aside className="pos-own-notice" data-testid="own-frame-notice" role="note">
          <b><Icon name="alert" size={14} /> {t("adm.f25.doc.ownTitle")}</b>
          <small>{t("adm.f25.pos.ownNoticeHint")}</small>
          <p>{ownNotice.text[lang] || ownNotice.text.es}</p>
        </aside>
      )}
      <ul className="pos-lines">
        {lines.map((l) => l.kind === "frame" ? (
          <li key={l.key} className="pos-line-card">
            <PosFrameCard frame={l} money={m} onRemove={() => setLines((ls) => ls.filter((x) => x.key !== l.key))}
              onChangeColor={(v) => setLines((ls) => ls.map((x) => (x.key === l.key ? { ...x, variant_id: v.id, variant_title: v.title, color: v.color ?? v.title, sku: v.sku ?? null, barcode: v.barcode ?? null, image: v.image || x.images?.[0] || null } : x)))} />
          </li>
        ) : (
          <li key={l.key} className={l.kind === "store_frame" ? "is-store" : ""}>
            <PosFramePhoto line={l} />
            <span>
              <b>{t(l.kind === "store_frame" ? "adm.pos.store.tag" : "adm.pos.own.tag")}</b> <small className="muted">{l.title || l.description}</small>
              <small className={`pos-frame-charge ${l.kind === "store_frame" ? "paid" : "free"}`}>{l.kind === "store_frame" ? t("adm.pos.store.charged", { v: m(l.store_price) }) : t("adm.pos.own.notCharged")}</small>
            </span>
            <button type="button" className="btn-xs warn" onClick={() => setLines((ls) => ls.filter((x) => x.key !== l.key))} aria-label={t("adm.pos.remove")} title={t("adm.pos.remove")}><Icon name="trash" size={12} /></button>
          </li>
        ))}
      </ul>
    </>
  );
}
