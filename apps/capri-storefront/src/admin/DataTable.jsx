// Dónde se usa: las tablas del panel (/admin) que listan ventas, pedidos,
// cobros, caja, vendedores… Una sola tabla para todas, con lo que el dueño
// pidió: NUNCA una lista recortada (todas las columnas existen siempre) y en la
// cabecera un selector con casillas para elegir cuáles ver (useColumns.js,
// recordado por tabla). Trae además lo que cada pantalla repetía a mano:
// cabeceras que ordenan (useSortable.js + SortTh.jsx), `data-label` por celda
// para que en el móvil cada fila sea una tarjeta, fila de totales, desplazamiento
// interno con cabecera fija, fila clicable (ratón y Enter) y el bloque de
// exportación con las MISMAS columnas que se ven (tableSpecFrom → ReportDoc).
//
//   <DataTable id="pos-sales" cols={cols} rows={rows} rowKey="id"
//     title={t("…")} right={<ExportMenu report={report} …/>}
//     totals={{ total: 1234, balance: 80 }} totalsLabel="Total"
//     defaultSort={{ key: "created_at", dir: "desc" }} getters={{ status: (r) => … }}
//     onRowClick={(row) => …} rowClass={(row) => "muted"} rowTitle="Abrir"
//     maxHeight="60vh" dense sticky emptyText="…" emptyIcon="receipt" loading
//     expanded={(row) => openId === row.id ? <CollectRow …/> : null}   // una fila extra (<tr>) bajo esa fila
//     defaults={["number", "total"]} />                                   // columnas de serie (si no: las no hiddenByDefault)
//
// Columna: {
//   key,                      // única; `row[key]` salvo `get`
//   header,                   // texto de la cabecera (ya traducido)
//   get?(row),                // el valor crudo (ordena, exporta y, sin `render`, se pinta)
//   type?: "text" | "money" | "int" | "pct" | "date" | "datetime" | "chip" | "bool" | "action",
//   align?: "" | "r" | "c",   // de serie: a la derecha lo numérico
//   width?,                   // ancho orientativo (caracteres, como en Excel) para el reporte
//   essential?: true,         // entra en «Esenciales» (y, con `hiddenByDefault` en el resto, es lo de serie)
//   hiddenByDefault?: true,   // apagada hasta que quien mira la enciende
//   always?: true,            // siempre visible y fuera del selector (acciones)
//   sortable?: false,         // de serie toda columna ordena (menos "action")
//   sortValue?(row),          // por qué ordenar cuando no es el valor crudo
//   render?(row) → nodo,      // la celda en pantalla (si falta, el crudo formateado por `type`)
//   text?(row) → string,      // la celda en el PDF/Excel/CSV (si falta, el crudo formateado por `type`)
//   tone?(row) → "ok"|"warn"|"bad"|"gold"|"neutral",   // color del chip (type "chip")
//   cls?(row) → string,       // clases extra de la celda
//   totalRender?(v) → nodo,   // la celda de totales (si falta, `v` formateado por `type`)
//   help?,                    // tooltip de la cabecera
//   export?: false,           // fuera del reporte aunque se vea (una columna de botones)
// }
//
// AMPLIACIONES F2 (todas OPT-IN: sin estas props la tabla se ve y se comporta como siempre):
//   pageSize={25} pageSizes={[10, 25, 50]}  paginación (fila «1–25 de 143» + Anterior/Siguiente); sin pageSize, todas las filas
//   densityToggle                            botón Compacta / Cómoda en la barra (se recuerda en localStorage `adm.dt.density`)
//   cards                                    en móvil (≤768 px) cada fila es una tarjeta de 3 NIVELES (F11: `phoneRank` ordena la meta): columnas con `level: 1`
//                                            (título), `2` (dato clave, a la derecha), `3` (meta, en línea); `level: 0` la oculta
//   skeleton                                 con `loading` y sin filas pinta filas-esqueleto (nunca «sin datos» ni ceros mientras carga)
//   refreshing                               atenúa las filas mientras llega el dato nuevo (dato anterior visible)
//   error={err} onRetry={fn}                 error con «Reintentar»; si ya hay filas se enseñan con un aviso ámbar
// Ejemplo:  <DataTable id="x" cols={cols} rows={rows} loading={q.loading} refreshing={q.refreshing} skeleton
//             error={q.error} onRetry={q.retry} pageSize={25} cards densityToggle />
//
// F11 (6-dic-2026 · «evitar lo más posible hacer scroll innecesario»): PAGINACIÓN DE SERIE y LISTA COMPACTA DE TELÉFONO.
//   · Sin `pageSize`, una tabla con más de 25 filas se pagina sola de 25 en 25 (fila «1–25 de 143» + Anterior/Siguiente); `pageSize={0}`
//     la deja entera. Con `maxHeight` (caja interior con desplazamiento) no se pagina sola: ya hace scroll dentro.
//   · En el teléfono (≤ 768 px) la página es de 12 filas como máximo y cada fila con `cards` es una línea de título + importe y una
//     línea de meta (las 2 primeras columnas `level: 3`, con su etiqueta, que se parten en la línea). Las demás columnas `level: 3`
//     quedan tras un botón «+n» (solo si la fila NO abre un panel al tocarla: si lo abre, están en el panel).
//   · La exportación sigue usando TODAS las filas (`tableSpecFrom`); nada de esto toca los datos.
// Exportar: `tableSpecFrom(cols, visibleKeys, rows, totals, { title, totalsLabel, empty })`
// devuelve el bloque `tables[i]` de ReportDoc con `hidden: true` en las columnas
// apagadas, y ReportDoc las deja fuera del papel, del Excel y del CSV.
// ── Mapa del módulo (FD · 6-dic-2026 · F11b) ──
// Usa: SortTh.jsx, adminOrders.js, icons.jsx, ui/ErrorState.jsx, useColumns.js, useSortable.js, i18n/LanguageContext.jsx
// Estilos: tables.css, ui/ui.css
// Lo usan: AlertRules.jsx, AuditLog.jsx, CashDeposits.jsx, CatalogSync.jsx, MySales.jsx, OfflineRequests.jsx,
//          OrdersTab.jsx, Patients.jsx y 8 más
// Regla: Totales y paginación son del cliente salvo cuando la pantalla pasa filas ya paginadas por el servidor; la
//        exportación usa `tableSpecFrom`, no las filas visibles.
// F11b: paginación de serie de 15 filas (selector 15/25/50/100 en escritorio, recordado en `adm.dt.size.<id>`; 12 en teléfono);
//        el encabezado pegado (`sticky`) funciona porque `.dt-wrap.fits` suelta el recorte cuando la tabla cabe a lo ancho.
import { Fragment, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useLang } from "../i18n/LanguageContext.jsx";
import Icon from "./icons.jsx";
import { money, shortDate } from "./adminOrders.js";
import { useColumns } from "./useColumns.js";
import { useSortable } from "./useSortable.js";
import SortTh from "./SortTh.jsx";
import ErrorState from "./ui/ErrorState.jsx";
import usePhone from "./ui/usePhone.js";
import useShortViewport from "./ui/useShortViewport.js";
import { tPlural } from "./ui/format.js";
import "./tables.css";
import "./ui/ui.css";

