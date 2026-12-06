// ─────────────────────────────────────────────────────────────────────────────
// ReceivablesAging.jsx — «Antigüedad de cobros» (F4 · FC-2).
//
// Dónde se usa: pestaña `receivablesaging` (grupo «Trabajo», junto a Cobros pendientes). La ven todos los roles que ven
// Cobros pendientes, cada uno sobre SUS tiendas; las aseguradoras solo las ve quien gestiona la tienda (dueño y encargado).
//
// Qué enseña: lo que los pacientes todavía deben, repartido por días desde la venta (0–30, 31–60, 61–90 y más de 90), por
// tienda y por paciente, y aparte lo que deben las aseguradoras (reclamaciones pendientes o enviadas). Es SOLO LECTURA y no
// calcula dinero nuevo: reparte en tramos los mismos saldos de «Cobros pendientes» y de «Dinero en la calle»; la franja
// «Cuadra ✔» lo demuestra con la prueba que manda el servidor (`check`).
//
// Qué lee: GET /admin/finance/receivables-aging?store=<id|all>[&from&to] (lib/receivables-aging.ts). Por defecto son TODOS
// los saldos abiertos al día de hoy (la cifra que coincide con Cobros pendientes); la ficha «Solo ventas del período» limita
// a las ventas hechas en el período de la barra y entonces también se compara con el «Por cobrar» del Ejecutivo.
// Tienda y período salen de la barra global; PDF · Excel · CSV se registran en ella (useRegisterExport).
//
// Reglas del programa: useAdminQuery (nada de ceros mientras carga, dato anterior atenuado, error con «Reintentar»),
// Money/Pct y tPlural de ui/, mismas claves en es y en (parts/finance-f4.js).
// ─────────────────────────────────────────────────────────────────────────────
// ── Mapa del módulo (FD · 6-dic-2026) ──
// Pantalla: pestaña `receivablesaging` (Antigüedad de cobros) · grupo Mi trabajo · todos los roles
// Lee: GET /admin/finance/receivables-aging (rutas detectadas en el código; las de lectura pasan por
//      useAdminQuery/adminCache)
// Usa: GlobalFilterBar.jsx, StoreFilter.jsx, periodStore.js, ui/index.js, i18n/LanguageContext.jsx
// Estilos: f4-reports.css
// Lo usan: AdminDashboard.jsx
// Regla: Antigüedad de saldos: 0–30, 31–60, 61–90 y +90 días; su total es el «Por cobrar» de Cobros pendientes.
import { useCallback, useMemo, useState } from "react";
import { useLang } from "../i18n/LanguageContext.jsx";
import { useStoreFilter } from "./StoreFilter.jsx";
import { usePeriodFilter } from "./periodStore.js";
import { menuHandlers, useRegisterExport } from "./GlobalFilterBar.jsx";
import { Badge, Chip, EmptyState, ErrorState, KpiRow, Money, PageHeader, Section, Skeleton, fmtDay, fmtRangeLabel, tPlural, useAdminQuery, usePhone } from "./ui/index.js";
import "./f4-reports.css";

const BUCKETS = ["d0_30", "d31_60", "d61_90", "d90_plus"];
const SHOW = 25; // F11: 25 pacientes (12 en teléfono) y «Ver más» para el resto
const SHOW_PHONE = 12;
const usd = (cents) => (Number(cents) || 0) / 100;

