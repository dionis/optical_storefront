// ─────────────────────────────────────────────────────────────────────────────
// detail/useDetailContext.js — el CONTEXTO `ex` de las ventanas de detalle: las lecturas y las cifras del período (F13).
//
// Qué es: lo que antes armaba ExecutiveHub dentro del componente, sacado a un hook para que LA MISMA cifra se calcule UNA sola
// vez y la abra la misma ventana desde cualquier pantalla (Ejecutivo, Panel de ventas, Estado de tienda…). Lee las mismas
// rutas de siempre, con la tienda y el período GLOBALES del panel (useStoreFilter, usePeriodFilter), y devuelve `ex`: tienda,
// período, lecturas (insights, caja, ventas, etapas, «Ahora mismo»), permisos (showProfit, isAdmin, isSeller), variaciones,
// resúmenes de sección, los reportes de exportación y los atajos `goFull`/`fullOpen`.
//   · El Ejecutivo lo usa siempre (la franja y las tarjetas se pintan de él).
//   · Las demás pantallas NO lo leen: la ventana lo monta SOLO al abrirse (detail/DetailHost.jsx), así que añadir una tarjeta de
//     detalle a una pantalla no añade ninguna petición mientras la ventana está cerrada.
// Ninguna cifra se inventa aquí: se pintan las del servidor tal como llegan (reglas de ExecutiveHub: costo/ganancia/margen solo si
// `access.profit`; caja fuera para el vendedor).
// ─────────────────────────────────────────────────────────────────────────────
// ── Mapa del módulo (F13 · 6-dic-2026) ──
// Lee: GET /admin/sales-analytics/insights, /admin/sales-analytics/sales, /admin/order-board (etapas), /admin/pos/cash-report,
//      /admin/pos/start-map, y, solo si la ventana lo pide, /admin/sellers (las de lectura pasan por useAdminQuery/adminCache)
// Usa: BacklogStrip.jsx, Reconcile.jsx, StoreFilter.jsx, StoreOrders.jsx, SellerPanel.jsx, adminCache, ui/index.js y 6 más
// Lo usan: ExecutiveHub.jsx, detail/DetailHost.jsx
import { useEffect, useMemo, useState } from "react";
import { useLang } from "../../i18n/LanguageContext.jsx";
import Icon from "../icons.jsx";
import { execQueries, startMapQuery, WORK_TTL } from "../bootQueries.js";
import { isDemoLogin } from "../adminAuth.js";
import { money as fmtMoney } from "../adminOrders.js";
import { useCatalog } from "../../data/catalogStore.js";
import { addDaysYmd, fmtDay, todayYmd, useAdminQuery } from "../ui/index.js";
import { canSeeReconcile, useReconcile } from "../Reconcile.jsx";
import { useStoreFilter } from "../StoreFilter.jsx";
import { navGroupsFor, tabsOf } from "../AdminShell.jsx";
import { usePeriodFilter } from "../periodStore.js";
import { datesOf, isStuck, pct, salesReportSpec, salesSheets, stageOfRow, storeLabelFor, useOrderStages, useStoreSales } from "../StoreOrders.jsx";
import { collectCharts } from "../ReportDoc.jsx";
import { kpiDelta } from "../charts.jsx";
import { fetchSellers } from "../adminSellers.js";
import { sellerRowsFromInsights, sellerRowsTotals, sellersReportSpec, useSellerPanel } from "../SellerPanel.jsx";

const CARD_KINDS = new Set(["card", "debit", "credit"]);
/** Mientras el dato no ha llegado, los resúmenes de sección dicen «…», nunca un cero. */
const hold = (pills, waiting) => (waiting ? pills.filter(Boolean).map((p) => ({ label: p.label, value: "…" })) : pills.filter(Boolean));
const int = (n, lang) => (Number(n) || 0).toLocaleString(lang === "en" ? "en-US" : "es-US");
const cents = (c) => (Number(c) || 0) / 100;
const INSIGHTS_TTL = WORK_TTL;

/** Las pestañas que ve esta persona (las del menú): decide a qué pantalla completa puede llevar una ventana. */
export const tabsFor = (me) => tabsOf(navGroupsFor(me));

