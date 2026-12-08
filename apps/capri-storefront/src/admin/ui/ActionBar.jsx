// ─────────────────────────────────────────────────────────────────────────────
// ui/ActionBar.jsx — la barra de acciones pegada abajo: el botón principal siempre a la vista.
//
// Para qué sirve (F11, 6-dic-2026 · dueño: «Hay que evitar lo más posible hacer scroll innecesario»): en un formulario o un
// asistente largo, Guardar / Continuar / Registrar / Cobrar no pueden quedar al final de la página. Esta barra se queda pegada al
// borde inferior del área de contenido mientras el formulario sigue por encima; cuando el formulario es corto, simplemente queda
// debajo de él.
// Cómo funciona: `position: sticky` (NUNCA `fixed`): no tapa el contenido (ocupa su sitio en el flujo), no se monta sobre el
// teclado del teléfono (sube con `--pos-kb` / `env(keyboard-inset-height)`) y respeta `env(safe-area-inset-bottom)`.
// Cuándo usarlo: al FINAL del contenedor de un formulario (el último hijo de la pantalla o del `<form>`). En un `Drawer` o `Modal`
// el pie ya está fijo: no se usa.
// Ejemplo
//   <ActionBar summary={<>Total <b>$120.00</b></>}>
//     <button type="button" className="ux-btn">Atrás</button>
//     <SaveButton status={sv.status}>Guardar</SaveButton>
//   </ActionBar>
// ─────────────────────────────────────────────────────────────────────────────
// ── Mapa del módulo (F11 · 6-dic-2026) ──
// Usa: ui/useUiLang.js
// Estilos: ui/actionbar.css
// Lo usan: ui/index.js, pos/PosNav.jsx, PosCash.jsx, CashClosePanel.jsx, PendingBalances.jsx, Setup.jsx, PosConfig.jsx, Security.jsx,
//          AlertRules.jsx, CatalogSync.jsx, StoreCosts.jsx, StaffProfile.jsx
import { cx } from "./useUiLang.js";
import "./actionbar.css";

/**
 * @param {object} props
 * @param {React.ReactNode} [props.summary] Lo que debe verse junto al botón (el total a cobrar, «3 cambios sin guardar»…). Va a la izquierda.
 * @param {React.ReactNode} props.children Los botones (el principal al final, a la derecha).
 * @param {string} [props.className] `pos-nav pos-nav-sticky` en Nueva venta (los guiones de prueba buscan `.pos-nav`).
 * @param {string} [props.label] Nombre accesible del grupo.
 * @returns {JSX.Element}
 */
export default function ActionBar({ summary, children, className, label }) {
  return (
    <div className={cx("ux-actionbar", className)} role="group" aria-label={label || undefined}>
      {summary ? <div className="ux-actionbar-sum">{summary}</div> : null}
      <div className="ux-actionbar-btns">{children}</div>
    </div>
  );
}
