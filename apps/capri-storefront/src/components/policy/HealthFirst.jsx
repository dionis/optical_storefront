// Aviso de salud: bloque destacado «Cuándo ir primero a tu optometrista», con
// los tres motivos que da la política y una nota de cierre.
import { Badge, Glyph } from "../MaterialArt.jsx";
import Rich from "./Rich.jsx";

export default function HealthFirst({ v }) {
  return (
    <div className="pol-health pol-reveal">
      <div className="pol-health-top">
        <Badge name="ojo" tone="gold" size={58} />
        <p className="pol-health-intro"><Rich text={v.boxIntro} /></p>
      </div>
      <ul className="pol-health-list">
        {v.triggers.map((tr, i) => (
          <li key={i} className="pol-health-item">
            <span className="pol-health-ic"><Glyph name={tr.icon} size={30} /></span>
            <h3>{tr.title}</h3>
            <p><Rich text={tr.text} /></p>
          </li>
        ))}
      </ul>
      {v.note ? <p className="pol-health-note"><Glyph name="info" size={20} /><span><Rich text={v.note} /></span></p> : null}
    </div>
  );
}
