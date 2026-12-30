// F8 (6-dic-2026): `audit` y `oplog` se fusionan en `logbook` (Bitácora; LEGACY_TABS redirige los enlaces viejos) y «Mi perfil» usa <PageHeader>.
// Dónde se usa: interior de /admin (lo monta pages/AdminPage.jsx). Es SOLO el enrutador del panel: lee `?tab=&sub=`, decide la pantalla de la lista TAB_IMPORTS (35 pestañas, cada una en su propio trozo de JS) y la pinta dentro del armazón AdminShell. Las pantallas viven cada una en su archivo (Pedidos ya no está aquí: OrdersTab.jsx, F6)..
// ── Mapa del módulo (FD · 6-dic-2026) ──
// Resumen: Interior de /admin: elige la pestaña de `?tab=&sub=`, aplica LEGACY_TABS, comprueba que el rol puede verla,
//          carga cada pantalla en diferido (TAB_IMPORTS) dentro de AdminShell y de AdminErrorBoundary, y monta el saludo
//          diario y la ficha de venta en diferido.
// Lee: GET /admin/ai-usage/status, /admin/sellers, /admin/tenant/setup (rutas detectadas en el código; las de lectura
//      pasan por useAdminQuery/adminCache)
// Usa: AdminShell.jsx, AiUsage.jsx, AlertRules.jsx, CatalogSync.jsx, Costs.jsx, DiscountsVoids.jsx, ExecutiveHub.jsx,
//      FinanceReport.jsx, Journal.jsx y 39 más
// Estilos: admin-f8.css
// Lo usan: pages/AdminPage.jsx
// Regla: LEGACY_TABS: `?tab=pricing`→products, `audit`/`oplog`→logbook (F8). Una pestaña que el rol no puede ver cae en
//        su pantalla de inicio.
import { useState, useEffect, lazy, Suspense } from "react";
import { ensureSeed } from "./analytics.js";
import { isDemoLogin } from "./adminAuth.js";
import { getSession } from "./adminApi.js";
import { fetchSetup } from "./adminTenant.js";
import { fetchSellers } from "./adminSellers.js";
import AdminShell, { navGroupsFor, tabsOf } from "./AdminShell.jsx";
import { fetchAiStatus } from "./aiUsage.js";
// La ficha de venta (≈250 KB + 110 KB de CSS) ya no viaja en el arranque: se baja al abrir la primera venta (ui/useLazySalePanel.jsx).
import { useLazySalePanel } from "./ui/useLazySalePanel.jsx";
import WelcomeBriefing, { briefingShown, markBriefingShown } from "./WelcomeBriefing.jsx";
import { TENANT } from "../config/tenant.js";
import { useLang } from "../i18n/LanguageContext.jsx";
import { PageHeader } from "./ui/index.js";
import { useFailedPayouts } from "./useFailedPayouts.js";
import "./admin-f8.css";

