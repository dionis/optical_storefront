// ─────────────────────────────────────────────────────────────────────────────
// ui/ActionMenu.jsx — menú «⋯» de acciones secundarias de una fila o tarjeta.
//
// Para qué sirve: dejar visible UNA acción principal (Editar) y esconder las demás (desactivar, nuevo enlace, eliminar…) para que una
// tarjeta no cargue 4–6 botones. Mismas clases que ExportMenu (`ux-menu`), así que se ve igual en claro y oscuro.
// Cuándo usarlo: acciones secundarias por registro (Vendedores, Referidos, Punto de venta). Teclado: Enter/↓ abre, ↑↓ recorre, Esc cierra y
// devuelve el foco. En el teléfono el menú sube como hoja inferior (CSS de ExportMenu).
// Ejemplo
//   <ActionMenu label="Más acciones" items={[{ key: "off", icon: "lock", label: "Desactivar", onSelect: off }, { key: "del", icon: "trash", label: "Eliminar", tone: "danger", onSelect: del }]} />
// ─────────────────────────────────────────────────────────────────────────────
// ── Mapa del módulo (FD · 6-dic-2026) ──
// Usa: icons.jsx, ui/useUiLang.js
// Estilos: ui/ui.css
// Lo usan: ui/index.js
import { useEffect, useId, useRef, useState } from "react";
import Icon from "../icons.jsx";
import { cx } from "./useUiLang.js";
import "./ui.css";

/**
 * @param {object} props
 * @param {Array<{key: string, icon?: string, label: string, onSelect: () => void, tone?: "danger", disabled?: boolean}|null|false>} props.items
 * @param {string} props.label Nombre accesible del botón «⋯» (ya traducido).
 * @param {string} [props.className]
 * @returns {JSX.Element}
 */
export default function ActionMenu({ items, label, className }) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef(null);
  const btnRef = useRef(null);
  const popRef = useRef(null);
  const uid = useId();
  const list = (items || []).filter(Boolean);

  useEffect(() => {
    if (!open) return undefined;
    const onDown = (e) => { if (!rootRef.current?.contains(e.target)) setOpen(false); };
    const onKey = (e) => { if (e.key === "Escape") { e.stopPropagation(); setOpen(false); btnRef.current?.focus(); } };
    document.addEventListener("pointerdown", onDown);
    document.addEventListener("keydown", onKey);
    popRef.current?.querySelector("button:not(:disabled)")?.focus();
    return () => { document.removeEventListener("pointerdown", onDown); document.removeEventListener("keydown", onKey); };
  }, [open]);

  const onMenuKey = (e) => {
    if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
    e.preventDefault();
    const els = [...(popRef.current?.querySelectorAll("button:not(:disabled)") || [])];
    const i = els.indexOf(document.activeElement);
    els[(i + (e.key === "ArrowDown" ? 1 : -1) + els.length) % els.length]?.focus();
  };

  return (
    <span className={cx("ux-menu ux-more adm-noprint", className)} ref={rootRef}>
      <button ref={btnRef} type="button" className="ux-btn ux-more-btn" aria-haspopup="menu" aria-expanded={open} aria-controls={open ? `${uid}-m` : undefined} aria-label={label} title={label}
        onClick={() => setOpen((o) => !o)} onKeyDown={(e) => { if (e.key === "ArrowDown" && !open) { e.preventDefault(); setOpen(true); } }}>
        <Icon name="moreHorizontal" size={16} strokeWidth={2.4} />
      </button>
      {open && (
        <div className="ux-menu-pop" id={`${uid}-m`} role="menu" ref={popRef} onKeyDown={onMenuKey}>
          {list.map((it) => (
            <button key={it.key} type="button" role="menuitem" className={cx("ux-menu-item", it.tone === "danger" && "danger")} disabled={it.disabled}
              onClick={() => { setOpen(false); btnRef.current?.focus(); it.onSelect?.(); }}>
              {it.icon ? <Icon name={it.icon} size={15} /> : null}{it.label}
            </button>
          ))}
        </div>
      )}
    </span>
  );
}
