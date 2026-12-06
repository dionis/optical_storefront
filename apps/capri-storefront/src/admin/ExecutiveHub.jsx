// Dónde se usa: sección Ejecutivo de /admin (pestaña "exec"). La cabina del dueño en UNA pantalla SIN desplazamiento (F12,
// 6-dic-2026): cabecera de una línea («Ejecutivo» + «?» + distintivo «Cuadra ✔») → «Ahora mismo» (BacklogStrip, ≤ 64 px) →
// TODAS las cifras del período en una rejilla compacta (6×2 / 4×3, KpiRow dense) → seis tarjetas de sección (SectionCards).
// Nada se expande dentro de la página: TODA tarjeta (cada casilla de «Ahora mismo», cada cifra, cada sección y el distintivo de
// cuadre) abre una ventana de detalle (ui/DetailModal) con el desglose exacto de ESA cifra para la misma tienda y el mismo período.
//
// El REGISTRO de tarjetas y ventanas vive en exec/details.jsx (una entrada por tarjeta; de ahí salen la tarjeta y su ventana); los
// cuerpos en exec/ExecBodies.jsx (cifras) y exec/SectionBodies.jsx (secciones, los de los antiguos acordeones). Este archivo solo
// LEE (las mismas rutas de antes), arma el contexto `ex` y pinta. La ventana abierta vive en la dirección: `?d=ventas`, `?d=pedidos`…
// (recargar la reabre). Las secciones y las listas se piden AL ABRIR la ventana: el Ejecutivo cerrado no lee lo que nadie mira.
//
// Las cifras (EXACTAMENTE las mismas rutas y campos de antes; solo cambia cómo se pintan y se leen):
//   · /admin/sales-analytics/insights → ventas, nº, unidades, ticket, costo (waterfall.cogs), ganancia bruta, margen, ingreso neto
//     y margen de contribución (totals.waterfall).   · /admin/pos/cash-report → efectivo en caja.
//   · useStoreSales → cobrado y por cobrar.   · /admin/pos/start-map → «Ahora mismo» (no depende del período).
//   · El mismo par de lecturas del período anterior alimenta las variaciones.
// Todas las lecturas pasan por useAdminQuery (la misma URL que precarga el arranque, bootQueries.execQueries): nada de ceros
// mientras carga, el dato anterior se atenúa, y un error enseña «Reintentar». Dinero, % y variaciones: Money / Pct / Delta.
//
// Quien lo abre decide lo que ve (privacidad, no estética):
//   · Costo, ganancia y margen SOLO cuando el servidor los manda (`access.profit`, lib/sales-insights.ts redactInsights).
//   · Caja fuera para el VENDEDOR (regla del dueño: ni siquiera de su tienda).
//   · Importes de las tarjetas por etapa: solo administrador (StoreOrders.jsx).   · El distintivo de cuadre: solo dueño y superadmin.
// Exportar se registra en la barra con useRegisterExport (PDF = reporte formal; Excel = libro con KPI, ventas, vendedores y caja).
//
//   <ExecutiveHub me={me} go={go} sub={nav.params.sub} onSub={onSub} params={nav.params} />
// `params` sigue el contrato de StoreOrders.jsx (seller / stage / q / period / from / to / store / order): la lista de «Pedidos y
// etapas» abre ya filtrada por ese elemento. `sub` (stages / trends / costs…) abre la ventana de esa sección.
// ── Mapa del módulo (F12 · 6-dic-2026) ──
// Pantalla: pestaña `exec` (Ejecutivo) · grupo Resumen · dueño y superadmin; supervisor y encargado (sobre sus tiendas)
// Lee: GET /admin/sales-analytics/summary, /admin/sales-analytics/insights, /admin/pos/cash-report, /admin/pos/start-map y, solo al
//      abrir una ventana, /admin/sellers (las de lectura pasan por useAdminQuery/adminCache)
// Usa: AdminShell.jsx, BacklogStrip.jsx, Reconcile.jsx, EmptyPeriod.jsx, GlobalFilterBar.jsx, StoreOrders.jsx, exec/details.jsx,
//      ui/index.js y 9 más
// Estilos: exec.css
// Lo usan: AdminDashboard.jsx, adminBoot.js
// Regla: Cascada Ventas → Costo → Ganancia bruta → Margen; «Resultado» necesita fijos mensuales y NO sale aquí (está en
//        Resultado por tienda y Estado mensual).
import { useEffect, useMemo, useRef, useState } from "react";
import { useLang } from "../i18n/LanguageContext.jsx";
import Icon from "./icons.jsx";
import { adminGet } from "./adminApi.js";
import { execQueries, startMapQuery, WORK_TTL } from "./bootQueries.js";
import { isDemoLogin } from "./adminAuth.js";
import { money as fmtMoney } from "./adminOrders.js";
import { useCatalog } from "../data/catalogStore.js";
import { DetailModal, ErrorState, KpiRow, PageHeader, SectionCard, SectionCards, fmtDay, todayYmd, addDaysYmd, useAdminQuery } from "./ui/index.js";
import EmptyPeriod from "./EmptyPeriod.jsx";
import BacklogStrip from "./BacklogStrip.jsx";
import { ReconcileBadge, canSeeReconcile, useReconcile } from "./Reconcile.jsx";
import { useStoreFilter } from "./StoreFilter.jsx";
import { navGroupsFor, tabsOf } from "./AdminShell.jsx";
import { menuHandlers, useRegisterExport } from "./GlobalFilterBar.jsx";
import { applyPeriodParams, autoSwitchPeriod, canAutoSwitchPeriod, usePeriodFilter } from "./periodStore.js";
import { datesOf, isStuck, paramsKey, pct, salesReportSpec, salesSheets, stageOfRow, storeLabelFor, useOrderStages, useStoreSales } from "./StoreOrders.jsx";
import { collectCharts } from "./ReportDoc.jsx";
import { kpiDelta } from "./charts.jsx";
import { fetchSellers } from "./adminSellers.js";
import { sellerRowsFromInsights, sellerRowsTotals, sellersReportSpec, useSellerPanel } from "./SellerPanel.jsx";
import { allEntries, describe } from "./exec/details.jsx";
import "./exec.css";

