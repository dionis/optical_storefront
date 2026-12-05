// Dónde se usa: ruta `*` de la tienda (cualquier dirección que no existe).
import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { useLang } from "../i18n/LanguageContext.jsx";
import FooterInfo from "../components/FooterInfo.jsx";
import "../styles/not-found.css";

export default function NotFound() {
  const { t } = useLang();
  // Misma ventana informativa de contacto que el pie.
  const [info, setInfo] = useState(null);
  const docTitle = t("nf.docTitle");

  // Título propio de la página (se restaura al salir).
  useEffect(() => {
    const prev = document.title;
    document.title = `${docTitle} · ${t("nf.code")}`;
    return () => { document.title = prev; };
  }, [docTitle]); // eslint-disable-line react-hooks/exhaustive-deps

  // Una dirección inexistente no debe indexarse; el meta se retira al desmontar.
  useEffect(() => {
    const meta = document.createElement("meta");
    meta.name = "robots";
    meta.content = "noindex";
    document.head.appendChild(meta);
    return () => { meta.remove(); };
  }, []);

  return (
    <section className="nf-wrap">
      <p className="nf-code" aria-hidden="true">{t("nf.code")}</p>
      <h1 className="nf-title">{t("nf.title")}</h1>
      <p className="nf-text">{t("nf.text")}</p>
      <div className="nf-actions">
        <Link to="/catalogo" className="btn btn-primary">{t("nf.catalog")}</Link>
        <Link to="/" className="btn btn-outline nf-btn">{t("nf.home")}</Link>
        <button type="button" className="btn btn-outline nf-btn" onClick={() => setInfo("contact")}>{t("nf.contact")}</button>
      </div>
      <FooterInfo topic={info} onClose={() => setInfo(null)} />
    </section>
  );
}
