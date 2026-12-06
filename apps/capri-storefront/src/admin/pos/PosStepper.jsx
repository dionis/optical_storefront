// ─────────────────────────────────────────────────────────────────────────────
// pos/PosStepper.jsx — cabecera pegajosa de Nueva venta: los pasos y el total en curso.
//
// Dónde se usa: PosSale.jsx, siempre a la vista (también con el teclado abierto, compactada). Los pasos ya
// visitados se pueden saltar (dueño, 15-nov-2026); `jumpTo` se detiene en el primero que dejó de estar completo.
// Movido TAL CUAL desde PosSale.jsx (F6, 6-dic-2026): el JSX es el mismo y el estado sigue en PosSale.jsx.
// F10 (6-dic-2026): `strip` = la franja «Ticket con fecha: …» (pos/PosDateStrip.jsx). Va DENTRO de la cabecera pegajosa para
// quedar fija y visible en todos los pasos; sin fecha atrasada es null y no ocupa nada.
// ─────────────────────────────────────────────────────────────────────────────
// ── Mapa del módulo (FD · 6-dic-2026) ──
// Usa: HelpTip.jsx, PosSaleSummary.jsx, icons.jsx, pos/posSaleRules.js, i18n/LanguageContext.jsx (la franja la pinta pos/PosDateStrip.jsx)
// Lo usan: PosSale.jsx
import { useLang } from "../../i18n/LanguageContext.jsx";
import Icon from "../icons.jsx";
import HelpTip from "../HelpTip.jsx";
import { PosRunningTotal } from "../PosSaleSummary.jsx";
import { QUOTE_FROM, RX_FROM, STEPS, STEP_HELP } from "./posSaleRules.js";

/**
 * Componente React `PosStepper`. Props: stepName, step, maxStep, busy, canPass, jumpTo, q, qStatus, lines,
 * catalog, m, strip (F10). El contexto, los datos y las reglas están en la cabecera de este archivo.
 */
export default function PosStepper({ stepName, step, maxStep, busy, canPass, jumpTo, q, qStatus, lines, catalog, m, strip = null }) {
  const { t } = useLang();
  return (
    <>
      {/* Cabecera pegajosa: pasos + total en curso, siempre a la vista (también con el teclado abierto, compactada). */}
      {stepName !== "done" && (
        <div className="pos-sticky">
          {strip}
          <ol className="pos-steps" aria-label={t("adm.pos.steps.label")} style={{ "--pos-steps": STEPS.length - 1 }}>
            {STEPS.slice(0, -1).map((s, i) => (
              <li key={s} className={i === step ? "on" : i < step || (i <= maxStep && canPass(s)) ? "ok" : i <= maxStep ? "todo" : ""}>
                <button type="button" className="pos-step-btn" disabled={i > maxStep || busy} onClick={() => jumpTo(i)} aria-current={i === step ? "step" : undefined}
                  aria-label={`${t("adm.pos.steps.of", { n: i + 1, total: STEPS.length - 1 })}: ${t(`adm.pos.step.${s}`)}`}>
                  <span className="pos-step-n" aria-hidden="true">{i < step ? <Icon name="check" size={13} /> : i + 1}</span>
                  <span className="pos-step-txt">{t(`adm.pos.step.${s}`)}</span>
                </button>
                {i === step && STEP_HELP[s] && <HelpTip topic={STEP_HELP[s]} size={16} />}
              </li>
            ))}
          </ol>
          {step >= QUOTE_FROM && (
            <PosRunningTotal quote={q?.quote || null} status={qStatus} lines={lines} catalog={catalog} money={m} beforeLenses={step < RX_FROM} />
          )}
        </div>
      )}
    </>
  );
}
