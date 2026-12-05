// Dónde se usa: /politicas/:slug — una página por documento del Centro de
// políticas (envíos, garantía, privacidad, términos, cookies, aviso de salud).
// Anatomía: cabecera · En resumen · elemento visual propio · el detalle con
// índice · preguntas frecuentes · cierre con contacto. El texto vive en
// src/data/policies/ y los textos de interfaz en i18n/parts/policies.js.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useLocation, useParams } from "react-router-dom";
import { useLang } from "../i18n/LanguageContext.jsx";
import { pageTitle, TENANT } from "../config/tenant.js";
import { getPolicyContent, hasPolicy, POLICY_DOCS } from "../data/policies/index.js";
import FooterInfo from "../components/FooterInfo.jsx";
import { PolicyCtx } from "../components/policy/ctx.js";
import { usePolicySeo, useReveal } from "../components/policy/hooks.js";
import PolicyHero from "../components/policy/Hero.jsx";
import PolicySummary from "../components/policy/Summary.jsx";
import VisualBlock from "../components/policy/VisualBlock.jsx";
import Detail from "../components/policy/Detail.jsx";
import Faq from "../components/policy/Faq.jsx";
import Closing from "../components/policy/Closing.jsx";
import { fmt } from "../components/policy/Rich.jsx";
import NotFound from "./NotFound.jsx";
import "../styles/policies.css";

export default function PolicyPage() {
  const { slug } = useParams();
  const { t, lang } = useLang();
  const { hash } = useLocation();
  const [info, setInfo] = useState(null);
  const openContact = useCallback(() => setInfo("contact"), []);
  const ctx = useMemo(() => ({ openContact }), [openContact]);
  const rootRef = useRef(null);

  const known = hasPolicy(slug);
  const doc = known ? POLICY_DOCS.find((d) => d.slug === slug) : null;
  const content = known ? getPolicyContent(slug, lang) : null;
  const name = known ? t(`pol.doc.${slug}.name`) : "";

  // Título y descripción propios (se restauran al salir). Estas páginas SÍ se indexan.
  usePolicySeo({
    title: known ? pageTitle(name) : "",
    description: known ? t(`pol.doc.${slug}.meta`, { brand: TENANT.name }) : "",
    path: `/politicas/${slug || ""}`,
  });
  useReveal(rootRef, [slug, lang]);

  // Un enlace con ancla (/politicas/envios#s-costo) baja a su sección cuando carga.
  useEffect(() => {
    if (!known || !hash) return;
    const el = document.getElementById(hash.slice(1));
    if (el) window.setTimeout(() => el.scrollIntoView({ block: "start" }), 60);
  }, [known, hash, slug]);

  if (!known) return <NotFound />;

  return (
    <PolicyCtx.Provider value={ctx}>
      <div className="pol" ref={rootRef} key={slug}>
        <PolicyHero
          icon={doc.icon}
          title={name}
          lead={t(`pol.doc.${slug}.blurb`)}
          updated={t("pol.updated", { date: t("pol.date") })}
          crumbs={[
            { label: t("pol.crumb.home"), to: "/" },
            { label: t("pol.crumb.policies"), to: "/politicas" },
            { label: t(`pol.doc.${slug}.short`) },
          ]}
        />
        <div className="pol-wrap">
          <PolicySummary items={content.summary} />
          <VisualBlock visual={{ ...content.visual, title: fmt(content.visual.title) }} />
          <Detail sections={content.sections} />
          <Faq items={content.faq} />
          <Closing current={slug} />
        </div>
        <FooterInfo topic={info} onClose={() => setInfo(null)} />
      </div>
    </PolicyCtx.Provider>
  );
}