/** ¿Tiene sentido pedirlo? Todos los roles que ven Cobros pendientes (el servidor decide qué tiendas). */
export default function ReceivablesAging({ me }) {
  const { t, lang } = useLang();
  const sf = useStoreFilter(me);
  const per = usePeriodFilter();
  const phone = usePhone();
  const SHOWN = phone ? SHOW_PHONE : SHOW;
  const [byPeriod, setByPeriod] = useState(false);
  const [showAll, setShowAll] = useState({});
  const store = sf.isAll ? "all" : sf.establishmentId || "all";
  const q = useAdminQuery("/admin/finance/receivables-aging", {
    params: { store, from: byPeriod ? per.from : "", to: byPeriod ? per.to : "" },
    ttl: 60_000,
  });
  const d = q.data;
  const stores = d?.patients?.by_store || [];
  const codeOf = useCallback((id) => stores.find((s) => s.store_id === id)?.code || (d?.insurers?.by_store || []).find((s) => s.store_id === id)?.code || id, [stores, d]);
  const bucketLabel = (k) => t(`adm.f4.ag.b.${k}`);
  const noAccess = q.status === "error" && /forbidden_store|403/.test(String(q.error?.message || q.error?.reason || q.error || ""));

  // ── PDF · Excel · CSV desde la barra global ──
  const report = useCallback(() => {
    if (!d) return null;
    const bucketCols = BUCKETS.map((k) => ({ header: bucketLabel(k), key: k, type: "money", width: 14 }));
    const rowOf = (name, g, extra = {}) => ({ name, ...extra, total: usd(g.total_cents), count: g.count, ...Object.fromEntries(BUCKETS.map((k) => [k, usd(g.buckets[k].cents)])) });
    const section = (title, sec, who) => ({
      title, sheet: title,
      cols: [{ header: who, key: "name", width: 28 }, { header: t("adm.f4.ag.col.store"), key: "stores", width: 12 }, { header: t("adm.f4.ag.col.oldest"), key: "oldest", type: "int", width: 10 }, ...bucketCols, { header: t("adm.f4.ag.col.total"), key: "total", type: "money", width: 14 }, { header: t("adm.f4.ag.col.count"), key: "count", type: "int", width: 8 }],
      rows: sec.rows.map((r) => rowOf(r.name || t("adm.f4.ag.noName"), r, { stores: r.store_ids.map(codeOf).join(", "), oldest: r.oldest_days })),
      totals: { ...rowOf("", sec), name: t("adm.f4.ag.rowTotal") },
    });
    return {
      title: t("adm.f4.ag.exportTitle"),
      subtitle: `${t("adm.f4.ag.asof", { d: fmtDay(d.asof, { lang }) })} · ${sf.isAll ? t("adm.theme.allStores") : stores.find((s) => s.store_id === store)?.code || store}${d.period ? ` · ${d.period.from} → ${d.period.to}` : ""}`,
      period: byPeriod ? { from: per.from, to: per.to } : undefined,
      kpis: [
        { label: t("adm.f4.ag.total"), value: Money_text(d.patients.total_cents, lang) },
        ...BUCKETS.map((k) => ({ label: bucketLabel(k), value: Money_text(d.patients.buckets[k].cents, lang) })),
      ],
      summaries: [],
      tables: [
        { title: t("adm.f4.ag.byStore"), sheet: t("adm.f4.ag.byStore"), cols: [{ header: t("adm.f4.ag.col.store"), key: "name", width: 24 }, ...bucketCols, { header: t("adm.f4.ag.col.total"), key: "total", type: "money", width: 14 }, { header: t("adm.f4.ag.col.count"), key: "count", type: "int", width: 8 }], rows: d.patients.by_store.map((s) => rowOf(`${s.code} · ${s.name}`, s)), totals: { ...rowOf("", d.patients), name: t("adm.f4.ag.rowTotal") } },
        { ...section(t("adm.f4.ag.byPatient"), d.patients, t("adm.f4.ag.col.name")), main: true },
        ...(d.insurers ? [section(t("adm.f4.ag.byPayer"), d.insurers, t("adm.f4.ag.col.payer"))] : []),
      ],
      landscape: true,
      lang,
      t,
      filename: `antiguedad-cobros-${d.asof}`,
    };
  }, [d, lang, t, store, sf.isAll, stores, byPeriod, per.from, per.to]); // eslint-disable-line react-hooks/exhaustive-deps
  useRegisterExport(d ? menuHandlers({ report, title: t("adm.f4.ag.exportTitle"), name: "antiguedad-cobros" }) : null);

  const meta = (
    <>
      <Chip label={t("adm.ux.store")} value={sf.isAll ? t("adm.theme.allStores") : stores.find((s) => s.store_id === store)?.code || t("adm.theme.current")} />
      {d && <Chip label={t("adm.f4.ag.asofShort")} value={fmtDay(d.asof, { lang })} />}
      <Chip label={t("adm.ux.period")} value={byPeriod ? fmtRangeLabel(per.from, per.to, { lang }) : t("adm.f4.ag.allOpen")} selected={byPeriod} onClick={() => setByPeriod((v) => !v)} title={t("adm.f4.ag.periodNote", { from: per.from, to: per.to })} />
    </>
  );

  if (noAccess) return <EmptyState icon="lock" title={t("adm.f4.ag.noAccess")} />;

  return (
    <div className="adm-section f4-root" data-testid="receivables-aging">
      <PageHeader icon="clock" title={t("adm.tab.receivablesaging")} subtitle={t("adm.f4.ag.sub")} help={{ title: t("adm.tab.receivablesaging"), body: t("adm.f4.ag.help") }} meta={meta} />
      {q.loading && <><Skeleton kind="kpi" count={5} /><Skeleton kind="row" rows={5} /></>}
      {q.status === "error" && !noAccess && <ErrorState error={q.error} onRetry={q.retry} title={/report_too_large|413/.test(String(q.error?.message || q.error?.reason || "")) ? t("adm.f4.ag.tooLarge") : undefined} />}
      {q.stale && <ErrorState stale compact onRetry={q.retry} />}
      {d && (
        <div className={q.dim ? "ux-dim" : undefined} aria-busy={q.refreshing || undefined}>
          <KpiRow
            more={false}
            label={t("adm.f4.ag.byBucket")}
            items={[
              { key: "total", label: t("adm.f4.ag.total"), value: <Money v={d.patients.total_cents} cents dim={q.dim} />, hint: tPlural(t, "adm.f4.ag.salesN", d.patients.count), tone: "accent" },
              ...BUCKETS.map((k) => ({ key: k, label: bucketLabel(k), value: <Money v={d.patients.buckets[k].cents} cents dim={q.dim} />, hint: tPlural(t, "adm.f4.ag.salesN", d.patients.buckets[k].count), tone: k === "d90_plus" && d.patients.buckets[k].cents > 0 ? "neg" : "none" })),
            ]}
          />
          <Check d={d} t={t} lang={lang} />

          {d.patients.by_store.length > 1 && (
            <Section title={t("adm.f4.ag.byStore")} icon="store" flush collapsible defaultOpen>
              <AgingTable
                first={t("adm.f4.ag.col.store")} rows={d.patients.by_store.map((s) => ({ key: s.store_id, name: <b>{s.code} · <span className="muted">{s.name}</span></b>, g: s }))}
                total={d.patients} t={t} bucketLabel={bucketLabel} dim={q.dim} testid="ag-by-store"
              />
            </Section>
          )}

          <Section title={t("adm.f4.ag.byPatient")} subtitle={tPlural(t, "adm.f4.ag.patientsN", d.patients.rows.length)} icon="user" flush>
            {d.patients.rows.length === 0 ? <EmptyState compact icon="checkCircle" title={t("adm.f4.ag.empty")} /> : (
              <AgingTable
                first={t("adm.f4.ag.col.name")} oldest
                rows={(showAll.p ? d.patients.rows : d.patients.rows.slice(0, SHOWN)).map((r) => ({ key: r.key, name: <><b>{r.name || t("adm.f4.ag.noName")}</b><small className="muted">{[r.phone, r.store_ids.map(codeOf).join(", "), r.numbers.slice(0, 3).join(", ") + (r.numbers.length > 3 ? ` +${r.numbers.length - 3}` : "")].filter(Boolean).join(" · ")}</small></>, g: r, oldest: r.oldest_days }))}
                total={d.patients} t={t} bucketLabel={bucketLabel} dim={q.dim} testid="ag-patients"
              />
            )}
            {d.patients.rows.length > SHOWN && !showAll.p && <p className="f4-more"><button type="button" className="ux-btn" onClick={() => setShowAll((s) => ({ ...s, p: true }))}>{t("adm.ux.seeMore", { n: d.patients.rows.length - SHOWN })}</button></p>}
          </Section>

          {d.insurers && (
            <Section title={t("adm.f4.ag.insurers")} subtitle={t("adm.f4.ag.insNote")} icon="wallet" flush>
              <div className="f4-ins-total"><span>{t("adm.f4.ag.insTotal")}</span><b><Money v={d.insurers.total_cents} cents dim={q.dim} /></b><small className="muted">{tPlural(t, "adm.f4.ag.claimsN", d.insurers.count)}</small></div>
              {d.insurers.rows.length === 0 ? <EmptyState compact icon="checkCircle" title={t("adm.f4.ag.insEmpty")} /> : (
                <AgingTable
                  first={t("adm.f4.ag.col.payer")} oldest claims
                  rows={d.insurers.rows.map((r) => ({ key: r.key, name: <><b>{r.name}</b><small className="muted">{r.store_ids.map(codeOf).join(", ")}</small></>, g: r, oldest: r.oldest_days }))}
                  total={d.insurers} t={t} bucketLabel={bucketLabel} dim={q.dim} testid="ag-insurers"
                />
              )}
            </Section>
          )}
        </div>
      )}
    </div>
  );
}

