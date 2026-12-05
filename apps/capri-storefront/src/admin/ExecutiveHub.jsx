// Dónde se usa: sección Ejecutivo de /admin (pestaña "exec"). La cabina del
// dueño en UNA pantalla: la barra de filtros GLOBAL del panel (AdminShell →
// GlobalFilterBar: tienda · período · rango · PDF/Excel/CSV, la misma en todas
// las pestañas; aquí no hay ninguna barra propia), tira de diez KPI (ventas,
// nº, unidades, ticket, cobrado, por cobrar, costo real, ganancia, margen,
// efectivo en caja — la ÚNICA tira: ningún acordeón la repite) y acordeones
// con resumen ejecutivo en la cabecera, de modo que todo se lee sin abrir nada.
// ANTES de la tira de KPI va la franja de pendientes (BacklogStrip.jsx): lo que
// hay vivo AHORA (laboratorio, por entregar, atrasados, dinero en la calle, por
// aprobar, cajas abiertas) más las ventas de ayer y hoy. No sigue el período, a
// propósito: es el saldo vivo que hay que planificar hoy, no el flujo del
// período. Los acordeones:
//   · Pedidos y etapas (StoreOrders.OrdersStagesView): todo lo vendido en el
//     período con su etapa, StageBar + chips (pendientes primero), «Avanzar» en
//     la fila y la ficha (SaleDetailPanel) al pulsar. Sigue el filtro global de
//     tienda (todas / web / una) y el período. Sustituye a «Pedidos de la
//     tienda», «Pedidos web» y «Ventas en detalle».
//   · Cobros y caja (cash-report) · Vendedores (insights por vendedor; una fila
//     abre el panel del vendedor) · Costos y margen (ExecutiveCosts).
//   · Tendencias (Executive.jsx Trends): las gráficas del período, cada una una
//     sola vez, de las mismas ventas que la tira y la lista. Sustituye a «Resumen».
//   · Catálogo.
// Quien lo abre decide lo que ve (privacidad, no estética):
//   · Costo, ganancia y margen SOLO cuando el servidor los manda
//     (`access.profit`, lib/sales-insights.ts redactInsights): tarjetas,
//     resúmenes de acordeón, tablas, gráficos y exportaciones cuelgan de ahí.
//   · Caja (efectivo en caja y el acordeón de cobros) fuera para el VENDEDOR:
//     es el estado general de la tienda, y por regla del dueño un vendedor no
//     lo ve «ni siquiera de su propia tienda». Ve lo suyo: ventas, nº, unidades,
//     ticket, cobrado, por cobrar y su comisión.
//   · Importes de las tarjetas por etapa: solo administrador (StoreOrders.jsx).
// Costo y ganancia solo se pintan cuando el servidor los manda (`access.profit`);
// la tienda elegida es la global del panel (useStoreFilter) y el período el
// global (periodStore.js → usePeriodFilter). Exportar se registra en la barra
// con useRegisterExport (PDF = reporte formal; Excel = libro con KPI, ventas,
// vendedores y caja).
//
//   <ExecutiveHub me={me} go={go} sub={nav.params.sub} onSub={onSub} params={nav.params} />
// `params` sigue el contrato de StoreOrders.jsx (seller / stage / q / period /
// from / to / store / order): la lista abre ya filtrada por ese elemento.
import { useEffect, useMemo, useRef, useState } from "react";
import { useLang } from "../i18n/LanguageContext.jsx";
import CostBreakdown from "./CostBreakdown.jsx";
import Icon from "./icons.jsx";
import { adminGet } from "./adminApi.js";
import { useRefreshBump } from "./adminCache.js";
import { execQueries, WORK_TTL } from "./bootQueries.js";
import { isDemoLogin } from "./adminAuth.js";
import { money as fmtMoney } from "./adminOrders.js";
import { useCatalog } from "../data/catalogStore.js";
import { ExportMenu } from "./ui.jsx";
import HelpTip from "./HelpTip.jsx";
import Accordion, { AccordionGroup } from "./Accordion.jsx";
import EmptyPeriod from "./EmptyPeriod.jsx";
import BacklogStrip from "./BacklogStrip.jsx";
import { useStoreFilter } from "./StoreFilter.jsx";
import { navGroupsFor, tabsOf } from "./AdminShell.jsx";
import { menuHandlers, useRegisterExport } from "./GlobalFilterBar.jsx";
import { applyPeriodParams, autoSwitchPeriod, canAutoSwitchPeriod, usePeriodFilter } from "./periodStore.js";
import Trends, { CatalogMini } from "./Executive.jsx";
import ExecutiveCosts from "./ExecutiveCosts.jsx";
import { OrdersStagesView, datesOf, isStuck, paramsKey, pct, salesReportSpec, salesSheets, stageOfRow, storeLabelFor, useOrderStages, useStoreSales } from "./StoreOrders.jsx";
import { collectCharts, summariesFromAccordions } from "./ReportDoc.jsx";
import { kpiDelta } from "./charts.jsx";
import { fetchSellers } from "./adminSellers.js";
import { sellerRowsFromInsights, sellerRowsTotals, sellersReportSpec, useSellerPanel, SellerChannels } from "./SellerPanel.jsx";
import "./exec.css";

/**
 * Destinos de go("exec", { sub }): abren su acordeón. Nuevos: "stages" (Pedidos
 * y etapas), "trends" (Tendencias), "costs". Los antiguos se mapean:
 * sales / detail / orders → stages · overview → trends.
 */
export const EXEC_TABS = ["stages", "trends", "costs", "sales", "overview", "detail", "orders"];
const SUB_ACC = { stages: "ex-stages", sales: "ex-stages", detail: "ex-stages", orders: "ex-stages", trends: "ex-trends", overview: "ex-trends", costs: "ex-costs" };
const CARD_KINDS = new Set(["card", "debit", "credit"]);

/** Mientras el dato no ha llegado, las pastillas del acordeón dicen «…», nunca un cero. */
const hold = (pills, waiting) => (waiting ? pills.filter(Boolean).map((p) => ({ label: p.label, value: "…" })) : pills);

const int = (n, lang) => (Number(n) || 0).toLocaleString(lang === "en" ? "en-US" : "es-US");
const cents = (c) => (Number(c) || 0) / 100;

