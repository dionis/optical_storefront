// ─────────────────────────────────────────────────────────────────────────────
// detail/bodies/ExecBodies.jsx — los cuerpos de las ventanas de detalle de cada tarjeta del Ejecutivo (F12).
//
// Qué es: lo que se ve DENTRO de la ventana (ui/DetailModal) de cada cifra. Cada cuerpo recibe `ex`, el contexto que arma
// ExecutiveHub (tienda, período, lecturas ya hechas, permisos) y pinta: desglose que suma la cifra → evolución → documentos.
// Reutiliza lo que ya existía (StoreOrdersTable con su fila de totales y su ficha de venta, CostBreakdownBody, Waterfall,
// ReconcileSummary): aquí solo se ordena y se COMPRUEBA.
//
// REGLA DE EXACTITUD (CONTABILIDAD.md): cada desglose se compara con la cifra de la tarjeta al centavo (`exactly`). Si no cuadra
// —o la lista quedó truncada— NO se pinta una tabla aproximada: se deja la cifra, «Cómo se calcula» y el botón a la pantalla
// completa (DetailNoExact). Todo se pide al abrir la ventana: el Ejecutivo cerrado no lee nada de esto.
// ─────────────────────────────────────────────────────────────────────────────
// ── Mapa del módulo (F13 · 6-dic-2026) ──
// Usa: CostBreakdown.jsx, Reconcile.jsx, StoreOrders.jsx, ui/index.js, ui/dates.js, i18n/LanguageContext.jsx
// Lee: (nada propio) las lecturas del Ejecutivo; la lista de un día de «Ahora mismo» usa GET /admin/sales-analytics/sales
// Lo usan: detail/registry.jsx (carga perezosa)
import { useMemo } from "react";
import { useLang } from "../../../i18n/LanguageContext.jsx";
import { CostBreakdownBody } from "../../CostBreakdown.jsx";
import { ReconcileSummary } from "../../Reconcile.jsx";
import { StoreOrdersTable, salesTotals, useStoreSales } from "../../StoreOrders.jsx";
import { DetailBlock, DetailNoExact, DetailTable, Money, Skeleton, Waterfall, exactly, fmtDay, isYmd, selfCheck, tPlural } from "../../ui/index.js";
import { FormulaBody } from "./ScreenBodies.jsx";

const int = (n, lang) => (Number(n) || 0).toLocaleString(lang === "en" ? "en-US" : "es-US");
const live = (r) => r.status !== "voided";

/** Un tramo de la serie del período: «2 dic» / «2026-W49» / «2026-12». */
function bucketText(b, lang) {
  return isYmd(b) ? fmtDay(b, { lang, style: "dayMonth" }) : String(b);
}

/** Evolución: una fila por tramo (día, semana…) con ventas y número de ventas; su total ES la cifra de Ventas. */
function SeriesBlock({ ex }) {
  const { t, lang } = useLang();
  const series = ex.ins?.series;
  if (!series) return <Skeleton kind="row" rows={4} />;
  const chk = exactly(series.map((p) => p.sales), ex.tot.sales);
  if (!chk.ok) return <DetailNoExact onFull={() => ex.goFull("salesboard")} />;
  const count = series.reduce((a, p) => a + (Number(p.count) || 0), 0);
  return (
    <DetailBlock title={t("adm.d.byBucket")}>
      <div className="adm-table-wrap">
        <table className="adm-table dense responsive" data-testid="dm-series">
          <thead><tr><th>{t("adm.d.col.bucket")}</th><th className="r">{t("adm.ex.kpi.sales")}</th><th className="r">{t("adm.ex.kpi.count")}</th></tr></thead>
          <tbody>
            {series.map((p) => (
              <tr key={p.bucket}>
                <td data-label={t("adm.d.col.bucket")}>{bucketText(p.bucket, lang)}</td>
                <td data-label={t("adm.ex.kpi.sales")} className="r num"><Money v={p.sales} /></td>
                <td data-label={t("adm.ex.kpi.count")} className="r num">{int(p.count, lang)}</td>
              </tr>
            ))}
          </tbody>
          <tfoot><tr data-testid="dm-total"><td>{t("adm.ex.so.total")}</td><td className="r num"><Money v={chk.sum} /></td><td className="r num">{int(count, lang)}</td></tr></tfoot>
        </table>
      </div>
    </DetailBlock>
  );
}

/**
 * Los documentos que componen la cifra: la tabla de ventas de siempre (fila de totales y ficha de la venta encima).
 * `field` es la columna de `salesTotals` que debe valer lo mismo que la cifra (`figure`); sin `figure`, solo lista.
 */
