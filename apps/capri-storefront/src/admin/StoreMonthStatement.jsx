// Dónde se usa: pestaña «Estado de cuenta» de /admin → vista «Estado mensual» (StoreStatement.jsx).
// El estado mensual de UNA tienda (GET /admin/store-costs/statement?store=&month=): tarjetas resumen, el estado de
// resultados devengado con el costo de lo vendido por tipo y los gastos fijos por categoría, los pagos del mes
// (caja) y el cuadro de prorrateo y amortización. TODA cifra la calcula el servidor; aquí solo se pinta.
//
// Tienda y mes: los selectores de esta pantalla escriben en los filtros GLOBALES del panel (tienda activa y período),
// así que la barra de arriba y la pantalla dicen siempre lo mismo. Lectura con la caché del panel (adminGet): al volver
// se pinta al instante y se refresca por detrás; nada se pinta como cero mientras no llega el dato (esqueleto), el dato
// anterior se atenúa mientras se pide otro y un fallo ofrece «Reintentar».
// PDF/impresión (hoja carta con cabecera, pie y numeración) y CSV se registran en la barra global (useRegisterExport).
//
// F4 (5-dic-2026): el estado de resultados se pinta con la tabla ÚNICA del panel (ui/StatementTable.jsx: subtotal = una raya,
// total = raya doble, negativos entre paréntesis, cifras tabulares) y los nombres de cada línea son los de la cascada
// canónica (`adm.wf.*` = `adm.sms.r.*`, los mismos de Resultado por tienda y Rentabilidad). Las cifras NO cambiaron: salen
// del documento del servidor tal cual. Un solo formato de porcentaje (ui/format.js). Debajo del estado, la banda
// «Cuadra ✔» (ReconcileBand) sobre la misma tienda y los mismos meses.
//
// F10 (6-dic-2026) «Mes abierto y ticket atrasado» · LOS MESES NO SE CONGELAN (dueño, 6-dic-2026: «los meses, los cierres de mes o
// el reporte del mes sí tiene que poder modificarse […] hay que facilitar la inserción del ticket de venta en el mes que
// corresponde»). Este estado se recalcula siempre: no hay «cierre de mes» ni nada que bloquee. Cambios de esta pantalla:
//   · «Agregar ticket atrasado» (AddLateTicketButton.jsx) en la cabecera: abre Nueva venta con el último día del mes mostrado.
//     Pide una tienda concreta (con «Consolidado» pide elegirla en los chips de arriba).
//   · «Mes abierto»: insignia junto al título con su ayuda (las cifras cambian si se agrega o anula una venta del mes).
//   · «Entradas posteriores al mes» (LateEntriesSection.jsx): el rastro de lo que entró después de terminar el mes
//     (`late_entries` del servidor; solo lectura e informativo: no cambia ninguna cifra de este estado).
// F11 (6-dic-2026): los grupos de gasto del estado de resultados nacen plegados (se ve cada total; un clic abre las partidas).
// ── Mapa del módulo (FD · 6-dic-2026 · F11b) ──
// Lee: GET /admin/pos/context (rutas detectadas en el código; las de lectura pasan por useAdminQuery/adminCache)
// Usa: AddLateTicketButton.jsx, LateEntriesSection.jsx, ui/useLazySalePanel.jsx, CostBreakdown.jsx, GlobalFilterBar.jsx, Reconcile.jsx, StoreAccounts.jsx, StoreFilter.jsx, adminApi.js,
//      adminCache.js, adminOrders.js, exportUtils.js y 9 más
// Estilos: store-month-statement.css
// Lo usan: StoreStatement.jsx
// Regla: T21: estado de resultados mensual por tienda con las cuentas 4100…7900; costos de proveedor, celda,
//        Tratamientos y reglas por venta salen del servidor (store-month-statement.ts).
import { useCallback, useEffect, useMemo, useState } from "react";
import { useLang } from "../i18n/LanguageContext.jsx";
import Icon from "./icons.jsx";
import { money } from "./adminOrders.js";
import { adminGet } from "./adminApi.js";
import { useRefreshBump } from "./adminCache.js";
import { posContext } from "./posApi.js";
import { useStoreFilter } from "./StoreFilter.jsx";
import { usePeriodFilter } from "./periodStore.js";
import { useRegisterExport } from "./GlobalFilterBar.jsx";
import { downloadText, printHtml as printDocument, rowsToCsv } from "./exportUtils.js";
import CostBreakdown from "./CostBreakdown.jsx";
import AddLateTicketButton from "./AddLateTicketButton.jsx";
import LateEntriesSection from "./LateEntriesSection.jsx";
import HelpTip from "./HelpTip.jsx";
import { Badge, ErrorState } from "./ui/index.js";
import { useLazySalePanel } from "./ui/useLazySalePanel.jsx";
import { fmtPct, tPlural } from "./ui/format.js";
import { TENANT } from "../config/tenant.js";
import { acc, cardLines, categoryLabel, csvOf, dayText, itemName, monthLabel, originalText, pctText, periodText, printDoc, resultRows, scopeName, shortDay } from "./storeMonthStatementModel.js";
import { BODY } from "./detail/registry.jsx";
import { detailContext, useDetail } from "./detail/DetailHost.jsx";
import { defaultColorForStore } from "./useStoreTheme.js";
import StoreAccounts from "./StoreAccounts.jsx";
import { ReconcileBand } from "./Reconcile.jsx";
import { StatementTable } from "./ui/index.js";
import AffiliatesStatement from "./AffiliatesStatement.jsx";
import "./store-month-statement.css";

