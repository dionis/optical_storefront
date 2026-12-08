// ─────────────────────────────────────────────────────────────────────────────
// detail/bodies/ScreenBodies.jsx — cuerpos de ventana propios de cada pantalla, cuando su cifra no es una del registro (F13).
//
// Qué es: pequeños cuerpos para tarjetas cuya cifra no existe en el Ejecutivo y se desglosa con datos que la propia pantalla YA
// leyó o con una lectura existente. Todos cumplen la regla de exactitud: Total = cifra de la tarjeta, al centavo (o al número);
// si no cuadra, aviso estándar (DetailNoExact), nunca una lista aproximada.
//   · ReadyBody → «Listos para entregar» de Estado de tienda: las ventas del propio estado (pending.ready).
//   · LinesBody → (F13b) una lista de partes que SUMAN la cifra (concepto + importe, con su Total): Estado mensual, Caja, Mi panel,
//     Costos por tienda… La pantalla ya tiene los datos y los pasa en `bodyProps` (`dt.card({ lite: true, Body: BODY.lines })`).
//   · SellerSalesBody → (F13b) «Mi panel» del vendedor: SUS ventas del tramo de la tarjeta (hoy, semana, mes); las lee al abrir (GET /admin/sales-analytics/sales,
//     que al vendedor solo le devuelve las suyas) y muestra número, fecha, cliente y total: nunca costo, margen ni datos de otra persona.
//   · RowsBody → (F13b) lo mismo con columnas propias (una lista de personas, ventas, cobros…): la pantalla da `cols` y `rows`.
//     F15: con más de 50 filas se pagina (DetailPager) y el Total sigue siendo el de TODAS; `why` explica el «sin desglose» propio de la pantalla.
//   · FormulaBody → (F15) una cifra que NO es una suma de filas (utilidad = ingresos − costo − gastos; % = a ÷ b): las líneas de la fórmula y,
//     al final, la cifra de la tarjeta (`data-testid="dm-formula"`; la última línea, `dm-formula-result`). La pantalla comprueba la cuenta y pasa `ok`.
//   · SalesFieldBody → (F15) «Descuentos dados» e «Impuesto cobrado»: las ventas del filtro con su descuento/impuesto, leídas por páginas AL ABRIR
//     (GET /admin/sales-analytics/sales, contrato F16: `totals` del filtro entero y `discount`/`tax` por fila). Reglas en detail/salesRows.js.
// Cada pantalla los declara en su `dt.card({ Body, bodyProps })` (detail/DetailHost.jsx).
// ─────────────────────────────────────────────────────────────────────────────
// ── Mapa del módulo (F13 · 6-dic-2026) ──
// Usa: ui/index.js, i18n/LanguageContext.jsx
// Lee: (nada propio) los datos que la pantalla pasa en `bodyProps`
// Lo usan: StoreStatus.jsx, StoreMonthStatement.jsx y las demás pantallas con ventana `lite` (carga perezosa vía detail/registry.jsx BODY)
import { useEffect, useRef, useState } from "react";
import { useLang } from "../../../i18n/LanguageContext.jsx";
import { stageLabel } from "../../StageBar.jsx";
import { DETAIL_PAGE, DetailBlock, DetailNoExact, DetailPager, DetailTable, Money, Skeleton, exactly, fmtDay, tPlural, useAdminQuery } from "../../ui/index.js";
import { ymdIn } from "../../ui/dates.js";
import { breakdown } from "../salesRows.js";

