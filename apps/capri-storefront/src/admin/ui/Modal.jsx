// ─────────────────────────────────────────────────────────────────────────────
// ui/Modal.jsx — ventana centrada para una pregunta o una acción corta.
//
// Para qué sirve: confirmar («¿Anular esta venta?»), pedir un dato, importar un
// archivo. Foco atrapado, Esc / clic fuera / «×», devuelve el foco, y en el móvil
// se convierte en una hoja que sube desde abajo (el pulgar llega a los botones).
// Cuándo usarlo: tarea corta que bloquea el resto. Para ver/editar un registro
// largo sin perder la lista, usa <Drawer>.
// Ejemplo
//   <Modal open={ask} onClose={() => setAsk(false)} size="sm" title="Anular venta"
//          footer={<><button className="ux-btn" onClick={() => setAsk(false)}>Cancelar</button>
//                    <button className="ux-btn primary" onClick={doVoid}>Anular</button></>}>
//     Esta acción no se puede deshacer.
//   </Modal>
// ─────────────────────────────────────────────────────────────────────────────
// ── Mapa del módulo (FD · 6-dic-2026) ──
// Usa: ui/Overlay.jsx
// Lo usan: ui/index.js
import Overlay from "./Overlay.jsx";

/**
 * @param {object} props
 * @param {boolean} props.open Visible o no.
 * @param {() => void} props.onClose Se llama con Esc, clic fuera y «×».
 * @param {React.ReactNode} [props.title] Título (ya traducido); da nombre accesible al diálogo.
 * @param {React.ReactNode} [props.subtitle]
 * @param {React.ReactNode} [props.footer] Botones fijos al pie.
 * @param {"sm"|"md"|"lg"} [props.size="md"] 400 / 520 / 760 px.
 * @param {boolean} [props.dismissible=true] false = Esc y clic fuera no cierran (cambios sin guardar).
 * @param {string} [props.className]
 * @param {React.ReactNode} props.children
 * @returns {JSX.Element|null}
 */
export default function Modal(props) {
  return <Overlay kind="modal" {...props} />;
}
