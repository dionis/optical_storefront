// ─────────────────────────────────────────────────────────────────────────────
// pos/StepRx.jsx — paso 3 «Receta» de Nueva venta.
//
// Dónde se usa: PosSale.jsx. Receta nueva escrita a mano o leída de una foto (OCR), agudeza visual, y las dos
// salidas sin receta: «Graduación pendiente» (la receta llega después) y «Sin receta» (solo montura o estuche).
// Movido TAL CUAL desde PosSale.jsx (F6, 6-dic-2026): el JSX es el mismo, y el estado, los efectos,
// las validaciones y las llamadas al servidor siguen en PosSale.jsx, que le pasa lo que necesita por props.
// ─────────────────────────────────────────────────────────────────────────────
// ── Mapa del módulo (FD · 6-dic-2026) ──
// Usa: HelpTip.jsx, PosCapture.jsx, PosRx.jsx, VisualAcuityCard.jsx, icons.jsx, pos/posSaleRules.js,
//      i18n/LanguageContext.jsx
// Lo usan: PosSale.jsx
import { useLang } from "../../i18n/LanguageContext.jsx";
import Icon from "../icons.jsx";
import HelpTip from "../HelpTip.jsx";
import PosCapture from "../PosCapture.jsx";
import RxForm from "../PosRx.jsx";
import VisualAcuityCard from "../VisualAcuityCard.jsx";
import { rxFilled } from "./posSaleRules.js";
import { RxUsePicker } from "./RxUseNote.jsx";

/**
 * Componente React `StepRx`. Props: frameCards, rxPending, setRxPending, noRx, setNoRx, lines, ocr, setOcr,
 * onOcr, wears, wornSummary, setStep, rxNew, setRxNew, rxCheck, clinical, setClinical y (F17) rxUseOn, rxUse, onRxUse:
 * el selector «Los lentes se hacen para…» solo sale con receta multifocal y el ajuste activo. El contexto, los datos
 * y las reglas están en la cabecera de este archivo.
 */
export default function StepRx({ frameCards, rxPending, setRxPending, noRx, setNoRx, lines, ocr, setOcr, onOcr, wears, wornSummary, setStep, rxNew, setRxNew, rxCheck, clinical, setClinical, rxUseOn = false, rxUse = "full", onRxUse = null }) {
  const { t } = useLang();
  return (
    <>
      {frameCards}
      <div className="pos-rx-choices">
        <label className={`pos-check pos-rx-pending ${rxPending ? "on" : ""}`}>
          <input type="checkbox" checked={rxPending} onChange={(e) => { setRxPending(e.target.checked); if (e.target.checked) setNoRx(false); }} />
          <span><b>{t("adm.pos.rx.pending")}</b><small>{t("adm.pos.rx.pendingHint")}</small></span>
        </label>
        <label className="pos-check">
          <input type="checkbox" checked={noRx} onChange={(e) => { setNoRx(e.target.checked); if (e.target.checked) setRxPending(false); }} /> {t("adm.pos.rx.none")}
        </label>
      </div>
      {noRx && lines.some((l) => l.kind === "own_frame") && <div className="adm-demo-banner">{t("adm.err.pos.own_frame_needs_lenses")}</div>}
      {rxPending && <p className="pos-rx-pending-note" role="note"><Icon name="clock" size={14} /> {t("adm.pos.rx.pendingNote")}</p>}
      {!noRx && !rxPending && (
        <div className="pos-rx-layout">
          {/* Apaisada: la receta a la izquierda y la foto (con su vista previa) a la derecha; vertical: la foto primero. */}
          <aside className="pos-rx-aside">
            <div className="pos-rx-ocr">
              {/* Dos entradas: la cámara de la tablet o una foto/PDF ya guardado (galería o archivos). */}
              <PosCapture onFile={onOcr} accept="image/*,application/pdf" busy={ocr.status === "loading"} busyLabel={t("adm.pos.rx.reading")}
                cameraLabel={t("adm.pos.rx.takePhoto")} fileLabel={t("adm.pos.rx.upload")} previewAlt={t("adm.pos.cap.preview")} />
              <HelpTip topic="pos.rx.ocr" size={16} />
            </div>
            {wears && (
              <div className="pos-worn-summary">
                <span><b>{t("adm.pos.rx.worn")}</b> · {t("adm.pos.worn.takenInStep1")}</span>
                <small className="muted">{wornSummary}</small>
                <button type="button" className="btn-xs" onClick={() => setStep(0)}><Icon name="edit" size={12} /> {t("adm.pos.worn.edit")}</button>
              </div>
            )}
          </aside>
          <div className="pos-rx-main">
            <div className="pos-rx-head">
              <h3>{t("adm.pos.rx.new")}</h3>
            </div>
            {ocr.status === "done" && !ocr.confirmed && (
              <div className="pos-ocr">
                {t("adm.pos.rx.review")}
                <button type="button" className="btn-xs primary" onClick={() => setOcr((o) => ({ ...o, confirmed: true }))}>{t("adm.pos.rx.confirm")}</button>
              </div>
            )}
            <RxForm mode="new" idp="new" value={rxNew} onChange={setRxNew} type={rxNew.type} errors={rxCheck.errors} warnings={rxCheck.warnings}
              showErrors={rxFilled(rxNew)} source={ocr.status === "done" ? "ocr" : "manual"} disabled={ocr.status === "loading"} />
            {/* F17: solo con receta multifocal; la receta de arriba se guarda siempre completa. */}
            {rxUseOn && onRxUse && <RxUsePicker value={rxUse} onChange={onRxUse} rx={rxNew} disabled={ocr.status === "loading"} />}
            <VisualAcuityCard value={clinical} onChange={setClinical} disabled={ocr.status === "loading"} idp="new-va" />
          </div>
        </div>
      )}
    </>
  );
}
