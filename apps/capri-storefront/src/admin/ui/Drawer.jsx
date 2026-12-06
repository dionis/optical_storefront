// ─────────────────────────────────────────────────────────────────────────────
// ui/Drawer.jsx — panel lateral para ver o editar un registro sin salir de la lista.
//
// Para qué sirve: el detalle de una venta, de un referido, el cierre de caja. Entra
// por la derecha (por la izquierda con `side="left"`), ocupa todo el ancho en el
// móvil, atrapa el foco, se cierra con Esc / clic fuera / «×» y devuelve el foco a
// quien lo abrió. El cuerpo hace scroll; la cabecera y el pie (`footer`) quedan fijos.
// Cuándo usarlo: detalle o edición de UN registro que se abre desde una fila.
// Para una pregunta corta o una confirmación usa <Modal>.
// Ejemplo
//   <Drawer open={!!sale} onClose={() => setSale(null)} title={`Venta ${sale?.number}`}
//           subtitle="5 dic 2026" width={520}
//           footer={<><button className="ux-btn" onClick={close}>Cerrar</button><button className="ux-btn primary">Cobrar saldo</button></>}>
//     <SaleBody sale={sale} />
//   </Drawer>
// (SaleDetailPanel pasará a este componente en el lote F6; en F2 solo se carga en diferido.)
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
 * @param {number|string} [props.width=480] Ancho en px o CSS (en móvil siempre 100 %).
 * @param {"right"|"left"} [props.side="right"]
 * @param {boolean} [props.dismissible=true] false = Esc y clic fuera no cierran.
 * @param {string} [props.className]
 * @param {React.ReactNode} props.children
 * @returns {JSX.Element|null}
 */
export default function Drawer(props) {
  return <Overlay kind="drawer" {...props} />;
}
