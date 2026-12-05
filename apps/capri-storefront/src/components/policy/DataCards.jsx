// Privacidad: tabla visual «Qué dato · Para qué · Quién lo ve», una tarjeta por
// dato. En escritorio lleva su fila de cabecera; en móvil cada celda trae su
// etiqueta (la tabla se apila).
import { Badge } from "../MaterialArt.jsx";
import Rich from "./Rich.jsx";

export default function DataCards({ v }) {
  return (
    <div className="pol-data">
      <div className="pol-data-head" aria-hidden="true">
        <span>{v.cols.what}</span><span>{v.cols.why}</span><span>{v.cols.who}</span>
      </div>
      <ul className="pol-data-list">
        {v.rows.map((r, i) => (
          <li key={i} className={`pol-card pol-data-row${r.strong ? " is-strong" : ""} pol-reveal`}>
            <div className="pol-data-cell pol-data-what">
              <Badge name={r.icon} tone={r.strong ? "gold" : "navy"} size={44} />
              <div>
                <h3>{r.title}</h3>
                <p className="pol-data-eg">{r.eg}</p>
              </div>
            </div>
            <div className="pol-data-cell" data-label={v.cols.why}>
              <p><Rich text={r.why} /></p>
              {r.note ? <p className="pol-data-note"><Rich text={r.note} /></p> : null}
            </div>
            <div className="pol-data-cell" data-label={v.cols.who}>
              <ul className="pol-who">
                {r.who.map((w, j) => <li key={j}>{w}</li>)}
              </ul>
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}
