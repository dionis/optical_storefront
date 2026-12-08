// Dónde se usa: Caja → pestaña «Depósitos» (PosCash.jsx). FC-6 · F5 «Caja y cobros diarios».
// El efectivo que cada cierre contó tiene que llegar al banco: aquí se ve cuánto falta y se registra.
//   · «Efectivo por depositar» — las cajas CERRADAS cuyo efectivo contado no está depositado del todo
//     (sin depósito o con uno menor), la más vieja primero, con «Depositar» siempre visible en la fila.
//   · «Registrar depósito» (cajón) — fecha, importe (lo que falta por defecto), banco y cuenta (texto libre,
//     solo los ÚLTIMOS 4 dígitos), referencia de la papeleta y nota. El servidor guarda también quién lo registró.
//   · «Depósitos del mes» — cada papeleta, con Corregir y, para dueño y superadmin, Anular (con motivo; nada se borra).
//   · «Efectivo contado vs depositado» — el informe del mes por tienda: contado, depositado y diferencia.
// No toca las cifras de la caja: un depósito es un registro (lib/cash-deposit.ts), no un movimiento.
// Lecturas: useAdminQuery con `fresh` (regla T20: caja y cobros no se sirven de la caché). Escrituras: posApi.js.
// Reglas del modelo (qué cuenta como «sin depositar», 0 real vs sin dato): cashModel.js.
// ── Mapa del módulo (FD · 6-dic-2026) ──
// Lee: GET /admin/pos/cash-deposits, /admin/pos/cash-deposits/pending, /admin/pos/cash-deposits/report (rutas detectadas
//      en el código; las de lectura pasan por useAdminQuery/adminCache)
// Escribe: POST /admin/pos/cash-deposits, POST /admin/pos/cash-deposits/:id, POST /admin/pos/cash-deposits/:id/void
//          (toda escritura invalida la caché por prefijo)
// Usa: DataTable.jsx, adminOrders.js, cashModel.js, icons.jsx, posApi.js, ui/dates.js, ui/format.js, ui/index.js,
//      components/Feedback.jsx y 1 más
// Estilos: cash.css
// Lo usan: PosCash.jsx
// Regla: FC-6: papeleta de depósito solo para sesiones CERRADAS; la suma de papeletas activas no puede superar el
//        efectivo contado; no se borran, se anulan con motivo (solo administrador).
import { useMemo, useState } from "react";
import { useLang } from "../i18n/LanguageContext.jsx";
import { useFeedback } from "../components/Feedback.jsx";
import Icon from "./icons.jsx";
import DataTable from "./DataTable.jsx";
import { money } from "./adminOrders.js";
import { createCashDeposit, editCashDeposit, voidCashDeposit } from "./posApi.js";
import { depositState, hasFigure, lastMonths, orDash } from "./cashModel.js";
import { Badge, Drawer, EmptyState, ErrorState, FormRow, KpiRow, Money, Section, Skeleton, useAdminQuery } from "./ui/index.js";
import { useDetail } from "./detail/DetailHost.jsx";
import { listCard } from "./detail/StatKpi.jsx";
import { fmtDay, tPlural } from "./ui/format.js";
import { todayYmd } from "./ui/dates.js";
import "./cash.css";

const errKey = (e) => (e?.reason ? `adm.err.pos.${e.reason}` : e?.message?.startsWith("adm.") ? e.message : "adm.err.pos.generic");
const EMPTY = { amount: "", deposited_on: "", bank: "", account_last4: "", reference: "", note: "" };