/** Ventas listas para entregar de la tienda (las que ya volvieron del laboratorio): su número es la cifra de la tarjeta. */
export function ReadyBody({ ex, rows, expectCount }) {
  const { t } = useLang();
  if (!Array.isArray(rows) || !exactly([rows.length], expectCount).ok) return <DetailNoExact onFull={ex.fullOpen} hint={t("adm.d.now.mismatch")} />;
  const cols = [
    { key: "n", label: t("adm.d.col.sale"), cell: (r) => <b>{r.number}</b> },
    { key: "s", label: t("adm.ex.stg.col"), cell: (r) => stageLabel(r.stage, t) },
    { key: "v", label: t("adm.d.col.seller"), cell: (r) => r.seller_code || "—" },
    { key: "b", label: t("adm.ex.kpi.balance"), align: "r", cell: (r) => <Money v={r.balance} /> },
  ];
  return (
    <DetailBlock title={t("adm.d.ready.title")}>
      <DetailTable cols={cols} rows={rows} rowKey={(r) => r.id} emptyTitle={t("adm.d.ready.none")} total={{ inline: true, value: tPlural(t, "adm.d.unit.sales", rows.length) }} />
    </DetailBlock>
  );
}

/**
 * Partes que suman la cifra: `lines` [{id, label, note?, amount}] (importes con signo) contra `raw` (la cifra de la tarjeta). Si no suman
 * al centavo NO se pinta una lista aproximada (DetailNoExact). `head` rotula la primera columna (por defecto «Concepto»).
 */
export function LinesBody({ ex, title, lines, raw, head, emptyTitle, why }) {
  const { t } = useLang();
  const chk = exactly((lines || []).map((l) => l.amount), raw);
  if (!Array.isArray(lines) || !chk.ok) return <DetailNoExact onFull={ex.fullOpen} hint={why || t("adm.d.now.mismatch")} />;
  const cols = [
    { key: "c", label: head || t("adm.d.col.concept"), cell: (r) => (<>{r.label}{r.note ? <small className="muted ux-dnote"> · {r.note}</small> : null}</>) },
    { key: "a", label: t("adm.d.col.amount"), align: "r", cell: (r) => <Money v={r.amount} /> },
  ];
  return (
    <DetailBlock title={title}>
      <DetailTable cols={cols} rows={lines} rowKey={(r) => r.id} emptyTitle={emptyTitle} total={{ value: <Money v={chk.sum} /> }} />
    </DetailBlock>
  );
}

/**
 * Lista con columnas propias. `cols` [{key, label, align?, cell(row)}] (la última lleva la cifra), `rows`, y `figures` (las cifras de
 * cada fila que SUMAN la cifra de la tarjeta, en la misma unidad que `raw`); `count` (clave base de plural, p. ej. "adm.d.unit.sales") hace que la cifra sea un
 * CONTEO y el Total una sola celda «Total · 14 ventas». El Total es la suma de `figures`; si no coincide con `raw`, aviso estándar.
 */
export function RowsBody({ ex, title, cols, rows, figures, raw, count = "", emptyTitle, rowKey, why, partial = false, foot = null, note = "" }) {
  const { t } = useLang();
  const [offset, setOffset] = useState(0);
  const chk = exactly(figures || [], raw);
  if (partial || !Array.isArray(rows) || !Array.isArray(figures) || !chk.ok) return <DetailNoExact onFull={ex.fullOpen} hint={why || t("adm.d.now.mismatch")} />;
  // `foot`: un dato más en la fila Total de un conteo (p. ej. el importe de las reclamaciones); `note`: una línea de aviso sobre la tabla.
  const inline = count ? { inline: true, value: foot ? <>{tPlural(t, count, chk.sum)} · {foot}</> : tPlural(t, count, chk.sum) } : { value: <Money v={chk.sum} /> };
  const page = rows.slice(offset, offset + DETAIL_PAGE);
  return (
    <DetailBlock title={title}>
      {note ? <p className="muted ux-dnote2" role="note">{note}</p> : null}
      <DetailTable cols={cols} rows={page} rowKey={rowKey} emptyTitle={emptyTitle} total={inline} />
      <DetailPager offset={offset} shown={page.length} total={rows.length} onChange={setOffset} />
    </DetailBlock>
  );
}

