// ─────────────────────────────────────────────────────────────────────────────
// pos/StepLenses.jsx — paso 4 «Lentes» de Nueva venta.
//
// Dónde se usa: PosSale.jsx. Un selector de lentes por línea (LensPicker) y, para la montura del paciente,
// las combinaciones de un toque (LensPresets). Avisa si la lista de precios es la incluida y no la de la tienda.
// Movido TAL CUAL desde PosSale.jsx (F6, 6-dic-2026): el JSX es el mismo, y el estado, los efectos,
// las validaciones y las llamadas al servidor siguen en PosSale.jsx, que le pasa lo que necesita por props.
// ─────────────────────────────────────────────────────────────────────────────
// ── Mapa del módulo (FD · 6-dic-2026) ──
// Usa: PosFramePhoto.jsx, pos/LensPicker.jsx, pos/posSaleRules.js, i18n/LanguageContext.jsx
// Lo usan: PosSale.jsx
import { useLang } from "../../i18n/LanguageContext.jsx";
import PosFramePhoto from "../PosFramePhoto.jsx";
import { LensPicker, LensPresets } from "./LensPicker.jsx";
import { isMulti, num } from "./posSaleRules.js";

/**
 * Componente React `StepLenses`. Props: lines, setLines, catalog, rxNew, noRx, pendingRx. El contexto, los
 * datos y las reglas están en la cabecera de este archivo.
 */
export default function StepLenses({ lines, setLines, catalog, rxNew, noRx, pendingRx }) {
  const { t } = useLang();
  return (
    <>
    <ul className="pos-lens-lines">
      {lines.map((l) => (
        <li key={l.key}>
          <div className="pos-lens-head">
            <PosFramePhoto line={l} size="md" />
            <b>{l.kind === "frame" ? `${l.title} · ${l.variant_title || ""}` : `${t(l.kind === "store_frame" ? "adm.pos.store.tag" : "adm.pos.own.tag")} · ${l.title || l.description}`}</b>
          </div>
          {l.kind === "own_frame" && !noRx && <LensPresets line={l} catalog={catalog} rxForm={rxNew} onChange={(nl) => setLines((ls) => ls.map((x) => (x.key === l.key ? nl : x)))} />}
          <LensPicker line={l} catalog={catalog} rxForm={rxNew} noRx={noRx} rxPending={pendingRx} onChange={(nl) => setLines((ls) => ls.map((x) => (x.key === l.key ? nl : x)))} />
        </li>
      ))}
      {!noRx && !pendingRx && isMulti(rxNew) && num(rxNew.seg_height) === null && <div className="adm-demo-banner">{t("adm.pos.lens.needSeg")}</div>}
    </ul>
    {!catalog.live && <small className="muted pos-lens-offline" title={t("adm.pos.lens.offlineListHint")}>{t("adm.pos.lens.offlineList")}</small>}
    </>
  );
}
