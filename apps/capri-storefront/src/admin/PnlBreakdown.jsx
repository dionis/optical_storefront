// Dónde se usa: «Resultado por tienda» (StoreCosts.jsx) — clic en una tarjeta (Ingreso neto, Ganancia bruta, Margen de
// contribución, Resultado, Punto de equilibrio), en una celda de la tabla de la cascada o en «Ver el desglose de…» abre
// este panel con el DESGLOSE EXACTO de esa cifra: de qué está hecha y de dónde sale cada parte (dueño, 17-nov-2026:
// «en cada card debe aparecer cuando se dé clic el desglose económico financiero exacto de esos datos, de dónde sale eso»).
//
// F5 · P1 (6-dic-2026): el desglose habla la CASCADA. Las cifras vienen de GET /admin/store-costs/breakdown
// (lib/pnl-breakdown.ts), que desde este lote entrega `waterfall`: el MISMO objeto que la tabla de la pantalla
// (GET /admin/store-costs/pnl) y que el Estado mensual, calculado con la misma función. Por eso cada pestaña termina
// en la misma cifra que la celda que la abrió, al centavo (prueba: tests/pnl-breakdown.test.ts en el servidor y
// pnlBreakdownModel.test.mjs aquí). Aquí no se calcula nada contable: se ordenan las partes con los nombres canónicos
// `adm.wf.*` y, si un detalle (cobros por método, comisión por vendedor, costo por tipo) no suma su línea de la
// cascada, la diferencia sale como una fila de «ajuste» con su explicación en lugar de esconderse.
// Seis pestañas: Ingreso neto · Ganancia bruta · Costos · Margen de contribución · Resultado · Punto de equilibrio.
// F13b (6-dic-2026): el panel es la ventana de detalle ESTÁNDAR del panel (ui/DetailModal: cifra grande + «tienda · mes (hora de
// Texas)» + «Cómo se calcula» + cuerpo con desplazamiento propio + pie fijo), no un Drawer propio: las tarjetas de Resultado por tienda se
// abren igual que las del Ejecutivo. La cifra de la cabecera sale del mismo desglose (`waterfall`) y la fila que la cierra lleva
// `data-testid="dm-total"` (Total = cifra). El «Cómo se calcula» es el texto introductorio de cada pestaña.
// Foco atrapado, Esc y foco devuelto: los da la ventana estándar.
// ── Mapa del módulo (FD · 6-dic-2026) ──
// Lee: GET /admin/store-costs/breakdown (rutas detectadas en el código; las de lectura pasan por
//      useAdminQuery/adminCache)
// Usa: adminApi.js, adminOrders.js, icons.jsx, pnlBreakdownModel.js, posApi.js, ui/index.js, i18n/LanguageContext.jsx
// Estilos: pnl-breakdown.css
// Lo usan: StoreCosts.jsx
import { useEffect, useState } from "react";
import { useLang } from "../i18n/LanguageContext.jsx";
import { adminFetch } from "./adminApi.js";
import { money } from "./adminOrders.js";
import { methodName } from "./posApi.js";
import Icon from "./icons.jsx";
import { DetailModal, ErrorState, Money, Skeleton, Waterfall, detailContext } from "./ui/index.js";
import { BREAKDOWN_TABS, cents, costLines, partsGap } from "./pnlBreakdownModel.js";
import "./pnl-breakdown.css";

export { BREAKDOWN_TABS };
/** Último día del mes «YYYY-MM». */
const monthEnd = (ym) => { const [y, mo] = String(ym).split("-").map(Number); return `${ym}-${String(new Date(Date.UTC(y, mo, 0)).getUTCDate()).padStart(2, "0")}`; };
const FREQ_FACTOR = { daily: "365 ÷ 12", weekly: "52 ÷ 12", biweekly: "26 ÷ 12", monthly: null, quarterly: "1 ÷ 3", annual: "1 ÷ 12" };

/** Una fila de la cuenta: concepto, de dónde sale, importe y signo. */
function Line({ label, source, value, sign = "", strong = false, neg = false, sub = false, total = false, m }) {
  return (
    <tr className={`${strong ? "strong" : ""} ${sub ? "sub" : ""}`} data-testid={total ? "dm-total" : undefined}>
      <th scope="row"><span>{label}</span>{source && <small>{source}</small>}</th>
      <td className={`num ${neg ? "neg" : ""}`}>{value === null || value === undefined ? "—" : `${sign}${m(value)}`}</td>
    </tr>
  );
}

