// ─────────────────────────────────────────────────────────────────────────────
// ui/EmptyState.jsx — «aquí no hay nada», diciendo qué hacer.
//
// Para qué sirve: criterio premium nº 9 («estados vacíos que dicen qué hacer»).
// Hoy hay `EmptyPeriod.jsx` (solo para período vacío) y un `<p className="muted">`
// suelto en más de 20 pantallas. Un icono en círculo, un título, una frase de
// ayuda y, si hay salida, el botón. `compact` para dentro de una tarjeta pequeña.
// IMPORTANTE (contabilidad): «sin datos» no es «cero». Un listado vacío porque el
// período no tiene ventas se explica aquí; una cifra que falta se escribe «—».
// Cuándo usarlo: lista/tabla/gráfica sin filas.
// Ejemplo
//   <EmptyState icon="receipt" title="Sin ventas en este período"
//     hint="Prueba otro período; lo anterior sigue ahí."
//     action={<button className="ux-btn" onClick={() => setPeriod("lastMonth")}>Ver mes pasado</button>} />
// ─────────────────────────────────────────────────────────────────────────────
// ── Mapa del módulo (FD · 6-dic-2026) ──
// Usa: icons.jsx, ui/useUiLang.js
// Estilos: ui/ui.css
// Lo usan: ui/index.js
import Icon from "../icons.jsx";
import { cx, useUiLang } from "./useUiLang.js";
import "./ui.css";

/**
 * @param {object} props
 * @param {string} [props.icon="receipt"] Nombre de <Icon>.
 * @param {React.ReactNode} [props.title] Qué falta; por defecto «Nada que mostrar».
 * @param {React.ReactNode} [props.hint] Por qué y qué hacer.
 * @param {React.ReactNode} [props.action] Botón(es) de salida.
 * @param {boolean} [props.compact=false] Menos aire (dentro de tarjetas).
 * @param {string} [props.className]
 * @returns {JSX.Element}
 */
export default function EmptyState({ icon = "receipt", title, hint, action, compact = false, className }) {
  const { t } = useUiLang();
  return (
    <div className={cx("ux-empty", compact && "compact", className)} role="status">
      <span className="ux-empty-ico"><Icon name={icon} size={24} /></span>
      <p className="ux-empty-title">{title ?? t("adm.ux.emptyTitle")}</p>
      {hint ? <p className="ux-empty-hint">{hint}</p> : null}
      {action ? <div className="ux-empty-action">{action}</div> : null}
    </div>
  );
}
