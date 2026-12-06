// Dónde se usa: sección Ejecutivo de /admin (pestaña "exec"). La cabina del
// dueño en UNA pantalla, armada con el catálogo ui/ (F3, 5-dic-2026):
//   PageHeader (título, para qué sirve, tienda · período) → franja «Cuadra ✔ /
//   No cuadra ✖ (ver)» (Reconcile.jsx, solo dueño) → franja de pendientes de HOY
//   (BacklogStrip) → KpiRow con CINCO cifras principales y «Ver N más» → Secciones.
// Los filtros (tienda · período · rango · PDF/Excel/CSV) son los GLOBALES del
// panel (AdminShell → GlobalFilterBar); aquí no hay ninguna barra propia.
//
// Las cifras (EXACTAMENTE las mismas rutas y campos de antes; solo cambia cómo se
// pintan y cómo se leen):
//   · /admin/sales-analytics/insights → ventas, nº, unidades, ticket, costo
//     (waterfall.cogs), ganancia bruta (totals.profit), margen, y «Ingreso neto» y
//     «Margen de contribución» de la cascada (totals.waterfall) en «Ver más».
//   · /admin/pos/cash-report → efectivo en caja.   · useStoreSales → cobrado y por cobrar.
//   · El mismo par de lecturas del período anterior alimenta las variaciones.
// Todas las lecturas pasan por useAdminQuery (la misma URL que precarga el arranque,
// bootQueries.execQueries): nada de ceros mientras carga, el dato anterior se
// atenúa, y un error enseña «Reintentar». Dinero, % y variaciones: Money / Pct / Delta.
//
// Primeras cinco (con costos): Ventas · Costo · Ganancia bruta · Margen · Por cobrar.
// Sin costos (supervisor sin privilegio, vendedor): Ventas · Nº ventas · Ticket ·
// Cobrado · Por cobrar. El resto, tras «Ver más».
//
// Nombres de la cascada (Ingreso neto → Costo → Ganancia bruta → Margen de
// contribución → Resultado): «Costo» es waterfall.cogs, «Ganancia bruta» es la que
// el Ejecutivo siempre llamó así (ventas sin impuestos − costo − comisión del cobro
// − comisión de vendedores: `totals.profit`; su ayuda lo dice) y «Margen de
// contribución» es la de la cascada. «Resultado» necesita los gastos fijos del
// mes: vive en Resultado por tienda y Estado mensual, no en esta ruta.
//
// Secciones (antes acordeones; ahora ui/Section plegables, con el contenido
// montado SOLO al abrir para no pedir lo que nadie mira):
//   · Pedidos y etapas (StoreOrders.OrdersStagesView) · Cobros y caja · Vendedores
//     · Costos y margen (ExecutiveCosts) · Tendencias (Executive.jsx) · Catálogo.
// Sus resúmenes de cabecera NO repiten las cifras de las tarjetas (ni ventas, ni
// por cobrar, ni costo, ni ganancia, ni margen): solo lo que las tarjetas no dicen.
// Los resúmenes del PDF se arman de los mismos datos (ya no se leen del DOM).
//
// Quien lo abre decide lo que ve (privacidad, no estética):
//   · Costo, ganancia y margen SOLO cuando el servidor los manda
//     (`access.profit`, lib/sales-insights.ts redactInsights).
//   · Caja fuera para el VENDEDOR (regla del dueño: ni siquiera de su tienda).
//   · Importes de las tarjetas por etapa: solo administrador (StoreOrders.jsx).
//   · La franja de cuadre: solo dueño y superadmin.
// Exportar se registra en la barra con useRegisterExport (PDF = reporte formal;
// Excel = libro con KPI, ventas, vendedores y caja).
//
//   <ExecutiveHub me={me} go={go} sub={nav.params.sub} onSub={onSub} params={nav.params} />
// `params` sigue el contrato de StoreOrders.jsx (seller / stage / q / period /
// from / to / store / order): la lista abre ya filtrada por ese elemento.
// ── Mapa del módulo (FD · 6-dic-2026) ──
// Pantalla: pestaña `exec` (Ejecutivo) · grupo Resumen · dueño y superadmin; supervisor y encargado (sobre sus tiendas)
// Lee: GET /admin/sales-analytics/summary, /admin/sellers (rutas detectadas en el código; las de lectura pasan por
//      useAdminQuery/adminCache)
// Usa: AdminShell.jsx, BacklogStrip.jsx, CostBreakdown.jsx, EmptyPeriod.jsx, Executive.jsx, ExecutiveCosts.jsx,
//      GlobalFilterBar.jsx, HelpTip.jsx, Reconcile.jsx y 16 más
// Estilos: exec.css
// Lo usan: AdminDashboard.jsx, adminBoot.js
// Regla: Cascada Ventas → Costo → Ganancia bruta → Margen; «Resultado» necesita fijos mensuales y NO sale aquí (está en
//        Resultado por tienda y Estado mensual).
import { useEffect, useMemo, useRef, useState } from "react";
import { useLang } from "../i18n/LanguageContext.jsx";
import CostBreakdown from "./CostBreakdown.jsx";
import Icon from "./icons.jsx";
import { adminGet } from "./adminApi.js";
import { execQueries, WORK_TTL } from "./bootQueries.js";
import { isDemoLogin } from "./adminAuth.js";
import { money as fmtMoney } from "./adminOrders.js";
import { useCatalog } from "../data/catalogStore.js";
import { ExportMenu } from "./ui.jsx";
import { Chip, Delta, EmptyState, ErrorState, KpiRow, Money, PageHeader, Pct, Section, Skeleton, tPlural, useAdminQuery } from "./ui/index.js";
import HelpTip from "./HelpTip.jsx";
import EmptyPeriod from "./EmptyPeriod.jsx";
import BacklogStrip from "./BacklogStrip.jsx";
import { ReconcileBand, canSeeReconcile } from "./Reconcile.jsx";
import { useStoreFilter } from "./StoreFilter.jsx";
import { navGroupsFor, tabsOf } from "./AdminShell.jsx";
import { menuHandlers, useRegisterExport } from "./GlobalFilterBar.jsx";
import { applyPeriodParams, autoSwitchPeriod, canAutoSwitchPeriod, usePeriodFilter } from "./periodStore.js";
import Trends, { CatalogMini } from "./Executive.jsx";
import ExecutiveCosts from "./ExecutiveCosts.jsx";
import { OrdersStagesView, datesOf, isStuck, paramsKey, pct, salesReportSpec, salesSheets, stageOfRow, storeLabelFor, useOrderStages, useStoreSales } from "./StoreOrders.jsx";
import { collectCharts } from "./ReportDoc.jsx";
import { kpiDelta } from "./charts.jsx";
import { fetchSellers } from "./adminSellers.js";
import { sellerRowsFromInsights, sellerRowsTotals, sellersReportSpec, useSellerPanel, SellerChannels } from "./SellerPanel.jsx";
import "./exec.css";

