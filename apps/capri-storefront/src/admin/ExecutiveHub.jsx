// Dónde se usa: sección Ejecutivo de /admin (pestaña "exec"). La cabina del dueño en UNA pantalla SIN desplazamiento (F12,
// 6-dic-2026): cabecera de una línea («Ejecutivo» + «?» + distintivo «Cuadra ✔») → «Ahora mismo» (BacklogStrip, ≤ 64 px) →
// TODAS las cifras del período en una rejilla compacta (6×2 / 4×3, KpiRow dense) → seis tarjetas de sección (SectionCards).
// Nada se expande dentro de la página: TODA tarjeta (cada casilla de «Ahora mismo», cada cifra, cada sección y el distintivo de
// cuadre) abre una ventana de detalle (ui/DetailModal) con el desglose exacto de ESA cifra para la misma tienda y el mismo período.
//
// El REGISTRO de tarjetas y ventanas vive en detail/registry.jsx (una entrada por tarjeta; de ahí salen la tarjeta y su ventana); los
// cuerpos en detail/bodies/ExecBodies.jsx (cifras) y detail/bodies/SectionBodies.jsx (secciones, los de los antiguos acordeones). Este archivo solo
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
// ── Mapa del módulo (F13 · 6-dic-2026) ──
// Pantalla: pestaña `exec` (Ejecutivo) · grupo Resumen · dueño y superadmin; supervisor y encargado (sobre sus tiendas)
// Lee: GET /admin/sales-analytics/summary, /admin/sales-analytics/insights, /admin/pos/cash-report, /admin/pos/start-map y, solo al
//      abrir una ventana, /admin/sellers (las de lectura pasan por useAdminQuery/adminCache)
// Usa: AdminShell.jsx, BacklogStrip.jsx, Reconcile.jsx, EmptyPeriod.jsx, GlobalFilterBar.jsx, StoreOrders.jsx, detail/registry.jsx, detail/useDetailContext.jsx,
//      ui/index.js y 5 más
// Estilos: exec.css
// Lo usan: AdminDashboard.jsx, adminBoot.js
// Regla: Cascada Ventas → Costo → Ganancia bruta → Margen; «Resultado» necesita fijos mensuales y NO sale aquí (está en
//        Resultado por tienda y Estado mensual).
import { lazy, Suspense, useEffect, useMemo, useRef, useState } from "react";
import { useLang } from "../i18n/LanguageContext.jsx";
import { adminGet } from "./adminApi.js";
import { execQueries, WORK_TTL } from "./bootQueries.js";
import { isDemoLogin } from "./adminAuth.js";
import { DetailModal, ErrorState, KpiRow, PageHeader, SectionCard, SectionCards } from "./ui/index.js";
import EmptyPeriod from "./EmptyPeriod.jsx";
import BacklogStrip from "./BacklogStrip.jsx";
import { ReconcileBadge } from "./Reconcile.jsx";
import AffiliateFailedAlert from "./AffiliateFailedAlert.jsx";
import { useStoreFilter } from "./StoreFilter.jsx";
import { monthsOfDates } from "./fiscalVectorModel.js";
import Icon from "./icons.jsx";
import { menuHandlers, useRegisterExport } from "./GlobalFilterBar.jsx";
import { applyPeriodParams, autoSwitchPeriod, canAutoSwitchPeriod } from "./periodStore.js";
import { paramsKey } from "./StoreOrders.jsx";
import { allEntries, describe } from "./detail/registry.jsx";
import useDetailContext, { tabsFor } from "./detail/useDetailContext.jsx";
import { getStoreTimeZone } from "./ui/dates.js";
import "./exec.css";

/**
 * Destinos de go("exec", { sub }): abren la ventana de su sección. Los antiguos se mapean:
 * sales / detail / orders → stages · overview → trends.
 */
export const EXEC_TABS = ["stages", "trends", "costs", "sales", "overview", "detail", "orders"];
const SUB_SLUG = { stages: "pedidos", sales: "pedidos", detail: "pedidos", orders: "pedidos", trends: "tendencias", overview: "tendencias", costs: "costos" };
/** Las ventanas que necesitan la lista de vendedores (tienda de cada uno y los que no vendieron). */
const NEEDS_SELLERS = new Set(["vendedores", "tendencias", "costos"]);

