// Cierre de cada página: «¿Te queda alguna duda?» con el botón que abre la
// ventana de contacto que ya existe (FooterInfo, tema "contact") y tarjetas
// pequeñas hacia los otros documentos.
import { Link } from "react-router-dom";
import { Badge, Glyph } from "../MaterialArt.jsx";
import { useLang } from "../../i18n/LanguageContext.jsx";
import { POLICY_DOCS } from "../../data/policies/slugs.js";
import { usePolicyCtx } from "./ctx.js";

export default function Closing({ current, showOthers = true }) {
  const { t } = useLang();
  const { openContact } = usePolicyCtx();
  const others = showOthers ? POLICY_DOCS.filter((d) => d.slug !== current) : [];
  return (
    <section className="pol-block pol-close" aria-labelledby="pol-close-h">
      <div className="pol-ask pol-reveal">
        <Glyph name="chat" size={44} className="pol-ask-ic" />
        <div className="pol-ask-text">
          <h2 id="pol-close-h">{t("pol.doubt.title")}</h2>
          <p>{t("pol.doubt.text")}</p>
        </div>
        <button type="button" className="pol-btn-gold" onClick={openContact}>{t("pol.doubt.cta")}</button>
      </div>
      {others.length > 0 && (
        <>
          <h3 className="pol-others-h pol-reveal">{t("pol.others")}</h3>
          <ul className="pol-others">
            {others.map((d, i) => (
              <li key={d.slug} className="pol-reveal" style={{ "--d": `${i * 50}ms` }}>
                <Link to={`/politicas/${d.slug}`} className="pol-card pol-other">
                  <Badge name={d.icon} tone="navy" size={38} />
                  <span className="pol-other-name">{t(`pol.doc.${d.slug}.short`)}</span>
                  <Glyph name="flecha" size={18} className="pol-other-go" />
                </Link>
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}
