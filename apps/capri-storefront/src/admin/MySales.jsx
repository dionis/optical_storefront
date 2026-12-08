// Dónde se usa: pestaña «Mi panel» de /admin — el panel del vendedor (E8) y la
// pantalla con la que arranca un usuario vendedor: su tienda y punto de venta
// (con la caja abierta o no), accesos a vender y a la caja, sus cifras de hoy,
// semana y mes, comisión y meta, sus últimas ventas y los pedidos que volvieron
// del laboratorio (HU-50, HU-52, HU-53); debajo, la lista de sus ventas del
// período (HU-51, GET /admin/sales-analytics/sales) y los cobros pendientes de
// su tienda (PendingBalances). Regla del dueño: el vendedor no ve el estado de
// la tienda — `store_today` solo llega para los demás roles. La tienda y el
// período de la lista son los globales de la barra de filtros del panel (las
// tres tarjetas hoy/semana/mes también lo cambian); la lista se exporta desde
// esa barra.
// F5 (6-dic-2026): migrada a src/admin/ui — PageHeader, KpiRow (hoy · semana · mes, clicables), Section, DataTable con
// totales al pie y tarjeta móvil de 3 niveles, Badge, Skeleton/ErrorState y useAdminQuery con `fresh` (nada de cobros ni
// de caja desde la caché, regla T20). Las cifras y las llamadas son las mismas; sin respuesta se pinta «—», nunca $0.00.
// F13b (6-dic-2026): las tarjetas hoy · semana · mes se abren en la ventana de detalle estándar (detail/DetailHost.jsx, `lite`, cuerpo
// SellerSalesBody): SUS ventas de ese tramo, con Total = la cifra de la tarjeta; solo lo que ya ve en esta pantalla (número, fecha,
// cliente y total: nunca costo, margen ni datos de otra persona). El pie conserva el gesto de antes: «Ver la lista» fija el período y
// lleva a la lista de ventas.
// ── Mapa del módulo (FD · 6-dic-2026) ──
// Pantalla: pestaña `mysales` (Mi panel / Mis ventas) · grupo Mi trabajo · todos; es la de inicio del vendedor
// Lee: GET /admin/sales-analytics/me, /admin/sales-analytics/sales (rutas detectadas en el código; las de lectura pasan
//      por useAdminQuery/adminCache)
// Usa: DataTable.jsx, GlobalFilterBar.jsx, PendingBalances.jsx, StoreFilter.jsx, adminOrders.js, icons.jsx,
//      periodStore.js, ui/dates.js, ui/index.js y 1 más
// Estilos: roles.css, screens.css
// Lo usan: AdminDashboard.jsx
// Regla: Regla del dueño: el vendedor no ve el estado general de nada, solo sus ventas, lo que va a cobrar y su
//        comisión.
import { useRef } from "react";
import { useLang } from "../i18n/LanguageContext.jsx";
import Icon from "./icons.jsx";
import { money, shortDate } from "./adminOrders.js";
import DataTable from "./DataTable.jsx";
import { Badge, ErrorState, KpiRow, PageHeader, Section, Skeleton, TabPanel, Tabs, useAdminQuery, useTabState } from "./ui/index.js";
import PendingBalances from "./PendingBalances.jsx";
import { useStoreFilter } from "./StoreFilter.jsx";
import { datesOf, usePeriodFilter } from "./periodStore.js";
import { BODY } from "./detail/registry.jsx";
import { detailContext, useDetail } from "./detail/DetailHost.jsx";
import { menuHandlers, useRegisterExport } from "./GlobalFilterBar.jsx";
import "./screens.css";
import "./roles.css";
import { ymdIn } from "./ui/dates.js";

const PERIODS = ["today", "week", "month"];
const ZERO = { total: 0, count: 0, avg_ticket: 0 };

