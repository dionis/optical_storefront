// Dónde se usa: /estuche/:slug — ficha de estuche (variante compacta del PDP).
import { useState, useEffect } from "react";
import { useParams, Link } from "react-router-dom";
import { trackView } from "../admin/analytics.js";
import { track } from "../data/telemetry.js";
import { useCatalog, recommendedCases } from "../data/catalogStore.js";
import CaseCard from "../components/CaseCard.jsx";
import Reviews from "../components/Reviews.jsx";
import { useCart } from "../components/CartContext.jsx";
import { useOfflineRequest } from "../components/OfflineRequestContext.jsx";
import { useFeedback } from "../components/Feedback.jsx";
import { useLang } from "../i18n/LanguageContext.jsx";
import { useReviewSummary } from "../components/ReviewSummaryContext.jsx";
import { formatMoney, listPrice } from "../lib/money.js";

export default function CaseDetail() {
  const { slug } = useParams();
  const { caseBySlug } = useCatalog();
  const item = caseBySlug[slug];
  useEffect(() => { if (item) try { trackView(); } catch {} }, [slug]);
  useEffect(() => { if (item?.slug) track("product_view", { handle: item.slug }); }, [item?.slug]);
  const [active, setActive] = useState(0);
  const [zoom, setZoom] = useState(false);
  const [added, setAdded] = useState(false);
  const { addVariant, toggleFav, isFav, busy } = useCart();
  const offReq = useOfflineRequest(); // T14: solicitud sin conexión
  const { toast } = useFeedback();
  const { t } = useLang();
  // Before the early return: hook order must not change between renders.
  const review = useReviewSummary(slug);

  if (!item) {
    return <div className="section"><p>{t("notfound")} <Link to="/marca/case">{t("notfound.link")}</Link></p></div>;
  }

  const color = item.colors[active];
  const others = recommendedCases(item.sku, 3).filter((c) => c.slug !== item.slug).slice(0, 3);
  const multi = item.colors.length > 1;

  const add = async () => {
    if (!color?.variantId && !offReq.offline) { toast({ tone: "info", message: t("cart.noVariant") }); return; }
    try {
      const r = await offReq.buyOrRequest(
        { kind: "case", slug: item.slug, title: item.name, sku: item.sku, color: color?.name || "", qty: 1,
          shown_price: item.price, variant_id: color?.variantId || null, image: color?.image },
        () => addVariant(color.variantId, 1, { handle: item.slug }));
      if (r === "full") { toast({ tone: "error", message: t("offline.fullToast") }); return; }
      if (r === "request") toast({ tone: "success", message: t("offline.addedToast") });
      setAdded(true);
      setTimeout(() => setAdded(false), 1600);
    } catch { toast({ tone: "error", message: t("cart.addError") }); }
  };

  return (
    <div className="pdp">
      <div className="breadcrumb">
        <Link to="/">{t("pdp.home")}</Link> / <Link to="/marca/case">{t("nav.cases")}</Link> / <span>{item.name}</span>
      </div>

      <div className="pdp-grid">
        <div className="pdp-gallery">
          <div className={`pdp-main ${zoom ? "zoom" : ""}`} onClick={() => setZoom((z) => !z)}>
            <button className={`heart ${isFav(item.slug) ? "on" : ""}`}
                    onClick={(e) => { e.stopPropagation(); toggleFav({ slug: item.slug, name: item.name, price: item.price, image: color.image, brand: item.brand, isCase: true }); }}
                    aria-label={t("a11y.fav")}>{isFav(item.slug) ? "♥" : "♡"}</button>
            {/* Misma reserva que la tarjeta: sello de Estuches si la foto del proveedor no carga. */}
            <img key={color.image} src={color.image} alt={`${item.name} ${color.name}`} className="fade-in"
                 onError={(e) => { const el = e.currentTarget; if (el.dataset.fb) { el.style.opacity = 0.3; return; } el.dataset.fb = "1"; el.src = "/brands/logo-case.png"; el.style.objectFit = "contain"; el.style.padding = "18%"; }} />
          </div>
          {multi && (
            <div className="pdp-thumbs">
              {item.colors.map((c, i) => (
                <button key={c.name} className={`pdp-thumb ${i === active ? "sel" : ""}`} onClick={() => setActive(i)}>
                  <img src={c.image} alt={c.name} onError={(e) => { e.currentTarget.style.opacity = 0.3; }} />
                </button>
              ))}
            </div>
          )}
        </div>

        <div className="pdp-info">
          <div className="pdp-brand">{t("nav.cases")}</div>
          <h1 className="pdp-title">{item.name}</h1>
          {/* Same rule as the frame page: only ratings real customers gave.
              `item.rating`/`item.reviews` are scraper filler. */}
          <div className="pdp-meta">
            {review ? (
              <>
                <span className="stars">★ {review.average.toFixed(1)}</span>
                <span className="muted">· {review.count} {t("pdp.reviews")}</span>
              </>
            ) : (
              <span className="muted">{t("rev.none")}</span>
            )}
          </div>
          <div className="pdp-price">{formatMoney(listPrice(item.price))}</div>
          {offReq.offline && <p className="of-refnote">{t(listPrice(item.price) != null ? "offline.refPriceNote" : "offline.noPriceNote")}</p>}

          {multi && (
            <div className="pdp-color-row">
              <span className="lbl">{t("pdp.color")}: <b>{color.name}</b></span>
              <div className="swatches lg">
                {item.colors.map((c, i) => (
                  <button key={c.name} className={`swatch ${i === active ? "sel" : ""}`} style={{ background: c.hex }}
                          title={c.name} onClick={() => setActive(i)} aria-label={c.name} />
                ))}
              </div>
            </div>
          )}

          <div className="pdp-actions">
            <button className={`btn btn-primary big ${added ? "done" : ""}`} onClick={add}>
              {added ? "✓ " + t("case.added") : listPrice(item.price) != null ? `${t("common.addCart")} · ${formatMoney(item.price)}` : t("common.addCart")}
            </button>
          </div>

          <table className="specs">
            <tbody>
              <tr><td>{t("spec.brand")}</td><td>{t("nav.cases")}</td></tr>
              {item.material && <tr><td>{t("spec.material")}</td><td>{item.material}</td></tr>}
              <tr><td>{t("case.colorsN")}</td><td>{item.colors.length}</td></tr>
            </tbody>
          </table>
        </div>
      </div>

      <Reviews product={item} />

      {others.length > 0 && (
        <section className="section">
          <h2 className="section-title">{t("case.more")}</h2>
          <div className="case-grid three">
            {others.map((c) => <CaseCard key={c.slug} item={c} compact />)}
          </div>
        </section>
      )}
    </div>
  );
}