// RENDIMIENTO (tabletas de gama baja, 9-nov-2026): cada pestaña es su propio
// trozo de código y se baja la primera vez que se abre; el armazón, la ficha de
// venta y el saludo diario van en el trozo principal. Las pestañas de trabajo
// del rol se precargan en segundo plano tras el primer pintado (prefetchTabs).
const TAB_IMPORTS = {
  exec: () => import("./ExecutiveHub.jsx"),
  catalogsync: () => import("./CatalogSync.jsx"),
  team: () => import("./Team.jsx"),
  stores: () => import("./Stores.jsx"),
  security: () => import("./Security.jsx"),
  setup: () => import("./Setup.jsx"),
  profile: () => import("./StaffProfile.jsx"),
  logbook: () => import("./Logbook.jsx"),
  pos: () => import("./PosSale.jsx"),
  possales: () => import("./PosSales.jsx"),
  approvals: () => import("./PosApprovals.jsx"),
  posconfig: () => import("./PosConfig.jsx"),
  alerts: () => import("./AlertRules.jsx"),
  aiusage: () => import("./AiUsage.jsx"),
  weeklyreport: () => import("./WeeklyReport.jsx"),
  offreq: () => import("./OfflineRequests.jsx"),
  promotions: () => import("./Promotions.jsx"),
  salesboard: () => import("./SalesBoard.jsx"),
  reconcile: () => import("./Reconcile.jsx"),
  storestatus: () => import("./StoreStatus.jsx"),
  mysales: () => import("./MySales.jsx"),
  cash: () => import("./PosCash.jsx"),
  storecosts: () => import("./StoreCosts.jsx"),
  finreport: () => import("./FinanceReport.jsx"),
  statement: () => import("./StoreStatement.jsx"),
  storeorders: () => import("./StoreOrders.jsx"),
  orders: () => import("./OrdersTab.jsx"),
  pendingbalances: () => import("./PendingBalances.jsx"),
  receivablesaging: () => import("./ReceivablesAging.jsx"),
  discountsvoids: () => import("./DiscountsVoids.jsx"),
  journal: () => import("./Journal.jsx"),
  patients: () => import("./Patients.jsx"),
  costs: () => import("./Costs.jsx"),
  sellers: () => import("./Sellers.jsx"),
  referrals: () => import("./Referrals.jsx"),
  products: () => import("./PricingPanel.jsx"),
};
// La pestaña de la URL empieza a bajar ya, mientras se pinta el armazón (sin esperar a que React la pida).
try {
  const first = new URLSearchParams(window.location.search).get("tab");
  if (first && TAB_IMPORTS[first]) TAB_IMPORTS[first]().catch(() => {});
  // Nueva venta: el contexto del punto de venta (tiendas, cajas, formas de pago) también, con la sesión ya guardada.
  if (first === "pos" && getSession()) import("./posApi.js").then((m) => m.posContext()).catch(() => {});
} catch { /* sin window (pruebas) */ }
const ExecutiveHub = lazy(TAB_IMPORTS.exec);
const CatalogSync = lazy(TAB_IMPORTS.catalogsync);
const Team = lazy(TAB_IMPORTS.team);
const Stores = lazy(TAB_IMPORTS.stores);
const Security = lazy(TAB_IMPORTS.security);
const Setup = lazy(TAB_IMPORTS.setup);
const StaffProfile = lazy(TAB_IMPORTS.profile);
const Logbook = lazy(TAB_IMPORTS.logbook);
const PosSale = lazy(TAB_IMPORTS.pos);
const PosSales = lazy(TAB_IMPORTS.possales);
const PosApprovals = lazy(TAB_IMPORTS.approvals);
const PosConfig = lazy(TAB_IMPORTS.posconfig);
const AlertRules = lazy(TAB_IMPORTS.alerts);
const AiUsage = lazy(TAB_IMPORTS.aiusage);
const WeeklyReport = lazy(TAB_IMPORTS.weeklyreport);
const OfflineRequests = lazy(TAB_IMPORTS.offreq);
const Promotions = lazy(TAB_IMPORTS.promotions);
const SalesBoard = lazy(TAB_IMPORTS.salesboard);
const Reconcile = lazy(TAB_IMPORTS.reconcile);
const StoreStatus = lazy(TAB_IMPORTS.storestatus);
const MySales = lazy(TAB_IMPORTS.mysales);
const PosCash = lazy(TAB_IMPORTS.cash);
const StoreCosts = lazy(TAB_IMPORTS.storecosts);
const FinanceReport = lazy(TAB_IMPORTS.finreport);
const StoreStatement = lazy(TAB_IMPORTS.statement);
const StoreOrders = lazy(TAB_IMPORTS.storeorders);
const Orders = lazy(() => TAB_IMPORTS.orders().then((m) => ({ default: m.Orders })));
const PendingBalances = lazy(TAB_IMPORTS.pendingbalances);
const ReceivablesAging = lazy(TAB_IMPORTS.receivablesaging);
const DiscountsVoids = lazy(TAB_IMPORTS.discountsvoids);
const Journal = lazy(TAB_IMPORTS.journal);
const Patients = lazy(TAB_IMPORTS.patients);
const Costs = lazy(TAB_IMPORTS.costs);
const Sellers = lazy(TAB_IMPORTS.sellers);
const Referrals = lazy(TAB_IMPORTS.referrals);
const PricingPanel = lazy(TAB_IMPORTS.products);
/** Lo que cada rol abre a diario: se baja en segundo plano para que el cambio de pestaña sea instantáneo. */
const PREFETCH = {
  seller: [TAB_IMPORTS.pos, TAB_IMPORTS.mysales, TAB_IMPORTS.pendingbalances, TAB_IMPORTS.cash],
  staff: [TAB_IMPORTS.pos, TAB_IMPORTS.possales, TAB_IMPORTS.cash, TAB_IMPORTS.pendingbalances, TAB_IMPORTS.storestatus],
  admin: [TAB_IMPORTS.exec, TAB_IMPORTS.pos, TAB_IMPORTS.possales, TAB_IMPORTS.cash],
};
function prefetchTabs(me, tabs = [], current = "") {
  const list = [...(!me || me.is_admin !== false ? PREFETCH.admin : me.role === "seller" ? PREFETCH.seller : PREFETCH.staff)];
  // Las vecinas de la pestaña abierta en el menú (±2): la siguiente que se toca casi siempre es una de ellas.
  const at = tabs.indexOf(current);
  if (at >= 0) for (const d of [1, -1, 2, -2]) { const imp = TAB_IMPORTS[tabs[at + d]]; if (imp && !list.includes(imp)) list.push(imp); }
  const idle = typeof window !== "undefined" && window.requestIdleCallback ? (fn) => window.requestIdleCallback(fn, { timeout: 4000 }) : (fn) => setTimeout(fn, 1500);
  // De una en una: en una tableta lenta, bajar y compilar todo a la vez competiría con lo que se está pintando.
  const next = (i) => { if (i < list.length) idle(() => list[i]().catch(() => {}).finally(() => next(i + 1))); };
  next(0);
}
/** Al pasar el puntero (o tocar) una pestaña del menú: su trozo baja ya, antes del clic. */
const prefetchTab = (key) => { const imp = TAB_IMPORTS[key]; if (imp) imp().catch(() => {}); };
/** Mientras baja el trozo de una pestaña: reserva alto (sin saltos) y dice que está cargando. */
const TabFallback = () => <div className="adm-section adm-tab-loading" aria-busy="true"><div className="adm-src-note loading" /></div>;



