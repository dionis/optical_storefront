// «En resumen»: 3–4 tarjetas con icono, cifra o dato grande y una línea. Es lo
// que lee quien no lee más; sube sobre la banda de la cabecera.
import { Badge } from "../MaterialArt.jsx";
import { useLang } from "../../i18n/LanguageContext.jsx";
import Rich from "./Rich.jsx";

// Un dato largo («Solo laboratorio») no cabe al tamaño de una cifra: se baja de tamaño.
const isLong = (s) => String(s).length > 9;

export default function PolicySummary({ items }) {
  const { t } = useLang();
  return (
    <section className="pol-sum" aria-labelledby="pol-sum-h">
      <h2 id="pol-sum-h" className="pol-sum-h">{t("pol.summary")}</h2>
      <ul className="pol-sum-grid">
        {items.map((it, i) => (
          <li key={i} className="pol-card pol-sum-card pol-reveal" style={{ "--d": `${i * 70}ms` }}>
            <Badge name={it.icon} tone="navy" size={44} className="pol-sum-ic" />
            <p className={`pol-sum-big${isLong(it.big) ? " is-long" : ""}`}>
              {it.big}{it.unit ? <span className="pol-sum-unit"> {it.unit}</span> : null}
            </p>
            <p className="pol-sum-text"><Rich text={it.text} /></p>
          </li>
        ))}
      </ul>
    </section>
  );
}
