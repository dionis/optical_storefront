// Dónde se usa: «Resultado por tienda» (StoreCosts.jsx) y «Reglas» (pricing/RulesView.jsx, la tira de indicadores) abren ESTA misma ventana
// de contabilidad; no hay otra. Cada tarjeta (ventas netas, ganancia bruta, fijos, contribución, punto de equilibrio, resultado) la abre en su
// pestaña con el desglose EXACTO, rubro a rubro (dueño, 17-nov-2026 y 14-dic-2026: «que cada card se expanda y cuadre perfectamente»).
//
// F21 · P2 (14-dic-2026): la ventana se amplió sobre la de F5/F13b —sigue siendo el <DetailModal> estándar (centrada, foco atrapado, Esc, foco
// devuelto) y ahora con el fondo BORROSO y oscurecido (pnl-account.css)—:
//   · selector de TIENDA (cualquiera que el usuario vea, o todas) y de PERÍODO (mes o intervalo) propios de la ventana;
//   · pestañas Ingreso neto · Ganancia bruta · Costos · Margen de contribución · Resultado · Punto de equilibrio y «Estado completo»;
//   · cada pestaña: la cifra grande, «Cómo se calcula» con las cifras REALES, las filas (ventas una a una, partidas una a una, Salarios en grupo
//     con subtotal, comisión por vendedor, cobros por método, reglas %, compartidos con su reparto) y la fila «Total = cifra» (dm-total);
//   · la pestaña Costos explica cómo se relaciona con los acordeones (configurado vs. cargado, y lo que no está en ninguno);
//   · IMPRIMIR: el botón imprime SOLO el documento contable (Estado completo, todas las secciones, sin pestañas ni botones) en tamaño carta;
//     exportar a Excel/CSV/PDF usa el menú estándar de la ventana (ExportMenu → ReportDoc), no uno nuevo.
// Aquí no se calcula nada contable: las cifras son del servidor (`waterfall`, `explain`, detalle) y accountingModel.js solo las ordena y
// comprueba que sumen (fila de «ajuste» visible si no). Con el servidor de hoy (sin período/explain/ventas una a una) la ventana trabaja con
// lo que hay —mes en curso, desglose actual— y oculta lo que no llega, sin errores.
// ── Mapa del módulo (F21) ──
// Lee: GET /admin/store-costs/breakdown (breakdownApi.js)
// Usa: accountingModel.js, PnlStatement.jsx, PnlPeriodPicker.jsx, breakdownApi.js, pnlBreakdownModel.js, posApi.js, ui/index.js, config/tenant.js
// Estilos: pnl-breakdown.css, pnl-account.css
// Lo usan: StoreCosts.jsx, pricing/RulesView.jsx
import { useEffect, useMemo, useState } from "react";
import { useLang } from "../i18n/LanguageContext.jsx";
import { TENANT } from "../config/tenant.js";
import { getSession } from "./adminApi.js";
import { buildLetterhead } from "./print/letterhead.js";
import { printHtml } from "./exportUtils.js";
import { money } from "./adminOrders.js";
import { fetchBreakdown } from "./breakdownApi.js";
import { WINDOW_TABS, buildTab, whyBlockOf, whyNegativeFromWaterfall, figureOf, helpExample, operandsOf, supportsPeriod, validateRange, isPartial } from "./accountingModel.js";
import { methodName, posContext } from "./posApi.js";
import Icon from "./icons.jsx";
import WindowControls from "./WindowControls.jsx";
import { AccordionRelation, MonthTableView, OrdersList, RowsTable } from "./PnlStatement.jsx";
import { DetailModal, ErrorState, Money, Skeleton } from "./ui/index.js";
import { ExplainBody } from "./ui/ExplainFigure.jsx";
import { getStoreTimeZone } from "./ui/dates.js";
import { fmtDay } from "./ui/format.js";
import { BREAKDOWN_TABS } from "./pnlBreakdownModel.js";
import "./pnl-breakdown.css";
import "./pnl-account.css";