const PATH = "/admin/store-costs/statement";
const TTL = 60_000;
const pad = (n) => String(n).padStart(2, "0");
const thisMonth = () => { const d = new Date(); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}`; };
const monthEnd = (ym) => { const [y, mo] = ym.split("-").map(Number); return `${ym}-${pad(new Date(y, mo, 0).getDate())}`; };
const shiftMonth = (ym, n) => { const [y, mo] = ym.split("-").map(Number); const d = new Date(y, mo - 1 + n, 1); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}`; };

/** Flecha, signo y texto de una variación: nunca solo color. `bad` = subir es malo (costos). */
function Delta({ x, t, m, bad = false, pctOnly = false, word }) {
  if (!x || x.prev === undefined || x.variation_pct === null || x.variation_pct === undefined) {
    return <span className="sms-delta none">{x && x.variation === 0 && x.prev === 0 ? t("adm.sms.same") : t("adm.sms.noPrev")}</span>;
  }
  const up = x.variation > 0;
  const flat = x.variation === 0;
  const good = flat ? null : bad ? !up : up;
  return (
    <span className={`sms-delta ${flat ? "flat" : good ? "good" : "bad"}`}>
      <span aria-hidden="true">{flat ? "▬" : up ? "▲" : "▼"}</span>
      <b>{flat ? fmtPct(0) : `${up ? "+" : "−"}${fmtPct(Math.abs(x.variation_pct))}`}</b>
      {!pctOnly && <i>{word || t("adm.sms.vsPrev")}</i>}
    </span>
  );
}

/** Una tarjeta de cifra del estado. Con `onOpen` (F13b) es un botón que abre su ventana de detalle (mismo indicio «ver detalle» que el resto del panel). */
function Card({ label, value, sub, delta, tone = "", strong = false, testid, onOpen }) {
  const cls = `sms-card ${tone} ${strong ? "strong" : ""}`;
  const inner = (<><small>{label}</small><b className="num">{value}</b>{sub && <span className="sms-card-sub">{sub}</span>}{delta}</>);
  return onOpen
    ? <button type="button" className={`${cls} ux-openable`} data-testid={testid} data-open-key="1" aria-haspopup="dialog" onClick={onOpen}>{inner}<span className="ux-open-hint" aria-hidden="true"><Icon name="arrowUpRight" size={12} /></span></button>
    : <div className={cls} data-testid={testid}>{inner}</div>;
}

function Skeleton() {
  return (
    <div className="sms-skel" aria-busy="true" aria-live="polite" data-testid="sms-skeleton">
      <span className="adm-sr">…</span>
      <div className="sms-cards">{Array.from({ length: 8 }, (_, i) => <div key={i} className="sms-card skel"><i /><i /><i /></div>)}</div>
      {[0, 1, 2].map((i) => <div key={i} className="sms-block"><div className="skel-line w40" />{Array.from({ length: 5 }, (_, j) => <div key={j} className="skel-line" />)}</div>)}
    </div>
  );
}

const TABS = ["state", "accounts", "payments", "schedule"];
const MAX_MONTHS = 12;
const readTab = () => { try { const v = localStorage.getItem("adm_sms_tab"); return TABS.includes(v) ? v : "state"; } catch { return "state"; } };
// F11b: «Ver detalle línea por línea» (las líneas, las partidas y el total gris); la preferencia se recuerda por persona.
const readDetail = () => { try { return localStorage.getItem("adm.sms.detail") === "1"; } catch { return false; } };
const saveDetail = (v) => { try { localStorage.setItem("adm.sms.detail", v ? "1" : "0"); } catch { /* sin almacenamiento */ } };
const SUMMARY_KINDS = new Set(["section", "sub", "total", "key"]);
const saveTab = (v) => { try { localStorage.setItem("adm_sms_tab", v); } catch { /* sin almacenamiento: la pestaña no se recuerda */ } };

/**
 * Componente React `StoreMonthStatement`. Props: me, go. El contexto, los datos y las reglas están en la
 * cabecera de este archivo.
 */
