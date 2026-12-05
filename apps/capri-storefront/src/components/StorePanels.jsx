// Dónde se usa: paneles laterales de toda la tienda — carrito, favoritos y cuenta (SidePanel reutilizable por props). Se abren desde los iconos del Header; × por línea SIEMPRE disponible (regla: poder quitar del carrito en todo momento).
import { useState } from "react";
import { Link } from "react-router-dom";
import { useCart } from "./CartContext.jsx";
import { useFeedback } from "./Feedback.jsx";
import { useLang } from "../i18n/LanguageContext.jsx";
import { useUser, login, register, logout } from "./userAuth.js";
import { resolveImage } from "../data/imageUrl.js";
import PasswordInput from "./PasswordInput.jsx";
import { useCatalog } from "../data/catalogStore.js";
import { formatMoney, listPrice } from "../lib/money.js";
import { useOfflineRequest } from "./OfflineRequestContext.jsx";
import OfflineRequestPanel from "./OfflineRequestPanel.jsx";

const money = (n) => formatMoney(n);

export function SidePanel({ open, onClose, title, children }) {
  const { t } = useLang();
  return (
    <>
      {open && <div className="panel-backdrop" onClick={onClose} />}
      <aside className={`side-panel ${open ? "open" : ""}`} role="dialog" aria-label={title}>
        <div className="side-panel-head">
          <h3>{title}</h3>
          <button className="side-close" onClick={onClose} aria-label={t("common.close")}>×</button>
        </div>
        <div className="side-panel-body">{children}</div>
      </aside>
    </>
  );
}

export function CartPanel({ open, onClose }) {
  // Server-side Medusa cart: line items, totals and the checkout flow live on the
  // backend. The panel only lists what the cart returns and routes to /checkout
  // (MedusaCheckout) — contact, shipping and payment happen there.
  const { cart, items, removeItem, clearCart, busy, priceChanges, ackPriceChanges } = useCart();
  const { t } = useLang();
  // T14: sin conexión con Medusa el panel muestra la SOLICITUD (sin cobro). Con
  // servidor el carrito de siempre; si quedaron artículos de una solicitud sin
  // enviar, van debajo con su propio título (no se pierden).
  const off = useOfflineRequest();

  if (off.offline || off.confirmation) {
    return (
      <SidePanel open={open} onClose={onClose} title={t("offline.title")}>
        <OfflineRequestPanel />
      </SidePanel>
    );
  }

  return (
    <SidePanel open={open} onClose={onClose} title={t("cart.title")}>
      {items.length === 0 && off.items.length > 0 ? (
        <OfflineRequestPanel pending />
      ) : items.length === 0 ? (
        <p className="panel-empty">{t("cart.empty")}</p>
      ) : (
        <>
          {/* El carrito se re-cotiza solo al cargar. Si un precio cambió respecto
              al que el cliente vio al agregarlo, se avisa aquí — no se le pide
              que decida nada, sólo que se entere antes de pagar. */}
          {priceChanges.length > 0 && (
            <div className="panel-repriced" role="status">
              <b>{t("cart.repriced")}</b>
              <ul>
                {priceChanges.map((r) => (
                  <li key={r.item_id}>{r.title} · <s>{money(r.from)}</s> → <b>{money(r.to)}</b></li>
                ))}
              </ul>
              <button className="panel-repriced-x" onClick={ackPriceChanges}>{t("common.gotIt")}</button>
            </div>
          )}
          <ul className="panel-list">
            {items.map((i) => (
              <li key={i.id} className="panel-item">
                {/* Clic en el espejuelo → su ficha (pedido del dueño). La miniatura
                    pasa por resolveImage: el carrito guarda claves R2 desnudas. */}
                <Link className="panel-item-link" to={i.product_handle ? `/producto/${i.product_handle}` : "#"}
                      onClick={(e) => { if (!i.product_handle) { e.preventDefault(); return; } onClose(); }}>
                  {i.thumbnail && <img className="panel-item-thumb" src={resolveImage(i.thumbnail)} alt="" loading="lazy" decoding="async" referrerPolicy="no-referrer" onError={(e) => { e.currentTarget.style.display = "none"; }} />}
                  <div className="panel-item-info">
                    <b>{i.title}</b>
                    <small>{[i.metadata?.lens_summary, i.quantity > 1 ? `× ${i.quantity}` : null].filter(Boolean).join(" · ")}</small>
                  </div>
                </Link>
                <span className="panel-item-price">{money(i.total ?? i.unit_price)}</span>
                <button className="panel-x" onClick={() => removeItem(i.id)} disabled={busy} aria-label={t("common.remove")}>×</button>
              </li>
            ))}
          </ul>

          <div className="panel-total"><span>{t("cart.total")}</span><b>{money(cart?.total)}</b></div>

          <Link to="/checkout" className="btn btn-primary big" onClick={onClose}>{t("cart.checkout")}</Link>
          <button className="panel-clear" onClick={clearCart}>{t("cart.clear")}</button>
          {/* Mensajes de confianza (pedido del cliente): el carrito también vende. */}
          <div className="panel-trust" role="note">
            <span><img src="/ui/icons3d/navy-shield.png" alt="" aria-hidden="true" onError={(e) => e.currentTarget.remove()} /> {t("trust.secure")}</span>
            <span><img src="/ui/icons3d/navy-truck.png" alt="" aria-hidden="true" onError={(e) => e.currentTarget.remove()} /> {t("trust.ship")}</span>
            <span><img src="/ui/icons3d/navy-card.png" alt="" aria-hidden="true" onError={(e) => e.currentTarget.remove()} /> {t("trust.pay")}</span>
          </div>
          {off.items.length > 0 && <OfflineRequestPanel pending />}
        </>
      )}
    </SidePanel>
  );
}

