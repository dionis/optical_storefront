// Dónde se usa: /politicas — índice del Centro de políticas: cabecera breve y
// una rejilla de seis tarjetas grandes (icono, título, frase, «Leer»).
import { useCallback, useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { useLang } from "../i18n/LanguageContext.jsx";
import { TENANT } from "../config/tenant.js";
import { POLICY_DOCS } from "../data/policies/slugs.js";
import FooterInfo from "../components/FooterInfo.jsx";
import { Badge, Glyph } from "../components/MaterialArt.jsx";
import { PolicyCtx } from "../components/policy/ctx.js";
import { usePolicySeo, useReveal } from "../components/policy/hooks.js";
import PolicyHero from "../components/policy/Hero.jsx";
import Closing from "../components/policy/Closing.jsx";
import "../styles/policies.css";

export default function Policies() {
  const { t, lang } = useLang();
  const [info, setInfo] = useState(null);
  const openContact = useCallback(() => setInfo("contact"), []);
  const ctx = useMemo(() => ({ openContact }), [openContact]);
  const rootRef = useRef(null);

  usePolicySeo({
    title: `${t("pol.index.title")} | ${TENANT.name}`,
    description: t("pol.index.meta", { brand: TENANT.name }),
    path: "/politicas",
  });
  useReveal(rootRef, [lang]);

  return (
    <PolicyCtx.Provider value={ctx}>
      <div className="pol pol-index" ref={rootRef}>
        <PolicyHero
          compact
          icon="documento"
          title={t("pol.index.title")}
          lead={t("pol.index.lead")}
          updated={t("pol.index.updated", { date: t("pol.date") })}
          crumbs={[
            { label: t("pol.crumb.home"), to: "/" },
            { label: t("pol.crumb.policies") },
          ]}
        />
        <div className="pol-wrap">
          <ul className="pol-grid">
            {POLICY_DOCS.map((d, i) => (
              <li key={d.slug} className="pol-reveal" style={{ "--d": `${i * 60}ms` }}>
                <Link to={`/politicas/${d.slug}`} className="pol-card pol-doc">
                  <Badge name={d.icon} tone="navy" size={64} />
                  <h2>{t(`pol.doc.${d.slug}.name`)}</h2>
                  <p>{t(`pol.doc.${d.slug}.blurb`)}</p>
                  <span className="pol-doc-go">{t("pol.read")} <Glyph name="flecha" size={18} /></span>
                </Link>
              </li>
            ))}
          </ul>
          <Closing showOthers={false} />
        </div>
        <FooterInfo topic={info} onClose={() => setInfo(null)} />
      </div>
    </PolicyCtx.Provider>
  );
}
