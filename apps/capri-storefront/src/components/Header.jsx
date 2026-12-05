// Dónde se usa: TODAS las páginas de la tienda (layout raíz en App). Topbar de anuncio + navegación + buscador + accesos (idioma, cuenta, favoritos, carrito). En móvil colapsa a hamburguesa + barra inferior fija.
import { TENANT } from "../config/tenant.js";
import { Link, NavLink, useNavigate } from "react-router-dom";
import { useState, useEffect } from "react";
import { useCart } from "./CartContext.jsx";
import { useLang } from "../i18n/LanguageContext.jsx";
import { CartPanel, FavPanel, AuthPanel } from "./StorePanels.jsx";
import { useOfflineRequest } from "./OfflineRequestContext.jsx";
import { useUser } from "./userAuth.js";
import { isMuted, toggleMuted } from "../lib/sfx.js";
import { IconUser, IconHeart, IconCart, IconSearch } from "./UiIcons.jsx";

const CART_OPENERS = []; // T14: cabeceras montadas que pueden abrir el panel del carrito

export default function Header() {
  const { count: serverCount, favCount } = useCart();
  // T14: sin conexión con Medusa la insignia cuenta los artículos de la SOLICITUD.
  const off = useOfflineRequest();
  const count = off.offline ? off.count : serverCount;
  const { t, lang, setLang } = useLang();
  const user = useUser();
  const [q, setQ] = useState("");
  const [menu, setMenu] = useState(false);
  const [panel, setPanel] = useState(null); // 'cart' | 'fav' | 'account' | null
  const [sound, setSound] = useState(!isMuted());
  const navigate = useNavigate();

  // La barra inferior (Mis favoritos) pide abrir el panel de favoritos.
  useEffect(() => {
    const open = () => setPanel("fav");
    window.addEventListener("rubi:open-fav", open);
    return () => window.removeEventListener("rubi:open-fav", open);
  }, []);

  // T14: tras añadir a la solicitud (asistente de lentes) se abre el panel del carrito.
  // Las páginas a pantalla completa (asistente de lentes) montan OTRA cabecera dentro
  // de su portal: solo la última montada abre el panel, para no dejar uno abierto detrás.
  useEffect(() => {
    const open = () => setPanel("cart");
    const h = () => { if (CART_OPENERS[CART_OPENERS.length - 1] === open) open(); };
    CART_OPENERS.push(open);
    window.addEventListener("rl:open-cart", h);
    return () => { const i = CART_OPENERS.indexOf(open); if (i >= 0) CART_OPENERS.splice(i, 1); window.removeEventListener("rl:open-cart", h); };
  }, []);

  const submit = (e) => {
    e.preventDefault();
    navigate(`/catalogo?q=${encodeURIComponent(q)}`);
    setMenu(false);
  };

  const goBrands = (e) => {
    e.preventDefault();
    setMenu(false);
    const scrollToBrands = () => {
      const el = document.getElementById("marcas");
      if (el) el.scrollIntoView({ behavior: "smooth", block: "start" });
    };
    if (window.location.pathname === "/") {
      scrollToBrands();
    } else {
      navigate("/");
      setTimeout(scrollToBrands, 400);
    }
  };

  const links = (
    <>
      <NavLink to="/catalogo" onClick={() => setMenu(false)}>{t("nav.glasses")}</NavLink>
      <NavLink to="/catalogo?age=Niños" onClick={() => setMenu(false)}>{t("nav.kids")}</NavLink>
      <NavLink to="/marca/case" onClick={() => setMenu(false)}>{t("nav.cases")}</NavLink>
      <NavLink to="/#marcas" onClick={goBrands}>{t("nav.brands")}</NavLink>
    </>
  );

  return (
    <>
    <header className="header">
      <div className="header-top">{t("top.bar")}</div>
      <div className="header-main">
        <button className="hamburger" aria-label={t("a11y.menu")} onClick={() => setMenu((m) => !m)}>
          <span /><span /><span />
        </button>

        <Link to="/" className="logo" onClick={() => setMenu(false)}>
          <img src={TENANT.logo} alt={TENANT.name} className="logo-img" />
          {/* Versión móvil (sobre la barra azul): icono + texto en blanco. */}
          <span className="logo-mobile" aria-hidden="true">
            <img src={TENANT.logoMark} alt={TENANT.name} className="logo-mobile-img" />
          </span>
        </Link>

        <span className="header-tagline mobile-only">{t("header.tagline")}</span>

        <nav className="nav desktop-only">{links}</nav>

        <form className="search desktop-only" onSubmit={submit}>
          <input type="text" placeholder={t("search.placeholder")} aria-label={t("a11y.search")} value={q} onChange={(e) => setQ(e.target.value)} />
          {q && <button type="button" className="search-clear" onClick={() => setQ("")} aria-label={t("a11y.clear")}>×</button>}
          <button type="submit" aria-label={t("a11y.search")}><IconSearch className="search-ic" /></button>
        </form>

        <div className="header-actions">
          <button className="icon-btn lang-toggle" onClick={() => setLang(lang === "es" ? "en" : "es")}
                  aria-label="Idioma / Language" title={lang === "es" ? "Español — toca para English" : "English — tap for Español"}>
            {/* Banderas 3D bronce de la lámina del dueño (public/ui/); el SVG
                plano queda de respaldo si el PNG no carga. */}
            {lang === "es" ? (
              <><img className="hdr-img hdr-img-flag" src="/ui/hdr-flag-es.png" alt="" aria-hidden="true" onError={(e) => { e.currentTarget.parentElement.classList.add("no-img"); e.currentTarget.remove(); }} /><svg className="flag-ic" viewBox="0 0 3 2" aria-hidden="true"><rect width="3" height="2" fill="#c60b1e"/><rect y="0.5" width="3" height="1" fill="#ffc400"/></svg></>
            ) : (
              <><img className="hdr-img hdr-img-flag" src="/ui/hdr-flag-us.png" alt="" aria-hidden="true" onError={(e) => { e.currentTarget.parentElement.classList.add("no-img"); e.currentTarget.remove(); }} /><svg className="flag-ic" viewBox="0 0 19 10" aria-hidden="true"><rect width="19" height="10" fill="#b22234"/><g fill="#fff"><rect y="0.77" width="19" height="0.77"/><rect y="2.31" width="19" height="0.77"/><rect y="3.85" width="19" height="0.77"/><rect y="5.38" width="19" height="0.77"/><rect y="6.92" width="19" height="0.77"/><rect y="8.46" width="19" height="0.77"/></g><rect width="7.6" height="5.38" fill="#3c3b6e"/></svg></>
            )}
          </button>
          <div className="lang-flags" role="group" aria-label="Language / Idioma">
            <button className={`flag-btn ${lang === "es" ? "on" : ""}`} onClick={() => setLang("es")}
                    title="Español" aria-label="Español" aria-pressed={lang === "es"}>
              <img className="hdr-img hdr-img-flag" src="/ui/hdr-flag-es.png" alt="" aria-hidden="true" onError={(e) => { e.currentTarget.parentElement.classList.add("no-img"); e.currentTarget.remove(); }} />
              <svg viewBox="0 0 3 2" className="flag"><rect width="3" height="2" fill="#c60b1e"/><rect y="0.5" width="3" height="1" fill="#ffc400"/></svg>
            </button>
            <button className={`flag-btn ${lang === "en" ? "on" : ""}`} onClick={() => setLang("en")}
                    title="English" aria-label="English" aria-pressed={lang === "en"}>
              <img className="hdr-img hdr-img-flag" src="/ui/hdr-flag-us.png" alt="" aria-hidden="true" onError={(e) => { e.currentTarget.parentElement.classList.add("no-img"); e.currentTarget.remove(); }} />
              <svg viewBox="0 0 19 10" className="flag">
                <rect width="19" height="10" fill="#b22234"/>
                <g fill="#fff"><rect y="0.77" width="19" height="0.77"/><rect y="2.31" width="19" height="0.77"/><rect y="3.85" width="19" height="0.77"/><rect y="5.38" width="19" height="0.77"/><rect y="6.92" width="19" height="0.77"/><rect y="8.46" width="19" height="0.77"/></g>
                <rect width="7.6" height="5.38" fill="#3c3b6e"/>
              </svg>
            </button>
          </div>
          <button className="icon-btn sound-toggle" title={sound ? t("a11y.soundOff") : t("a11y.soundOn")}
                  aria-label={sound ? t("a11y.soundOff") : t("a11y.soundOn")}
                  onClick={() => { const m = toggleMuted(); setSound(!m); }}>
            {/* Altavoz bronce (lámina): variante con ondas al estar activo y con × al
                estar silenciado; SVG de línea como respaldo. */}
            {sound
              ? <><img className="hdr-img" src="/ui/hdr-sound-on.png" alt="" aria-hidden="true" onError={(e) => { e.currentTarget.parentElement.classList.add("no-img"); e.currentTarget.remove(); }} /><svg className="hdr-ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M4 9v6h4l5 4V5L8 9z"/><path d="M16.5 8.5a5 5 0 0 1 0 7"/></svg></>
              : <><img className="hdr-img" src="/ui/hdr-sound-off.png" alt="" aria-hidden="true" onError={(e) => { e.currentTarget.parentElement.classList.add("no-img"); e.currentTarget.remove(); }} /><svg className="hdr-ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M4 9v6h4l5 4V5L8 9z"/><path d="M22 9.5l-4.5 5M17.5 9.5l4.5 5"/></svg></>}
          </button>
          <button className="icon-btn hdr-search-m mobile-only" aria-label={t("a11y.search")} title={t("a11y.search")}
                  onClick={() => setMenu(true)}>
            <IconSearch className="hdr-ic" />
          </button>
          <button className={`icon-btn acct ${user ? "on" : ""}`} title={user ? user.email : t("auth.login")} aria-label={user ? user.email : t("auth.login")}
                  onClick={() => (user ? navigate("/cuenta") : setPanel("account"))}>
            {user ? <span className="acct-badge">{(user.email[0] || "?").toUpperCase()}</span> : <><img className="hdr-img" src="/ui/hdr-user.png" alt="" aria-hidden="true" onError={(e) => { e.currentTarget.parentElement.classList.add("no-img"); e.currentTarget.remove(); }} /><IconUser className="hdr-ic" /></>}
          </button>
          <button className="icon-btn fav-m" title={t("a11y.fav")} aria-label={t("a11y.fav")} onClick={() => setPanel("fav")}>
            <img className="hdr-img" src="/ui/hdr-heart.png" alt="" aria-hidden="true" onError={(e) => { e.currentTarget.parentElement.classList.add("no-img"); e.currentTarget.remove(); }} /><IconHeart className="hdr-ic" />{favCount > 0 && <span className="badge">{favCount}</span>}
          </button>
          <button className="icon-btn cart" title={t("a11y.cart")} aria-label={`${t("a11y.cart")} (${count})`} onClick={() => setPanel("cart")}>
            <img className="hdr-img" src="/ui/hdr-cart.png" alt="" aria-hidden="true" onError={(e) => { e.currentTarget.parentElement.classList.add("no-img"); e.currentTarget.remove(); }} /><IconCart className="hdr-ic" /><span className="badge cart-badge">{count}</span>
          </button>
        </div>
      </div>

      <div className={`drawer ${menu ? "open" : ""}`}>
        <form className="search mobile-search" onSubmit={submit}>
          <input type="text" placeholder={t("search.placeholder")} aria-label={t("a11y.search")} value={q} onChange={(e) => setQ(e.target.value)} />
          {q && <button type="button" className="search-clear" onClick={() => setQ("")} aria-label={t("a11y.clear")}>×</button>}
          <button type="submit" aria-label={t("a11y.search")}><IconSearch className="search-ic" /></button>
        </form>
        <nav className="drawer-nav">{links}</nav>
      </div>
      {menu && <div className="drawer-backdrop" onClick={() => setMenu(false)} />}

      <CartPanel open={panel === "cart"} onClose={() => setPanel(null)} />
      <FavPanel open={panel === "fav"} onClose={() => setPanel(null)} />
      <AuthPanel open={panel === "account"} onClose={() => setPanel(null)} />
    </header>

    <button className="chat-fab" type="button" disabled aria-disabled="true"
            title={t("chat.soon")} aria-label={t("chat.soon")}>
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"
           strokeLinecap="round" strokeLinejoin="round">
        <path d="M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.38 8.38 0 0 1-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.38 8.38 0 0 1 3.8-.9h.5a8.48 8.48 0 0 1 8 8v.5z" />
      </svg>
    </button>
    </>
  );
}