/** Las dos lecturas de la tira (insights y caja) con caché: al volver a la pestaña se pintan al instante. */
const INSIGHTS_TTL = WORK_TTL;
export { execQueries };

/**
 * Tarjeta de la tira. `delta` es el objeto de kpiDelta() (null = sin período
 * anterior aún: se pinta «—»), `vs` la etiqueta corta del período comparado y
 * `flag` un aviso breve junto a la etiqueta (ventas sin costo). `help` es el
 * tema de HelpTip: va en la esquina, fuera del botón de "ir a", porque un
 * botón no puede contener otro.
 */
function Kpi({ label, value, delta, vs, prevHint, flag, hint, help, onClick, neg = false, loading = false }) {
  const click = typeof onClick === "function";
  const tone = !delta ? "wait" : delta.zero ? "flat" : delta.good ? "good" : "bad";
  const body = (
    <>
      <small>{label}{flag && <em className="ex-kpi-flag" title={flag.title}><Icon name="alert" size={10} />{flag.text}</em>}</small>
      <b className={neg ? "neg" : ""}>{loading ? "…" : value}</b>
      {vs !== undefined && (
        <i className={`ex-delta ${tone}`} title={prevHint || undefined}>
          {delta && !delta.zero && <span className="ex-delta-arrow" aria-hidden="true">{delta.value > 0 ? "▲" : "▼"}</span>}
          <span className="ex-delta-txt">{loading ? "" : delta ? delta.text : "—"}</span>
          {!loading && <span className="ex-delta-vs">{vs}</span>}
        </i>
      )}
    </>
  );
  return (
    <div className={`ex-kpi ${click ? "click" : ""} ${loading ? "skel" : ""} ${help ? "has-help" : ""}`} title={hint || undefined}>
      {click ? <button type="button" className="ex-kpi-go" onClick={onClick}>{body}</button> : body}
      {help && <HelpTip topic={help} size={12} className="ex-kpi-help" />}
    </div>
  );
}

