// ─────────────────────────────────────────────────────────────────────────────
// Reconcile.jsx — «Cuadre»: ¿dan lo mismo todas las pantallas del dinero? (FC-1)
//
// Dónde se usa
//   · <ReconcileBand> va en el Ejecutivo: una franja discreta «Cuadra ✔» o «No
//     cuadra ✖ (ver)» que responde a la pregunta del dueño sin pedirle que abra nada.
//   · <Reconcile> (default) es la pestaña «Cuadre» (grupo Resumen del menú): la tabla
//     completa de cada camino, sus diferencias, el desglose por tienda, lo que está
//     exento o apagado y una explicación en lenguaje llano.
//
// Qué lee
//   GET /admin/finance/reconcile?from&to[&store] (solo lectura, T18). Calcula el
//   MISMO período por cada camino de la contabilidad:
//     · orders   «Ficha por pedido»: la hoja de costos de cada pedido, sumada
//                (la que ven Rentabilidad, Pedidos y la ficha del POS).
//     · insights «Analítica»: lo que enseña el Ejecutivo (líneas de venta).
//     · ledger   «Libro»: el estado de resultados; solo existe si el período son
//                meses completos (si no, se dice, no se inventa).
//   `differences` = camino − analítica, en dólares, y `ok` solo es true si TODAS
//   valen cero al centavo. La analítica es la referencia.
//
// Quién lo ve
//   Quien puede ver costos en el servidor (costScope: costs.view / costs.manage o
//   administrador). El panel lo muestra solo a dueño y superadmin (me.is_admin):
//   a un supervisor sin ese permiso la ruta le daría 403, así que ni se le pide.
//
// Reglas del programa (PROGRAMA-PANEL.md): useAdminQuery (nada de ceros mientras
// carga, dato anterior atenuado, error con «Reintentar»), Money/Pct de ui/, y las
// mismas claves de i18n en es y en (parts/shell.js).
//
//   <ReconcileBand me={me} go={go} />      // franja del Ejecutivo
//   <ReconcileBand me={me} go={go} over={{ from, to, store }} />   // F4: la misma franja sobre la ventana de OTRA pantalla
//                                          (Resultado por tienda, Rentabilidad, Estado mensual)
//   <Reconcile me={me} />                  // la pestaña
//   F12: <ReconcileBadge me={me} onOpen={…} /> (distintivo de la cabecera del Ejecutivo) y <ReconcileSummary me={me} /> (cuerpo de su
//   ventana de detalle); <FiguresTable d q /> es la tabla «cifra por cifra» de la pestaña, compartida.
// ─────────────────────────────────────────────────────────────────────────────
// F11b (6-dic-2026): «Cifra por cifra», «Por tienda» y lo exento son secciones plegables; en teléfono nacen cerradas (el veredicto «Cuadra» queda en la cabecera) y en escritorio abiertas.
// ── Mapa del módulo (FD · 6-dic-2026 · F11b) ──
// Pantalla: pestaña `reconcile` (Cuadre) · grupo Resumen · solo dueño y superadmin (más la franja «Cuadra ✔» del
//           Ejecutivo)
// Lee: GET /admin/finance/reconcile (rutas detectadas en el código; las de lectura pasan por useAdminQuery/adminCache)
// Usa: StoreFilter.jsx, icons.jsx, periodStore.js, ui/format.js, ui/index.js, i18n/LanguageContext.jsx
// Estilos: reconcile.css
// Lo usan: AdminDashboard.jsx, Costs.jsx, ExecutiveHub.jsx, detail/bodies/ExecBodies.jsx, StoreCosts.jsx, StoreMonthStatement.jsx
// Regla: Juez de la cascada: GET /admin/finance/reconcile compara Ejecutivo, pedidos y libro al centavo. Solo dueño y
//        superadmin.
import { useMemo } from "react";
import { useLang } from "../i18n/LanguageContext.jsx";
import { useStoreFilter } from "./StoreFilter.jsx";
import { usePeriodFilter } from "./periodStore.js";
import { Badge, EmptyState, ErrorState, Money, PageHeader, Section, Skeleton, useAdminQuery, usePhone } from "./ui/index.js";
import { fmtDay } from "./ui/format.js";
import Icon from "./icons.jsx";
import "./reconcile.css";

