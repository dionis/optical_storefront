// Dónde se usa: /catalogo (y /catalogo?tab=cases). Grid con filtros laterales, orden, scroll incremental y banner de campaña.
import { pageTitle } from "../config/tenant.js";
import { useMemo, useState, useEffect, useRef } from "react";
import { DISCOUNTS_ENABLED } from "../config/features.js";
import { useParams, useSearchParams, useLocation } from "react-router-dom";
import { useCatalog } from "../data/catalogStore.js";
import { useShowcaseOrder } from "../data/useShowcase.js";
import { BRAND_BY_SLUG } from "../data/brands.js";
import { FILTER_GROUPS, productMatches, BRAND_FILTER_KEY } from "../data/filters.js";
import { brandHeroImage, brandInfo } from "../data/brandMedia.js";
import ProductCard from "../components/ProductCard.jsx";
import CaseCard from "../components/CaseCard.jsx";
import { IconFilter, IconSort, IconGrid, IconList, IconCheck } from "../components/UiIcons.jsx";
import { useLang } from "../i18n/LanguageContext.jsx";
import { setSeo } from "../lib/seo.js";
import { fetchReviewSummaries } from "../data/reviews.js";
import { track } from "../data/telemetry.js";

export default function Catalog() {
  const { slug } = useParams();
  const [params] = useSearchParams();
  const { t, tv, lang } = useLang();
  useEffect(() => {
    setSeo({
      title: pageTitle(lang === "es" ? "Catálogo de espejuelos" : "Eyeglasses catalog"),
      description: lang === "es"
        ? "Más de 500 monturas de Di Caprio, Flexure, Millennial, Peachtree, Four You y Trendy. Filtra por forma, material, sexo y estilo; pruébatelas online con tu cámara."
        : "500+ frames from Di Caprio, Flexure, Millennial, Peachtree, Four You and Trendy. Filter by shape, material, gender and style; try them on online with your camera.",
      path: "/catalogo",
    });
  }, [lang]);
  const { products: PRODUCTS, cases: CASES, loading } = useCatalog();
  const showcased = useShowcaseOrder(PRODUCTS);
  // `/estuches` (ruta propia, está en el sitemap) es el listado de estuches:
  // equivale a `/marca/case`. Sin esto mostraba TODAS las monturas.
  const { pathname } = useLocation();
  const brand = slug ? BRAND_BY_SLUG[slug] : pathname === "/estuches" ? BRAND_BY_SLUG.case : null;
  const q = (params.get("q") || "").toLowerCase().trim();
  const ageParam = params.get("age");
  const shapeParam = params.get("shape");
  const genderParam = params.get("gender");
  const marcaParam = params.get("marca");
  const ofertaParam = params.get("oferta");

  const [selected, setSelected] = useState({});
  const [sort, setSort] = useState("relevance");
  const [showFilters, setShowFilters] = useState(false);
  const [view, setView] = useState("grid"); // 'grid' | 'list'
  const [sortOpen, setSortOpen] = useState(false);
  // All filter groups start CLOSED on load.
  const [openGroups, setOpenGroups] = useState(() =>
    Object.fromEntries(FILTER_GROUPS.map((g) => [g.key, false]))
  );

  useEffect(() => {
    const sel = {};
    const opens = {};
    if (ageParam) { sel.age = [ageParam]; opens.age = true; }
    if (shapeParam) { sel.shape = [shapeParam]; opens.shape = true; }
    if (genderParam) { sel.gender = [genderParam]; opens.gender = true; }
    if (marcaParam) { sel[BRAND_FILTER_KEY] = [marcaParam]; opens[BRAND_FILTER_KEY] = true; }
    setSelected(sel);
    if (Object.keys(opens).length) setOpenGroups((prev) => ({ ...prev, ...opens }));
  }, [slug, ageParam, shapeParam, genderParam, marcaParam]);

  // Applying a filter, sort or search jumps back to the top of the listing.
  useEffect(() => { window.scrollTo({ top: 0, left: 0, behavior: "auto" }); }, [selected, sort, q, slug]);

  // Ratings for "sort by rating". Only fetched when that sort is chosen: the
  // cards fetch their own summaries lazily as they render, but ORDERING the
  // list needs every frame's rating up front, not just the visible ones.
  const [ratings, setRatings] = useState({});
  useEffect(() => {
    if (sort !== "rating") return;
    let cancelled = false;
    fetchReviewSummaries(PRODUCTS.map((p) => p.slug))
      .then((found) => { if (!cancelled) setRatings(found); })
      .catch(() => { /* leave the list in its current order */ });
    return () => { cancelled = true; };
  }, [sort, PRODUCTS]);

  // Grupo de filtro MARCA, derivado del catálogo cargado (no de la lista curada
  // de brands.js): el catálogo real trae marcas que no están allí — Simplylite,
  // con 29 monturas — y, al revés, marcas curadas sin un solo producto (ProRx).
  // Con una lista fija las primeras no se podrían filtrar y las segundas
  // ofrecerían una casilla que no devuelve nada.
  const brandGroup = useMemo(() => ({
    key: BRAND_FILTER_KEY,
    titleKey: "filters.brand",
    field: "brand",
    options: [...new Set(PRODUCTS.map((p) => p.brand).filter(Boolean))]
      .sort((a, b) => a.localeCompare(b, undefined, { sensitivity: "base" })),
  }), [PRODUCTS]);

  // En una página de marca (/marca/:slug) el listado YA está acotado a esa
  // marca, así que el grupo sobraría (y confundiría).
  const groups = useMemo(
    () => (brand || !brandGroup.options.length ? FILTER_GROUPS : [brandGroup, ...FILTER_GROUPS]),
    [brand, brandGroup]
  );

  const toggle = (key, opt) => {
    setSelected((prev) => {
      const cur = prev[key] || [];
      const next = cur.includes(opt) ? cur.filter((x) => x !== opt) : [...cur, opt];
      return { ...prev, [key]: next };
    });
  };

  const results = useMemo(() => {
    // «Relevancia» = el orden de la vitrina del dueño (data/showcase.js). En la
    // página de UNA marca se queda el orden del catálogo: la vitrina ordena
    // marcas entre sí, no los modelos de una marca.
    const base = brand ? PRODUCTS : showcased;
    let list = base.filter((p) => {
      if (brand && p.brand_slug !== brand.slug) return false;
      if (q && !(`${p.name} ${p.brand}`.toLowerCase().includes(q))) return false;
      if (!productMatches(p, selected)) return false;
      // Con los descuentos apagados el filtro "ofertas" no excluye nada (si no, quedaría vacío).
      if (DISCOUNTS_ENABLED && ofertaParam && !(typeof p.originalPrice === "number" && p.originalPrice > p.price)) return false;
      return true;
    });
    // Sin precio (modo sin conexión y sin instantánea: price null) → al final en
    // ambos sentidos; antes null contaba como 0 y encabezaba «menor precio».
    const hasP = (p) => typeof p.price === "number" && p.price > 0;
    const byPrice = (dir) => (a, b) => (hasP(a) ? (hasP(b) ? dir * (a.price - b.price) : -1) : (hasP(b) ? 1 : 0));
    if (sort === "price-asc") list = [...list].sort(byPrice(1));
    if (sort === "price-desc") list = [...list].sort(byPrice(-1));
    if (sort === "brand") list = [...list].sort((a, b) =>
      (a.brand || "").localeCompare(b.brand || "", undefined, { sensitivity: "base", numeric: true }) ||
      (a.name || "").localeCompare(b.name || "", undefined, { sensitivity: "base", numeric: true }));
    // Sorting by rating means sorting by what customers actually gave. Frames
    // nobody has reviewed sort last rather than as a zero — they are unrated,
    // not badly rated. (This used to sort by the scraper's invented `rating`,
    // which put frames in a confident order nobody had voted on.)
    if (sort === "rating") {
      list = [...list].sort((a, b) => {
        const ra = ratings[a.slug]?.average ?? -1;
        const rb = ratings[b.slug]?.average ?? -1;
        return rb - ra;
      });
    }
    return list;
  }, [PRODUCTS, showcased, brand, q, selected, sort, ratings, ofertaParam]);

  // F20: búsqueda hecha (medición anónima). Solo si hubo resultados o no; el texto buscado NUNCA se envía. Una vez por texto.
  const lastSearch = useRef("");
  useEffect(() => {
    if (loading || !q || lastSearch.current === q) return;
    lastSearch.current = q;
    track("search", { has_results: results.length > 0 });
  }, [q, loading, results.length]);

  // Render INCREMENTAL de la rejilla: primero 48 tarjetas y, al acercarse al
  // final, 48 más (IntersectionObserver). Con 549 montadas de golpe el primer
  // pintado del catálogo era el tramo más caro de toda la web.
  //
  // RENDIMIENTO: la PRIMERA tanda es de 12 (no 48). En móvil (2 columnas) caben
  // ~4 tarjetas sobre el pliegue; montar 48 de golpe costaba ~0,5 s de hilo
  // principal (React + estilos/layout de 48 × ~30 nodos) antes de poder pintar.
  // Las 36 restantes llegan por tandas justo tras el primer pintado (efecto de
  // abajo) y a partir de las 48 el centinela (rootMargin 900 px) sigue pidiendo
  // tandas de 48 al acercarse al final, como siempre.
  const PAGE = 48;
  const FIRST_PAGE = 12;
  const [visible, setVisible] = useState(FIRST_PAGE);
  const moreRef = useRef(null);
  useEffect(() => { setVisible(FIRST_PAGE); }, [brand, q, selected, sort, ofertaParam]);
  // Hasta completar las 48 de siempre, se añaden 6 tarjetas por vez, una tanda por
  // fotograma+tarea, justo tras el primer pintado: la rejilla acaba igual que
  // antes, pero sin un bloque único de React + estilos + layout (~0,3 s a 4× de
  // CPU) que contaba entero como TBT y retrasaba el primer pintado.
  useEffect(() => {
    if (visible >= PAGE || visible >= results.length) return undefined;
    let t = 0;
    const raf = requestAnimationFrame(() => { t = setTimeout(() => setVisible((v) => Math.min(PAGE, v + 6)), 0); });
    return () => { cancelAnimationFrame(raf); clearTimeout(t); };
  }, [visible, results.length]);
  useEffect(() => {
    const el = moreRef.current;
    if (!el || typeof IntersectionObserver === "undefined") return undefined;
    const io = new IntersectionObserver((entries) => {
      if (entries.some((e) => e.isIntersecting)) setVisible((v) => v + PAGE);
    }, { rootMargin: "900px 0px" });
    io.observe(el);
    return () => io.disconnect();
  }, [visible, results.length]);

  const activeCount = Object.values(selected).reduce((s, a) => s + (a?.length || 0), 0);
  const urlFilterLabel = shapeParam ? tv(shapeParam) : genderParam ? tv(genderParam) : ageParam ? tv(ageParam) : null;
  const heading = brand ? brand.name
    : ofertaParam ? t("bn.offers")
    : q ? `${t("cat.results")}: “${q}”`
    : urlFilterLabel ? urlFilterLabel
    : t("cat.all");

  // Cases brand → dedicated cases listing (no frame filters)
  if (brand?.slug === "case") {
    return (
      <div className="section">
        <div className="listing-head">
          <div>
            <h1>{t("case.title")}</h1>
            <span className="count">{CASES.length} · {t("case.sub")}</span>
          </div>
        </div>
        <div className="case-grid">
          {CASES.map((c) => <CaseCard key={c.slug} item={c} />)}
        </div>
      </div>
    );
  }

  return (
    <>
      {brand && (
        <section className="brand-hero">
          <div className="brand-hero-media" aria-hidden="true">
            <img src={brandHeroImage(brand.slug)} alt=""
                 onError={(e) => { e.currentTarget.style.display = "none"; }} />
            <div className="brand-hero-scrim" />
          </div>
          <div className="brand-hero-inner">
            <div className="brand-hero-logo">
              <img src={brand.logoWide || brand.logo} alt={brand.name}
                   onError={(e) => { e.currentTarget.parentElement.style.display = "none"; }} />
            </div>
            <h1>{brand.name}</h1>
            <p className="brand-hero-desc">{brandInfo(brand.slug, lang, brand.name).desc}</p>
            <span className="brand-hero-count">{results.length} {t("brand.frames")}</span>
          </div>
        </section>
      )}
    <div className="catalog">
      <aside className={`filters ${showFilters ? "show" : ""}`}>
        <div className="filters-head">
          <span>{t("filters.title")}</span>
          <div className="fh-actions">
            {activeCount > 0 && <button className="clear" onClick={() => setSelected({})}>{t("filters.clear")} ({activeCount})</button>}
            <button type="button" className="filters-close" onClick={() => setShowFilters(false)} aria-label="✕">✕</button>
          </div>
        </div>
        {groups.map((g) => (
          <div className="fgroup" key={g.key}>
            <button className="fgroup-head" onClick={() => setOpenGroups((o) => ({ ...o, [g.key]: !o[g.key] }))}>
              {g.titleKey ? t(g.titleKey) : g.title[lang]}<span>{openGroups[g.key] ? "−" : "+"}</span>
            </button>
            {openGroups[g.key] && (
              <div className="fgroup-body">
                {g.options.map((opt) => {
                  const on = (selected[g.key] || []).includes(opt);
                  return (
                    <label key={opt} className={`fopt ${g.field ? "" : "disabled"}`}>
                      <input type="checkbox" checked={on} disabled={!g.field} onChange={() => toggle(g.key, opt)} />
                      <span>{tv(opt)}</span>
                    </label>
                  );
                })}
              </div>
            )}
          </div>
        ))}
        <button type="button" className="filters-apply"
                onClick={() => { setShowFilters(false); setTimeout(() => document.getElementById("resultados")?.scrollIntoView({ behavior: "smooth", block: "start" }), 60); }}>
          <IconCheck className="fa-ic" /> {t("filters.apply")} · {results.length}
        </button>
      </aside>

      <section className="listing">
        {!brand && (
          <div className="cat-hero">
            <div className="cat-hero-txt">
              <h1>{heading}</h1>
              <p>{t("cat.heroSub")}</p>
            </div>
            <img className="cat-hero-glass" src="/hero-glass34-blue.png" alt="" aria-hidden="true" loading="lazy" />
            <div className="cat-hero-script" aria-hidden="true">
              {t("cat.heroScript").split(",").map((s, i) => (
                <span key={i}>{s.trim()}</span>
              ))}
            </div>
          </div>
        )}

        <div className="filterbar" id="resultados">
          <button className={`fb-pill fb-filters ${activeCount > 0 ? "act" : ""}`}
                  onClick={() => setShowFilters((v) => !v)}>
            <IconFilter className="fb-ic" />
            <span>{t("filters.title")}{activeCount > 0 ? ` (${activeCount})` : ""}</span>
          </button>
          <div className="fb-sort">
            <button type="button" className="fb-pill fb-sortbtn" onClick={() => setSortOpen((o) => !o)}
                    aria-haspopup="listbox" aria-expanded={sortOpen}>
              <IconSort className="fb-ic" />
              <span>{t("sort.title")}</span>
              <span className="fb-caret" aria-hidden="true" />
            </button>
            {sortOpen && (
              <>
                <div className="fb-backdrop" onClick={() => setSortOpen(false)} />
                <ul className="fb-menu" role="listbox">
                  {[["relevance", "sort.relevance"], ["brand", "sort.brand"], ["price-asc", "sort.priceAsc"], ["price-desc", "sort.priceDesc"], ["rating", "sort.rating"]].map(([v, k]) => (
                    <li key={v}>
                      <button type="button" className={sort === v ? "on" : ""}
                              onClick={() => { setSort(v); setSortOpen(false); }}>{t(k)}</button>
                    </li>
                  ))}
                </ul>
              </>
            )}
          </div>
          <span className="fb-count">{results.length} {t("cat.count")}</span>
          <div className="fb-view" role="group" aria-label={t("sort.title")}>
            <button type="button" className={`fb-vbtn ${view === "grid" ? "on" : ""}`}
                    onClick={() => setView("grid")} aria-label={t("view.grid")} title={t("view.grid")}>
              {/* Icono 3D de la lámina: navy en reposo, blanco cuando el botón
                  está activo (fondo navy); respaldo: svg de línea. */}
              <img className="i3d i3d-view" src={`/ui/icons3d/${view === "grid" ? "white" : "navy"}-grid.png`} alt=""
                   onError={(e) => { e.currentTarget.parentElement.classList.add("no-i3d"); e.currentTarget.remove(); }} />
              <IconGrid className="fb-ic" />
            </button>
            <button type="button" className={`fb-vbtn ${view === "list" ? "on" : ""}`}
                    onClick={() => setView("list")} aria-label={t("view.list")} title={t("view.list")}>
              <img className="i3d i3d-view" src={`/ui/icons3d/${view === "list" ? "white" : "navy"}-list.png`} alt=""
                   onError={(e) => { e.currentTarget.parentElement.classList.add("no-i3d"); e.currentTarget.remove(); }} />
              <IconList className="fb-ic" />
            </button>
          </div>
        </div>

        {loading && !PRODUCTS.length ? (
          <div className={`product-grid ${view === "list" ? "list" : ""}`}>
            {Array.from({ length: 12 }, (_, i) => <div className="card-skeleton" key={`skel-${i}`} />)}
          </div>
        ) : results.length === 0 ? (
          <div className="empty">{t("empty.text")} <button onClick={() => setSelected({})}>{t("empty.clear")}</button></div>
        ) : (
          <>
            <div className={`product-grid ${view === "list" ? "list" : ""}`}>
              {/* La primera foto de la rejilla es el candidato a LCP del catálogo: carga
                  ya y con prioridad (las demás siguen perezosas). */}
              {results.slice(0, visible).map((p, i) => <ProductCard key={p.slug} product={p} priority={i === 0} />)}
            </div>
            {/* Centinela de scroll: carga el siguiente tramo al acercarse al
                final. 549 tarjetas de golpe congelaban el primer render. */}
            {/* Solo cuando la primera tanda de 48 ya está montada: si no, en escritorio el
                centinela (a 3 filas) saltaba al instante y se montaban 96 de golpe. */}
            {visible < results.length && visible >= PAGE && <div ref={moreRef} className="grid-more" aria-hidden="true" />}
          </>
        )}
      </section>
    </div>
    </>
  );
}
