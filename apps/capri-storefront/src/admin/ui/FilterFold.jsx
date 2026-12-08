// ─────────────────────────────────────────────────────────────────────────────
// ui/FilterFold.jsx — filtros de una lista que en el teléfono se pliegan tras «Filtros (n)».
//
// Para qué sirve (F11b · «evitar lo más posible hacer scroll innecesario»): una lista con 4 o 5 filtros
// ocupaba en el teléfono más de una pantalla ANTES de la primera fila. Aquí lo que siempre se usa (`lead`: el buscador)
// queda a la vista y el resto de filtros va tras un botón «Filtros (n)», con n = filtros activos. En escritorio
// (> 768 px) no cambia nada: todo se ve en línea. Los campos plegados siguen montados (no se pierde lo escrito).
// Cuándo usarlo: cualquier lista con MÁS DE 3 filtros. Con 3 o menos no hace falta.
// Ejemplo
//   <FilterFold count={[stage, terminal, rx, seller].filter(Boolean).length} lead={<SearchBox/>} className="adm-card ord-filters">
//     <FormRow …/> <FormRow …/>
//   </FilterFold>
// ─────────────────────────────────────────────────────────────────────────────
// ── Mapa del módulo (FD · 6-dic-2026 · F11b) ──
// Usa: icons.jsx, ui/usePhone.js, ui/useUiLang.js
// Estilos: f9-pulido.css (§ F11b)
// Lo usan: ui/index.js, OrdersTab.jsx
import { useId, useState } from "react";
import Icon from "../icons.jsx";
import usePhone from "./usePhone.js";
import { cx, useUiLang } from "./useUiLang.js";

/**
 * @param {object} props
 * @param {number} [props.count=0] Filtros activos (se escribe en el botón).
 * @param {React.ReactNode} [props.lead] Lo que queda siempre a la vista (buscador).
 * @param {React.ReactNode} props.children Los filtros que se pliegan en teléfono.
 * @param {string} [props.className] Clases del contenedor (la rejilla de filtros de la pantalla).
 * @param {React.ReactNode} [props.tail] Botones que van al final (limpiar, refrescar): visibles siempre en escritorio, tras el botón en teléfono.
 * @returns {JSX.Element}
 */
export default function FilterFold({ count = 0, lead, children, className, tail }) {
  const { t } = useUiLang();
  const phone = usePhone();
  const [open, setOpen] = useState(false);
  const uid = useId();
  if (!phone) return <div className={className}>{lead}{children}{tail}</div>;
  return (
    <div className={cx(className, "ux-ff")}>
      {lead}
      <button type="button" className="ux-btn ux-ff-btn" aria-expanded={open} aria-controls={`${uid}-b`} onClick={() => setOpen((o) => !o)}>
        <Icon name="filter" size={15} />{t("adm.f11b.filters", { n: count })}<Icon name="chevronDown" size={15} className="ux-ff-chev" />
      </button>
      <div className="ux-ff-body" id={`${uid}-b`} hidden={!open}>{children}{tail}</div>
    </div>
  );
}