/**
 * Destinos de go("exec", { sub }): abren su sección. Nuevos: "stages" (Pedidos
 * y etapas), "trends" (Tendencias), "costs". Los antiguos se mapean:
 * sales / detail / orders → stages · overview → trends.
 */
export const EXEC_TABS = ["stages", "trends", "costs", "sales", "overview", "detail", "orders"];
const SUB_ACC = { stages: "ex-stages", sales: "ex-stages", detail: "ex-stages", orders: "ex-stages", trends: "ex-trends", overview: "ex-trends", costs: "ex-costs" };
const CARD_KINDS = new Set(["card", "debit", "credit"]);

/** Mientras el dato no ha llegado, los resúmenes de sección dicen «…», nunca un cero. */
const hold = (pills, waiting) => (waiting ? pills.filter(Boolean).map((p) => ({ label: p.label, value: "…" })) : pills.filter(Boolean));

const int = (n, lang) => (Number(n) || 0).toLocaleString(lang === "en" ? "en-US" : "es-US");
const cents = (c) => (Number(c) || 0) / 100;

/** Las dos lecturas de la tira (insights y caja) con caché: al volver a la pestaña se pintan al instante. */
const INSIGHTS_TTL = WORK_TTL;
export { execQueries };

/**
 * La variación de una tarjeta con <Delta>: el porcentaje cuando hay con qué
 * comparar (período anterior ≠ 0) y, si no, el cambio absoluto. `d` es el objeto
 * de kpiDelta() (null = sin período anterior todavía: «—», nunca un 0 inventado).
 * `kind`: "money" | "count" | "pct" (el margen cambia en puntos).
 */
