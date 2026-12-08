// ─────────────────────────────────────────────────────────────────────────────
// DiscountsVoids.jsx — «Descuentos y anulaciones» (F4 · FC-7).
//
// Dónde se usa: pestaña `discountsvoids` (grupo «Tiendas»). SOLO el dueño y el superadmin (es la conducta de cada
// vendedor): el servidor devuelve 403 al resto y aquí se muestra el aviso en vez de la tabla.
//
// Qué enseña: cuántos descuentos se dieron y de cuánto (con el % medio ponderado por importe y el simple), qué ventas se
// anularon y cuáles se eliminaron —cada una con su día, importe y motivo—, por vendedor, por tienda, por mes y en detalle.
// SOLO LECTURA: lee las columnas que la venta ya guarda; no calcula dinero nuevo ni escribe nada. Cada venta cuenta una
// sola vez (eliminada > anulada > terminada).
//
// Qué lee: GET /admin/finance/discounts-voids?from&to&store (lib/discounts-voids.ts, centavos). Tienda y período salen de
// la barra global (hasta 12 meses; si es más largo, el aviso lo dice). PDF · Excel · CSV con todas las filas, desde la barra.
//
// Reglas del programa: useAdminQuery (sin ceros mientras carga, error con «Reintentar»), Money/Pct y tPlural de ui/,
// mismas claves en es y en (parts/finance-f4.js).
// ─────────────────────────────────────────────────────────────────────────────
// ── Mapa del módulo (FD · 6-dic-2026) ──
// Pantalla: pestaña `discountsvoids` (Descuentos y anulaciones) · grupo Tiendas · solo dueño y superadmin
// Lee: GET /admin/finance/discounts-voids (rutas detectadas en el código; las de lectura pasan por
//      useAdminQuery/adminCache)
// Usa: GlobalFilterBar.jsx, StoreFilter.jsx, periodStore.js, ui/index.js, i18n/LanguageContext.jsx
// Estilos: f4-reports.css
// Lo usan: AdminDashboard.jsx
// Regla: Descuento medio en dos formas: ponderado (Σ descuento ÷ Σ venta) y simple (promedio de los %); anuladas y
//        eliminadas por separado.
import { useCallback, useMemo, useState } from "react";
import { useLang } from "../i18n/LanguageContext.jsx";
import { useStoreFilter } from "./StoreFilter.jsx";
import { usePeriodFilter } from "./periodStore.js";
import { menuHandlers, useRegisterExport } from "./GlobalFilterBar.jsx";
import { Chip, EmptyState, ErrorState, KpiRow, Money, PageHeader, Section, Skeleton, detailContext, fmtDate, fmtPct, fmtRangeLabel, tPlural, useAdminQuery } from "./ui/index.js";
import { useDetail } from "./detail/DetailHost.jsx";
import { formulaCard, listCard } from "./detail/StatKpi.jsx";
import "./f4-reports.css";

const VIEWS = ["seller", "store", "month", "detail"];
const SHOW = 50;
const usd = (cents) => (Number(cents) || 0) / 100;
const errText = (e) => String(e?.reason || e?.message || e || "");

/**
 * Pantalla de pestaña `discountsvoids` (Descuentos y anulaciones). Props: me. El contexto, los datos y las
 * reglas están en la cabecera de este archivo.
 */
