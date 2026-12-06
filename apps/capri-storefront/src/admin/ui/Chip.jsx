// ─────────────────────────────────────────────────────────────────────────────
// ui/Chip.jsx — un dato de resumen «etiqueta: valor», o un filtro que se activa.
//
// Para qué sirve: los chips de contexto de una pantalla («Tienda: Todas»,
// «Período: 1 nov – 5 dic»), de resumen de sección cerrada y los filtros
// rápidos («Atrasadas», «Con saldo»). Tres modos según las props:
//   · sin `onClick`  → texto informativo (<span>)
//   · con `onClick`  → botón; si además pasas `selected`, es un filtro con
//                      `aria-pressed`
//   · con `onRemove` → chip informativo con una «×» para quitarlo (no se combina
//                      con `onClick`: un botón dentro de otro no es HTML válido)
// Para el ESTADO de un registro usa <Badge>.
// Ejemplo
//   <Chip label="Tienda" value="El Rancho 39" />
//   <Chip label="Atrasadas" value={12} selected={only} onClick={() => setOnly(!only)} />
//   <Chip value="Vendedor: Ana" onRemove={() => setSeller("")} />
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
 * @param {React.ReactNode} [props.label] Etiqueta (gris).
 * @param {React.ReactNode} [props.value] Valor (negrita, cifras tabulares).
 * @param {() => void} [props.onClick] Convierte el chip en botón.
 * @param {boolean} [props.selected] Con `onClick`: estado activo del filtro (`aria-pressed`).
 * @param {() => void} [props.onRemove] Muestra la «×» de quitar (el chip pasa a ser informativo: ignora `onClick`).
 * @param {string} [props.title]
 * @param {string} [props.className]
 * @returns {JSX.Element}
 */
export default function Chip({ label, value, onClick, selected, onRemove, title, className }) {
  const { t } = useUiLang();
  const inner = (
    <>
      {label != null && label !== "" ? <span>{label}</span> : null}
      {value != null && value !== "" ? <b>{value}</b> : null}
      {typeof onRemove === "function" ? (
        <button type="button" className="ux-chip-x" onClick={(e) => { e.stopPropagation(); onRemove(); }} aria-label={t("adm.ux.close")} title={t("adm.ux.close")}><Icon name="close" size={12} /></button>
      ) : null}
    </>
  );
  const cls = cx("ux-chip", selected && "on", className);
  if (typeof onClick === "function" && typeof onRemove !== "function") {
    return <button type="button" className={cls} title={title} aria-pressed={selected === undefined ? undefined : Boolean(selected)} onClick={onClick}>{inner}</button>;
  }
  return <span className={cls} title={title}>{inner}</span>;
}