const NUMERIC = new Set(["money", "int", "pct"]);
const locale = (lang) => (lang === "en" ? "en-US" : "es-US");

/** Valor crudo de una columna (lo que ordena y lo que va al Excel). */
export const rawOf = (c, r) => (typeof c.get === "function" ? c.get(r) : c.key != null ? r?.[c.key] : undefined);

/** Valor formateado por tipo, como texto (pantalla sin `render`, y exportación sin `text`). */
export function formatCell(v, type, lang, t) {
  if (v == null || v === "" || (typeof v === "number" && Number.isNaN(v))) return "";
  if (type === "money") return money(v, "usd", lang);
  if (type === "int") return (Number(v) || 0).toLocaleString(locale(lang));
  if (type === "pct") return Number.isNaN(Number(v)) ? String(v) : `${Math.round(Number(v) * 10) / 10}%`;
  if (type === "date") return shortDate(v, lang);
  if (type === "datetime") { const d = new Date(v); return Number.isNaN(d.getTime()) ? String(v) : d.toLocaleString(locale(lang), { dateStyle: "short", timeStyle: "short" }); }
  if (type === "bool") return v ? t("adm.tbl.yes") : t("adm.tbl.no");
  return String(v);
}

const alignOf = (c) => (c.align ? c.align : NUMERIC.has(c.type) ? "r" : "");
const baseCls = (c) => [alignOf(c), NUMERIC.has(c.type) ? "num" : "", c.type === "action" ? "adm-noprint" : ""].filter(Boolean).join(" ");
const cellCls = (c, r) => [baseCls(c), typeof c.cls === "function" ? c.cls(r) || "" : ""].filter(Boolean).join(" ");

