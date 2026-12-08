// ─────────────────────────────────────────────────────────────────────────────
// pos/PosNav.jsx — barra Atrás / Siguiente (o «Confirmar venta») pegada abajo.
//
// Dónde se usa: PosSale.jsx. En el último paso el botón registra la venta (`tryConfirm`); en los demás avanza
// (`next`), que explica en una ventana lo que impide seguir y avisa de lo que falta.
// Movido TAL CUAL desde PosSale.jsx (F6, 6-dic-2026): el JSX es el mismo y el estado sigue en PosSale.jsx.
// ─────────────────────────────────────────────────────────────────────────────
// ── Mapa del módulo (FD · 6-dic-2026) ──
// Usa: icons.jsx, i18n/LanguageContext.jsx
// Lo usan: PosSale.jsx
import { useLang } from "../../i18n/LanguageContext.jsx";
import Icon from "../icons.jsx";

/**
 * Componente React `PosNav`. Props: stepName, step, busy, setStep, canNext, tryConfirm, next, total, m. El
 * contexto, los datos y las reglas están en la cabecera de este archivo.
 */
export default function PosNav({ stepName, step, busy, setStep, canNext, tryConfirm, next, total, m }) {
  const { t } = useLang();
  return (
    <>
      {stepName !== "done" && (
        <div className="pos-nav pos-nav-sticky">
          <button type="button" className="btn-sm" disabled={step === 0 || busy} onClick={() => setStep((s) => s - 1)}><Icon name="chevronLeft" size={14} /> {t("adm.pos.back")}</button>
          {stepName === "payment" ? (
            <button type="button" className={`btn-sm primary big ${canNext() ? "" : "is-blocked"}`} disabled={busy} onClick={tryConfirm}>
              {busy ? t("adm.pos.confirming") : t("adm.pos.confirm", { total: m(total) })}
            </button>
          ) : (
            <button type="button" className={`btn-sm primary ${canNext() ? "" : "is-blocked"}`} disabled={busy} onClick={next}>{t("adm.pos.next")} <Icon name="chevronRight" size={14} /></button>
          )}
        </div>
      )}
    </>
  );
}
