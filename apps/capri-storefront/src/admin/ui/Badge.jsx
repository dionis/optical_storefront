// ─────────────────────────────────────────────────────────────────────────────
// ui/Badge.jsx — el ESTADO de algo (Pagada, Atrasada, En laboratorio…).
//
// Para qué sirve: una sola píldora semántica para estados, con el mismo mapa de
// tonos que Money/Delta (ok = verde, warn = ámbar, bad = rojo, info = azul,
// gold = destacado, neutral = gris, sin tono = acento de la tienda). Sustituye a
// las clases `adm-chip ok/warn/bad`, `ord-badge`, `exec-chip`… El color nunca va
// solo: lleva texto (y `icon` opcional) para quien no distingue colores.
// Cuándo usarlo: columna «Estado» de una tabla, etiqueta de una ficha.
// Para un dato de resumen («Tienda: Todas») usa <Chip>.
// Ejemplo
//   <Badge tone="ok" icon="checkCircle">Pagada</Badge>
//   <Badge tone="bad" dot>Atrasada 12 días</Badge>
// ─────────────────────────────────────────────────────────────────────────────
// ── Mapa del módulo (FD · 6-dic-2026) ──
// Usa: icons.jsx, ui/useUiLang.js
// Estilos: ui/ui.css
// Lo usan: ui/index.js
import Icon from "../icons.jsx";
import { cx } from "./useUiLang.js";
import "./ui.css";

/**
 * @param {object} props
 * @param {"ok"|"warn"|"bad"|"info"|"gold"|"neutral"|"accent"} [props.tone="accent"]
 * @param {string} [props.icon] Nombre de <Icon> delante del texto.
 * @param {boolean} [props.dot=false] Punto de color delante (alternativa al icono).
 * @param {string} [props.title] Tooltip.
 * @param {string} [props.className]
 * @param {React.ReactNode} props.children Texto del estado (ya traducido).
 * @returns {JSX.Element}
 */
export default function Badge({ tone = "accent", icon, dot = false, title, className, children }) {
  return (
    <span className={cx("ux-badge", tone !== "accent" && tone, className)} title={title}>
      {icon ? <Icon name={icon} size={12} strokeWidth={2.3} /> : dot ? <i className="ux-dot" aria-hidden="true" /> : null}
      {children}
    </span>
  );
}
