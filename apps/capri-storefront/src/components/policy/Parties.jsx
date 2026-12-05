// «Servicios externos que intervienen»: una tarjeta por tercero, por su función
// y —solo si el código lo confirma— por su nombre. Lo usan Privacidad y Cookies.
import { Badge } from "../MaterialArt.jsx";
import { useLang } from "../../i18n/LanguageContext.jsx";
import { getParties } from "../../data/policies/index.js";

export default function Parties() {
  const { lang } = useLang();
  const p = getParties(lang);
  return (
    <div className="pol-parties-wrap">
      <p className="pol-parties-intro">{p.intro}</p>
      <ul className="pol-parties">
        {p.items.map((it, i) => (
          <li key={i} className="pol-card pol-party pol-reveal">
            <Badge name={it.icon} tone="navy" size={40} />
            <div className="pol-party-body">
              <h4>{it.fn}{it.vendor ? <span className="pol-party-vendor"> · {it.vendor}</span> : null}</h4>
              <p><b>{p.whereLabel}:</b> {it.where}</p>
              <p><b>{p.getsLabel}:</b> {it.gets}</p>
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}
