// Preguntas frecuentes en acordeón accesible: botones con aria-expanded y
// aria-controls; Enter/Espacio abren y cierran. El panel colapsado queda con
// visibility:hidden (fuera del orden de tabulación y del árbol de accesibilidad).
import { useId, useState } from "react";
import { Glyph } from "../MaterialArt.jsx";
import { useLang } from "../../i18n/LanguageContext.jsx";
import Rich from "./Rich.jsx";

export default function Faq({ items }) {
  const { t } = useLang();
  const base = useId().replace(/:/g, "");
  const [open, setOpen] = useState(null);
  return (
    <section className="pol-block pol-faq" aria-labelledby="pol-faq-h">
      <div className="pol-block-head pol-reveal">
        <h2 id="pol-faq-h" className="pol-h2">{t("pol.faq")}</h2>
      </div>
      <div className="pol-faq-list">
        {items.map((it, i) => {
          const isOpen = open === i;
          return (
            <div key={i} className={`pol-card pol-faq-item${isOpen ? " is-open" : ""} pol-reveal`}>
              <h3>
                <button type="button" id={`${base}-q${i}`} aria-expanded={isOpen} aria-controls={`${base}-a${i}`}
                        onClick={() => setOpen(isOpen ? null : i)}>
                  <span>{it.q}</span>
                  <span className="pol-faq-chev" aria-hidden="true"><Glyph name="flecha" size={18} /></span>
                </button>
              </h3>
              <div className="pol-faq-panel" id={`${base}-a${i}`} role="region" aria-labelledby={`${base}-q${i}`}>
                <div className="pol-faq-inner"><p><Rich text={it.a} /></p></div>
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
}