// F22 «Vector fiscal»: la ventana se carga solo al abrirla (no pesa en el Ejecutivo).
const FiscalVector = lazy(() => import("./FiscalVector.jsx"));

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
 * reglas están en la cabecera de este archivo y en detail/useDetailContext.jsx.
 */
export default function ExecutiveHub({ me, go, sub, onSub, params = null }) {
  const { t } = useLang();
  const demo = isDemoLogin();
  const sf = useStoreFilter(me);
  const tabs = useMemo(() => tabsFor(me), [me]);
  const bodyRef = useRef(null);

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

  // Todas las lecturas y cifras (insights, caja, ventas, etapas, «Ahora mismo», cuadre) salen del contexto común: las mismas que
  // abren las ventanas de las demás pantallas.
  const ex = useDetailContext({ me, go, goFull, goFromPanel, listParams, bodyRef, wantSellers: NEEDS_SELLERS.has(openSlug) });
  const [fvOpen, setFvOpen] = useState(false);
  const { insQ, nowQ, tot, loading, failed, dim, noSales, sellerPanel, canRec, xlsx, report, meta, title, storeId, showProfit, refresh } = ex;

  // Período por defecto que cae en una ventana vacía: el día 1 de mes «Mes» es
  // 1→1 y el panel entero sale a ceros, que se lee como «está roto» (le pasó al
  // dueño el 1-nov-2026). Si NADIE ha elegido período todavía, se sondea el
  // primer alternativo con ventas y se salta a él; la barra de filtros avisa de
  // que se cambió y por qué, nunca en silencio. `autoSwitchPeriod` marca el
  // intento ANTES de sondear: ocurre una sola vez por sesión aunque el sondeo
  // falle, y cambiar el período vuelve a disparar este efecto sin bucle.
  const { from, to } = ex;
  // Mes en curso (hora de la tienda) para los atajos del Vector fiscal.
  const curMonth = useMemo(() => { try { return new Date().toLocaleDateString("en-CA", { timeZone: getStoreTimeZone() }).slice(0, 7); } catch { return String(to || "").slice(0, 7); } }, [to]);
  const emptyWindow = insQ.status === "ready" && (Number(tot.count) || 0) === 0;
  useEffect(() => {
    if (!emptyWindow || !canAutoSwitchPeriod()) return;
    autoSwitchPeriod(async (_p, r) => {
      const q = { from: r.from, to: r.to };
      if (!sf.isAll) q.stores = storeId;
      // `summary` es el agregado más barato del backend (sin filas ni economía
      // por línea): solo queremos saber si hubo alguna venta.
      const sum = await adminGet("/admin/sales-analytics/summary", { query: q, ttl: WORK_TTL }).catch(() => null);
      return (Number(sum?.current?.count) || 0) > 0;
    }).catch(() => {});
  }, [emptyWindow, from, to]); // eslint-disable-line react-hooks/exhaustive-deps

  // PDF (reporte formal) · Excel (libro) · CSV: en la barra global del panel. En demo no hay nada que exportar.
  useRegisterExport(demo ? null : menuHandlers({ targetRef: bodyRef, title, name: t("adm.ex.export.name"), meta, xlsx, report }));

  // Cada tarjeta y su ventana salen de la MISMA entrada del registro (detail/registry.jsx): misma cifra en las dos.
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
        actions={(canRec || tabs.includes("referrals") || showProfit) ? (
          <>
            {showProfit ? <button type="button" className="ux-btn primary ex-fv-btn" onClick={() => setFvOpen(true)} data-testid="fv-open" title={t("adm.f22.btn.hint")}><Icon name="receipt" size={15} />{t("adm.f22.btn")}</button> : null}
            <AffiliateFailedAlert me={me} go={go} variant="chip" enabled={tabs.includes("referrals") && (sf.isAll || sf.isWeb)} />
            {canRec ? <ReconcileBadge me={me} onOpen={() => setD("cuadre")} /> : null}
          </>
        ) : null}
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
      {fvOpen && showProfit && (
        <Suspense fallback={null}>
          <FiscalVector
            onClose={() => setFvOpen(false)} me={me}
            range={monthsOfDates(from, to) || { from: curMonth, to: curMonth }} cur={curMonth}
            storeId={sf.establishmentId || null} stores={sf.stores}
          />
        </Suspense>
      )}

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
