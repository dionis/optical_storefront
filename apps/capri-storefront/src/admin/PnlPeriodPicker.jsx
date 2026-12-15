// El selector de período de la tira y de la ventana de contabilidad (F21 · P1/P2): un atajo (este mes, mes pasado, trimestre, año en curso, últimos
// 12) o dos meses a medida (desde · hasta). Valida con el mismo criterio del servidor (bad_month, bad_range, máx. 24 meses). Con un servidor que
// aún no entiende períodos (`supported === false`) queda apagado y dice que solo se ve el mes en curso: no falla.
// ── Mapa del módulo (F21) ──
// Usa: accountingModel.js, i18n/LanguageContext.jsx
// Estilos: pnl-account.css
// Lo usan: PnlBreakdown.jsx, pricing/RulesView.jsx
import { useEffect, useId, useState } from "react";
import { useLang } from "../i18n/LanguageContext.jsx";
import { MAX_MONTHS, PERIOD_PRESETS, presetOf, presetRange, validateRange } from "./accountingModel.js";
import "./pnl-account.css";

/**
 * @param {object} props
 * @param {{from:string,to:string}} props.value
 * @param {(r:{from:string,to:string}) => void} props.onChange Solo se llama con un período válido.
 * @param {boolean|null} [props.supported] null = aún no se sabe.
 * @param {string} props.cur Mes en curso «YYYY-MM» (de los datos).
 */
export default function PnlPeriodPicker({ value, onChange, supported = null, cur, label, part = "all", custom = false, onCustom = null }) {
  const { t } = useLang();
  const id = useId();
  const [draft, setDraft] = useState(value);
  useEffect(() => setDraft(value), [value.from, value.to]); // eslint-disable-line react-hooks/exhaustive-deps
  const off = supported === false;
  const kind = presetOf(value, cur);
  const err = validateRange(draft);
  const pick = (v) => {
    if (v === "custom") { onCustom?.(true); return; }
    onCustom?.(false);
    onChange(presetRange(v, cur));
  };
  const edit = (k, v) => {
    const next = { ...draft, [k]: v };
    setDraft(next);
    if (!validateRange(next)) onChange(next);
  };
  return (
    <div className="acc-period" data-testid="acc-period" role="group" aria-label={label || t("adm.f21.period")}>
      {part !== "dates" && <label htmlFor={`${id}-p`}>
        {label || t("adm.f21.period")}
        <select id={`${id}-p`} value={PERIOD_PRESETS.includes(kind) && !custom ? kind : "custom"} onChange={(e) => pick(e.target.value)} disabled={off} data-testid="acc-preset">
          {PERIOD_PRESETS.map((p) => <option key={p} value={p}>{t(`adm.f21.preset.${p}`)}</option>)}
          <option value="custom">{t("adm.f21.preset.custom")}</option>
        </select>
      </label>}
      {part !== "preset" && <label htmlFor={`${id}-f`}>
        {t("adm.f21.from")}
        <input id={`${id}-f`} type="month" value={draft.from} max={draft.to || undefined} onChange={(e) => edit("from", e.target.value)} disabled={off} data-testid="acc-from" />
      </label>}
      {part !== "preset" && <label htmlFor={`${id}-t`}>
        {t("adm.f21.to")}
        <input id={`${id}-t`} type="month" value={draft.to} min={draft.from || undefined} onChange={(e) => edit("to", e.target.value)} disabled={off} data-testid="acc-to" />
      </label>}
      {err && !off && <p className="acc-err" role="alert">{t(`adm.f21.rsn.${err}`, { n: MAX_MONTHS })}</p>}
      {off && part !== "preset" && <p className="acc-hint" data-testid="acc-single">{t("adm.f21.period.single")}</p>}
    </div>
  );
}
