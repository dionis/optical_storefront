// ─────────────────────────────────────────────────────────────────────────────
// ui/SectionCard.jsx — la tarjeta de una sección que se abre en su ventana de detalle (F12).
//
// Para qué sirve: sustituye a los acordeones del Ejecutivo. Nada se expande dentro de la página: cada tarjeta
// (icono, título y sus 2–3 cifras resumen en UNA línea) es un botón que abre su <DetailModal>. Lleva el mismo
// indicio «ver detalle» (flecha en la esquina) que <KpiCard onOpen>, para que se aprenda una sola cosa:
// «toda tarjeta se abre». Alto ≤ 76 px; 3 columnas a ≥ 1280 px, 2 de 768 a 1279, 1 en teléfono (<SectionCards>).
// Cuándo usarla: un resumen de bloque cuyo cuerpo es largo (tablas, gráficas) y no cabe en la página.
// Ejemplo
//   <SectionCards label="Secciones">
//     <SectionCard icon="receipt" title="Pedidos y etapas" summary={[{ label: "pendientes", value: "21" }]} onOpen={() => open("pedidos")} />
//   </SectionCards>
// ─────────────────────────────────────────────────────────────────────────────
// ── Mapa del módulo (F12 · 6-dic-2026) ──
// Usa: icons.jsx, ui/useUiLang.js
// Estilos: ui/detail-modal.css
// Lo usan: ExecutiveHub.jsx, ui/index.js
import { Children } from "react";
import Icon from "../icons.jsx";
import { cx } from "./useUiLang.js";
import "./detail-modal.css";

/** El grupo de tarjetas de sección (la rejilla de 3 / 2 / 1 columnas). */
export function SectionCards({ label, className, children }) {
  // Con menos de tres tarjetas (el rol no ve todas) las que hay se reparten el ancho en vez de dejar un hueco a la derecha.
  const n = Children.toArray(children).length || 1;
  return <div className={cx("ux-scards", className)} role="group" aria-label={label} style={{ "--ux-c3": Math.min(3, n), "--ux-c2": Math.min(2, n) }}>{children}</div>;
}

/**
 * @param {object} props
 * @param {string} props.icon Nombre de <Icon>.
 * @param {React.ReactNode} props.title Título (ya traducido).
 * @param {Array<{label?: string, value: React.ReactNode, hint?: string}>} [props.summary] Cifras resumen (2–3); una sola línea con elipsis.
 * @param {boolean} [props.loading=false] Sin dato todavía: una barra de carga en lugar de las cifras (nunca ceros).
 * @param {() => void} props.onOpen Abre la ventana de detalle.
 * @param {string} [props.className]
 * @returns {JSX.Element}
 */
export default function SectionCard({ icon, title, summary = [], loading = false, onOpen, className }) {
  const list = (summary || []).filter(Boolean);
  return (
    <button type="button" className={cx("ux-scard", "ux-openable", className)} onClick={onOpen} aria-haspopup="dialog" aria-busy={loading || undefined}>
      <span className="ux-scard-ico"><Icon name={icon} size={18} /></span>
      <span className="ux-scard-title">{title}</span>
      <span className="ux-scard-sum">
        {loading ? <span className="ux-skel" aria-hidden="true" /> : list.map((p, i) => <span key={i} title={p.hint}>{p.label ? `${p.label} ` : ""}<b>{p.value}</b></span>)}
      </span>
      <span className="ux-open-hint" aria-hidden="true"><Icon name="arrowUpRight" size={12} /></span>
    </button>
  );
}
