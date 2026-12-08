// ─────────────────────────────────────────────────────────────────────────────
// ui/PageHeader.jsx — la cabecera de cada pantalla del panel.
//
// Para qué sirve: un solo título por pantalla, con el mismo sitio y la misma
// jerarquía en las 32 (antes: `.adm-top-sec` + un <h2> propio en cada una, y
// títulos con «———»). Lleva subtítulo, ayuda «?», acciones a la derecha y una
// línea `meta` con el contexto que el dueño necesita ver siempre («Todas las
// tiendas · 1 nov – 5 dic»).
// Cuándo usarlo: como PRIMER elemento de la pantalla. Una sola vez.
// Ejemplo
//   <PageHeader
//     title={t("adm.tab.exec")}
//     subtitle={t("adm.exec.today")}
//     help={{ topic: "exec.overview" }}
//     meta={<><Chip label={t("adm.ux.store")} value="Todas" /><Chip label={t("adm.ux.period")} value="1 nov – 5 dic" /></>}
//     actions={<ExportMenu report={report} />}
//   />
// ─────────────────────────────────────────────────────────────────────────────
// ── Mapa del módulo (FD · 6-dic-2026 · F11b) ──
// F11b: en teléfono el `subtitle` (si es texto y no hay `help`) pasa a un «i» junto al título: una a dos líneas menos en cada pantalla.
// Usa: HelpTip.jsx, icons.jsx, ui/usePhone.js, ui/useUiLang.js
// Estilos: ui/ui.css
// Lo usan: ui/index.js
import Icon from "../icons.jsx";
import HelpTip from "../HelpTip.jsx";
import usePhone from "./usePhone.js";
import { cx, useUiLang } from "./useUiLang.js";
import "./ui.css";

/**
 * @param {object} props
 * @param {React.ReactNode} props.title Título de la pantalla (ya traducido).
 * @param {React.ReactNode} [props.subtitle] Una frase que dice para qué sirve la pantalla.
 * @param {{topic?: string, title?: string, body?: string}} [props.help] Ayuda «?» (props de <HelpTip>: tema del diccionario, o título + texto ya traducidos).
 * @param {React.ReactNode} [props.actions] Botones de la derecha (exportar, nuevo…).
 * @param {React.ReactNode} [props.meta] Línea de contexto bajo el título (chips de tienda y período).
 * @param {() => void} [props.back] Si se pasa, muestra «‹ Volver» sobre el título.
 * @param {string} [props.backLabel] Texto del botón volver (por defecto «Volver»).
 * @param {2|1|3} [props.level=2] Nivel del encabezado (el armazón ya usa el 1).
 * @param {React.ReactNode} [props.icon] Icono delante del título (nombre de <Icon>).
 * @param {string} [props.id] id del encabezado (para `aria-labelledby`).
 * @param {string} [props.className]
 * @returns {JSX.Element}
 */
export default function PageHeader({ title, subtitle, help, actions, meta, back, backLabel, level = 2, icon, id, className }) {
  const { t } = useUiLang();
  const H = `h${level}`;
  // F11b: en teléfono la frase de apoyo (una o dos líneas bajo el título en TODAS las pantallas) pasa al «i» junto al título.
  const phone = usePhone();
  const subToHelp = phone && typeof subtitle === "string" && subtitle && !help;
  return (
    <header className={cx("ux-ph", className)}>
      <div className="ux-ph-main">
        {typeof back === "function" && (
          <button type="button" className="ux-ph-back" onClick={back}>
            <Icon name="chevronLeft" size={16} />{backLabel || t("adm.ux.back")}
          </button>
        )}
        <H className="ux-ph-title" id={id}>
          {icon ? <Icon name={icon} size={20} /> : null}
          <span>{title}</span>
          {help ? <HelpTip variant="info" {...help} /> : null}
          {subToHelp ? <HelpTip variant="info" title={typeof title === "string" ? title : undefined} body={subtitle} /> : null}
        </H>
        {subtitle && !subToHelp ? <p className="ux-ph-sub">{subtitle}</p> : null}
        {meta ? <div className="ux-ph-meta">{meta}</div> : null}
      </div>
      {actions ? <div className="ux-ph-actions adm-noprint">{actions}</div> : null}
    </header>
  );
}
