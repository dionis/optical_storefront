// Dónde se usa: /producto/:slug (PDP). Galería 360/color, ficha técnica, precio, CTAs (probador + carrito), pestañas de detalles/medidas/opiniones y recomendados.
import { pageTitle } from "../config/tenant.js";
import { useState, useEffect, useRef } from "react";
import { setSeo, productJsonLd } from "../lib/seo.js";
import { createPortal } from "react-dom";
import { useParams, Link, useNavigate, useLocation } from "react-router-dom";
import { trackView } from "../admin/analytics.js";
import { track } from "../data/telemetry.js";
import { useCatalog, recommendedCases, matchProduct } from "../data/catalogStore.js";
import ProductCard from "../components/ProductCard.jsx";
import CaseCard from "../components/CaseCard.jsx";
import Reviews from "../components/Reviews.jsx";
// Probador: el switch elige la interfaz (prod / dev-respaldo / legacy). Ver TryOnSwitch.jsx.
import TryOn from "../components/TryOnSwitch.jsx";
import { openTryOn } from "../data/tryOnState.js";
import { useCart } from "../components/CartContext.jsx";
import { useOfflineRequest } from "../components/OfflineRequestContext.jsx";
import { useFeedback } from "../components/Feedback.jsx";
import { useLang } from "../i18n/LanguageContext.jsx";
import { TRY_ON_ENABLED } from "../config/features.js";
import { frameMatEdu } from "../data/lensEducation.js";
import { IconMontura, IconReceta } from "../components/LensGraphics.jsx";
import { IconMaterial, IconMeasures, IconGender, IconFemale, IconUnisex, IconKids, IconCamera, IconCart, Icon360 } from "../components/UiIcons.jsx";
import { DISCOUNTS_ENABLED } from "../config/features.js";
import GlassesLoader from "../components/GlassesLoader.jsx";
import { useReviewSummary } from "../components/ReviewSummaryContext.jsx";
import { formatMoney, listPrice } from "../lib/money.js";
// Vistas 3D generadas (4 ángulos) por montura. Ver docs/frame-media-generation.md §A.10.
import { GENERATED_VIEWS, handleForSku, videosBySku } from "../data/frameMediaSample.js";
import { useFrameMediaVersion } from "../data/frameMediaLive.js";
import { resolveImage, resolveMedia } from "../data/imageUrl.js";
import { BRAND_BY_SLUG } from "../data/brands.js";
import { measureBBox, getCachedBBox, fitTransform } from "../data/frameFit.js";

const VIEW_ORDER = ["front", "left", "back", "right"];

// A veces la generación IA deja un lado duplicado o faltante (p.ej. sólo
// "left"). Construimos las 4 vistas y, si un lado falta o se repite, usamos su
// par con efecto espejo (scaleX(-1)) para tener izquierda y derecha distintas.
function build360(cv) {
  if (!cv) return {};
  const out = {};
  for (const k of VIEW_ORDER) if (cv[k]) out[k] = { key: cv[k], mirror: false };
  // La IA suele generar el lado derecho mirando en la MISMA dirección que el
  // izquierdo (o directamente falta). Volteamos SIEMPRE la vista derecha con CSS
  // (o, si no existe, usamos el espejo de la izquierda) para que izquierda y
  // derecha miren a lados opuestos. Aplica a miniatura y a imagen ampliada.
  const L = cv.left, R = cv.right;
  if (R) out.right = { key: R, mirror: true };
  else if (L) out.right = { key: L, mirror: true };
  return out;
}

// Las medidas del catalogo a veces vienen como intervalo ("51-53"). Mostramos un
// solo valor: el promedio del intervalo, redondeado.
function oneMeasure(v) {
  if (v == null || v === "") return v;
  const s = String(v).trim();
  const m = s.match(/(\d+(?:\.\d+)?)\s*[-–—aA]\s*(\d+(?:\.\d+)?)/);
  if (m) return String(Math.round((parseFloat(m[1]) + parseFloat(m[2])) / 2));
  return s;
}

// Descripcion de marketing generada por montura (sin exagerar). Se arma con los
// atributos (forma, material, publico) para que cada ficha tenga su texto. Corto
// a proposito: ~2 lineas en web y ~4 en responsive (ademas se recorta por CSS).
function productPitch(product, lang, tvFn) {
  const a = product.attributes || {};
  // Defensa: un atributo que no sea texto (p. ej. material anidado en una lista
  // por un catálogo mal formado) nunca debe tumbar la ficha entera.
  const str = (v) => (typeof v === "string" ? v : "");
  const shape = str(tvFn(a.shape)).toLowerCase();
  const matList = Array.isArray(a.material) ? a.material.flat() : a.material ? [a.material] : [];
  const mat = str(matList.map(tvFn).find((x) => typeof x === "string" && x)).toLowerCase();
  const kids = a.age === "Niños";
  const g = a.gender;
  if (lang === "en") {
    const who = kids ? "Kids' glasses" : g === "Hombres" ? "Men's frames" : g === "Señoras" ? "Women's frames" : "Unisex frames";
    const sp = shape ? `${shape} ` : "";
    const mp = mat ? `in ${mat} ` : "";
    return `${who} ${sp}${mp}— versatile for any occasion, light and comfortable for everyday wear. Use them as your daily glasses and fit them with prescription or sun lenses.`.replace(/\s+/g, " ").trim();
  }
  const who = kids ? "Espejuelos infantiles" : g === "Hombres" ? "Espejuelos para él" : g === "Señoras" ? "Espejuelos para ella" : "Espejuelos unisex";
  const sp = shape ? `en ${shape} ` : "";
  const mp = mat ? `de ${mat} ` : "";
  return `${who} ${sp}${mp}— versátiles para cualquier ocasión, livianos y cómodos para el día a día. Úsalos como lentes diarios y adáptalos con cristales recetados o de sol.`.replace(/\s+/g, " ").trim();
}