export { BREAKDOWN_TABS };
/** Último día del mes «YYYY-MM». */
const monthEnd = (ym) => { const [y, mo] = String(ym).split("-").map(Number); return `${ym}-${String(new Date(Date.UTC(y, mo, 0)).getUTCDate()).padStart(2, "0")}`; };
const LEAD = { sales: "adm.brk.sales.lead", gross: "adm.brk.gross.lead", costs: "adm.brk.costs.lead", margin: "adm.brk.margin.lead", result: "adm.brk.result.lead", breakeven: "adm.brk.be.lead", full: "adm.f21.full.lead" };
const HELP_TOPIC = { sales: "fin.kpi.netSales", gross: "fin.grossProfit", margin: "fin.contributionMargin", result: "fin.kpi.result", breakeven: "fin.breakEven" };

/** «hora de Chicago»: la ciudad sale del nombre de la zona IANA del servidor (nunca un nombre fijo). */
const cityOf = (tz) => String(tz || "").split("/").pop().replace(/_/g, " ");
const issuerOf = (me) => {
  const s = (() => { try { return getSession() || {}; } catch { return {}; } })();
  return me?.display_name || me?.name || me?.email || s.display_name || s.name || s.email || s.user?.email || s.user?.name || "";
};

/**
 * @param {object} props
 * @param {string} props.month «YYYY-MM» con el que abre (o `range`).
 * @param {{from:string,to:string}} [props.range] Período con el que abre.
 * @param {string|null} props.storeId Tienda con la que abre (null = todas las que se ven).
 * @param {string} [props.scopeLabel] Nombre de lo que se ve (solo mientras llega la lista de tiendas).
 * @param {string} [props.tab] Pestaña con la que abre.
 * @param {string} [props.focusLine] Línea de la cascada que se resalta en Costos («fixed», «manual»…).
 * @param {Array} [props.stores] Tiendas para el selector (sin ellas se leen del desglose).
 * @param {Array} [props.paymentMethods] Para nombrar los métodos de pago.
 * @param {string} [props.cur] Mes en curso (de los datos) para los atajos del período.
 * @param {object} [props.me] Quien emite el documento.
 * @param {() => void} props.onClose
 * @param {(() => void)|null} [props.onGoSales] «Ver las ventas».
 * @param {(() => void)|null} [props.onFixedAccordion] Abre el acordeón de costos fijos (aviso «sin salarios registrados»).
 */
