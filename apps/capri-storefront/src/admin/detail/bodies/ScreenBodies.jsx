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
// Cada pantalla los declara en su `dt.card({ Body, bodyProps })` (detail/DetailHost.jsx).
// ─────────────────────────────────────────────────────────────────────────────
// ── Mapa del módulo (F13 · 6-dic-2026) ──
// Usa: ui/index.js, i18n/LanguageContext.jsx
// Lee: (nada propio) los datos que la pantalla pasa en `bodyProps`
// Lo usan: StoreStatus.jsx, StoreMonthStatement.jsx y las demás pantallas con ventana `lite` (carga perezosa vía detail/registry.jsx BODY)
import { useLang } from "../../../i18n/LanguageContext.jsx";
import { stageLabel } from "../../StageBar.jsx";
import { DetailBlock, DetailNoExact, DetailTable, Money, Skeleton, exactly, fmtDay, tPlural, useAdminQuery } from "../../ui/index.js";
import { ymdIn } from "../../ui/dates.js";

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
export function LinesBody({ ex, title, lines, raw, head, emptyTitle }) {
  const { t } = useLang();
  const chk = exactly((lines || []).map((l) => l.amount), raw);
  if (!Array.isArray(lines) || !chk.ok) return <DetailNoExact onFull={ex.fullOpen} hint={t("adm.d.now.mismatch")} />;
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
export function RowsBody({ ex, title, cols, rows, figures, raw, count = "", emptyTitle, rowKey }) {
  const { t } = useLang();
  const chk = exactly(figures || [], raw);
  if (!Array.isArray(rows) || !Array.isArray(figures) || !chk.ok) return <DetailNoExact onFull={ex.fullOpen} hint={t("adm.d.now.mismatch")} />;
  const inline = count ? { inline: true, value: tPlural(t, count, chk.sum) } : { value: <Money v={chk.sum} /> };
  return (
    <DetailBlock title={title}>
      <DetailTable cols={cols} rows={rows} rowKey={rowKey} emptyTitle={emptyTitle} total={inline} />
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
