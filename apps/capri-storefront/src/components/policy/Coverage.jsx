// Garantía: «Qué cubre» / «Qué no cubre» en dos columnas con marcas de sí/no,
// los 4 pasos numerados para reclamar y las tres vías de resolución.
import { Glyph, Badge } from "../MaterialArt.jsx";
import Rich from "./Rich.jsx";

function Column({ kind, title, items }) {
  return (
    <div className={`pol-card pol-cov-col is-${kind} pol-reveal`}>
      <h3 className="pol-cov-h">
        <span className="pol-cov-mark" aria-hidden="true"><Glyph name={kind === "yes" ? "check" : "equis"} size={20} /></span>
        {title}
      </h3>
      <ul>
        {items.map((it, i) => (
          <li key={i}>
            <span className="pol-cov-dot" aria-hidden="true"><Glyph name={kind === "yes" ? "check" : "equis"} size={14} /></span>
            <span><Rich text={it} /></span>
          </li>
        ))}
      </ul>
    </div>
  );
}

export default function Coverage({ v }) {
  return (
    <>
      <div className="pol-cov">
        <Column kind="yes" title={v.yesTitle} items={v.yes} />
        <Column kind="no" title={v.noTitle} items={v.no} />
      </div>
      {v.foot ? <p className="pol-cov-foot pol-reveal"><Glyph name="info" size={20} /><span><Rich text={v.foot} /></span></p> : null}

      <h3 className="pol-h3 pol-reveal">{v.claimTitle}</h3>
      <ol className="pol-claim">
        {v.claim.map((s, i) => (
          <li key={i} className="pol-card pol-claim-step pol-reveal" style={{ "--d": `${i * 70}ms` }}>
            <span className="pol-claim-n" aria-hidden="true">{i + 1}</span>
            <h4>{s.title}</h4>
            <p><Rich text={s.text} /></p>
          </li>
        ))}
      </ol>

      <h3 className="pol-h3 pol-reveal">{v.resolveTitle}</h3>
      {v.resolveIntro ? <p className="pol-sub pol-reveal">{v.resolveIntro}</p> : null}
      <ul className="pol-resolve">
        {v.resolve.map((r, i) => (
          <li key={i} className="pol-card pol-resolve-card pol-reveal" style={{ "--d": `${i * 70}ms` }}>
            <Badge name={r.icon} tone="gold" size={46} />
            <div><h4>{r.title}</h4><p><Rich text={r.text} /></p></div>
          </li>
        ))}
      </ul>
    </>
  );
}