/** «$1,234.50» en texto plano (para los KPI del informe exportado). */
function Money_text(cents, lang) {
  return new Intl.NumberFormat(lang === "en" ? "en-US" : "es-US", { style: "currency", currency: "USD" }).format(usd(cents));
}

/** La prueba de igualdad que manda el servidor: con Cobros pendientes / «Dinero en la calle» y, con período, con el Ejecutivo. */
function Check({ d, t, lang }) {
  const c = d.check;
  if (!c) return null;
  const fmt = (cents) => Money_text(cents, lang);
  return (
    <div className={`f4-check adm-noprint ${c.on_street_ok && c.executive_ok !== false ? "" : "bad"}`} role="status" data-testid="ag-check">
      {c.on_street_ok
        ? <><Badge tone="ok" icon="checkCircle">{t("adm.rec.ok")}</Badge><span>{t("adm.f4.ag.checkOk", { v: fmt(c.on_street_cents) })}</span></>
        : <><Badge tone="bad" icon="alert">{t("adm.rec.notOk")}</Badge><span>{t("adm.f4.ag.checkBad", { a: fmt(d.patients.total_cents), b: fmt(c.on_street_cents) })}</span></>}
      {c.executive_ok === true && <span className="f4-check-line"><Badge tone="ok" icon="checkCircle">{t("adm.rec.ok")}</Badge> {t("adm.f4.ag.execOk", { v: fmt(c.executive_cents) })}</span>}
      {c.executive_ok === false && <span className="f4-check-line"><Badge tone="warn" icon="alert">{t("adm.rec.notOk")}</Badge> {t("adm.f4.ag.execBad", { v: fmt(c.executive_cents) })}</span>}
    </div>
  );
}

