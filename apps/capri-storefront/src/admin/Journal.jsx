// ─────────────────────────────────────────────────────────────────────────────
// Journal.jsx — «Libro diario» del período (F4 · FC-8).
//
// Dónde se usa: pestaña `journal` (grupo «Tiendas»). La ve quien tiene el privilegio de ver costos (dueño, encargado).
//
// Qué enseña: el Estado mensual ESCRITO LÍNEA POR LÍNEA, en partida simple: una línea por cada venta y cuenta (ingreso
// neto, costo de lo vendido, comisión, comisión de pago…) y por cada costo y mes (fijos y variables), con su fecha, tienda,
// referencia, Debe y Haber. Solo lleva cuentas de RESULTADOS (no bancos ni inventario): Haber − Debe = el resultado del
// período. Debajo, la comparación con el Estado mensual cuenta por cuenta y la franja «Cuadra ✔» / «No cuadra». Si hubiera
// una diferencia, el servidor la declara como UNA línea de ajuste visible; nunca se esconde.
// SOLO LECTURA: no calcula dinero nuevo ni escribe nada.
//
// Qué lee: GET /admin/store-costs/journal?store=<id|all>&from=YYYY-MM&to=YYYY-MM (lib/journal.ts, dólares). Tienda y
// período salen de la barra global (meses completos del período). PDF · Excel · CSV con TODAS las líneas, desde la barra.
//
// Reglas del programa: useAdminQuery, Money y tPlural de ui/, mismas claves en es y en (parts/finance-f4.js).
// ─────────────────────────────────────────────────────────────────────────────
// F11b (6-dic-2026): las líneas del libro son un DataTable (15 por página; teléfono: fila de 2 líneas) y la comparación con el Estado mensual empieza plegada
//      con su «Cuadra ✔» en la cabecera; Debe, Haber y resultado siguen en las cifras de arriba.
// ── Mapa del módulo (FD · 6-dic-2026 · F11b) ──
// Usa: DataTable.jsx (además de lo de abajo)
// Pantalla: pestaña `journal` (Libro diario) · grupo Tiendas · dueño y superadmin; privilegio costs.view/manage
// Lee: GET /admin/store-costs/journal (rutas detectadas en el código; las de lectura pasan por useAdminQuery/adminCache)
// Usa: GlobalFilterBar.jsx, StoreFilter.jsx, periodStore.js, ui/index.js, i18n/LanguageContext.jsx
// Estilos: f4-reports.css
// Lo usan: AdminDashboard.jsx
// Regla: Libro diario en partida simple: Haber − Debe = resultado del mes, que debe igualar al Estado mensual.
import { useCallback, useMemo } from "react";
import { useLang } from "../i18n/LanguageContext.jsx";
import { useStoreFilter } from "./StoreFilter.jsx";
import { usePeriodFilter } from "./periodStore.js";
import { menuHandlers, useRegisterExport } from "./GlobalFilterBar.jsx";
import DataTable from "./DataTable.jsx";
import { Badge, Chip, EmptyState, ErrorState, KpiRow, Money, PageHeader, Section, Skeleton, detailContext, exactly, fmtRangeLabel, tPlural, useAdminQuery } from "./ui/index.js";
import { useDetail } from "./detail/DetailHost.jsx";
import { formulaCard, listCard } from "./detail/StatKpi.jsx";
import "./f4-reports.css";

const errText = (e) => String(e?.reason || e?.message || e || "");
const CHECK_KEYS = ["net_sales", "cogs", "variable", "fixed", "result"];

/**
 * Pantalla de pestaña `journal` (Libro diario). Props: me. El contexto, los datos y las reglas están en la
 * cabecera de este archivo.
 */
