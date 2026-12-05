// «El detalle»: secciones numeradas con título y párrafos cortos, con índice
// lateral fijo en escritorio (resalta la sección visible) y desplegable
// «En esta página» en móvil.
import { useRef } from "react";
import { useLang } from "../../i18n/LanguageContext.jsx";
import { useActiveSection, goToSection } from "./hooks.js";
import Rich from "./Rich.jsx";
import Parties from "./Parties.jsx";

const num = (i) => String(i + 1).padStart(2, "0");

export default function Detail({ sections }) {
  const { t } = useLang();
  const ids = sections.map((s) => `s-${s.id}`);
  const active = useActiveSection(ids);
  const mobileRef = useRef(null);

  const jump = (e, id, closeMobile) => {
    e.preventDefault();
    if (closeMobile && mobileRef.current) mobileRef.current.open = false;
    goToSection(id);
  };

  return (
    <section className="pol-block pol-detail" aria-labelledby="pol-detail-h">
      <div className="pol-block-head pol-reveal">
        <h2 id="pol-detail-h" className="pol-h2">{t("pol.detail")}</h2>
      </div>
      <div className="pol-detail-grid">
        <aside className="pol-toc">
          <nav aria-label={t("pol.toc.aria")}>
            <p className="pol-toc-title">{t("pol.toc")}</p>
            <ol>
              {sections.map((s, i) => (
                <li key={s.id}>
                  <a href={`#s-${s.id}`} className={active === `s-${s.id}` ? "is-active" : ""}
                     aria-current={active === `s-${s.id}` ? "location" : undefined}
                     onClick={(e) => jump(e, `s-${s.id}`)}>
                    <span className="pol-toc-n">{num(i)}</span><span>{s.title}</span>
                  </a>
                </li>
              ))}
            </ol>
          </nav>
        </aside>

        <div className="pol-detail-main">
          <details className="pol-toc-m" ref={mobileRef}>
            <summary>{t("pol.toc")}</summary>
            <ol>
              {sections.map((s, i) => (
                <li key={s.id}>
                  <a href={`#s-${s.id}`} onClick={(e) => jump(e, `s-${s.id}`, true)}>
                    <span className="pol-toc-n">{num(i)}</span><span>{s.title}</span>
                  </a>
                </li>
              ))}
            </ol>
          </details>

          {sections.map((s, i) => (
            <section key={s.id} id={`s-${s.id}`} className="pol-sec pol-reveal" aria-labelledby={`s-${s.id}-h`}>
              <span className="pol-sec-n" aria-hidden="true">{num(i)}</span>
              <div className="pol-sec-body">
                <h3 id={`s-${s.id}-h`} className="pol-sec-h">{s.title}</h3>
                {s.paras && s.paras.map((p, j) => <p key={j}><Rich text={p} /></p>)}
                {s.bullets ? (
                  <ul className="pol-list">
                    {s.bullets.map((b, j) => <li key={j}><Rich text={b} /></li>)}
                  </ul>
                ) : null}
                {s.after ? <p><Rich text={s.after} /></p> : null}
                {s.callout ? <p className="pol-callout"><Rich text={s.callout} /></p> : null}
                {s.type === "parties" ? <Parties /> : null}
              </div>
            </section>
          ))}
        </div>
      </div>
    </section>
  );
}