/**
 * `?tab=` en la URL: los enlaces de la hoja de Google abren la sección directa.
 * Las pestañas antiguas (overview/sales/prices) siguen funcionando: ahora viven
 * dentro de Ejecutivo y de Costos y precios.
 */
// `pricing` («Precios y costos») vive desde el 6-nov-2026 dentro de «Productos y
// precios» (`products`): sus `sub` antiguos los traduce PricingPanel.
const LEGACY_TABS = { overview: ["exec", { sub: "overview" }], sales: ["exec", { sub: "detail" }], prices: ["costs", { sub: "prices" }], pricing: ["products", {}], audit: ["logbook", { sub: "changes" }], oplog: ["logbook", { sub: "ops" }] };
function navFromUrl(tabs) {
  const q = typeof window !== "undefined" ? new URLSearchParams(window.location.search) : new URLSearchParams();
  const want = q.get("tab") || "";
  const params = {};
  for (const k of ["sub", "order", "stage", "seller", "q", "approval", "number", "patient"]) if (q.get(k)) params[k] = q.get(k);
  // A legacy tab keeps the deep link's own `sub`/`q` (?tab=pricing&sub=lenses) over its default.
  if (LEGACY_TABS[want]) return { tab: LEGACY_TABS[want][0], params: { ...LEGACY_TABS[want][1], ...params }, n: 0 };
  // El panel abre en el Ejecutivo para quien lo tiene; el resto, en su caja.
  return { tab: tabs.includes(want) ? want : tabs.includes("exec") ? "exec" : tabs[0], params, n: 0 };
}

