// Cabecera de cada página: migas, icono grande, título, la frase que dice para
// qué sirve el documento y la fecha de actualización. Banda marino con filo
// dorado y aros de lente de fondo (decoración, aria-hidden).
import { Link } from "react-router-dom";
import { Badge, Glyph } from "../MaterialArt.jsx";
import { useLang } from "../../i18n/LanguageContext.jsx";

export default function PolicyHero({ icon, title, lead, crumbs, updated, compact = false }) {
  const { t } = useLang();
  return (
    <header className={`pol-hero${compact ? " is-compact" : ""}`}>
      <svg className="pol-hero-art" viewBox="0 0 520 360" aria-hidden="true" focusable="false">
        <g fill="none" stroke="currentColor" strokeWidth="1.2">
          <circle cx="400" cy="150" r="64" /><circle cx="400" cy="150" r="108" /><circle cx="400" cy="150" r="156" />
          <circle cx="400" cy="150" r="212" opacity=".6" />
        </g>
        <path d="M244 150a156 156 0 0 1 156-156" fill="none" stroke="#f0bb45" strokeWidth="2.2" strokeLinecap="round" />
      </svg>
      <div className="pol-wrap pol-hero-in">
        <nav className="pol-crumbs" aria-label={t("pol.crumb.aria")}>
          <ol>
            {crumbs.map((c, i) => (
              <li key={i}>
                {c.to ? <Link to={c.to}>{c.label}</Link> : <span aria-current="page">{c.label}</span>}
              </li>
            ))}
          </ol>
        </nav>
        <div className="pol-hero-main">
          <Badge name={icon} tone="gold" size={compact ? 64 : 84} className="pol-hero-icon" />
          <div className="pol-hero-text">
            <h1 className="pol-title">{title}</h1>
            <p className="pol-lead">{lead}</p>
            <p className="pol-updated">
              <Glyph name="calendario" size={18} />
              <span>{updated}</span>
            </p>
          </div>
        </div>
      </div>
    </header>
  );
}