/**
 * Una cifra que NO es una suma de filas, como cuenta a la vista (F15): `lines` [{ id, label, op?, value }] (`op`: "+", "−", "×", "÷"; `value` ya
 * es un nodo: <Money>, texto…) y `result` { label, value } (la cifra de la tarjeta). La PANTALLA comprueba que la cuenta da la cifra (con `exactly`
 * o con su propia aritmética) y pasa `ok`; si no cuadra, aviso estándar (nunca una cuenta aproximada).
 */
export function FormulaBody({ ex, title, lines, result, ok, why }) {
  const { t } = useLang();
  if (!ok || !Array.isArray(lines) || !result) return <DetailNoExact onFull={ex.fullOpen} hint={why || t("adm.d.now.mismatch")} />;
  return (
    <DetailBlock title={title}>
      <div className="adm-table-wrap">
        <table className="adm-table dense ux-dlist ux-dformula" data-testid="dm-formula">
          <tbody>
            {lines.map((l) => (
              <tr key={l.id}>
                <td className="ux-dop" aria-hidden="true">{l.op || ""}</td>
                <td>{l.label}{l.note ? <small className="muted ux-dnote"> · {l.note}</small> : null}</td>
                <td className="r num">{l.value}</td>
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr data-testid="dm-formula-result">
              <td className="ux-dop" aria-hidden="true">=</td>
              <td>{result.label}</td>
              <td className="r num" data-testid="dm-formula-result-v">{result.value}</td>
            </tr>
          </tfoot>
        </table>
      </div>
    </DetailBlock>
  );
}

/** Páginas de `GET /admin/sales-analytics/sales` leídas una tras otra (200 por página, hasta 25) AL ABRIR la ventana; solo en memoria (la ruta es MEMORY_ONLY). */
const SALES_PAGE = 200;
const SALES_MAX_PAGES = 25;
function useSalesPages(query) {
  const [page, setPage] = useState(0);
  const [pages, setPages] = useState({});
  const q = useAdminQuery(`/admin/sales-analytics/sales?${query}`, { params: { page, limit: SALES_PAGE, totals: page === 0 ? 1 : undefined }, fresh: true });
  const seen = useRef(-1);
  useEffect(() => {
    if (q.status !== "ready" || !q.data || seen.current === page) return;
    seen.current = page;
    setPages((p) => ({ ...p, [page]: q.data }));
    if (q.data.has_more && page + 1 < SALES_MAX_PAGES) setPage(page + 1);
  }, [q.status, q.data, page]);
  const first = pages[0];
  const last = pages[page];
  const done = Boolean(last) && !(last.has_more && page + 1 < SALES_MAX_PAGES);
  const sales = Object.keys(pages).sort((a, b) => a - b).flatMap((k) => pages[k].sales || []);
  return { first, sales, done, partial: Boolean(last?.has_more) && page + 1 >= SALES_MAX_PAGES, error: q.status === "error" && !last, retry: q.retry };
}

/**
 * «Descuentos dados» (`field: "discount"`) e «Impuesto cobrado» (`field: "tax"`): las ventas del filtro de la tarjeta con su importe. `query` es la
 * consulta de la pantalla (período, tienda y filtros: la MISMA con la que se calculó la cifra); `raw` la cifra de la tarjeta. Total = cifra al
 * centavo (detail/salesRows.js `breakdown`); con más de 500 ventas con importe, las mayores y una fila «Resto (n ventas)». Si el servidor no
 * manda `totals` (aún sin el contrato F16), `why` explica el «sin desglose».
 */
export function SalesFieldBody({ ex, query, field, raw, title, emptyTitle, why }) {
  const { t, lang } = useLang();
  const [offset, setOffset] = useState(0);
  const d = useSalesPages(query);
  if (d.error) return <DetailNoExact onFull={ex.fullOpen} hint={t("adm.ex.loadFailed")} />;
  if (!d.first || !(d.done || d.partial)) return <Skeleton kind="row" rows={5} />;
  const live = d.sales.filter((s) => s.status !== "voided");
  const r = breakdown({ sales: live, totals: d.first.totals, field, raw, complete: d.done });
  if (!r.ok) return <DetailNoExact onFull={ex.fullOpen} hint={r.reason === "noTotals" ? why || t("adm.d.f16.wait") : r.reason === "partial" ? t("adm.d.sf.partial") : t("adm.d.sf.mismatch")} />;
  const cols = [
    { key: "n", label: t("adm.pb.number"), cell: (s) => (s.restRow ? <b>{t("adm.d.sf.rest", { n: s.restRow })}</b> : <b>{s.number}</b>) },
    { key: "d", label: t("adm.pb.date"), cell: (s) => (s.restRow || !s.sold_at ? "—" : fmtDay(ymdIn(s.sold_at), { lang })) },
    { key: "s", label: t("adm.pb.seller"), cell: (s) => (s.restRow ? "—" : s.seller_code || "—") },
    { key: "t", label: t("adm.pb.total"), align: "r", cell: (s) => (s.restRow ? "—" : <Money v={s.total} />) },
    { key: "v", label: title, align: "r", cell: (s) => <Money v={s[field]} /> },
  ];
  const all = [...r.listed, ...(r.rest ? [{ restRow: r.rest.n, [field]: r.rest.cents / 100, number: "" }] : [])];
  const page = all.slice(offset, offset + DETAIL_PAGE);
  return (
    <DetailBlock title={t("adm.d.sf.list", { what: title })}>
      <DetailTable cols={cols} rows={page} rowKey={(s, i) => s.sale_id || s.order_id || s.number || `rest${i}`} emptyTitle={emptyTitle} total={{ value: <Money v={r.sumCents / 100} /> }} />
      <DetailPager offset={offset} shown={page.length} total={all.length} onChange={setOffset} />
    </DetailBlock>
  );
}

/**
 * «Mi panel»: las ventas propias del tramo de una tarjeta (hoy, semana, mes). Se leen AL ABRIR. Su Total debe ser la cifra de la tarjeta
 * (`raw`); si el servidor la calcula con otras reglas (p. ej. un tramo que cruza la medianoche), aviso estándar. Las anuladas no suman.
 */
export function SellerSalesBody({ ex, from, to, storeParam, sellerId, raw }) {
  const { t, lang } = useLang();
  const q = useAdminQuery("/admin/sales-analytics/sales", { params: { from, to, sellers: sellerId, stores: storeParam }, fresh: true });
  if (q.loading && !q.data) return <Skeleton kind="row" rows={4} />;
  if (q.status === "error" || !q.data) return <DetailNoExact onFull={ex.fullOpen} hint={t("adm.ex.loadFailed")} />;
  const rows = (q.data.sales || []).filter((s) => s.sale_id && s.status !== "voided");
  const chk = exactly(rows.map((s) => s.total), raw);
  if (!chk.ok) return <DetailNoExact onFull={ex.fullOpen} hint={t("adm.d.now.mismatch")} />;
  const cols = [
    { key: "n", label: t("adm.pb.number"), cell: (r) => <b>{r.number}</b> },
    { key: "d", label: t("adm.pb.date"), cell: (r) => fmtDay(ymdIn(r.sold_at), { lang }) },
    { key: "c", label: t("adm.pb.customer"), cell: (r) => r.customer || "—" },
    { key: "t", label: t("adm.pb.total"), align: "r", cell: (r) => <Money v={r.total} /> },
  ];
  return (
    <DetailBlock title={t("adm.my.list")}>
      <DetailTable cols={cols} rows={rows} rowKey={(r) => r.sale_id} emptyTitle={t("adm.my.listEmpty")} total={{ value: <Money v={chk.sum} /> }} />
    </DetailBlock>
  );
}