/**
 * @param {object} props
 * @param {string} props.month «YYYY-MM».
 * @param {string|null} props.storeId Tienda del desglose (null = todas las que se ven).
 * @param {string} props.scopeLabel «Todas las tiendas» o «Op1 · Fry Family Clinic».
 * @param {string} [props.tab] Pestaña con la que abre.
 * @param {Array} [props.paymentMethods] Para nombrar los métodos de pago.
 * @param {() => void} props.onClose
 * @param {(() => void)|null} [props.onGoSales] «Ver las ventas».
 */
export default function PnlBreakdown({ month, storeId, scopeLabel, tab: initialTab = "sales", paymentMethods = [], onClose, onGoSales }) {
  const { t, lang } = useLang();
  const [tab, setTab] = useState(BREAKDOWN_TABS.includes(initialTab) ? initialTab : "sales");
  const [state, setState] = useState({ s: "loading" });
  const [tick, setTick] = useState(0);
  const m = (v) => money(Number(v) || 0, "usd", lang);
  // Igual que las tarjetas: «19.8 %».
  const pct = (v) => (v === null || v === undefined ? "—" : `${Math.round(Number(v) * 10) / 10} %`);

  useEffect(() => setTab(BREAKDOWN_TABS.includes(initialTab) ? initialTab : "sales"), [initialTab]);
  // Una lectura por abrir (sin caché: es el desglose del mes tal como está AHORA) y solo pinta la última.
  useEffect(() => {
    let on = true;
    setState({ s: "loading" });
    adminFetch(`/admin/store-costs/breakdown?month=${encodeURIComponent(month)}${storeId ? `&store=${encodeURIComponent(storeId)}` : ""}`)
      .then((b) => on && setState({ s: "ok", b }))
      .catch((e) => on && setState({ s: "error", e }));
    return () => { on = false; };
  }, [month, storeId, tick]);

  const b = state.b;
  const w = b?.waterfall;
  const T = b?.totals;
  const methodLabel = (code) => methodName(paymentMethods.find((x) => x.code === code) || { code, builtin: true }, t, lang);

  /** Cómo cargó este mes una partida: «$1,200 al mes», «$50 × 52 ÷ 12», «$3 × 41 ventas», «38 % de $600 (por ventas)». */
  const howOf = (it) => {
    const parts = [];
    if (it.per_sale) parts.push(t("adm.brk.how.perSale", { amount: m(it.amount), n: it.sales_count ?? 0 }));
    else if (it.frequency === "one_time") parts.push(it.amortize_months > 1 ? t("adm.brk.how.amortized", { amount: m(it.amount), n: it.amortize_months }) : t("adm.brk.how.once", { amount: m(it.amount) }));
    else if (FREQ_FACTOR[it.frequency]) parts.push(t("adm.brk.how.freq", { amount: m(it.amount), freq: t(`adm.costs2.freq.${it.frequency}`), factor: FREQ_FACTOR[it.frequency], monthly: m(it.month_total) }));
    else parts.push(t("adm.brk.how.monthly", { amount: m(it.amount) }));
    if (it.share_pct !== null && it.share_pct < 100) parts.push(t(it.allocation_method === "percent" ? "adm.brk.how.sharePct" : "adm.brk.how.shareSales", { pct: pct(it.share_pct), total: m(it.month_total) }));
    return parts.join(" · ");
  };
  const itemName = (it) => it.description || (it.category ? t(`adm.costs2.cat.${it.category}`) : t("adm.brk.unnamed"));
  const itemsOf = (bucket) => (b?.items || []).filter((i) => i.bucket === bucket);
  const itemRows = (bucket) => itemsOf(bucket).map((it) => (
    <Line key={it.id} sub m={m} label={`${itemName(it)}${it.owner_store ? ` · ${it.owner_store}` : ""}`} source={howOf(it)} value={it.charged} />
  ));
  /** Fila de «ajuste» solo cuando el detalle no suma su línea (centavos ≠ 0): nunca se esconde una diferencia. */
  const adjustRow = (key, value, source) => (cents(value) !== 0 ? <Line m={m} sub label={t(key)} source={source} value={value} /> : null);

  const storesTable = (valueOf, headKey) => (!storeId && b.stores.length > 1 ? (
    <table className="brk-table brk-stores">
      <thead><tr><th>{t("adm.pos.store")}</th><th className="num">{t(headKey)}</th></tr></thead>
      <tbody>{b.stores.map((x) => <tr key={x.id}><th scope="row">{x.code} · {x.name}</th><td className={`num ${Number(valueOf(x)) < 0 ? "neg" : ""}`}>{m(valueOf(x))}</td></tr>)}</tbody>
    </table>
  ) : null);

  const content = () => {
    if (state.s === "loading") return <Skeleton kind="row" rows={5} />;
    if (state.s === "error") return <ErrorState error={state.e} onRetry={() => setTick((n) => n + 1)} title={t("adm.brk.loadFailed")} compact />;
    const s = b.sales;
    const net = w.net;
    // ── Ingreso neto: venta bruta − impuesto (la entrega cobrada en la web ya va dentro de la bruta) ──
    if (tab === "sales") return (
      <>
        <table className="brk-table">
          <tbody>
            <Line m={m} label={t("adm.wf.gross")} source={t("adm.brk.sales.grossSrc", { n: s.count })} value={w.gross} />
            <Line m={m} label={t("adm.wf.tax")} source={t("adm.brk.sales.taxSrc")} value={w.tax} sign="− " />
            <Line m={m} strong total label={t("adm.wf.net")} value={net} sign="= " />
            {s.web_net > 0 && <Line m={m} sub label={t("adm.brk.sales.pos")} value={s.pos_net} />}
            {s.web_net > 0 && <Line m={m} sub label={t("adm.brk.sales.web")} value={s.web_net} />}
            {s.shipping_income > 0 && <Line m={m} sub label={t("adm.brk.sales.shipping")} source={t("adm.brk.sales.shippingSrc")} value={s.shipping_income} sign="+ " />}
            <Line m={m} sub label={t("adm.brk.sales.taxable")} source={t("adm.brk.sales.taxableSrc")} value={s.taxable_net} />
            <Line m={m} sub label={t("adm.brk.sales.exempt")} source={t("adm.brk.sales.exemptSrc")} value={s.exempt_net} />
          </tbody>
        </table>
        <div className="brk-facts">
          <span><b>{s.count}</b> {t("adm.brk.sales.count")}</span>
          <span><b>{s.avg_ticket === null ? "—" : m(s.avg_ticket)}</b> {t("adm.brk.sales.avg")}</span>
        </div>
        {storesTable((x) => x.waterfall.net, "adm.wf.net")}
        <p className="brk-src"><Icon name="info" size={12} /> {t("adm.brk.sales.where")}</p>
      </>
    );
    // ── Ganancia bruta: ingreso neto − costo de lo vendido (con sus partes) ──
    if (tab === "gross") return (
      <>
        <table className="brk-table">
          <tbody>
            <Line m={m} label={t("adm.wf.net")} value={net} />
            <Line m={m} label={t("adm.wf.cogs")} source={t("adm.brk.costs.cogsSrc")} value={w.cogs} sign="− " />
            <Line m={m} sub label={t("adm.brk.costs.frames")} value={b.cogs.frames} />
            <Line m={m} sub label={t("adm.brk.costs.lenses")} value={b.cogs.lenses} />
            <Line m={m} sub label={t("adm.brk.costs.treatments")} value={b.cogs.treatments} />
            <Line m={m} sub label={t("adm.brk.costs.perOrder")} source={t("adm.brk.costs.perOrderSrc")} value={b.cogs.per_order} />
            {b.cogs.per_sale > 0 && <Line m={m} sub label={t("adm.brk.costs.perSale")} source={t("adm.brk.costs.perSaleSrc")} value={b.cogs.per_sale} />}
            {adjustRow("adm.brk.cogs.adjust", b.cogs.adjust, t("adm.brk.cogs.adjustSrc"))}
            <Line m={m} strong total label={t("adm.wf.grossProfit")} source={w.gross_profit_pct == null ? null : t("adm.brk.gross.pct", { pct: pct(w.gross_profit_pct) })} value={w.gross_profit} sign="= " neg={w.gross_profit < 0} />
          </tbody>
        </table>
        {storesTable((x) => x.waterfall.gross_profit, "adm.wf.grossProfit")}
        <p className="brk-src"><Icon name="info" size={12} /> {t("adm.brk.gross.where")}</p>
      </>
    );
    // ── Costos: todo lo que se descuenta, línea por línea, y el total = ingreso neto − resultado ──
    if (tab === "costs") {
      const c = costLines(b);
      const v = w.variable;
      return (
        <>
          <table className="brk-table">
            <tbody>
              <Line m={m} strong label={t("adm.wf.cogs")} source={t("adm.brk.costs.cogsSrc")} value={w.cogs} />
              <Line m={m} sub label={t("adm.brk.costs.frames")} value={b.cogs.frames} />
              <Line m={m} sub label={t("adm.brk.costs.lenses")} value={b.cogs.lenses} />
              <Line m={m} sub label={t("adm.brk.costs.treatments")} value={b.cogs.treatments} />
              <Line m={m} sub label={t("adm.brk.costs.perOrder")} source={t("adm.brk.costs.perOrderSrc")} value={b.cogs.per_order} />
              {b.cogs.per_sale > 0 && <Line m={m} sub label={t("adm.brk.costs.perSale")} source={t("adm.brk.costs.perSaleSrc")} value={b.cogs.per_sale} />}
              {adjustRow("adm.brk.cogs.adjust", b.cogs.adjust, t("adm.brk.cogs.adjustSrc"))}

              <Line m={m} strong label={t("adm.wf.sellerCommission")} source={t("adm.brk.costs.commSrc")} value={v.seller_commission} />
              {b.commissions.sellers.map((x, i) => <Line key={i} m={m} sub label={x.seller_code || t("adm.brk.noSeller")} source={t("adm.brk.costs.commHow", { net: m(x.net_sales), pct: x.pct ?? 0 })} value={x.commission} />)}
              {adjustRow("adm.brk.comm.adjust", b.commissions.adjust, t("adm.brk.comm.adjustSrc"))}

              <Line m={m} strong label={t("adm.wf.paymentFee")} source={t("adm.brk.costs.feesSrc")} value={v.payment_fee} />
              {b.fees.by_method.map((f) => <Line key={f.method_code} m={m} sub label={methodLabel(f.method_code)} source={t("adm.brk.costs.feeCount", { n: f.count })} value={f.amount} />)}
              {b.fees.web > 0 && <Line m={m} sub label={t("adm.brk.costs.webFee")} value={b.fees.web} />}
              {adjustRow("adm.brk.fees.adjust", b.fees.adjust, t("adm.brk.fees.adjustSrc"))}

              {v.percent_rules.map((r) => <Line key={r.key} m={m} strong label={r.label || r.key} source={t("adm.brk.rules.src")} value={r.amount} />)}

              <Line m={m} strong label={t("adm.wf.manual")} source={t("adm.brk.costs.varSrc")} value={v.manual} />
              {itemRows("variable")}

              <Line m={m} strong label={t("adm.wf.fixed")} source={t("adm.brk.costs.fixedSrc")} value={w.fixed} />
              {itemRows("fixed")}
              {itemRows("shared")}
            </tbody>
            <tfoot><tr data-testid="dm-total"><th scope="row">{t("adm.scr.sc.costs")}</th><td className="num">{m(c.total / 100)}</td></tr></tfoot>
          </table>
          <p className="brk-src"><Icon name="info" size={12} /> {t("adm.brk.costs.where")}</p>
        </>
      );
    }
    // ── Margen de contribución: lo que queda de cada dólar después de lo que depende de vender ──
    if (tab === "margin") return (
      <>
        <div className="brk-formula">
          <span><small>{t("adm.wf.contribution")}</small><b>{m(w.contribution)}</b></span>
          <i aria-hidden="true">÷</i>
          <span><small>{t("adm.wf.net")}</small><b>{m(net)}</b></span>
          <i aria-hidden="true">=</i>
          <span className="res"><small>{t("adm.costs2.row.margin")}</small><b>{pct(w.contribution_pct)}</b></span>
        </div>
        <table className="brk-table">
          <tbody>
            <Line m={m} label={t("adm.wf.net")} value={net} />
            <Line m={m} label={t("adm.wf.cogs")} value={w.cogs} sign="− " />
            <Line m={m} strong label={t("adm.wf.grossProfit")} value={w.gross_profit} sign="= " />
            <Line m={m} label={t("adm.wf.sellerCommission")} value={w.variable.seller_commission} sign="− " />
            <Line m={m} label={t("adm.wf.paymentFee")} value={w.variable.payment_fee} sign="− " />
            {w.variable.percent_rules.map((r) => <Line key={r.key} m={m} label={r.label || r.key} value={r.amount} sign="− " />)}
            {cents(w.variable.manual) !== 0 && <Line m={m} label={t("adm.wf.manual")} value={w.variable.manual} sign="− " />}
            <Line m={m} strong total label={t("adm.wf.contribution")} source={t("adm.brk.result.contribSrc")} value={w.contribution} sign="= " neg={w.contribution < 0} />
          </tbody>
        </table>
        {w.contribution_pct !== null && <p className="brk-verdict">{t("adm.brk.margin.per100", { v: m(w.contribution_pct) })}</p>}
        {storesTable((x) => x.waterfall.contribution, "adm.wf.contribution")}
        <p className="brk-src"><Icon name="info" size={12} /> {t("adm.brk.margin.where")}</p>
      </>
    );
    // ── Resultado: la cascada completa (la misma tabla de la pantalla), con una columna ──
    if (tab === "result") {
      const res = Number(w.result) || 0;
      return (
        <>
          <Waterfall columns={[{ key: "b", label: scopeLabel, w, strong: true }]} caption={t("adm.f4.sc.cascade", { month })} testid="brk-cascade" />
          <p className={`brk-verdict ${res < 0 ? "bad" : "good"}`}>{res < 0 ? t("adm.brk.result.loss", { v: m(-res) }) : t("adm.brk.result.profit", { v: m(res) })}</p>
          {storesTable((x) => x.waterfall.result, "adm.wf.result")}
        </>
      );
    }
    // ── Punto de equilibrio: gastos fijos ÷ margen de contribución ──
    const be = T.break_even;
    const gap = be === null ? null : Math.round((be - net) * 100) / 100;
    return (
      <>
        <div className="brk-formula">
          <span><small>{t("adm.brk.be.fixed")}</small><b>{m(w.fixed)}</b></span>
          <i aria-hidden="true">÷</i>
          <span><small>{t("adm.costs2.row.margin")}</small><b>{pct(w.contribution_pct)}</b></span>
          <i aria-hidden="true">=</i>
          <span className="res" data-testid="dm-total"><small>{t("adm.wf.breakEven")}</small><b>{be === null ? "—" : m(be)}</b></span>
        </div>
        <table className="brk-table">
          <tbody>
            <Line m={m} label={t("adm.wf.fixedOwn")} value={T.fixed} />
            <Line m={m} label={t("adm.wf.fixedShared")} value={T.shared} sign="+ " />
            <Line m={m} strong label={t("adm.brk.be.fixed")} value={w.fixed} sign="= " />
            <Line m={m} label={t("adm.brk.be.sold")} value={net} />
            {gap !== null && <Line m={m} strong label={gap > 0 ? t("adm.brk.be.missing") : t("adm.brk.be.over")} value={Math.abs(gap)} neg={gap > 0} />}
          </tbody>
        </table>
        {be === null && <p className="brk-verdict bad">{t("adm.brk.be.none")}</p>}
        {gap !== null && gap > 0 && b.calendar.is_current && b.calendar.left > 0 && <p className="brk-verdict">{t("adm.brk.be.perDay", { v: m(Math.ceil((gap / b.calendar.left) * 100) / 100), n: b.calendar.left })}</p>}
        {gap !== null && gap <= 0 && <p className="brk-verdict good">{t("adm.brk.be.reached")}</p>}
        <p className="brk-src"><Icon name="info" size={12} /> {t("adm.brk.be.where")}</p>
      </>
    );
  };

  // La cifra de la cabecera = la línea que cierra cada pestaña (la misma de la tarjeta o de la celda que la abrió).
  const figure = b && w ? { sales: w.net, gross: w.gross_profit, costs: costLines(b).total / 100, margin: w.contribution, result: w.result, breakeven: T.break_even }[tab] : undefined;
  const LEAD = { sales: "adm.brk.sales.lead", gross: "adm.brk.gross.lead", costs: "adm.brk.costs.lead", margin: "adm.brk.margin.lead", result: "adm.brk.result.lead", breakeven: "adm.brk.be.lead" };
  const ctx = detailContext(t, lang, { store: scopeLabel, label: t("adm.costs2.month"), from: `${month}-01`, to: monthEnd(month) });
  return (
    <DetailModal
      open onClose={onClose} icon="costs" title={t(`adm.brk.tab.${tab}`)} context={ctx} how={t(LEAD[tab])}
      figure={figure === undefined ? undefined : figure === null ? "—" : <Money v={figure} />}
      tone={figure != null && Number(figure) < 0 && tab !== "breakeven" ? "neg" : "none"}
      full={tab === "sales" && onGoSales ? { label: t("adm.brk.sales.see"), onOpen: onGoSales } : undefined}
    >
      <nav className="brk-tabs" role="tablist" aria-label={t("adm.brk.title")}>
        {BREAKDOWN_TABS.map((k) => (
          <button key={k} type="button" role="tab" aria-selected={tab === k} className={tab === k ? "on" : ""} onClick={() => setTab(k)}>{t(`adm.brk.tab.${k}`)}</button>
        ))}
      </nav>
      <div className="brk-body brk-body-in">{content()}</div>
    </DetailModal>
  );
}