/** Quién puede pedir el cuadre: dueño y superadmin (la ruta además exige costos). */
export const canSeeReconcile = (me) => !me || me.is_admin !== false;

/** La lectura del cuadre para el período y la tienda globales. `enabled` false = no pide nada. */
export function useReconcile(me, { enabled = true, over = null } = {}) {
  const sf = useStoreFilter(me);
  const period = usePeriodFilter();
  // F4: una pantalla que lee OTRA ventana que la de la barra (Resultado por tienda lee el mes entero) pasa la suya (`over`):
  // la banda debe juzgar lo mismo que la pantalla enseña.
  const from = over?.from || period.from;
  const to = over?.to || period.to;
  const store = over && "store" in over ? over.store : sf.isAll ? "" : sf.storeId;
  const q = useAdminQuery("/admin/finance/reconcile", {
    params: { from, to, store },
    enabled: enabled && canSeeReconcile(me),
    ttl: 60_000,
  });
  return { ...q, from, to, sf };
}

/** Las cifras que compara el servidor (lib `flat`), en el orden de la cascada, con su clave de nombre. */
const FIGURES = [
  { key: "gross", label: "adm.rec.f.gross", pick: (w) => w.gross },
  { key: "tax", label: "adm.rec.f.tax", pick: (w) => w.tax },
  { key: "net", label: "adm.cb.net", pick: (w) => w.net, strong: true },
  { key: "cogs", label: "adm.ex.kpi.cost", pick: (w) => w.cogs },
  { key: "per_sale_total", label: "adm.rec.f.perSale", pick: (w) => w.per_sale_total, sub: true },
  { key: "frame_skipped", label: "adm.rec.f.frameSkipped", pick: (w) => w.frame_cost_skipped, sub: true },
  { key: "gross_profit", label: "adm.cb.grossProfit", pick: (w) => w.gross_profit, strong: true },
  { key: "seller_commission", label: "adm.rec.f.commission", pick: (w) => w.variable?.seller_commission },
  { key: "payment_fee", label: "adm.rec.f.fee", pick: (w) => w.variable?.payment_fee },
  { key: "contribution", label: "adm.cb.contribution", pick: (w) => (w.contribution == null ? null : Number(w.contribution) + Number(w.variable?.manual || 0)), strong: true },
];

/** Reglas de porcentaje (reservas…) que aparezcan en algún camino: una fila cada una. */
function ruleRows(paths) {
  const seen = new Map();
  for (const w of Object.values(paths || {})) for (const r of w?.variable?.percent_rules || []) if (!seen.has(r.key)) seen.set(r.key, r.label || r.key);
  return [...seen].map(([key, label]) => ({ key: `rule:${key}`, text: label, pick: (w) => (w?.variable?.percent_rules || []).find((r) => r.key === key)?.amount ?? 0 }));
}