/** El buscador de precios de la cabecera solo tiene sentido donde se editan precios (F3: uno solo por pantalla). */
const FIND_TABS = ["products", "costs"];

/**
 * Componente React `AdminDashboard`. Props: user, onLogout, me. El contexto, los datos y las reglas están en
 * la cabecera de este archivo.
 */
export default function AdminDashboard({ user, onLogout, me = null }) {
  // Tras el primer pintado, las pestañas de trabajo del rol bajan en segundo plano.
  const { t } = useLang();
  const groups = navGroupsFor(me);
  const tabs = tabsOf(groups);
  const restricted = me?.is_admin === false;
  // `nav.n` cambia en cada salto para que la pantalla destino se monte con los
  // parámetros nuevos (p. ej. Pedidos filtrado por etapa desde el Ejecutivo).
  const [nav, setNav] = useState(() => navFromUrl(tabs));
  const [preset, setPreset] = useState("30d");
  const [find, setFind] = useState("");
  const [sellers, setSellers] = useState([]);
  const demo = isDemoLogin();
  // La bienvenida sale UNA vez al día por persona (WelcomeBriefing.briefingShown); el botón del pie del menú la vuelve a abrir.
  const who = me?.id || me?.email || user || "";
  // F13: un enlace con `?d=` (ventana de detalle abierta) no se tapa con la bienvenida: en esa carga no se muestra.
  const [showBriefing, setShowBriefing] = useState(() => !demo && Boolean(me) && !briefingShown(who) && !new URLSearchParams(window.location.search).get("d"));
  useEffect(() => { if (showBriefing) markBriefingShown(who); }, [showBriefing, who]);
  useEffect(() => { if (demo) ensureSeed(); }, [demo]);
  const loadSellers = () => { if (demo || restricted) return; fetchSellers().then((r) => setSellers(r?.sellers ?? [])).catch(() => {}); };
  useEffect(loadSellers, [demo]);
  // Insignia de «Consumo IA»: proveedores con saldo bajo, agotado o rechazando
  // llamadas. Se relee cada 10 min y al entrar o salir de la pestaña.
  const [aiAttention, setAiAttention] = useState(0);
  const canSeeAi = !demo && tabs.includes("aiusage");
  useEffect(() => {
    if (!canSeeAi) return undefined;
    let alive = true;
    // A 404 means the backend does not have the AI-usage module yet (older
    // deploy): stop asking instead of logging a failed request every 10 min.
    const id = setInterval(() => read(), 600000);
    const read = () => fetchAiStatus()
      .then((r) => { if (alive) setAiAttention(Number(r?.attention) || 0); })
      .catch((e) => { if (e?.status === 404) clearInterval(id); });
    read();
    return () => { alive = false; clearInterval(id); };
  }, [canSeeAi, nav.tab]);
  // «Configuración de la óptica»: insignia con los pasos pendientes mientras el
  // dueño no dé la puesta en marcha por terminada. Un dueño recién activado sin
  // ?tab= en la URL entra directamente ahí.
  const [setupPending, setSetupPending] = useState(0);
  const canSeeSetup = !demo && tabs.includes("setup");
  const onSetup = (s) => setSetupPending(s && !s.completed_at ? Number(s.pending) || 0 : 0);
  useEffect(() => {
    if (!canSeeSetup) return undefined;
    let alive = true;
    fetchSetup()
      .then((s) => {
        if (!alive) return;
        onSetup(s);
        const asked = typeof window !== "undefined" && new URLSearchParams(window.location.search).has("tab");
        if (s && !s.completed_at && !asked && me?.is_super) setNav((n) => ({ tab: "setup", params: {}, n: n.n + 1 }));
      })
      .catch(() => {});
    return () => { alive = false; };
  }, [canSeeSetup]); // eslint-disable-line react-hooks/exhaustive-deps
  // La insignia se pone al día sola (dueño, 30-dic-2026: marcaba 3 pendientes ya resueltos en otra pestaña): se relee al
  // cambiar de pestaña, al volver a la ventana y cada 5 minutos. Solo lee; no mueve al dueño de pestaña.
  useEffect(() => {
    if (!canSeeSetup) return undefined;
    let alive = true;
    const read = () => fetchSetup().then((s) => { if (alive) onSetup(s); }).catch(() => {});
    const onShow = () => { if (document.visibilityState === "visible") read(); };
    read();
    const id = setInterval(read, 300000);
    document.addEventListener("visibilitychange", onShow);
    return () => { alive = false; clearInterval(id); document.removeEventListener("visibilitychange", onShow); };
  }, [canSeeSetup, nav.tab]); // eslint-disable-line react-hooks/exhaustive-deps
  // F19: pagos a afiliadas sin realizar (los mismos que el aviso rojo de Estado de tienda); solo para quien tiene Referidos.
  const { failed: failedAff } = useFailedPayouts(!demo && tabs.includes("referrals"));
  const badges = { ...(aiAttention ? { aiusage: aiAttention } : {}), ...(setupPending ? { setup: setupPending } : {}), ...(failedAff?.n ? { referrals: failedAff.n } : {}) };

  /** Salto a cualquier pantalla con parámetros: la base de "todo es clicable". */
  // Ficha de una venta delante de cualquier pantalla (Mi panel, Cobros pendientes…).
  const salePanel = useLazySalePanel({ me });
  const go = (tab, params = {}) => {
    const wanted = LEGACY_TABS[tab] ? LEGACY_TABS[tab][0] : tab;
    const target = tabs.includes(wanted) ? wanted : tabs[0];
    const p = LEGACY_TABS[tab] ? { ...LEGACY_TABS[tab][1], ...params } : params;
    setNav((n) => ({ tab: target, params: p, n: n.n + 1 }));
    if (typeof window !== "undefined") {
      const u = new URL(window.location.href);
      [...u.searchParams.keys()].forEach((k) => u.searchParams.delete(k));
      u.searchParams.set("tab", target);
      if (p.sub) u.searchParams.set("sub", p.sub);
      window.history.replaceState({}, "", u.toString());
      window.scrollTo({ top: 0, behavior: "smooth" });
    }
  };
  // El rol llega después del primer pintado: una pestaña que ya no le toca cae en la primera suya.
  const tab = tabs.includes(nav.tab) ? nav.tab : tabs.includes("exec") ? "exec" : tabs[0];
  // Tras el primer pintado, las pestañas de trabajo del rol y las vecinas de la abierta bajan en segundo plano.
  useEffect(() => { prefetchTabs(me, tabs, tab); }, [me?.role, me?.is_admin, tab]); // eslint-disable-line react-hooks/exhaustive-deps
  const onFind = (v) => { setFind(v); if (v && tab !== "costs") go("costs", { sub: "prices" }); };
  const onSub = (sub) => setNav((n) => ({ ...n, params: { ...n.params, sub } }));

  return (
    <AdminShell tab={tab} onTab={(k) => go(k)} onPrefetch={prefetchTab} user={user} onLogout={onLogout} goTo={go} find={restricted || !FIND_TABS.includes(tab) ? null : find} onFind={onFind} onWelcome={demo || !me ? null : () => setShowBriefing(true)} groups={groups} me={me} badges={Object.keys(badges).length ? badges : undefined}>
      {showBriefing && <WelcomeBriefing me={me} go={go} onDone={() => setShowBriefing(false)} />}
      <Suspense fallback={<TabFallback />}>
      {tab === "exec" && (
        <ExecutiveHub me={me} go={go} sub={nav.params.sub} onSub={onSub} params={nav.params} />
      )}
      {tab === "orders" && <Orders key={`orders-${nav.n}`} onGoCosts={(id) => go("costs", { sub: "profit", order: id })} sellers={sellers} params={nav.params} me={me} />}
      {tab === "costs" && <Costs key={`costs-${nav.n}`} params={nav.params} sellers={sellers} go={go} onSub={onSub} />}
      {tab === "sellers" && <Sellers onChanged={loadSellers} go={go} me={me} params={nav.params} />}
      {tab === "referrals" && <Referrals onChanged={loadSellers} go={go} me={me} params={nav.params} />}
      {/* «Productos y precios»: Productos + Precios y costos en una pantalla
          (matriz por marca con costo y, por tienda, precio y descuento). `me`
          hace falta: sin él useStoreFilter no ve las tiendas. */}
      {tab === "products" && <PricingPanel key={`products-${nav.n}`} me={me} sellers={sellers} go={go} params={nav.params} onSub={onSub} />}
      {tab === "catalogsync" && <CatalogSync />}
      {tab === "stores" && <Stores go={go} />}
      {tab === "team" && <Team />}
      {tab === "security" && <Security />}
      {tab === "setup" && <Setup go={go} onChanged={onSetup} />}
      {tab === "logbook" && <Logbook me={me} sub={nav.params.sub} />}
      {tab === "pos" && <PosSale me={me} params={nav.params} go={go} />}
      {tab === "possales" && <PosSales me={me} params={nav.params} go={go} />}
      {tab === "approvals" && <PosApprovals params={nav.params} me={me} />}
      {tab === "posconfig" && <PosConfig />}
      {tab === "alerts" && <AlertRules me={me} />}
      {tab === "aiusage" && <AiUsage />}
      {tab === "weeklyreport" && <WeeklyReport me={me} />}
      {tab === "offreq" && <OfflineRequests />}
      {tab === "promotions" && <Promotions />}
      {tab === "salesboard" && <SalesBoard go={go} tabs={tabs} me={me} />}
      {tab === "reconcile" && <Reconcile me={me} />}
      {tab === "storestatus" && <StoreStatus key={`storestatus-${nav.n}`} go={go} tabs={tabs} me={me} />}
      {tab === "mysales" && <MySales go={go} me={me} openSale={salePanel.open} />}
      {tab === "pendingbalances" && <PendingBalances me={me} go={go} openSale={salePanel.open} />}
      {salePanel.panel}
      {tab === "cash" && <PosCash me={me} />}
      {tab === "storecosts" && <StoreCosts me={me} go={go} />}
      {tab === "receivablesaging" && <ReceivablesAging me={me} go={go} openSale={salePanel.open} />}
      {tab === "discountsvoids" && <DiscountsVoids me={me} />}
      {tab === "journal" && <Journal me={me} />}
      {tab === "finreport" && <FinanceReport me={me} go={go} />}
      {tab === "statement" && <StoreStatement me={me} go={go} />}
      {tab === "storeorders" && <StoreOrders me={me} go={go} params={nav.params} />}
      {tab === "patients" && <Patients me={me} openSale={salePanel.open} params={nav.params} />}
      {tab === "profile" && (
        <div className="adm-section f8-page">
          <PageHeader title={t("adm.tab.profile")} subtitle={t("adm.f8.profile.subtitle")} />
          <div className="adm-card"><StaffProfile mode="self" /></div>
        </div>
      )}
      </Suspense>
      <p className="muted adm-foot">{t("adm.footer", { name: TENANT.name })}</p>
    </AdminShell>
  );
}