export default function DiscountsVoids({ me }) {
  const { t, lang } = useLang();
  const sf = useStoreFilter(me);
  const per = usePeriodFilter();
  const [view, setView] = useState("seller");
  const [more, setMore] = useState({});
  const dt = useDetail({ me });
  const store = sf.isAll ? "all" : sf.establishmentId || "all";
  const q = useAdminQuery("/admin/finance/discounts-voids", { params: { from: per.from, to: per.to, store }, ttl: 60_000 });
  const d = q.data;
  const denied = q.status === "error" && /forbidden|403/.test(errText(q.error));
  const tooLong = q.status === "error" && /range_too_long/.test(errText(q.error));

  const nameOf = useCallback((r) => r.seller_name || r.seller_code || t("adm.f4.dv.noSeller"), [t]);
  const label = useMemo(() => ({
    seller: (r) => nameOf(r),
    store: (r) => `${r.store_code || ""}${r.store_name ? ` · ${r.store_name}` : ""}`.trim() || r.store_id,
    month: (r) => r.month,
    detail: (r) => `${r.month} · ${r.store_code || r.store_id} · ${nameOf(r)}`,
  }), [nameOf]);
  const groupRows = (v) => (!d ? [] : v === "seller" ? d.by_seller : v === "store" ? d.by_store : v === "month" ? d.by_month : d.rows);
  const firstHead = (v) => t(v === "month" ? "adm.f4.dv.col.month" : v === "store" ? "adm.f4.dv.col.store" : v === "seller" ? "adm.f4.dv.col.seller" : "adm.f4.dv.detail");

  const report = useCallback(() => {
    if (!d) return null;
    const groupCols = (head) => [
      { header: head, key: "name", width: 30 },
      { header: t("adm.f4.dv.col.sales"), key: "sales_count", type: "int", width: 9 },
      { header: t("adm.f4.dv.col.salesAmt"), key: "sales", type: "money", width: 14 },
      { header: t("adm.f4.dv.col.withDiscount"), key: "discount_count", type: "int", width: 12 },
      { header: t("adm.f4.dv.col.discount"), key: "discount", type: "money", width: 14 },
      { header: t("adm.f4.dv.col.pct"), key: "avg_pct", width: 9 },
      { header: t("adm.f4.dv.col.pctSimple"), key: "avg_pct_simple", width: 11 },
      { header: t("adm.f4.dv.col.voidedN"), key: "voided_count", type: "int", width: 9 },
      { header: t("adm.f4.dv.col.voidedAmt"), key: "voided", type: "money", width: 14 },
      { header: t("adm.f4.dv.col.deletedN"), key: "deleted_count", type: "int", width: 9 },
      { header: t("adm.f4.dv.col.deletedAmt"), key: "deleted", type: "money", width: 14 },
    ];
    const flat = (r, name) => ({
      name, sales_count: r.sales_count, sales: usd(r.sales_cents), discount_count: r.discount_count, discount: usd(r.discount_cents),
      avg_pct: r.avg_pct == null ? "" : fmtPct(r.avg_pct, { lang }), avg_pct_simple: r.avg_pct_simple == null ? "" : fmtPct(r.avg_pct_simple, { lang }),
      voided_count: r.voided_count, voided: usd(r.voided_cents), deleted_count: r.deleted_count, deleted: usd(r.deleted_cents),
    });
    const tot = flat(d.totals, t("adm.f4.dv.total"));
    const group = (v, title) => ({ title, sheet: title, cols: groupCols(firstHead(v)), rows: groupRows(v).map((r) => flat(r, label[v](r))), totals: tot });
    const detailCols = (extra) => [
      { header: t("adm.f4.dv.col.sale"), key: "number", width: 14 },
      { header: t("adm.f4.dv.col.date"), key: "date", width: 12 },
      { header: t("adm.f4.dv.col.store"), key: "store", width: 10 },
      { header: t("adm.f4.dv.col.seller"), key: "seller", width: 20 },
      { header: t("adm.f4.dv.col.total"), key: "total", type: "money", width: 14 },
      { header: t("adm.f4.dv.col.reason"), key: "reason", width: 24 },
      { header: t("adm.f4.dv.col.note"), key: "note", width: 30 },
      { header: t("adm.f4.dv.col.at"), key: "at", width: 18 },
      ...extra,
    ];
    const ev = (r) => ({ number: r.number, date: r.date, store: r.store_code, seller: r.seller_name || r.seller_code || t("adm.f4.dv.noSeller"), total: usd(r.total_cents), reason: r.reason || t("adm.f4.dv.noReason"), note: r.note || "", at: r.at ? fmtDate(r.at, { lang }) : "" });
    return {
      title: t("adm.f4.dv.exportTitle"),
      subtitle: `${sf.isAll ? t("adm.theme.allStores") : store} · ${per.from} → ${per.to}`,
      period: { from: per.from, to: per.to },
      kpis: [
        { label: t("adm.f4.dv.k.discount"), value: Money_text(d.totals.discount_cents, lang) },
        { label: t("adm.f4.dv.k.pct"), value: d.totals.avg_pct == null ? "—" : fmtPct(d.totals.avg_pct, { lang }) },
        { label: t("adm.f4.dv.k.voided"), value: `${d.totals.voided_count} · ${Money_text(d.totals.voided_cents, lang)}` },
        { label: t("adm.f4.dv.k.deleted"), value: `${d.totals.deleted_count} · ${Money_text(d.totals.deleted_cents, lang)}` },
      ],
      summaries: [],
      tables: [
        { ...group("seller", t("adm.f4.dv.bySeller")), main: true },
        group("store", t("adm.f4.dv.byStore")),
        group("month", t("adm.f4.dv.byMonth")),
        group("detail", t("adm.f4.dv.detail")),
        { title: t("adm.f4.dv.voids"), sheet: t("adm.f4.dv.voids"), cols: detailCols([]), rows: d.voids.map(ev) },
        { title: t("adm.f4.dv.deletions"), sheet: t("adm.f4.dv.deletions"), cols: detailCols([]), rows: d.deletions.map(ev) },
      ],
      landscape: true,
      lang,
      t,
      filename: `descuentos-anulaciones-${per.from}_${per.to}`,
    };
  }, [d, lang, t, store, sf.isAll, per.from, per.to, label]); // eslint-disable-line react-hooks/exhaustive-deps
  useRegisterExport(d ? menuHandlers({ report, title: t("adm.f4.dv.exportTitle"), name: "descuentos-anulaciones" }) : null);

  if (denied) return <EmptyState icon="lock" title={t("adm.f4.dv.noAccess")} />;
  const T = d?.totals;
  const none = T && !T.discount_count && !T.voided_count && !T.deleted_count;

  // F15 · las cuatro tarjetas. Descuento → una fila por vendedor (by_seller) · % medio → la cuenta Σ descuento ÷ Σ precio de lista (como la calcula el servidor)
  // · Anuladas y Eliminadas → la lista de ventas (voids / deletions; el servidor no las recorta). Total = cifra al centavo o «sin desglose» con su porqué.
  const dCtx = detailContext(t, lang, { store: sf.isAll ? t("adm.theme.allStores") : (sf.store ? `${sf.store.code} · ${sf.store.name}` : t("adm.theme.current")), from: per.from, to: per.to });
  const sellerCard = () => listCard(dt, {
    id: "disc", icon: "tag", title: t("adm.f4.dv.k.discount"), figure: <Money v={T.discount_cents} cents />, tone: "accent", context: dCtx, how: t("adm.d.how.dv.discount"),
    raw: usd(T.discount_cents), rows: d.by_seller.filter((r) => r.discount_cents > 0), figures: d.by_seller.filter((r) => r.discount_cents > 0).map((r) => usd(r.discount_cents)), rowKey: (r) => r.seller_key,
    listTitle: t("adm.f4.dv.bySeller"), emptyTitle: t("adm.f4.dv.empty"),
    cols: [
      { key: "s", label: t("adm.f4.dv.col.seller"), cell: (r) => <b>{nameOf(r)}</b> },
      { key: "n", label: t("adm.f4.dv.col.withDiscount"), align: "r", cell: (r) => <span className="ux-num">{r.discount_count}</span> },
      { key: "d", label: t("adm.f4.dv.col.discount"), align: "r", cell: (r) => <Money v={r.discount_cents} cents /> },
    ],
  });
  const pctOk = Number.isFinite(T?.discount_list_cents) && T.discount_list_cents > 0 && T.avg_pct != null && Math.round((T.discount_cents / T.discount_list_cents) * 1000) / 10 === T.avg_pct;
  const pctCard = () => formulaCard(dt, {
    id: "pct", icon: "percent", title: t("adm.f4.dv.k.pct"), figure: T.avg_pct == null ? "—" : fmtPct(T.avg_pct, { lang }), context: dCtx, how: t("adm.d.how.dv.pct"), why: t("adm.d.why.dv.pct"),
    ok: pctOk, formulaTitle: t("adm.f4.dv.k.pct"),
    lines: pctOk ? [{ id: "d", label: t("adm.f4.dv.k.discount"), value: <Money v={T.discount_cents} cents /> }, { id: "l", op: "÷", label: t("adm.d.dv.listTotal"), value: <Money v={T.discount_list_cents} cents /> }] : [],
    result: { label: t("adm.f4.dv.k.pct"), value: T.avg_pct == null ? "—" : fmtPct(T.avg_pct, { lang }) },
  });
  const eventCard = (id, icon, title, list, cents, count, tone, how) => listCard(dt, {
    id, icon, title, figure: <Money v={cents} cents />, tone, context: dCtx, how, why: t("adm.d.why.dv.events"),
    raw: usd(cents), partial: list.length !== count, rows: list, figures: list.map((r) => usd(r.total_cents)), rowKey: (r) => r.sale_id, listTitle: title, emptyTitle: t("adm.f4.dv.empty"),
    cols: [
      { key: "n", label: t("adm.f4.dv.col.sale"), cell: (r) => <b>{r.number}</b> },
      { key: "d", label: t("adm.f4.dv.col.date"), cell: (r) => r.date },
      { key: "s", label: t("adm.f4.dv.col.seller"), cell: (r) => r.seller_name || r.seller_code || t("adm.f4.dv.noSeller") },
      { key: "t", label: t("adm.f4.dv.col.total"), align: "r", cell: (r) => <Money v={r.total_cents} cents /> },
    ],
  });

  return (
    <div className="adm-section f4-root" data-testid="discounts-voids">
      <PageHeader
        icon="tag" title={t("adm.tab.discountsvoids")} subtitle={t("adm.f4.dv.sub")} help={{ title: t("adm.tab.discountsvoids"), body: t("adm.f4.dv.help") }}
        meta={<><Chip label={t("adm.ux.store")} value={sf.isAll ? t("adm.theme.allStores") : t("adm.theme.current")} /><Chip label={t("adm.ux.period")} value={fmtRangeLabel(per.from, per.to, { lang })} /></>}
      />
      {q.loading && <><Skeleton kind="kpi" count={4} /><Skeleton kind="row" rows={5} /></>}
      {q.status === "error" && !denied && <ErrorState error={q.error} onRetry={q.retry} title={tooLong ? t("adm.f4.dv.tooLong") : undefined} hint={tooLong ? " " : undefined} />}
      {q.stale && <ErrorState stale compact onRetry={q.retry} />}
      {d && (
        <div className={q.dim ? "ux-dim" : undefined} aria-busy={q.refreshing || undefined}>
          <KpiRow
            more={false}
            items={[
              { key: "disc", label: t("adm.f4.dv.k.discount"), value: <Money v={T.discount_cents} cents dim={q.dim} />, hint: tPlural(t, "adm.f4.dv.k.discountSub", T.discount_count), tone: "accent", ...sellerCard() },
              { key: "pct", label: t("adm.f4.dv.k.pct"), value: T.avg_pct == null ? "—" : fmtPct(T.avg_pct, { lang }), hint: t("adm.f4.dv.k.pctSub", { s: T.avg_pct_simple == null ? "—" : fmtPct(T.avg_pct_simple, { lang }) }), ...pctCard() },
              { key: "void", label: t("adm.f4.dv.k.voided"), value: <Money v={T.voided_cents} cents dim={q.dim} />, hint: tPlural(t, "adm.f4.dv.k.countOf", T.voided_count), tone: T.voided_count ? "warn" : "none", ...eventCard("void", "close", t("adm.f4.dv.k.voided"), d.voids, T.voided_cents, T.voided_count, T.voided_count ? "warn" : undefined, t("adm.d.how.dv.voided")) },
              { key: "del", label: t("adm.f4.dv.k.deleted"), value: <Money v={T.deleted_cents} cents dim={q.dim} />, hint: tPlural(t, "adm.f4.dv.k.countOf", T.deleted_count), tone: T.deleted_count ? "neg" : "none", ...eventCard("del", "trash", t("adm.f4.dv.k.deleted"), d.deletions, T.deleted_cents, T.deleted_count, T.deleted_count ? "neg" : undefined, t("adm.d.how.dv.deleted")) },
            ]}
          />
          {dt.render()}
          {none && <EmptyState compact icon="checkCircle" title={t("adm.f4.dv.empty")} />}

          <div className="f4-tabs" role="group" aria-label={t("adm.f4.dv.detail")}>
            {VIEWS.map((v) => <Chip key={v} value={t(v === "seller" ? "adm.f4.dv.bySeller" : v === "store" ? "adm.f4.dv.byStore" : v === "month" ? "adm.f4.dv.byMonth" : "adm.f4.dv.detail")} onClick={() => setView(v)} selected={view === v} />)}
          </div>
          <Section flush>
            <div className="adm-table-wrap">
              <table className="adm-table dense responsive f4-table" data-testid={`dv-${view}`}>
                <thead>
                  <tr>
                    <th>{firstHead(view)}</th>
                    <th className="r">{t("adm.f4.dv.col.sales")}</th>
                    <th className="r">{t("adm.f4.dv.col.salesAmt")}</th>
                    <th className="r">{t("adm.f4.dv.col.withDiscount")}</th>
                    <th className="r">{t("adm.f4.dv.col.discount")}</th>
                    <th className="r">{t("adm.f4.dv.col.pct")}</th>
                    <th className="r">{t("adm.f4.dv.col.voidedN")}</th>
                    <th className="r">{t("adm.f4.dv.col.voidedAmt")}</th>
                    <th className="r">{t("adm.f4.dv.col.deletedN")}</th>
                    <th className="r">{t("adm.f4.dv.col.deletedAmt")}</th>
                  </tr>
                </thead>
                <tbody>
                  {(more[view] ? groupRows(view) : groupRows(view).slice(0, SHOW)).map((r, i) => <GroupRow key={`${view}-${i}`} first={firstHead(view)} r={r} name={label[view](r)} lang={lang} dim={q.dim} t={t} />)}
                </tbody>
                <tfoot><GroupRow first={firstHead(view)} r={T} name={t("adm.f4.dv.total")} lang={lang} dim={q.dim} t={t} strong /></tfoot>
              </table>
            </div>
            {groupRows(view).length > SHOW && !more[view] && <p className="f4-more"><button type="button" className="ux-btn" onClick={() => setMore((s) => ({ ...s, [view]: true }))}>{t("adm.ux.seeMore", { n: groupRows(view).length - SHOW })}</button></p>}
          </Section>

          <Events title={t("adm.f4.dv.voids")} list={d.voids} reasons={d.void_reasons} t={t} lang={lang} dim={q.dim} id="dv-voids" />
          <Events title={t("adm.f4.dv.deletions")} list={d.deletions} reasons={d.delete_reasons} t={t} lang={lang} dim={q.dim} id="dv-deletions" />
        </div>
      )}
    </div>
  );
}

