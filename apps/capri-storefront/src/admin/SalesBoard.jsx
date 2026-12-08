// Dónde se usa: pestaña «Panel de ventas» de /admin — ventas y ganancia de cada
// usuario dentro de lo suyo: el dueño y los superadmin todo (tiendas y web), el
// supervisor y el encargado sus tiendas (HU-67), el vendedor sus propias ventas
// con su comisión. Pensado como un sistema contable: una barra de filtros fija
// (periodo · día/semana/mes/año · tienda · vendedor), una tira de totales
// siempre a la vista, y acordeones (tienda, vendedor, producto, lente, pago,
// serie) con su total en la cabecera y una fila de totales al pie de cada tabla.
// Un clic en una fila filtra todo el panel y baja un nivel (tienda → vendedor →
// producto → ventas sueltas). Tanto el alcance como quién ve la ganancia los
// decide el servidor (GET /admin/sales-analytics/insights, una sola lectura con
// todas las dimensiones). Exporta a PDF (impresión aislada), Excel (.xlsx real,
// una hoja por sección) y CSV (las ventas una a una, del servidor).
//
// F3: PageHeader + KpiRow (5 cifras y «Ver más»; Money/Pct/Delta) + Section de ui/;
// las lecturas van por useAdminQuery (sin ceros mientras carga, dato anterior
// atenuado, error con «Reintentar»); las tablas llevan totales al pie y, en móvil,
// se vuelven tarjetas (data-label). Las cifras no cambian respecto a antes.
//
// Tienda, período y rango son los GLOBALES del panel (barra de filtros de
// AdminShell: useStoreFilter + usePeriodFilter), y exportar se registra en esa
// misma barra (useRegisterExport). Aquí queda solo lo propio del tablero: la
// granularidad de la serie, el vendedor, comparar y los filtros finos.
// ── Mapa del módulo (FD · 6-dic-2026 · F11b) ──
// Pantalla: pestaña `salesboard` (Panel de ventas) · grupo Resumen · dueño, superadmin, supervisor y encargado
// Lee: GET /admin/pos/context, /admin/sales-analytics/insights, /admin/sales-analytics/sales,
//      /admin/sales-analytics/summary (rutas detectadas en el código; las de lectura pasan por useAdminQuery/adminCache)
// Usa: detail/DetailHost.jsx, GlobalFilterBar.jsx, HelpTip.jsx, SortTh.jsx, StoreFilter.jsx, adminApi.js, adminOrders.js,
//      charts.jsx, icons.jsx y 7 más
// Estilos: sales-board.css
// Lo usan: AdminDashboard.jsx, SellerPanel.jsx
// Regla: La ganancia de series y filas de `insights` se nombra «Antes de reserva» hasta que el servidor mande el
//        `waterfall` por fila.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useLang } from "../i18n/LanguageContext.jsx";
import { useAdminLensCatalog } from "../data/lensCatalog.js";
import Icon from "./icons.jsx";
import HelpTip from "./HelpTip.jsx";
import { TrendChart } from "./charts.jsx";
import { SubTabs } from "./ui.jsx";
import { Chip, Delta, ErrorState, KpiRow, Money, PageHeader, Pct, Section, Skeleton, detailContext, fmtPct, tPlural, useAdminQuery, useShortViewport } from "./ui/index.js";
import { money } from "./adminOrders.js";
import { ADMIN_API_URL, getSession } from "./adminApi.js";
import { methodName, posContext } from "./posApi.js";
import { useStoreFilter } from "./StoreFilter.jsx";
import { useDetail } from "./detail/DetailHost.jsx";
import { BODY } from "./detail/registry.jsx";
import { listCard, plainCard } from "./detail/StatKpi.jsx";
import { usePeriodFilter } from "./periodStore.js";
import { menuHandlers, useRegisterExport } from "./GlobalFilterBar.jsx";
import { useSortable } from "./useSortable.js";
import SortTh from "./SortTh.jsx";
import "./sales-board.css";

/** El cálculo de períodos vive en periodStore.js; se re-exporta para quien lo importaba de aquí. */
export { datesOf as periodRange } from "./periodStore.js";

const GRAINS = ["hour", "day", "week", "month", "year"];
// Las secciones del panel y las dimensiones que agrupa cada una (pestañas dentro del acordeón).
const SECTIONS = [
  { key: "store", icon: "store", dims: ["establishment"] },
  { key: "seller", icon: "sellers", dims: ["seller"] },
  { key: "product", icon: "products", dims: ["product", "brand", "category"] },
  { key: "lens", icon: "glasses", dims: ["lens_design", "lens_material", "lens_photo", "lens_ar"] },
  { key: "payment", icon: "wallet", dims: ["payment_method", "terminal"] },
];
const ALL_DIMS = SECTIONS.flatMap((s) => s.dims);
// Qué filtro aplica un clic en una fila, y a qué sección baja después.
const FOCUS_PARAM = { establishment: "stores", seller: "seller_codes", product: "products", brand: "brands", category: "categories", lens_design: "lens_designs", payment_method: "payment_methods" };
const NEXT_SECTION = { establishment: "seller", seller: "product", brand: "product", category: "product", lens_design: "product", payment_method: "product", product: "sales" };
const COLOR_SALES = "#6366f1";
const COLOR_SECOND = "#0d9488";
const COLOR_WEB = "#0891b2";
// Validada (validate_palette.js): daltonismo y contraste sobre fondo claro.
const SERIES_COLORS = ["#6366f1", "#ea580c", "#0891b2", "#a16207", "#c026d3"];
const ROWS_PREVIEW = 12;
const LS_OPEN = "adm.sb.open.v2"; // F11: v2 = nuevos valores de serie (solo la tendencia abierta); lo que la persona ya abrió o cerró en v1 no se arrastra
const LS_COMPARE = "adm.sb.compare.v1";
const DEFAULT_OPEN = { series: true, store: false, seller: false, product: false, lens: false, payment: false, split: false, sales: false };

const pad = (n) => String(n).padStart(2, "0");

/** Semana ISO de un día local ("YYYY-MM-DD" → "YYYY-Www"), igual que el servidor (sales-insights.ts). */
export function isoWeekOf(day) {
  const d = new Date(Date.parse(`${day}T00:00:00Z`));
  const dow = d.getUTCDay() || 7;
  d.setUTCDate(d.getUTCDate() + 4 - dow);
  const year = d.getUTCFullYear();
  const week = Math.ceil(((d.getTime() - Date.UTC(year, 0, 1)) / 86400_000 + 1) / 7);
  return `${year}-W${pad(week)}`;
}

const qs = (o) => {
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(o)) if (v !== undefined && v !== null && v !== "" && !(Array.isArray(v) && !v.length)) p.set(k, Array.isArray(v) ? v.join(",") : String(v));
  return p.toString();
};

/** Variación en % frente al periodo anterior (sin anterior no hay variación que pintar). */
function pctChange(cur, prev) {
  if (!prev) return null;
  return Math.round(((cur - prev) / Math.abs(prev)) * 1000) / 10;
}

const readLs = (key, fallback) => {
  try { const v = JSON.parse(localStorage.getItem(key)); return v && typeof v === "object" ? { ...fallback, ...v } : v ?? fallback; } catch { return fallback; }
};
const writeLs = (key, v) => { try { localStorage.setItem(key, JSON.stringify(v)); } catch { /* sin almacenamiento: no pasa nada */ } };