function DocsBlock({ ex, title, rows, field, figure, data }) {
  const { t } = useLang();
  const d = data || ex.sales;
  const list = rows || d.rows;
  const tot = useMemo(() => salesTotals(list), [list]);
  if ((d.state === "loading" || d.state === "idle") && !list.length) return <DetailBlock title={title}><Skeleton kind="row" rows={5} /></DetailBlock>;
  if (field && figure != null && (d.truncated || !exactly([tot[field]], figure).ok)) return <DetailBlock title={title}><DetailNoExact onFull={ex.fullOpen} /></DetailBlock>;
  // Cifra en cero (p. ej. «Por cobrar $0.00»): el estado vacío estándar con su fila Total, nunca una tabla sin total.
  if (field && figure != null && d.state === "ok" && !list.length) {
    const isMoney = ["total", "paid", "balance"].includes(field);
    const label = t({ total: "adm.ex.kpi.sales", paid: "adm.ex.kpi.paid", balance: "adm.ex.kpi.balance", count: "adm.ex.kpi.count", units: "adm.ex.kpi.units" }[field]);
    const cols = [{ key: "s", label: t("adm.d.col.sale") }, { key: "v", label, align: "r" }];
    return <DetailBlock title={title}><DetailTable cols={cols} rows={[]} emptyTitle={t("adm.ex.so.empty")} total={{ value: isMoney ? <Money v={0} /> : "0" }} /></DetailBlock>;
  }
  // F15: en N.º de ventas y Unidades la cifra es un CONTEO: su fila «Total · N …» va a la vista (ya se comprobó arriba que la tabla suma la cifra).
  const countLine = (field === "count" || field === "units") && figure != null && list.length && d.state === "ok"
    ? <p className="ux-dtotline" data-testid="dm-total">{t("adm.ex.so.total")} · <b>{tPlural(t, field === "count" ? "adm.d.unit.sales" : "adm.d.unit.units", Number(figure))}</b></p> : null;
  return (
    <DetailBlock title={title}>
      {countLine}
      <StoreOrdersTable data={d} rows={rows ? list : undefined} storeLabel={ex.sf.isAll ? ex.storeLabel : null} me={ex.me} byOrder={ex.stages.byOrder} compact onChanged={ex.refresh} />
      {!list.length && d.state === "ok" ? <p className="muted">{t("adm.ex.so.empty")}</p> : null}
    </DetailBlock>
  );
}

/** Ventas: por tramo del período y la lista de ventas (total = Ventas). */
export function SalesBody({ ex }) {
  const { t } = useLang();
  return (<><SeriesBlock ex={ex} /><DocsBlock ex={ex} title={t("adm.d.docs")} field="total" figure={ex.tot.sales} /></>);
}

/** N.º de ventas y unidades: la lista; su fila de totales es la cifra. */
export function CountBody({ ex }) {
  const { t } = useLang();
  return <DocsBlock ex={ex} title={t("adm.d.docs")} field="count" figure={ex.tot.count} />;
}
export function UnitsBody({ ex }) {
  const { t } = useLang();
  return <DocsBlock ex={ex} title={t("adm.d.docs")} field="units" figure={ex.tot.units} />;
}

/** Ticket medio = ventas ÷ N.º de ventas: el cálculo con sus dos cifras y la lista que las compone. */
export function TicketBody({ ex }) {
  const { t, lang } = useLang();
  const count = Number(ex.tot.count) || 0;
  const ok = count > 0 && Math.abs(Number(ex.tot.sales) / count - Number(ex.tot.avg_ticket)) < 0.005;
  return (
    <>
      <FormulaBody ex={ex} title={t("adm.d.calc")} ok={ok} lines={[{ id: "s", label: t("adm.ex.kpi.sales"), value: <Money v={ex.tot.sales} /> }, { id: "n", op: "÷", label: t("adm.ex.kpi.count"), value: <span className="ux-num">{int(count, lang)}</span> }]} result={{ label: t("adm.ex.kpi.ticket"), value: <Money v={ex.tot.avg_ticket} /> }} />
      <DocsBlock ex={ex} title={t("adm.d.docs")} field="total" figure={ex.tot.sales} />
    </>
  );
}

/** Cobrado: la lista; su columna «Cobrado» suma la tarjeta. */
export function PaidBody({ ex }) {
  const { t } = useLang();
  return <DocsBlock ex={ex} title={t("adm.d.docs")} field="paid" figure={ex.sales.totals.paid} />;
}