/** Franja del Ejecutivo: Cuadra ✔ / No cuadra ✖ (ver). Discreta; nunca bloquea nada. */
export function ReconcileBand({ me, go, over = null }) {
  const { t } = useLang();
  const q = useReconcile(me, { over });
  if (!canSeeReconcile(me)) return null;
  const d = q.data;
  let body;
  if (q.loading) body = <span className="rc-band-txt muted">{t("adm.rec.band.checking")}</span>;
  else if (q.status === "error") {
    body = (
      <>
        <span className="rc-band-txt muted">{t("adm.rec.band.failed")}</span>
        <button type="button" className="rc-link" onClick={q.retry}>{t("adm.ux.retry")}</button>
      </>
    );
  } else if (d) {
    const n = Object.values(d.differences || {}).reduce((a, o) => a + Object.keys(o || {}).length, 0);
    body = d.ok ? (
      <>
        <Badge tone="ok" icon="checkCircle">{t("adm.rec.ok")}</Badge>
        <span className="rc-band-txt muted">{d.whole_months ? t("adm.rec.band.okWhole") : t("adm.rec.band.okPartial")}</span>
        <button type="button" className="rc-link" onClick={() => go?.("reconcile")}>{t("adm.rec.band.see")}</button>
      </>
    ) : (
      <>
        <Badge tone="bad" icon="alert">{t("adm.rec.notOk")}</Badge>
        <span className="rc-band-txt">{t("adm.rec.band.diffs", { n })}</span>
        <button type="button" className="rc-link strong" onClick={() => go?.("reconcile")}>{t("adm.rec.band.view")}</button>
      </>
    );
  } else body = null;
  return (
    <div className={`rc-band adm-noprint ${q.dim ? "ux-dim" : ""} ${d && !d.ok ? "bad" : ""}`} role="status" aria-live="polite" aria-label={t("adm.rec.title")}>
      {body}
    </div>
  );
}

/** Un nombre de tienda legible para una clave de `by_store` (id de tienda, «web» o vacío). */
function useStoreName() {
  const { t } = useLang();
  const { stores } = useStoreFilter(null);
  return (key) => {
    if (!key || key === "none") return t("adm.rec.noStore");
    if (key === "web") return t("adm.theme.online");
    const s = stores.find((x) => x.id === key);
    return s ? [s.code, s.name].filter(Boolean).join(" · ") : key;
  };
}

const PATHS = [
  { id: "orders", name: "adm.rec.p.orders", hint: "adm.rec.p.ordersHint" },
  { id: "insights", name: "adm.rec.p.insights", hint: "adm.rec.p.insightsHint" },
  { id: "ledger", name: "adm.rec.p.ledger", hint: "adm.rec.p.ledgerHint" },
];

/**
 * «Cifra por cifra»: cada cifra de la cascada por los tres caminos (ficha por pedido, analítica, libro) y sus diferencias contra la
 * analítica. La usan la pestaña «Cuadre» y la ventana de detalle del Ejecutivo (F12): una sola tabla.
 * `d` = respuesta de /admin/finance/reconcile; `q` = el resultado de useReconcile (solo para atenuar con `q.dim`).
 */