/**
 * El bloque `tables[i]` de ReportDoc.jsx con las columnas visibles: las apagadas
 * van con `hidden: true` (ReportDoc las omite). `text`/`get`/`type`/`width`
 * pasan tal cual; una columna `export: false` o de acciones no viaja.
 */
export function tableSpecFrom(cols, visibleKeys, rows, totals, extra = {}) {
  const on = new Set(visibleKeys || []);
  return {
    ...extra,
    cols: (cols || []).filter((c) => c.export !== false && c.type !== "action").map((c) => ({
      header: c.header,
      key: c.key,
      get: (r) => rawOf(c, r),
      type: c.type === "datetime" ? "text" : c.type === "bool" || c.type === "chip" ? "text" : c.type,
      width: c.width,
      align: alignOf(c) || undefined,
      ...(typeof c.text === "function" ? { text: c.text } : c.type === "datetime" || c.type === "bool" ? { text: (r) => formatCell(rawOf(c, r), c.type, extra.lang, extra.t || ((k) => k)) } : {}),
      ...(typeof c.cls === "function" ? { cls: c.cls } : {}),
      ...(c.type === "chip" ? { tag: true } : {}),
      hidden: !on.has(c.key),
    })),
    rows: rows || [],
    ...(totals ? { totals } : {}),
  };
}

/* El globo del selector va por portal al armazón (.adm-shell, hereda los tokens y el modo oscuro;
   si no existe, al body): dentro de un acordeón (overflow: hidden) o de un <main> animado
   (transform) un `position: fixed` queda recortado o descolocado. */
const PHONE = 768;
/** Filas por página de serie en pantalla ancha y en teléfono (F11). */
const AUTO_PAGE = 15;
const AUTO_SIZES = [10, 15, 25, 50, 100];
/** F13b (C2): en una ventana baja (≤ 760 px, p. ej. 1280×720) la página automática es de 10 filas: la lista cabe sin desplazar de más; «Filas por página» sigue ofreciendo más. F15: se mide con `useShortViewport` (responde al cambio de tamaño de la ventana). */
const SHORT_PAGE = 10;
const PHONE_PAGE = 12;
/** F11b: el tamaño de página elegido por la persona se recuerda por tabla (solo preferencia visual). */
const sizeKey = (id) => `adm.dt.size.${id}`;
const readSize = (id) => { if (!id) return null; try { const n = Number(localStorage.getItem(sizeKey(id))); return AUTO_SIZES.includes(n) ? n : null; } catch { return null; } };
const writeSize = (id, n) => { if (!id) return; try { localStorage.setItem(sizeKey(id), String(n)); } catch { /* sin almacenamiento */ } };
/** Columnas `level: 3` que se ven en la línea de meta del teléfono; el resto, tras «+n». */
const PHONE_META = 2;
function popHost() {
  if (typeof document === "undefined") return null;
  return document.querySelector(".adm-shell") || document.body;
}
/** Posición fija bajo el botón, pegada a su borde derecho y sin salirse de la ventana; en el móvil, abajo a lo ancho. */
function placePop(anchor, pop) {
  if (!anchor || !pop) return null;
  const vw = window.innerWidth, vh = window.innerHeight, pad = 8, gap = 6;
  if (vw <= PHONE) return { left: 12, right: 12, bottom: 12, maxHeight: Math.round(vh * 0.7) };
  const a = anchor.getBoundingClientRect();
  const w = pop.offsetWidth, h = pop.offsetHeight;
  let left = Math.min(Math.max(pad, a.right - w), vw - w - pad);
  let top = a.bottom + gap;
  if (top + h > vh - pad && a.top - gap - h >= pad) top = a.top - gap - h;
  top = Math.max(pad, top);
  return { top, left, maxHeight: Math.max(160, vh - top - pad) };
}