/** Props: `ctx` (posContext: tiendas), `isAdmin`, `store` (id de la tienda del filtro global; "" = todas las suyas). */
export default function CashDeposits({ ctx, isAdmin, store }) {
  const { t, lang } = useLang();
  const { toast } = useFeedback();
  const m = (v) => money(v, "usd", lang);
  const [month, setMonth] = useState(() => lastMonths(1)[0]);
  const [form, setForm] = useState(null); // { mode: "new"|"edit", session, deposit?, left }
  const [fields, setFields] = useState(EMPTY);
  const [busy, setBusy] = useState(false);
  const [voiding, setVoiding] = useState(null); // { deposit, reason }
  const storeBy = useMemo(() => new Map((ctx?.stores || []).map((s) => [s.id, s])), [ctx]);
  const code = (id) => storeBy.get(id)?.code || "—";

  const pend = useAdminQuery("/admin/pos/cash-deposits/pending", { params: { store }, fresh: true });
  const dep = useAdminQuery("/admin/pos/cash-deposits", { params: { store, month }, fresh: true });
  const rep = useAdminQuery("/admin/pos/cash-deposits/report", { params: { store, month }, fresh: true });
  const dt = useDetail({});
  const pendingRows = pend.data?.pending || [];
  const deposits = dep.data?.deposits || [];
  const report = rep.data?.report || null;

  const open = (session, deposit) => {
    const left = deposit ? deposit.amount + session.pending : session.pending;
    setFields(deposit
      ? { amount: String(deposit.amount), deposited_on: deposit.deposited_on, bank: deposit.bank, account_last4: deposit.account_last4 || "", reference: deposit.reference || "", note: deposit.note || "" }
      : { ...EMPTY, amount: String(session.pending), deposited_on: todayYmd() });
    setForm({ mode: deposit ? "edit" : "new", session, deposit, left });
  };
  const set = (k) => (e) => setFields((f) => ({ ...f, [k]: k === "amount" ? e.target.value.replace(/[^\d.]/g, "") : k === "account_last4" ? e.target.value.replace(/\D/g, "").slice(0, 4) : e.target.value }));
  const valid = Number(fields.amount) > 0 && fields.bank.trim() && /^\d{4}-\d{2}-\d{2}$/.test(fields.deposited_on);

  const submit = async () => {
    setBusy(true);
    try {
      const body = { amount: fields.amount, deposited_on: fields.deposited_on, bank: fields.bank, account_last4: fields.account_last4 || undefined, reference: fields.reference || undefined, note: fields.note || undefined };
      if (form.mode === "edit") await editCashDeposit(form.deposit.id, body);
      else await createCashDeposit({ session_id: form.session.session_id, ...body });
      toast({ tone: "success", title: t(form.mode === "edit" ? "adm.cd.edited" : "adm.cd.saved") });
      setForm(null);
    } catch (e) { toast({ tone: "error", title: t(errKey(e)) }); } finally { setBusy(false); }
  };
  const doVoid = async () => {
    setBusy(true);
    try { await voidCashDeposit(voiding.deposit.id, voiding.reason.trim()); toast({ tone: "success", title: t("adm.cd.voided") }); setVoiding(null); }
    catch (e) { toast({ tone: "error", title: t(errKey(e)) }); } finally { setBusy(false); }
  };

  const pendingTotal = pend.data ? pend.data.total_pending : null;
  const stateBadge = (r) => {
    const s = depositState(Math.round(r.counted * 100), Math.round(r.deposited * 100));
    return <Badge tone={s === "none" ? "bad" : "warn"} dot>{t(s === "none" ? "adm.cd.state.none" : "adm.cd.state.partial")}</Badge>;
  };

  const pendCols = [
    { key: "store", header: t("adm.tbl.store"), get: (r) => code(r.establishment_id), width: 8, level: 3 },
    { key: "closed_day", header: t("adm.cd.closedOn"), type: "date", essential: true, width: 12, level: 1 },
    { key: "state", header: t("adm.cash.statusCol"), get: (r) => t(depositState(Math.round(r.counted * 100), Math.round(r.deposited * 100)) === "none" ? "adm.cd.state.none" : "adm.cd.state.partial"), render: stateBadge, width: 14, level: 3 },
    { key: "counted", header: t("adm.cash.counted"), type: "money", essential: true, width: 12, level: 3 },
    { key: "deposited", header: t("adm.cd.deposited"), type: "money", essential: true, width: 12, level: 3 },
    { key: "pending", header: t("adm.cd.toDeposit"), type: "money", essential: true, width: 12, level: 2, render: (r) => <b>{m(r.pending)}</b> },
    { key: "approval", header: t("adm.cd.approval"), get: (r) => (r.needs_approval ? t("adm.cd.needsApproval") : ""), hiddenByDefault: true, width: 14, level: 0 },
    { key: "act", header: t("adm.cd.deposit"), type: "action", always: true, align: "r", level: 3, render: (r) => <button type="button" className="btn-xs primary" onClick={() => open(r)}><Icon name="dollar" size={12} /> {t("adm.cd.deposit")}</button> },
  ];
  const depCols = [
    { key: "deposited_on", header: t("adm.cd.date"), type: "date", essential: true, width: 12, level: 1 },
    { key: "store", header: t("adm.tbl.store"), get: (d) => code(d.establishment_id), width: 8, level: 3 },
    { key: "bank", header: t("adm.cd.bank"), essential: true, width: 18, level: 3, render: (d) => <>{d.bank}{d.account_last4 && <small className="muted"> ····{d.account_last4}</small>}</> },
    { key: "reference", header: t("adm.cd.reference"), essential: true, width: 16, level: 3 },
    { key: "amount", header: t("adm.pos.pay.amount"), type: "money", essential: true, width: 12, level: 2, render: (d) => (d.status === "void" ? <s>{m(d.amount)}</s> : <b>{m(d.amount)}</b>) },
    { key: "status", header: t("adm.cash.statusCol"), width: 14, level: 3, get: (d) => (d.status === "void" ? t("adm.cd.voidedTag") : t("adm.cd.active")), render: (d) => (d.status === "void" ? <Badge tone="neutral" title={d.void_reason || ""}>{t("adm.cd.voidedTag")}</Badge> : <Badge tone="ok" dot>{t("adm.cd.active")}</Badge>) },
    { key: "note", header: t("adm.cash.note"), get: (d) => (d.status === "void" ? `${t("adm.cd.voidReason")}: ${d.void_reason || ""}` : d.note || ""), hiddenByDefault: true, width: 30, level: 0 },
    { key: "act", header: "", type: "action", always: true, align: "r", level: 3, render: (d) => (d.status === "void" ? null : (
      <span className="cash-row-actions">
        <button type="button" className="btn-xs" onClick={() => open(pendingRows.find((p) => p.session_id === d.cash_session_id) || { session_id: d.cash_session_id, establishment_id: d.establishment_id, pending: 0, closed_day: null }, d)}><Icon name="edit" size={12} /> {t("adm.cd.edit")}</button>
        {isAdmin && <button type="button" className="btn-xs" onClick={() => setVoiding({ deposit: d, reason: "" })}><Icon name="close" size={12} /> {t("adm.cd.void")}</button>}
      </span>)) },
  ];
  const repRows = (report?.stores || []).map((s) => ({ ...s, store: code(s.establishment_id) }));
  const repCols = [
    { key: "store", header: t("adm.tbl.store"), essential: true, width: 10, level: 1 },
    { key: "counted", header: t("adm.cd.countedMonth"), type: "money", essential: true, width: 14, level: 3 },
    { key: "deposited", header: t("adm.cd.depositedMonth"), type: "money", essential: true, width: 14, level: 3 },
    { key: "difference", header: t("adm.cd.difference"), type: "money", essential: true, width: 14, level: 2, render: (r) => <b className={r.difference > 0 ? "neg" : ""}>{m(r.difference)}</b>, cls: (r) => (r.difference > 0 ? "neg" : "") },
    { key: "pending_sessions", header: t("adm.cd.pendingCloses"), type: "int", essential: true, width: 12, level: 3 },
    { key: "sessions_count", header: t("adm.cd.closes"), type: "int", width: 10, level: 3 },
    { key: "deposits_count", header: t("adm.cd.slips"), type: "int", width: 10, level: 3 },
  ];

  // F15 · las tres tarjetas listan lo que esta pantalla ya tiene en memoria (las tres lecturas vienen enteras, sin paginar):
  // «Por depositar» = lo que falta de cada cierre · «Cierres pendientes» = un conteo de esas mismas filas · «Depositado en el mes» = lo depositado por tienda.
  const dCtx = `${store ? code(store) : t("adm.ex.scope.all")} · ${t("adm.d.ctx.screen")}`;
  const pendCard = (id, title, figure, o) => listCard(dt, {
    id, icon: id === "n" ? "history" : "dollar", title, figure, context: dCtx, how: o.how, raw: o.raw, count: o.count, figures: o.figures, rows: pendingRows, rowKey: (r) => r.session_id,
    listTitle: t("adm.cd.pendingTitle"), emptyTitle: t("adm.cd.pendingEmpty"),
    cols: [
      { key: "s", label: t("adm.tbl.store"), cell: (r) => <b>{code(r.establishment_id)}</b> },
      { key: "d", label: t("adm.cd.closedOn"), cell: (r) => (r.closed_day ? fmtDay(r.closed_day, { lang }) : "—") },
      { key: "c", label: t("adm.cash.counted"), align: "r", cell: (r) => <Money v={r.counted} /> },
      { key: "v", label: title, align: "r", cell: (r) => (o.count ? <Money v={r.pending} /> : <Money v={r[o.valueKey]} />) },
    ],
  });
  const monthCard = () => listCard(dt, {
    id: "mdep", icon: "wallet", title: t("adm.cd.kpi.month"), figure: m(report.total.deposited), context: `${store ? code(store) : t("adm.ex.scope.all")} · ${month}`, how: t("adm.d.how.cd.month"),
    raw: report.total.deposited, figures: repRows.map((r) => r.deposited), rows: repRows, rowKey: (r) => r.establishment_id, listTitle: t("adm.cd.reportTitle"), emptyTitle: t("adm.cd.reportEmpty"),
    cols: [
      { key: "s", label: t("adm.tbl.store"), cell: (r) => <b>{r.store}</b> },
      { key: "n", label: t("adm.cd.slips"), align: "r", cell: (r) => <span className="ux-num">{r.deposits_count}</span> },
      { key: "v", label: t("adm.cd.depositedMonth"), align: "r", cell: (r) => <Money v={r.deposited} /> },
    ],
  });

  const months = lastMonths(12);
  return (
    <div className="cd">
      <KpiRow
        label={t("adm.cd.title")}
        loading={pend.loading}
        dim={pend.dim}
        items={[
          { key: "owed", label: t("adm.cd.kpi.owed"), value: orDash(pendingTotal, m), tone: pendingTotal > 0 ? "warn" : pendingTotal === 0 ? "pos" : "none", hint: t("adm.cd.kpi.owedHint"), ...(pend.data ? pendCard("owed", t("adm.cd.kpi.owed"), m(pendingTotal), { raw: pendingTotal, figures: pendingRows.map((r) => r.pending), how: t("adm.d.how.cd.owed"), valueKey: "pending" }) : {}) },
          { key: "n", label: t("adm.cd.kpi.closes"), value: pend.data ? pendingRows.length : "—", hint: t("adm.cd.kpi.closesHint"), ...(pend.data ? pendCard("n", t("adm.cd.kpi.closes"), String(pendingRows.length), { raw: pendingRows.length, count: "adm.d.unit.closes", figures: pendingRows.map(() => 1), how: t("adm.d.how.cd.closes") }) : {}) },
          { key: "mdep", label: t("adm.cd.kpi.month"), value: orDash(report?.total?.deposited, m), hint: tPlural(t, "adm.cd.kpi.monthHint", report?.total?.deposits_count ?? 0), ...(report ? monthCard() : {}) },
        ]}
      />
      {dt.render()}
      <Section title={t("adm.cd.pendingTitle")} subtitle={t("adm.cd.pendingSub")} icon="dollar">
        {pend.status === "error" ? <ErrorState error={pend.error} onRetry={pend.retry} /> : (
          <DataTable id="cash-pending-deposits" cols={pendCols} rows={pendingRows} rowKey="session_id" cards skeleton loading={pend.loading} refreshing={pend.dim}
            totals={pendingRows.length ? { counted: pendingRows.reduce((a, r) => a + r.counted, 0), deposited: pendingRows.reduce((a, r) => a + r.deposited, 0), pending: pendingTotal } : undefined}
            totalsLabel={t("adm.tbl.total")} defaultSort={{ key: "closed_day", dir: "asc" }} emptyText={t("adm.cd.pendingEmpty")} emptyIcon="checkCircle" dense />
        )}
      </Section>
      <Section title={t("adm.cd.monthTitle")} icon="history" actions={
        <select value={month} onChange={(e) => setMonth(e.target.value)} aria-label={t("adm.cd.month")} title={t("adm.cd.month")}>
          {months.map((x) => <option key={x} value={x}>{x}</option>)}
        </select>}>
        <h4 className="cd-sub">{t("adm.cd.reportTitle")}</h4>
        <p className="adm-sub">{t("adm.cd.reportSub")}</p>
        {rep.status === "error" ? <ErrorState error={rep.error} onRetry={rep.retry} /> : rep.loading ? <Skeleton kind="row" rows={3} /> : (
          <DataTable id="cash-deposit-report" cols={repCols} rows={repRows} rowKey="establishment_id" cards dense
            totals={repRows.length ? { counted: report.total.counted, deposited: report.total.deposited, difference: report.total.difference, pending_sessions: report.total.pending_sessions, sessions_count: report.total.sessions_count, deposits_count: report.total.deposits_count } : undefined}
            totalsLabel={t("adm.tbl.total")} emptyText={t("adm.cd.reportEmpty")} emptyIcon="history" />
        )}
        <h4 className="cd-sub">{t("adm.cd.slipsTitle")}</h4>
        {dep.status === "error" ? <ErrorState error={dep.error} onRetry={dep.retry} /> : (
          <DataTable id="cash-deposits" cols={depCols} rows={deposits} rowKey="id" cards skeleton loading={dep.loading} refreshing={dep.dim}
            totals={deposits.length ? { amount: deposits.filter((d) => d.status === "active").reduce((a, d) => a + d.amount, 0) } : undefined} totalsLabel={t("adm.cd.activeTotal")}
            defaultSort={{ key: "deposited_on", dir: "desc" }} emptyText={t("adm.cd.slipsEmpty")} emptyIcon="receipt" dense rowClass={(d) => (d.status === "void" ? "muted" : "")} />
        )}
        {!hasFigure(report?.total?.counted) && !rep.loading && rep.status !== "error" && <EmptyState compact title={t("adm.cd.reportEmpty")} />}
      </Section>

      <Drawer open={Boolean(form)} onClose={() => !busy && setForm(null)} title={form?.mode === "edit" ? t("adm.cd.editTitle") : t("adm.cd.newTitle")}
        subtitle={form ? t("adm.cd.formSub", { store: code(form.session.establishment_id), day: form.session.closed_day ? fmtDay(form.session.closed_day, { lang }) : "—", left: m(form.left ?? 0) }) : null}
        footer={<><button type="button" className="ux-btn" onClick={() => setForm(null)} disabled={busy}>{t("adm.cash.panel.cancel")}</button><button type="button" className="ux-btn primary" onClick={submit} disabled={busy || !valid}><Icon name="check" size={14} /> {t("adm.cd.save")}</button></>}>
        <div className="cd-form">
          <FormRow label={t("adm.pos.pay.amount")} hint={t("adm.cd.amountHint", { left: m(form?.left ?? 0) })} required><input inputMode="decimal" value={fields.amount} onChange={set("amount")} placeholder="0.00" /></FormRow>
          <FormRow label={t("adm.cd.date")} required><input type="date" value={fields.deposited_on} max={todayYmd()} onChange={set("deposited_on")} /></FormRow>
          <FormRow label={t("adm.cd.bank")} required><input value={fields.bank} onChange={set("bank")} maxLength={60} placeholder={t("adm.cd.bankPh")} /></FormRow>
          <FormRow label={t("adm.cd.last4")} hint={t("adm.cd.last4Hint")}><input inputMode="numeric" value={fields.account_last4} onChange={set("account_last4")} maxLength={4} placeholder="1234" /></FormRow>
          <FormRow label={t("adm.cd.reference")}><input value={fields.reference} onChange={set("reference")} maxLength={60} placeholder={t("adm.cd.referencePh")} /></FormRow>
          <FormRow label={t("adm.cash.note")}><input value={fields.note} onChange={set("note")} maxLength={300} /></FormRow>
        </div>
      </Drawer>

      <Drawer open={Boolean(voiding)} onClose={() => !busy && setVoiding(null)} title={t("adm.cd.voidTitle", { amount: voiding ? m(voiding.deposit.amount) : "" })} subtitle={t("adm.cd.voidBody")}
        footer={<><button type="button" className="ux-btn" onClick={() => setVoiding(null)} disabled={busy}>{t("adm.cash.panel.cancel")}</button><button type="button" className="ux-btn primary" onClick={doVoid} disabled={busy || (voiding?.reason || "").trim().length < 3}>{t("adm.cd.void")}</button></>}>
        <FormRow label={t("adm.cd.voidReason")} required><input value={voiding?.reason || ""} onChange={(e) => setVoiding((v) => ({ ...v, reason: e.target.value }))} maxLength={300} /></FormRow>
      </Drawer>
    </div>
  );
}
