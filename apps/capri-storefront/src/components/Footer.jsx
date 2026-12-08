// Dónde se usa: todas las páginas de la tienda, bajo el contenido. Columnas Shop/Help/Service + franja de confianza (TrustStrip).
import { TENANT } from "../config/tenant.js";
import { useState } from "react";
import { Link } from "react-router-dom";
import { useLang } from "../i18n/LanguageContext.jsx";
import FooterInfo from "./FooterInfo.jsx";
import { POLICY_DOCS, policyPath } from "../data/policies/slugs.js";

export default function Footer() {
  const { t } = useLang();
  // Ventana emergente informativa del pie (fi.*): null = cerrada.
  const [info, setInfo] = useState(null);
  return (
    <footer className="footer">
      <div className="footer-cols">
        <div className="footer-brand">
          <img src={TENANT.logo} alt={`${TENANT.name} — ${TENANT.tagline}`} className="footer-logo" />
          <p>{t("footer.about")}</p>
        </div>
        <div>
          <h4>{t("footer.shop")}</h4>
          <Link to="/catalogo">{t("footer.all")}</Link>
          <Link to="/catalogo?age=Niños">{t("footer.kids")}</Link>
          <Link to="/#marcas">{t("nav.brands")}</Link>
        </div>
        <div>
          <h4>{t("footer.help")}</h4>
          <button type="button" className="footer-link" onClick={() => setInfo("choose")}>{t("footer.chooseFrame")}</button>
          <button type="button" className="footer-link" onClick={() => setInfo("rx")}>{t("footer.rxGuide")}</button>
          <button type="button" className="footer-link" onClick={() => setInfo("ship")}>{t("footer.shipping")}</button>
        </div>
        <div>
          <h4>{t("footer.service")}</h4>
          <button type="button" className="footer-link" onClick={() => setInfo("gar")}>{t("footer.arSvc")}</button>
          <button type="button" className="footer-link" onClick={() => setInfo("upload")}>{t("footer.uploadRx")}</button>
          <button type="button" className="footer-link" onClick={() => setInfo("contact")}>{t("footer.contact")}</button>
          <Link to="/afiliados">{t("aff.footer")}</Link>
        </div>
        {/* Centro de políticas: un enlace por documento (páginas completas, a diferencia
            de las ventanas informativas de Ayuda y Servicio, que se quedan). */}
        <div>
          <h4>{t("pol.footer.title")}</h4>
          {POLICY_DOCS.map((d) => (
            <Link key={d.slug} to={policyPath(d.slug)}>{t(`pol.doc.${d.slug}.short`)}</Link>
          ))}
        </div>
      </div>
      <div className="footer-bottom">
        {/* Sin proveedor que acreditar (imageCredit vacío) queda solo la marca. */}
        © {new Date().getFullYear()} {TENANT.imageCredit ? t("footer.rights", { credit: TENANT.imageCredit }) : TENANT.name}
      </div>
      <FooterInfo topic={info} onClose={() => setInfo(null)} />
    </footer>
  );
}
