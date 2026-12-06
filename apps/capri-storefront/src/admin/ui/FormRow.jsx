// ─────────────────────────────────────────────────────────────────────────────
// ui/FormRow.jsx — un campo de formulario con su etiqueta, ayuda y error.
//
// Para qué sirve: etiqueta SIEMPRE visible (no solo placeholder), unida al control
// con `htmlFor`/`id`, la ayuda y el error enlazados con `aria-describedby`,
// `aria-invalid` cuando hay error y «obligatorio» marcado también para lectores.
// Hoy cada formulario (StoreCosts, PosConfig, Setup, Team, Stores) repite un
// `<label className="…">` distinto.
// Cuándo usarlo: cada campo de cualquier formulario. Varios campos en rejilla:
// envuélvelos en `<div className="ux-form-grid">`.
// El control puede ser un elemento (se le inyectan `id`, `aria-*`, `required`) o
// una función que recibe esas props (para controles compuestos).
// Ejemplo
//   <FormRow label="Nombre" hint="Como sale en el recibo" required error={err}>
//     <input className="ux-input" value={name} onChange={…} />
//   </FormRow>
//   <FormRow label="Monto">{(p) => <MoneyInput {...p} />}</FormRow>
// ─────────────────────────────────────────────────────────────────────────────
// ── Mapa del módulo (FD · 6-dic-2026) ──
// Usa: icons.jsx, ui/useUiLang.js
// Estilos: ui/ui.css
// Lo usan: ui/index.js
import { Children, cloneElement, isValidElement, useId } from "react";
import Icon from "../icons.jsx";
import { cx, useUiLang } from "./useUiLang.js";
import "./ui.css";

/**
 * @param {object} props
 * @param {React.ReactNode} props.label Etiqueta visible (ya traducida).
 * @param {React.ReactNode} [props.hint] Ayuda bajo el control.
 * @param {React.ReactNode} [props.error] Mensaje de error; si existe, el control queda `aria-invalid`.
 * @param {boolean} [props.required=false]
 * @param {string} [props.htmlFor] id del control si ya lo tiene (si no, se genera uno).
 * @param {string} [props.className]
 * @param {React.ReactElement | ((p: {id: string, "aria-describedby"?: string, "aria-invalid"?: boolean, required?: boolean}) => React.ReactNode)} props.children
 * @returns {JSX.Element}
 */
export default function FormRow({ label, hint, error, required = false, htmlFor, className, children }) {
  const { t } = useUiLang();
  const uid = useId();
  const only = typeof children === "function" ? null : Children.toArray(children)[0];
  const id = htmlFor || (isValidElement(only) && only.props.id) || `${uid}-c`;
  const hintId = hint ? `${uid}-h` : undefined;
  const errId = error ? `${uid}-e` : undefined;
  const describedBy = [hintId, errId].filter(Boolean).join(" ") || undefined;
  const aria = { id, "aria-describedby": describedBy, "aria-invalid": error ? true : undefined, required: required || undefined };
  const control = typeof children === "function"
    ? children(aria)
    : isValidElement(only) ? cloneElement(only, { ...aria, ...(only.props["aria-describedby"] ? { "aria-describedby": [only.props["aria-describedby"], describedBy].filter(Boolean).join(" ") } : {}) }) : children;
  return (
    <div className={cx("ux-field", className)}>
      <label className="ux-field-label" htmlFor={id}>
        {label}
        {required ? <><span className="ux-field-req" aria-hidden="true">*</span><span className="ux-sr"> ({t("adm.ux.required")})</span></> : null}
      </label>
      {control}
      {hint ? <p className="ux-field-hint" id={hintId}>{hint}</p> : null}
      {error ? <p className="ux-field-error" id={errId} role="alert"><Icon name="alert" size={13} />{error}</p> : null}
    </div>
  );
}
