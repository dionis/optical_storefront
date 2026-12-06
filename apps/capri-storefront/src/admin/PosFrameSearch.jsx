// Dónde se usa: paso «Montura» de Nueva venta (PosSale.jsx). Autocompletado del
// catálogo de la tienda: al escribir el nombre, el modelo o el código de la
// etiqueta (UPC/SKU, entero o en parte) se despliega la lista de modelos que
// coinciden, con miniatura, nombre y precio; si el modelo tiene varios colores
// se elige el color (con su foto). Un código exacto escaneado se añade solo.
// Cada resultado trae además marca, fotos y ficha técnica (`brand`, `images`,
// `specs`) y cada color su nombre y códigos: `onAdd(p, v)` recibe los dos
// objetos enteros para que la línea de la venta los guarde (frameLineFields).
// ── Mapa del módulo (FD · 6-dic-2026) ──
// Lee: GET /admin/pos/products (rutas detectadas en el código; las de lectura pasan por useAdminQuery/adminCache)
// Usa: PosFrameCard.jsx, icons.jsx, posApi.js, pricing/promo.js, data/imageUrl.js, i18n/LanguageContext.jsx
// Estilos: pricing/promo.css
// Lo usan: pos/StepFrame.jsx
import { useEffect, useId, useRef, useState, useLayoutEffect } from "react";
import { useLang } from "../i18n/LanguageContext.jsx";
import Icon from "./icons.jsx";
import { searchProducts } from "./posApi.js";
import { resolveImageSized } from "../data/imageUrl.js";
import { sizeNotation } from "./PosFrameCard.jsx";
import { listPromoOf } from "./pricing/promo.js";
import "./pricing/promo.css";

const MIN_CHARS = 2;

/** Resalta en el nombre lo que se escribió (sin distinguir mayúsculas). */
function Highlight({ text, term }) {
  const q = term.trim();
  const i = q ? text.toLowerCase().indexOf(q.toLowerCase()) : -1;
  if (i < 0) return text;
  return <>{text.slice(0, i)}<mark>{text.slice(i, i + q.length)}</mark>{text.slice(i + q.length)}</>;
}

function Thumb({ src, size = "md" }) {
  const [broken, setBroken] = useState(false);
  if (!src || broken) return <span className={`pos-ac-thumb ${size} noimg`}><Icon name="glasses" size={size === "sm" ? 14 : 20} /></span>;
  return <img className={`pos-ac-thumb ${size}`} src={resolveImageSized(src, size === "sm" ? 96 : 160)} alt="" loading="lazy" onError={() => setBroken(true)} />;
}

/** Variante cuyo SKU o código de barras es exactamente lo escrito (lo que manda un lector). */
function exactVariant(hits, term) {
  const q = term.trim().toLowerCase();
  for (const p of hits) {
    const v = p.variants.find((x) => [x.sku, x.barcode].some((c) => c && c.toLowerCase() === q));
    if (v) return { p, v };
  }
  return null;
}