export default function StoreMonthStatement({ me, go }) {
  const { t, lang } = useLang();
  const m = useCallback((v) => money(Number(v) || 0, "usd", lang), [lang]);
  const [ctx, setCtx] = useState(null);
  // F13b: si la lista de tiendas FALLÓ no es «ninguna tienda»: error con «Reintentar» (vuelve a pedirla).
  const [ctxTry, setCtxTry] = useState(0);
  const [ctxFailed, setCtxFailed] = useState(false);
  useEffect(() => { posContext().then((r) => { setCtx(r); setCtxFailed(false); }).catch(() => { setCtx({ stores: [] }); setCtxFailed(true); }); }, [ctxTry]);
  const who = me || (ctx ? { is_admin: ctx.is_admin, role: ctx.role } : undefined);
  const salePanel = useLazySalePanel({ me: who, ctx });
  const dt = useDetail({ me: who, go });
  const sf = useStoreFilter(who);
  const per = usePeriodFilter();
  const stores = useMemo(() => (ctx?.stores || []).filter((s) => s.id).map((s) => ({ ...s, color: s.color || defaultColorForStore(s.name) })), [ctx]);
  // Alcance: «all» = consolidado (la suma de las tiendas de la persona) o una tienda. Parte de la tienda del filtro global.
  const [pick, setPick] = useState(null);
  const globalStore = sf.establishmentId && stores.find((s) => s.id === sf.establishmentId)?.id;
  const scope = pick && (pick === "all" ? stores.length > 1 : stores.some((s) => s.id === pick)) ? pick : globalStore || (stores.length > 1 ? "all" : stores[0]?.id || "");
  const store = scope;
  const maxMonth = thisMonth();
  const globalMonth = String(per.to || "").slice(0, 7) || maxMonth;
  const [mode, setMode] = useState("month");
  const [rng, setRng] = useState(() => ({ from: shiftMonth(maxMonth, -2), to: maxMonth }));
  const clampMonth = (ym) => (ym > maxMonth ? maxMonth : ym);
  const month = clampMonth(globalMonth);
  const setMonth = (ym) => { if (/^\d{4}-\d{2}$/.test(ym) && ym <= maxMonth) per.setRange(`${ym}-01`, monthEnd(ym), { explicit: true }); };
  const span = mode === "month" ? { from: month, to: month } : mode === "year" ? { from: `${maxMonth.slice(0, 4)}-01`, to: maxMonth } : { from: rng.from, to: rng.to };
  const setRange = (k, v) => {
    if (!/^\d{4}-\d{2}$/.test(v)) return;
    setRng((r) => {
      let { from, to } = { ...r, [k]: clampMonth(v) };
      if (k === "from" && from > to) to = from;
      if (k === "to" && to < from) from = to;
      if (shiftMonth(from, MAX_MONTHS - 1) < to) { if (k === "from") to = shiftMonth(from, MAX_MONTHS - 1); else from = shiftMonth(to, -(MAX_MONTHS - 1)); }
      return { from, to };
    });
  };
  const [tab, setTab] = useState(readTab);
  const pickTab = (v) => { setTab(v); saveTab(v); };
  const multi = span.from !== span.to;

  const [data, setData] = useState(null);
  const [state, setState] = useState("idle");
  const [tick, setTick] = useState(0);
  const [rev, bumpRev, isSilent] = useRefreshBump();
  useEffect(() => {
    if (!store) return undefined;
    let on = true;
    const silent = isSilent(rev);
    if (!silent) setState("loading");
    adminGet(PATH, { query: { store, from: span.from, to: span.to }, ttl: TTL, force: tick > 0 && !silent, onFresh: () => on && bumpRev() })
      .then((d) => { if (on) { setData(d); setState("ok"); } })
      .catch(() => { if (on) setState("error"); });
    return () => { on = false; };
  }, [store, span.from, span.to, tick, rev]); // eslint-disable-line react-hooks/exhaustive-deps

  const [wide, setWide] = useState(false);
  const [detail, setDetail] = useState(readDetail);
  const flipDetail = () => setDetail((d) => { saveDetail(!d); return !d; });
  const [closed, setClosed] = useState({});
  const [showNone, setShowNone] = useState(false);
  const loading = (state === "loading" || state === "idle") && !data;
  const failed = state === "error" && !data;
  const refreshing = state === "loading" && Boolean(data);
  const retry = () => setTick((n) => n + 1);
  const [accExport, setAccExport] = useState(null);

  // ── exportar (el documento de la pestaña «Estado»; «Por partida» registra el suyo) ──
  const doPrint = useCallback(() => {
    if (!data) return;
    const { html, css } = printDoc(data, { t, m, lang, brand: TENANT.name });
    printDocument({ html, css, lang, stores: data.meta.scope?.consolidated ? "all" : data.meta.store, title: `${TENANT.name} — ${t("adm.sms.exp.title")} ${scopeName(data, t)} ${periodText(data, lang)}` });
  }, [data, t, m, lang]);
  const fileKey = data ? `${data.meta.scope?.consolidated ? "consolidado" : data.meta.store.code}-${span.from === span.to ? span.from : `${span.from}_${span.to}`}` : "";
  const doCsv = useCallback(() => {
    if (!data) return;
    downloadText(`estado-mensual-${fileKey}.csv`, rowsToCsv(Array.from({ length: 6 }, (_, i) => [String(i), (r) => r[i]]), csvOf(data, t, m, lang)));
  }, [data, t, m, lang, fileKey]);
  useRegisterExport(tab === "accounts" && accExport ? accExport : data ? { pdf: doPrint, csv: doCsv, label: t("adm.sms.exp.title") } : null);

  const head = data?.meta;
  const rows = useMemo(() => (data ? resultRows(data, t, m) : []), [data, t, m]);
  // Las filas de la tabla única: el documento del servidor, ordenado por resultRows(); aquí solo se arman las celdas.
  const statementRows = useMemo(() => {
    if (!data) return [];
    const sName = store === "all" ? "" : store;
    return rows.map((r, i) => {
      if (r.kind === "section") return { key: `s${i}`, kind: "section", label: r.label };
      const money$ = r.a === undefined ? "" : acc(r.a, m);
      const cogsBtn = r.cogs || r.type ? (
        <CostBreakdown from={`${span.from}-01`} to={monthEnd(span.to)} store={sName} expected={r.cogs ? data.cogs.total.amount : null} title={`${t("adm.cb.title")} · ${span.from === span.to ? span.from : `${span.from} – ${span.to}`}`}>{money$}</CostBreakdown>
      ) : money$;
      const plain = r.kind === "item";
      const cells = { a: r.kind === "group" ? money$ : cogsBtn, p: plain ? "" : pctText(r.pct), prev: plain || r.prev === undefined ? "" : acc(r.prev, m), v: plain ? "" : varText(r, m) };
      if (!detail && !SUMMARY_KINDS.has(r.kind)) return null; // F11b: resumen = secciones, subtotales y totales; el resto, tras «Ver detalle»
      const open = closed[r.key] === false; // F11: los grupos de gasto nacen plegados (su total se ve); «false» = el usuario lo abrió
      if (r.kind === "item" && closed[r.group] !== false) return null;
      return {
        key: `r${i}`, kind: r.kind, label: r.label, note: r.note, bar: r.type && r.share !== undefined && r.share !== null ? r.share : null, cells,
        toggle: r.kind === "group" ? { open, onToggle: () => setClosed((c) => ({ ...c, [r.key]: open })), label: t("adm.sms.expandGroup", { g: r.label }) } : undefined,
      };
    }).filter(Boolean);
  }, [data, rows, closed, detail, store, span.from, span.to, m, t]); // eslint-disable-line react-hooks/exhaustive-deps
  const prevWord = multi ? t("adm.sms.vsPrevPeriod") : t("adm.sms.vsPrev");

  return (
    <div className="sms-root" data-testid="store-month-statement">
      <div className="sms-top">
        <div>
          <h2>{t("adm.sms.title")} <Badge tone="neutral" icon="calendar" className="sms-open-badge">{t("adm.late.open")}</Badge><HelpTip variant="info" title={t("adm.late.open")} body={t("adm.late.openHelp")} /><HelpTip variant="info" title={t("adm.sms.title")} body={t("adm.sms.sub")} /></h2>
        </div>
        <div className="sms-actions adm-noprint">
          <AddLateTicketButton me={who} go={go} month={span.to} storeId={store === "all" ? "" : store} from={{ tab: "statement" }} className="adm-btn primary" />
          <button type="button" className="adm-btn" onClick={tab === "accounts" && accExport ? accExport.pdf : doPrint} disabled={!data}><Icon name="printer" size={14} /> {t("adm.sms.print")}</button>
          <button type="button" className="adm-btn ghost" onClick={tab === "accounts" && accExport ? accExport.csv : doCsv} disabled={!data}><Icon name="download" size={14} /> {t("adm.sms.csv")}</button>
        </div>
      </div>

      <div className="sms-controls adm-noprint">
        <div className="sms-field grow">
          <span id="sms-scope-l">{t("adm.sms.store")}</span>
          <div className="sms-chips" role="radiogroup" aria-labelledby="sms-scope-l" data-testid="sms-scope">
            {stores.length > 1 && (
              <button type="button" role="radio" aria-checked={scope === "all"} className={`sms-chip ${scope === "all" ? "on" : ""}`} onClick={() => setPick("all")} data-testid="sms-scope-all">
                <i className="dot all" aria-hidden="true" />{t("adm.sms.consolidated")}
              </button>
            )}
            {stores.map((s) => (
              <button key={s.id} type="button" role="radio" aria-checked={scope === s.id} className={`sms-chip ${scope === s.id ? "on" : ""}`} onClick={() => { setPick(s.id); sf.setStoreId(s.id); }} style={{ "--chip": s.color || "var(--adm-muted)" }} data-testid="sms-scope-store">
                <i className="dot" aria-hidden="true" />{[s.code, s.name].filter(Boolean).join(" · ")}
              </button>
            ))}
          </div>
        </div>
        <div className="sms-field">
          <span id="sms-mode-l">{t("adm.sms.period")}</span>
          <div className="sms-seg" role="radiogroup" aria-labelledby="sms-mode-l">
            {["month", "range", "year"].map((k) => (
              <button key={k} type="button" role="radio" aria-checked={mode === k} className={mode === k ? "on" : ""} onClick={() => setMode(k)} data-testid={`sms-mode-${k}`}>{t(`adm.sms.mode.${k}`)}</button>
            ))}
          </div>
        </div>
        <div className="sms-field">
          <span>{mode === "year" ? t("adm.sms.mode.yearOf", { y: maxMonth.slice(0, 4) }) : mode === "range" ? t("adm.sms.mode.rangeHint", { n: MAX_MONTHS }) : t("adm.sms.month")}</span>
          {mode === "month" && (
            <div className="sms-month">
              <button type="button" className="adm-btn ghost" onClick={() => setMonth(shiftMonth(month, -1))} aria-label={t("adm.sms.prevMonth")}><Icon name="chevronLeft" size={14} /></button>
              <input type="month" value={month} max={maxMonth} onChange={(e) => setMonth(e.target.value)} aria-label={t("adm.sms.month")} data-testid="sms-month" />
              <button type="button" className="adm-btn ghost" onClick={() => setMonth(shiftMonth(month, 1))} disabled={month >= maxMonth} aria-label={t("adm.sms.nextMonth")}><Icon name="chevronRight" size={14} /></button>
            </div>
          )}
          {mode === "range" && (
            <div className="sms-month">
              <input type="month" value={rng.from} max={maxMonth} onChange={(e) => setRange("from", e.target.value)} aria-label={t("adm.sms.from")} data-testid="sms-from" />
              <span aria-hidden="true">–</span>
              <input type="month" value={rng.to} max={maxMonth} onChange={(e) => setRange("to", e.target.value)} aria-label={t("adm.sms.to")} data-testid="sms-to" />
            </div>
          )}
          {mode === "year" && <p className="sms-yearnote">{monthLabel(span.from, lang)} – {monthLabel(span.to, lang)}</p>}
        </div>
      </div>

      <div className="sms-tabs adm-noprint" role="tablist" aria-label={t("adm.sms.tabs")} data-testid="sms-tabs">
        {TABS.map((k) => (
          <button key={k} type="button" role="tab" id={`sms-tab-${k}`} aria-selected={tab === k} aria-controls="sms-panel" tabIndex={tab === k ? 0 : -1} className={tab === k ? "on" : ""} onClick={() => pickTab(k)}
            onKeyDown={(e) => { const i = TABS.indexOf(k); if (["ArrowRight", "ArrowLeft", "Home", "End"].includes(e.key)) { e.preventDefault(); const n = e.key === "Home" ? TABS[0] : e.key === "End" ? TABS[TABS.length - 1] : TABS[(i + (e.key === "ArrowRight" ? 1 : TABS.length - 1)) % TABS.length]; pickTab(n); document.getElementById(`sms-tab-${n}`)?.focus(); } }}
            data-testid={`sms-tab-${k}`}>{t(`adm.sms.tab.${k}`)}</button>
        ))}
      </div>
      <div id="sms-panel" role="tabpanel" aria-labelledby={`sms-tab-${tab}`}>

      {tab === "accounts" && stores.length > 0 && (
        <StoreAccounts store={store} from={span.from} to={span.to} stores={stores} t={t} m={m} lang={lang} onExport={setAccExport} />
      )}

      {ctx && ctxFailed && <ErrorState onRetry={() => setCtxTry((n) => n + 1)} />}
      {ctx && !ctxFailed && !stores.length && <p className="sms-empty" role="status">{t("adm.sms.noStores")}</p>}
      {tab !== "accounts" && loading && stores.length > 0 && <Skeleton />}
      {tab !== "accounts" && failed && (
        <div className="sms-fail" role="alert">
          <p>{t("adm.sms.loadFailed")}</p>
          <button type="button" className="adm-btn" onClick={retry}>{t("adm.sms.retry")}</button>
        </div>
      )}

      {tab !== "accounts" && data && (
        <div className={refreshing ? "adm-revalidating" : undefined} aria-busy={refreshing || undefined}>
          {state === "error" && (
            <div className="sms-fail inline" role="alert">
              <span>{t("adm.sms.refreshFailed")}</span> <button type="button" className="adm-btn ghost" onClick={retry}>{t("adm.sms.retry")}</button>
            </div>
          )}
          <header className="sms-doc-head">
            <div><small>{t("adm.sms.store")}</small><b>{scopeName(data, t)}</b></div>
            <div><small>{t("adm.sms.period")}</small><b>{periodText(data, lang)}</b></div>
            <div><small>{t("adm.sms.issued")}</small><b>{head.generated_local}</b><i>{head.timezone} · {head.currency}</i></div>
          </header>

          {tab === "state" && (<>
          <div className="sms-cards" data-testid="sms-cards">
            {(() => {
              // F13b: cada tarjeta abre su ventana (lite: los datos son los del propio documento). Sus partes suman la cifra al centavo.
              const ctxText = detailContext(t, lang, { store: scopeName(data, t), label: periodText(data, lang), from: `${span.from}-01`, to: monthEnd(span.to) });
              const of = (x) => t("adm.sms.card.ofIncome", { p: pctText(x.pct) });
              const d = (x, bad) => <Delta word={prevWord} x={x} t={t} m={m} bad={bad} />;
              const resSub = `${data.result.amount < 0 ? t("adm.sms.card.loss") : t("adm.sms.card.profit")} · ${of(data.result)}`;
              const defs = [
                { kind: "net", label: t("adm.sms.card.net"), value: m(data.income.net.amount), sub: tPlural(t, "adm.sms.card.sales", data.income.sales_count.value), delta: d(data.income.net) },
                { kind: "cogs", label: t("adm.sms.card.cogs"), value: m(data.cogs.total.amount), sub: of(data.cogs.total), delta: d(data.cogs.total, true) },
                { kind: "gross", label: t("adm.sms.card.gross"), value: acc(data.gross_profit.amount, m), sub: of(data.gross_profit), delta: d(data.gross_profit) },
                { kind: "variable", label: t("adm.sms.card.variable"), value: m(data.variable.total.amount), sub: of(data.variable.total), delta: d(data.variable.total, true) },
                { kind: "fixed", label: t("adm.sms.card.fixed"), value: m(data.fixed.total.amount), sub: of(data.fixed.total), delta: d(data.fixed.total, true) },
                { kind: "total", label: t("adm.sms.card.total"), value: m(data.total_cost.amount), sub: of(data.total_cost), delta: d(data.total_cost, true), strong: true, tone: "accent" },
                { kind: "result", label: t("adm.sms.card.result"), value: acc(data.result.amount, m), sub: resSub, delta: d(data.result), strong: true, tone: data.result.amount < 0 ? "loss" : data.result.amount > 0 ? "profit" : "" },
                { kind: "pay", label: t("adm.sms.card.pay"), value: m(data.payments.total_to_pay), sub: tPlural(t, "adm.sms.card.payHint", data.payments.items.filter((r) => r.to_pay > 0).length, { a: m(data.payments.accrued_items) }) },
              ];
              return defs.map(({ kind, ...c }) => {
                const cl = cardLines(data, kind, t, m);
                const open = dt.card({ id: kind, lite: true, title: c.label, figure: c.value, hint: c.sub, delta: c.delta, context: ctxText, how: t(`adm.d.how.sms.${kind}`), icon: "receipt", Body: BODY.lines, bodyProps: { lines: cl.lines, raw: cl.raw, title: t("adm.sms.b1.title"), emptyTitle: t("adm.sms.pay.none") } });
                return <Card key={kind} testid={`card-${kind}`} {...c} {...open} />;
              });
            })()}
          </div>

          <details className="sms-how">
            <summary>{t("adm.sms.how.title")}</summary>
            <ol>{[1, 2, 3, 4, 5].map((i) => <li key={i}>{t(`adm.sms.how.${i}`)}</li>)}</ol>
          </details>

          {/* ───────── 1 · Estado de resultados ───────── */}
          <section className="sms-block" aria-labelledby="sms-b1">
            <div className="sms-block-head">
              <div><h3 id="sms-b1">{t("adm.sms.b1.title")} <HelpTip variant="info" title={t("adm.sms.b1.title")} body={t("adm.sms.b1.sub")} /></h3></div>
              <span className="sms-block-tools adm-noprint">
                <button type="button" className="adm-btn ghost sms-cols-btn" onClick={flipDetail} aria-pressed={detail} data-testid="sms-detail">{detail ? t("adm.f11b.sms.hideDetail") : t("adm.f11b.sms.showDetail")}</button>
                <button type="button" className="adm-btn ghost sms-cols-btn" onClick={() => setWide((w) => !w)} aria-pressed={wide}>{wide ? t("adm.sms.lessCols") : t("adm.sms.moreCols")}</button>
              </span>
            </div>
            {!data.income.sales_count.value && !data.fixed.groups.length && !data.variable.total.amount && <p className="sms-empty">{t("adm.sms.emptyMonth")}</p>}
            <StatementTable
              testid="sms-result"
              wide={wide}
              caption={t("adm.sms.b1.title")}
              head={t("adm.sms.col.concept")}
              columns={[{ key: "a", label: t("adm.sms.col.amount") }, { key: "p", label: t("adm.sms.col.pct"), sec: true }, { key: "prev", label: t("adm.sms.col.prev"), sec: true }, { key: "v", label: t("adm.sms.col.var") }]}
              rows={statementRows}
            />
            <ReconcileBand me={me} go={go} over={{ from: `${span.from}-01`, to: monthEnd(span.to), store: store === "all" ? "" : store }} />
            {detail && <div className="sms-total-band" data-testid="sms-total-cost">
              <div><small>{t("adm.sms.r.totalCost")}</small><b className="num">{m(data.total_cost.amount)}</b></div>
              <p>{t("adm.sms.r.totalCostParts", { a: m(data.cogs.total.amount), b: m(data.variable.total.amount), c: m(data.fixed.total.amount) })}</p>
            </div>}
            <p className="sms-be">
              <b>{t("adm.sms.r.breakEven")}: {data.break_even.sales === null ? "—" : m(data.break_even.sales)}</b>{" "}
              <span>{data.break_even.sales === null ? t("adm.sms.r.breakEvenNone") : data.break_even.reached ? t("adm.sms.r.breakEvenOver", { v: m(data.break_even.gap) }) : t("adm.sms.r.breakEvenGap", { v: m(Math.abs(data.break_even.gap)) })}</span>
            </p>
          </section>

          </>)}

          {/* ───────── 2 · Pagos del mes ───────── */}
          {tab === "payments" && (
          <section className="sms-block" aria-labelledby="sms-b2" data-testid="sms-payments">
            <div className="sms-block-head"><div><h3 id="sms-b2">{t("adm.sms.b2.title")}</h3><p>{t("adm.sms.b2.sub")}</p></div></div>
            {!data.payments.items.some((r) => r.to_pay > 0) && <p className="sms-empty">{t("adm.sms.pay.none")}</p>}
            <ul className="sms-pays">
              {data.payments.items.filter((r) => r.to_pay > 0).map((r) => <PayRow key={r.item_id} r={r} t={t} m={m} lang={lang} />)}
            </ul>
            {data.payments.items.some((r) => r.to_pay === 0) && (
              <>
                <button type="button" className="sms-link" onClick={() => setShowNone((v) => !v)} aria-expanded={showNone}>
                  <Icon name={showNone ? "chevronUp" : "chevronDown"} size={13} /> {t("adm.sms.pay.noneTitle", { n: data.payments.items.filter((r) => r.to_pay === 0).length })}
                </button>
                {showNone && <ul className="sms-pays quiet">{data.payments.items.filter((r) => r.to_pay === 0).map((r) => <PayRow key={r.item_id} r={r} t={t} m={m} lang={lang} />)}</ul>}
              </>
            )}
            <div className="sms-pay-total">
              <span>{t("adm.sms.pay.total")}</span><b className="num" data-testid="sms-pay-total">{m(data.payments.total_to_pay)}</b>
            </div>
            <p className="sms-recon" data-testid="sms-pay-recon">{t("adm.sms.pay.recon", { a: m(data.payments.reconciliation.accrued_items), b: m(data.payments.reconciliation.paid), c: acc(data.payments.reconciliation.difference, m) })}</p>
            <p className="sms-fine">{t("adm.sms.pay.reconDetail", { f: m(data.payments.reconciliation.accrued_fixed), v: m(data.payments.reconciliation.accrued_variable_items) })} {t("adm.sms.pay.unavailable")}</p>
          </section>

          )}

          {/* ───────── 3 · Prorrateo y amortización ───────── */}
          {tab === "schedule" && (
          <section className="sms-block" aria-labelledby="sms-b3" data-testid="sms-schedule">
            <div className="sms-block-head"><div><h3 id="sms-b3">{t("adm.sms.b3.title")}</h3><p>{t("adm.sms.b3.sub")}</p></div></div>
            {!data.schedule.length && <p className="sms-empty">{t("adm.sms.s.empty")}</p>}
            <ul className="sms-sched">
              {data.schedule.map((s) => (
                <li key={s.item_id}>
                  <div className="sms-sched-main">
                    <b>{itemName(s, t)}</b>
                    <span className="sms-tag">{t(`adm.sms.freq.${s.frequency}`)}</span>
                    {s.vendor && <small>{s.vendor}</small>}
                  </div>
                  <div className="sms-sched-bar">
                    {s.position ? (
                      <>
                        <div className="sms-bar" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(s.progress_pct ?? 0)} aria-label={t("adm.sms.monthNofN", s.position)}><i style={{ width: `${Math.min(100, s.progress_pct ?? 0)}%` }} /></div>
                        <small>{t("adm.sms.monthNofN", s.position)} · {pctText(s.progress_pct)}</small>
                      </>
                    ) : <small>{t("adm.sms.s.recurrent")}</small>}
                  </div>
                  <dl className="sms-sched-fig">
                    <div><dt>{t("adm.sms.s.total")}</dt><dd className="num">{m(s.total)}</dd></div>
                    <div><dt>{t("adm.sms.s.installment")}</dt><dd className="num">{m(s.installment)}</dd></div>
                    <div><dt>{t("adm.sms.s.accrued")}</dt><dd className="num">{s.accrued_to_date === null ? "—" : m(s.accrued_to_date)}</dd></div>
                    <div><dt>{t("adm.sms.s.balance")}</dt><dd className="num">{s.balance === null ? "—" : m(s.balance)}</dd></div>
                    <div><dt>{t("adm.sms.s.start")}</dt><dd>{dayText(s.starts_on, lang)}</dd></div>
                    <div><dt>{t("adm.sms.s.next")}</dt><dd>{dayText(s.next_payment, lang)}{s.pays_this_month ? <em> · {t("adm.sms.s.thisMonth")}</em> : null}</dd></div>
                  </dl>
                </li>
              ))}
            </ul>
          </section>

          )}

          {/* ───────── avisos y cuadre ───────── */}
          {tab === "state" && (<>
          {/* F19: bloque «Afiliados», solo de la tienda en línea (las tiendas físicas no lo muestran). */}
          {scope !== "all" && stores.find((s) => s.id === scope)?.kind === "online" && <AffiliatesStatement raw={data.affiliates} dt={dt} t={t} ctx={detailContext(t, lang, { store: scopeName(data, t), label: periodText(data, lang), from: `${span.from}-01`, to: monthEnd(span.to) })} />}
          <LateEntriesSection data={data.late_entries ?? null} onOpenSale={(id) => salePanel.open(id)} scopeName={scopeName(data, t)} span={span} />
          {/* F11b: avisos plegados (la frase «Cuadra / No cuadra» queda a la vista en la cabecera; abiertos de serie si no cuadra) */}
          <details className="sms-block notes sms-fold" key={data.ok_reconciles ? "ok" : "bad"} open={!data.ok_reconciles}>
            <summary>
              <h3 id="sms-b4">{t("adm.sms.notes")}</h3>
              <span className={`sms-recon-state ${data.ok_reconciles ? "ok" : "bad"}`} role="status" data-testid="sms-reconciles">
                <span aria-hidden="true">{data.ok_reconciles ? "✓" : "✕"}</span> {data.ok_reconciles ? t("adm.sms.recon.ok") : t("adm.sms.recon.bad", { n: data.reconciliation.differences.length })}
              </span>
            </summary>
            {!data.ok_reconciles && <ul className="sms-notes">{data.reconciliation.differences.map((x) => <li key={x.id}>{t("adm.sms.recon.check", { id: x.id, a: m(x.a), b: m(x.b), d: acc(x.diff, m) })}</li>)}</ul>}
            <ul className="sms-notes">{data.notes.map((n) => <li key={n.code} className={n.severity}>{n.text}</li>)}</ul>
          </details>
          </>)}
        </div>
      )}
      </div>
      {salePanel.panel}
      {dt.render()}
    </div>
  );
}

