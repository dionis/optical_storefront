// ─────────────────────────────────────────────────────────────────────────────
// ui/Section.jsx — la tarjeta de una pantalla: título, resumen y contenido.
//
// Para qué sirve: unifica `adm-card`, `Accordion`, las tarjetas de Estado de
// tienda y `sm-card`. Una sección tiene cabecera (icono, título, subtítulo,
// chips de resumen, acciones) y cuerpo. Con `collapsible` la cabecera entera es
// un botón (teclado y lector de pantalla: `aria-expanded`) y el RESUMEN sigue
// visible plegada, para que el dueño vea la cifra sin abrirla.
// Cuándo usarlo: cada bloque con título dentro de una pantalla. Espacio entre
// secciones: 24 px (lo pone `.ux-sec + .ux-sec`).
// Ejemplo
//   <Section title="Ventas por vendedor" icon="sellers"
//            summary={<Chip label="Vendedores" value="6" />} collapsible defaultOpen>
//     <DataTable … />
//   </Section>
// ─────────────────────────────────────────────────────────────────────────────
// ── Mapa del módulo (FD · 6-dic-2026 · F11) ──
// F11: `rememberAs` recuerda abierta/cerrada por persona (localStorage `adm.sec.<clave>`).
// Usa: icons.jsx, ui/useUiLang.js
// Estilos: ui/ui.css
// Lo usan: ui/index.js
import { useId, useState } from "react";
import Icon from "../icons.jsx";
import { cx, useUiLang } from "./useUiLang.js";
import "./ui.css";

const memKey = (k) => `adm.sec.${k}`;
function readOpen(key, fallback) {
  if (!key) return fallback;
  try { const v = localStorage.getItem(memKey(key)); return v === "1" ? true : v === "0" ? false : fallback; } catch { return fallback; }
}
function writeOpen(key, open) {
  if (!key) return;
  try { localStorage.setItem(memKey(key), open ? "1" : "0"); } catch { /* sin almacenamiento: la preferencia solo vale en esta visita */ }
}

/**
 * @param {object} props
 * @param {React.ReactNode} [props.title] Título de la sección (ya traducido). Sin título ni icono no hay cabecera.
 * @param {React.ReactNode} [props.subtitle] Una línea de apoyo bajo el título.
 * @param {string} [props.icon] Nombre de <Icon>.
 * @param {React.ReactNode} [props.summary] Chips/cifras que se ven en la cabecera aun plegada.
 * @param {React.ReactNode} [props.actions] Botones a la derecha de la cabecera (no se pueden poner dentro si `collapsible`: van junto al botón).
 * @param {boolean} [props.collapsible=false] La cabecera pliega/despliega el cuerpo.
 * @param {boolean} [props.defaultOpen=true] Estado inicial si es `collapsible`.
 * @param {string} [props.rememberAs] (F11) Clave para recordar, por persona y navegador, si la dejó abierta o cerrada (`localStorage`
 *   `adm.sec.<clave>`; solo una preferencia visual, con try/catch). Sin ella la sección empieza como diga `defaultOpen`.
 * @param {boolean} [props.open] Estado controlado (con `onToggle`).
 * @param {(open: boolean) => void} [props.onToggle]
 * @param {boolean} [props.flush=false] Cuerpo sin relleno (para tablas que llegan al borde).
 * @param {2|3|4} [props.level=3] Nivel del encabezado del título.
 * @param {string} [props.className]
 * @param {React.ReactNode} props.children
 * @returns {JSX.Element}
 */
export default function Section({ title, subtitle, icon, summary, actions, collapsible = false, defaultOpen = true, rememberAs, open: openProp, onToggle, flush = false, level = 3, className, children }) {
  const { t } = useUiLang();
  const uid = useId();
  const [openState, setOpenState] = useState(() => readOpen(rememberAs, defaultOpen));
  const open = collapsible ? (openProp ?? openState) : true;
  const toggle = () => { const next = !open; if (openProp === undefined) setOpenState(next); writeOpen(rememberAs, next); if (onToggle) onToggle(next); };
  const hasHead = Boolean(title || icon);
  const H = `h${level}`;
  const headInner = (
    <>
      {icon ? <span className="ux-sec-ico"><Icon name={icon} size={17} /></span> : null}
      <span className="ux-sec-text">
        <H className="ux-sec-title" id={`${uid}-t`}>{title}</H>
        {subtitle ? <p className="ux-sec-sub">{subtitle}</p> : null}
      </span>
      {summary ? <span className="ux-sec-summary">{summary}</span> : null}
      {collapsible ? <Icon name="chevronDown" size={18} className="ux-sec-chev" /> : null}
    </>
  );
  return (
    <section className={cx("ux-sec", open && "open", flush && "flush", !hasHead && "noHead", className)} aria-labelledby={hasHead ? `${uid}-t` : undefined}>
      {hasHead && (
        <div className="ux-sec-headrow">
          {collapsible ? (
            <button type="button" className="ux-sec-head" aria-expanded={open} aria-controls={`${uid}-b`} title={t("adm.ux.toggleSection")} onClick={toggle}>{headInner}</button>
          ) : (
            <div className="ux-sec-head">{headInner}</div>
          )}
          {actions ? <div className="ux-sec-actions adm-noprint">{actions}</div> : null}
        </div>
      )}
      <div className="ux-sec-body" id={`${uid}-b`} hidden={!open}>{children}</div>
    </section>
  );
}