/** Las ventas propias del período: número, fecha, cliente, artículos, total, cobrado, saldo y comisión. */
function MySalesList({ me, range, storeParam, openSale }) {
  const { t, lang } = useLang();
  const bodyRef = useRef(null);
  const m = (v) => money(v, "usd", lang);
  // El servidor ya fuerza «solo las mías» a un vendedor; para los demás roles se pide explícitamente.
  const q = useAdminQuery("/admin/sales-analytics/sales", { params: { from: range.from, to: range.to, sellers: me?.id, stores: storeParam }, fresh: true });
  const rows = q.data ? (q.data.sales || []).filter((s) => s.sale_id) : null;
  const list = rows || [];
  const sum = (k) => Math.round(list.reduce((a, r) => a + (Number(r[k]) || 0), 0) * 100) / 100;
  const hasCommission = list.some((r) => r.commission != null);
  const cols = [
    { header: t("adm.pb.number"), key: "number" },
    { header: t("adm.pb.date"), get: (r) => ymdIn(r.sold_at), type: "date" },
    { header: t("adm.pb.customer"), key: "customer" },
    { header: t("adm.my.items"), key: "items" },
    { header: t("adm.pb.total"), key: "total", type: "money" },
    { header: t("adm.pb.paid"), key: "paid", type: "money" },
    { header: t("adm.pb.balance"), key: "balance", type: "money" },
    ...(hasCommission ? [{ header: t("adm.my.commissionCol"), key: "commission", type: "money" }] : []),
  ];
  const xlsx = () => ({
    filename: `${t("adm.my.list")}-${range.from}-${range.to}.xlsx`,
    sheets: [{ name: t("adm.my.list"), cols, rows: list, totals: { total: sum("total"), paid: sum("paid"), balance: sum("balance"), ...(hasCommission ? { commission: sum("commission") } : {}) }, totalsLabel: t("adm.my.totalRow") }],
  });
  const csv = { cols: cols.map((c) => [c.header, c.get || c.key]), rows: list };
  // PDF · Excel · CSV desde la barra global del panel.
  useRegisterExport(rows ? menuHandlers({ targetRef: bodyRef, title: `${t("adm.my.list")} · ${range.from} – ${range.to}`, name: "mis-ventas", csv, xlsx }) : null);
  const noFigures = !rows; // sin respuesta (carga o fallo) no hay cifras: «—», nunca 0 ni $0.00
  const tcols = [
    { key: "number", header: t("adm.pb.number"), essential: true, width: 12, level: 3, render: (r) => (<span className="pb-num">{openSale && r.sale_id ? <button type="button" onClick={(e) => { e.stopPropagation(); openSale(r.sale_id); }} title={t("adm.pb.open", { n: r.number })}>{r.number}</button> : r.number}{r.status === "voided" && <> <Badge tone="bad">{t("adm.my.voided")}</Badge></>}</span>) },
    { key: "sold_at", header: t("adm.pb.date"), type: "date", get: (r) => ymdIn(r.sold_at), essential: true, width: 11, level: 3 },
    { key: "customer", header: t("adm.pb.customer"), essential: true, width: 22, level: 1, render: (r) => r.customer || "—" },
    { key: "items", header: t("adm.my.items"), essential: true, width: 30, level: 0, render: (r) => <small>{r.items}</small> },
    { key: "total", header: t("adm.pb.total"), type: "money", essential: true, width: 11, level: 3 },
    { key: "paid", header: t("adm.pb.paid"), type: "money", essential: true, width: 11, level: 3 },
    { key: "balance", header: t("adm.pb.balance"), type: "money", essential: true, width: 11, level: 2, render: (r) => (r.balance > 0 ? <b>{m(r.balance)}</b> : m(r.balance)) },
    ...(hasCommission ? [{ key: "commission", header: t("adm.my.commissionCol"), type: "money", essential: true, width: 11, level: 3, render: (r) => (r.commission == null ? "—" : m(r.commission)) }] : []),
  ];
  const totals = list.length ? { total: sum("total"), paid: sum("paid"), balance: sum("balance"), ...(hasCommission ? { commission: sum("commission") } : {}) } : undefined;
  return (
    <div data-acc="my-sales-list"><Section title={t("adm.my.list")} subtitle={`${t("adm.my.listSub")} · ${range.from} – ${range.to}`} icon="receipt" level={3}
      summary={<>
        <Badge tone="neutral">{t("adm.my.sales")}: {noFigures ? "—" : list.length}</Badge>
        <Badge tone="accent">{t("adm.pb.total")}: {noFigures ? "—" : m(sum("total"))}</Badge>
        <Badge tone={noFigures ? "neutral" : sum("balance") > 0 ? "warn" : "ok"}>{t("adm.pb.balance")}: {noFigures ? "—" : m(sum("balance"))}</Badge>
      </>}>
      <div ref={bodyRef} aria-busy={q.loading || undefined}>
        {q.status === "error" ? <ErrorState error={q.error} onRetry={q.retry} /> : (
          <>
            {q.stale && <ErrorState stale compact error={q.error} onRetry={q.retry} />}
            <DataTable id="my-sales-list" cols={tcols} rows={list} rowKey="order_id" cards dense skeleton loading={q.loading} refreshing={q.dim}
              totals={totals} totalsLabel={`${t("adm.my.totalRow")}${list.length ? ` · ${list.length} ${t("adm.my.sales")}` : ""}`} defaultSort={{ key: "sold_at", dir: "desc" }} emptyText={t("adm.my.listEmpty")} emptyIcon="receipt" />
          </>
        )}
      </div>
    </Section></div>
  );
}