/**
 * Destinos de go("exec", { sub }): abren la ventana de su sección. Los antiguos se mapean:
 * sales / detail / orders → stages · overview → trends.
 */
export const EXEC_TABS = ["stages", "trends", "costs", "sales", "overview", "detail", "orders"];
const SUB_SLUG = { stages: "pedidos", sales: "pedidos", detail: "pedidos", orders: "pedidos", trends: "tendencias", overview: "tendencias", costs: "costos" };
const CARD_KINDS = new Set(["card", "debit", "credit"]);
/** Las ventanas que necesitan la lista de vendedores (tienda de cada uno y los que no vendieron). */
const NEEDS_SELLERS = new Set(["vendedores", "tendencias", "costos"]);

/** Mientras el dato no ha llegado, los resúmenes de sección dicen «…», nunca un cero. */
const hold = (pills, waiting) => (waiting ? pills.filter(Boolean).map((p) => ({ label: p.label, value: "…" })) : pills.filter(Boolean));

const int = (n, lang) => (Number(n) || 0).toLocaleString(lang === "en" ? "en-US" : "es-US");
const cents = (c) => (Number(c) || 0) / 100;

/** Las lecturas de la tira (insights y caja) con caché: al volver a la pestaña se pintan al instante. */
const INSIGHTS_TTL = WORK_TTL;
export { execQueries };

/** La ventana abierta según la dirección (`?d=`), leída sin romper el resto de parámetros. */
const readD = () => (typeof window === "undefined" ? null : new URLSearchParams(window.location.search).get("d"));
/** Escribe `?d=` (o lo quita) sin recargar ni añadir historial; `go()` limpia la dirección al cambiar de pantalla. */
function writeD(slug) {
  if (typeof window === "undefined") return;
  const u = new URL(window.location.href);
  if (slug) u.searchParams.set("d", slug); else u.searchParams.delete("d");
  window.history.replaceState({}, "", u.toString());
}