/**
 * Hook `useDetailContext`: arma `ex`. Parámetros (todos opcionales salvo `me`):
 * `go(tab, params)` navega; `goFull(tab, params)` cierra la ventana y navega; `goFromPanel` lo usa la ficha de un vendedor;
 * `listParams` filtra «Pedidos y etapas»; `bodyRef` es el nodo del que el reporte toma las gráficas; `wantSellers` pide la
 * lista de vendedores (solo las ventanas que la usan). `scope` {from, to, storeId, label} sustituye a la tienda y al período
 * GLOBALES cuando la tarjeta que abrió la ventana tiene los suyos (Estado de tienda: hoy, semana, mes; Estado mensual: su mes):
 * así las MISMAS ventanas desglosan esa cifra; sin período anterior (las variaciones las trae la tarjeta).
 * @returns {object} `ex` (ver la cabecera). También `insQ`, `nowQ`, `per`, `xlsx`, `meta`, `title`, `noSales`, `emptyWindow`.
 */
export default function useDetailContext({ me, go, goFull, goFromPanel, listParams = null, bodyRef = null, wantSellers = false, scope = null }) {
  const tabs = useMemo(() => tabsFor(me), [me]);
  const canGo = (tab) => tabs.includes(tab);
  const closeAndGo = goFull || ((tab, p) => go?.(tab, p));
  const { t, lang } = useLang();
  const demo = isDemoLogin();
  const sf0 = useStoreFilter(me);
  // Con `scope.storeId` la tienda es la de la tarjeta, no la de la barra de filtros.
  const sf = useMemo(() => (scope?.storeId ? { ...sf0, storeId: scope.storeId, isAll: scope.storeId === "all", isWeb: scope.storeId === "web", store: sf0.stores.find((s) => s.id === scope.storeId) || null } : sf0), [sf0, scope?.storeId]);
  const isAdmin = !me || me.is_admin !== false;
  // Regla del dueño: «un vendedor no ve el estado general de nada, ni siquiera de su propia tienda». De ahí cuelga todo lo de
  // caja: es el estado de la tienda, no sus ventas. El costo NO cuelga de aquí, sino de `showProfit` (lo decide el servidor).
  const isSeller = me?.role === "seller";
  // Período GLOBAL del panel (la barra de AdminShell): aquí solo se lee.
  const per = usePeriodFilter();
  const from = scope?.from ?? per.from, to = scope?.to ?? per.to;
  const scoped = Boolean(scope);
  const dates = useMemo(() => datesOf(scoped ? { from, to } : per.range), [scoped, from, to, per.range]);
  const storeId = sf.storeId;
  const m = (v) => fmtMoney(v, "usd", lang);
  const storeLabel = useMemo(() => storeLabelFor(sf.stores, t), [sf.stores, t]);

  // Cifras del período: insights (ventas, costo, ganancia, por vendedor) y caja
  // (cobros por método, movimientos), y las mismas dos del período anterior (las
  // variaciones de TODAS las tarjetas). useAdminQuery: caché con refresco por
  // detrás, el dato anterior se atenúa al cambiar de tienda o período, el error
  // enseña «Reintentar». Las URL son las que precarga el arranque (bootQueries).
  const prevRange = scope ? null : per.prevRange;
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
  // Vendedores (solo el dueño/superadmin los ve): la lista de fichas da la tienda de cada uno (bloques por tienda del reporte) y
  // cuántos no vendieron. F12: se pide SOLO al abrir una ventana que la usa; el Ejecutivo cerrado no la lee.
  const [sellerList, setSellerList] = useState([]);
  const sellerPanel = useSellerPanel({ go: goFromPanel || go, me });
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
  const vs = scope ? "" : t(`adm.ex.vs.${per.period}`);
  const prevHint = prevRange ? `${t("adm.ex.kpi.vsPrev")}: ${prevRange.from} → ${prevRange.to}` : "";

  // Vendedores (insights por vendedor): de mayor a menor venta, sin los que no
  // vendieron (`zero` los cuenta); una fila = una persona (la venta sin vendedor no va).
  const sellerRows = useMemo(() => sellerRowsFromInsights(ins?.rows, { sellers: sellerList }), [ins, sellerList]);
  const sellerTot = useMemo(() => sellerRowsTotals(sellerRows.rows), [sellerRows]);
  const topSeller = sellerRows.rows[0];
  const openSeller = (code) => sellerPanel.open(code, { from, to, store: storeId, period: scope ? "range" : per.period });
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
    // Mismo orden que las tarjetas (la cascada contable): ventas → costo → ganancia → margen → cobrado → por cobrar → caja → conteos.
    const kpis = [
      [t("adm.ex.kpi.sales"), tot.sales],
      ...(showProfit ? [[t("adm.ex.kpi.cost"), realCost], [t("adm.ex.kpi.profit"), grossProfit], [t("adm.ex.kpi.margin"), grossPct]] : []),
      [t("adm.ex.kpi.paid"), sales.totals.paid], [t("adm.ex.kpi.balance"), sales.totals.balance],
      ...(cashTot && !isSeller ? [[t("adm.ex.kpi.cashNet"), cents(cashTot.cash_net_cents)]] : []),
      [t("adm.ex.kpi.count"), tot.count], [t("adm.ex.kpi.units"), tot.units], [t("adm.ex.kpi.ticket"), tot.avg_ticket],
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
        showProfit ? kpiOf(t("adm.ex.kpi.cost"), m(realCost), realCost, { key: "cost", sub: missing ? t("adm.ex.kpi.missing", { n: missing }) : undefined, tone: missing ? "warn" : undefined }) : null,
        showProfit ? kpiOf(t("adm.ex.kpi.profit"), m(grossProfit), grossProfit, { key: "profit", neg: Number(grossProfit) < 0, ...d("profit") }) : null,
        showProfit ? kpiOf(t("adm.ex.kpi.margin"), pct(grossPct), grossPct, { key: "margin" }) : null,
        kpiOf(t("adm.ex.kpi.paid"), m(sales.totals.paid), sales.totals.paid, { key: "paid" }),
        kpiOf(t("adm.ex.kpi.balance"), m(sales.totals.balance), sales.totals.balance, { key: "balance", neg: sales.totals.balance > 0 }),
        !sf.isWeb && !isSeller && cashTot ? kpiOf(t("adm.ex.kpi.cashNet"), m(cents(cashTot.cash_net_cents)), cents(cashTot.cash_net_cents), { key: "cash", neg: cashTot.cash_net_cents < 0 }) : null,
        kpiOf(t("adm.ex.kpi.count"), int(tot.count, lang), tot.count, { key: "count", ...d("count") }),
        kpiOf(t("adm.ex.kpi.units"), int(tot.units, lang), tot.units, { key: "units", ...d("units") }),
        kpiOf(t("adm.ex.kpi.ticket"), m(tot.avg_ticket), tot.avg_ticket, { key: "ticket", ...d("ticket") }),
      ],
      summaries: summaryDocs(),
      charts: collectCharts(bodyRef?.current || null, { max: 2 }),
    });
  };

  // ── El contexto de las tarjetas y de sus ventanas ───────────────────────────
  // Cada tarjeta dice si espera dato (`loading`): cobrado / por cobrar (otra lectura) no esperan a insights. Una sola fuente por
  // cifra: la tarjeta y la cabecera de su ventana salen de la MISMA entrada del registro (detail/registry.jsx).
  const vsHint = <span title={prevHint || undefined}>{vs}</span>;
  const missingHint = <span className="ux-kpi-warn" title={t("adm.ex.kpi.missing", { n: missing })} aria-label={t("adm.ex.kpi.missing", { n: missing })}><Icon name="alert" size={11} /> {int(missing, lang)}</span>;
  const canRec = canSeeReconcile(me) && isAdmin && !demo;
  const periodLabel = scope ? scope.label || t("adm.ex.period.range") : per.period === "range" ? t("adm.ex.period.range") : t(`adm.ex.period.${per.period}`);
  const context = `${scopeText} · ${periodLabel} · ${from === to ? fmtDay(from, { lang }) : `${fmtDay(from, { lang })} – ${fmtDay(to, { lang })}`} (${t("adm.late.texas")})`;
  const recBadge = rec.data ? (rec.data.ok ? t("adm.rec.ok") : t("adm.rec.notOk")) : "…";
  const ex = {
    t, lang, m, pct, me, go, canGo, goFull: closeAndGo, sf, storeId, storeLabel, scopeText, context, from, to, dates, ins, tot, wf, realCost, grossProfit, grossPct,
    showProfit, showCommission, isAdmin, isSeller, sales, stages, listParams, refresh, cash, cashTot, cashQ, methodLabel, when, sellerRows, sellerTot,
    openSeller, loading, dim, deltas, vsHint, missing, missingHint, summaries, salesWait, salesFailed, report, sellersReport,
    nowData: nowQ.data || null, today: todayYmd(), yesterday: addDaysYmd(todayYmd(), -1), recBadge, canRec,
  };
  // Lo que solo necesita el Ejecutivo (estado de las lecturas, exportación y salto de período) viaja en el mismo objeto.
  return { ...ex, insQ, nowQ, per, rec, sellerPanel, failed, noSales, xlsx, meta, title, access, bodyRef };
}
