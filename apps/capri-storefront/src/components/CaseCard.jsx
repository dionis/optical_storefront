// Dónde se usa: catálogo de ESTUCHES (/catalogo?tab=cases) y recomendados del PDP. Variante simplificada de ProductCard para estuches.
import { useState } from "react";
import { Link } from "react-router-dom";
import { useCart } from "./CartContext.jsx";
import { useOfflineRequest } from "./OfflineRequestContext.jsx";
import { useFeedback } from "./Feedback.jsx";
import { useLang } from "../i18n/LanguageContext.jsx";
import { IconHeart } from "./UiIcons.jsx";
import { formatMoney, listPrice } from "../lib/money.js";

// Tarjeta de ESTUCHE con la MISMA estetica que la card de catalogo (.card), en
// cualquier tamano de ventana. Un estuche no tiene probador, asi que solo lleva
// "Anadir al carrito" (misma accion secundaria de la card de montura).
export default function CaseCard({ item }) {
  const { addVariant, toggleFav, isFav, busy } = useCart();
  const offReq = useOfflineRequest(); // T14: solicitud sin conexión
  const { toast } = useFeedback();
  const { t, lang } = useLang();
  const [active, setActive] = useState(0);
  const [added, setAdded] = useState(false);
  const color = item.colors[active];
  const fav = isFav(item.slug);
  const to = `/estuche/${item.slug}`;
  const kind = item.material || (lang === "en" ? "Case" : "Estuche");

  const add = async (e) => {
    e.preventDefault();
    e.stopPropagation();
    if (!color?.variantId && !offReq.offline) { toast({ tone: "info", message: t("cart.noVariant") }); return; }
    try {
      const r = await offReq.buyOrRequest(
        { kind: "case", slug: item.slug, title: item.name, sku: item.sku, color: color?.name || "", qty: 1,
          shown_price: item.price, variant_id: color?.variantId || null, image: color?.image },
        () => addVariant(color.variantId, 1, { handle: item.slug }));
      if (r === "full") { toast({ tone: "error", message: t("offline.fullToast") }); return; }
      setAdded(true);
      setTimeout(() => setAdded(false), 1400);
      toast({ tone: "success", message: t(r === "request" ? "offline.addedToast" : "common.addCart") });
    } catch { toast({ tone: "error", message: t("cart.addError") }); }
  };

  const pick = (e, i) => { e.preventDefault(); e.stopPropagation(); setActive(i); };

  return (
    <div className="card card-case">
      <div className="card-media">
        <div className="card-actions">
          <button
            className={`card-ic card-ic-fav ${fav ? "on" : ""}`}
            onClick={(e) => { e.preventDefault(); e.stopPropagation(); toggleFav({ slug: item.slug, name: item.name, price: item.price, image: color.image, brand: item.brand, isCase: true, variantId: color?.variantId }); }}
            aria-label={t("a11y.fav")} title={t("a11y.fav")}
          >
            <IconHeart className="card-fav-ic" filled={fav} />
          </button>
        </div>
        <Link to={to} className="card-img-link" aria-label={item.name}>
          {/* Foto del proveedor caída (p. ej. ANGLEFIT devuelve 404 en caprioptics):
              se cambia por el sello de Estuches en vez de dejar el icono de imagen rota. */}
          <img key={color.image} src={color.image} alt={item.name} loading="lazy" className="fade-in"
               onError={(e) => { const el = e.currentTarget; if (el.dataset.fb) { el.style.opacity = 0.25; return; } el.dataset.fb = "1"; el.src = "/brands/logo-case.png"; el.style.objectFit = "contain"; el.style.padding = "18%"; }} />
        </Link>
      </div>

      <div className="card-body">
        <div className="card-row">
          <Link to={to} className="card-name">{item.name}</Link>
        </div>
        <div className="card-sub">{kind}</div>

        <div className="card-meta">
          {item.colors.length > 1 ? (
            <div className="card-colors">
              <span className="card-dots">
                {item.colors.slice(0, 4).map((c, i) => (
                  <button key={c.name} type="button"
                          className={`card-dot ${i === active ? "sel" : ""}`} style={{ background: c.hex }}
                          title={c.name} onMouseEnter={() => setActive(i)} onClick={(e) => pick(e, i)}
                          aria-label={c.name} />
                ))}
              </span>
              <span className="card-colors-n">
                {item.colors.length} {item.colors.length === 1 ? t("card.color") : t("card.colors")}
              </span>
            </div>
          ) : <span />}
          <span className="card-price-wrap">
            <span className="card-price">{formatMoney(listPrice(item.price))}</span>
          </span>
        </div>

        <button
          type="button"
          className={`card-add-cart ${added ? "done" : "btn-glass"}`}
          disabled={busy || (!color.variantId && !offReq.offline)}
          onClick={add}
          aria-label={t("card.addToCart")}
        >
          {/* Mismo botón de cristal claro que las monturas (ETAPA 115). */}
          {added ? (
            <>✓ {t("case.added")}</>
          ) : (
            <span className="btn-glass-fb">
              <img className="ic-raster ic-raster-sm" src="/ui/ic-cart-navy.png" alt="" aria-hidden="true"
                   onError={(e) => e.currentTarget.remove()} />
              {t("card.addToCart")}
            </span>
          )}
        </button>
      </div>
    </div>
  );
}