function PayRow({ r, t, m, lang }) {
  const first = r.dates[0];
  return (
    <li className={`sms-pay ${r.to_pay === 0 ? "none" : ""}`} data-testid="sms-pay-row">
      <div className="sms-pay-date">
        {first ? <><b>{shortDay(first, lang)}</b>{r.occurrences > 1 && <small>+{r.occurrences - 1}</small>}</> : <small>{t("adm.sms.pay.during")}</small>}
      </div>
      <div className="sms-pay-main">
        <b>{itemName(r, t)}</b>
        <span>{r.vendor || categoryLabel(r.category, t)}</span>
        <span className="sms-pay-tags">
          <span className="sms-tag">{t(`adm.sms.freq.${r.frequency}`)}</span>
          {r.kind !== "regular" && <span className={`sms-tag ${r.kind}`}>{t(`adm.sms.pay.kind.${r.kind}`)}</span>}
          {r.shared && <span className="sms-tag">{t("adm.sms.pay.shared", { p: pctText(r.shared.share_pct) })}</span>}
        </span>
      </div>
      <div className="sms-pay-amt">
        <b className="num">{m(r.to_pay)}</b>
        <small>{r.occurrences > 1 ? `${tPlural(t, "adm.sms.pay.times", r.occurrences, { a: m(r.each) })} · ` : ""}{t("adm.sms.pay.accrued", { a: m(r.accrued) })} · {t("adm.sms.pay.diff", { d: `${r.difference > 0 ? "+" : r.difference < 0 ? "−" : ""}${m(Math.abs(r.difference))}` })}</small>
      </div>
    </li>
  );
}

const varText = (r, m) => {
  if (r.variation === undefined || r.variation === null) return "";
  if (r.variation === 0) return "—";
  return `${r.variation > 0 ? "+" : "−"}${m(Math.abs(r.variation))}`;
};