/** La tabla de tramos (una fila por tienda, paciente o aseguradora) con su total. */
function AgingTable({ first, rows, total, t, bucketLabel, dim, oldest = false, claims = false, testid }) {
  return (
    <div className="adm-table-wrap">
      <table className="adm-table dense responsive f4-table" data-testid={testid}>
        <thead>
          <tr>
            <th>{first}</th>
            {oldest && <th className="r">{t("adm.f4.ag.col.oldest")}</th>}
            {BUCKETS.map((k) => <th key={k} className="r">{bucketLabel(k)}</th>)}
            <th className="r">{t("adm.f4.ag.col.total")}</th>
            <th className="r">{claims ? t("adm.f4.ag.col.claims") : t("adm.f4.ag.col.count")}</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.key}>
              <td data-label={first}>{r.name}</td>
              {oldest && <td data-label={t("adm.f4.ag.col.oldest")} className="r num">{tPlural(t, "adm.f4.ag.days", r.oldest)}</td>}
              {BUCKETS.map((k) => <td key={k} data-label={bucketLabel(k)} className="r num">{r.g.buckets[k].cents ? <Money v={r.g.buckets[k].cents} cents dim={dim} /> : <span className="muted">—</span>}</td>)}
              <td data-label={t("adm.f4.ag.col.total")} className="r num"><b><Money v={r.g.total_cents} cents dim={dim} /></b></td>
              <td data-label={t("adm.f4.ag.col.count")} className="r num">{r.g.count}</td>
            </tr>
          ))}
        </tbody>
        <tfoot>
          <tr className="strong">
            <td data-label={first}>{t("adm.f4.ag.rowTotal")}</td>
            {oldest && <td className="r" />}
            {BUCKETS.map((k) => <td key={k} data-label={bucketLabel(k)} className="r num"><Money v={total.buckets[k].cents} cents dim={dim} /></td>)}
            <td data-label={t("adm.f4.ag.col.total")} className="r num"><b><Money v={total.total_cents} cents dim={dim} /></b></td>
            <td data-label={t("adm.f4.ag.col.count")} className="r num">{total.count}</td>
          </tr>
        </tfoot>
      </table>
    </div>
  );
}