/** Por cobrar: las ventas del período con saldo (su columna «Saldo» suma la tarjeta). */
export function BalanceBody({ ex }) {
  const { t } = useLang();
  const rows = useMemo(() => ex.sales.rows.filter((r) => live(r) && Number(r.balance) > 0), [ex.sales.rows]);
  return <DocsBlock ex={ex} title={t("adm.d.owing")} rows={rows} field="balance" figure={ex.sales.totals.balance} />;
}

/** Costo real: el desglose de costos de siempre (CostBreakdownBody, estricto) y las ventas con algún costo sin definir. */
export function CostBody({ ex }) {
  const { t } = useLang();
  const rows = useMemo(() => ex.sales.rows.filter((r) => live(r) && r.missing_cost), [ex.sales.rows]);
  return (
    <>
      <CostBreakdownBody from={ex.from} to={ex.to} store={ex.sf.isAll ? "" : ex.storeId} expected={ex.realCost} strict />
      {ex.missing ? <DocsBlock ex={ex} title={t("adm.d.noCost")} rows={rows} /> : null}
    </>
  );
}

/**
 * Ingreso neto, Ganancia bruta, Margen y Margen de contribución: la cascada del servidor con la línea de la tarjeta resaltada.
 * `hl`: línea de la cascada que ES la cifra; `ratio`: el margen se comprueba como ganancia ÷ ingreso neto.
 */
export function CascadeBody({ ex, hl, ratio = false }) {
  const { t } = useLang();
  const w = ex.wf;
  const columns = useMemo(() => [{ key: "w", label: ex.scopeText, w }], [ex.scopeText, w]);
  const decorate = useMemo(() => (rows) => rows.map((r) => (r.key === hl ? { ...r, kind: "key" } : r)), [hl]);
  if (!w) return <DetailNoExact onFull={ex.fullOpen} />;
  const net = Number(w.net) || 0;
  const okRatio = !ratio || (net > 0 && w.gross_profit_pct != null && Math.abs(((Number(w.gross_profit) || 0) / net) * 100 - Number(w.gross_profit_pct)) < 0.05);
  if (selfCheck(w).length || !okRatio) return <DetailNoExact onFull={ex.fullOpen} />;
  return (
    <DetailBlock title={t("adm.d.cascade")}>
      <Waterfall columns={columns} decorate={decorate} testid="dm-waterfall" />
    </DetailBlock>
  );
}

/** Efectivo en caja: cobros por método, entradas y salidas; cobros + entradas − salidas = la cifra. */
export function CashNetBody({ ex }) {
  const { t } = useLang();
  const c = ex.cashTot;
  if (!c) return <Skeleton kind="row" rows={4} />;
  const chk = exactly([c.cash_payments_cents / 100, c.movements_in_cents / 100, -c.movements_out_cents / 100], c.cash_net_cents / 100);
  if (!chk.ok) return <DetailNoExact onFull={() => ex.goFull("cash")} />;
  return (
    <DetailBlock title={t("adm.d.cashParts")}>
      <div className="adm-table-wrap">
        <table className="adm-table dense" data-testid="dm-cash">
          <tbody>
            <tr><td>{t("adm.d.cash.payments")}</td><td className="r num"><Money v={c.cash_payments_cents / 100} /></td></tr>
            <tr><td>{t("adm.ex.pill.in")}</td><td className="r num"><Money v={c.movements_in_cents / 100} sign /></td></tr>
            <tr><td>{t("adm.ex.pill.out")}</td><td className="r num"><Money v={-c.movements_out_cents / 100} /></td></tr>
          </tbody>
          <tfoot><tr data-testid="dm-total"><td>{t("adm.ex.so.total")}</td><td className="r num"><Money v={chk.sum} /></td></tr></tfoot>
        </table>
      </div>
    </DetailBlock>
  );
}

/** «Ahora mismo» de ventas de un día (ayer, hoy): las ventas de ESE día; su total es la cifra de la casilla. */
export function NowDayBody({ ex, day }) {
  const { t } = useLang();
  const data = useStoreSales({ from: day, to: day, storeId: ex.storeId });
  const cell = ex.nowData?.periods?.[day === ex.today ? "today" : "yesterday"];
  return <DocsBlock ex={ex} data={data} title={t("adm.d.nowDay")} field="total" figure={cell ? (Number(cell.sales_cents) || 0) / 100 : null} />;
}

/** Cuadre: el veredicto y «cifra por cifra» de la pestaña Cuadre. */
export function RecBody({ ex }) {
  return <ReconcileSummary me={ex.me} />;
}