/** Botón «Columnas» con el globo de casillas: una por columna, más Todas / Esenciales / Restablecer. */
export function ColumnPicker({ cols, columns, label }) {
  const { t } = useLang();
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState(null);
  const ref = useRef(null);
  const btnRef = useRef(null);
  const popRef = useRef(null);
  const id = useId();
  useEffect(() => {
    if (!open) return undefined;
    const onDoc = (e) => { if (!ref.current?.contains(e.target) && !popRef.current?.contains(e.target)) setOpen(false); };
    const onKey = (e) => { if (e.key === "Escape") { setOpen(false); btnRef.current?.focus(); } };
    document.addEventListener("mousedown", onDoc);
    document.addEventListener("keydown", onKey);
    return () => { document.removeEventListener("mousedown", onDoc); document.removeEventListener("keydown", onKey); };
  }, [open]);
  useLayoutEffect(() => {
    if (!open) { setPos(null); return undefined; }
    const update = () => setPos(placePop(btnRef.current, popRef.current));
    update();
    window.addEventListener("resize", update);
    window.addEventListener("scroll", update, true);
    return () => { window.removeEventListener("resize", update); window.removeEventListener("scroll", update, true); };
  }, [open]);
  const pickable = (cols || []).filter((c) => !c.always);
  const n = pickable.filter((c) => columns.isOn(c.key)).length;
  const hasEss = pickable.some((c) => c.essential);
  const host = open ? popHost() : null;
  const style = pos ? { ...pos, visibility: "visible" } : { visibility: "hidden" };
  return (
    <span className={`dt-picker adm-noprint ${open ? "open" : ""}`} ref={ref}>
      <button ref={btnRef} type="button" className="btn-xs dt-picker-btn" aria-haspopup="dialog" aria-expanded={open} aria-controls={id} title={t("adm.tbl.columnsHint")} onClick={() => setOpen((o) => !o)}>
        <Icon name="eye" size={13} /> {label || t("adm.tbl.columns")} <small className={columns.custom ? "custom" : ""}>{t("adm.tbl.shown", { n, total: pickable.length })}</small>
      </button>
      {open && host && createPortal(
        <div ref={popRef} className={`dt-pop ${pickable.length > 12 ? "wide" : ""}`} id={id} role="dialog" aria-label={t("adm.tbl.columnsHint")} style={style}>
          <div className="dt-pop-tools">
            <button type="button" className="btn-xs" onClick={columns.all}>{t("adm.tbl.all")}</button>
            {hasEss && <button type="button" className="btn-xs" onClick={columns.essentials}>{t("adm.tbl.essentials")}</button>}
            <button type="button" className="btn-xs" onClick={columns.reset} disabled={!columns.custom}>{t("adm.tbl.reset")}</button>
          </div>
          <ul className="dt-pop-list">
            {pickable.map((c) => (
              <li key={c.key}>
                <label className={c.essential ? "ess" : ""}>
                  <input type="checkbox" checked={columns.isOn(c.key)} onChange={() => columns.toggle(c.key)} />
                  <span>{c.header}</span>
                </label>
              </li>
            ))}
          </ul>
        </div>,
        host,
      )}
    </span>
  );
}

/**
 * Componente React `DataTable`. Sin props. El contexto, los datos y las reglas están en la cabecera de este
 * archivo.
 */
