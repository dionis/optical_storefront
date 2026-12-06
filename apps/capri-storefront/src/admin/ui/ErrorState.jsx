// ─────────────────────────────────────────────────────────────────────────────
// ui/ErrorState.jsx — algo falló: decirlo claro y dar «Reintentar».
//
// Para qué sirve: regla del programa («error con “Reintentar”», patrón T20).
// Cada pantalla tenía su `useState(err)` y su propio mensaje. Dos usos:
//   · SIN dato que enseñar (`status === "error"`): sustituye al contenido.
//   · CON dato viejo (`stale`): aviso ámbar encima del dato, que se sigue viendo
//     («No se pudo actualizar · Estás viendo los últimos datos guardados»).
// El mensaje sale del propio error: si es una CLAVE de diccionario
// (`adm.err.…`, como las que lanzan adminTenant.js/adminCosting.js) se traduce;
// si es texto técnico se muestra tal cual en pequeño. `role="alert"` anuncia el fallo.
// Cuándo usarlo: cuando `useAdminQuery().status` es "error" o "stale".
// Ejemplo
//   if (q.status === "error") return <ErrorState error={q.error} onRetry={q.retry} />;
//   {q.stale && <ErrorState stale error={q.error} onRetry={q.retry} compact />}
// ─────────────────────────────────────────────────────────────────────────────
// ── Mapa del módulo (FD · 6-dic-2026) ──
// Usa: icons.jsx, ui/useUiLang.js
// Estilos: ui/ui.css
// Lo usan: DataTable.jsx, StoreOrders.jsx, ui/index.js
import Icon from "../icons.jsx";
import { cx, useUiLang } from "./useUiLang.js";
import "./ui.css";

/** El texto del error: clave traducida, mensaje corto, o nada. */
function messageOf(error, t) {
  const raw = typeof error === "string" ? error : error && typeof error.message === "string" ? error.message : "";
  if (!raw) return "";
  if (/^adm\.[\w.]+$/.test(raw)) return t(raw);
  return raw.length > 160 ? `${raw.slice(0, 157)}…` : raw;
}

/**
 * @param {object} props
 * @param {unknown} [props.error] Error o mensaje; opcional.
 * @param {() => void} [props.onRetry] Si se pasa, muestra «Reintentar».
 * @param {React.ReactNode} [props.title] Por defecto «No se pudo cargar» (o «No se pudo actualizar» con `stale`).
 * @param {React.ReactNode} [props.hint] Por defecto «Revisa tu conexión…» (o «Estás viendo los últimos datos guardados.»).
 * @param {boolean} [props.stale=false] Hay dato viejo debajo: aviso ámbar, no bloquea.
 * @param {boolean} [props.compact=false] Menos relleno.
 * @param {string} [props.className]
 * @returns {JSX.Element}
 */
export default function ErrorState({ error, onRetry, title, hint, stale = false, compact = false, className }) {
  const { t } = useUiLang();
  const detail = messageOf(error, t);
  return (
    <div className={cx("ux-error", compact && "compact", stale && "stale", className)} role="alert">
      <span className="ux-error-ico"><Icon name="alert" size={18} /></span>
      <div className="ux-error-text">
        <p className="ux-error-title">{title ?? t(stale ? "adm.ux.staleTitle" : "adm.ux.errorTitle")}</p>
        <p className="ux-error-msg">{hint ?? t(stale ? "adm.ux.staleHint" : "adm.ux.errorHint")}{detail ? <> <span className="ux-sr">—</span> <small>{detail}</small></> : null}</p>
      </div>
      {typeof onRetry === "function" ? (
        <div className="ux-error-actions">
          <button type="button" className="ux-btn" onClick={onRetry}><Icon name="refresh" size={14} />{t("adm.ux.retry")}</button>
        </div>
      ) : null}
    </div>
  );
}
