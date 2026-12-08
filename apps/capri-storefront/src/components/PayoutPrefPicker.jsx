// Dónde se usa: /afiliados («¿Cómo quieres cobrar?») y /promotor («Mis pagos» → preferencia de cobro). F19 (7-dic-2026).
// Tres opciones claras: «Cada mes, el día …» (1–28), «Cada semana, el …» (lunes = 1) y «Cuando junte $…» (con el mínimo del servidor).
// Es un formulario CONTROLADO: `value` es el estado del formulario (data/affiliatePayouts.js → prefToForm) y `onChange` recibe el nuevo.
// Seguridad: solo recoge una preferencia (día, día de la semana, umbral). Ningún importe de pago sale de aquí y no se pide ningún dato bancario.
// Usa: data/affiliatePayouts.js, i18n · Estilos: styles/f19-payouts.css
import { useId } from "react";
import { useLang } from "../i18n/LanguageContext.jsx";
import FieldError from "./FieldError.jsx";
import { DAYS, WEEKDAYS, prefProblem } from "../data/affiliatePayouts.js";
import "../styles/f19-payouts.css";

const money = (cents, lang) => (Number(cents) / 100).toLocaleString(lang === "en" ? "en-US" : "es-US", { style: "currency", currency: "USD" });

/**
 * @param {{ value: {schedule:string, day:string, weekday:string, threshold:string}, onChange: (v: object) => void,
 *   minCents?: number|null, maxCents?: number|null, showErrors?: boolean, disabled?: boolean, name?: string }} props
 */
export default function PayoutPrefPicker({ value, onChange, minCents = null, maxCents = null, showErrors = false, disabled = false, name = "payout-pref" }) {
  const { t, lang } = useLang();
  const uid = useId();
  const set = (k, v) => onChange({ ...value, [k]: v });
  const problem = prefProblem(value, { minCents, maxCents });
  const weekdayName = (n) => t(`aff.pay.wd.${n}`);
  const opt = (key, children) => (
    <label className={`pp-opt ${value.schedule === key ? "on" : ""}`} data-testid={`pp-${key}`}>
      <input type="radio" name={`${name}-${uid}`} value={key} checked={value.schedule === key} disabled={disabled} onChange={() => set("schedule", key)} />
      <span className="pp-line">{children}</span>
    </label>
  );
  return (
    <fieldset className="pp" data-testid="payout-pref" disabled={disabled}>
      <legend>{t("aff.pay.pref.title")}</legend>
      {opt("monthly", <>
        <span>{t("aff.pay.pref.monthly")}</span>
        <select aria-label={t("aff.pay.pref.dayLabel")} value={value.day} disabled={disabled || value.schedule !== "monthly"} onChange={(e) => set("day", e.target.value)} data-testid="pp-day">
          {DAYS.map((d) => <option key={d} value={d}>{d}</option>)}
        </select>
      </>)}
      {opt("weekly", <>
        <span>{t("aff.pay.pref.weekly")}</span>
        <select aria-label={t("aff.pay.pref.weekdayLabel")} value={value.weekday} disabled={disabled || value.schedule !== "weekly"} onChange={(e) => set("weekday", e.target.value)} data-testid="pp-weekday">
          {WEEKDAYS.map((d) => <option key={d} value={d}>{weekdayName(d)}</option>)}
        </select>
      </>)}
      {opt("threshold", <>
        <span>{t("aff.pay.pref.threshold")}</span>
        <span className="pp-money">
          <i aria-hidden="true">$</i>
          <input type="text" inputMode="decimal" autoComplete="off" aria-label={t("aff.pay.pref.thresholdLabel")} placeholder={minCents ? String(minCents / 100) : "50"} value={value.threshold}
            disabled={disabled || value.schedule !== "threshold"} aria-invalid={showErrors && value.schedule === "threshold" && problem ? true : undefined}
            onChange={(e) => set("threshold", e.target.value.replace(/[^\d.,]/g, "").slice(0, 9))} data-testid="pp-threshold" />
        </span>
      </>)}
      {value.schedule === "threshold" && (minCents != null || maxCents != null) && (
        <small className="pp-hint" data-testid="pp-limits">
          {minCents != null ? t("aff.pay.pref.min", { v: money(minCents, lang) }) : ""}{minCents != null && maxCents != null ? " · " : ""}{maxCents != null ? t("aff.pay.pref.max", { v: money(maxCents, lang) }) : ""}
        </small>
      )}
      {minCents != null && value.schedule !== "threshold" && <small className="pp-hint">{t("aff.pay.pref.minAlways", { v: money(minCents, lang) })}</small>}
      {showErrors && <FieldError error={problem} />}
    </fieldset>
  );
}