export default function PnlBreakdown({ month, range: rangeIn, storeId, scopeLabel, tab: initialTab = "sales", focusLine = null, stores: storesIn = null, paymentMethods = null, cur = null, me = null, onClose, onGoSales, onFixedAccordion = null }) {
  const { t, lang } = useLang();
  const [tab, setTab] = useState(WINDOW_TABS.includes(initialTab) ? initialTab : "sales");
  const [store, setStore] = useState(storeId || null);
  const [range, setRange] = useState(rangeIn || { from: month, to: month });
  const [offset, setOffset] = useState(0);
  const [state, setState] = useState({ s: "loading" });
  const [tick, setTick] = useState(0);
  const [ctx, setCtx] = useState(null);
  const [focus, setFocus] = useState(focusLine);
  const m = (v) => money(Number(v) || 0, "usd", lang);
  const pct = (v) => (v === null || v === undefined ? "—" : `${Math.round(Number(v) * 10) / 10} %`);

  useEffect(() => setTab(WINDOW_TABS.includes(initialTab) ? initialTab : "sales"), [initialTab]);
  useEffect(() => setFocus(focusLine), [focusLine]);
  useEffect(() => { let on = true; posContext().then((c) => on && setCtx(c)).catch(() => on && setCtx({})); return () => { on = false; }; }, []);
  // Una lectura por cambio (sin caché: es el desglose tal como está AHORA) y solo pinta la última.
  useEffect(() => {
    if (validateRange(range)) return undefined;
    let on = true;
    setState((p) => (p.b ? { ...p, s: "stale" } : { s: "loading" }));
    setOffset(0);
    fetchBreakdown({ store, range })
      .then((b) => on && setState({ s: "ok", b }))
      .catch((e) => on && setState({ s: "error", e }));
    return () => { on = false; };
  }, [store, range.from, range.to, tick]); // eslint-disable-line react-hooks/exhaustive-deps

  const b = state.b;
  const supported = b ? supportsPeriod(b) : null;
  const shown = b && !supported ? { from: range.to, to: range.to } : range; // un servidor sin períodos contesta el mes en curso
  const stores = storesIn || b?.stores || ctx?.stores || [];
  const methods = paymentMethods || ctx?.payment_methods || [];
  const storeLabel = (s) => (s ? [s.code, s.name].filter(Boolean).join(" · ") : "");
  const scope = store ? storeLabel(stores.find((x) => x.id === store)) || scopeLabel || store : t("adm.f21.allStores");
  const tz = b?.timezone || ctx?.timezone || getStoreTimeZone();
  const periodName = shown.from === shown.to ? shown.from : `${shown.from} → ${shown.to}`;
  const label = `${scope}, ${periodName}`;
  const methodLabel = (code) => methodName(methods.find((x) => x.code === code) || { code, builtin: true }, t, lang);
  const tx = useMemo(() => ({ t, lang, m, pct, methodLabel, period: periodName, months: b?.period?.months?.length || 1 }), [t, lang, methods.length, periodName, b]); // eslint-disable-line react-hooks/exhaustive-deps

  const body = useMemo(() => (b?.waterfall ? buildTab(tab, b, tx) : null), [b, tab, tx]);
  const full = useMemo(() => (b?.waterfall ? buildTab("full", b, tx) : null), [b, tx]);
  const figure = b?.waterfall ? figureOf(tab, b) : undefined;
  const how = useMemo(() => {
    if (!b?.waterfall) return t(LEAD[tab]);
    const ex = HELP_TOPIC[tab] ? helpExample(HELP_TOPIC[tab], operandsOf(b), tx, label) : { real: false };
    return ex.real ? <>{t(LEAD[tab])} <span className="acc-real" data-testid="acc-real">{ex.example.split("\n").slice(1).join(" ")}</span></> : t(LEAD[tab]);
  }, [b, tab, tx, label]); // eslint-disable-line react-hooks/exhaustive-deps

  const dates = `${fmtDay(`${shown.from}-01`, { lang })} – ${fmtDay(monthEnd(shown.to), { lang })}`;
  const partial = b ? isPartial(b) : false;
  const days = b?.period?.label_days;
  const context = `${scope} · ${dates}${partial && days ? ` · ${t("adm.f21.partial", { n: days })}` : ""} (${t("adm.f21.tzLabel", { city: cityOf(tz) })})`;

  const exportReport = b?.waterfall && body ? (kind) => {
    const rows = (kind === "csv" || tab === "full" ? full : body).rows;
    return {
      title: `${t("adm.f21.print.title")} — ${t(`adm.f21.tab.${tab}`)}`, subtitle: `${scope} · ${periodName}`, store: null, period: { from: `${shown.from}-01`, to: monthEnd(shown.to) }, lang, t,
      filename: `contabilidad-${tab}-${store ? (stores.find((x) => x.id === store)?.code || "tienda") : "todas"}-${shown.from}${shown.from === shown.to ? "" : `_${shown.to}`}`,
      kpis: [{ label: t(`adm.f21.tab.${tab}`), value: figure === null || figure === undefined ? "—" : m(figure) }],
      tables: [{ title: t(`adm.f21.tab.${tab}`), main: true, cols: [{ header: t("adm.f21.col.concept"), key: "label" }, { header: t("adm.f21.col.how"), key: "src" }, { header: t("adm.f21.col.amount"), key: "value", type: "money", align: "r", text: (r) => (r.value === null || r.value === undefined ? "—" : m(r.value)) }], rows: rows.map((r) => ({ label: r.label, src: r.src || "", value: r.value })) }],
    };
  } : undefined;

  const [annex, setAnnex] = useState(true);
  const print = async () => {
    if (!b?.waterfall || !full) return;
    try {
      const lh = await buildLetterhead({ t, lang, title: t("adm.f21.print.title"), subtitle: `${scope} · ${periodName}`, storeId: store || null, me, tz, items: [[t("adm.f21.print.period"), `${periodName} (${dates})${partial && days ? ` · ${t("adm.f21.partial", { n: days })}` : ""}`]] });
      const { pnlHtml } = await import("./pnlPrint.js");
      const doc = await pnlHtml({ rows: full.rows, b, m, t, lh, annex, title: `${t("adm.f21.print.title")} · ${periodName}`, lang, foot: `${lh.business?.name || TENANT.name} · ${scope} · ${periodName}\n${t("adm.f21.print.confidential")}` });
      printHtml({ ...doc, lang });
    } catch { /* sin impresora: nada que hacer */ }
  };
  const goTab = (k) => { setTab(k); setFocus(null); };
  const goLine = () => setTab("costs");

  const content = () => {
    if (state.s === "loading") return <Skeleton kind="row" rows={5} />;
    if (state.s === "error") return <ErrorState error={state.e} onRetry={() => setTick((n) => n + 1)} title={t("adm.brk.loadFailed")} compact />;
    if (!b?.waterfall) return <p className="brk-verdict bad" data-testid="acc-nodata">{t("adm.f21.nodata")}</p>;
    const totalId = (() => {
      if (tab === "full") return "result";
      const last = [...body.rows].reverse().find((r) => r.kind === "total");
      return last ? last.id : null;
    })();
    const bad = body.checks.filter((c) => !c.ok);
    // F23b: si el resultado o el margen de contribución del alcance a la vista es negativo, la pestaña que lo muestra empieza con «Por qué es negativo».
    const wf = b.waterfall;
    // El equilibrio tal como lo entrega el servidor (`break_even` del desglose, `explain.break_even` o `totals.break_even`); si no viene en ninguna parte no se dice nada.
    const be = (() => {
      const o = operandsOf(b);
      const known = typeof b.break_even === "object" && b.break_even !== null ? true : Boolean(b.explain?.break_even) || Boolean(b.totals && "break_even" in b.totals);
      if (!o || !known) return undefined;
      return { value: o.breakEven, gap: o.missing === null ? undefined : -o.missing, per_day_left: o.perDay };
    })();
    const why = (() => {
      if (tab === "margin") return whyNegativeFromWaterfall(wf, be, tx, { level: "contribution" });
      if (tab === "result") return whyNegativeFromWaterfall(wf, be, tx, { level: "result" });
      if (tab === "full") return whyNegativeFromWaterfall(wf, be, tx, { level: "result" }) || whyNegativeFromWaterfall(wf, be, tx, { level: "contribution" });
      return null;
    })();
    return (
      <>
        {why && <div className="acc-why" data-testid="acc-why"><ExplainBody x={{ why: whyBlockOf(why, t, m) }} /></div>}
        {b.periodIgnored && <p className="acc-note" data-testid="acc-ignored">{t("adm.f21.period.single")}</p>}
        <RowsTable rows={body.rows} m={m} totalId={totalId} focusLine={tab === "costs" ? focus : null} onTab={tab === "full" ? goTab : null} onAction={onFixedAccordion ? (a) => { if (a === "fixed-accordion") onFixedAccordion(); } : null} actionLabel={t("adm.f21.salaries.register")} tabLabel={(k) => t(`adm.f21.tab.${k}`)} caption={t(`adm.f21.tab.${tab}`)} />
        {!totalId && body.total && (
          <table className="acc-tbl"><tfoot><tr data-testid="dm-total"><th scope="row">{body.total.label}</th><td className="num">{body.total.value === null || body.total.value === undefined ? "—" : m(body.total.value)}</td></tr></tfoot></table>
        )}
        {bad.length > 0 && <p className="acc-note" data-testid="acc-gap"><span className="acc-chip">{t("adm.f21.adjust")}</span> {t("adm.f21.gap")}</p>}
        {tab === "sales" && <OrdersList b={b} m={m} t={t} offset={offset} onOffset={setOffset} />}
        {tab === "costs" && <AccordionRelation b={b} m={m} t={t} onLine={goLine} />}
        {tab === "full" && <MonthTableView b={b} m={m} t={t} />}
        {tab === "breakeven" && <BreakEvenNote b={b} m={m} t={t} />}
        {tab === "full" && <OrdersList b={b} m={m} t={t} offset={offset} onOffset={setOffset} />}
      </>
    );
  };

  return (
    <DetailModal
      open onClose={onClose} icon="costs" title={t(`adm.f21.tab.${tab}`)} context={context} how={how} dim={state.s === "stale"}
      figure={figure === undefined ? undefined : figure === null ? "—" : <Money v={figure} />}
      tone={figure != null && Number(figure) < 0 && tab !== "breakeven" ? "neg" : "none"}
      exportReport={exportReport} onPrint={b?.waterfall ? print : false}
      full={tab === "sales" && onGoSales ? { label: t("adm.brk.sales.see"), onOpen: onGoSales } : undefined}
    >
      <div className="acc-screen" data-testid="acc-controls">
        <WindowControls
          testid="acc-pickers" value={shown} onChange={setRange} supported={supported} cur={cur || month || shown.to}
          storeSelect={(
            <label>
              {t("adm.pos.store")}
              <select value={store || ""} onChange={(e) => setStore(e.target.value || null)} data-testid="acc-store">
                <option value="">{t("adm.f21.allStores")}</option>
                {stores.map((s) => <option key={s.id} value={s.id}>{storeLabel(s)}</option>)}
              </select>
            </label>
          )}
          extras={<label className="fv-annex-opt"><input type="checkbox" checked={annex} onChange={(e) => setAnnex(e.target.checked)} data-testid="acc-annex-opt" /> {t("adm.f23.annexOpt")}</label>}
        />
        <nav className="brk-tabs" role="tablist" aria-label={t("adm.brk.title")}>
          {WINDOW_TABS.map((k) => (
            <button key={k} type="button" role="tab" aria-selected={tab === k} className={tab === k ? "on" : ""} onClick={() => goTab(k)} data-tab={k}>{t(`adm.f21.tab.${k}`)}</button>
          ))}
        </nav>
      </div>
      <div className="brk-body brk-body-in" data-testid="acc-body">{content()}</div>
    </DetailModal>
  );
}

