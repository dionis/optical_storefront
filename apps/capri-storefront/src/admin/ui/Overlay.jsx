// ─────────────────────────────────────────────────────────────────────────────
// ui/Overlay.jsx — el motor común de <Drawer> y <Modal> (uso interno).
//
// Para qué sirve: la mecánica que cada ventana del panel (SaleDetailPanel,
// ReferralDetailPanel, CashClosePanel, help-modal, ImportDialog, FrameDialog…)
// reimplementaba: portal al armazón (hereda --adm-* y el modo oscuro), fondo que
// atenúa, FOCO ATRAPADO (Tab no se sale), Esc y clic en el fondo cierran, el foco
// vuelve a quien abrió, el scroll de la página queda quieto, `role="dialog"` +
// `aria-modal` + `aria-labelledby`. Animación solo si el sistema no pide menos movimiento.
// Cuándo usarlo: nunca directamente; usa <Drawer> o <Modal>.
// ─────────────────────────────────────────────────────────────────────────────
// ── Mapa del módulo (FD · 6-dic-2026) ──
// Usa: icons.jsx, ui/useUiLang.js
// Estilos: ui/ui.css
// Lo usan: ui/Drawer.jsx, ui/Modal.jsx
import { useEffect, useId, useRef } from "react";
import { createPortal } from "react-dom";
import Icon from "../icons.jsx";
import { cx, useUiLang } from "./useUiLang.js";
import "./ui.css";

const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

/** Dónde se monta: el armazón del panel (para heredar tokens y tema) o, si no existe, el body. */
function host() {
  if (typeof document === "undefined") return null;
  return document.querySelector(".adm-shell") || document.querySelector(".ux-scope") || document.body;
}

/**
 * @param {object} props
 * @param {boolean} props.open
 * @param {() => void} props.onClose
 * @param {"drawer"|"modal"} props.kind
 * @param {"right"|"left"} [props.side="right"] Solo drawer.
 * @param {React.ReactNode} [props.title]
 * @param {React.ReactNode} [props.subtitle]
 * @param {React.ReactNode} [props.footer]
 * @param {string|number} [props.width] Ancho del panel (px o CSS).
 * @param {"sm"|"md"|"lg"} [props.size="md"] Solo modal.
 * @param {boolean} [props.dismissible=true] false = ni Esc ni clic fuera cierran (un formulario con cambios sin guardar).
 * @param {string} [props.className]
 * @param {React.ReactNode} props.children
 * @returns {JSX.Element|null}
 */
export default function Overlay({ open, onClose, kind, side = "right", title, subtitle, footer, width, size = "md", dismissible = true, className, children }) {
  const { t } = useUiLang();
  const uid = useId();
  const panelRef = useRef(null);
  const openerRef = useRef(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    if (!open) return undefined;
    openerRef.current = document.activeElement;
    const page = document.documentElement;
    const prevOverflow = page.style.overflow;
    page.style.overflow = "hidden"; // la página de detrás no se desplaza
    // El foco entra al panel: al primer control; si no hay, al propio panel.
    const body = panelRef.current?.querySelector(".ux-panel-body");
    const first = panelRef.current?.querySelector("[data-autofocus]") || body?.querySelector(FOCUSABLE) || panelRef.current;
    first?.focus?.({ preventScroll: true });
    const onKey = (e) => {
      if (e.key === "Escape" && dismissible) { e.stopPropagation(); onCloseRef.current?.(); return; }
      if (e.key !== "Tab" || !panelRef.current) return;
      const nodes = [...panelRef.current.querySelectorAll(FOCUSABLE)].filter((n) => n.offsetParent !== null || n === document.activeElement);
      if (!nodes.length) { e.preventDefault(); panelRef.current.focus(); return; }
      const firstN = nodes[0], lastN = nodes[nodes.length - 1];
      if (e.shiftKey && (document.activeElement === firstN || document.activeElement === panelRef.current)) { e.preventDefault(); lastN.focus(); }
      else if (!e.shiftKey && document.activeElement === lastN) { e.preventDefault(); firstN.focus(); }
    };
    document.addEventListener("keydown", onKey, true);
    return () => {
      document.removeEventListener("keydown", onKey, true);
      page.style.overflow = prevOverflow;
      const back = openerRef.current;
      if (back && typeof back.focus === "function" && document.contains(back)) back.focus({ preventScroll: true });
    };
  }, [open, dismissible]);

  // `drawer` a secas choca con la clase `.drawer` del menú móvil de la TIENDA (styles/index.css: position fixed + translateX(-100%) bajo 900 px): el cajón salía fuera de pantalla en el móvil (F6, 6-dic-2026). Por eso se llama `ux-drawer`.
  const kindClass = kind === "drawer" ? "ux-drawer" : kind;
  const mount = open ? host() : null;
  if (!open || !mount) return null;
  const style = width != null ? { "--ux-w": typeof width === "number" ? `${width}px` : width } : undefined;
  return createPortal(
    <div className={cx("ux-scrim", kindClass, kind === "drawer" && side)} onMouseDown={(e) => { if (dismissible && e.target === e.currentTarget) onClose?.(); }}>
      <div ref={panelRef} className={cx("ux-panel", kindClass, kind === "modal" && size !== "md" && size, className)} style={style} role="dialog" aria-modal="true" aria-labelledby={title ? `${uid}-t` : undefined} tabIndex={-1}>
        <div className="ux-panel-head">
          <div className="ux-panel-titles">
            {title ? <h2 className="ux-panel-title" id={`${uid}-t`}>{title}</h2> : null}
            {subtitle ? <p className="ux-panel-sub">{subtitle}</p> : null}
          </div>
          <button type="button" className="ux-panel-x" onClick={onClose} aria-label={t("adm.ux.close")} title={t("adm.ux.close")}><Icon name="close" size={18} /></button>
        </div>
        <div className="ux-panel-body">{children}</div>
        {footer ? <div className="ux-panel-foot">{footer}</div> : null}
      </div>
    </div>,
    mount,
  );
}