function Money_text(cents, lang) {
  return new Intl.NumberFormat(lang === "en" ? "en-US" : "es-US", { style: "currency", currency: "USD" }).format(usd(cents));
}

function GroupRow({ r, name, first, lang, dim, t }) {
  const m = (c) => (c ? <Money v={c} cents dim={dim} /> : <span className="muted">—</span>);
  return (
    <tr>
      <td data-label={first}>{name}</td>
      <td data-label={t("adm.f4.dv.col.sales")} className="r num">{r.sales_count}</td>
      <td data-label={t("adm.f4.dv.col.salesAmt")} className="r num">{<Money v={r.sales_cents} cents dim={dim} />}</td>
      <td data-label={t("adm.f4.dv.col.withDiscount")} className="r num">{r.discount_count || <span className="muted">—</span>}</td>
      <td data-label={t("adm.f4.dv.col.discount")} className="r num">{m(r.discount_cents)}</td>
      <td data-label={t("adm.f4.dv.col.pct")} className="r num">{r.avg_pct == null ? <span className="muted">—</span> : fmtPct(r.avg_pct, { lang })}</td>
      <td data-label={t("adm.f4.dv.col.voidedN")} className="r num">{r.voided_count || <span className="muted">—</span>}</td>
      <td data-label={t("adm.f4.dv.col.voidedAmt")} className="r num">{m(r.voided_cents)}</td>
      <td data-label={t("adm.f4.dv.col.deletedN")} className="r num">{r.deleted_count || <span className="muted">—</span>}</td>
      <td data-label={t("adm.f4.dv.col.deletedAmt")} className="r num">{m(r.deleted_cents)}</td>
    </tr>
  );
}