/**
 * Pantalla de pestaña `exec` (Ejecutivo). Props: me, go, sub, onSub, params. El contexto, los datos y las
 * reglas están en la cabecera de este archivo.
 */
export default function ExecutiveHub({ me, go, sub, onSub, params = null }) {
  const { t, lang } = useLang();
  const demo = isDemoLogin();
  const sf = useStoreFilter(me);
  const isAdmin = !me || me.is_admin !== false;
  // Regla del dueño: «un vendedor no ve el estado general de nada, ni siquiera de su propia tienda». De ahí cuelga todo lo de
  // caja: es el estado de la tienda, no sus ventas. El costo NO cuelga de aquí, sino de `showProfit` (lo decide el servidor).
  const isSeller = me?.role === "seller";
  // Período GLOBAL del panel (la barra de AdminShell): aquí solo se lee.
  const per = usePeriodFilter();
  const { from, to } = per;
  const dates = useMemo(() => datesOf(per.range), [per.range]);
  const storeId = sf.storeId;
  const m = (v) => fmtMoney(v, "usd", lang);
  const storeLabel = useMemo(() => storeLabelFor(sf.stores, t), [sf.stores, t]);

  // La ventana de detalle abierta: la dirección manda (`?d=`); abrir/cerrar la reescribe.
  const [openSlug, setOpenSlug] = useState(readD);
  const setD = (slug) => { setOpenSlug(slug || null); writeD(slug); };
  // Salto con elemento (contrato de StoreOrders.jsx): tienda y período a la barra; vendedor / etapa / texto / pedido a la lista,
  // que abre filtrada. Un salto interno (panel del vendedor → «Ver sus pedidos») hace lo mismo sin cambiar de pestaña, porque el
  // dueño no tiene la pestaña "storeorders".
  const [listParams, setListParams] = useState(params);
  const pkey = paramsKey(params);
  useEffect(() => {
    if (!params) return;
    if (params.store) sf.setStoreId(params.store);
    applyPeriodParams(params);
    if (params.seller || params.stage || params.q || params.order) { setListParams(params); setD("pedidos"); }
  }, [pkey]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (SUB_SLUG[sub]) setD(SUB_SLUG[sub]); }, [sub]); // eslint-disable-line react-hooks/exhaustive-deps
  const tabs = useMemo(() => tabsOf(navGroupsFor(me)), [me]);
  const canGo = (tab) => tabs.includes(tab);
  const goFull = (tab, p = {}) => { setD(null); go(tab, p); };
  const goFromPanel = (tab, p = {}) => {
    if (tab === "storeorders" && !tabs.includes("storeorders")) {
      if (p.store) sf.setStoreId(p.store);
      applyPeriodParams(p);
      setListParams({ ...p, _n: Date.now() });
      setD("pedidos");
      onSub?.("stages");
      return;
    }
    go(tab, p);
  };
  // Cifras del período: insights (ventas, costo, ganancia, por vendedor) y caja
  // (cobros por método, movimientos), y las mismas dos del período anterior (las
  // variaciones de TODAS las tarjetas). useAdminQuery: caché con refresco por
  // detrás, el dato anterior se atenúa al cambiar de tienda o período, el error
  // enseña «Reintentar». Las URL son las que precarga el arranque (bootQueries).
  const prevRange = per.prevRange;
  const cur = execQueries({ from, to, storeId, isAll: sf.isAll, isWeb: sf.isWeb });
  const prv = prevRange ? execQueries({ from: prevRange.from, to: prevRange.to, storeId, isAll: sf.isAll, isWeb: sf.isWeb }) : [];
  const insQ = useAdminQuery(cur[0].path, { params: cur[0].query, ttl: INSIGHTS_TTL, enabled: !demo });
  const cashQ = useAdminQuery(cur[1]?.path, { params: cur[1]?.query, ttl: INSIGHTS_TTL, enabled: !demo && Boolean(cur[1]) && !isSeller });
  const pInsQ = useAdminQuery(prv[0]?.path, { params: prv[0]?.query, ttl: INSIGHTS_TTL, enabled: !demo && Boolean(prv[0]) });
  const pCashQ = useAdminQuery(prv[1]?.path, { params: prv[1]?.query, ttl: INSIGHTS_TTL, enabled: !demo && Boolean(prv[1]) && !isSeller });
  const ins = insQ.data || null;
  const cash = cashQ.data || null;
  const prevIns = pInsQ.data || null;
  const prevCash = pCashQ.data || null;
  const sales = useStoreSales({ from, to, storeId });
  const stages = useOrderStages({ from, to, storeId });
  const { products, cases } = useCatalog();
  const bodyRef = useRef(null);
  // Vendedores (solo el dueño/superadmin los ve): la lista de fichas da la tienda de cada uno (bloques por tienda del reporte) y
  // cuántos no vendieron. F12: se pide SOLO al abrir una ventana que la usa; el Ejecutivo cerrado no la lee.
  const [sellerList, setSellerList] = useState([]);
  const sellerPanel = useSellerPanel({ go: goFromPanel, me });
  const wantSellers = NEEDS_SELLERS.has(openSlug);
  useEffect(() => {
    if (demo || !isAdmin || !wantSellers) return undefined;
    let on = true;
    fetchSellers().then((r) => { if (on) setSellerList(r?.sellers || []); }).catch(() => {});
    return () => { on = false; };
  }, [demo, isAdmin, wantSellers]);
  // «Ahora mismo» (no depende del período): una sola lectura que comparten la franja y las ventanas de sus casillas.
  const smq = startMapQuery(sf.isAll ? "" : storeId);
  const nowQ = useAdminQuery(smq.path, { params: smq.query, ttl: smq.ttl, enabled: !demo });
  const rec = useReconcile(me, { enabled: !demo && canSeeReconcile(me) && isAdmin });

  const tot = ins?.totals || {};
  // Período por defecto que cae en una ventana vacía: el día 1 de mes «Mes» es
  // 1→1 y el panel entero sale a ceros, que se lee como «está roto» (le pasó al
  // dueño el 1-nov-2026). Si NADIE ha elegido período todavía, se sondea el
  // primer alternativo con ventas y se salta a él; la barra de filtros avisa de
  // que se cambió y por qué, nunca en silencio. `autoSwitchPeriod` marca el
  // intento ANTES de sondear: ocurre una sola vez por sesión aunque el sondeo
  // falle, y cambiar el período vuelve a disparar este efecto sin bucle.
  const emptyWindow = insQ.status === "ready" && (Number(tot.count) || 0) === 0;
  useEffect(() => {
    if (!emptyWindow || !canAutoSwitchPeriod()) return;
    autoSwitchPeriod(async (_p, r) => {
      const q = { from: r.from, to: r.to };
      if (!sf.isAll) q.stores = storeId;
      // `summary` es el agregado más barato del backend (sin filas ni economía
      // por línea): solo queremos saber si hubo alguna venta.
      const sum = await adminGet("/admin/sales-analytics/summary", { query: q, ttl: INSIGHTS_TTL }).catch(() => null);
      return (Number(sum?.current?.count) || 0) > 0;
    }).catch(() => {});
  }, [emptyWindow, from, to]); // eslint-disable-line react-hooks/exhaustive-deps
  // Tras cobrar, entregar, anular o avanzar desde la lista o la ficha: las cifras se releen.
  const refresh = () => { insQ.refresh(); cashQ.refresh(); };

  const access = ins?.access || sales.access || {};
  const showProfit = access.profit === true;
  const showCommission = access.commission === true;
  // T20: nada se pinta como cero mientras el dato no ha llegado; si la lectura falla, mensaje con «Reintentar».
  const loading = insQ.loading;
  const failed = insQ.status === "error";
  const dim = insQ.dim;
  const salesWait = (sales.state === "loading" || sales.state === "idle") && !sales.rows.length;
  const salesFailed = sales.state === "error" && !sales.rows.length;
  const cashTot = cash?.totals;
  // T18: «Costo» = solo materiales (waterfall.cogs); comisión del cobro y reservas son gastos variables aparte.
  const realCost = showProfit ? (tot.waterfall ? Number(tot.waterfall.cogs) || 0 : Number(tot.cost) || 0) : null;
  const wf = tot.waterfall || null;
  // «Ganancia bruta» = la de la cascada (ingreso neto − costo de lo vendido), la MISMA cifra que el Estado mensual,
  // Rentabilidad y el desglose de un pedido. `totals.profit` (neto − costo − comisiones) es otra línea y no se
  // muestra con ese nombre; los gastos variables se ven en «Margen de contribución» (Ver más).
  const grossProfit = wf ? Number(wf.gross_profit) || 0 : tot.profit;
  const grossPct = wf && wf.gross_profit_pct != null ? wf.gross_profit_pct : tot.margin_pct;

  // Variaciones contra el período anterior: una por tarjeta, mismo contrato
  // (kpiDelta). `null` mientras no hay cifra anterior → la tarjeta pinta «—».
  const ptot = prevIns?.totals || null;
  const pGrossProfit = ptot ? (ptot.waterfall ? Number(ptot.waterfall.gross_profit) || 0 : ptot.profit) : undefined;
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
    profit: kpiDelta(grossProfit, pGrossProfit, dOpts("money")),
    margin: kpiDelta(grossPct, ptot?.waterfall?.gross_profit_pct ?? ptot?.margin_pct, dOpts("pct")),
    cashNet: kpiDelta(cashTot ? cents(cashTot.cash_net_cents) : null, pCashTot ? cents(pCashTot.cash_net_cents) : null, dOpts("money")),
    net: kpiDelta(wf?.net ?? tot.net, ptot?.waterfall?.net ?? ptot?.net, dOpts("money")),
    contribution: kpiDelta(wf?.contribution, ptot?.waterfall?.contribution, dOpts("money")),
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
  // entregadas, y cuántas llevan más de 7 días sin salir (resumen de la sección).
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

  // Resúmenes de cabecera de las secciones (y del PDF): solo lo que las tarjetas
  // NO dicen. Nada de ventas, por cobrar, costo, ganancia ni margen repetidos.
  const summaries = {
    stages: hold([
      { label: t("adm.ex.pill.pending"), value: int(ops.pending, lang), hint: ops.stuck ? t("adm.ex.stg.stuck", { n: ops.stuck }) : undefined },
      { label: t("adm.ex.pill.inDelivery"), value: int(ops.inDelivery, lang) },
      { label: t("adm.ex.pill.delivered"), value: int(ops.delivered, lang) },
    ], salesWait),
    cash: cashTot ? [
      { label: t("adm.ex.pill.cash"), value: m(cents(byMethod.cash)) },
      { label: t("adm.ex.pill.cards"), value: m(cents(byMethod.cards)) },
      { label: t("adm.ex.pill.zelle"), value: m(cents(byMethod.zelle)) },
      byMethod.other ? { label: t("adm.ex.pill.other"), value: m(cents(byMethod.other)) } : null,
      { label: t("adm.ex.pill.in"), value: m(cents(cashTot.movements_in_cents)) },
      { label: t("adm.ex.pill.out"), value: m(cents(cashTot.movements_out_cents)) },
    ].filter(Boolean) : [],
    sellers: hold([
      topSeller ? { label: t("adm.ex.pill.top"), value: `${topSeller.name} · ${m(topSeller.sales)}` } : null,
      showCommission && sellerTot.hasCommission ? { label: t("adm.ex.pill.commission"), value: m(sellerTot.commission) } : null,
    ], loading),
    trends: hold([topSeller ? { label: t("adm.ex.pill.top"), value: `${topSeller.name} · ${m(topSeller.sales)}` } : null], salesWait),
    catalog: [
      { label: t("adm.ex.pill.frames"), value: int(products.length, lang) },
      { label: t("adm.ex.pill.cases"), value: int(cases.length, lang) },
      { label: t("adm.ex.pill.brands"), value: int(new Set(products.map((p) => p.brand)).size, lang) },
    ],
  };
  const summaryDocs = () => [
    { title: t("adm.ex.acc.stages"), pills: summaries.stages },
    ...(!sf.isWeb && !isSeller ? [{ title: t("adm.ex.acc.cash"), pills: summaries.cash }] : []),
    ...(isAdmin ? [{ title: t("adm.ex.acc.sellers"), pills: summaries.sellers }, { title: t("adm.ex.acc.trends"), pills: summaries.trends }, { title: t("adm.ex.acc.catalog"), pills: summaries.catalog }] : []),
  ].filter((s) => s.pills.length);

  const xlsx = () => {
    const kpis = [
      [t("adm.ex.kpi.sales"), tot.sales], [t("adm.ex.kpi.count"), tot.count], [t("adm.ex.kpi.units"), tot.units], [t("adm.ex.kpi.ticket"), tot.avg_ticket],
      [t("adm.ex.kpi.paid"), sales.totals.paid], [t("adm.ex.kpi.balance"), sales.totals.balance],
      ...(showProfit ? [[t("adm.ex.kpi.cost"), realCost], [t("adm.ex.kpi.profit"), grossProfit], [t("adm.ex.kpi.margin"), grossPct]] : []),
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
  const noSales = insQ.status === "ready" && sales.state === "ok" && !sales.rows.length && (Number(tot.count) || 0) === 0;

  const missing = sales.totals.missing;

  // Reporte profesional (PDF apaisado / Excel / CSV): cabecera con la óptica y el color de la
  // tienda, KPIs sin huecos, resúmenes de las secciones, dos gráficas y la lista de ventas
  // (una línea por venta). Las gráficas salen de lo que esté montado (Tendencias abierta).
  const report = () => {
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
        showProfit ? kpiOf(t("adm.ex.kpi.profit"), m(grossProfit), grossProfit, { key: "profit", neg: Number(grossProfit) < 0, ...d("profit") }) : null,
        showProfit ? kpiOf(t("adm.ex.kpi.margin"), pct(grossPct), grossPct, { key: "margin" }) : null,
        !sf.isWeb && !isSeller && cashTot ? kpiOf(t("adm.ex.kpi.cashNet"), m(cents(cashTot.cash_net_cents)), cents(cashTot.cash_net_cents), { key: "cash", neg: cashTot.cash_net_cents < 0 }) : null,
      ],
      summaries: summaryDocs(),
      charts: collectCharts(bodyRef.current, { max: 2 }),
    });
  };

  // PDF (reporte formal) · Excel (libro) · CSV: en la barra global del panel. En demo no hay nada que exportar.
  useRegisterExport(demo ? null : menuHandlers({ targetRef: bodyRef, title, name: t("adm.ex.export.name"), meta, xlsx, report }));

  // ── El contexto de las tarjetas y de sus ventanas ───────────────────────────
  // Cada tarjeta dice si espera dato (`loading`): cobrado / por cobrar (otra lectura) no esperan a insights. Una sola fuente por
  // cifra: la tarjeta y la cabecera de su ventana salen de la MISMA entrada del registro (exec/details.jsx).
  const vsHint = <span title={prevHint || undefined}>{vs}</span>;
  const missingHint = <span className="ux-kpi-warn" title={t("adm.ex.kpi.missing", { n: missing })} aria-label={t("adm.ex.kpi.missing", { n: missing })}><Icon name="alert" size={11} /> {int(missing, lang)}</span>;
  const canRec = canSeeReconcile(me) && isAdmin && !demo;
  const periodLabel = per.period === "range" ? t("adm.ex.period.range") : t(`adm.ex.period.${per.period}`);
  const context = `${scopeText} · ${periodLabel} · ${from === to ? fmtDay(from, { lang }) : `${fmtDay(from, { lang })} – ${fmtDay(to, { lang })}`} (${t("adm.late.texas")})`;
  const recBadge = rec.data ? (rec.data.ok ? t("adm.rec.ok") : t("adm.rec.notOk")) : "…";
  const ex = {
    t, lang, m, pct, me, go, canGo, goFull, sf, storeId, storeLabel, scopeText, context, from, to, dates, ins, tot, wf, realCost, grossProfit, grossPct,
    showProfit, showCommission, isAdmin, isSeller, sales, stages, listParams, refresh, cash, cashTot, cashQ, methodLabel, when, sellerRows, sellerTot,
    openSeller, loading, dim, deltas, vsHint, missing, missingHint, summaries, salesWait, salesFailed, report, sellersReport,
    nowData: nowQ.data || null, today: todayYmd(), yesterday: addDaysYmd(todayYmd(), -1), recBadge, canRec,
  };
  const entries = allEntries(ex);
  const shown = openSlug ? entries.find((e) => e.slug === openSlug) || null : null;
  const kpis = entries.filter((e) => e.group === "kpi").map((e) => {
    const d = describe(e, ex);
    return { key: e.id, label: d.title, value: d.figure, delta: d.delta, hint: d.hint, tone: d.tone, help: d.help, loading: d.loading, onOpen: () => setD(d.slug) };
  });
  const sections = entries.filter((e) => e.group === "sec").map((e) => ({ e, d: describe(e, ex) }));
  const dm = shown ? describe(shown, ex) : null;
  const modalEx = dm ? { ...ex, fullOpen: dm.full?.onOpen } : ex;
  const Body = dm?.Body;

  return (
    <div className="adm-section ex-root adm-exec-hub">
      {/* Una sola línea (F12): título, ayuda «?» y, a la derecha, el distintivo de cuadre (solo dueño y superadmin). La ayuda dice
          qué ve ESTE lector: costo, ganancia y margen solo salen del servidor con costs.view (redactInsights, QA D-R8). */}
      <PageHeader
        className="ex-h1"
        title={title}
        help={{ topic: showProfit ? "exec.overview" : "exec.overviewPlain" }}
        actions={canRec ? <ReconcileBadge me={me} onOpen={() => setD("cuadre")} /> : null}
      />

      {/* Primero qué hay que hacer HOY, después cómo fue el período: lo pendiente AHORA no depende del período. Va FUERA de
          `bodyRef` a propósito: el reporte en PDF/Excel es del período elegido y esta franja es el estado de hoy. */}
      <BacklogStrip q={nowQ} onOpen={(key) => setD(`ahora-${key}`)} />

      {failed && <ErrorState error={insQ.error} onRetry={refresh} title={t("adm.ex.loadFailed")} />}
      {insQ.stale && <ErrorState stale compact onRetry={refresh} />}
      <div ref={bodyRef} hidden={failed || undefined} aria-busy={insQ.refreshing || undefined}>
        {demo && <div className="adm-demo-banner">{t("adm.ex.demo")}</div>}

        <KpiRow items={kpis} dense loading={loading} dim={dim} label={t(showProfit ? "adm.ex.sub" : "adm.ex.subPlain")} />

        {noSales && <EmptyPeriod kind="sales" />}

        <SectionCards label={t("adm.ex.title")}>
          {sections.map(({ e, d }) => <SectionCard key={e.id} icon={d.icon} title={d.title} summary={d.summary} loading={d.loading} onOpen={() => setD(d.slug)} />)}
        </SectionCards>
      </div>
      {sellerPanel.panel}

      {dm && (
        <DetailModal
          open
          onClose={() => setD(null)}
          icon={dm.icon}
          title={dm.title}
          figure={dm.figure ?? (dm.summary ? <span className="ux-dpills">{dm.summary.map((p, i) => <span key={i}>{p.label ? `${p.label} ` : ""}<b>{p.value}</b></span>)}</span> : null)}
          delta={dm.delta}
          hint={dm.hint}
          tone={dm.tone}
          context={dm.context}
          how={dm.how}
          exportReport={dm.exportReport}
          full={dm.full}
          dim={dim && dm.group === "kpi"}
        >
          <Body ex={modalEx} {...(dm.bodyProps || {})} />
        </DetailModal>
      )}
    </div>
  );
}