export function AuthPanel({ open, onClose }) {
  const { t } = useLang();
  const user = useUser();
  const [mode, setMode] = useState("login"); // 'login' | 'register'
  const [email, setEmail] = useState("");
  const [pass, setPass] = useState("");
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);

  const submit = async (e) => {
    e.preventDefault();
    if (busy) return;
    setErr("");
    setBusy(true);
    const [firstName, ...rest] = name.trim().split(/\s+/);
    const r = mode === "login"
      ? await login(email, pass)
      : await register(email, pass, { firstName: firstName || "", lastName: rest.join(" "), phone });
    setBusy(false);
    if (r.ok) { setEmail(""); setPass(""); setName(""); setPhone(""); } else setErr(r.error || "auth.err.generic");
  };

  return (
    <SidePanel open={open} onClose={onClose} title={user ? t("auth.account") : t("auth.title")}>
      {user ? (
        <div className="auth-signed">
          <div className="auth-avatar">{(user.email[0] || "?").toUpperCase()}</div>
          <p className="auth-hi">{t("auth.hi")},<br /><b>{user.email}</b></p>
          <Link to="/cuenta" className="btn btn-primary big" onClick={onClose}>{t("acc.title")}</Link>
          <button className="btn btn-outline big" onClick={() => { logout(); }}>{t("auth.logout")}</button>
        </div>
      ) : (
        <form className="auth-form" onSubmit={submit}>
          <div className="auth-tabs">
            <button type="button" className={mode === "login" ? "on" : ""} onClick={() => setMode("login")}>{t("auth.login")}</button>
            <button type="button" className={mode === "register" ? "on" : ""} onClick={() => setMode("register")}>{t("auth.register")}</button>
          </div>
          {mode === "register" && (
            <label>{t("auth.name")}<input value={name} placeholder={t("auth.namePh")} autoComplete="name" onChange={(e) => setName(e.target.value)} /></label>
          )}
          <label>{t("auth.email")}<input type="email" value={email} placeholder={t("auth.emailPh")} autoComplete="email" onChange={(e) => setEmail(e.target.value)} /></label>
          <label>{t("auth.pass")}<PasswordInput value={pass} placeholder={mode === "register" ? t("auth.passPh") : "••••••••"} autoComplete={mode === "login" ? "current-password" : "new-password"} onChange={(e) => setPass(e.target.value)} /></label>
          {mode === "register" && (
            <label>{t("auth.phone")}<input type="tel" value={phone} placeholder="+1 281 555 0100" autoComplete="tel" onChange={(e) => setPhone(e.target.value)} /></label>
          )}
          {err && <div className="auth-err">{t(err)}</div>}
          <button className="btn btn-primary big" type="submit" disabled={busy}>
            {busy ? "…" : mode === "login" ? t("auth.login") : t("auth.register")}
          </button>
          {/* Recuperación sin contraseña: el enlace mágico de pedidos. */}
          <Link to="/my-orders" className="auth-forgot" onClick={onClose}>{t("auth.forgot")}</Link>
          <p className="auth-note">{t("auth.note")}</p>
        </form>
      )}
    </SidePanel>
  );
}

export function FavPanel({ open, onClose }) {
  const { favorites, toggleFav, addVariant, busy } = useCart();
  const { productBySlug, caseBySlug } = useCatalog();
  const { toast } = useFeedback();
  // El favorito guarda el precio del día en que se marcó; si el catálogo vivo ya
  // lo trae, se enseña el de hoy (el que se cobrará al añadirlo al carrito).
  const priceNow = (f) => { const live = productBySlug[f.slug] || caseBySlug[f.slug]; return listPrice(live ? live.price : f.price); };
  const { t } = useLang();
  const addFav = async (f) => {
    if (!f.variantId) { toast({ tone: "info", message: t("cart.noVariant") }); return; }
    try { await addVariant(f.variantId); toast({ tone: "success", message: t("common.addCart") }); }
    catch { toast({ tone: "error", message: t("cart.addError") }); }
  };
  return (
    <SidePanel open={open} onClose={onClose} title={t("fav.title")}>
      {favorites.length === 0 ? (
        <p className="panel-empty">{t("fav.empty")}</p>
      ) : (
        <ul className="panel-list">
          {favorites.map((f) => (
            <li key={f.slug} className="fav-item">
              <img src={f.image} alt={f.name} onError={(e)=>{e.currentTarget.style.opacity=.25;}} />
              <div className="fav-item-info">
                <Link to={`/producto/${f.slug}`} onClick={onClose}><b>{f.name}</b></Link>
                <small>{f.brand} · {money(priceNow(f))}</small>
                <div className="fav-actions">
                  <button disabled={busy} onClick={() => addFav(f)}>{t("common.addCart")}</button>
                  <button className="link-red" onClick={() => toggleFav(f)}>{t("common.remove")}</button>
                </div>
              </div>
            </li>
          ))}
        </ul>
      )}
    </SidePanel>
  );
}
