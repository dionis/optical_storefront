// Dónde se usa: pestaña «Aprobaciones» de /admin (dueño y superadmin). Los
// descuentos fuera de límite o bajo el precio mínimo esperan aquí; el email del
// aviso trae ?tab=approvals&approval=<id> para decidir desde el móvil (HU-26).
// F5 (6-dic-2026): migrada a src/admin/ui — PageHeader, KpiRow, DataTable (tarjeta móvil de 3 niveles: tienda ·
// descuento · vendedor/estado/acciones), Badge de estado, Drawer con el detalle (líneas, motivo, nota de decisión),
// Skeleton/ErrorState y useAdminQuery con `fresh` (las aprobaciones NO se sirven de la caché: otro dueño pudo decidir).
// «Aprobar» y «Rechazar» están SIEMPRE visibles en cada fila pendiente y llaman igual que antes:
// decideApproval(id, "approved" | "rejected", nota || null). La tienda la fija el filtro global (StoreFilter)
// y se aplica sobre `establishment_id`; el servidor ya acota por rol.
// Lecturas: GET /admin/pos/discount-approvals?status=pending (siempre completas) y ?status=<decididas> (las más recientes).
// ── Mapa del módulo (FD · 6-dic-2026) ──
// Pantalla: pestaña `approvals` (Aprobaciones) · grupo Mi trabajo · solo dueño y superadmin
// Lee: GET /admin/establishments, /admin/pos/discount-approvals, /admin/team (rutas detectadas en el código; las de
//      lectura pasan por useAdminQuery/adminCache)
// Escribe: POST /admin/pos/discount-approvals/:id/decide (toda escritura invalida la caché por prefijo)
// Usa: DataTable.jsx, StoreFilter.jsx, adminOrders.js, adminStores.js, adminTeam.js, icons.jsx, posApi.js, ui/index.js,
//      components/Feedback.jsx y 1 más
// Estilos: screens.css
// Lo usan: AdminDashboard.jsx
// Regla: Un descuento por encima del límite del rol necesita aprobación del dueño: Aprobar/Rechazar con nota
//        (decideApproval).
import { useEffect, useMemo, useState } from "react";
import { useLang } from "../i18n/LanguageContext.jsx";
import { useFeedback } from "../components/Feedback.jsx";
import Icon from "./icons.jsx";
import { money } from "./adminOrders.js";
import { fetchStores } from "./adminStores.js";
import { fetchTeam } from "./adminTeam.js";
import { decideApproval } from "./posApi.js";
import DataTable from "./DataTable.jsx";
import { useStoreFilter } from "./StoreFilter.jsx";
import { Badge, Drawer, ErrorState, FormRow, KpiRow, Money, PageHeader, Section, detailContext, useAdminQuery } from "./ui/index.js";
import { useDetail } from "./detail/DetailHost.jsx";
import { listCard, plainCard } from "./detail/StatKpi.jsx";
import "./screens.css";

const DECIDED = ["approved", "rejected", "used", "expired"];
const TONE = { pending: "warn", approved: "ok", used: "ok", rejected: "bad", expired: "neutral" };

