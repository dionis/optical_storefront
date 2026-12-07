// ─────────────────────────────────────────────────────────────────────────────
// detail/bodies/SectionBodies.jsx — los cuerpos de las seis «tarjetas de sección» del Ejecutivo (F12).
//
// Qué es: lo que antes pintaba el cuerpo de cada acordeón, SIN cambiarlo, ahora dentro de la ventana de detalle
// (ui/DetailModal). Mismos componentes y mismas peticiones; la diferencia es que se piden AL ABRIR la ventana y no al
// cargar la página (el cuerpo solo existe mientras la ventana está abierta).
//   · StagesBody   → StoreOrders.OrdersStagesView (pedidos y etapas)
//   · CashBody     → cobros por método de pago y movimientos de efectivo (movido tal cual desde ExecutiveHub)
//   · SellersBody  → ventas por vendedor con su fila de totales (movido tal cual desde ExecutiveHub)
//   · CostsBody    → ExecutiveCosts (costos y margen)
//   · TrendsBody   → Executive.Trends (+ el enlace al Estado de resultados)
//   · CatalogBody  → Executive.CatalogMini
// Todos reciben `ex`: el contexto que arma ExecutiveHub (tienda, período, cifras ya leídas, permisos, `go`…).
// ─────────────────────────────────────────────────────────────────────────────
// ── Mapa del módulo (F12 · 6-dic-2026) ──
// Usa: Executive.jsx, ExecutiveCosts.jsx, HelpTip.jsx, StoreOrders.jsx, icons.jsx, ui/index.js, i18n/LanguageContext.jsx
// Estilos: exec.css
// Lo usan: detail/registry.jsx (carga perezosa)
import { useLang } from "../../../i18n/LanguageContext.jsx";
import Icon from "../../icons.jsx";
import HelpTip from "../../HelpTip.jsx";
import Trends, { CatalogMini } from "../../Executive.jsx";
import ExecutiveCosts from "../../ExecutiveCosts.jsx";
import { SellerChannels } from "../../SellerPanel.jsx";
import { OrdersStagesView } from "../../StoreOrders.jsx";
import { EmptyState, Money, Pct, Skeleton, tPlural } from "../../ui/index.js";

const int = (n, lang) => (Number(n) || 0).toLocaleString(lang === "en" ? "en-US" : "es-US");
const cents = (c) => (Number(c) || 0) / 100;

/** Pedidos y etapas: la lista de ventas del período con su etapa (la misma que ve «Pedidos de tienda»). */
export function StagesBody({ ex }) {
  return <OrdersStagesView data={ex.sales} stages={ex.stages} storeLabel={ex.sf.isAll ? ex.storeLabel : null} params={ex.listParams} me={ex.me} compact onChanged={ex.refresh} />;
}

/** Cobros por método de pago y movimientos de efectivo del período. */
export function CashBody({ ex }) {
  const { t, lang } = useLang();
  const { cash, cashTot, methodLabel, when } = ex;
  if (!cash || !cashTot) return <EmptyState compact icon="wallet" title={t("adm.ex.cash.noPayments")} />;
  return (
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
        <CashMovements ex={ex} limit={8} />
        <button type="button" className="ex-link" onClick={() => ex.goFull("cash")}>{t("adm.ex.cash.openCash")} <Icon name="arrowRight" size={13} /></button>
      </div>
    </div>
  );
}

/** Movimientos de efectivo (entradas y salidas) del período; `limit` recorta la lista y dice cuántos más hay. */
export function CashMovements({ ex, limit = 0 }) {
  const { t } = useLang();
  const { cash, when } = ex;
  const list = cash?.movements || [];
  if (!list.length) return <EmptyState compact icon="wallet" title={t("adm.ex.cash.noMovements")} />;
  const shown = limit ? list.slice(0, limit) : list;
  return (
    <div className="adm-table-wrap">
      <table className="adm-table dense responsive">
        <thead><tr><th>{t("adm.ex.cash.when")}</th><th>{t("adm.ex.cash.kind")}</th><th>{t("adm.ex.cash.reason")}</th><th>{t("adm.ex.cash.who")}</th><th className="r">{t("adm.ex.cash.amount")}</th></tr></thead>
        <tbody>
          {shown.map((x) => (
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
      {limit > 0 && list.length > limit && <small className="muted">{t("adm.ex.cash.more", { n: list.length - limit })}</small>}
    </div>
  );
}

/** Ventas por vendedor (insights por vendedor) con su fila de totales; pulsar una fila abre el panel del vendedor. */
export function SellersBody({ ex }) {
  const { t, lang } = useLang();
  const { sellerRows, sellerTot, showProfit, showCommission, openSeller, loading } = ex;
  if (loading) return <Skeleton kind="row" rows={4} />;
  if (!sellerRows.rows.length) return <EmptyState compact icon="sellers" title={t("adm.ex.sellers.empty")} />;
  return (
    <>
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
      {sellerRows.zero > 0 && <p className="sp-zero">{tPlural(t, "adm.sp.zero", sellerRows.zero)}</p>}
    </>
  );
}

/** Costos y margen: reparto del ingreso, costo por día y por marca (ExecutiveCosts, tal cual). */
export function CostsBody({ ex }) {
  return <ExecutiveCosts range={ex.dates} store={ex.sf.isAll ? "" : ex.storeId} go={ex.go} me={ex.me} scopeText={ex.scopeText} onSeller={ex.openSeller} channels={(sel) => <SellerChannels by_source={sel.by_source} compact />} />;
}

/** Tendencias: ventas y pedidos por día, por marca y por vendedor (Executive.Trends, tal cual). */
export function TrendsBody({ ex }) {
  const { t } = useLang();
  return (
    <>
      {ex.showProfit && <button type="button" className="ex-link" onClick={() => ex.goFull("products", { sub: "rules-statement" })}><Icon name="receipt" size={13} /> {t("adm.fin.st.open")} <Icon name="arrowRight" size={13} /></button>}
      <Trends rows={ex.sales.rows} range={ex.dates} web={ex.sf.isAll || ex.sf.isWeb} sellers={ex.sellerRows.rows} zero={ex.sellerRows.zero} onSeller={ex.openSeller} go={ex.go} showCommission={ex.showCommission} loading={ex.sales.state === "loading"} />
    </>
  );
}

/** Catálogo: monturas activas, estuches, marcas y descatalogadas (CatalogMini, tal cual). */
export function CatalogBody({ ex }) {
  return <div className="ex-catalog"><CatalogMini go={ex.go} bare /></div>;
}