/** `onOpenChange(bool)`: la tarjeta que lo contiene sube por encima de la barra Atrás/Siguiente mientras la lista está abierta. */
/** `onView(product)`: abre la ficha completa de la montura (opcional). */
export default function PosFrameSearch({ storeId, money, onAdd, onOpenChange, onView }) {
  const { t } = useLang();
  const [term, setTerm] = useState("");
  const [hits, setHits] = useState([]);
  const [state, setState] = useState("idle"); // idle | loading | ok | error
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  // Modelo cuyo selector de color está abierto.
  const [expanded, setExpanded] = useState(null);
  const boxRef = useRef(null);
  const inputRef = useRef(null);
  const listId = useId();

  // Espera corta para no consultar en cada tecla; descarta respuestas viejas.
  useEffect(() => {
    const q = term.trim();
    if (!storeId || q.length < MIN_CHARS) { setHits([]); setState("idle"); return undefined; }
    let live = true;
    setState("loading");
    const h = setTimeout(() => {
      searchProducts(storeId, q)
        .then((r) => { if (live) { setHits(r.products || []); setState("ok"); setActive(0); setExpanded(null); } })
        .catch(() => { if (live) { setHits([]); setState("error"); } });
    }, 250);
    return () => { live = false; clearTimeout(h); };
  }, [term, storeId]);

  // Clic fuera: se cierra la lista.
  useEffect(() => {
    const onDown = (e) => { if (boxRef.current && !boxRef.current.contains(e.target)) setOpen(false); };
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, []);

  // Los colores se abren debajo de la fila: si no caben, la lista se desplaza hasta ellos.
  useEffect(() => {
    if (expanded) boxRef.current?.querySelector(".pos-ac-variants")?.scrollIntoView({ block: "nearest" });
  }, [expanded]);

  const add = (p, v) => {
    if (p.price == null) return;
    onAdd(p, v);
    setTerm(""); setHits([]); setExpanded(null); setOpen(false);
    inputRef.current?.focus();
  };
  // Un solo color, o un único color encontrado por su código: se añade; si no, se abre el selector.
  const matchedOf = (p) => (p.matched_variant_ids || []).map((id) => p.variants.find((v) => v.id === id)).filter(Boolean);
  const pick = (p) => {
    if (p.price == null) return;
    const byCode = matchedOf(p);
    if (byCode.length === 1) add(p, byCode[0]);
    else if (p.variants.length === 1) add(p, p.variants[0]);
    else setExpanded((x) => (x === p.product_id ? null : p.product_id));
  };

  const onKeyDown = (e) => {
    if (e.key === "ArrowDown") { e.preventDefault(); setOpen(true); setActive((i) => Math.min(i + 1, hits.length - 1)); }
    else if (e.key === "ArrowUp") { e.preventDefault(); setActive((i) => Math.max(i - 1, 0)); }
    else if (e.key === "Escape") { if (expanded) setExpanded(null); else setOpen(false); }
    else if (e.key === "Enter") {
      e.preventDefault();
      const exact = exactVariant(hits, term);
      if (exact) add(exact.p, exact.v);
      else if (hits[active]) pick(hits[active]);
    }
  };

  const showList = open && term.trim().length >= MIN_CHARS;
  useEffect(() => { onOpenChange?.(showList); }, [showList]); // eslint-disable-line react-hooks/exhaustive-deps
  // La lista cabe SIEMPRE en lo que se ve: su alto es el hueco que queda bajo el
  // buscador (descontando el teclado de la tableta, `visualViewport`), y si ese
  // hueco es poco, el buscador sube primero arriba. Antes la lista medía un alto
  // fijo y, con el buscador a media pantalla (tableta en vertical), se salía por
  // abajo y la barra Atrás/Siguiente tapaba los primeros resultados.
  const [listMax, setListMax] = useState(null);
  useLayoutEffect(() => {
    if (!showList) return undefined;
    const box = boxRef.current;
    if (!box) return undefined;
    const viewH = () => { const vv = window.visualViewport; return vv ? vv.height + vv.offsetTop : window.innerHeight; };
    const fit = () => {
      const room = Math.round(viewH() - box.getBoundingClientRect().bottom - 14);
      setListMax((cur) => { const next = Math.max(180, room); return cur === next ? cur : next; });
    };
    // Menos de media pantalla libre bajo el buscador (tableta en vertical, o el
    // teclado abierto): el buscador sube arriba. Un fotograma después, cuando la
    // tarjeta ya dejó su hueco de desplazamiento (`.ac-open`, admin.css).
    let raf = 0;
    if (viewH() - box.getBoundingClientRect().bottom < Math.max(360, viewH() * 0.5)) {
      raf = requestAnimationFrame(() => { raf = requestAnimationFrame(() => { box.scrollIntoView({ block: "start" }); fit(); }); });
    }
    fit();
    const vv = window.visualViewport;
    window.addEventListener("resize", fit);
    window.addEventListener("scroll", fit, true);
    vv?.addEventListener("resize", fit);
    return () => { cancelAnimationFrame(raf); window.removeEventListener("resize", fit); window.removeEventListener("scroll", fit, true); vv?.removeEventListener("resize", fit); };
  }, [showList]);
  useEffect(() => () => onOpenChange?.(false), []); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <div className="pos-ac" ref={boxRef}>
      <label className="pos-search">
        <Icon name="barcode" size={16} />
        <input
          ref={inputRef}
          value={term}
          onChange={(e) => { setTerm(e.target.value); setOpen(true); }}
          onFocus={() => setOpen(true)}
          onKeyDown={onKeyDown}
          placeholder={t("adm.pos.frame.search")}
          aria-label={t("adm.pos.frame.search")}
          role="combobox"
          aria-expanded={showList}
          aria-controls={listId}
          aria-autocomplete="list"
          aria-activedescendant={showList && hits[active] ? `${listId}-${active}` : undefined}
          autoComplete="off"
          autoFocus
        />
        {state === "loading" && <span className="pos-ac-spin" aria-hidden="true" />}
        {term && <button type="button" className="pos-ac-clear" onClick={() => { setTerm(""); inputRef.current?.focus(); }} aria-label={t("adm.pos.frame.clear")} title={t("adm.pos.frame.clear")}><Icon name="close" size={14} /></button>}
      </label>

      {showList && (
        <div className="pos-ac-pop">
          {state === "loading" && !hits.length && <div className="pos-ac-note">{t("adm.pos.frame.searching")}</div>}
          {state === "error" && <div className="pos-ac-note">{t("adm.pos.frame.searchFailed")}</div>}
          {state === "ok" && !hits.length && <div className="pos-ac-note">{t("adm.pos.frame.noResults", { q: term.trim() })}</div>}
          {hits.length > 0 && (
            <ul id={listId} role="listbox" className="pos-ac-list" style={listMax ? { maxHeight: listMax } : undefined}>
              {hits.map((p, i) => {
                const unpriced = p.price == null;
                const byCode = matchedOf(p);
                // Encontrado por código con un solo color: se añade directo, sin selector.
                const many = p.variants.length > 1 && byCode.length !== 1;
                return (
                  <li key={p.product_id} id={`${listId}-${i}`} role="option" aria-selected={i === active} aria-disabled={unpriced}
                    className={`pos-ac-item ${i === active ? "on" : ""} ${unpriced ? "off" : ""} ${onView ? "has-view" : ""}`}
                    onMouseEnter={() => setActive(i)}>
                    <button type="button" className="pos-ac-row" disabled={unpriced} onClick={() => pick(p)}>
                      <Thumb src={p.thumbnail} />
                      <span className="pos-ac-main">
                        <b>{p.brand && <span className="pos-ac-brand">{p.brand} · </span>}<Highlight text={p.title} term={term} /></b>
                        <small className="muted">
                          {sizeNotation(p.specs) && <span className="pos-ac-size">{sizeNotation(p.specs)} · </span>}
                          {byCode.length ? (
                            <span className="pos-ac-code">
                              <Icon name="barcode" size={12} /> <Highlight text={byCode[0].sku || byCode[0].barcode || ""} term={term} />
                              {(byCode[0].color || byCode[0].title) ? ` · ${byCode[0].color || byCode[0].title}` : ""}
                              {byCode.length > 1 ? ` ${t("adm.pos.frame.moreMatches", { n: byCode.length - 1 })}` : ""}
                            </span>
                          ) : many ? t("adm.pos.frame.colors", { n: p.variants.length }) : p.variants[0]?.color || p.variants[0]?.title || p.variants[0]?.sku || ""}
                        </small>
                      </span>
                      <span className="pos-ac-price">
                        {unpriced ? t("adm.pos.frame.noPrice") : money(p.price)}
                        {!unpriced && listPromoOf(p) && (
                          <small className="pos-promo" title={t("adm.pm.promo", { before: money(listPromoOf(p).before), pct: listPromoOf(p).pct })}>
                            <s>{money(listPromoOf(p).before)}</s> −{listPromoOf(p).pct} %
                          </small>
                        )}
                      </span>
                      {!unpriced && <Icon name={many ? (expanded === p.product_id ? "chevronUp" : "chevronDown") : "plus"} size={14} />}
                    </button>
                    {onView && (
                      <button type="button" className="pos-ac-view" onClick={() => onView(p)} aria-label={t("adm.pos.frame.view", { name: p.title })} title={t("adm.pos.frame.view", { name: p.title })}>
                        <Icon name="eye" size={15} />
                      </button>
                    )}
                    {expanded === p.product_id && (
                      <div className="pos-ac-variants">
                        {p.variants.map((v) => (
                          <button key={v.id} type="button" className={`pos-ac-variant ${byCode.includes(v) ? "hit" : ""}`} onClick={() => add(p, v)}>
                            <Thumb src={v.image || p.thumbnail} size="sm" />
                            <span className="pos-ac-vtxt">
                              {v.color || v.title || t("adm.pos.frame.add")}
                              {v.sku && <small className="muted"><Highlight text={v.sku} term={term} /></small>}
                            </span>
                          </button>
                        ))}
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}
