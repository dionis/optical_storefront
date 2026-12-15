// ─────────────────────────────────────────────────────────────────────────────
// WindowControls.jsx — la fila de controles de las ventanas contables (Vector fiscal y contabilidad F21): tienda, período y opciones (F23b).
//
// En escritorio: la fila de siempre (tienda, período, extras). En teléfono (≤ 640 px): UNA fila con tienda y período en dos columnas, y lo demás
// (fechas —sólo si el período es un intervalo—, abrir/cerrar todo, anexo…) dentro de «Más opciones», cerrado por omisión: la franja de tarjetas y el
// primer acordeón se ven sin desplazarse en 390 x 800. Es sólo presentación.
// ── Mapa del módulo (F23b) ──
// Usa: PnlPeriodPicker.jsx, accountingModel.js, i18n/LanguageContext.jsx
// Estilos: pnl-account.css
// Lo usan: FiscalVector.jsx, PnlBreakdown.jsx
// ─────────────────────────────────────────────────────────────────────────────
import { useEffect, useState } from "react";
import { useLang } from "../i18n/LanguageContext.jsx";
import { PERIOD_PRESETS, presetOf } from "./accountingModel.js";
import PnlPeriodPicker from "./PnlPeriodPicker.jsx";

const QUERY = "(max-width: 640px)";
function useNarrow() {
  const get = () => (typeof window !== "undefined" && window.matchMedia ? window.matchMedia(QUERY).matches : false);
  const [on, setOn] = useState(get);
  useEffect(() => {
    if (typeof window === "undefined" || !window.matchMedia) return undefined;
    const mq = window.matchMedia(QUERY);
    const fn = () => setOn(mq.matches);
    fn();
    mq.addEventListener?.("change", fn);
    return () => mq.removeEventListener?.("change", fn);
  }, []);
  return on;
}

/**
 * @param {object} props
 * @param {React.ReactNode} props.storeSelect El <label> con el selector de tienda.
 * @param {{from:string,to:string}} props.value
 * @param {(r:{from:string,to:string}) => void} props.onChange
 * @param {boolean|null} [props.supported]
 * @param {string} props.cur
 * @param {React.ReactNode} [props.extras] Botones y casillas (abrir/cerrar todo, anexo…).
 * @param {string} [props.className]
 * @param {string} [props.testid]
 */
export default function WindowControls({ storeSelect, value, onChange, supported = null, cur, extras = null, className = "", testid }) {
  const { t } = useLang();
  const narrow = useNarrow();
  const [custom, setCustom] = useState(false);
  if (!narrow) {
    return (
      <div className={`acc-pickers ${className}`} data-testid={testid}>
        {storeSelect}
        <PnlPeriodPicker value={value} onChange={onChange} supported={supported} cur={cur} />
        {extras}
      </div>
    );
  }
  const isRange = custom || !PERIOD_PRESETS.includes(presetOf(value, cur));
  return (
    <div className="acc-pickers acc-fold" data-testid={testid}>
      <div className="acc-fold-row">
        {storeSelect}
        <PnlPeriodPicker part="preset" value={value} onChange={onChange} supported={supported} cur={cur} custom={custom} onCustom={setCustom} />
      </div>
      {supported === false && <p className="acc-hint" data-testid="acc-single">{t("adm.f21.period.single")}</p>}
      <details className="acc-more" data-testid="acc-more">
        <summary>{t("adm.f23b.more")}</summary>
        <div className="acc-more-body">
          {isRange && <PnlPeriodPicker part="dates" value={value} onChange={onChange} supported={supported} cur={cur} custom={custom} onCustom={setCustom} />}
          {extras}
        </div>
      </details>
    </div>
  );
}