export default function Journal({ me }) {
  const { t, lang } = useLang();
  const sf = useStoreFilter(me);
  const per = usePeriodFilter();
  const dt = useDetail({ me });
  const store = sf.isAll ? "all" : sf.establishmentId || "all";
  const from = String(per.from || "").slice(0, 7);
  const to = String(per.to || "").slice(0, 7);
  const q = useAdminQuery("/admin/store-costs/journal", { params: { store, from, to }, ttl: 60_000 });
  const d = q.data;
  const denied = q.status === "error" && /forbidden|403/.test(errText(q.error));
  const accName = (a) => (lang === "en" ? a.account_en ?? a.en : a.account_es ?? a.es) || a.code;
  // F11b: las líneas del libro son un DataTable (15 por página en escritorio; en teléfono, 12 con fila de 2 líneas: cuenta + importe, y fecha/tienda/referencia).
  const lineCols = useMemo(() => [
    { key: "date", header: t("adm.f4.jr.col.date"), level: 3, phoneRank: 1, get: (l) => l.date },
    { key: "account", header: t("adm.f4.jr.col.account"), level: 1, get: (l) => `${l.code} · ${accName(l)}`, render: (l) => (<>{l.code} · {accName(l)}{l.kind === "adjustment" ? <small><Badge tone="warn">{t("adm.f4.jr.kind.adjustment")}</Badge></small> : null}</>) },
    { key: "store_code", header: t("adm.f4.jr.col.store"), level: 3, phoneRank: 2, get: (l) => l.store_code },
    { key: "ref", header: t("adm.f4.jr.col.ref"), level: 3, phoneRank: 3, get: (l) => l.ref },
    { key: "description", header: t("adm.f4.jr.col.desc"), level: 3, phoneRank: 4, get: (l) => l.description },
    { key: "debit", header: t("adm.f4.jr.col.debit"), level: 2, type: "money", get: (l) => l.debit || 0, render: (l) => (l.debit ? <Money v={l.debit} dim={q.dim} /> : <span className="muted dt-empty">—</span>) },
    { key: "credit", header: t("adm.f4.jr.col.credit"), level: 2, type: "money", get: (l) => l.credit || 0, render: (l) => (l.credit ? <Money v={l.credit} dim={q.dim} /> : <span className="muted dt-empty">—</span>) },
  ], [t, lang, q.dim]); // eslint-disable-line react-hooks/exhaustive-deps

  const report = useCallback(() => {
    if (!d) return null;
    return {
      title: t("adm.f4.jr.exportTitle"),
      subtitle: `${sf.isAll ? t("adm.theme.allStores") : store} · ${t("adm.f4.jr.range", { from, to })}`,
      period: { from: per.from, to: per.to },
      kpis: [
        { label: t("adm.f4.jr.k.credit"), value: money(d.totals.credit, lang) },
        { label: t("adm.f4.jr.k.debit"), value: money(d.totals.debit, lang) },
        { label: t("adm.f4.jr.k.result"), value: money(d.totals.result, lang) },
      ],
      summaries: [],
      tables: [
        {
          title: t("adm.f4.jr.entries"), sheet: t("adm.f4.jr.entries"), main: true,
          cols: [
            { header: t("adm.f4.jr.col.date"), key: "date", width: 12 },
            { header: t("adm.f4.jr.col.account"), key: "account", width: 28 },
            { header: t("adm.f4.jr.col.store"), key: "store", width: 10 },
            { header: t("adm.f4.jr.col.kind"), key: "kind", width: 10 },
            { header: t("adm.f4.jr.col.ref"), key: "ref", width: 16 },
            { header: t("adm.f4.jr.col.desc"), key: "description", width: 36 },
            { header: t("adm.f4.jr.col.debit"), key: "debit", type: "money", width: 14 },
            { header: t("adm.f4.jr.col.credit"), key: "credit", type: "money", width: 14 },
          ],
          rows: d.lines.map((l) => ({ date: l.date, account: `${l.code} · ${accName(l)}`, store: l.store_code, kind: t(`adm.f4.jr.kind.${l.kind}`), ref: l.ref, description: l.description, debit: l.debit || "", credit: l.credit || "" })),
          totals: { account: t("adm.f4.jr.total"), debit: d.totals.debit, credit: d.totals.credit },
        },
        {
          title: t("adm.f4.jr.byAccount"), sheet: t("adm.f4.jr.byAccount"),
          cols: [
            { header: t("adm.f4.jr.col.account"), key: "account", width: 34 },
            { header: t("adm.f4.jr.col.debit"), key: "debit", type: "money", width: 14 },
            { header: t("adm.f4.jr.col.credit"), key: "credit", type: "money", width: 14 },
          ],
          rows: d.by_account.map((a) => ({ account: `${a.code} · ${accName(a)}`, debit: a.debit || "", credit: a.credit || "" })),
          totals: { account: t("adm.f4.jr.total"), debit: d.totals.debit, credit: d.totals.credit },
        },
        {
          title: t("adm.f4.jr.compare"), sheet: t("adm.f4.jr.compare"),
          cols: [
            { header: t("adm.f4.jr.col.account"), key: "name", width: 28 },
            { header: t("adm.f4.jr.cmp.journal"), key: "journal", type: "money", width: 14 },
            { header: t("adm.f4.jr.cmp.statement"), key: "statement", type: "money", width: 14 },
            { header: t("adm.f4.jr.cmp.diff"), key: "diff", type: "money", width: 14 },
          ],
          rows: d.checks.map((c) => ({ name: t(`adm.f4.jr.check.${c.id}`), journal: c.journal, statement: c.statement, diff: c.diff })),
        },
      ],
      landscape: true,
      lang,
      t,
      filename: `libro-diario-${from}_${to}`,
    };
  }, [d, lang, t, store, sf.isAll, from, to, per.from, per.to]); // eslint-disable-line react-hooks/exhaustive-deps
  useRegisterExport(d ? menuHandlers({ report, title: t("adm.f4.jr.exportTitle"), name: "libro-diario" }) : null);

  if (denied) return <EmptyState icon="lock" title={t("adm.f4.jr.noAccess")} />;
  const tooLarge = q.status === "error" && /too_large|413/.test(errText(q.error));
  const adj = d ? d.lines.filter((l) => l.kind === "adjustment").length : 0;

  // F15 · las cuatro tarjetas con lo que esta pantalla ya tiene (el servidor entrega TODAS las líneas o falla con «demasiado grande»):
  // Haber y Debe → una fila por cuenta (by_account) · Resultado → la cuenta Haber − Debe · Líneas → un conteo de las líneas del libro.
  const dCtx = d ? detailContext(t, lang, { store: sf.isAll ? t("adm.theme.allStores") : (sf.store ? `${sf.store.code} · ${sf.store.name}` : t("adm.theme.current")), from: per.from, to: per.to }) : "";
  const sideCard = (id, side, icon, title) => {
    const list = d.by_account.filter((a) => a[side] > 0);
    return listCard(dt, {
      id, icon, title, figure: <Money v={d.totals[side]} />, context: dCtx, how: t(`adm.d.how.jr.${side}`), raw: d.totals[side], rows: list, figures: list.map((a) => a[side]), rowKey: (a) => a.code,
      listTitle: t("adm.f4.jr.byAccount"), emptyTitle: t("adm.f4.jr.empty"),
      cols: [{ key: "a", label: t("adm.f4.jr.col.account"), cell: (a) => <b>{a.code} · {accName(a)}</b> }, { key: "n", label: t("adm.f4.jr.k.lines"), align: "r", cell: (a) => <span className="ux-num">{a.lines}</span> }, { key: "v", label: title, align: "r", cell: (a) => <Money v={a[side]} /> }],
    });
  };
  const resultCard = () => formulaCard(dt, {
    id: "rs", icon: "trendUp", title: t("adm.f4.jr.k.result"), figure: <Money v={d.totals.result} />, tone: d.totals.result < 0 ? "neg" : "pos", context: dCtx, how: t("adm.d.how.jr.result"), why: t("adm.d.why.jr.result"),
    ok: exactly([d.totals.credit, -d.totals.debit], d.totals.result).ok, formulaTitle: t("adm.f4.jr.k.result"),
    lines: [{ id: "cr", label: t("adm.f4.jr.k.credit"), value: <Money v={d.totals.credit} /> }, { id: "db", op: "−", label: t("adm.f4.jr.k.debit"), value: <Money v={d.totals.debit} /> }],
    result: { label: t("adm.f4.jr.k.result"), value: <Money v={d.totals.result} /> },
  });
  const linesCard = () => listCard(dt, {
    id: "ln", icon: "receipt", title: t("adm.f4.jr.k.lines"), figure: String(d.lines.length), context: dCtx, how: t("adm.d.how.jr.lines"), raw: d.lines.length, count: "adm.d.unit.lines", rows: d.lines, figures: d.lines.map(() => 1),
    rowKey: (l, i) => i, listTitle: t("adm.f4.jr.entries"), emptyTitle: t("adm.f4.jr.empty"),
    cols: [
      { key: "d", label: t("adm.f4.jr.col.date"), cell: (l) => l.date },
      { key: "a", label: t("adm.f4.jr.col.account"), cell: (l) => <b>{l.code} · {accName(l)}</b> },
      { key: "db", label: t("adm.f4.jr.col.debit"), align: "r", cell: (l) => (l.debit ? <Money v={l.debit} /> : <span className="muted">—</span>) },
      { key: "cr", label: t("adm.f4.jr.col.credit"), align: "r", cell: (l) => (l.credit ? <Money v={l.credit} /> : <span className="muted">—</span>) },
    ],
  });

  return (
    <div className="adm-section f4-root" data-testid="journal">
      <PageHeader
        icon="receipt" title={t("adm.tab.journal")} subtitle={t("adm.f4.jr.sub")} help={{ title: t("adm.tab.journal"), body: t("adm.f4.jr.help") }}
        meta={<><Chip label={t("adm.ux.store")} value={sf.isAll ? t("adm.theme.allStores") : t("adm.theme.current")} /><Chip label={t("adm.ux.period")} value={fmtRangeLabel(per.from, per.to, { lang })} /></>}
      />
      {q.loading && <><Skeleton kind="kpi" count={4} /><Skeleton kind="row" rows={6} /></>}
      {q.status === "error" && !denied && <ErrorState error={q.error} onRetry={q.retry} title={tooLarge ? t("adm.f4.jr.tooLarge") : undefined} />}
      {q.stale && <ErrorState stale compact onRetry={q.retry} />}
      {d && (
        <div className={q.dim ? "ux-dim" : undefined} aria-busy={q.refreshing || undefined}>
          <KpiRow
            more={false}
            items={[
              { key: "cr", label: t("adm.f4.jr.k.credit"), value: <Money v={d.totals.credit} dim={q.dim} />, ...sideCard("cr", "credit", "trendUp", t("adm.f4.jr.k.credit")) },
              { key: "db", label: t("adm.f4.jr.k.debit"), value: <Money v={d.totals.debit} dim={q.dim} />, ...sideCard("db", "debit", "trendDown", t("adm.f4.jr.k.debit")) },
              { key: "rs", label: t("adm.f4.jr.k.result"), value: <Money v={d.totals.result} dim={q.dim} />, tone: d.totals.result < 0 ? "neg" : "pos", ...resultCard() },
              { key: "ln", label: t("adm.f4.jr.k.lines"), value: d.lines.length, hint: tPlural(t, "adm.f4.jr.linesN", d.lines.length), ...linesCard() },
            ]}
          />
          {dt.render()}
          <div className={`f4-check adm-noprint ${d.ok_reconciles ? "" : "bad"}`} role="status" data-testid="jr-check">
            {d.ok_reconciles ? <Badge tone="ok" icon="checkCircle">{t("adm.rec.ok")}</Badge> : <Badge tone="bad" icon="alert">{t("adm.rec.notOk")}</Badge>}
            <span>{d.ok_reconciles ? t("adm.f4.jr.ok") : t("adm.f4.jr.bad")}</span>
            {adj > 0 && <span className="muted">{t("adm.f4.jr.adjNote", { n: adj })}</span>}
            <span className="muted">{t("adm.f4.jr.single")}</span>
          </div>

          <Section title={t("adm.f4.jr.compare")} icon="checkCircle" flush collapsible defaultOpen={false} rememberAs="journal.compare" summary={d.ok_reconciles ? <Badge tone="ok" icon="checkCircle">{t("adm.rec.ok")}</Badge> : <Badge tone="bad" icon="alert">{t("adm.rec.notOk")}</Badge>}>
            <div className="adm-table-wrap">
              <table className="adm-table dense responsive f4-table" data-testid="jr-compare">
                <thead><tr><th>{t("adm.f4.jr.col.account")}</th><th className="r">{t("adm.f4.jr.cmp.journal")}</th><th className="r">{t("adm.f4.jr.cmp.statement")}</th><th className="r">{t("adm.f4.jr.cmp.diff")}</th></tr></thead>
                <tbody>
                  {CHECK_KEYS.map((k) => d.checks.find((c) => c.id === k)).filter(Boolean).map((c) => (
                    <tr key={c.id} className={c.id === "result" ? "strong" : undefined}>
                      <td data-label={t("adm.f4.jr.col.account")}>{t(`adm.f4.jr.check.${c.id}`)}</td>
                      <td data-label={t("adm.f4.jr.cmp.journal")} className="r num"><Money v={c.journal} dim={q.dim} /></td>
                      <td data-label={t("adm.f4.jr.cmp.statement")} className="r num"><Money v={c.statement} dim={q.dim} /></td>
                      <td data-label={t("adm.f4.jr.cmp.diff")} className="r num"><Money v={c.diff} tone={Math.abs(c.diff) > 0.005 ? "neg" : "muted"} dim={q.dim} /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Section>

          <Section title={t("adm.f4.jr.byAccount")} icon="clipboard" flush collapsible defaultOpen={false} rememberAs="journal.accounts">
            <div className="adm-table-wrap">
              <table className="adm-table dense responsive f4-table" data-testid="jr-accounts">
                <thead><tr><th>{t("adm.f4.jr.col.account")}</th><th className="r">{t("adm.f4.jr.col.debit")}</th><th className="r">{t("adm.f4.jr.col.credit")}</th></tr></thead>
                <tbody>
                  {d.by_account.map((a) => (
                    <tr key={a.code}>
                      <td data-label={t("adm.f4.jr.col.account")}>{a.code} · {accName(a)}</td>
                      <td data-label={t("adm.f4.jr.col.debit")} className="r num">{a.debit ? <Money v={a.debit} dim={q.dim} /> : <span className="muted">—</span>}</td>
                      <td data-label={t("adm.f4.jr.col.credit")} className="r num">{a.credit ? <Money v={a.credit} dim={q.dim} /> : <span className="muted">—</span>}</td>
                    </tr>
                  ))}
                </tbody>
                <tfoot><tr><td data-label={t("adm.f4.jr.col.account")}>{t("adm.f4.jr.total")}</td><td data-label={t("adm.f4.jr.col.debit")} className="r num"><Money v={d.totals.debit} dim={q.dim} /></td><td data-label={t("adm.f4.jr.col.credit")} className="r num"><Money v={d.totals.credit} dim={q.dim} /></td></tr></tfoot>
              </table>
            </div>
          </Section>

          <Section title={t("adm.f4.jr.entries")} subtitle={tPlural(t, "adm.f4.jr.linesN", d.lines.length)} icon="receipt" flush>
            {d.lines.length === 0 ? <EmptyState compact icon="receipt" title={t("adm.f4.jr.empty")} /> : (
              <div data-testid="jr-lines">
                <DataTable
                  id="journal-lines" bar={false} cols={lineCols} rows={d.lines} rowKey={(l, i) => i} cards dense
                  rowClass={(l) => (l.kind === "adjustment" ? "warn" : "")}
                  totals={{ debit: d.totals.debit, credit: d.totals.credit }} totalsLabel={t("adm.f4.jr.total")}
                />
              </div>
            )}
          </Section>
        </div>
      )}
    </div>
  );
}

function money(v, lang) {
  return new Intl.NumberFormat(lang === "en" ? "en-US" : "es-US", { style: "currency", currency: "USD" }).format(Number(v) || 0);
}