/** Props: `go` (navegación), `me` (GET /admin/team/me; el filtro de tienda solo sale si vende en varias) y `openSale(id)` (ficha de una venta). */
export default function MySales({ go, me, openSale }) {
  const { t, lang } = useLang();
  const { period, range, setPeriod } = usePeriodFilter();
  const { storeId, stores, isAll, isWeb } = useStoreFilter(me);
  // Solo con varias tiendas tiene sentido elegir; la online no tiene mostrador.
  const multi = Boolean(me) && stores.length > 1;
  const storeParam = multi && !isAll && !isWeb ? storeId : "";
  const seller = me?.role === "seller";
  const q = useAdminQuery("/admin/sales-analytics/me", { params: { store: storeParam }, fresh: true });
  const dt = useDetail({ me, go });
  // F13b (C1): el vendedor en teléfono tenía 5 ventanas de alto. Sus tres bloques van en pestañas internas (Resumen · Mis ventas ·
  // Por cobrar): solo se pinta el activo. Los demás roles no tienen esas listas y ven el resumen directo.
  const tabItems = [{ key: "summary", label: t("adm.f13b.my.summary"), icon: "receipt" }, { key: "sales", label: t("adm.my.list"), icon: "sales" }, { key: "pending", label: t("adm.pb.title"), icon: "hand" }];
  const inner = useTabState(tabItems, { defaultValue: "summary" });
  const d = q.data || null;
  const m = (v) => money(v, "usd", lang);
  if (q.loading) return <div className="adm-section"><Skeleton kind="kpi" count={3} /></div>;
  if (q.status === "error" || !d) return <div className="adm-section"><ErrorState error={q.error} onRetry={q.retry} /></div>;

  const pct = d.goal ? Math.min(100, Math.round((d.goal.done / (d.goal.amount || 1)) * 100)) : 0;
  const wp = d.workplace;
  // Solo para quien no es vendedor: el vendedor nunca recibe el estado de la tienda.
  const st = seller ? null : d.store_today;
  const share = st && st.total > 0 ? Math.round((st.mine / st.total) * 100) : 0;
  const tillName = wp?.terminal ? (wp.terminal.name ? `${wp.terminal.code} · ${wp.terminal.name}` : wp.terminal.code) : null;
  // Donde se ven las ventas: el vendedor, en su propia lista; los demás, en «Ventas de tienda».
  const seeSales = () => (seller ? inner.set("sales") : go?.("possales"));

  return (
    <div className={`adm-section pos my-dash ${q.dim ? "adm-revalidating" : ""}`.trim()} aria-busy={q.refreshing || undefined}>
      <PageHeader
        title={t("adm.tab.mysales")}
        icon="receipt"
        subtitle={wp ? <span className="my-where"><Icon name="store" size={14} /> {wp.store.code} · {wp.store.name}{tillName && <> · <Icon name="receipt" size={14} /> {tillName}</>}</span> : undefined}
        actions={<span className="my-head-tags">
          {wp && (
            <button type="button" className={`adm-chip ${wp.cash_open ? "ok" : "neutral"}`} onClick={() => go?.("cash")} title={t("adm.my.cashHint")}>
              <Icon name="wallet" size={12} /> {t(wp.cash_open ? "adm.my.cashOpen" : "adm.my.cashClosed")}
            </button>
          )}
          {d.seller_code && <span className="adm-team-tag code">{d.seller_code}</span>}
          <button type="button" className="btn-xs" onClick={() => q.refresh()} disabled={q.refreshing} aria-label={t("adm.my.refresh")} title={t("adm.my.refresh")}><Icon name="refresh" size={13} /></button>
        </span>}
      />

      {go && (
        <div className="my-actions">
          <button type="button" className="btn-sm primary big" onClick={() => go("pos")}><Icon name="plus" size={15} /> {t("adm.tab.pos")}</button>
          <button type="button" className="btn-sm" onClick={() => go("cash")}><Icon name="wallet" size={14} /> {t("adm.tab.cash")}</button>
          {seller
            ? <button type="button" className="btn-sm" onClick={() => go("pendingbalances")}><Icon name="hand" size={14} /> {t("adm.tab.pendingbalances")}</button>
            : <>
              <button type="button" className="btn-sm" onClick={() => go("possales")}><Icon name="receipt" size={14} /> {t("adm.tab.possales")}</button>
              <button type="button" className="btn-sm" onClick={() => go("salesboard")}><Icon name="sales" size={14} /> {t("adm.tab.salesboard")}</button>
            </>}
        </div>
      )}

      <KpiRow more={false} dim={q.dim} label={t("adm.tab.mysales")} items={PERIODS.map((k) => {
        const p = d[k] || ZERO;
        const span = datesOf(k);
        const hint = t("adm.my.periodSub", { n: p.count, avg: m(p.avg_ticket) });
        const card = dt.card({
          id: k, lite: true, icon: "receipt", title: `${t("adm.tab.mysales")} · ${t(`adm.my.${k}`)}`, figure: m(p.total), hint,
          context: detailContext(t, lang, { store: wp ? `${wp.store.code} · ${wp.store.name}` : "", label: t(`adm.my.${k}`), from: span.from, to: span.to }),
          how: t("adm.d.how.my.sales"), Body: BODY.sellerSales, bodyProps: { from: span.from, to: span.to, storeParam, sellerId: me?.id, raw: Number(p.total) || 0 },
          full: { label: t("adm.d.my.seeList"), run: () => { setPeriod(k); seeSales(); } },
        });
        return { key: k, label: t(`adm.my.${k}`), value: m(p.total), hint, size: k === "today" ? "lg" : "md", tone: seller && k === period ? "accent" : "none", ...card };
      })} />
      {dt.render()}

      {seller ? (
        <>
          <Tabs items={tabItems} value={inner.value} onChange={inner.set} idBase="mysales" ariaLabel={t("adm.tab.mysales")} />
          <TabPanel idBase="mysales" value="summary" current={inner.value}>
      <div className="my-grid">
        {st && (
          <div className="adm-card">
            <h3><Icon name="store" size={16} /> {t("adm.my.storeToday", { code: wp.store.code })}</h3>
            <div className="my-store">
              <div><small className="muted">{t("adm.my.storeTotal")}</small><b>{m(st.total)}</b><span className="muted">{t("adm.my.storeCount", { n: st.count })}</span></div>
              <div><small className="muted">{t("adm.my.mine")}</small><b>{m(st.mine)}</b><span className="muted">{t("adm.my.share", { pct: share })}</span></div>
            </div>
            <div className="my-goal" aria-label={t("adm.my.share", { pct: share })}><i style={{ width: `${share}%` }} /></div>
          </div>
        )}

        <div className="adm-card">
          <h3><Icon name="percent" size={16} /> {t("adm.my.goalTitle")}</h3>
          {d.commission ? <p>{t("adm.my.commission", { pct: d.commission.pct, v: m(d.commission.amount) })}</p> : <p className="muted">{t("adm.my.noCommission")}</p>}
          {d.goal ? (
            <>
              <div className="my-goal"><i style={{ width: `${pct}%` }} /></div>
              <p>{t("adm.my.goal", { done: m(d.goal.done), goal: m(d.goal.amount), left: m(d.goal.left) })}</p>
            </>
          ) : <p className="muted">{t("adm.my.noGoal")}</p>}
          <p className="muted">{t("adm.my.balance", { v: m(d.balance_due ?? 0) })}</p>
        </div>
      </div>

      <div className="my-grid">
        <div className="adm-card">
          <h3><Icon name="receipt" size={16} /> {t("adm.my.recent")}</h3>
          {!(d.recent || []).length ? <div className="adm-nodata">{t("adm.my.noRecent")}</div> : (
            <ul className="my-recent">
              {d.recent.map((r) => (
                <li key={r.id}>
                  <span className="my-recent-main">
                    {openSale ? <button type="button" className="pb-link" onClick={() => openSale(r.id)}><b>{r.number}</b></button> : <b>{r.number}</b>}
                    <small className="muted">{shortDate(r.created_at, lang)}</small>
                  </span>
                  <span className="my-recent-tags">
                    {r.status === "voided" && <span className="adm-chip bad">{t("adm.my.voided")}</span>}
                    {r.status !== "voided" && r.balance > 0 && <span className="adm-chip neutral">{t("adm.my.toCollect", { v: m(r.balance) })}</span>}
                    {r.status !== "voided" && r.delivered && <span className="adm-chip ok">{t("adm.my.delivered")}</span>}
                  </span>
                  <b className="my-recent-total">{m(r.total)}</b>
                </li>
              ))}
            </ul>
          )}
          {(d.recent || []).length > 0 && <button type="button" className="btn-xs" onClick={seeSales}>{t("adm.my.seeAll")} <Icon name="arrowRight" size={12} /></button>}
        </div>

        <div className="adm-card">
          <h3><Icon name="hand" size={16} /> {t("adm.my.ready", { n: (d.ready || []).length })}</h3>
          {!(d.ready || []).length ? <div className="adm-nodata">{t("adm.my.noneReady")}</div> : (
            <ul className="pos-lines">
              {d.ready.map((r) => (
                <li key={r.id}>
                  <Icon name="hand" size={16} />
                  <span><b>{r.number}</b> · {t(`adm.my.stage.${r.stage}`)}{r.balance > 0 ? ` · ${t("adm.my.toCollect", { v: m(r.balance) })}` : ""}</span>
                  {openSale ? <button type="button" className="btn-xs" onClick={() => openSale(r.id)}>{t("adm.my.open")}</button>
                    : go && !seller && <button type="button" className="btn-xs" onClick={() => go("possales")}>{t("adm.my.open")}</button>}
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>

          </TabPanel>
          {/* El período de la lista es el global (barra de filtros del panel); las tarjetas de arriba lo cambian. */}
          <TabPanel idBase="mysales" value="sales" current={inner.value}><MySalesList me={me} range={range} storeParam={storeParam} openSale={openSale} /></TabPanel>
          <TabPanel idBase="mysales" value="pending" current={inner.value}><PendingBalances me={me} openSale={openSale} embedded /></TabPanel>
        </>
      ) : (
        <>
      <div className="my-grid">
        {st && (
          <div className="adm-card">
            <h3><Icon name="store" size={16} /> {t("adm.my.storeToday", { code: wp.store.code })}</h3>
            <div className="my-store">
              <div><small className="muted">{t("adm.my.storeTotal")}</small><b>{m(st.total)}</b><span className="muted">{t("adm.my.storeCount", { n: st.count })}</span></div>
              <div><small className="muted">{t("adm.my.mine")}</small><b>{m(st.mine)}</b><span className="muted">{t("adm.my.share", { pct: share })}</span></div>
            </div>
            <div className="my-goal" aria-label={t("adm.my.share", { pct: share })}><i style={{ width: `${share}%` }} /></div>
          </div>
        )}

        <div className="adm-card">
          <h3><Icon name="percent" size={16} /> {t("adm.my.goalTitle")}</h3>
          {d.commission ? <p>{t("adm.my.commission", { pct: d.commission.pct, v: m(d.commission.amount) })}</p> : <p className="muted">{t("adm.my.noCommission")}</p>}
          {d.goal ? (
            <>
              <div className="my-goal"><i style={{ width: `${pct}%` }} /></div>
              <p>{t("adm.my.goal", { done: m(d.goal.done), goal: m(d.goal.amount), left: m(d.goal.left) })}</p>
            </>
          ) : <p className="muted">{t("adm.my.noGoal")}</p>}
          <p className="muted">{t("adm.my.balance", { v: m(d.balance_due ?? 0) })}</p>
        </div>
      </div>

      <div className="my-grid">
        <div className="adm-card">
          <h3><Icon name="receipt" size={16} /> {t("adm.my.recent")}</h3>
          {!(d.recent || []).length ? <div className="adm-nodata">{t("adm.my.noRecent")}</div> : (
            <ul className="my-recent">
              {d.recent.map((r) => (
                <li key={r.id}>
                  <span className="my-recent-main">
                    {openSale ? <button type="button" className="pb-link" onClick={() => openSale(r.id)}><b>{r.number}</b></button> : <b>{r.number}</b>}
                    <small className="muted">{shortDate(r.created_at, lang)}</small>
                  </span>
                  <span className="my-recent-tags">
                    {r.status === "voided" && <span className="adm-chip bad">{t("adm.my.voided")}</span>}
                    {r.status !== "voided" && r.balance > 0 && <span className="adm-chip neutral">{t("adm.my.toCollect", { v: m(r.balance) })}</span>}
                    {r.status !== "voided" && r.delivered && <span className="adm-chip ok">{t("adm.my.delivered")}</span>}
                  </span>
                  <b className="my-recent-total">{m(r.total)}</b>
                </li>
              ))}
            </ul>
          )}
          {(d.recent || []).length > 0 && <button type="button" className="btn-xs" onClick={seeSales}>{t("adm.my.seeAll")} <Icon name="arrowRight" size={12} /></button>}
        </div>

        <div className="adm-card">
          <h3><Icon name="hand" size={16} /> {t("adm.my.ready", { n: (d.ready || []).length })}</h3>
          {!(d.ready || []).length ? <div className="adm-nodata">{t("adm.my.noneReady")}</div> : (
            <ul className="pos-lines">
              {d.ready.map((r) => (
                <li key={r.id}>
                  <Icon name="hand" size={16} />
                  <span><b>{r.number}</b> · {t(`adm.my.stage.${r.stage}`)}{r.balance > 0 ? ` · ${t("adm.my.toCollect", { v: m(r.balance) })}` : ""}</span>
                  {openSale ? <button type="button" className="btn-xs" onClick={() => openSale(r.id)}>{t("adm.my.open")}</button>
                    : go && !seller && <button type="button" className="btn-xs" onClick={() => go("possales")}>{t("adm.my.open")}</button>}
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>

        </>
      )}
    </div>
  );
}