export function FiguresTable({ d, q }) {
  const { t } = useLang();
  const rows = useMemo(() => [...FIGURES.slice(0, 9), ...ruleRows(d.paths).map((r) => ({ ...r, label: null })), ...FIGURES.slice(9)], [d]);
  const hasLedger = Boolean(d.paths?.ledger);
  const diffOf = (path, key) => Number(d.differences?.[path]?.[key] || 0);
  const cell = (path, row) => {
    const w = d.paths?.[path];
    if (!w) return <span className="muted">—</span>;
    return <Money v={row.pick(w)} dim={q.dim} />;
  };
  const diffCell = (path, row) => {
    if (!d.paths?.[path]) return <span className="muted">—</span>;
    const v = diffOf(path, row.key);
    return <Money v={v} sign tone={v === 0 ? "muted" : "neg"} dim={q.dim} />;
  };
  return (
    <>
      <div className="adm-table-wrap">
        <table className="adm-table dense responsive rc-table">
          <thead>
            <tr>
              <th>{t("adm.rec.col.figure")}</th>
              {PATHS.map((p) => <th key={p.id} className="r" title={t(p.hint)}>{t(p.name)}</th>)}
              <th className="r">{t("adm.rec.col.diffOrders")}</th>
              <th className="r">{t("adm.rec.col.diffLedger")}</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => {
              const bad = Boolean(diffOf("orders", row.key) || diffOf("ledger", row.key));
              return (
                <tr key={row.key} className={`${row.strong ? "strong" : ""} ${row.sub ? "sub" : ""} ${bad ? "bad" : ""}`}>
                  <td data-label={t("adm.rec.col.figure")}>{row.label ? t(row.label) : row.text}{row.sub && <small className="muted"> · {t("adm.rec.insideCost")}</small>}</td>
                  {PATHS.map((p) => <td key={p.id} data-label={t(p.name)} className="r num">{cell(p.id, row)}</td>)}
                  <td data-label={t("adm.rec.col.diffOrders")} className="r num">{diffCell("orders", row)}</td>
                  <td data-label={t("adm.rec.col.diffLedger")} className="r num">{hasLedger ? diffCell("ledger", row) : <span className="muted" title={t("adm.rec.noLedger")}>—</span>}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {!hasLedger && <p className="rc-note"><Icon name="info" size={14} /> {t("adm.rec.noLedger")}</p>}
    </>
  );
}

/**
 * F12 · El distintivo «Cuadra ✔ / No cuadra ✖» de la cabecera del Ejecutivo: una píldora (la franja de una fila desaparece) que abre
 * la ventana de detalle de cuadre (`onOpen`). Mismos datos y misma lectura que <ReconcileBand> (useReconcile). Solo dueño y superadmin.
 */
export function ReconcileBadge({ me, onOpen }) {
  const { t } = useLang();
  const q = useReconcile(me);
  if (!canSeeReconcile(me)) return null;
  const d = q.data;
  const n = d ? Object.values(d.differences || {}).reduce((a, o) => a + Object.keys(o || {}).length, 0) : 0;
  const label = q.loading ? t("adm.rec.band.checking") : q.status === "error" ? t("adm.rec.band.failed") : d ? (d.ok ? t("adm.rec.ok") : t("adm.rec.notOk")) : "…";
  const tone = d ? (d.ok ? "ok" : "bad") : "neutral";
  return (
    <button type="button" className={`rc-badge ux-openable ${tone} ${q.dim ? "ux-dim" : ""} adm-noprint`} onClick={onOpen} aria-haspopup="dialog" data-testid="rc-badge" title={d ? (d.ok ? t(d.whole_months ? "adm.rec.band.okWhole" : "adm.rec.band.okPartial") : t("adm.rec.band.diffs", { n })) : undefined}>
      <Icon name={d ? (d.ok ? "checkCircle" : "alert") : "clock"} size={14} />
      <span>{label}</span>
      <span className="ux-open-hint" aria-hidden="true"><Icon name="arrowUpRight" size={12} /></span>
    </button>
  );
}

/**
 * F12 · El cuerpo de la ventana de cuadre del Ejecutivo: el veredicto, la explicación y «cifra por cifra» (rutas comparadas y
 * diferencias) de la pestaña «Cuadre». Misma lectura que el distintivo (una sola petición).
 */
export function ReconcileSummary({ me }) {
  const { t } = useLang();
  const q = useReconcile(me);
  const d = q.data;
  if (q.loading) return <Skeleton kind="row" rows={6} />;
  if (q.status === "error") return <ErrorState error={q.error} onRetry={q.retry} title={t("adm.rec.failed")} />;
  if (!d) return null;
  return (
    <div className={q.dim ? "ux-dim" : undefined}>
      <div className={`rc-verdict ${d.ok ? "ok" : "bad"}`}>
        <Badge tone={d.ok ? "ok" : "bad"} icon={d.ok ? "checkCircle" : "alert"}>{d.ok ? t("adm.rec.ok") : t("adm.rec.notOk")}</Badge>
        <p>{d.ok ? t("adm.rec.verdictOk") : t("adm.rec.verdictBad")}</p>
      </div>
      {!d.whole_months && <p className="rc-note"><Icon name="info" size={14} /> {t("adm.rec.partial")}</p>}
      <h4 className="rc-sub">{t("adm.rec.figures")}</h4>
      <FiguresTable d={d} q={q} />
      <details className="rc-explain">
        <summary>{t("adm.rec.explainTitle")}</summary>
        <ul>
          <li><b>{t("adm.rec.p.orders")}</b>: {t("adm.rec.p.ordersHint")}</li>
          <li><b>{t("adm.rec.p.insights")}</b>: {t("adm.rec.p.insightsHint")}</li>
          <li><b>{t("adm.rec.p.ledger")}</b>: {t("adm.rec.p.ledgerHint")}</li>
        </ul>
        <p>{t("adm.rec.explainDiff")}</p>
        <p>{t("adm.rec.explainContribution")}</p>
      </details>
    </div>
  );
}

/** La pestaña «Cuadre». */
export default function Reconcile({ me }) {
  const { t, lang } = useLang();
  const phone = usePhone();
  const q = useReconcile(me);
  const nameOf = useStoreName();
  const d = q.data;

  if (!canSeeReconcile(me)) return <EmptyState icon="lock" title={t("adm.rec.noAccess")} hint={t("adm.rec.noAccessHint")} />;

  const meta = <span className="rc-meta">{fmtDay(q.from, { lang })} → {fmtDay(q.to, { lang })} · {q.sf.isAll ? t("adm.theme.allStores") : nameOf(q.sf.storeId)}</span>;

  return (
    <div className="adm-section rc-root">
      <PageHeader title={t("adm.rec.title")} subtitle={t("adm.rec.sub")} help={{ title: t("adm.rec.title"), body: t("adm.rec.help") }} meta={meta} />

      {q.loading && <Skeleton kind="row" rows={6} />}
      {q.status === "error" && <ErrorState error={q.error} onRetry={q.retry} title={t("adm.rec.failed")} />}
      {q.stale && <ErrorState stale compact onRetry={q.retry} />}

      {d && (
        <div className={q.dim ? "ux-dim" : undefined} aria-busy={q.refreshing || undefined}>
          <Section title={t("adm.rec.verdict")} icon={d.ok ? "checkCircle" : "alert"}>
            <div className={`rc-verdict ${d.ok ? "ok" : "bad"}`}>
              <Badge tone={d.ok ? "ok" : "bad"} icon={d.ok ? "checkCircle" : "alert"}>{d.ok ? t("adm.rec.ok") : t("adm.rec.notOk")}</Badge>
              <p>{d.ok ? t("adm.rec.verdictOk") : t("adm.rec.verdictBad")}</p>
            </div>
            {!d.whole_months && <p className="rc-note"><Icon name="info" size={14} /> {t("adm.rec.partial")}</p>}
            <details className="rc-explain">
              <summary>{t("adm.rec.explainTitle")}</summary>
              <ul>
                <li><b>{t("adm.rec.p.orders")}</b>: {t("adm.rec.p.ordersHint")}</li>
                <li><b>{t("adm.rec.p.insights")}</b>: {t("adm.rec.p.insightsHint")}</li>
                <li><b>{t("adm.rec.p.ledger")}</b>: {t("adm.rec.p.ledgerHint")}</li>
              </ul>
              <p>{t("adm.rec.explainDiff")}</p>
              <p>{t("adm.rec.explainContribution")}</p>
            </details>
          </Section>

          <Section title={t("adm.rec.figures")} subtitle={t("adm.rec.figuresSub")} icon="layers" flush collapsible defaultOpen={!phone} rememberAs="reconcile.figures" summary={<Badge tone={d.ok ? "ok" : "bad"} icon={d.ok ? "checkCircle" : "alert"}>{d.ok ? t("adm.rec.ok") : t("adm.rec.notOk")}</Badge>}>
            <FiguresTable d={d} q={q} />
          </Section>

          <ByStore d={d} nameOf={nameOf} q={q} />
          <Exempt d={d} nameOf={nameOf} q={q} />
        </div>
      )}
    </div>
  );
}

/** Desglose por tienda: costo de lo vendido, lo «por venta» y las ventas contadas por cada camino. */
function ByStore({ d, nameOf, q }) {
  const { t, lang } = useLang();
  const phone = usePhone();
  const by = d.by_store || {};
  const pathIds = PATHS.map((p) => p.id).filter((id) => by[id] && Object.keys(by[id]).length);
  const keys = [...new Set(pathIds.flatMap((id) => Object.keys(by[id])))];
  if (!keys.length) return null;
  const count = (v) => (Number(v) || 0).toLocaleString(lang === "en" ? "en-US" : "es-US");
  return (
    <Section title={t("adm.rec.byStore")} subtitle={t("adm.rec.byStoreSub")} icon="store" flush collapsible defaultOpen={!phone} rememberAs="reconcile.bystore">
      <div className="adm-table-wrap">
        <table className="adm-table dense responsive rc-table">
          <thead>
            <tr>
              <th>{t("adm.rec.col.store")}</th>
              {pathIds.map((id) => (
                <th key={id} className="r" colSpan={1}>{t(PATHS.find((p) => p.id === id).name)}<small className="muted"> · {t("adm.ex.kpi.cost")} / {t("adm.rec.col.sales")}</small></th>
              ))}
            </tr>
          </thead>
          <tbody>
            {keys.map((k) => (
              <tr key={k}>
                <td data-label={t("adm.rec.col.store")}><b>{nameOf(k)}</b></td>
                {pathIds.map((id) => {
                  const c = by[id]?.[k];
                  return (
                    <td key={id} data-label={t(PATHS.find((p) => p.id === id).name)} className="r num">
                      {c ? <><Money v={c.cogs} dim={q.dim} /> <small className="muted">· {count(c.sales)}</small></> : <span className="muted">—</span>}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Section>
  );
}

/** Lo exento y lo apagado: por qué dos caminos pueden no coincidir aunque nada esté mal. */
function Exempt({ d, nameOf, q }) {
  const phone = usePhone();
  const { t, lang } = useLang();
  const n = (v) => (Number(v) || 0).toLocaleString(lang === "en" ? "en-US" : "es-US");
  const insBy = d.by_store?.insights || {};
  const exempt = Object.entries(insBy).filter(([, c]) => c && (c.per_sale_exempt_own_frame || c.per_sale_exempt_no_frame || c.frame_cost_skipped));
  const off = Object.entries(d.items_off || {}).filter(([, v]) => v && v.count);
  const sets = d.sets || {};
  return (
    <Section title={t("adm.rec.exempt")} subtitle={t("adm.rec.exemptSub")} icon="info" collapsible defaultOpen={!phone} rememberAs="reconcile.exempt">
      <ul className="rc-list">
        <li>
          <b>{t("adm.rec.sets.board", { n: n(sets.board_orders) })}</b>
          {sets.excluded_count ? <span> · {t("adm.rec.sets.excluded", { n: n(sets.excluded_count) })}</span> : null}
          {sets.truncated ? <span className="rc-warn"> · {t("adm.rec.sets.truncated")}</span> : null}
        </li>
        {exempt.map(([k, c]) => (
          <li key={`e-${k}`}>
            <b>{nameOf(k)}</b>: {t("adm.rec.ex.own", { n: n(c.per_sale_exempt_own_frame) })} · {t("adm.rec.ex.noFrame", { n: n(c.per_sale_exempt_no_frame) })}
            {c.frame_cost_skipped ? <> · {t("adm.rec.ex.skipped", { n: n(c.frame_cost_skipped_sales) })} <Money v={c.frame_cost_skipped} dim={q.dim} /></> : null}
          </li>
        ))}
        {off.map(([k, v]) => (
          <li key={`o-${k}`}>
            <b>{nameOf(k)}</b>: {t("adm.rec.off.items", { n: n(v.count) })} · {t("adm.rec.off.worth")} <Money v={v.monthly_equivalent} dim={q.dim} />
          </li>
        ))}
        {!exempt.length && !off.length && <li className="muted">{t("adm.rec.nothingOff")}</li>}
      </ul>
      <p className="rc-note"><Icon name="info" size={14} /> {t("adm.rec.exemptWhy")}</p>
    </Section>
  );
}