export default function ExecutiveHub({ me, go, sub, onSub, params = null }) {
  const { t, lang } = useLang();
  const demo = isDemoLogin();
  const sf = useStoreFilter(me);
  const isAdmin = !me || me.is_admin !== false;
  // Regla del dueño: «un vendedor no ve el estado general de nada, ni siquiera
  // de su propia tienda». De ahí cuelga todo lo de caja (efectivo en caja y el
  // acordeón de cobros): es el estado de la tienda, no sus ventas. Misma noción
  // de vendedor que MySales.jsx (me.role === "seller"); el costo NO cuelga de
  // aquí, sino de `showProfit` (lo decide el servidor en `access.profit`).
  const isSeller = me?.role === "seller";
  // Período GLOBAL del panel (la barra de AdminShell): aquí solo se lee.
  const per = usePeriodFilter();
  const { from, to } = per;
  const dates = useMemo(() => datesOf(per.range), [per.range]);
  const storeId = sf.storeId;
  const physical = !sf.isAll && !sf.isWeb;
  const m = (v) => fmtMoney(v, "usd", lang);
  const storeLabel = useMemo(() => storeLabelFor(sf.stores, t), [sf.stores, t]);

  // Salto con elemento (contrato de StoreOrders.jsx): tienda y período a la
  // barra; vendedor / etapa / texto / pedido a la lista, que abre filtrada. Un
  // salto interno (panel del vendedor → «Ver sus pedidos») hace lo mismo sin
  // cambiar de pestaña, porque el dueño no tiene la pestaña "storeorders".
  const [listParams, setListParams] = useState(params);
  const [forcedAcc, setForcedAcc] = useState(null);
  const pkey = paramsKey(params);
  useEffect(() => {
    if (!params) return;
    if (params.store) sf.setStoreId(params.store);
    applyPeriodParams(params);
    if (params.seller || params.stage || params.q || params.order) { setListParams(params); setForcedAcc("ex-stages"); }
  }, [pkey]); // eslint-disable-line react-hooks/exhaustive-deps
  const hasOrdersTab = useMemo(() => tabsOf(navGroupsFor(me)).includes("storeorders"), [me]);
  const goFromPanel = (tab, p = {}) => {
    if (tab === "storeorders" && !hasOrdersTab) {
      if (p.store) sf.setStoreId(p.store);
      applyPeriodParams(p);
      setListParams({ ...p, _n: Date.now() });
      setForcedAcc("ex-stages");
      onSub?.("stages");
      bodyRef.current?.querySelector('[data-acc="ex-stages"]')?.scrollIntoView({ behavior: "smooth", block: "start" });
      return;
    }
    go(tab, p);
  };

  const [ins, setIns] = useState(null);
  const [cash, setCash] = useState(null);
  const [tick, setTick] = useState(0);
  // Sube cuando una lectura que se pintó con dato pasado de TTL termina de
  // refrescarse por detrás: el efecto se repite y lee ya lo nuevo de la caché.
  const [rev, bumpRev, isSilent] = useRefreshBump();
  // El período equivalente anterior (periodStore.previousRangeOf): sus cifras
  // llegan en paralelo con las actuales y alimentan la variación de TODAS las
  // tarjetas. Todo sale de DOS lecturas (insights y caja): antes, cobrado y por
  // cobrar venían de una segunda lista de ventas paginada (useStoreSales del
  // período anterior), hasta diez peticiones encadenadas para dos números.
  const prevRange = per.prevRange;
  const [prevIns, setPrevIns] = useState(null);
  const [prevCash, setPrevCash] = useState(null);
  const [state, setState] = useState(demo ? "demo" : "loading");
  const sales = useStoreSales({ from, to, storeId });
  const stages = useOrderStages({ from, to, storeId });
  const { products, cases } = useCatalog();
  const bodyRef = useRef(null);
  // Vendedores (solo el dueño/superadmin los ve): la lista de fichas da la tienda
  // de cada uno (bloques por tienda del reporte) y el panel se abre al pulsar una fila.
  const [sellerList, setSellerList] = useState([]);
  const sellerPanel = useSellerPanel({ go: goFromPanel, me });
  useEffect(() => {
    if (demo || !isAdmin) return undefined;
    let on = true;
    fetchSellers().then((r) => { if (on) setSellerList(r?.sellers || []); }).catch(() => {});
    return () => { on = false; };
  }, [demo, isAdmin]);

  // Cifras del período: insights (ventas, costo, ganancia, por vendedor) y caja
  // (cobros por método, movimientos), y las mismas dos llamadas para el período
  // anterior, todo en paralelo y con caché (adminGet: al volver a la pestaña
  // se pintan al instante y se refrescan por detrás). Depende de `storeId`:
  // cambiar el filtro de tienda (evento adm:active-store → useStoreFilter)
  // recarga todo. `tick` (tras cobrar, entregar, anular…) salta la caché.
  useEffect(() => {
    if (demo) return undefined;
    let on = true;
    // Repetición por «se refrescó por detrás»: sin atenuar ni vaciar nada, solo se cambian las cifras.
    const silent = isSilent(rev);
    if (!silent) { setState("loading"); setPrevIns(null); setPrevCash(null); }
    const force = tick > 0 && !silent;
    // Las mismas URL que pide el arranque (bootQueries.js): lo precargado se encuentra hecho.
    const readsOf = (r) => execQueries({ from: r.from, to: r.to, storeId, isAll: sf.isAll, isWeb: sf.isWeb });
    const insightsOf = (r) => {
      const i = readsOf(r)[0];
      return adminGet(i.path, { query: i.query, ttl: INSIGHTS_TTL, force, onFresh: () => on && bumpRev() });
    };
    const cashOf = (r) => {
      const c = readsOf(r)[1];
      if (!c) return Promise.resolve(null);
      return adminGet(c.path, { query: c.query, ttl: INSIGHTS_TTL, force, onFresh: () => on && bumpRev() }).catch(() => null);
    };
    const prev = prevRange || null;
    Promise.all([
      insightsOf({ from, to }),
      cashOf({ from, to }),
      prev ? insightsOf(prev).catch(() => null) : Promise.resolve(null),
      prev ? cashOf(prev) : Promise.resolve(null),
    ])
      .then(([a, c, pa, pc]) => {
        if (!on) return;
        setIns(a); setCash(c); setPrevIns(pa); setPrevCash(pc); setState("ok");
        // Período por defecto que cae en una ventana vacía: el día 1 de mes
        // «Mes» es 1→1 y el panel entero sale a ceros, que se lee como «está
        // roto» (le pasó al dueño el 1-nov-2026). Si NADIE ha elegido período
        // todavía, se sondea el primer alternativo con ventas y se salta a él;
        // la barra de filtros avisa de que se cambió y por qué, nunca en
        // silencio. `autoSwitchPeriod` marca el intento ANTES de sondear, así
        // que esto ocurre una sola vez por sesión aunque el sondeo falle, y
        // cambiar el período vuelve a disparar este efecto sin bucle.
        if ((Number(a?.totals?.count) || 0) === 0 && canAutoSwitchPeriod()) {
          autoSwitchPeriod(async (_p, r) => {
            const q = { from: r.from, to: r.to };
            if (!sf.isAll) q.stores = storeId;
            // `summary` es el agregado más barato del backend (sin filas ni
            // economía por línea): solo queremos saber si hubo alguna venta.
            const sum = await adminGet("/admin/sales-analytics/summary", { query: q, ttl: INSIGHTS_TTL }).catch(() => null);
            return (Number(sum?.current?.count) || 0) > 0;
          }).catch(() => {});
        }
      })
      .catch(() => { if (on) setState("error"); });
    return () => { on = false; };
  }, [from, to, prevRange, storeId, sf.isAll, sf.isWeb, physical, demo, tick, rev]);
  // Tras cobrar, entregar, anular o avanzar desde la lista o la ficha: las cifras se releen.
  const refresh = () => setTick((n) => n + 1);

  const tot = ins?.totals || {};
  const access = ins?.access || sales.access || {};
  const showProfit = access.profit === true;
  const showCommission = access.commission === true;
  const loading = (state === "loading" || state === "idle") && !ins;
  // T20: nada se pinta como cero mientras el dato no ha llegado; si la lectura falla, mensaje con «Reintentar».
  const failed = state === "error" && !ins;
  const salesWait = (sales.state === "loading" || sales.state === "idle") && !sales.rows.length;
  const cashTot = cash?.totals;
  // T18: «Costo» = solo materiales (waterfall.cogs); comisión del cobro y reservas son gastos variables aparte.
  const realCost = showProfit ? (tot.waterfall ? Number(tot.waterfall.cogs) || 0 : Number(tot.cost) || 0) : null;

  // Variaciones contra el período anterior: una por tarjeta, mismo contrato
  // (kpiDelta). `null` mientras no hay cifra anterior → la tarjeta pinta «—».
  const ptot = prevIns?.totals || null;
  const pCost = ptot && showProfit ? (ptot.waterfall ? Number(ptot.waterfall.cogs) || 0 : Number(ptot.cost) || 0) : null;
  const pCashTot = prevCash?.totals || null;
  const dOpts = (kind, invert = false) => ({ kind, invert, lang, fmt: (v) => m(v) });
  const deltas = {
    sales: kpiDelta(tot.sales, ptot?.sales, dOpts("money")),
    count: kpiDelta(tot.count, ptot?.count, dOpts("count")),
    units: kpiDelta(tot.units, ptot?.units, dOpts("count")),
    ticket: kpiDelta(tot.avg_ticket, ptot?.avg_ticket, dOpts("money")),
    // Cobrado y por cobrar del período anterior salen de `prevIns.totals`
    // (mismas unidades que el resto de `totals`, como tot.sales). Mientras el
    // backend no las mande vienen `undefined` y kpiDelta devuelve null: la
    // tarjeta pinta «—», nunca un $0.00 inventado.
    paid: kpiDelta(sales.totals.paid, ptot?.paid, dOpts("money")),
    balance: kpiDelta(sales.totals.balance, ptot?.balance, dOpts("money", true)),
    cost: kpiDelta(realCost, pCost, dOpts("money", true)),
    profit: kpiDelta(tot.profit, ptot?.profit, dOpts("money")),
    margin: kpiDelta(tot.margin_pct, ptot?.margin_pct, dOpts("pct")),
    cashNet: kpiDelta(cashTot ? cents(cashTot.cash_net_cents) : null, pCashTot ? cents(pCashTot.cash_net_cents) : null, dOpts("money")),
  };
  const vs = t(`adm.ex.vs.${per.period}`);
  const prevHint = prevRange ? `${t("adm.ex.kpi.vsPrev")}: ${prevRange.from} → ${prevRange.to}` : "";

  // Vendedores (insights por vendedor): de mayor a menor venta, sin los que no
  // vendieron (`zero` los cuenta); una fila = una persona (la venta sin vendedor no va).
  const sellerRows = useMemo(() => sellerRowsFromInsights(ins?.rows, { sellers: sellerList }), [ins, sellerList]);
  const sellerTot = useMemo(() => sellerRowsTotals(sellerRows.rows), [sellerRows]);
  const topSeller = sellerRows.rows[0];
  const openSeller = (code) => sellerPanel.open(code, { from, to, store: storeId, period: per.period });
  // Reporte de vendedores (PDF apaisado / Excel / CSV): con todas las tiendas, un bloque
  // por tienda (la del vendedor en su ficha) con subtotales; los sin ventas, fuera.
  const sellersReport = () => {
    const periodLabel = per.period === "range" ? `${from} → ${to}` : t(`adm.ex.period.${per.period}`);
    const storeName = sf.isAll ? t("adm.rpt.allStores") : sf.isWeb && !sf.online ? t("adm.rpt.web") : sf.store?.name || sf.store?.code || "";
    const labelOf = (id) => { const st = sf.stores.find((x) => x.id === id); return st ? `${st.code} · ${st.name}` : t("adm.sp.rpt.noStoreBlock"); };
    let groups = null;
    if (sf.isAll) {
      const byStore = new Map();
      for (const r of sellerRows.rows) {
        const key = r.establishment_id && sf.stores.some((x) => x.id === r.establishment_id) ? r.establishment_id : "none";
        if (!byStore.has(key)) byStore.set(key, { id: key, label: labelOf(key === "none" ? null : key), rows: [] });
        byStore.get(key).rows.push(r);
      }
      groups = [...byStore.values()].sort((a, b) => sellerRowsTotals(b.rows).sales - sellerRowsTotals(a.rows).sales);
    }
    return sellersReportSpec({
      rows: sellerRows.rows, groups, zero: sellerRows.zero, t, lang, showProfit, showCommission,
      title: t("adm.sp.rpt.sellersTitle", { store: storeName, period: periodLabel }),
      store: !sf.isAll && !sf.isWeb && sf.store ? sf.store : null, scope: storeName, period: { from, to }, storeLabel: labelOf,
    });
  };

  // Pedidos y etapas: cuántas ventas del período siguen pendientes, en reparto,
  // entregadas, y cuántas llevan más de 7 días sin salir (pastillas del acordeón).
  const stageOf = (r) => stageOfRow(r, stages.byOrder);
  const ops = useMemo(() => {
    const out = { pending: 0, inDelivery: 0, delivered: 0, stuck: 0 };
    const now = Date.now();
    for (const r of sales.rows) {
      const st = stageOfRow(r, stages.byOrder);
      if (st === "confirmed" || st === "in_lab" || st === "payment_pending") out.pending += 1;
      else if (st === "shipped" || st === "in_transit") out.inDelivery += 1;
      else if (st === "delivered") out.delivered += 1;
      if (isStuck(r, st, now)) out.stuck += 1;
    }
    return out;
  }, [sales.rows, stages.byOrder]);

  // Caja: por método, agrupado como el informe (efectivo · tarjetas · Zelle · otros).
  const byMethod = useMemo(() => {
    const g = { cash: 0, cards: 0, zelle: 0, other: 0 };
    for (const r of cash?.by_method || []) {
      if (r.counts_as_cash) g.cash += r.net_cents;
      else if (CARD_KINDS.has(r.kind)) g.cards += r.net_cents;
      else if (r.code === "zelle") g.zelle += r.net_cents;
      else g.other += r.net_cents;
    }
    return g;
  }, [cash]);
  const methodLabel = (row) => (row.builtin ? t(`adm.pos.method.${row.code}`) : (lang === "en" && row.label?.en) || row.label?.es || row.label?.en || row.code);
  const when = (iso) => (iso ? new Date(iso).toLocaleString(lang === "en" ? "en-US" : "es-US", { dateStyle: "short", timeStyle: "short" }) : "—");

  const scopeText = sf.isAll ? t("adm.ex.scope.all") : sf.isWeb && !sf.online ? t("adm.ex.scope.web") : `${sf.store?.code || ""} · ${sf.store?.name || ""}`;
  const meta = `${scopeText} · ${from} → ${to}`;
  const title = t("adm.ex.title");

  // Sub-pestaña (nueva o antigua) → su acordeón abierto; al abrirlo a mano, la URL lo recuerda.
  const forced = forcedAcc || SUB_ACC[sub];
  const openOf = (id) => (forced === id ? true : undefined);
  const toggled = (key) => (open) => { setForcedAcc(null); if (open) onSub?.(key); };

  const beforePrint = () => {
    // El PDF lleva todas las secciones: se abren para el clon y se devuelven.
    const details = [...(bodyRef.current?.querySelectorAll("details") || [])];
    const was = details.map((d) => d.open);
    details.forEach((d) => { d.open = true; });
    return () => details.forEach((d, i) => { d.open = was[i]; });
  };
  const xlsx = () => {
    const kpis = [
      [t("adm.ex.kpi.sales"), tot.sales], [t("adm.ex.kpi.count"), tot.count], [t("adm.ex.kpi.units"), tot.units], [t("adm.ex.kpi.ticket"), tot.avg_ticket],
      [t("adm.ex.kpi.paid"), sales.totals.paid], [t("adm.ex.kpi.balance"), sales.totals.balance],
      ...(showProfit ? [[t("adm.ex.kpi.cost"), realCost], [t("adm.ex.kpi.profit"), tot.profit], [t("adm.ex.kpi.margin"), tot.margin_pct]] : []),
      ...(cashTot && !isSeller ? [[t("adm.ex.kpi.cashNet"), cents(cashTot.cash_net_cents)]] : []),
    ];
    const sheets = [
      { name: t("adm.ex.export.kpis"), cols: [{ header: t("adm.ex.export.kpi"), key: "label", width: 30 }, { header: t("adm.ex.export.value"), key: "value", type: "money", width: 16 }], rows: [{ label: t("adm.ex.period"), value: meta }, ...kpis.map(([label, value]) => ({ label, value: value ?? "" }))] },
      ...salesSheets(sales.rows, sales.totals, { t, lang, storeLabel, stageOf }),
      ...(isAdmin ? [{
        name: t("adm.ex.export.sellers"),
        cols: [
          { header: t("adm.ex.sellers.name"), key: "name", width: 24 }, { header: t("adm.sp.col.code"), key: "code", width: 10 },
          { header: t("adm.ex.sellers.sales"), key: "sales", type: "money" }, { header: t("adm.ex.sellers.count"), key: "count", type: "int" },
          { header: t("adm.ex.sellers.units"), key: "units", type: "int" }, { header: t("adm.sp.col.ticket"), key: "ticket", type: "money" },
          ...(showProfit ? [{ header: t("adm.ex.sellers.profit"), key: "profit", type: "money" }, { header: t("adm.sp.col.avgProfit"), key: "avg_profit", type: "money" }] : []),
          ...(showCommission ? [{ header: t("adm.ex.sellers.commission"), key: "commission", type: "money" }] : []),
          { header: t("adm.ex.sellers.share"), key: "share", type: "pct" },
        ],
        rows: sellerRows.rows,
      }] : []),
      ...(cash && !isSeller ? [{
        name: t("adm.ex.export.cash"),
        cols: [{ header: t("adm.ex.cash.method"), get: methodLabel, width: 22 }, { header: t("adm.ex.cash.count"), key: "in_count", type: "int" }, { header: t("adm.ex.cash.collected"), get: (r) => cents(r.in_cents), type: "money" }, { header: t("adm.ex.cash.refunds"), get: (r) => cents(r.refund_cents), type: "money" }, { header: t("adm.ex.cash.fee"), get: (r) => cents(r.fee_cents), type: "money" }, { header: t("adm.ex.cash.net"), get: (r) => cents(r.net_cents), type: "money" }],
        rows: cash.by_method,
      }] : []),
    ];
    return { filename: `${t("adm.ex.export.name")}-${from}-${to}.xlsx`, sheets };
  };

  // Período sin NINGUNA venta: la pantalla de ceros parecía rota (le pasó al
  // dueño el día 1 de mes). Solo cuando las dos lecturas ya cargaron — mientras
  // `loading` todavía no se sabe si está vacío o si falta por llegar.
  const noSales = state === "ok" && sales.state === "ok" && !sales.rows.length && (Number(tot.count) || 0) === 0;

  const missing = sales.totals.missing;
  const missingFlag = missing ? { text: int(missing, lang), title: t("adm.ex.kpi.missing", { n: missing }) } : null;

  // Reporte profesional (PDF apaisado / Excel / CSV): cabecera con la óptica y el color de la
  // tienda, KPIs sin huecos, resúmenes de los acordeones, dos gráficas y la lista de ventas
  // (una línea por venta). Los acordeones se abren un instante para leer resúmenes y gráficas.
  const report = () => {
    const restore = beforePrint();
    try {
      // `extra.key` nombra el CONCEPTO de la tarjeta: ReportDoc decide con él
      // qué sale en la versión para compartir, nunca por el rótulo traducido.
      const kpiOf = (label, value, raw, extra = {}) => ({ label, value, raw, ...extra });
      const d = (k) => (deltas[k] ? { sub: `${deltas[k].text} ${vs}`, tone: deltas[k].zero ? undefined : deltas[k].good ? "good" : "bad" } : {});
      return salesReportSpec({
        rows: sales.rows, totals: sales.totals, access, t, lang, storeLabel, stageOf,
        scope: { store: sf.store, isAll: sf.isAll, isWeb: sf.isWeb }, period: { from, to },
        title: t("adm.rpt.execTitle", { store: sf.isAll ? t("adm.rpt.allStores") : sf.isWeb && !sf.online ? t("adm.rpt.web") : sf.store?.name || sf.store?.code || "" }),
        kpis: [
          kpiOf(t("adm.ex.kpi.sales"), m(tot.sales), tot.sales, { key: "sales", ...d("sales") }),
          kpiOf(t("adm.ex.kpi.count"), int(tot.count, lang), tot.count, { key: "count", ...d("count") }),
          kpiOf(t("adm.ex.kpi.units"), int(tot.units, lang), tot.units, { key: "units", ...d("units") }),
          kpiOf(t("adm.ex.kpi.ticket"), m(tot.avg_ticket), tot.avg_ticket, { key: "ticket", ...d("ticket") }),
          kpiOf(t("adm.ex.kpi.paid"), m(sales.totals.paid), sales.totals.paid, { key: "paid" }),
          kpiOf(t("adm.ex.kpi.balance"), m(sales.totals.balance), sales.totals.balance, { key: "balance", neg: sales.totals.balance > 0 }),
          showProfit ? kpiOf(t("adm.ex.kpi.cost"), m(realCost), realCost, { key: "cost", sub: missing ? t("adm.ex.kpi.missing", { n: missing }) : undefined, tone: missing ? "warn" : undefined }) : null,
          showProfit ? kpiOf(t("adm.ex.kpi.profit"), m(tot.profit), tot.profit, { key: "profit", neg: Number(tot.profit) < 0, ...d("profit") }) : null,
          showProfit ? kpiOf(t("adm.ex.kpi.margin"), pct(tot.margin_pct), tot.margin_pct, { key: "margin" }) : null,
          !sf.isWeb && !isSeller && cashTot ? kpiOf(t("adm.ex.kpi.cashNet"), m(cents(cashTot.cash_net_cents)), cents(cashTot.cash_net_cents), { key: "cash", neg: cashTot.cash_net_cents < 0 }) : null,
        ],
        summaries: summariesFromAccordions(bodyRef.current),
        charts: collectCharts(bodyRef.current, { max: 2 }),
      });
    } finally { restore?.(); }
  };
  // PDF (reporte formal) · Excel (libro) · CSV: en la barra global del panel. En demo no hay nada que exportar.
  useRegisterExport(demo ? null : menuHandlers({ targetRef: bodyRef, title, name: t("adm.ex.export.name"), meta, xlsx, beforePrint, report }));

  return (
    <div className="adm-section ex-root adm-exec-hub">
      <div className="ex-head">
        {/* The help says what THIS reader sees: cost, profit and margin only leave the server with costs.view (redactInsights), so the copy must not promise them to a manager without it (QA D-R8). */}
        <h2>{title}<HelpTip topic={showProfit ? "exec.overview" : "exec.overviewPlain"} size={16} /></h2>
        <p>{t(showProfit ? "adm.ex.sub" : "adm.ex.subPlain")} <HelpTip topic="exec.storeFilter" size={12} /> <HelpTip topic="exec.period" size={12} /></p>
        <span className={`ex-scope adm-noprint ${state === "loading" ? "busy" : ""}`} title={prevHint || undefined}>
          <Icon name="calendar" size={12} />{scopeText} · {from} → {to}
          {state === "error" && <em className="ex-note err">{t("adm.ex.loadFailed")}</em>}
        </span>
      </div>

      {/* Primero qué hay que hacer HOY, después cómo fue el período: lo que hay
          pendiente ahora mismo (laboratorio, por entregar, atrasados, dinero en
          la calle…) no depende del período, así que el día 1 del mes la pantalla
          sigue diciendo algo en vez de salir a ceros. Va FUERA de `bodyRef` a
          propósito: el reporte en PDF/Excel es del período elegido y esta franja
          es el estado de hoy. */}
      <BacklogStrip me={me} go={go} />

      {failed && (
        <div className="adm-demo-banner ex-fail" role="alert">
          {t("adm.ex.loadFailed")} <button type="button" className="btn" onClick={refresh}>{t("adm.ss.retry")}</button>
        </div>
      )}
      <div ref={bodyRef} hidden={failed || undefined} className={state === "loading" && ins ? "adm-revalidating" : undefined} aria-busy={state === "loading" && ins ? true : undefined}>
        {demo && <div className="adm-demo-banner">{t("adm.ex.demo")}</div>}

        <div className="ex-kpis">
          <Kpi label={t("adm.ex.kpi.sales")} value={m(tot.sales)} delta={deltas.sales} vs={vs} prevHint={prevHint} hint={t("adm.ex.kpi.h.sales")} help="exec.kpi.sales" loading={loading} onClick={() => go("salesboard")} />
          <Kpi label={t("adm.ex.kpi.count")} value={int(tot.count, lang)} delta={deltas.count} vs={vs} prevHint={prevHint} hint={t("adm.ex.kpi.h.count")} loading={loading} onClick={() => go("possales")} />
          <Kpi label={t("adm.ex.kpi.units")} value={int(tot.units, lang)} delta={deltas.units} vs={vs} prevHint={prevHint} hint={t("adm.ex.kpi.h.units")} loading={loading} />
          <Kpi label={t("adm.ex.kpi.ticket")} value={m(tot.avg_ticket)} delta={deltas.ticket} vs={vs} prevHint={prevHint} hint={t("adm.ex.kpi.h.ticket")} loading={loading} />
          <Kpi label={t("adm.ex.kpi.paid")} value={sales.state === "error" && !sales.rows.length ? "—" : m(sales.totals.paid)} delta={deltas.paid} vs={vs} prevHint={prevHint} hint={t("adm.ex.kpi.h.paid")} help="exec.kpi.collected" loading={salesWait} onClick={isAdmin || physical ? () => go("cash") : undefined} />
          <Kpi label={t("adm.ex.kpi.balance")} value={sales.state === "error" && !sales.rows.length ? "—" : m(sales.totals.balance)} neg={sales.totals.balance > 0} delta={deltas.balance} vs={vs} prevHint={prevHint} hint={t("adm.ex.kpi.h.balance")} help="exec.kpi.balance" loading={salesWait} onClick={() => go("possales")} />
          {showProfit && <Kpi label={t("adm.ex.kpi.cost")} value={<CostBreakdown from={from} to={to} store={sf.isAll ? "" : storeId} expected={realCost}>{m(realCost)}</CostBreakdown>} flag={missingFlag} delta={deltas.cost} vs={vs} prevHint={prevHint} hint={t("adm.ex.kpi.h.cost")} help="exec.kpi.cost" loading={loading} />}
          {showProfit && <Kpi label={t("adm.ex.kpi.profit")} value={m(tot.profit)} neg={Number(tot.profit) < 0} delta={deltas.profit} vs={vs} prevHint={prevHint} hint={t("adm.ex.kpi.h.profit")} help="exec.kpi.profit" loading={loading} onClick={isAdmin ? () => go("costs", { sub: "profit" }) : undefined} />}
          {showProfit && <Kpi label={t("adm.ex.kpi.margin")} value={pct(tot.margin_pct)} delta={deltas.margin} vs={vs} prevHint={prevHint} hint={t("adm.ex.kpi.h.margin")} help="exec.kpi.margin" loading={loading} />}
          {/* Sin cifra de caja la tarjeta NO se pinta: un «—» o un «$0.00» se lee
              como «la caja está a cero», que es peor que no decir nada. */}
          {!sf.isWeb && !isSeller && (cashTot || loading) && <Kpi label={t("adm.ex.kpi.cashNet")} value={cashTot ? m(cents(cashTot.cash_net_cents)) : "0"} neg={cashTot ? cashTot.cash_net_cents < 0 : false} delta={deltas.cashNet} vs={vs} prevHint={prevHint} hint={t("adm.ex.kpi.h.cashNet")} help="exec.cash" loading={loading} onClick={() => go("cash")} />}
        </div>

        {noSales && <EmptyPeriod kind="sales" />}

        <AccordionGroup>
          <Accordion id="ex-stages" icon="receipt" title={t("adm.ex.acc.stages")} subtitle={t("adm.ex.acc.stagesSub")} badge={sales.totals.count || null} right={<HelpTip topic={showProfit ? "exec.orders" : "exec.ordersPlain"} />}
            open={openOf("ex-stages")} onToggle={toggled("stages")}
            summary={hold([
              { label: t("adm.ex.pill.sales"), value: m(sales.totals.total), strong: true },
              { label: t("adm.ex.pill.pending"), value: int(ops.pending, lang), tone: ops.stuck ? "bad" : ops.pending ? "warn" : "muted", hint: ops.stuck ? t("adm.ex.stg.stuck", { n: ops.stuck }) : undefined },
              { label: t("adm.ex.pill.inDelivery"), value: int(ops.inDelivery, lang) },
              { label: t("adm.ex.pill.delivered"), value: int(ops.delivered, lang), tone: "good" },
              sales.totals.balance > 0 ? { label: t("adm.ex.pill.balance"), value: m(sales.totals.balance), tone: "bad" } : null,
            ], salesWait)}>
            <OrdersStagesView data={sales} stages={stages} storeLabel={sf.isAll ? storeLabel : null} params={listParams} me={me} compact onChanged={refresh} />
          </Accordion>

          {/* Cobros y caja = estado de la tienda: el vendedor no lo ve. */}
          {!sf.isWeb && !isSeller && (
            <Accordion id="ex-cash" icon="wallet" title={t("adm.ex.acc.cash")} subtitle={t("adm.ex.acc.cashSub")} right={<HelpTip topic="exec.cash" />}
              summary={cashTot ? [
                { label: t("adm.ex.pill.cash"), value: m(cents(byMethod.cash)), strong: true },
                { label: t("adm.ex.pill.cards"), value: m(cents(byMethod.cards)) },
                { label: t("adm.ex.pill.zelle"), value: m(cents(byMethod.zelle)) },
                byMethod.other ? { label: t("adm.ex.pill.other"), value: m(cents(byMethod.other)) } : null,
                { label: t("adm.ex.pill.in"), value: m(cents(cashTot.movements_in_cents)), tone: "good" },
                { label: t("adm.ex.pill.out"), value: m(cents(cashTot.movements_out_cents)), tone: cashTot.movements_out_cents > 0 ? "bad" : "muted" },
                { label: t("adm.ex.pill.net"), value: m(cents(cashTot.cash_net_cents)), strong: true, tone: cashTot.cash_net_cents < 0 ? "bad" : undefined },
              ] : [{ label: "", value: t("adm.ex.pill.noCash"), tone: "muted" }]}>
              {!cash ? <div className="adm-nodata">{t("adm.ex.cash.noPayments")}</div> : (
                <div className="ex-two">
                  <div>
                    <h4>{t("adm.ex.cash.method")}</h4>
                    {!cash.by_method?.length ? <div className="adm-nodata">{t("adm.ex.cash.noPayments")}</div> : (
                      <div className="adm-table-wrap">
                        <table className="adm-table dense responsive">
                          <thead><tr><th>{t("adm.ex.cash.method")}</th><th className="r">{t("adm.ex.cash.count")}</th><th className="r">{t("adm.ex.cash.collected")}</th><th className="r">{t("adm.ex.cash.refunds")}</th><th className="r">{t("adm.ex.cash.fee")}</th><th className="r">{t("adm.ex.cash.net")}</th></tr></thead>
                          <tbody>
                            {cash.by_method.map((r) => (
                              <tr key={r.code}>
                                <td data-label={t("adm.ex.cash.method")}><b>{methodLabel(r)}</b></td>
                                <td data-label={t("adm.ex.cash.count")} className="r num">{int(r.in_count, lang)}</td>
                                <td data-label={t("adm.ex.cash.collected")} className="r num">{m(cents(r.in_cents))}</td>
                                <td data-label={t("adm.ex.cash.refunds")} className="r num muted">{r.refund_cents ? `−${m(cents(r.refund_cents))}` : "—"}</td>
                                <td data-label={t("adm.ex.cash.fee")} className="r num muted">{r.fee_cents ? `−${m(cents(r.fee_cents))}` : "—"}</td>
                                <td data-label={t("adm.ex.cash.net")} className="r num"><b>{m(cents(r.net_cents))}</b></td>
                              </tr>
                            ))}
                          </tbody>
                          <tfoot><tr><td colSpan="5">{t("adm.ex.so.total")}</td><td className="r num">{m(cents(cashTot.payments_cents))}</td></tr></tfoot>
                        </table>
                      </div>
                    )}
                  </div>
                  <div>
                    <h4>{t("adm.ex.cash.movements")}</h4>
                    {!cash.movements?.length ? <div className="adm-nodata">{t("adm.ex.cash.noMovements")}</div> : (
                      <div className="adm-table-wrap">
                        <table className="adm-table dense responsive">
                          <thead><tr><th>{t("adm.ex.cash.when")}</th><th>{t("adm.ex.cash.kind")}</th><th>{t("adm.ex.cash.reason")}</th><th>{t("adm.ex.cash.who")}</th><th className="r">{t("adm.ex.cash.amount")}</th></tr></thead>
                          <tbody>
                            {cash.movements.slice(0, 8).map((x) => (
                              <tr key={x.id}>
                                <td data-label={t("adm.ex.cash.when")}>{when(x.at)}</td>
                                <td data-label={t("adm.ex.cash.kind")}><span className={`adm-chip ${x.kind === "out" ? "bad" : "ok"}`}>{t(`adm.cash.mv.${x.kind}`)}</span></td>
                                <td data-label={t("adm.ex.cash.reason")}>{t(x.category ? `adm.cash.cat.${x.category}` : "adm.cash.cat.none")}{x.note && <small className="muted"> · {x.note}</small>}</td>
                                <td data-label={t("adm.ex.cash.who")}>{x.by?.name || "—"}</td>
                                <td data-label={t("adm.ex.cash.amount")} className={`r num ${x.kind === "out" ? "neg" : "pos"}`}>{x.kind === "out" ? "−" : "+"}{m(cents(x.amount_cents))}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                        {cash.movements.length > 8 && <small className="muted">{t("adm.ex.cash.more", { n: cash.movements.length - 8 })}</small>}
                      </div>
                    )}
                    <button type="button" className="ex-link" onClick={() => go("cash")}>{t("adm.ex.cash.openCash")} <Icon name="arrowRight" size={13} /></button>
                  </div>
                </div>
              )}
            </Accordion>
          )}

          {isAdmin && (
            <Accordion id="ex-sellers" icon="sellers" title={t("adm.ex.acc.sellers")} subtitle={t("adm.ex.acc.sellersSub")} badge={sellerRows.rows.length || null}
              right={<span className="ex-bar-item"><ExportMenu report={sellersReport} name={t("adm.sp.rpt.sellersName")} title={t("adm.ex.acc.sellers")} /><HelpTip topic="exec.sellers.quota" /></span>}
              summary={hold([
                topSeller ? { label: t("adm.ex.pill.top"), value: `${topSeller.name} · ${m(topSeller.sales)}`, strong: true } : null,
                showCommission && sellerTot.hasCommission ? { label: t("adm.ex.pill.commission"), value: m(sellerTot.commission) } : null,
                showProfit && sellerTot.hasProfit ? { label: t("adm.ex.pill.profit"), value: m(sellerTot.profit), tone: sellerTot.profit < 0 ? "bad" : "good" } : null,
              ], loading)}>
              {!sellerRows.rows.length ? <div className="adm-nodata">{t("adm.ex.sellers.empty")}</div> : (
                <div className="adm-table-wrap">
                  <table className="adm-table dense responsive">
                    <thead><tr><th>{t("adm.ex.sellers.name")}</th><th className="r">{t("adm.ex.sellers.sales")}</th><th className="r">{t("adm.ex.sellers.count")}</th><th className="r">{t("adm.sp.col.ticket")}</th>{showProfit && <th className="r">{t("adm.ex.sellers.profit")}</th>}{showProfit && <th className="r">{t("adm.sp.col.avgProfit")}<HelpTip topic="exec.sellers.avgProfit" size={12} /></th>}{showCommission && <th className="r">{t("adm.ex.sellers.commission")}<HelpTip topic="exec.sellers.commission" size={12} /></th>}<th className="r">{t("adm.ex.sellers.share")}<HelpTip topic="exec.sellers.quota" size={12} /></th></tr></thead>
                    <tbody>
                      {sellerRows.rows.map((r) => (
                        <tr key={r.code} className="ord-row sp-rowlink" onClick={() => openSeller(r.code)} title={t("adm.sp.open")}>
                          <td data-label={t("adm.ex.sellers.name")}><b>{r.name}</b><small className="muted"> · {r.code}</small></td>
                          <td data-label={t("adm.ex.sellers.sales")} className="r num"><b>{m(r.sales)}</b></td>
                          <td data-label={t("adm.ex.sellers.count")} className="r num">{int(r.count, lang)} <small className="muted">· {int(r.units, lang)} {t("adm.ex.sellers.units").toLowerCase()}</small></td>
                          <td data-label={t("adm.sp.col.ticket")} className="r num">{m(r.ticket)}</td>
                          {showProfit && <td data-label={t("adm.ex.sellers.profit")} className={`r num ${Number(r.profit) < 0 ? "neg" : ""}`}>{m(r.profit)} <small className="muted">{pct(r.margin_pct)}</small></td>}
                          {showProfit && <td data-label={t("adm.sp.col.avgProfit")} className={`r num ${Number(r.avg_profit) < 0 ? "neg" : ""}`}>{m(r.avg_profit)}</td>}
                          {showCommission && <td data-label={t("adm.ex.sellers.commission")} className="r num">{m(r.commission)}</td>}
                          <td data-label={t("adm.ex.sellers.share")} className="r num muted">{pct(r.share)}</td>
                        </tr>
                      ))}
                    </tbody>
                    <tfoot>
                      <tr>
                        <td>{t("adm.ex.sellers.total")}</td>
                        <td className="r num">{m(sellerTot.sales)}</td>
                        <td className="r num">{int(sellerTot.count, lang)}</td>
                        <td className="r num">{m(sellerTot.ticket)}</td>
                        {showProfit && <td className="r num">{m(sellerTot.profit)}</td>}
                        {showProfit && <td className="r num">{m(sellerTot.avg_profit || 0)}</td>}
                        {showCommission && <td className="r num">{m(sellerTot.commission)}</td>}
                        <td className="r num">{pct(sellerTot.share)}</td>
                      </tr>
                    </tfoot>
                  </table>
                </div>
              )}
              {sellerRows.zero > 0 && <p className="sp-zero">{t("adm.sp.zero", { n: sellerRows.zero })}</p>}
            </Accordion>
          )}
          {sellerPanel.panel}

          {isAdmin && showProfit && (
            <Accordion id="ex-costs" icon="costs" title={t("adm.ex.acc.costs")} subtitle={t("adm.ex.acc.costsSub")} open={openOf("ex-costs")} onToggle={toggled("costs")}
              summary={hold([
                { label: t("adm.ex.pill.cost"), value: m(realCost), strong: true },
                { label: t("adm.ex.pill.profit"), value: m(tot.profit), tone: Number(tot.profit) < 0 ? "bad" : "good" },
                { label: t("adm.ex.pill.margin"), value: pct(tot.margin_pct) },
              ], loading)}>
              <ExecutiveCosts range={dates} store={sf.isAll ? "" : storeId} go={go} onSeller={openSeller} channels={(sel) => <SellerChannels by_source={sel.by_source} compact />} />
            </Accordion>
          )}

          {isAdmin && (
            <Accordion id="ex-trends" icon="trendUp" title={t("adm.ex.acc.trends")} subtitle={t("adm.ex.acc.trendsSub")} open={openOf("ex-trends")} onToggle={toggled("trends")}
              summary={hold([
                topSeller ? { label: t("adm.ex.pill.top"), value: `${topSeller.name} · ${m(topSeller.sales)}` } : null,
                { label: t("adm.ex.pill.count"), value: int(sales.totals.count, lang) },
              ], salesWait)}>
              {showProfit && <button type="button" className="ex-link" onClick={() => go("products", { sub: "rules-statement" })}><Icon name="receipt" size={13} /> {t("adm.fin.st.open")} <Icon name="arrowRight" size={13} /></button>}
              <Trends rows={sales.rows} range={dates} web={sf.isAll || sf.isWeb} sellers={sellerRows.rows} zero={sellerRows.zero} onSeller={openSeller} go={go} showCommission={showCommission} loading={sales.state === "loading"} />
            </Accordion>
          )}

          {isAdmin && (
            <Accordion id="ex-catalog" icon="glasses" title={t("adm.ex.acc.catalog")} subtitle={t("adm.ex.acc.catalogSub")}
              summary={[
                { label: t("adm.ex.pill.frames"), value: int(products.length, lang), strong: true },
                { label: t("adm.ex.pill.cases"), value: int(cases.length, lang) },
                { label: t("adm.ex.pill.brands"), value: int(new Set(products.map((p) => p.brand)).size, lang) },
              ]}>
              <div className="ex-catalog"><CatalogMini go={go} bare /></div>
            </Accordion>
          )}

        </AccordionGroup>
      </div>
    </div>
  );
}