/** La etiqueta de un punto de la serie, en el idioma elegido. */
function bucketLabel(point, grain, lang, t) {
  const locale = lang === "en" ? "en-US" : "es";
  const bucket = point.bucket;
  if (grain === "hour") return new Date(2000, 0, 1, Number(bucket)).toLocaleTimeString(locale, { hour: "numeric" });
  if (grain === "year") return bucket;
  if (grain === "month") return new Date(`${bucket}-15T12:00:00`).toLocaleDateString(locale, { month: "short", year: "2-digit" });
  if (grain === "week") {
    const n = Number(bucket.split("-W")[1]);
    const d = point.start ? new Date(`${point.start}T12:00:00`).toLocaleDateString(locale, { day: "numeric", month: "short" }) : bucket;
    return t("adm.sb.week", { n, d });
  }
  return new Date(`${bucket}T12:00:00`).toLocaleDateString(locale, { day: "numeric", month: "short" });
}

/** ¿A dónde va lo vendido? Una sola barra que suma el total, con el importe de cada parte. */
function MoneySplit({ totals, m, t }) {
  const { lang } = useLang();
  const parts = [
    { key: "profit", color: COLOR_SECOND, value: totals.profit },
    { key: "cost", color: "#6366f1", value: totals.cost },
    { key: "commission", color: "#ea580c", value: totals.commission },
    { key: "fee", color: "#a16207", value: totals.fee },
    { key: "tax", color: "#94a3b8", value: totals.tax },
  ];
  const base = parts.reduce((s, p) => s + Math.max(0, p.value), 0);
  if (!base) return <div className="adm-nodata">{t("adm.chart.noData")}</div>;
  return (
    <>
      <div className="ins-split" role="img" aria-label={parts.map((p) => `${t(`adm.ins.part.${p.key}`)}: ${m(p.value)}`).join(", ")}>
        {parts.filter((p) => p.value > 0).map((p) => <i key={p.key} style={{ width: `${(p.value / base) * 100}%`, background: p.color }} />)}
      </div>
      <ul className="ins-split-legend">
        {parts.map((p) => (
          <li key={p.key}>
            <span><i style={{ background: p.color }} />{t(`adm.ins.part.${p.key}`)}</span>
            <b className={p.value < 0 ? "ins-neg" : ""}>{m(p.value)}</b>
            <small>{fmtPct(Math.round((p.value / base) * 100), { digits: 0, lang })}</small>
          </li>
        ))}
      </ul>
    </>
  );
}

/** Tabla densa de una dimensión: nombre, ventas, (ganancia/comisión), (margen), nº, unidades, peso; totales al pie. */
function DimTable({ by, rows, totals, label, m, t, second, hasWf, showMargin, canDrill, onDrill, focusKey, colorOf, inCompare, expanded, onExpand }) {
  const { lang } = useLang();
  // Las cabeceras ordenan (useSortable.js); sin orden elegido, como llegan (por la métrica mostrada, de mayor a menor).
  const sorted = useSortable(rows, { id: `sb-dim-${by}`, getters: { name: (r) => label(by, r) } });
  const visible = expanded ? sorted.rows : sorted.rows.slice(0, ROWS_PREVIEW);
  const dimLabel = t(`adm.board.by.${by}`);
  const H = {
    total: t("adm.board.kpi.total"), second: second === "profit" ? t(hasWf ? "adm.wf.grossProfitCol" : "adm.wf.legacyProfitCol") : second ? t(`adm.ins.metric.${second}`) : "", margin: t(hasWf ? "adm.wf.grossProfitPctCol" : "adm.wf.legacyProfitPctCol"),
    count: t("adm.board.kpi.count"), units: t("adm.board.units"), share: t("adm.board.share"),
  };
  const th = (col, text, align = "") => <SortTh col={col} sort={sorted.sort} onSort={sorted.toggle} align={align}>{text}</SortTh>;
  if (!rows.length) return <div className="adm-nodata">{t("adm.chart.noData")}</div>;
  return (
    <>
      <table className="adm-table responsive sb-table">
        <thead>
          <tr>
            {th("name", dimLabel)}{th("sales", H.total, "r")}
            {second && th(second, H.second, "r")}
            {showMargin && th("margin_pct", H.margin, "r")}
            {th("count", H.count, "r")}{th("units", H.units, "r")}{th("share", H.share, "r")}
          </tr>
        </thead>
        <tbody>
          {visible.map((r) => {
            const drill = canDrill(by, r);
            const focused = focusKey !== undefined && focusKey === r.key;
            return (
              <tr key={r.key ?? "none"} className={`${drill ? "drill" : ""} ${focused ? "on" : ""}`} onClick={drill ? () => onDrill(by, r) : undefined} title={drill ? t("adm.ins.drill") : undefined}>
                <td data-label={dimLabel} className="name">
                  {inCompare?.has(r.key) && <i className="sb-dot" style={{ background: colorOf(by, r.key, r.color) }} />}
                  <b>{label(by, r)}</b>
                  {drill && <Icon name="chevronRight" size={13} className="sb-go" />}
                </td>
                <td data-label={H.total} className="r">{m(r.sales)}</td>
                {second && <td data-label={H.second} className={`r ${r[second] < 0 ? "neg" : ""}`}>{m(r[second])}</td>}
                {showMargin && <td data-label={H.margin} className="r">{r.margin_pct === null ? "—" : fmtPct(r.margin_pct, { lang })}</td>}
                <td data-label={H.count} className="r">{r.count}</td>
                <td data-label={H.units} className="r">{r.units}</td>
                <td data-label={H.share} className="r">{fmtPct(r.share, { lang })}<span className="sb-share"><i style={{ width: `${Math.min(100, r.share)}%` }} /></span></td>
              </tr>
            );
          })}
        </tbody>
        <tfoot>
          <tr>
            <td data-label={dimLabel}>{t("adm.sb.total")}</td>
            <td data-label={H.total} className="r">{m(totals.sales)}</td>
            {second && <td data-label={H.second} className={`r ${totals[second] < 0 ? "neg" : ""}`}>{m(totals[second])}</td>}
            {showMargin && <td data-label={H.margin} className="r">{totals.margin_pct === null ? "—" : fmtPct(totals.margin_pct, { lang })}</td>}
            <td data-label={H.count} className="r">{totals.count}</td>
            <td data-label={H.units} className="r">{totals.units}</td>
            <td data-label={H.share} className="r">100 %</td>
          </tr>
        </tfoot>
      </table>
      {rows.length > ROWS_PREVIEW && <button type="button" className="btn-xs adm-noprint" onClick={() => onExpand(by, !expanded)}>{expanded ? t("adm.sb.showLess") : t("adm.sb.showAll", { n: rows.length })}</button>}
    </>
  );
}

/**
 * F14 en el panel: cuando el servidor trae la cascada (`waterfall`) en el total, el período anterior, cada punto de la serie y cada
 * fila de cada dimensión, la ganancia que se rotula es la «Ganancia bruta» de la cascada (ingreso neto − costo) y el costo es el de
 * la cascada: una sola cuenta con el Estado de resultados y el Ejecutivo. Si falta en cualquier punto no se mezcla: queda el
 * rótulo antiguo («antes de reserva») con las cifras antiguas, como antes. Sin cascada en el período anterior, esa comparación se omite. Devuelve `{ data, hasWf }`.
 */