/** Punto de equilibrio: lo que falta o sobra y lo que hay que vender por día, tal como lo dice el servidor (`break_even.gap`, `per_day_left`). */
function BreakEvenNote({ b, m, t }) {
  const o = operandsOf(b);
  if (!o) return null;
  if (o.breakEven === null) return <p className="brk-verdict bad">{t("adm.brk.be.none")}</p>;
  // Servidor de hoy (sin `break_even` en detalle): la diferencia de las dos cifras de la pantalla.
  const missing = o.missing !== null ? o.missing : Math.max(0, Math.round((o.breakEven - Number(o.net)) * 100) / 100);
  const calendar = b.calendar;
  return (
    <>
      {missing > 0
        ? <p className="brk-verdict bad" data-testid="acc-be-missing">{t("adm.f21.be.missing", { v: m(missing) })}</p>
        : <p className="brk-verdict good">{t("adm.brk.be.reached")}</p>}
      {missing > 0 && (o.perDay !== null
        ? <p className="brk-verdict">{t("adm.brk.be.perDay", { v: m(o.perDay), n: calendar?.left ?? "" })}</p>
        : calendar?.is_current && calendar.left > 0 ? <p className="brk-verdict">{t("adm.brk.be.perDay", { v: m(Math.ceil((missing / calendar.left) * 100) / 100), n: calendar.left })}</p> : null)}
    </>
  );
}