/** La lista de ventas anuladas (o eliminadas) con su motivo, y el resumen de motivos. */
function Events({ title, list, reasons, t, lang, dim, id }) {
  const [all, setAll] = useState(false);
  if (!list.length) return null;
  const rows = all ? list : list.slice(0, SHOW);
  return (
    <Section title={title} subtitle={tPlural(t, "adm.f4.dv.salesN", list.length)} icon="receipt" flush collapsible defaultOpen={false}
      summary={reasons.slice(0, 3).map((r) => <Chip key={r.reason} label={r.reason === "none" ? t("adm.f4.dv.noReason") : r.reason} value={r.count} />)}>
      <div className="adm-table-wrap">
        <table className="adm-table dense responsive f4-table" data-testid={id}>
          <thead><tr>
            <th>{t("adm.f4.dv.col.sale")}</th><th>{t("adm.f4.dv.col.date")}</th><th>{t("adm.f4.dv.col.store")}</th><th>{t("adm.f4.dv.col.seller")}</th>
            <th className="r">{t("adm.f4.dv.col.total")}</th><th>{t("adm.f4.dv.col.reason")}</th><th>{t("adm.f4.dv.col.at")}</th>
          </tr></thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.sale_id}>
                <td data-label={t("adm.f4.dv.col.sale")}><b>{r.number}</b></td>
                <td data-label={t("adm.f4.dv.col.date")}>{r.date}</td>
                <td data-label={t("adm.f4.dv.col.store")}>{r.store_code}</td>
                <td data-label={t("adm.f4.dv.col.seller")}>{r.seller_name || r.seller_code || t("adm.f4.dv.noSeller")}</td>
                <td data-label={t("adm.f4.dv.col.total")} className="r num"><Money v={r.total_cents} cents dim={dim} /></td>
                <td data-label={t("adm.f4.dv.col.reason")}>{r.reason || t("adm.f4.dv.noReason")}{r.note ? <small className="muted">{r.note}</small> : null}</td>
                <td data-label={t("adm.f4.dv.col.at")}>{r.at ? fmtDate(r.at, { lang }) : "—"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {list.length > SHOW && !all && <p className="f4-more"><button type="button" className="ux-btn" onClick={() => setAll(true)}>{t("adm.ux.seeMore", { n: list.length - SHOW })}</button></p>}
    </Section>
  );
}