function DeltaOf({ d, kind, inverse = false, dim = false }) {
  if (!d) return <span className="ux-delta flat" aria-hidden="true">—</span>;
  if (kind === "pct") return <Delta v={d.zero ? 0 : d.value} kind="pt" inverse={inverse} dim={dim} />;
  if (d.zero) return <Delta v={0} kind="int" dim={dim} />;
  return d.pct != null ? <Delta v={d.pct} kind="pct" inverse={inverse} dim={dim} /> : <Delta v={d.value} kind={kind === "money" ? "money" : "int"} inverse={inverse} dim={dim} />;
}

/** Los resúmenes de cabecera de una sección: chips etiqueta + valor. */
function Pills({ items }) {
  const list = (items || []).filter(Boolean);
  if (!list.length) return null;
  return <>{list.map((p, i) => <Chip key={i} label={p.label} value={p.value} title={p.hint} />)}</>;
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
  // Regla del dueño: «un vendedor no ve el estado general de nada, ni siquiera
  // de su propia tienda». De ahí cuelga todo lo de caja (efectivo en caja y la
  // sección de cobros): es el estado de la tienda, no sus ventas. Misma noción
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
  // Secciones abiertas por id. El contenido de una sección SOLO se monta abierta.
  const [openIds, setOpenIds] = useState({});
  const pkey = paramsKey(params);
  useEffect(() => {
    if (!params) return;
    if (params.store) sf.setStoreId(params.store);
    applyPeriodParams(params);
    if (params.seller || params.stage || params.q || params.order) { setListParams(params); setForcedAcc("ex-stages"); }
  }, [pkey]); // eslint-disable-line react-hooks/exhaustive-deps
  const forced = forcedAcc || SUB_ACC[sub];
  useEffect(() => { if (forced) setOpenIds((o) => (o[forced] ? o : { ...o, [forced]: true })); }, [forced]);
  const isOpen = (id) => Boolean(openIds[id]);
  const toggled = (id, key) => (open) => { setForcedAcc(null); setOpenIds((o) => ({ ...o, [id]: open })); if (open && key) onSub?.(key); };
  const hasOrdersTab = useMemo(() => tabsOf(navGroupsFor(me)).includes("storeorders"), [me]);
  const goFromPanel = (tab, p = {}) => {
    if (tab === "storeorders" && !hasOrdersTab) {
      if (p.store) sf.setStoreId(p.store);
      applyPeriodParams(p);
      setListParams({ ...p, _n: Date.now() });
      setForcedAcc("ex-stages");
      onSub?.("stages");
      bodyRef.current?.querySelector('[data-sec="ex-stages"]')?.scrollIntoView({ behavior: "smooth", block: "start" });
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

  const beforePrint = () => {
    // Sin `report` (que es lo normal aquí) la impresión aislada lleva todas las secciones: se des-ocultan y se devuelven.
    const bodies = [...(bodyRef.current?.querySelectorAll(".ux-sec-body[hidden]") || [])];
    bodies.forEach((b) => { b.hidden = false; });
    return () => bodies.forEach((b) => { b.hidden = true; });
  };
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
  useRegisterExport(demo ? null : menuHandlers({ targetRef: bodyRef, title, name: t("adm.ex.export.name"), meta, xlsx, beforePrint, report }));

  // ── Las tarjetas ──────────────────────────────────────────────────────────
  // Cada una dice explícitamente si espera dato (`loading`): KpiRow pone el suyo y
  // el de la tarjeta gana, así cobrado / por cobrar (otra lectura) no esperan a insights.
  const vsHint = <span title={prevHint || undefined}>{vs}</span>;
  const card = (key, label, value, d, o = {}) => ({
    key, label, value, loading: o.loading ?? loading, tone: o.tone, onClick: o.onClick, help: o.help ? { topic: o.help } : undefined,
    delta: <DeltaOf d={d} kind={o.kind || "money"} inverse={o.inverse} dim={dim} />, hint: o.hint ?? vsHint,
  });
  const balancePos = Number(sales.totals.balance) > 0;
  const kSales = card("sales", t("adm.ex.kpi.sales"), <Money v={tot.sales} dim={dim} />, deltas.sales, { help: "exec.kpi.sales", onClick: () => go("salesboard") });
  const kCount = card("count", t("adm.ex.kpi.count"), <span className="ux-num">{int(tot.count, lang)}</span>, deltas.count, { kind: "count", onClick: () => go("possales") });
  const kUnits = card("units", t("adm.ex.kpi.units"), <span className="ux-num">{int(tot.units, lang)}</span>, deltas.units, { kind: "count" });
  const kTicket = card("ticket", t("adm.ex.kpi.ticket"), <Money v={tot.avg_ticket} dim={dim} />, deltas.ticket);
  const kPaid = card("paid", t("adm.ex.kpi.paid"), salesFailed ? "—" : <Money v={sales.totals.paid} />, deltas.paid, { help: "exec.kpi.collected", loading: salesWait, onClick: isAdmin || physical ? () => go("cash") : undefined });
  const kBalance = card("balance", t("adm.ex.kpi.balance"), salesFailed ? "—" : <Money v={sales.totals.balance} />, deltas.balance, { help: "exec.kpi.balance", inverse: true, loading: salesWait, tone: balancePos ? "neg" : undefined, onClick: () => go("possales") });
  const kCost = showProfit && card("cost", t("adm.ex.kpi.cost"), <CostBreakdown from={from} to={to} store={sf.isAll ? "" : storeId} expected={realCost}><Money v={realCost} dim={dim} /></CostBreakdown>, deltas.cost, {
    help: "exec.kpi.cost", inverse: true,
    hint: missing ? <span className="ux-kpi-warn" title={t("adm.ex.kpi.missing", { n: missing })}><Icon name="alert" size={11} /> {t("adm.ex.kpi.missing", { n: int(missing, lang) })}</span> : vsHint,
  });
  const kProfit = showProfit && card("profit", t("adm.ex.kpi.profit"), <Money v={grossProfit} dim={dim} />, deltas.profit, { help: "exec.kpi.profit", tone: Number(grossProfit) < 0 ? "neg" : undefined, onClick: isAdmin ? () => go("costs", { sub: "profit" }) : undefined });
  const kMargin = showProfit && card("margin", t("adm.ex.kpi.margin"), <Pct v={grossPct} dim={dim} />, deltas.margin, { help: "exec.kpi.margin", kind: "pct" });
  const kNet = showProfit && wf && card("net", t("adm.cb.net"), <Money v={wf.net ?? tot.net} dim={dim} />, deltas.net);
  const kContribution = showProfit && wf && card("contribution", t("adm.cb.contribution"), <Money v={wf.contribution} dim={dim} />, deltas.contribution, { tone: Number(wf.contribution) < 0 ? "neg" : undefined });
  // Sin cifra de caja la tarjeta NO se pinta: un «—» o un «$0.00» se lee como «la caja está a cero», que es peor que no decir nada.
  const kCash = !sf.isWeb && !isSeller && (cashTot || cashQ.loading) && card("cashNet", t("adm.ex.kpi.cashNet"), <Money v={cashTot ? cents(cashTot.cash_net_cents) : null} dim={dim} />, deltas.cashNet, { help: "exec.cash", loading: cashQ.loading && !cashTot, tone: cashTot && cashTot.cash_net_cents < 0 ? "neg" : undefined, onClick: () => go("cash") });
  // Las cinco primeras; el resto, tras «Ver más».
  const items = showProfit
    ? [kSales, kCost, kProfit, kMargin, kBalance, kCount, kUnits, kTicket, kPaid, kNet, kContribution, kCash]
    : [kSales, kCount, kTicket, kPaid, kBalance, kUnits, kCash];

  return (
    <div className="adm-section ex-root adm-exec-hub">
      {/* The help says what THIS reader sees: cost, profit and margin only leave the server with costs.view (redactInsights), so the copy must not promise them to a manager without it (QA D-R8). */}
      <PageHeader
        title={title}
        subtitle={t(showProfit ? "adm.ex.sub" : "adm.ex.subPlain")}
        help={{ topic: showProfit ? "exec.overview" : "exec.overviewPlain" }}
        meta={<Chip label={<Icon name="calendar" size={12} />} value={`${scopeText} · ${from} → ${to}`} title={prevHint || undefined} />}
      />

      {/* FC-1: ¿cuadran el Ejecutivo, los pedidos y el libro? Solo dueño y superadmin. */}
      {canSeeReconcile(me) && isAdmin && !demo && <ReconcileBand me={me} go={go} />}

      {/* Primero qué hay que hacer HOY, después cómo fue el período: lo que hay
          pendiente ahora mismo (laboratorio, por entregar, atrasados, dinero en
          la calle…) no depende del período, así que el día 1 del mes la pantalla
          sigue diciendo algo en vez de salir a ceros. Va FUERA de `bodyRef` a
          propósito: el reporte en PDF/Excel es del período elegido y esta franja
          es el estado de hoy. */}
      <BacklogStrip me={me} go={go} />

      {failed && <ErrorState error={insQ.error} onRetry={refresh} title={t("adm.ex.loadFailed")} />}
      {insQ.stale && <ErrorState stale compact onRetry={refresh} />}
      <div ref={bodyRef} hidden={failed || undefined} aria-busy={insQ.refreshing || undefined}>
        {demo && <div className="adm-demo-banner">{t("adm.ex.demo")}</div>}

        <KpiRow items={items.filter(Boolean)} loading={loading} dim={dim} label={t("adm.ex.title")} />

        {noSales && <EmptyPeriod kind="sales" />}

        <div className="ex-secs">
          <div data-sec="ex-stages">
            <Section title={t("adm.ex.acc.stages")} subtitle={t("adm.ex.acc.stagesSub")} icon="receipt" collapsible open={isOpen("ex-stages")} onToggle={toggled("ex-stages", "stages")}
              summary={<Pills items={summaries.stages} />} actions={<HelpTip topic={showProfit ? "exec.orders" : "exec.ordersPlain"} />}>
              {isOpen("ex-stages") && <OrdersStagesView data={sales} stages={stages} storeLabel={sf.isAll ? storeLabel : null} params={listParams} me={me} compact onChanged={refresh} />}
            </Section>
          </div>

          {/* Cobros y caja = estado de la tienda: el vendedor no lo ve. */}
          {!sf.isWeb && !isSeller && (
            <div data-sec="ex-cash">
              <Section title={t("adm.ex.acc.cash")} subtitle={t("adm.ex.acc.cashSub")} icon="wallet" collapsible open={isOpen("ex-cash")} onToggle={toggled("ex-cash")}
                summary={cashTot ? <Pills items={summaries.cash} /> : <Chip value={t("adm.ex.pill.noCash")} />} actions={<HelpTip topic="exec.cash" />}>
                {isOpen("ex-cash") && (!cash ? <EmptyState compact icon="wallet" title={t("adm.ex.cash.noPayments")} /> : (
                  <div className="ex-two">
                    <div>
                      <h4>{t("adm.ex.cash.method")}</h4>
                      {!cash.by_method?.length ? <EmptyState compact icon="wallet" title={t("adm.ex.cash.noPayments")} /> : (
                        <div className="adm-table-wrap">
                          <table className="adm-table dense responsive">
                            <thead><tr><th>{t("adm.ex.cash.method")}</th><th className="r">{t("adm.ex.cash.count")}</th><th className="r">{t("adm.ex.cash.collected")}</th><th className="r">{t("adm.ex.cash.refunds")}</th><th className="r">{t("adm.ex.cash.fee")}</th><th className="r">{t("adm.ex.cash.net")}</th></tr></thead>
                            <tbody>
                              {cash.by_method.map((r) => (
                                <tr key={r.code}>
                                  <td data-label={t("adm.ex.cash.method")}><b>{methodLabel(r)}</b></td>
                                  <td data-label={t("adm.ex.cash.count")} className="r num">{int(r.in_count, lang)}</td>
                                  <td data-label={t("adm.ex.cash.collected")} className="r num"><Money v={cents(r.in_cents)} /></td>
                                  <td data-label={t("adm.ex.cash.refunds")} className="r num muted">{r.refund_cents ? <Money v={-cents(r.refund_cents)} /> : "—"}</td>
                                  <td data-label={t("adm.ex.cash.fee")} className="r num muted">{r.fee_cents ? <Money v={-cents(r.fee_cents)} /> : "—"}</td>
                                  <td data-label={t("adm.ex.cash.net")} className="r num"><b><Money v={cents(r.net_cents)} /></b></td>
                                </tr>
                              ))}
                            </tbody>
                            <tfoot><tr><td colSpan="5">{t("adm.ex.so.total")}</td><td className="r num"><Money v={cents(cashTot.payments_cents)} /></td></tr></tfoot>
                          </table>
                        </div>
                      )}
                    </div>
                    <div>
                      <h4>{t("adm.ex.cash.movements")}</h4>
                      {!cash.movements?.length ? <EmptyState compact icon="wallet" title={t("adm.ex.cash.noMovements")} /> : (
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
                                  <td data-label={t("adm.ex.cash.amount")} className={`r num ${x.kind === "out" ? "neg" : "pos"}`}><Money v={x.kind === "out" ? -cents(x.amount_cents) : cents(x.amount_cents)} sign={x.kind !== "out"} /></td>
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
                ))}
              </Section>
            </div>
          )}

          {isAdmin && (
            <div data-sec="ex-sellers">
              <Section title={t("adm.ex.acc.sellers")} subtitle={t("adm.ex.acc.sellersSub")} icon="sellers" collapsible open={isOpen("ex-sellers")} onToggle={toggled("ex-sellers")}
                summary={<Pills items={summaries.sellers} />}
                actions={<span className="ex-bar-item"><ExportMenu report={sellersReport} name={t("adm.sp.rpt.sellersName")} title={t("adm.ex.acc.sellers")} /><HelpTip topic="exec.sellers.quota" /></span>}>
                {isOpen("ex-sellers") && (loading ? <Skeleton kind="row" rows={4} /> : !sellerRows.rows.length ? <EmptyState compact icon="sellers" title={t("adm.ex.sellers.empty")} /> : (
                  <div className="adm-table-wrap">
                    <table className="adm-table dense responsive">
                      <thead><tr><th>{t("adm.ex.sellers.name")}</th><th className="r">{t("adm.ex.sellers.sales")}</th><th className="r">{t("adm.ex.sellers.count")}</th><th className="r">{t("adm.sp.col.ticket")}</th>{showProfit && <th className="r">{t("adm.ex.sellers.profit")}</th>}{showProfit && <th className="r">{t("adm.sp.col.avgProfit")}<HelpTip topic="exec.sellers.avgProfit" size={12} /></th>}{showCommission && <th className="r">{t("adm.ex.sellers.commission")}<HelpTip topic="exec.sellers.commission" size={12} /></th>}<th className="r">{t("adm.ex.sellers.share")}<HelpTip topic="exec.sellers.quota" size={12} /></th></tr></thead>
                      <tbody>
                        {sellerRows.rows.map((r) => (
                          <tr key={r.code} className="ord-row sp-rowlink" onClick={() => openSeller(r.code)} title={t("adm.sp.open")}>
                            <td data-label={t("adm.ex.sellers.name")}><b>{r.name}</b><small className="muted"> · {r.code}</small></td>
                            <td data-label={t("adm.ex.sellers.sales")} className="r num"><b><Money v={r.sales} /></b></td>
                            <td data-label={t("adm.ex.sellers.count")} className="r num">{int(r.count, lang)} <small className="muted">· {int(r.units, lang)} {t("adm.ex.sellers.units").toLowerCase()}</small></td>
                            <td data-label={t("adm.sp.col.ticket")} className="r num"><Money v={r.ticket} /></td>
                            {showProfit && <td data-label={t("adm.ex.sellers.profit")} className={`r num ${Number(r.profit) < 0 ? "neg" : ""}`}><Money v={r.profit} /> <small className="muted"><Pct v={r.margin_pct} /></small></td>}
                            {showProfit && <td data-label={t("adm.sp.col.avgProfit")} className={`r num ${Number(r.avg_profit) < 0 ? "neg" : ""}`}><Money v={r.avg_profit} /></td>}
                            {showCommission && <td data-label={t("adm.ex.sellers.commission")} className="r num"><Money v={r.commission} /></td>}
                            <td data-label={t("adm.ex.sellers.share")} className="r num muted"><Pct v={r.share} /></td>
                          </tr>
                        ))}
                      </tbody>
                      <tfoot>
                        <tr>
                          <td>{t("adm.ex.sellers.total")}</td>
                          <td className="r num"><Money v={sellerTot.sales} /></td>
                          <td className="r num">{int(sellerTot.count, lang)}</td>
                          <td className="r num"><Money v={sellerTot.ticket} /></td>
                          {showProfit && <td className="r num"><Money v={sellerTot.profit} /></td>}
                          {showProfit && <td className="r num"><Money v={sellerTot.avg_profit || 0} /></td>}
                          {showCommission && <td className="r num"><Money v={sellerTot.commission} /></td>}
                          <td className="r num"><Pct v={sellerTot.share} /></td>
                        </tr>
                      </tfoot>
                    </table>
                  </div>
                ))}
                {isOpen("ex-sellers") && sellerRows.zero > 0 && <p className="sp-zero">{tPlural(t, "adm.sp.zero", sellerRows.zero)}</p>}
              </Section>
            </div>
          )}
          {sellerPanel.panel}

          {isAdmin && showProfit && (
            <div data-sec="ex-costs">
              <Section title={t("adm.ex.acc.costs")} subtitle={t("adm.ex.acc.costsSub")} icon="costs" collapsible open={isOpen("ex-costs")} onToggle={toggled("ex-costs", "costs")}>
                {isOpen("ex-costs") && <ExecutiveCosts range={dates} store={sf.isAll ? "" : storeId} go={go} onSeller={openSeller} channels={(sel) => <SellerChannels by_source={sel.by_source} compact />} />}
              </Section>
            </div>
          )}

          {isAdmin && (
            <div data-sec="ex-trends">
              <Section title={t("adm.ex.acc.trends")} subtitle={t("adm.ex.acc.trendsSub")} icon="trendUp" collapsible open={isOpen("ex-trends")} onToggle={toggled("ex-trends", "trends")}
                summary={<Pills items={summaries.trends} />}>
                {isOpen("ex-trends") && (
                  <>
                    {showProfit && <button type="button" className="ex-link" onClick={() => go("products", { sub: "rules-statement" })}><Icon name="receipt" size={13} /> {t("adm.fin.st.open")} <Icon name="arrowRight" size={13} /></button>}
                    <Trends rows={sales.rows} range={dates} web={sf.isAll || sf.isWeb} sellers={sellerRows.rows} zero={sellerRows.zero} onSeller={openSeller} go={go} showCommission={showCommission} loading={sales.state === "loading"} />
                  </>
                )}
              </Section>
            </div>
          )}

          {isAdmin && (
            <div data-sec="ex-catalog">
              <Section title={t("adm.ex.acc.catalog")} subtitle={t("adm.ex.acc.catalogSub")} icon="glasses" collapsible open={isOpen("ex-catalog")} onToggle={toggled("ex-catalog")}
                summary={<Pills items={summaries.catalog} />}>
                {isOpen("ex-catalog") && <div className="ex-catalog"><CatalogMini go={go} bare /></div>}
              </Section>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
