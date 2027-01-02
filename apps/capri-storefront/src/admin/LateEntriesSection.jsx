// ─────────────────────────────────────────────────────────────────────────────
// LateEntriesSection.jsx — «Entradas posteriores al mes»: el rastro de lo que entró a un mes DESPUÉS de que terminó.
//
// Dónde se usa: Estado mensual de tienda → pestaña «Estado» (StoreMonthStatement.jsx). Pinta `late_entries` de
// GET /admin/store-costs/statement (lib/late-entries.ts): ventas del mes cuyo registro cayó en un mes posterior (día y mes
// en hora de la tienda, America/Chicago). Todo lo calcula el servidor; aquí solo se pinta.
//
// F10 (6-dic-2026) · LOS MESES NO SE CONGELAN (dueño, 6-dic-2026): no hay «cierre de mes» que bloquee; si se agrega o anula una
// venta de un mes, las cifras de ese mes cambian. A cambio de esa libertad, este bloque deja el rastro para el auditor: qué
// ticket, de qué día, cuándo se registró, cuántos días después, por cuánto y quién. Es informativo: NO cambia ninguna cifra
// del estado (es un subconjunto de ventas ya contadas arriba).
//  · Sin entradas: una sola línea cerrada («Este mes no ha recibido ventas después de terminar»).
//  · Con entradas: «3 ventas por $412.00 se agregaron después de terminar el mes» y la tabla (clic en el ticket → ficha de la venta).
//  · `late_entries` = null: el rastro no se pudo leer (el estado sí); se dice, no se inventa un «sin entradas».
//  · Sin nombres de pacientes. La nota es el motivo que escribió quien registró: la respuesta vive solo en memoria (adminCache).
// ── Mapa del módulo (F10 · 6-dic-2026) ──
// Usa: DataTable.jsx, ui.jsx (ExportMenu), ui/index.js (Section, Badge), useColumns.js, adminOrders.js
// Estilos: store-month-statement.css
// Lo usan: StoreMonthStatement.jsx
import { useMemo } from "react";
import { useLang } from "../i18n/LanguageContext.jsx";
import { money } from "./adminOrders.js";
import DataTable, { tableSpecFrom } from "./DataTable.jsx";
import { useColumns } from "./useColumns.js";
import { ExportMenu } from "./ui.jsx";
import Icon from "./icons.jsx";
import { Section } from "./ui/index.js";
import { tPlural } from "./ui/format.js";

/**
 * Componente React `LateEntriesSection`. Props: data (`late_entries` del estado, o null), onOpenSale(saleId), scopeName (texto del
 * alcance para el reporte), span ({from,to} «YYYY-MM»).
 */