export default function ProductDetail() {
  const { slug } = useParams();
  const { products: PRODUCTS, productBySlug, loading } = useCatalog();
  const product = matchProduct(slug, productBySlug, PRODUCTS);
  // Retomar el probador: la franja de "retoma donde lo dejaste" llega con
  // ?tryon=1 y aquí se reabre el estudio sobre este producto (una sola vez).
  const { search: _plSearch } = useLocation();
  const _tryonReopened = useRef(false);
  useEffect(() => {
    if (_tryonReopened.current || !product) return;
    if (new URLSearchParams(_plSearch).get("tryon") === "1") {
      _tryonReopened.current = true;
      openTryOn(product);
    }
  }, [_plSearch, product]);
  const [active, setActive] = useState(0);
  // Re-pinta cuando llega el manifiesto en vivo de medios generados (frameMediaLive.js).
  const mediaVersion = useFrameMediaVersion();
  const [zoom, setZoom] = useState(false);
  const [tab, setTab] = useState("detalles");
  const [matHelp, setMatHelp] = useState(false); // ayuda de calidad del material (al click)
  const [measHelp, setMeasHelp] = useState(null); // ayuda de medida: "eye" | "bridge" | "temple" | null
  // Eje de VISTA (front/left/right/back). Independiente del color (active): solo
  // cambia qué se pinta en el visor central; se reinicia a "frontal" al cambiar de
  // montura o de color.
  const [view, setView] = useState("front");
  useEffect(() => { setView("front"); setMatHelp(false); setMeasHelp(null); }, [slug, active]);
  // Modales (material / medidas): bloquean el scroll de fondo y cierran con ESC.
  useEffect(() => {
    if (!matHelp && !measHelp) return;
    const onKey = (e) => { if (e.key === "Escape") { setMatHelp(false); setMeasHelp(null); } };
    document.addEventListener("keydown", onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => { document.removeEventListener("keydown", onKey); document.body.style.overflow = prev; };
  }, [matHelp, measHelp]);
  // Timers del botón 360 (giro continuo al mantener pulsado).
  const spinTimer = useRef(null);
  const spinHold = useRef(null);
  useEffect(() => () => { clearTimeout(spinHold.current); clearInterval(spinTimer.current); }, []);
  // Auto-recorte del blanco: mide el bbox de cada imagen del color actual y calcula
  // el transform que la ajusta a su recuadro (recorta el máximo de blanco). Se
  // recalcula al cambiar de montura/color y al redimensionar (web ↔ responsive).
  const stackRef = useRef(null);
  const mainRef = useRef(null);
  const [fits, setFits] = useState({});
  useEffect(() => {
    const p = product;
    if (!p) { setFits({}); return; }
    const gv = GENERATED_VIEWS[handleForSku(p.sku)];
    const col = p.colors[active];
    const v360 = build360(gv && col ? gv[col.name] : null);
    const entries = VIEW_ORDER.filter((v) => v360[v]).map((v) => ({ v, src: resolveImage(v360[v].key), mirror: v360[v].mirror }));
    const singleSrc = col ? col.image : null;
    let alive = true;
    const recompute = () => {
      if (!alive) return;
      if (entries.length) {
        const el = stackRef.current; if (!el) return;
        const W = el.clientWidth, H = el.clientHeight, next = {};
        for (const { v, src, mirror } of entries) {
          const bb = getCachedBBox(src);
          const st = bb ? fitTransform(W, H, bb, mirror) : null;
          if (st) next[v] = st;
        }
        setFits(next);
      } else {
        const el = mainRef.current; if (!el) return;
        const bb = getCachedBBox(singleSrc);
        const st = bb ? fitTransform(el.clientWidth, el.clientHeight, bb, false) : null;
        setFits(st ? { single: st } : {});
      }
    };
    const srcs = entries.length ? entries.map((e) => e.src) : [singleSrc];
    Promise.all(srcs.map((s) => measureBBox(s))).then(() => recompute());
    recompute();
    const ro = new ResizeObserver(recompute);
    const target = entries.length ? stackRef.current : mainRef.current;
    if (target) ro.observe(target);
    return () => { alive = false; ro.disconnect(); };
  }, [product, active, mediaVersion]);
  // Precarga de las 4 vistas del color actual → giro fluido sin parpadeo.
  useEffect(() => {
    if (!product) return;
    const cv = GENERATED_VIEWS[handleForSku(product.sku)];
    const c = product.colors[active];
    const set = cv && c ? cv[c.name] : null;
    if (!set) return;
    Object.values(set).forEach((k) => { if (k) { const im = new Image(); im.src = resolveImage(k); } });
  }, [product, active, mediaVersion]);
  // React Router reuses this same component instance across two URLs that match the
  // same route (/producto/:slug -> /producto/:slug), so a plain `useState(false)` for
  // "is the try-on open" would survive a navigation to a DIFFERENT product instead of
  // resetting with it. Closing it from a useEffect keyed on `slug` looked like the fix,
  // but an effect runs AFTER the render that already has the new `product` — for that
  // one render, <TryOn3D> is still mounted with the new product's data and its iframe's
  // `src` changes mid-flight, one render before the effect closes it. Storing which
  // slug the try-on was opened FOR and comparing it to the current slug closes it in
  // the very same render the slug changes in, no effect and no gap. This is what
  // showed up as "DOMException: the document is not fully active" and the whole try-on
  // appearing to restart under a different SKU.
  const [tryOnSlug, setTryOnSlug] = useState(null);
  const tryOn = tryOnSlug === slug;
  const { addVariant, toggleFav, isFav, busy } = useCart();
  // T14: sin conexión con Medusa (o si añadir falla por red/5xx) la compra pasa a SOLICITUD.
  const offReq = useOfflineRequest();
  const { toast } = useFeedback();
  const { t, tv, lang } = useLang();
  const navigate = useNavigate();
  // Hook order matters: this must run before the `if (!product)` early return,
  // or React sees a different hook count between renders and crashes.
  const review = useReviewSummary(slug);
  useEffect(() => { if (product) try { trackView(); } catch {} }, [slug]);
  // F20: ficha vista (medición anónima; una vez por producto cargado).
  useEffect(() => { if (product?.slug) track("product_view", { handle: product.slug }); }, [product?.slug]);


  // Add the frame at its base price via the server cart (no local total).
  const addFrame = async (variantId) => {
    if (!variantId && !offReq.offline) { toast({ tone: "info", message: t("cart.noVariant") }); return; }
    try {
      const r = await offReq.buyOrRequest(
        { kind: "frame", slug: product.slug, title: product.name, sku: product.sku, color: color?.name || "", qty: 1,
          shown_price: product.price, variant_id: variantId || null, image: color?.image },
        () => addVariant(variantId, 1, { handle: product.slug }));
      if (r === "full") toast({ tone: "error", message: t("offline.fullToast") });
      else toast({ tone: "success", message: t(r === "request" ? "offline.addedToast" : "common.addCart") });
    }
    catch { toast({ tone: "error", message: t("cart.addError") }); }
  };

  // SEO de la FICHA (pedido del dueño): título, descripción, canónica, Open
  // Graph y el JSON-LD de Producto (marca, precio, foto) para el posicionamiento.
  //
  // VA ANTES del `return` de abajo a propósito. Estaba después, y en una carga
  // directa de /producto/:slug el primer render ocurre con el catálogo todavía
  // en vuelo: salía por ese return y este efecto NO se ejecutaba; al llegar los
  // datos el siguiente render sí lo ejecutaba, y React aborta con el error #310
  // ("más hooks que en el render anterior") dejando la ficha en blanco. Los
  // hooks tienen que correr SIEMPRE en el mismo orden, así que este vive aquí
  // arriba y se protege solo con el `if (!product) return` de dentro.
  useEffect(() => {
    if (!product) return;
    const a = product.attributes || {};
    const img = product.colors?.[0]?.image || null;
    const bits = [tv(a.shape), (a.material || [])[0] && tv((a.material || [])[0]), a.gender && tv(a.gender)].filter(Boolean);
    const desc = lang === "es"
      ? `Espejuelos ${product.name} de ${product.brand}${bits.length ? " — " + bits.join(", ") : ""}. Pruébatelos online con tu cámara y pídelos con tus lentes de receta. Envío FedEx a todo EE. UU.`
      : `${product.name} eyeglasses by ${product.brand}${bits.length ? " — " + bits.join(", ") : ""}. Try them on online with your camera and order them with prescription lenses. FedEx shipping across the US.`;
    const path = `/producto/${slug}`;
    setSeo({
      title: pageTitle(`${product.name} · ${product.brand}`),
      description: desc,
      path,
      image: img,
      type: "product",
      jsonLd: productJsonLd({
        name: `${product.name} — ${product.brand}`,
        brand: product.brand,
        description: desc,
        image: img,
        path,
        price: listPrice(product.price),
      }),
    });
  }, [product, slug, lang]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!product) {
    // Deep-link / refresh guard: the live catalog (and this slug) only exists once
    // the startup load settles. While it's in flight, show a loader instead of a
    // false "not found"; only reject once loading has finished and the slug is
    // genuinely absent.
    if (loading) {
      return (
        <div className="section">
          <GlassesLoader />
        </div>
      );
    }
    return <div className="section"><p>{t("notfound")} <Link to="/catalogo">{t("notfound.link")}</Link></p></div>;
  }

  const color = product.colors[active];

  // Vistas generadas (4 ángulos) de ESTE color, si existen para este SKU. Los
  // valores son claves R2 → se resuelven con resolveImage(). Si una vista no carga,
  // cae a la imagen actual del color (nunca un recuadro roto). Sin vistas: ficha
  // como hoy.
  const genViews = GENERATED_VIEWS[handleForSku(product.sku)];
  const colorViews = genViews && color ? genViews[color.name] : null;
  const views360 = build360(colorViews);
  const hasViews = Object.keys(views360).length > 0;
  const curView = views360[view];
  const mainSrc = curView ? resolveImage(curView.key) : (color ? color.image : "");
  const mainMirror = !!(curView && curView.mirror);

  // Vídeo comercial de ESTE color, si existe. Sale del MISMO fixture que las vistas,
  // no de la metadata de Medusa: leerlo de Medusa exigiría VITE_USE_MEDUSA=true, y ese
  // flag deja fuera 118 monturas del catálogo (solo admite 9 colecciones), entre ellas
  // 20 de las 21 que hoy tienen medios. El fixture es solo la base del build: el
  // manifiesto en vivo que publica `media stream` se fusiona encima al cargar.
  const genVideos = videosBySku(product.sku);
  const videoKey = genVideos && color ? genVideos[color.name] : null;
  const videoSrc = videoKey ? resolveMedia(videoKey) : null;
  // Un vídeo puede existir sin las 4 vistas, así que el rail se muestra por
  // cualquiera de las dos cosas.
  const showRail = hasViews || !!videoSrc;
  const showingVideo = view === "video" && !!videoSrc;

  const related = PRODUCTS.filter((p) => p.brand_slug === product.brand_slug && p.slug !== product.slug).slice(0, 4);
  const cases = recommendedCases(product.sku, 3);

  // Requisito 6: info comercial del marco al abrirlo.
  //  - número de serie (modelo) = SKU; colección/marca = brand.
  //  - material del marco + explicación de calidad (para qué sirve / para qué no)
  //    con la copia comercial bilingüe de FRAME_MATERIAL_EDU.
  const frameMaterials = product.attributes.material || [];
  // Primer material del marco que tenga copia educativa disponible.
  const eduMaterial = frameMaterials.find((m) => frameMatEdu(m, lang)) || frameMaterials[0];
  const frameEdu = eduMaterial ? frameMatEdu(eduMaterial, lang) : null;

  // Datos clave para la ficha estilo mockup: forma, medidas (ojo-puente-varilla)
  // y género con su icono.
  const shapeLabel = tv(product.attributes.shape);
  // Sello de marca (monograma): iniciales de la marca; el nombre completo sale
  // al pasar el cursor. Los logos de marca son wordmarks externos, así que un
  // monograma es más limpio y fiable como "sello de calidad".
  const brandWords = (product.brand || "").trim().split(/\s+/).filter(Boolean);
  const brandInitials = (brandWords.length >= 2 ? (brandWords[0][0] + brandWords[1][0]) : (brandWords[0] || "").slice(0, 1)).toUpperCase();
  // Sello de calidad = logo REAL de la marca (el mismo del catálogo/sección Marcas).
  // Si no hay logo para esta marca, cae al monograma de iniciales.
  const brandInfo = BRAND_BY_SLUG[product.brand_slug];
  const brandLogo = brandInfo ? (brandInfo.logoWide || brandInfo.logo) : null; // sello plano de la lámina de marca
  // Medida a mostrar: el valor exacto en mm si el catálogo lo trae (`eye`/
  // `bridge`/`temple`, los mismos que usa el flujo de receta) y, si no, el punto
  // medio del intervalo del filtro ("51-53" → 52). Antes solo se miraba el
  // intervalo: con el catálogo de Medusa la ficha quedaba sin medidas mientras
  // /recetas mostraba «51 - 18 - 145».
  const mmOf = (bucket, exact) => {
    if (typeof exact === "number" && exact > 0) return String(exact);
    const b = oneMeasure(bucket);
    return b != null && b !== "" ? b : "";
  };
  const eyeMm = mmOf(product.attributes.eye_size, product.attributes.eye);
  const bridgeMm = mmOf(product.attributes.bridge_size, product.attributes.bridge);
  const templeMm = mmOf(product.attributes.temple_length, product.attributes.temple);
  const measures = [eyeMm, bridgeMm, templeMm].filter((x) => x !== "").join(" - ");
  // Medidas con diagrama de referencia + ayuda (que significa / como se mide).
  const MEAS = {
    eye: { img: "/measure-eye.png", label: t("spec.eye"), val: eyeMm, help: t("meas.eye.help") },
    bridge: { img: "/measure-bridge.png", label: t("spec.bridge"), val: bridgeMm, help: t("meas.bridge.help") },
    temple: { img: "/measure-temple.png", label: t("spec.temple"), val: templeMm, help: t("meas.temple.help") },
  };
  const MEAS_ORDER = ["eye", "bridge", "temple"];
  const genderVal = product.attributes.gender;
  const isKidsFrame = product.attributes.age === "Niños";
  const GenderIcon = isKidsFrame ? IconKids
    : genderVal === "Hombres" ? IconGender
    : genderVal === "Señoras" ? IconFemale
    : genderVal === "Unisexo" ? IconUnisex
    : IconGender;
  const genderLabel = isKidsFrame ? t("g.kids")
    : genderVal === "Hombres" ? t("g.male")
    : genderVal === "Señoras" ? t("g.female")
    : genderVal === "Unisexo" ? t("g.unisex")
    : (genderVal ? tv(genderVal) : "");

  // Botón 360: clic = avanza una vista; mantener pulsado = giro continuo. El
  // orden de VIEW_ORDER (front → left → back → right) da sensación de giro.
  const spin360 = (dir = 1) => {
    const avail = VIEW_ORDER.filter((v) => views360[v]);
    if (!avail.length) return;
    setView((prev) => {
      const i = avail.indexOf(prev);
      return avail[((i < 0 ? 0 : i) + dir + avail.length) % avail.length];
    });
  };
  const start360 = (e) => {
    e.preventDefault();
    e.stopPropagation();
    try { e.currentTarget.setPointerCapture(e.pointerId); } catch {}
    spin360(1);
    clearTimeout(spinHold.current);
    clearInterval(spinTimer.current);
    spinHold.current = setTimeout(() => {
      spinTimer.current = setInterval(() => spin360(1), 190);
    }, 320);
  };
  const stop360 = () => { clearTimeout(spinHold.current); clearInterval(spinTimer.current); spinTimer.current = null; };

  return (
    <div className="pdp">
      <div className="breadcrumb">
        <button type="button" className="bc-back" onClick={() => navigate(-1)}>← {t("pdp.back")}</button> / <Link to="/catalogo">{t("pdp.frames")}</Link> / <span>{product.name}</span>
      </div>

      <div className="pdp-grid">
        <div className="pdp-gallery">
          <div className={`pdp-stage ${showRail ? "has-views" : ""}`}>
            {showRail && (
              <div className="pdp-views" role="tablist" aria-label={t("pdp.views")}>
                {hasViews && VIEW_ORDER.map((vw) => views360[vw] ? (
                  <button key={vw} type="button" role="tab" aria-selected={view === vw}
                          className={`pdp-view ${view === vw ? "sel" : ""}`}
                          onClick={() => setView(vw)} title={t(`pdp.view.${vw}`)}>
                    <img src={resolveImage(views360[vw].key)} alt={t(`pdp.view.${vw}`)} loading="lazy"
                         className={views360[vw].mirror ? "mirror" : ""}
                         onError={(e) => { if (color && e.currentTarget.src !== color.image) e.currentTarget.src = color.image; }} />
                  </button>
                ) : null)}
                {/* Un elemento más del rail, no una fila aparte: el vídeo es otra
                    vista de la misma montura. Sin póster generado, la miniatura es la
                    foto del color con un ▶ encima. */}
                {videoSrc && (
                  <button type="button" role="tab" aria-selected={view === "video"}
                          className={`pdp-view pdp-view-video ${view === "video" ? "sel" : ""}`}
                          onClick={() => setView("video")} title={t("pdp.view.video")}>
                    <img src={color.image} alt={t("pdp.view.video")} loading="lazy" />
                    <span className="pdp-view-play" aria-hidden>▶</span>
                  </button>
                )}
              </div>
            )}
            <div ref={mainRef} className={`pdp-main zlx-float ${zoom ? "zoom" : ""}`} onClick={() => setZoom((z) => !z)}>
              {!showingVideo && (<>
              <button className={`heart ${isFav(product.slug) ? "on" : ""}`}
                      onClick={(e) => { e.stopPropagation(); toggleFav({ slug: product.slug, name: product.name, price: product.price, image: color.image, brand: product.brand, variantId: (product.colors[0] || {}).variantId }); }}
                      aria-label={t("a11y.fav")}>{isFav(product.slug) ? "♥" : "♡"}</button>
              {/* Identidad arriba a la derecha: sello de marca (hover → nombre) + modelo/color. */}
              <div className="pdp-idtag" onClick={(e) => e.stopPropagation()}>
                <span className={`pdp-brandseal ${brandLogo ? "has-logo" : ""}`} tabIndex={0} role="img" aria-label={product.brand} title={product.brand}>
                  {brandLogo && (
                    <img className="pdp-brandseal-img" src={brandLogo} alt={product.brand} loading="lazy"
                         onError={(e) => { const s = e.currentTarget.closest(".pdp-brandseal"); if (s) s.classList.remove("has-logo"); e.currentTarget.style.display = "none"; }} />
                  )}
                  <span className="pdp-brandseal-mono">{brandInitials}</span>
                  <span className="pdp-brandseal-tip">{product.brand}</span>
                </span>
                <h1 className="pdp-idtag-model">{product.name}{color ? ` · ${color.name}` : ""}</h1>
              </div>
              </>)}
              {showingVideo ? (
                <video
                  key={videoSrc}
                  className="fade-in pdp-video"
                  src={videoSrc}
                  /* Todavía no se generan pósters: la foto del color hace de cartel. */
                  poster={color.image}
                  controls
                  playsInline
                  /* "metadata", no "none". Veo devuelve el MP4 con el índice `moov` al
                     FINAL (sin faststart), y con preload="none" Firefox no va a buscarlo:
                     el vídeo simplemente no arranca. Chrome sí lo pide por rango y disimula
                     el problema — de ahí el clásico "en Chrome va y en Firefox no".
                     Con "metadata" el navegador trae solo el índice (decenas de KB), no el
                     clip entero, así que sigue sin descargarse el megabyte hasta que alguien
                     pulsa play. El arreglo de fondo es remuxar con `-movflags +faststart`. */
                  preload="metadata"
                  /* El visor hace zoom al hacer clic; sin frenar la propagación,
                     pulsar "play" dispararía el zoom en vez de reproducir. */
                  onClick={(e) => e.stopPropagation()}
                />
              ) : hasViews ? (
                /* Las 4 vistas pre-renderizadas y apiladas; sólo cambia la opacidad
                   → giro continuo sin parpadeo al cambiar de foto. */
                <div className="pdp-360stack" ref={stackRef}>
                  {VIEW_ORDER.filter((v) => views360[v]).map((v) => (
                    <div key={v} className={`pdp-360fit ${view === v ? "on" : ""}`} style={fits[v] || undefined}>
                      <img src={resolveImage(views360[v].key)} draggable="false"
                           alt={`${product.name} ${color.name} · ${t(`pdp.view.${v}`)}`}
                           className={`pdp-360frame ${views360[v].mirror ? "mirror" : ""} ${view === v ? "on" : ""}`}
                           onError={(e) => { if (color && e.currentTarget.src !== color.image) e.currentTarget.src = color.image; }} />
                    </div>
                  ))}
                </div>
              ) : (
                /* `fetchpriority` en minúsculas: React 18 no conoce `fetchPriority` (aviso en consola). */
                <img src={mainSrc} alt={`${product.name} ${color.name} · ${t(`pdp.view.${view}`)}`} className={mainMirror ? "mirror" : ""}
                     fetchpriority="high" decoding="async"
                     style={fits.single ? { transform: (mainMirror ? "scaleX(-1) " : "") + fits.single.transform, transformOrigin: fits.single.transformOrigin } : undefined}
                     onError={(e) => { if (color && e.currentTarget.src !== color.image) e.currentTarget.src = color.image; else e.currentTarget.style.opacity = 0.3; }} />
              )}
              {hasViews && !showingVideo && (
                <button type="button" className="pdp-360" aria-label="360°" title="360°"
                        onPointerDown={start360} onPointerUp={stop360}
                        onPointerLeave={stop360} onPointerCancel={stop360}
                        onClick={(e) => e.stopPropagation()}>
                  {/* Mismo icono 360° 3D de la lámina en toda la app (card, PDP, receta). */}
                  <img src="/ui/icons3d/navy-360.png" alt="360°"
                       onError={(e) => { e.currentTarget.src = "/icon-360.png"; }} />
                </button>
              )}
              {/* Selector de color (solo circulos) centrado, en la linea del boton 360.
                  Sin texto: el color ya sale en el titulo (DC 50 · Grey). */}
              {!showingVideo && product.colors.length > 1 && (
                <div className="pdp-swatches" onClick={(e) => e.stopPropagation()}>
                  {product.colors.map((c, i) => (
                    <button key={c.name} type="button" className={`pdp-swatch ${i === active ? "sel" : ""}`}
                            style={{ background: c.hex }} onClick={(e) => { e.stopPropagation(); setActive(i); }}
                            aria-label={c.name} title={c.name} />
                  ))}
                </div>
              )}
              {/* Estrellas abajo-izquierda (misma linea que colores y 360). Vacias y
                  semi-transparentes si no hay reseñas; se llenan segun el promedio. */}
              {!showingVideo && (
                <div className="pdp-stars" onClick={(e) => e.stopPropagation()}
                     aria-label={review ? `${review.average.toFixed(1)} / 5 (${review.count})` : t("rev.none")}
                     title={review ? `${review.average.toFixed(1)} / 5 · ${review.count}` : t("rev.none")}>
                  <span className="pdp-stars-base">★★★★★</span>
                  <span className="pdp-stars-fill" style={{ width: `${((review ? review.average : 0) / 5) * 100}%` }}>★★★★★</span>
                </div>
              )}
              {TRY_ON_ENABLED && (
                <button className="pdp-ar" onClick={(e) => { e.stopPropagation(); setTryOnSlug(slug); }}>◈ {t("card.ar")}</button>
              )}
            </div>
          </div>

          <div className="pdp-thumbs">
            {product.colors.map((c, i) => (
              <button key={c.name} className={`pdp-thumb ${i === active ? "sel" : ""}`} onClick={() => setActive(i)}>
                <img src={c.image} alt={c.name} onError={(e)=>{e.currentTarget.style.opacity=0.3;}} />
              </button>
            ))}
          </div>
        </div>

        <div className="pdp-info">
          {/* Datos clave con iconos: material · medidas · género. */}
          <div className="pdp-facts">
            {frameMaterials.length > 0 && (
              <div className={`pdp-fact ${frameEdu ? "pdp-fact-click" : ""} ${matHelp ? "on" : ""}`}
                   role={frameEdu ? "button" : undefined} tabIndex={frameEdu ? 0 : undefined}
                   aria-expanded={frameEdu ? matHelp : undefined}
                   onClick={() => { if (frameEdu) setMatHelp((v) => !v); }}
                   onKeyDown={(e) => { if (frameEdu && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); setMatHelp((v) => !v); } }}>
                <span className="i3d-wrap"><img className="i3d i3d-fact" src="/ui/icons3d/navy-layers.png" alt=""
                      onError={(e) => { e.currentTarget.parentElement.classList.add("no-i3d"); e.currentTarget.remove(); }} /><IconMaterial className="pdp-fact-ic" /></span>
                <div className="pdp-fact-tx"><span className="pdp-fact-k">{t("spec.material")}</span><b>{frameMaterials.map(tv).join(" · ")}</b></div>
                {frameEdu && <span className="pdp-fact-help" aria-hidden="true">ⓘ</span>}
              </div>
            )}
            {measures && (
              <div className="pdp-fact">
                <span className="i3d-wrap"><img className="i3d i3d-fact" src="/ui/icons3d/navy-eyewidth.png" alt=""
                      onError={(e) => { e.currentTarget.parentElement.classList.add("no-i3d"); e.currentTarget.remove(); }} /><IconMeasures className="pdp-fact-ic" /></span>
                <div className="pdp-fact-tx"><span className="pdp-fact-k">{t("pdp.metaMeasures")}</span><b>{measures}</b></div>
              </div>
            )}
            {genderLabel && (
              <div className="pdp-fact">
                <span className="i3d-wrap">{(() => {
                  const a = product.attributes || {};
                  const k = a.age === "Niños" ? "navy-kid" : a.gender === "Hombres" ? "navy2-man" : a.gender === "Señoras" ? "navy2-woman" : null;
                  return k ? <img className="i3d i3d-fact" src={`/ui/icons3d/${k}.png`} alt=""
                                  onError={(e) => { e.currentTarget.parentElement.classList.add("no-i3d"); e.currentTarget.remove(); }} /> : null;
                })()}<GenderIcon className="pdp-fact-ic" /></span>
                <div className="pdp-fact-tx"><span className="pdp-fact-k">{t("spec.gender")}</span><b>{genderLabel}</b></div>
              </div>
            )}
          </div>

          {/* Ayuda de calidad del material: ventana emergente (modal) al frente. */}
          {matHelp && frameEdu && createPortal(
            <div className="pdp-matmodal" role="dialog" aria-modal="true" onClick={() => setMatHelp(false)}>
              <div className="pdp-matmodal-card" onClick={(e) => e.stopPropagation()}>
                <button type="button" className="pdp-matmodal-x" onClick={() => setMatHelp(false)} aria-label={lang === "en" ? "Close" : "Cerrar"}>×</button>
                <div className="frame-quality">
                  <div className="frame-quality-head">
                    <IconMontura className="frame-quality-ic" size={20} aria-hidden="true" />
                    <b>{t("frame.qualityTitle")}: {tv(eduMaterial)}</b>
                  </div>
                  {frameEdu.quality && <p className="frame-quality-lead">{frameEdu.quality}</p>}
                  <ul className="frame-quality-list">
                    <li className="good"><span aria-hidden>✓</span> <span><b>{t("frame.goodFor")}:</b> {frameEdu.good}</span></li>
                    <li className="bad"><span aria-hidden>✕</span> <span><b>{t("frame.badFor")}:</b> {frameEdu.bad}</span></li>
                  </ul>
                </div>
              </div>
            </div>,
            document.body
          )}

          {/* Ayuda de medida: ventana emergente con el diagrama y como se mide. */}
          {measHelp && MEAS[measHelp] && createPortal(
            <div className="pdp-matmodal" role="dialog" aria-modal="true" onClick={() => setMeasHelp(null)}>
              <div className="pdp-matmodal-card pdp-measmodal-card" onClick={(e) => e.stopPropagation()}>
                <button type="button" className="pdp-matmodal-x" onClick={() => setMeasHelp(null)} aria-label={lang === "en" ? "Close" : "Cerrar"}>×</button>
                <img className="pdp-measmodal-img" src={MEAS[measHelp].img} alt={MEAS[measHelp].label} />
                <h3 className="pdp-measmodal-title">{MEAS[measHelp].label}</h3>
                <p className="pdp-measmodal-desc">{MEAS[measHelp].help}</p>
              </div>
            </div>,
            document.body
          )}

          {/* PRECIO — la ficha no lo mostraba en ninguna parte (auditoría 2.10):
              el cliente llegaba a las acciones sin saber cuánto cuesta. Mismo
              criterio que las tarjetas: tachado SOLO con originalPrice real. */}
          <div className="pdp-price-row">
            {DISCOUNTS_ENABLED && typeof product.originalPrice === "number" && product.originalPrice > product.price && (
              <span className="pdp-price-old">{formatMoney(product.originalPrice)}</span>
            )}
            <span className={`pdp-price ${DISCOUNTS_ENABLED && typeof product.originalPrice === "number" && product.originalPrice > product.price ? "sale" : ""}`}>
              {formatMoney(listPrice(product.price))}
            </span>
            <span className="pdp-price-note">{t("pdp.priceNote")}</span>
          </div>
          {offReq.offline && <p className="of-refnote">{t(listPrice(product.price) != null ? "offline.refPriceNote" : "offline.noPriceNote")}</p>}

          {/* Acciones: probar con cámara + añadir la montura al carrito (directo,
              como en las tarjetas). El flujo de lentes graduados sigue a un clic. */}
          <div className="pdp-actions2">
            {TRY_ON_ENABLED && (
              <button type="button" className="btn btn-primary big pdp-cta btn-glass" onClick={() => setTryOnSlug(slug)}
                      aria-label={t("tryon.cta")} title={t("tryon.cta")}>
                {/* Cristal 9-slice (ETAPA 115): barra vacía de la lámina como
                    fondo sin deformar; contenido vivo es/en encima. */}
                <span className="btn-glass-fb">
                  <img className="ic-raster" src="/ui/ic-camera-gold.png" alt="" aria-hidden="true"
                       onError={(e) => e.currentTarget.remove()} />
                  {t("tryon.cta")}
                </span>
              </button>
            )}
            {/* Receta directa, al mismo nivel que el probador: probárselos es
                opcional. Antes era un enlace de texto bajo el carrito y parecía que
                había que pasar por la cámara para poder poner la receta. */}
            <button type="button" className="btn btn-primary big pdp-cta btn-glass pdp-rxflow"
                    aria-label={t("card.lensFlow")} title={t("card.lensFlow")}
                    onClick={() => navigate(`/recetas/${product.slug}?color=${active}`)}>
              <span className="btn-glass-fb">
                <IconReceta className="pdp-rxflow-ic" aria-hidden="true" />
                {t("card.lensFlow")}
              </span>
            </button>
            <button type="button" className="btn btn-outline big pdp-cta btn-glass"
                    disabled={!color?.variantId && !offReq.offline}
                    aria-label={t("card.addToCart")} title={t("card.addToCart")}
                    onClick={() => addFrame(color?.variantId)}>
              <span className="btn-glass-fb">
                <img className="ic-raster ic-raster-sm" src="/ui/ic-cart-navy.png" alt="" aria-hidden="true"
                     onError={(e) => e.currentTarget.remove()} />
                {t("card.addToCart")}
              </span>
            </button>
          </div>
        </div>
      </div>

      {/* Pestañas: Detalles del producto · Medidas · Opiniones. */}
      <div className="pdp-tabs" role="tablist" aria-label={product.name}>
        <button type="button" role="tab" aria-selected={tab === "detalles"} className={`pdp-tab ${tab === "detalles" ? "on" : ""}`} onClick={() => setTab("detalles")}>{t("pdp.tab.details")}</button>
        <button type="button" role="tab" aria-selected={tab === "medidas"} className={`pdp-tab ${tab === "medidas" ? "on" : ""}`} onClick={() => setTab("medidas")}>{t("pdp.tab.measures")}</button>
        <button type="button" role="tab" aria-selected={tab === "opiniones"} className={`pdp-tab ${tab === "opiniones" ? "on" : ""}`} onClick={() => setTab("opiniones")}>{t("pdp.tab.reviews")} ({review ? review.count : 0})</button>
      </div>

      <div className="pdp-tabpanel">
        {tab === "detalles" && (
          <div className="pdp-details">
            {/* Descripción de marketing (2 lineas web / 4 responsive por CSS). */}
            <p className="pdp-pitch">{productPitch(product, lang, tv)}</p>
          </div>
        )}

        {tab === "medidas" && (
          <div className="pdp-measures">
            {MEAS_ORDER.map((k) => (
              <div key={k} className="pdp-measure">
                <button type="button" className="pdp-measure-help"
                        onClick={() => setMeasHelp(k)}
                        aria-label={`${MEAS[k].label} — ${t("meas.howto")}`}>ⓘ</button>
                <img className="pdp-measure-img" src={MEAS[k].img} alt={MEAS[k].label} loading="lazy" />
                <span className="pdp-measure-k">{MEAS[k].label}</span>
                {/* Sin dato del proveedor se muestra «—», no « mm» vacío. */}
                <b className="pdp-measure-v">{MEAS[k].val ? `${MEAS[k].val} mm` : "—"}</b>
              </div>
            ))}
          </div>
        )}

        {tab === "opiniones" && (
          <Reviews product={product} />
        )}
      </div>

      {/* Cross-sell: recommended cases */}
      <section className="section case-cross">
        <div className="case-cross-head">
          <h2 className="section-title case-cross-title">{t("case.recommendSub")}</h2>
        </div>
        <div className="case-grid three case-cross-cases">
          {cases.map((c) => <CaseCard key={c.slug} item={c} />)}
        </div>
      </section>

      {related.length > 0 && (
        <section className="section">
          <h2 className="section-title case-cross-title">{t("pdp.moreOf")} {product.brand}</h2>
          <div className="product-grid">
            {related.map((p) => <ProductCard key={p.slug} product={p} />)}
          </div>
        </section>
      )}

      {TRY_ON_ENABLED && tryOn && (
        <TryOn product={product} colorIdx={active} onClose={() => setTryOnSlug(null)}
               onAddPrescription={(payload) => {
                 // "Añadir receta" desde el probador de la ficha: lleva al flujo de
                 // receta (/recetas/:slug) y abre el lector de receta (OCR) con las
                 // medidas del probador ya pre-rellenadas.
                 setTryOnSlug(null);
                 // IMPORTANTE: el state de navegación viaja por history.pushState, que
                 // con imágenes REALES a tamaño completo (varios MB, o valores no
                 // serializables) podía fallar y dejar "Añadida a tu receta" SIN abrir
                 // la ventana. Enviamos SOLO datos ligeros y serializables (números +
                 // para quién); la imagen generada ya quedó guardada por producto en
                 // localStorage y LensProcess la recupera de ahí para adjuntarla.
                 const p = payload || {};
                 const light = {
                   productSku: p.productSku, colorName: p.colorName, colorIndex: p.colorIndex,
                   forWhom: p.forWhom, otherName: p.otherName,
                   pd: p.pd, pdRight: p.pdRight, pdLeft: p.pdLeft,
                   corridor: p.corridor, segHeight: p.segHeight,
                   bifocal: p.bifocal, suitable: p.suitable,
                 };
                 navigate(`/recetas/${product.slug}?color=${p.colorIndex ?? active}`, { state: { openRxOcr: true, tryOnMeasurement: light } });
               }}
               onBuyFrameOnly={(p) => {
                 setTryOnSlug(null);
                 navigate(`/recetas/${product.slug}`, { state: { buyFrameOnly: true, colorIndex: p?.colorIndex } });
               }} />
      )}
    </div>
  );
}