/** Props: `params` (navegación, `approval` a resaltar) y `me` (GET /admin/team/me) para el filtro de tienda. */
export default function PosApprovals({ params = {}, me }) {
  const { t, lang } = useLang();
  const { toast } = useFeedback();
  const [status, setStatus] = useState("");
  const [notes, setNotes] = useState({});
  const [busy, setBusy] = useState("");
  const [stores, setStores] = useState({});
  const [people, setPeople] = useState({});
  const [detail, setDetail] = useState(null);
  const { storeId, isAll, isWeb } = useStoreFilter(me);
  const dt = useDetail({ me });
  const focus = params.approval || (typeof window !== "undefined" ? new URLSearchParams(window.location.search).get("approval") : null);

  useEffect(() => {
    fetchStores().then((r) => setStores(Object.fromEntries((r.establishments || []).map((s) => [s.id, s])))).catch(() => {});
    fetchTeam().then((r) => setPeople(Object.fromEntries((r.team || []).map((m) => [m.id, m])))).catch(() => {});
  }, []);
  const pq = useAdminQuery("/admin/pos/discount-approvals", { params: { status: "pending" }, fresh: true });
  const dq = useAdminQuery("/admin/pos/discount-approvals", { params: { status }, fresh: true });
  const rows = useMemo(() => {
    const seen = new Set();
    return [...(pq.data?.approvals || []), ...(dq.data?.approvals || [])].filter((a) => (seen.has(a.id) ? false : (seen.add(a.id), true)));
  }, [pq.data, dq.data]);
  const loading = pq.loading || dq.loading;
  const failed = pq.status === "error" || dq.status === "error";
  const load = () => Promise.all([pq.refresh(), dq.refresh()]);

  const decide = async (a, decision) => {
    setBusy(a.id);
    try {
      await decideApproval(a.id, decision, notes[a.id] || null);
      toast({ tone: "success", title: t(decision === "approved" ? "adm.pos.approvals.approvedToast" : "adm.pos.approvals.rejectedToast") });
      setDetail(null);
      load();
    } catch (e) { toast({ tone: "error", title: t(e.message) }); } finally { setBusy(""); }
  };
  const who = (id) => people[id]?.seller_code || [people[id]?.first_name, people[id]?.last_name].filter(Boolean).join(" ") || people[id]?.email || "…";
  const m = (v) => money(v, "usd", lang);
  const fmtWhen = (v) => new Date(v).toLocaleString(lang === "en" ? "en-US" : "es-US");
  const storeName = (id) => (stores[id] ? `${stores[id].code} · ${stores[id].name}` : "…");

  // La tienda online no pide descuentos: con ella elegida se enseñan todas.
  const visible = useMemo(() => (isAll || isWeb ? rows : rows.filter((a) => a.establishment_id === storeId)), [rows, storeId, isAll, isWeb]);
  const pending = visible.filter((a) => a.status === "pending");
  const decided = visible.filter((a) => a.status !== "pending" && (!status || a.status === status));
  const oldest = pending.length ? pending.reduce((o, a) => (a.created_at < o.created_at ? a : o)) : null;
  const sum = (list) => list.reduce((s, a) => s + (Number(a.total) || 0), 0);
  const noData = loading || failed;
  const open = detail ? rows.find((a) => a.id === detail) : null;
  // Llegó por el enlace del correo (?approval=<id>): en cuanto la lista trae esa aprobación se abre su detalle, una sola vez.
  const [linked, setLinked] = useState(false);
  useEffect(() => { if (focus && !linked && rows.some((a) => a.id === focus)) { setLinked(true); setDetail(focus); } }, [focus, linked, rows]);

  const actions = (a) => (a.status === "pending" ? (
    <span className="cash-row-actions">
      <button type="button" className="btn-xs primary" disabled={busy === a.id} onClick={() => decide(a, "approved")}><Icon name="check" size={12} /> {t("adm.pos.approvals.approve")}</button>
      <button type="button" className="btn-xs" disabled={busy === a.id} onClick={() => decide(a, "rejected")}><Icon name="close" size={12} /> {t("adm.pos.approvals.reject")}</button>
    </span>
  ) : null);
  const cols = [
    { key: "store", header: t("adm.tbl.store"), get: (a) => storeName(a.establishment_id), essential: true, width: 22, level: 1 },
    { key: "discount_pct", header: t("adm.pos.approvals.discount"), type: "pct", essential: true, width: 9, level: 2, render: (a) => <b>{a.discount_pct} %</b> },
    { key: "seller", header: t("adm.pos.approvals.seller"), get: (a) => who(a.requested_by), essential: true, width: 14, level: 3 },
    { key: "limit", header: t("adm.pos.approvals.limit"), get: (a) => (a.limit_pct == null ? t("adm.pos.price.noLimit") : `${a.limit_pct} %`), width: 10, level: 0 },
    { key: "list", header: t("adm.pos.price.listTotal"), type: "money", width: 11, level: 0 },
    { key: "total", header: t("adm.pos.approvals.total"), type: "money", essential: true, width: 11, level: 3 },
    { key: "created_at", header: t("adm.scr.oldest"), type: "datetime", essential: true, width: 16, level: 3 },
    { key: "status", header: t("adm.pos.sales.status"), get: (a) => t(`adm.pos.approval.status.${a.status}`), essential: true, width: 12, level: 3, render: (a) => <><Badge tone={TONE[a.status] || "neutral"} dot>{t(`adm.pos.approval.status.${a.status}`)}</Badge>{a.below_minimum && <small className="pos-flag"> {t("adm.pos.approval.belowMin")}</small>}</> },
    { key: "act", header: t("adm.cd.act"), type: "action", always: true, align: "r", level: 3, render: (a) => actions(a) },
  ];
  // F15 · las dos primeras tarjetas listan las solicitudes pendientes que esta pantalla ya tiene en memoria (la lectura «pending» viene siempre entera):
  // «Pendientes» es un CONTEO (una fila = una solicitud) y «Total» la suma del total de cada una. «Más antigua» es una fecha: sin desglose, con su porqué.
  const dCtx = `${isAll || isWeb ? t("adm.ex.scope.all") : storeName(storeId)} · ${t("adm.d.ctx.screen")}`;
  const pendingCard = (id, title, figure, o) => listCard(dt, {
    id, icon: id === "n" ? "hand" : "dollar", title, figure, context: dCtx, full: undefined, rows: pending, rowKey: (a) => a.id, listTitle: t("adm.scr.pending"), emptyTitle: t("adm.pos.approvals.empty"), ...o,
    cols: [
      { key: "s", label: t("adm.tbl.store"), cell: (a) => <b>{storeName(a.establishment_id)}</b> },
      { key: "w", label: t("adm.pos.approvals.seller"), cell: (a) => who(a.requested_by) },
      { key: "d", label: t("adm.pos.approvals.discount"), align: "r", cell: (a) => `${a.discount_pct} %` },
      { key: "v", label: t("adm.pos.approvals.total"), align: "r", cell: (a) => <Money v={Number(a.total) || 0} /> },
    ],
  });
  const tableOf = (list, id, empty, totals) => (
    <DataTable id={id} cols={cols} rows={list} rowKey="id" cards dense loading={loading} skeleton refreshing={pq.dim || dq.dim}
      totals={list.length ? totals : undefined} totalsLabel={t("adm.tbl.total")} defaultSort={{ key: "created_at", dir: id === "appr-pending" ? "asc" : "desc" }}
      onRowClick={(a) => setDetail(a.id)} rowTitle={t("adm.sd.openHint")} rowClass={(a) => (a.id === focus ? "focus" : "")} emptyText={empty} emptyIcon="checkCircle" />
  );

  const statusSelect = (
    <select className="scr-inline-select" value={status} onChange={(e) => setStatus(e.target.value)} aria-label={t("adm.pos.sales.status")} title={t("adm.pos.sales.status")}>
      <option value="">{t("adm.scr.decidedAll")}</option>
      {DECIDED.map((s) => <option key={s} value={s}>{t(`adm.pos.approval.status.${s}`)}</option>)}
    </select>
  );

  return (
    <div className="adm-section pos">
      <PageHeader title={t("adm.tab.approvals")} icon="hand" subtitle={t("adm.pos.approvals.sub")} />
      {failed && <ErrorState error={pq.error || dq.error} onRetry={load} />}
      <KpiRow loading={loading} dim={pq.dim || dq.dim} more={false} label={t("adm.tab.approvals")} items={noData ? [
        { key: "n", label: t("adm.scr.pending"), value: "—", tone: "none", size: "lg" },
        { key: "t", label: t("adm.scr.total"), value: "—" },
        { key: "o", label: t("adm.scr.oldest"), value: "—" },
      ] : [
        { key: "n", label: t("adm.scr.pending"), value: pending.length, tone: pending.length ? "warn" : "none", size: "lg", ...pendingCard("n", t("adm.scr.pending"), String(pending.length), { count: "adm.d.unit.requests", raw: pending.length, figures: pending.map(() => 1), how: t("adm.d.how.ap.count") }) },
        { key: "t", label: t("adm.scr.total"), value: m(sum(pending)), ...pendingCard("t", t("adm.scr.total"), m(sum(pending)), { raw: sum(pending), figures: pending.map((a) => Number(a.total) || 0), how: t("adm.d.how.ap.total") }) },
        { key: "o", label: t("adm.scr.oldest"), value: oldest ? fmtWhen(oldest.created_at) : "—", ...plainCard(dt, { id: "o", icon: "clock", title: t("adm.scr.oldest"), figure: oldest ? fmtWhen(oldest.created_at) : "—", context: dCtx, how: t("adm.d.how.ap.oldest"), why: t("adm.d.why.ap.oldest") }) },
      ]} />
      {dt.render()}
      <Section title={t("adm.scr.pending")} icon="hand" level={3}>{tableOf(pending, "appr-pending", t("adm.pos.approvals.empty"), { total: sum(pending), list: pending.reduce((s, a) => s + (Number(a.list) || 0), 0) })}</Section>
      <Section title={t("adm.scr.decided")} icon="history" level={3} actions={statusSelect}
        summary={DECIDED.map((s) => { const n = visible.filter((a) => a.status === s).length; return n ? <Badge key={s} tone={TONE[s]}>{t(`adm.pos.approval.status.${s}`)} · {n}</Badge> : null; })}>
        {tableOf(decided, "appr-decided", t("adm.pos.approvals.empty"), { total: sum(decided) })}
      </Section>

      <Drawer open={Boolean(open)} onClose={() => setDetail(null)} title={open ? `${storeName(open.establishment_id)} · ${open.discount_pct} %` : ""} subtitle={open ? <Badge tone={TONE[open.status] || "neutral"} dot>{t(`adm.pos.approval.status.${open.status}`)}</Badge> : null}
        footer={open && open.status === "pending" ? <>
          <button type="button" className="ux-btn" disabled={busy === open.id} onClick={() => decide(open, "rejected")}><Icon name="close" size={14} /> {t("adm.pos.approvals.reject")}</button>
          <button type="button" className="ux-btn primary" disabled={busy === open.id} onClick={() => decide(open, "approved")}><Icon name="check" size={14} /> {t("adm.pos.approvals.approve")}</button></> : null}>
        {open && (
          <div className={`pos-appr-card ${open.id === focus ? "focus" : ""}`}>
            <dl className="pos-totals">
              <dt>{t("adm.pos.approvals.seller")}</dt><dd>{who(open.requested_by)}</dd>
              <dt>{t("adm.pos.approvals.limit")}</dt><dd>{open.limit_pct == null ? t("adm.pos.price.noLimit") : `${open.limit_pct} %`}</dd>
              <dt>{t("adm.pos.price.listTotal")}</dt><dd>{m(open.list)}</dd>
              <dt>{t("adm.pos.approvals.total")}</dt><dd><b>{m(open.total)}</b></dd>
            </dl>
            {open.below_minimum && <div className="adm-demo-banner">{t("adm.pos.approval.belowMin")}</div>}
            <ul className="pos-appr-lines">{(open.lines || []).map((l, i) => <li key={i}>{l.title || t("adm.pos.own.tag")} · {m(l.list)}</li>)}</ul>
            {open.reason && <p><i>“{open.reason}”</i></p>}
            <small className="muted">{fmtWhen(open.created_at)} · {t("adm.pos.approvals.expires", { date: fmtWhen(open.expires_at) })}</small>
            {open.status === "pending" && (
              <FormRow label={t("adm.pos.approvals.note")}><input value={notes[open.id] || ""} onChange={(e) => setNotes((n) => ({ ...n, [open.id]: e.target.value }))} /></FormRow>
            )}
            {open.decision_note && <small className="muted">{t("adm.pos.approvals.decisionNote")}: {open.decision_note}</small>}
          </div>
        )}
      </Drawer>
    </div>
  );
}