export default function LateEntriesSection({ data, onOpenSale, scopeName = "", span }) {
  const { t, lang } = useLang();
  const m = (cents) => money((Number(cents) || 0) / 100, "usd", lang);
  const rows = useMemo(() => (data?.items || []).map((i) => ({ ...i, id: i.sale_id, gross: (Number(i.gross_cents) || 0) / 100, who: i.recorded_by_name || "" })), [data]);
  const fmtWhen = (v) => (v ? new Date(v).toLocaleString(lang === "en" ? "en-US" : "es-US", { dateStyle: "short", timeStyle: "short", timeZone: "America/Chicago" }) : "");
  const cols = useMemo(() => [
    { key: "number", header: t("adm.late.col.ticket"), essential: true, width: 14, render: (r) => (
      <button type="button" className="sms-link sms-late-ticket" onClick={() => onOpenSale?.(r.sale_id)} data-testid="late-ticket">{r.number}</button>
    ) },
    { key: "sold_date_local", header: t("adm.late.col.sold"), type: "date", essential: true, width: 12 },
    { key: "recorded_at", header: t("adm.late.col.recorded"), type: "datetime", essential: true, width: 16 },
    { key: "days_late", header: t("adm.late.col.days"), type: "int", essential: true, width: 8 },
    { key: "gross", header: t("adm.late.col.amount"), type: "money", essential: true, width: 11,
      render: (r) => (r.voided ? <span className="muted"><s>{m(r.gross_cents)}</s> · {t("adm.pos.sales.st.voided")}</span> : m(r.gross_cents)),
      text: (r) => (r.voided ? `${m(r.gross_cents)} · ${t("adm.pos.sales.st.voided")}` : m(r.gross_cents)) },
    { key: "who", header: t("adm.late.col.who"), essential: true, width: 16, render: (r) => r.who || <span className="muted">—</span> },
    { key: "note", header: t("adm.late.col.note"), essential: true, width: 26, render: (r) => r.note || <span className="muted">—</span> },
  ], [t, lang, onOpenSale]); // eslint-disable-line react-hooks/exhaustive-deps
  const columns = useColumns("late-entries", cols);

  if (!data) {
    return (
      <Section title={t("adm.late.title")} icon="clock" collapsible defaultOpen={false} summary={<span className="sms-late-line" data-testid="late-unavailable">{t("adm.late.unavailable")}</span>}>
        <p className="sms-late-line">{t("adm.late.unavailable")}</p>
      </Section>
    );
  }
  // F27: correcciones de artículos hechas en un mes posterior al de la venta (el servidor manda la lista solo si hay alguna).
  const corrected = data.corrected?.length ? (
    <Section title={t("adm.f27.late.title")} icon="edit" collapsible defaultOpen flush>
      <div className="sms-late-fixes" data-testid="late-corrected">
        <table>
          <thead><tr>{["ticket", "sold", "corrected", "who", "before", "after"].map((k) => <th key={k} scope="col">{t(`adm.f27.late.${k}`)}</th>)}</tr></thead>
          <tbody>
            {data.corrected.map((c, i) => (
              <tr key={`${c.sale_id}-${i}`}>
                <td data-l={t("adm.f27.late.ticket")}><button type="button" className="sms-link" onClick={() => onOpenSale?.(c.sale_id)}>{c.number}</button></td>
                <td data-l={t("adm.f27.late.sold")}>{c.sold_date_local}</td>
                <td data-l={t("adm.f27.late.corrected")}>{c.corrected_date_local}</td>
                <td data-l={t("adm.f27.late.who")}>{c.corrected_by_name || "—"}</td>
                <td data-l={t("adm.f27.late.before")}>{m(c.before_total_cents)}</td>
                <td data-l={t("adm.f27.late.after")}>{m(c.after_total_cents)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Section>
  ) : null;
  if (!data.count && !data.items.length) {
    if (corrected) return corrected;
    return (
      // F15 (C): sin entradas posteriores no hay nada que abrir: una sola línea (antes, una sección plegable de 50 px con la misma frase adentro).
      <p className="sms-late-none" data-testid="late-none"><Icon name="clock" size={14} /> <b>{t("adm.late.title")}</b> · <span className="sms-late-line">{t("adm.late.none")}</span></p>
    );
  }
  const summary = tPlural(t, "adm.late.summary", data.count, { amount: m(data.gross_cents) });
  const totals = { gross: (Number(data.gross_cents) || 0) / 100 };
  const report = () => ({
    title: `${t("adm.late.title")} · ${scopeName}`,
    subtitle: summary,
    scope: scopeName,
    kpis: [{ label: t("adm.late.col.amount"), value: m(data.gross_cents), raw: data.gross_cents / 100 }],
    tables: [tableSpecFrom(cols, columns.keys, rows, null, { title: t("adm.late.title"), empty: t("adm.late.none"), main: true, lang, t })],
    landscape: true, lang, t,
    filename: `entradas-posteriores-${span?.from || ""}${span?.to && span.to !== span.from ? `_${span.to}` : ""}`,
  });
  return (<>
    <Section title={t("adm.late.title")} icon="clock" collapsible defaultOpen flush summary={<span className="sms-late-line" data-testid="late-summary">{summary}</span>}>
      <p className="sms-late-note">{t("adm.late.note")}{data.voided_count ? ` ${tPlural(t, "adm.late.voided", data.voided_count)}` : ""}{data.items.length < data.count + data.voided_count ? ` ${t("adm.late.cut", { n: data.items.length })}` : ""}</p>
      <DataTable id="late-entries" cols={cols} columns={columns} rows={rows} rowKey="id" totals={totals} totalsLabel={t("adm.tbl.total")} defaultSort={{ key: "recorded_at", dir: "desc" }}
        rowClass={(r) => (r.voided ? "muted" : "")} dense pageSize={25} pageSizes={[25, 50, 100]} cards emptyText={t("adm.late.none")}
        right={<ExportMenu title={t("adm.late.title")} name="entradas-posteriores" report={report} />} />
    </Section>
    {corrected}
  </>);
}