function withCascade(d) {
  const has = (o) => Boolean(o?.waterfall) && o.waterfall.gross_profit != null;
  const dims = Object.values(d?.breakdowns || {}).flatMap((b) => b?.rows || []);
  if (!d || !has(d.totals) || !(d.series || []).every(has) || !dims.every(has) || !(d.rows || []).every(has)) return { data: d, hasWf: false };
  const gp = (o) => ({ ...o, profit: o.waterfall.gross_profit, margin_pct: o.waterfall.gross_profit_pct ?? null, cost: o.waterfall.cogs });
  const breakdowns = Object.fromEntries(Object.entries(d.breakdowns || {}).map(([k, b]) => [k, { ...b, rows: (b?.rows || []).map(gp) }]));
  return { data: { ...d, totals: gp(d.totals), previous: d.previous ? (has(d.previous) ? gp(d.previous) : { ...d.previous, profit: null, margin_pct: null, cost: null }) : d.previous, series: (d.series || []).map(gp), rows: (d.rows || []).map(gp), breakdowns }, hasWf: true };
}

/** Props: `go`/`tabs` (navegación) y `me` (GET /admin/team/me) para el filtro de tienda global; sin él se deduce del contexto del POS. */
export default function SalesBoard({ go, tabs = [], me }) {
  const { t, lang } = useLang();
  const { DESIGNS, MATERIALS, PHOTO, AR } = useAdminLensCatalog();
  const [ctx, setCtx] = useState(null);
  // Período y rango: los globales del panel (barra de filtros de AdminShell).
  const { from, to, label: periodLabelOf } = usePeriodFilter();
  const [f, setF] = useState({ payment_methods: [], categories: [], rx: "" });
  const [grain, setGrain] = useState(null); // null = la que convenga al periodo
  useEffect(() => { setGrain(null); }, [from, to]);
  const [focus, setFocus] = useState([]); // [{ by, key, label }]
  const [compareOn, setCompareOn] = useState(() => readLs(LS_COMPARE, false) === true);
  const [compareBy, setCompareBy] = useState("establishment");
  const [metric, setMetric] = useState("sales");
  const [open, setOpen] = useState(() => readLs(LS_OPEN, DEFAULT_OPEN));
  const [tab, setTab] = useState({ product: "product", lens: "lens_design", payment: "payment_method" });
  const [expanded, setExpanded] = useState({});
  const [moreFilters, setMoreFilters] = useState(false);
  const [sellerOptions, setSellerOptions] = useState(new Map());
  // El color sigue a la entidad: quien tuvo un color lo conserva al filtrar.
  const colors = useRef(new Map());
  const bodyRef = useRef(null);

  useEffect(() => { posContext().then(setCtx).catch(() => setCtx({ stores: [], payment_methods: [] })); }, []);
  useEffect(() => { writeLs(LS_OPEN, open); }, [open]);
  useEffect(() => { writeLs(LS_COMPARE, compareOn); }, [compareOn]);

  const focusOf = (by) => focus.find((x) => x.by === by);
  const filters = useMemo(() => {
    const extra = {};
    for (const x of focus) {
      if (x.by === "product" && x.key === "own_frame") extra.categories = ["own_frame"];
      else extra[FOCUS_PARAM[x.by]] = [x.key];
    }
    return { from, to, ...f, ...extra };
  }, [from, to, f, focus]);
  const query = useMemo(() => qs(filters), [filters]);

  // El alcance (rol, ganancia, comisión) llega con la respuesta; se guarda aparte porque decide las dimensiones que se piden.
  const [access, setAccess] = useState(null);
  const isSeller = access?.role === "seller";
  const moreStores = (ctx?.stores?.length || 0) > 1 || ctx?.is_admin;
  // El vendedor ve sus propias ventas: agrupar por vendedor, o por su única tienda, no le dice nada.
  const dims = useMemo(() => ALL_DIMS.filter((d) => !isSeller || (d !== "seller" && (d !== "establishment" || moreStores))), [isSeller, moreStores]);
  const mainBy = dims.includes(compareBy) ? compareBy : "product";
  const bys = useMemo(() => [mainBy, ...dims.filter((d) => d !== mainBy)].join(","), [mainBy, dims]);

  // Lecturas con useAdminQuery: mientras llega lo nuevo se ve lo anterior atenuado; sin dato, carga (nunca ceros).
  const insQ = useAdminQuery(`/admin/sales-analytics/insights?${query}&${qs({ grain, by: bys })}`, { ttl: 60_000 });
  const sumQ = useAdminQuery(`/admin/sales-analytics/summary?${query}`, { ttl: 60_000 });
  const { data: ins, hasWf } = useMemo(() => withCascade(insQ.data || null), [insQ.data]);
  const summary = sumQ.data || null;
  useEffect(() => { if (ins?.access) setAccess(ins.access); }, [ins]);
  const state = insQ.status === "error" && !ins ? "error" : insQ.loading && !ins ? "loading" : insQ.dim ? "loading" : "ok";
  const salesQ = useAdminQuery(`/admin/sales-analytics/sales?${query}`, { enabled: Boolean(open.sales), ttl: 60_000 });
  const sales = useMemo(() => salesQ.data?.sales || [], [salesQ.data]);
  // Los vendedores del desplegable salen de la propia respuesta; se acumulan para que al filtrar uno no desaparezcan los demás.
  useEffect(() => {
    const rows = ins?.breakdowns?.seller?.rows;
    if (!rows) return;
    setSellerOptions((prev) => {
      const next = new Map(prev);
      for (const r of rows) if (r.key) next.set(r.key, r.label || r.key);
      return next;
    });
  }, [ins]);

  const second = access?.profit ? "profit" : access?.commission ? "commission" : null;
  const shownMetric = metric === "sales" || !second ? "sales" : second;

  const m = (v) => money(v, "usd", lang);
  // El eje solo tiene sitio para "$1.5k": el formato compacto en español ("1 mil US$") no cabe.
  const compactMoney = (v) => {
    const abs = Math.abs(v);
    const n = abs >= 1e6 ? `${(abs / 1e6).toLocaleString(lang === "en" ? "en-US" : "es", { maximumFractionDigits: 1 })}M` : abs >= 1e3 ? `${(abs / 1e3).toLocaleString(lang === "en" ? "en-US" : "es", { maximumFractionDigits: 2 })}k` : String(Math.round(abs));
    return `${v < 0 ? "-" : ""}$${n}`;
  };
  const storeLabel = (id) => (id === "web" ? t("adm.board.web") : ctx?.stores.find((s) => s.id === id)?.code || id || "—");
  const L = (o) => (o ? o[lang] ?? o.es : null);
  const label = (by, r) => {
    if (r.key === null || r.key === undefined) return by === "seller" ? t("adm.ins.noSeller") : t("adm.board.none");
    switch (by) {
      case "establishment": return r.key === "web" ? t("adm.board.web") : r.label || storeLabel(r.key);
      case "seller": return r.label ? `${r.label} (${r.key})` : r.key;
      case "product": return r.key === "own_frame" ? t("adm.board.cat.own_frame") : r.label || r.key;
      case "category": return t(`adm.board.cat.${r.key}`);
      case "lens_design": return L(DESIGNS.find((d) => d.id === r.key)?.label) || r.key;
      case "lens_material": return L(MATERIALS.find((d) => d.id === r.key)?.label) || r.key;
      case "lens_photo": return L(PHOTO.find((d) => d.id === r.key)?.label) || r.key;
      case "lens_ar": return L([...(AR.sv || []), ...(AR.bifprog || [])].find((d) => d.id === r.key)?.label) || r.key;
      case "payment_method": return methodName(ctx?.payment_methods.find((x) => x.code === r.key), t, lang) || r.key;
      case "terminal": return ctx?.stores.flatMap((s) => s.terminals).find((x) => x.id === r.key)?.code || r.key;
      default: return r.key;
    }
  };
  const colorOf = (by, key, own) => {
    if (own) return own;
    if (key === "web") return COLOR_WEB;
    const id = `${by}:${key}`;
    if (!colors.current.has(id)) colors.current.set(id, SERIES_COLORS[[...colors.current.keys()].filter((k) => k.startsWith(`${by}:`)).length % SERIES_COLORS.length]);
    return colors.current.get(id);
  };

  const toggle = (k, v) => setF((x) => ({ ...x, [k]: x[k].includes(v) ? x[k].filter((y) => y !== v) : [...x[k], v] }));
  const setOpenOne = useCallback((id, v) => setOpen((o) => (o[id] === v ? o : { ...o, [id]: v })), []);
  const setFocusOne = (by, key, lbl) => setFocus((x) => (key === null || key === undefined || key === "" ? x.filter((y) => y.by !== by) : [...x.filter((y) => y.by !== by), { by, key, label: lbl }]));
  const canDrill = (by, r) => r.key !== null && r.key !== undefined && Boolean(FOCUS_PARAM[by]) && focusOf(by)?.key !== r.key;
  const drill = (by, r) => {
    if (!canDrill(by, r)) return;
    setFocusOne(by, r.key, label(by, r));
    let next = NEXT_SECTION[by];
    if (next === "seller" && isSeller) next = "product";
    if (next) setOpenOne(next, true);
  };

  const storeFocus = focusOf("establishment");
  const sellerFocus = focusOf("seller");
  // El filtro global del panel fija el foco de tienda (la online es «web» para la analítica); con
  // «Todas», el tablero sigue pudiendo bajar a una tienda desde su propia tabla.
  const who = me || (ctx ? { is_admin: ctx.is_admin, role: ctx.role } : undefined);
  const { storeId: globalStore, isAll: globalAll } = useStoreFilter(who);
  useEffect(() => {
    if (globalAll) setFocusOne("establishment", null);
    else setFocusOne("establishment", globalStore, storeLabel(globalStore));
  }, [globalStore, globalAll, ctx]); // eslint-disable-line react-hooks/exhaustive-deps
  const storeSlug = () => (storeFocus ? String(storeLabel(storeFocus.key)).replace(/[^\w-]+/g, "_") : "todas");

  const exportCsv = async () => {
    const s = getSession();
    const res = await fetch(`${ADMIN_API_URL}/admin/sales-analytics/export?${query}`, { headers: { Authorization: `Bearer ${s?.token}` } });
    const blob = await res.blob();
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `ventas_${storeSlug()}_${from}_${to}.csv`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  };

  const cur = ins?.totals;
  const prev = ins?.previous;
  const usedGrain = ins?.grain;
  const series = ins?.series || [];
  const labels = series.map((p) => bucketLabel(p, usedGrain, lang, t));
  // Cabeceras que ordenan (useSortable.js): la serie en orden cronológico salvo que se elija otra columna; las ventas sueltas, la más reciente arriba.
  const seriesSorted = useSortable(series, { id: "sb-series", deps: [usedGrain, lang], getters: { label: (p) => p.bucket } });
  const salesSorted = useSortable(sales, { id: "sb-sales", defaultKey: "sold_at", defaultDir: "desc", deps: [ctx, lang], getters: { store: (x) => (x.channel === "web" ? t("adm.board.web") : storeLabel(x.establishment_id)) } });
  const sth = (sorted, col, text, align = "") => <SortTh col={col} sort={sorted.sort} onSort={sorted.toggle} align={align}>{text}</SortTh>;
  const trendSeries = [
    { key: "sales", label: t("adm.board.kpi.total"), color: COLOR_SALES, values: series.map((p) => p.sales) },
    ...(second ? [{ key: second, label: t(`adm.ins.metric.${second}`), color: COLOR_SECOND, values: series.map((p) => p[second]) }] : []),
  ];
  const breakdowns = ins?.breakdowns || {};
  const rowsOf = (by) => [...(breakdowns[by]?.rows || [])].sort((a, b) => b[shownMetric] - a[shownMetric]);
  const compare = (breakdowns[mainBy]?.compare || []).map((c) => ({ key: c.key, label: label(mainBy, { key: c.key, label: c.label }), color: colorOf(mainBy, c.key, c.color), values: c[shownMetric] }));
  const inCompare = compareOn ? new Set(compare.map((c) => c.key)) : null;
  const bestBucket = series.reduce((best, p) => (p.sales > (best?.sales ?? 0) ? p : best), null);
  const useful = {
    hour: true,
    day: from !== to,
    week: isoWeekOf(from) !== isoWeekOf(to),
    month: from.slice(0, 7) !== to.slice(0, 7),
    year: from.slice(0, 4) !== to.slice(0, 4),
  };
  const otherFocus = focus.filter((x) => x.by !== "establishment" && x.by !== "seller");
  // Cabecera de sección: una pista y el total, como chips (visibles aunque esté plegada).
  const secSummary = (hint, total) => <>{hint ? <Chip value={hint} /> : null}<Chip value={total} /></>;
  const sectionTotal = (by) => (breakdowns[by] ? `${tPlural(t, "adm.sb.count", cur?.count ?? 0)}` : "");
  const printMeta = () => t("adm.sb.printMeta", { store: storeFocus ? storeFocus.label : t("adm.sb.allStores"), seller: sellerFocus ? sellerFocus.label : t("adm.sb.allSellers"), from: from, to: to });
  // Para el PDF se abre todo en el DOM (un <details> cerrado se clona sin cuerpo) y se cierra
  // de nuevo nada más clonar; el estado de React no cambia. Las ventas sueltas solo si ya se cargaron.
  const beforePrint = () => {
    const closed = [...(bodyRef.current?.querySelectorAll(".ux-sec-body[hidden]") || [])];
    closed.forEach((d) => { d.hidden = false; });
    return () => closed.forEach((d) => { d.hidden = true; });
  };

  // F4: la ganancia de este panel NO es la «Ganancia bruta» de la cascada (resta comisiones y cobro): se nombra con precisión.
  const gpOf = (o) => o?.profit;
  const gpPctOf = (o) => o?.margin_pct;
  const gpName = t(hasWf ? "adm.wf.grossProfit" : "adm.wf.legacyProfit");
  const gpPctName = t(hasWf ? "adm.wf.grossProfitPct" : "adm.wf.legacyProfitPct");
  // Excel: Resumen + Serie + una hoja por dimensión cargada, con sus totales.
  const xlsx = () => {
    if (!cur) return null;
    const kpi = (lbl, v, p) => ({ label: lbl, value: v, prev: p });
    const summaryRows = [
      kpi(t("adm.board.kpi.total"), cur.sales, prev.sales),
      kpi(t("adm.board.kpi.count"), cur.count, prev.count),
      kpi(t("adm.sb.kpi.units"), cur.units, prev.units),
      kpi(t("adm.board.kpi.avg"), cur.avg_ticket, prev.avg_ticket),
      ...(summary ? [kpi(t("adm.board.kpi.discount"), summary.current.discount, summary.previous?.discount)] : []),
      ...(access?.profit ? [kpi(t("adm.sb.kpi.cost"), cur.cost, prev.cost), kpi(t("adm.ins.part.fee"), cur.fee, prev.fee)] : []),
      ...(access?.commission ? [kpi(t("adm.sb.kpi.commission"), cur.commission, prev.commission)] : []),
      ...(access?.profit ? [kpi(gpName, gpOf(cur), gpOf(prev)), kpi(gpPctName, gpPctOf(cur), gpPctOf(prev))] : []),
    ];
    const numCols = (withMargin) => [
      { header: t("adm.board.kpi.total"), key: "sales", type: "money", width: 14 },
      ...(second ? [{ header: t(`adm.ins.metric.${second}`), key: second, type: "money", width: 14 }] : []),
      ...(withMargin && access?.profit ? [{ header: t("adm.ins.margin"), key: "margin_pct", type: "pct", width: 10 }] : []),
      { header: t("adm.board.kpi.count"), key: "count", type: "int", width: 11 },
      { header: t("adm.board.units"), key: "units", type: "int", width: 11 },
    ];
    const sheets = [
      {
        name: t("adm.sb.sheet.summary"),
        cols: [{ header: t("adm.sb.metricCol"), key: "label", width: 28 }, { header: t("adm.sb.valueCol"), key: "value", type: "number", width: 16 }, { header: t("adm.sb.prev"), key: "prev", type: "number", width: 16 }],
        rows: [{ label: t("adm.ins.period"), value: `${from} → ${to}`, prev: ins.previous_range ? `${ins.previous_range.from} → ${ins.previous_range.to}` : "" }, { label: t("adm.sb.store"), value: storeFocus ? storeFocus.label : t("adm.sb.allStores") }, { label: t("adm.sb.seller"), value: sellerFocus ? sellerFocus.label : t("adm.sb.allSellers") }, ...summaryRows],
      },
      {
        name: t("adm.sb.sheet.series"),
        cols: [{ header: t("adm.ins.period"), key: "label", width: 18 }, ...(usedGrain === "week" ? [{ header: t("adm.sb.weekStart"), key: "start", type: "date", width: 12 }] : []), ...numCols(false)],
        rows: series.map((p, i) => ({ ...p, label: labels[i] })),
        totals: { sales: cur.sales, [second || "_"]: second ? cur[second] : undefined, count: cur.count, units: cur.units },
        totalsLabel: t("adm.sb.total"),
      },
      ...dims.filter((by) => breakdowns[by]).map((by) => ({
        name: t(`adm.board.by.${by}`),
        cols: [{ header: t(`adm.board.by.${by}`), get: (r) => label(by, r), width: 34 }, ...numCols(true), { header: t("adm.board.share"), key: "share", type: "pct", width: 9 }],
        rows: rowsOf(by),
        totals: { sales: cur.sales, [second || "_"]: second ? cur[second] : undefined, margin_pct: cur.margin_pct, count: cur.count, units: cur.units, share: 100 },
        totalsLabel: t("adm.sb.total"),
      })),
    ];
    return { filename: `ventas_${storeSlug()}_${from}_${to}.xlsx`, sheets };
  };
  // PDF · Excel · CSV desde la barra global del panel (los mismos tres de antes).
  useRegisterExport(menuHandlers({ targetRef: bodyRef, title: `${t("adm.tab.salesboard")} · ${from} – ${to}`, name: "ventas", xlsx, onCsv: exportCsv, meta: printMeta, beforePrint }));

  // KpiRow: cinco cifras principales y «Ver más» con el resto (mismas cifras que la tira anterior).
  const dim = state === "loading" && Boolean(ins);
  const kd = (c, p, inverse = false) => { const v = pctChange(c, p); return v === null ? undefined : <Delta v={v} kind="pct" inverse={inverse} dim={dim} />; };
  // Toda cifra se abre en la ventana estándar (detail/): el desglose es el de «Ventas» del Ejecutivo para ESTA tienda y ESTE período.
  // Con un filtro propio (vendedor, producto, método de pago, categoría o receta) la cifra ya no es la general: sin desglose aproximado.
  const dt = useDetail({ me, go });
  // F15 (C): a 1280×720 las gráficas son 40 px más bajas (la pantalla baja de 1,82 a ≤ 1,8 ventanas); el texto no cambia.
  const short = useShortViewport();
  const ownFilter = Boolean(f.payment_methods.length || f.categories.length || f.rx || focus.some((x) => x.by !== "establishment"));
  const scope = { from, to, storeId: storeFocus ? storeFocus.key : globalAll ? "all" : globalStore, label: periodLabelOf(t) };
  const dc = (id, key, figure, raw, extra = {}) => dt.card({ id, key: ownFilter ? undefined : key, why: ownFilter ? t("adm.d.host.ownFilters") : extra.why, figure, raw, scope, ...extra });
  // F15 · las cifras que no existen en el Ejecutivo se desglosan con datos que el servidor ya manda (cada una cuadra al centavo o dice por qué no):
  //   Comisión → una fila por vendedor de `insights` (by=seller) · Saldo por cobrar → la lista «Dinero en la calle» (misma definición: lo que se debe hoy)
  //   Descuentos dados → las ventas con descuento (se leen AL ABRIR) · Deben las aseguradoras → `summary.insurance_rows` (contrato F16).
  const dCtx = detailContext(t, lang, { store: storeFocus ? storeFocus.label : t("adm.ex.scope.all"), label: periodLabelOf(t), from, to });
  const sellerRows = breakdowns.seller?.rows;
  const commissionCard = (title, delta) => (!isSeller && Array.isArray(sellerRows) && sellerRows.every((r) => r.commission != null)
    ? listCard(dt, {
      id: "commission", icon: "sellers", title, figure: <Money v={cur.commission} />, delta, context: dCtx, how: t("adm.d.how.sb.commission"), full: { tab: "sellers" }, raw: cur.commission,
      cols: [{ key: "s", label: t("adm.pb.seller"), cell: (r) => <b>{label("seller", r)}</b> }, { key: "v", label: t("adm.board.kpi.total"), align: "r", cell: (r) => <Money v={r.sales} /> }, { key: "c", label: title, align: "r", cell: (r) => <Money v={r.commission} /> }],
      rows: sellerRows, figures: sellerRows.map((r) => r.commission), listTitle: t("adm.d.sb.commission.list"), emptyTitle: t("adm.ins.noSeller"), rowKey: (r, i) => r.key ?? `n${i}`,
    })
    : plainCard(dt, { id: "commission", icon: "sellers", title, figure: <Money v={cur.commission} />, delta, context: dCtx, how: t("adm.d.how.sb.commission"), why: t("adm.d.why.sb.commission"), full: { tab: "sellers" } }));
  const balanceCard = (hint) => (isSeller
    ? dc("balance", "balance", <Money v={summary.balance_due} />, summary.balance_due, { hint })
    : dt.card({ id: "balance", icon: "hand", title: t("adm.board.kpi.balance"), figure: <Money v={summary.balance_due} />, hint, scope, context: dCtx, how: t("adm.d.how.sb.balance"), why: t("adm.d.why.sb.balance"), full: { tab: "pendingbalances" }, Body: BODY.balances, bodyProps: { expectCents: Math.round(summary.balance_due * 100) } }));
  const discountCard = () => dt.card({ id: "discount", lite: true, icon: "tag", title: t("adm.board.kpi.discount"), figure: <Money v={summary.current.discount} />, context: dCtx, how: t("adm.d.how.sb.discount"), why: t("adm.d.why.sb.discount"), full: { tab: "discountsvoids" }, Body: BODY.salesField, bodyProps: { query, field: "discount", raw: summary.current.discount, title: t("adm.board.kpi.discount"), emptyTitle: t("adm.d.sb.discount.none"), why: t("adm.d.why.sb.discount") } });
  const insuranceCard = () => {
    const rows = summary.insurance_rows;
    const base = { id: "insurance", icon: "security", title: t("adm.board.kpi.insurance"), figure: <Money v={summary.insurance_due} />, context: dCtx, how: t("adm.d.how.sb.insurance"), full: { tab: "possales" } };
    if (!Array.isArray(rows) || summary.insurance_rows_partial) return plainCard(dt, { ...base, why: Array.isArray(rows) ? t("adm.d.sb.insurance.partial") : t("adm.d.why.sb.insurance") });
    return listCard(dt, {
      ...base, raw: summary.insurance_due, rows, figures: rows.map((r) => r.amount_due), listTitle: t("adm.d.sb.insurance.list"), emptyTitle: t("adm.d.sb.insurance.none"), rowKey: (r) => r.claim_id,
      cols: [{ key: "i", label: t("adm.d.col.insurer"), cell: (r) => <b>{r.insurer}</b> }, { key: "n", label: t("adm.d.col.sale"), cell: (r) => r.number || (r.display_id ? `#${r.display_id}` : "—") }, { key: "a", label: t("adm.board.kpi.insurance"), align: "r", cell: (r) => <Money v={r.amount_due} /> }],
    });
  };
  const kpiItems = cur ? [
    { key: "sales", label: t("adm.board.kpi.total"), value: <Money v={cur.sales} dim={dim} />, delta: kd(cur.sales, prev.sales), ...dc("sales", "sales", <Money v={cur.sales} />, cur.sales, { delta: kd(cur.sales, prev.sales) }) },
    { key: "count", label: t("adm.board.kpi.count"), value: <span className="ux-num">{cur.count}</span>, delta: kd(cur.count, prev.count), ...dc("count", "count", String(cur.count), cur.count, { delta: kd(cur.count, prev.count) }) },
    { key: "avg", label: t("adm.board.kpi.avg"), value: <Money v={cur.avg_ticket} dim={dim} />, delta: kd(cur.avg_ticket, prev.avg_ticket), ...dc("avg", "ticket", <Money v={cur.avg_ticket} />, cur.avg_ticket, { delta: kd(cur.avg_ticket, prev.avg_ticket) }) },
    access?.profit ? { key: "profit", label: gpName, value: <Money v={gpOf(cur)} dim={dim} tone={gpOf(cur) < 0 ? "neg" : "none"} />, delta: kd(gpOf(cur), gpOf(prev)), ...dc("profit", "profit", <Money v={gpOf(cur)} />, gpOf(cur), { title: gpName, delta: kd(gpOf(cur), gpOf(prev)) }) }
      : access?.commission ? { key: "commission", label: isSeller ? t("adm.ins.metric.commission") : t("adm.sb.kpi.commission"), value: <Money v={cur.commission} dim={dim} />, delta: kd(cur.commission, prev.commission), ...commissionCard(isSeller ? t("adm.ins.metric.commission") : t("adm.sb.kpi.commission"), kd(cur.commission, prev.commission)) }
        : { key: "units", label: t("adm.sb.kpi.units"), value: <span className="ux-num">{cur.units}</span>, delta: kd(cur.units, prev.units), ...dc("units", "units", String(cur.units), cur.units, { delta: kd(cur.units, prev.units) }) },
    access?.profit ? { key: "margin", label: gpPctName, value: gpPctOf(cur) == null ? "—" : <Pct v={gpPctOf(cur)} dim={dim} />, hint: gpPctOf(prev) != null ? t("adm.board.vsPrev", { v: fmtPct(gpPctOf(prev)) }) : undefined, ...dc("margin", "margin", gpPctOf(cur) == null ? "—" : <Pct v={gpPctOf(cur)} />, gpPctOf(cur), { title: gpPctName }) }
      : summary ? { key: "balance", label: t("adm.board.kpi.balance"), value: <Money v={summary.balance_due} dim={dim} />, hint: t("adm.board.kpi.balanceHint"), ...balanceCard(t("adm.board.kpi.balanceHint")) }
        : { key: "units2", label: t("adm.sb.kpi.units"), value: <span className="ux-num">{cur.units}</span>, delta: kd(cur.units, prev.units), ...dc("units2", "units", String(cur.units), cur.units, { title: t("adm.sb.kpi.units"), delta: kd(cur.units, prev.units) }) },
    (access?.profit || access?.commission) && { key: "units", label: t("adm.sb.kpi.units"), value: <span className="ux-num">{cur.units}</span>, delta: kd(cur.units, prev.units), ...dc("units", "units", String(cur.units), cur.units, { delta: kd(cur.units, prev.units) }) },
    summary && { key: "discount", label: t("adm.board.kpi.discount"), value: <Money v={summary.current.discount} dim={dim} />, ...discountCard() },
    access?.profit && { key: "cost", label: t("adm.sb.kpi.cost"), value: <Money v={cur.cost} dim={dim} />, delta: kd(cur.cost, prev.cost, true), ...dc("cost", "cost", <Money v={cur.cost} />, cur.cost, { title: t("adm.sb.kpi.cost"), delta: kd(cur.cost, prev.cost, true) }) },
    access?.profit && access?.commission && { key: "commission", label: isSeller ? t("adm.ins.metric.commission") : t("adm.sb.kpi.commission"), value: <Money v={cur.commission} dim={dim} />, delta: kd(cur.commission, prev.commission, true), ...commissionCard(isSeller ? t("adm.ins.metric.commission") : t("adm.sb.kpi.commission"), kd(cur.commission, prev.commission, true)) },
    access?.profit && summary && { key: "balance", label: t("adm.board.kpi.balance"), value: <Money v={summary.balance_due} dim={dim} />, hint: t("adm.board.kpi.balanceHint"), ...balanceCard(t("adm.board.kpi.balanceHint")) },
    summary && !isSeller && { key: "insurance", label: t("adm.board.kpi.insurance"), value: <Money v={summary.insurance_due} dim={dim} />, ...insuranceCard() },
  ].filter(Boolean) : [];
  const tiles = cur && <KpiRow items={kpiItems} dim={dim} label={t("adm.tab.salesboard")} />;

  const tableProps = { totals: cur || {}, label, m, t, second, hasWf, showMargin: Boolean(access?.profit), canDrill, onDrill: drill, colorOf, inCompare, onExpand: (by, v) => setExpanded((x) => ({ ...x, [by]: v })) };
  const dimTable = (by) => <DimTable key={by} by={by} rows={rowsOf(by)} focusKey={focusOf(by)?.key} expanded={Boolean(expanded[by])} {...tableProps} inCompare={by === mainBy ? inCompare : null} />;
  const tabbed = (sec) => {
    const visibleDims = sec.dims.filter((d) => dims.includes(d));
    const current = visibleDims.includes(tab[sec.key]) ? tab[sec.key] : visibleDims[0];
    return (
      <>
        {visibleDims.length > 1 && <SubTabs items={visibleDims.map((d) => ({ key: d, label: t(`adm.board.by.${d}`) }))} value={current} onChange={(d) => setTab((x) => ({ ...x, [sec.key]: d }))} />}
        {dimTable(current)}
      </>
    );
  };
  // Dentro de un <summary>: el clic no debe abrir ni cerrar el acordeón.
  const metricSwitch = second && (
    <span className="adm-range adm-noprint" role="group" aria-label={t("adm.ins.metric")} onClick={(e) => { e.preventDefault(); e.stopPropagation(); }}>
      <button type="button" className={shownMetric === "sales" ? "on" : ""} onClick={() => setMetric("sales")}>{t("adm.board.kpi.total")}</button>
      <button type="button" className={shownMetric === second ? "on" : ""} onClick={() => setMetric("second")}>{t(`adm.ins.metric.${second}`)}</button>
    </span>
  );

  return (
    <div className="adm-section pos sb-root">
      <PageHeader title={t("adm.tab.salesboard")} subtitle={t(isSeller ? "adm.ins.subSeller" : "adm.ins.sub")} help={{ topic: "salesboard.what" }} />

      {/* Tienda, período, rango y exportar están en la barra global del panel (AdminShell);
          aquí solo lo propio del tablero: la granularidad de la serie, el vendedor,
          comparar, los filtros finos y los focos activos. */}
      <div className={`sb-bar adm-noprint ${state === "loading" ? "busy" : ""}`}>
        <div className="adm-range" role="group" aria-label={t("adm.ins.seeBy")}>
          {GRAINS.map((g) => <button key={g} type="button" className={usedGrain === g ? "on" : ""} disabled={!useful[g]} title={useful[g] ? undefined : t("adm.ins.grainNotUseful")} onClick={() => setGrain(g)}>{t(`adm.ins.grain.${g}`)}</button>)}
        </div>
        <HelpTip topic="salesboard.grain" />
        {moreStores && globalAll && storeFocus && (
          <button type="button" className="adm-chip neutral" onClick={() => setFocusOne("establishment", null)} aria-label={t("adm.ins.removeFocus", { label: storeFocus.label })} title={t("adm.ins.removeFocus", { label: storeFocus.label })}>
            {t("adm.board.by.establishment")}: {storeFocus.label} <Icon name="close" size={11} />
          </button>
        )}
        {!isSeller && (
          <select value={sellerFocus?.key ?? ""} aria-label={t("adm.sb.seller")} title={t("adm.sb.seller")} onChange={(e) => setFocusOne("seller", e.target.value, e.target.value ? `${sellerOptions.get(e.target.value) || e.target.value} (${e.target.value})` : "")}>
            <option value="">{t("adm.sb.allSellers")}</option>
            {[...sellerOptions.entries()].sort((a, b) => a[1].localeCompare(b[1])).map(([code, name]) => <option key={code} value={code}>{name === code ? code : `${name} (${code})`}</option>)}
            {sellerFocus && !sellerOptions.has(sellerFocus.key) && <option value={sellerFocus.key}>{sellerFocus.label}</option>}
          </select>
        )}
        <label className="sb-toggle" title={t("adm.sb.compareHint")}>
          <input type="checkbox" checked={compareOn} onChange={(e) => setCompareOn(e.target.checked)} />{t("adm.sb.compare")}
        </label>
        <button type="button" className={`btn-xs ${moreFilters || f.payment_methods.length || f.categories.length || f.rx ? "primary" : ""}`} onClick={() => setMoreFilters((v) => !v)} aria-expanded={moreFilters}><Icon name="filter" size={13} /> {t("adm.sb.moreFilters")}</button>
        {(otherFocus.length > 0 || focus.length > 0) && (
          <span className="sb-focus">
            {otherFocus.map((x) => (
              <button key={x.by} type="button" className="adm-chip neutral" onClick={() => setFocusOne(x.by, null)} aria-label={t("adm.ins.removeFocus", { label: x.label })} title={t("adm.ins.removeFocus", { label: x.label })}>
                {t(`adm.board.by.${x.by}`)}: {x.label} <Icon name="close" size={11} />
              </button>
            ))}
            <button type="button" className="btn-xs" onClick={() => setFocus([])}>{t("adm.ins.clearFocus")}</button>
          </span>
        )}
        {moreFilters && (
          <div className="sb-more">
            <span className="sb-chips"><b>{t("adm.board.payment")}</b>
              {(ctx?.payment_methods || []).map((pm) => <button key={pm.code} type="button" className={f.payment_methods.includes(pm.code) ? "on" : ""} onClick={() => toggle("payment_methods", pm.code)}>{methodName(pm, t, lang)}</button>)}
            </span>
            <span className="sb-chips"><b>{t("adm.board.category")}</b>
              {["frame", "case", "own_frame"].map((c) => <button key={c} type="button" className={f.categories.includes(c) ? "on" : ""} onClick={() => toggle("categories", c)}>{t(`adm.board.cat.${c}`)}</button>)}
            </span>
            <span className="sb-chips"><b>{t("adm.board.rx")}</b>
              <select value={f.rx} aria-label={t("adm.board.rx")} onChange={(e) => setF((x) => ({ ...x, rx: e.target.value }))}>
                <option value="">{t("adm.board.any")}</option><option value="1">{t("adm.board.withRx")}</option><option value="0">{t("adm.board.withoutRx")}</option>
              </select>
            </span>
          </div>
        )}
      </div>

      {state === "error" && <ErrorState error={insQ.error} onRetry={insQ.retry} />}
      {insQ.stale && ins && <ErrorState stale error={insQ.error} onRetry={insQ.retry} compact />}
      {state === "loading" && !ins && <><Skeleton kind="kpi" count={5} /><Skeleton kind="row" rows={6} /></>}
      {ins?.truncated && <div className="adm-demo-banner"><Icon name="alert" size={15} /> {t("adm.ins.truncated")}</div>}
      {access?.profit && ins.cost_rules_missing && (
        <div className="adm-demo-banner">
          <Icon name="alert" size={15} /> {t("adm.ins.noCosts")}
          {tabs.includes("costs") && <button type="button" className="btn-xs" onClick={() => go?.("costs")}>{t("adm.ins.defineCosts")}</button>}
        </div>
      )}
      {access?.profit && !ins.cost_rules_missing && ins.missing_cost_lines > 0 && (
        <div className="adm-demo-banner">
          <Icon name="alert" size={15} /> {t("adm.ins.missingCosts", { n: ins.missing_cost_lines })}
          {tabs.includes("costs") && <button type="button" className="btn-xs" onClick={() => go?.("costs")}>{t("adm.ins.defineCosts")}</button>}
        </div>
      )}

      {cur && (
        <div className={`ins-body ${state === "loading" ? "busy" : ""}`} aria-busy={state === "loading"} ref={bodyRef}>
          {tiles}
          {dt.render()}

          {cur.count > 0 && bestBucket && (
            <ul className="sb-notes">
              <li><Icon name="sparkles" size={14} /> {t(`adm.ins.best.${usedGrain}`, { label: bucketLabel(bestBucket, usedGrain, lang, t), v: m(bestBucket.sales) })}</li>
            </ul>
          )}

          <div className="sb-accs">
            <Section collapsible icon="trendUp" title={t(`adm.ins.trend.${second || "sales"}.${usedGrain}`)} summary={secSummary(t("adm.sb.buckets", { n: series.length }), m(cur.sales))} open={Boolean(open.series)} onToggle={(v) => setOpenOne("series", v)} actions={metricSwitch}>
              {usedGrain === "hour" && <p className="adm-sub">{t("adm.ins.hourHint")}</p>}
              <div className="sb-two">
                <div>
                  <TrendChart labels={labels} series={trendSeries} format={m} axisFormat={compactMoney} height={short ? 190 : 230} tipExtra={(i) => [t("adm.ins.tipCount", { n: series[i].count, units: series[i].units })]} />
                  {compareOn && compare.length > 1 && series.length > 1 && (
                    <>
                      <div className="sb-acc-tools">
                        <span>{t("adm.sb.compareBy")}</span>
                        <select value={mainBy} aria-label={t("adm.sb.compareBy")} onChange={(e) => setCompareBy(e.target.value)}>
                          {dims.map((d) => <option key={d} value={d}>{t(`adm.board.by.${d}`)}</option>)}
                        </select>
                        <span>{t("adm.ins.compare", { n: compare.length })}</span>
                      </div>
                      <TrendChart labels={labels} series={compare} format={m} axisFormat={compactMoney} forceLines height={short ? 180 : 220} />
                    </>
                  )}
                </div>
                <details className="sb-tbl-fold">
                  <summary>{t("adm.f11b.sb.table", { n: series.length })}</summary>
                  <div className="adm-table-wrap">
                  <table className="adm-table sb-table">
                    <thead><tr>{sth(seriesSorted, "label", t("adm.ins.period"))}{sth(seriesSorted, "sales", t("adm.board.kpi.total"), "r")}{second && sth(seriesSorted, second, t(`adm.ins.metric.${second}`), "r")}{sth(seriesSorted, "count", t("adm.board.kpi.count"), "r")}{sth(seriesSorted, "units", t("adm.board.units"), "r")}</tr></thead>
                    <tbody>
                      {seriesSorted.rows.map((p) => (
                        <tr key={p.bucket}>
                          <td title={usedGrain === "week" ? t("adm.sb.weekLong", { n: Number(p.bucket.split("-W")[1]), d: p.start }) : undefined}>{bucketLabel(p, usedGrain, lang, t)}</td>
                          <td className="r">{m(p.sales)}</td>
                          {second && <td className={`r ${p[second] < 0 ? "neg" : ""}`}>{m(p[second])}</td>}
                          <td className="r">{p.count}</td><td className="r">{p.units}</td>
                        </tr>
                      ))}
                    </tbody>
                    <tfoot><tr><td>{t("adm.sb.total")}</td><td className="r">{m(cur.sales)}</td>{second && <td className="r">{m(cur[second])}</td>}<td className="r">{cur.count}</td><td className="r">{cur.units}</td></tr></tfoot>
                  </table>
                  </div>
                </details>
              </div>
            </Section>

            {SECTIONS.filter((sec) => sec.dims.some((d) => dims.includes(d))).map((sec) => (
              <Section key={sec.key} collapsible icon={sec.icon} title={t(`adm.sb.sec.${sec.key}`)} summary={secSummary(sectionTotal(sec.dims[0]), m(cur[shownMetric]))} open={Boolean(open[sec.key])} onToggle={(v) => setOpenOne(sec.key, v)}>
                {tabbed(sec)}
              </Section>
            ))}

            {access?.profit && (
              <Section collapsible icon="wallet" title={t("adm.ins.split")} summary={secSummary(t("adm.ins.marginOf", { pct: cur.margin_pct ?? 0 }), m(cur.profit))} open={Boolean(open.split)} onToggle={(v) => setOpenOne("split", v)}>
                <p className="adm-sub">{t("adm.ins.profitHint")}</p>
                <MoneySplit totals={cur} m={m} t={t} />
              </Section>
            )}

            <Section collapsible icon="receipt" title={focus.length ? t("adm.board.salesOf", { label: focus.map((x) => x.label).join(" · ") }) : t("adm.sb.sec.sales")} summary={secSummary(t("adm.sb.count", { n: cur.count }), m(cur.sales))} open={Boolean(open.sales)} onToggle={(v) => setOpenOne("sales", v)}>
              {open.sales && salesQ.loading && !salesQ.data && <Skeleton kind="row" rows={4} />}
              {open.sales && salesQ.status === "error" && <ErrorState error={salesQ.error} onRetry={salesQ.retry} compact />}
              <table className="adm-table responsive sb-table">
                <thead><tr>{sth(salesSorted, "number", t("adm.pos.sales.number"))}{sth(salesSorted, "sold_at", t("adm.pos.sales.when"))}{sth(salesSorted, "store", t("adm.pos.store"))}{sth(salesSorted, "seller_code", t("adm.pos.sales.seller"))}{sth(salesSorted, "items", t("adm.board.items"))}{sth(salesSorted, "total", t("adm.board.kpi.total"), "r")}</tr></thead>
                <tbody>
                  {salesSorted.rows.map((s) => (
                    <tr key={s.order_id}>
                      <td data-label={t("adm.pos.sales.number")}><b>{s.number || t("adm.board.web")}</b></td>
                      <td data-label={t("adm.pos.sales.when")}>{new Date(s.sold_at).toLocaleString(lang === "en" ? "en-US" : "es-US", { dateStyle: "short", timeStyle: "short" })}</td>
                      <td data-label={t("adm.pos.store")}>{s.channel === "web" ? t("adm.board.web") : storeLabel(s.establishment_id)}</td>
                      <td data-label={t("adm.pos.sales.seller")}>{s.seller_code || "—"}</td>
                      <td data-label={t("adm.board.items")} className="name"><small>{s.items.replace(/own_frame/g, t("adm.pos.own.tag"))}</small></td>
                      <td data-label={t("adm.board.kpi.total")} className="r">{m(s.total)}</td>
                    </tr>
                  ))}
                  {sales.length === 0 && !salesQ.loading && <tr><td colSpan="6" className="full"><div className="adm-nodata">{t("adm.chart.noData")}</div></td></tr>}
                </tbody>
                {sales.length > 0 && <tfoot><tr><td data-label={t("adm.pos.sales.number")} colSpan="5">{t("adm.sb.total")}</td><td data-label={t("adm.board.kpi.total")} className="r">{m(sales.reduce((s, x) => s + Number(x.total || 0), 0))}</td></tr></tfoot>}
              </table>
            </Section>
          </div>
        </div>
      )}
    </div>
  );
}
