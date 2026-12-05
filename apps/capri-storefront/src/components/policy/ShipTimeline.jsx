// Línea de tiempo del pedido: confirmado → laboratorio → FedEx → entregado.
// Horizontal en escritorio y vertical en móvil (el mismo marcado, solo cambia el CSS).
import { Badge } from "../MaterialArt.jsx";
import Rich from "./Rich.jsx";

export default function ShipTimeline({ v }) {
  return (
    <div className="pol-card pol-tl-card pol-reveal">
      <ol className="pol-tl">
        {v.steps.map((s, i) => (
          <li key={i} className="pol-tl-step" style={{ "--i": i }}>
            <span className="pol-tl-node"><Badge name={s.icon} tone={i === v.steps.length - 1 ? "gold" : "navy"} size={58} /></span>
            <div className="pol-tl-body">
              <h3 className="pol-tl-title">{s.title}</h3>
              {s.chip ? <span className="pol-chip">{s.chip}</span> : null}
              <p><Rich text={s.text} /></p>
            </div>
          </li>
        ))}
      </ol>
      {v.note ? <p className="pol-tl-note"><Rich text={v.note} /></p> : null}
    </div>
  );
}