export default function DataTable({
  id, cols, rows, totals, totalsLabel, rowKey = "id", onRowClick, rowClass, rowTitle, activeKey,
  sort: external, defaultSort, getters, dense = false, sticky = true, maxHeight,
  emptyText, emptyIcon = "receipt", title, count, right, loading = false, expanded, defaults,
  columns: externalColumns, className = "", tableClassName = "", bar = true, children,
  pageSize, pageSizes, densityToggle = false, cards = false, skeleton = false, refreshing = false, error, onRetry,
}) {
  const { t, lang } = useLang();
  const list = useMemo(() => (Array.isArray(cols) ? cols.filter(Boolean) : []), [cols]);
  // `columns` de fuera (useColumns en el padre) cuando el selector va en otro sitio (p. ej. la cabecera de un acordeón, con bar={false}).
  const own = useColumns(id, list, { defaults });
  const columns = externalColumns || own;
  const data = Array.isArray(rows) ? rows : [];
  // Ordena por `sortValue`, si no por el crudo (`get` o row[key]); los `getters` de fuera mandan.
  const sortGetters = useMemo(() => {
    const g = {};
    for (const c of list) g[c.key] = typeof c.sortValue === "function" ? c.sortValue : (r) => rawOf(c, r);
    return { ...g, ...(getters || {}) };
  }, [list, getters]);
  const internal = useSortable(data, { id: id ? `dt-${id}` : undefined, defaultKey: defaultSort?.key ?? null, defaultDir: defaultSort?.dir || "asc", getters: sortGetters, deps: [lang, sortGetters] });
  const sorted = external || internal;
  const visible = columns.visible;
  // ── Ampliaciones opt-in (F2) ──
  const [pageIx, setPageIx] = useState(0);
  const [sizeOv, setSizeOv] = useState(() => (pageSize === undefined && !maxHeight ? readSize(id) : null));
  const phone = usePhone();
  const short = useShortViewport();
  // F11: sin `pageSize` y sin `maxHeight`, paginación de serie (25; 12 en teléfono) solo cuando hay más filas que una página.
  const autoPaged = pageSize === undefined && !maxHeight;
  const basePage = pageSize === 0 ? 0 : pageSize || (autoPaged ? (short ? SHORT_PAGE : AUTO_PAGE) : 0);
  // F11b: en teléfono la página es de 12 como máximo salvo que la persona haya elegido otra; en escritorio, 15 de serie (caben en la
  // ventana con el paginador a la vista) y «Filas por página» deja pasar a 25, 50 o 100 (se recuerda por tabla).
  const size = basePage ? (autoPaged && !phone && sizeOv) || (!autoPaged && sizeOv) || (phone ? Math.min(basePage, PHONE_PAGE) : basePage) : 0;
  const sizeChoices = Array.isArray(pageSizes) && pageSizes.length > 1 ? pageSizes : autoPaged ? AUTO_SIZES : null;
  const totalRows = sorted.rows.length;
  const lastPage = size ? Math.max(0, Math.ceil(totalRows / size) - 1) : 0;
  const page = Math.min(pageIx, lastPage);
  const shownRows = size ? sorted.rows.slice(page * size, page * size + size) : sorted.rows;
  // Al ordenar otra columna se vuelve a la primera página.
  useEffect(() => { setPageIx(0); }, [sorted.sort?.key, sorted.sort?.dir]);
  const [density, setDensity] = useState(() => { try { return localStorage.getItem("adm.dt.density") === "comfortable" ? "comfortable" : "compact"; } catch { return "compact"; } });
  const flipDensity = () => setDensity((d) => { const n = d === "compact" ? "comfortable" : "compact"; try { localStorage.setItem("adm.dt.density", n); } catch { /* sin almacenamiento */ } return n; });
  const isDense = dense || (densityToggle && density === "compact");
  const keyOf = (r, i) => (typeof rowKey === "function" ? rowKey(r, i) : r?.[rowKey] ?? i);
  const clickable = typeof onRowClick === "function";
  // F11 (teléfono): de las columnas `level: 3` solo las primeras PHONE_META (2) van en la línea de meta; las demás tras «+n».
  const [openMore, setOpenMore] = useState(() => new Set());
  const flipMore = (k) => setOpenMore((o) => { const n = new Set(o); if (n.has(k)) n.delete(k); else n.add(k); return n; });
  const onKey = (r) => (e) => { if (e.key === "Enter" && e.target === e.currentTarget) { e.preventDefault(); onRowClick(r); } };
  const colSpan = Math.max(1, visible.length);
  // F11b: cabecera pegada. Mientras la tabla CABE en su ancho, la caja no es un contenedor de desplazamiento (`.fits`) y los `th`
  // se pegan bajo la barra superior al bajar la página; si es más ancha, conserva su desplazamiento lateral.
  const wrapRef = useRef(null);
  const [fits, setFits] = useState(false);
  useLayoutEffect(() => {
    const w = wrapRef.current; const tb = w?.querySelector("table");
    if (!w || !tb) return undefined;
    const check = () => setFits(tb.scrollWidth <= w.clientWidth + 1);
    check();
    if (typeof ResizeObserver === "undefined") return undefined;
    const ro = new ResizeObserver(check); ro.observe(w); ro.observe(tb);
    return () => ro.disconnect();
  }, [visible.length, shownRows.length, phone]);
  const cell = (c, r) => {
    if (typeof c.render === "function") { const out = c.render(r); return out == null || out === "" ? (c.type === "action" ? null : <span className="dt-empty">—</span>) : out; }
    const v = rawOf(c, r);
    const text = formatCell(v, c.type, lang, t);
    if (text === "") return <span className="dt-empty">—</span>;
    if (c.type === "chip") return <span className={`adm-chip ${typeof c.tone === "function" ? c.tone(r) || "" : ""}`}>{text}</span>;
    return text;
  };
  const totalCell = (c, i) => {
    const v = totals?.[c.key];
    if (v == null || v === "") return i === 0 ? <td key={c.key} data-label={totalsLabel || t("adm.tbl.total")} className="full">{totalsLabel || t("adm.tbl.total")}</td> : <td key={c.key} className={baseCls(c) || undefined} />;
    const node = typeof c.totalRender === "function" ? c.totalRender(v) : formatCell(v, c.type, lang, t);
    return <td key={c.key} data-label={c.header} className={baseCls(c) || undefined}><b>{node}</b></td>;
  };
  const n = count ?? data.length;

  // Orden de la línea de meta en el teléfono: `phoneRank` (menor primero) y, sin él, el de la columna. Las acciones (`type: "action"`) no cuentan.
  const metaCols = cards ? visible.map((c, i) => ({ c, i })).filter(({ c }) => c.level === 3 && c.type !== "action").sort((a, b) => (a.c.phoneRank ?? 50 + a.i) - (b.c.phoneRank ?? 50 + b.i)).map(({ c }) => c) : [];
  const extraKeys = new Set(metaCols.slice(PHONE_META).map((c) => c.key));
  const metaOrder = new Map(metaCols.map((c, i) => [c.key, 10 + i]));
  const table = (
    <table className={`adm-table responsive dt-table ${isDense ? "dense" : ""} ${densityToggle && density === "comfortable" ? "comfortable" : ""} ${cards ? "dt-cards" : ""} ${tableClassName}`.replace(/\s+/g, " ").trim()}>
      <thead>
        <tr>
          {visible.map((c) => (
            <SortTh key={c.key} col={c.sortable === false || c.type === "action" ? undefined : c.key} sort={sorted.sort} onSort={sorted.toggle} align={alignOf(c)} help={c.help} className={c.type === "action" ? "adm-noprint" : ""} style={c.minWidth ? { minWidth: c.minWidth } : undefined}>
              {c.header}
            </SortTh>
          ))}
        </tr>
      </thead>
      <tbody>
        {shownRows.map((r, i) => {
          const k = keyOf(r, i);
          const extra = typeof expanded === "function" ? expanded(r) : null;
          const cls = [clickable ? "ord-row" : "", activeKey != null && activeKey === k ? "open" : "", typeof rowClass === "function" ? rowClass(r) || "" : "", extraKeys.size && openMore.has(k) ? "dt-open" : ""].filter(Boolean).join(" ");
          return (
            <Fragment key={k}>
              <tr className={cls || undefined} onClick={clickable ? () => onRowClick(r) : undefined} onKeyDown={clickable ? onKey(r) : undefined} tabIndex={clickable ? 0 : undefined} title={clickable ? rowTitle || t("adm.tbl.openRow") : undefined}>
                {visible.map((c) => <td key={c.key} data-label={c.header} data-lvl={cards && c.level != null ? c.level : undefined} data-extra={extraKeys.has(c.key) ? "1" : undefined} data-act={c.type === "action" ? "1" : undefined} style={cards && c.level === 3 ? { order: metaOrder.get(c.key) ?? 40 } : undefined} className={cellCls(c, r) || undefined}>{cell(c, r)}</td>)}
                {cards && <td className="dt-br" aria-hidden="true" />}
                {cards && extraKeys.size > 0 && !clickable && (
                  <td className="dt-more adm-noprint">
                    <button type="button" className="dt-more-btn" aria-expanded={openMore.has(k)} aria-label={t("adm.f11.moreLabel", { n: extraKeys.size })} onClick={() => flipMore(k)}>
                      {openMore.has(k) ? t("adm.f11.less") : t("adm.f11.more", { n: extraKeys.size })}
                    </button>
                  </td>
                )}
              </tr>
              {extra}
            </Fragment>
          );
        })}
        {skeleton && loading && data.length === 0 && Array.from({ length: 5 }, (_, i) => (
          <tr key={`sk${i}`} className="dt-skel" aria-hidden="true">{visible.map((c) => <td key={c.key} data-label={c.header}><span className="ux-skel" /></td>)}</tr>
        ))}
        {!loading && data.length === 0 && (
          <tr className="dt-empty-row"><td colSpan={colSpan} className="full"><div className="adm-empty"><Icon name={emptyIcon} size={32} /><b>{emptyText || t("adm.tbl.empty")}</b></div></td></tr>
        )}
      </tbody>
      {totals && data.length > 0 && <tfoot><tr>{visible.map(totalCell)}</tr></tfoot>}
    </table>
  );

  const tools = [];
  // Estados: error sin filas → sustituye a la tabla; error con filas → aviso ámbar encima.
  const errorBlock = error ? <div className="dt-state"><ErrorState error={error} onRetry={onRetry} stale={data.length > 0} compact={data.length > 0} /></div> : null;
  const pager = size && (!autoPaged || totalRows > Math.min(size, basePage)) ? (
    <div className="dt-extra adm-noprint">
      <span className="dt-pager-range" data-total={totalRows || undefined}>{totalRows ? t("adm.ux.pageRange", { from: page * size + 1, to: Math.min(totalRows, page * size + size), total: totalRows }) : ""}</span>
      <span className="dt-pager">
        {sizeChoices && !phone && (
          <label>
            <span className="ux-sr">{t("adm.ux.rowsPerPage")}</span>
            <select value={size} onChange={(e) => { const n = Number(e.target.value); setSizeOv(n); if (autoPaged) writeSize(id, n); setPageIx(0); }} title={t("adm.ux.rowsPerPage")}>
              {(sizeChoices.includes(size) ? sizeChoices : [...sizeChoices, size].sort((a, b) => a - b)).map((n) => <option key={n} value={n}>{n}</option>)}
            </select>
          </label>
        )}
        <button type="button" className="ux-btn" disabled={page <= 0} onClick={() => setPageIx(page - 1)}><Icon name="chevronLeft" size={14} />{t("adm.ux.prev")}</button>
        <button type="button" className="ux-btn" disabled={page >= lastPage} onClick={() => setPageIx(page + 1)}>{t("adm.ux.next")}<Icon name="chevronRight" size={14} /></button>
      </span>
    </div>
  ) : null;
  if (densityToggle) {
    tools.push(
      <button key="density" type="button" className="btn-xs dt-density" aria-pressed={density === "comfortable"} title={t("adm.ux.density")} onClick={flipDensity}>
        <Icon name="layers" size={13} /> {density === "compact" ? t("adm.ux.densityCompact") : t("adm.ux.densityComfort")}
      </button>,
    );
  }

  return (
    <div className={`dt ${refreshing ? "dt-refreshing" : ""} ${className}`.replace(/\s+/g, " ").trim()} aria-busy={refreshing || undefined}>
      {bar && (
        <div className="dt-bar">
          <div className="dt-bar-main">
            {title && <h3 className="dt-title">{title}</h3>}
            <span className="dt-count adm-chip neutral" title={tPlural(t, "adm.tbl.rows", n)}>{tPlural(t, "adm.tbl.rows", n)}</span>
            {loading && <span className="dt-loading">{t("adm.ord.loading")}</span>}
            {children}
          </div>
          <div className="dt-bar-tools">
            {right}
            {tools}
            <ColumnPicker cols={list} columns={columns} />
          </div>
        </div>
      )}
      {error && data.length === 0 ? errorBlock : (
        <>
          {errorBlock}
          {maxHeight ? <div className={`acc-scroll dt-scroll ${sticky ? "sticky" : ""}`} style={{ maxHeight }}>{table}</div> : <div ref={wrapRef} className={`dt-wrap ${sticky && fits ? "fits" : ""}`.trim()}>{table}</div>}
          {pager}
        </>
      )}
    </div>
  );
}
