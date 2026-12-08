// Dónde se usa: Referidos → pestaña «Pagos» (/admin?tab=referrals&sub=payouts). F19 (7-dic-2026).
//   · «Próxima corrida»: la vista previa que da el servidor (a quién se pagaría hoy y cuánto; a quién no y por qué) y «Pagar ahora» con confirmación
//     que muestra el TOTAL y las afiliadas.
//   · Historial con filtros (estado y fechas); cada fila abre la ventana de detalle estándar con las compras que cubre; un pago fallido ofrece
//     «Reintentar», «Marcar pagado a mano» (pide confirmación) y «Descartar».
// El panel NUNCA calcula ni manda el importe de un pago: «Pagar ahora» manda solo { seller_ids, confirm } y el servidor decide cuánto; un pago fallido
// nunca se pinta como pagado (solo `paid` es verde). Si el servidor aún no tiene las rutas, la pestaña lo dice y no ofrece nada.
// Lee: GET /admin/referrals/payouts/preview, GET /admin/referrals/payouts?status=&from=&to=
// Escribe: POST /admin/referrals/payouts/run, POST /admin/referrals/payouts/:id/retry, POST /admin/referrals/:id/payouts (pago manual), POST …/:pid/void
// Usa: adminPayouts.js, payoutParts.jsx, detail/DetailHost.jsx, ui/index.js
// Lo usan: Referrals.jsx
// Estilos: f19-payouts.css
import { useMemo, useState } from "react";
import { useLang } from "../i18n/LanguageContext.jsx";
import { useFeedback } from "../components/Feedback.jsx";
import Icon from "./icons.jsx";
import { money, stageErrorText } from "./adminOrders.js";
import { ErrorState, Modal, Money, Skeleton, fmtDay, useAdminQuery } from "./ui/index.js";
import { useDetail } from "./detail/DetailHost.jsx";
import { discardPayout, markPaidByHand, readPayoutList, readPreview, retryPayout, runPayouts, skipKey } from "./adminPayouts.js";
import { PayStatus, failText, payDate, payoutSpec } from "./payoutParts.jsx";
import "./f19-payouts.css";

const STATUSES = ["", "paid", "processing", "failed", "voided"];
const cents = (c) => (c == null ? null : c / 100);

export default function PayoutsTab({ me, go, pay }) {
  const { t, lang } = useLang();
  const { toast, confirm } = useFeedback();
  const dt = useDetail({ me, go });
  const [status, setStatus] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [ask, setAsk] = useState(null); // "run" | { hand: payout }
  const [ref, setRef] = useState("");
  const [busy, setBusy] = useState(false);
  const [lastRun, setLastRun] = useState(null);

  const pq = useAdminQuery("/admin/referrals/payouts/preview", { ttl: 30_000 });
  const lq = useAdminQuery("/admin/referrals/payouts", { params: { status, from, to }, ttl: 30_000 });
  const preview = useMemo(() => readPreview(pq.data), [pq.data]);
  const list = useMemo(() => (lq.data ? readPayoutList(lq.data) : null), [lq.data]);
  const errText = (e) => stageErrorText(t, e, "adm.f19.err.generic");
  const refreshAll = () => { pq.refresh?.(); lq.refresh?.(); };
  const stripeOk = pay?.stripe?.configured === true;

  const sumPays = preview ? preview.pays.reduce((a, p) => a + (p.cents || 0), 0) : 0;
  const previewOff = preview && preview.pays.length && preview.totalFromServer && sumPays !== preview.totalCents;

  const doRun = async () => {
    if (!preview?.pays.length) return;
    setBusy(true);
    try {
      const res = await runPayouts(preview.pays.map((p) => p.sellerId).filter(Boolean));
      const rows = Array.isArray(res?.results) ? res.results : [];
      const paid = rows.filter((r) => r.status === "paid" || r.status === "processing").length;
      const failed = rows.filter((r) => r.status === "failed").length;
      setLastRun({ paid, failed, n: rows.length });
      toast({ tone: failed ? "error" : "success", title: t("adm.f19.run.done", { paid, failed }) });
      setAsk(null);
    } catch (e) { toast({ tone: "error", title: errText(e) }); } finally { setBusy(false); refreshAll(); }
  };

  const doRetry = async (p) => {
    if (!(await confirm({ title: t("adm.f19.retry.title", { name: p.name }), message: t("adm.f19.retry.body", { amount: money(p.cents / 100, "usd", lang) }), confirmLabel: t("adm.f19.retry") }))) return;
    setBusy(true);
    try {
      const res = await retryPayout(p.id);
      const st = res?.payout?.status ?? res?.status;
      toast({ tone: st === "failed" ? "error" : "success", title: st === "failed" ? t("adm.f19.retry.failed") : t("adm.f19.retry.ok") });
    } catch (e) { toast({ tone: "error", title: errText(e) }); } finally { setBusy(false); refreshAll(); }
  };

  const doHand = async () => {
    const p = ask?.hand;
    if (!p) return;
    setBusy(true);
    try {
      await markPaidByHand(p, { reference: ref.trim() });
      toast({ tone: "success", title: t("adm.f19.hand.ok", { name: p.name }) });
      setAsk(null); setRef("");
    } catch (e) { toast({ tone: "error", title: errText(e) }); } finally { setBusy(false); refreshAll(); }
  };

  const doDiscard = async (p) => {
    if (!(await confirm({ tone: "danger", title: t("adm.f19.discard.title", { name: p.name }), message: t("adm.f19.discard.body"), confirmLabel: t("adm.f19.discard") }))) return;
    setBusy(true);
    try { await discardPayout(p); toast({ tone: "success", title: t("adm.f19.discard.ok") }); } catch (e) { toast({ tone: "error", title: errText(e) }); } finally { setBusy(false); refreshAll(); }
  };

  const openDetail = (p) => dt.card(payoutSpec({ t, lang, p, id: `payout-${p.id}` })).onOpen();

  /* ── Próxima corrida ── */
  const previewMissing = pq.status === "error" && (pq.error?.status === 404 || pq.error?.status === 405);
  let previewBody;
  if (pq.loading) previewBody = <Skeleton kind="row" rows={3} />;
  else if (previewMissing) previewBody = <p className="muted" data-testid="preview-missing">{t("adm.f19.prev.missing")}</p>;
  else if (pq.status === "error") previewBody = <ErrorState error={pq.error} onRetry={pq.retry} title={t("adm.f19.prev.failed")} />;
  else if (!preview) previewBody = <p className="muted">{t("adm.f19.prev.missing")}</p>;
  else previewBody = (
    <>
      {preview.pays.length === 0 ? <p className="muted" data-testid="preview-empty">{t("adm.f19.prev.none")}</p> : (
        <table className="adm-table responsive f19-table" data-testid="preview-pays">
          <thead><tr><th>{t("adm.f19.col.affiliate")}</th><th className="r">{t("adm.f19.col.amount")}</th></tr></thead>
          <tbody>
            {preview.pays.map((p) => (
              <tr key={p.sellerId} data-testid="preview-pay-row">
                <td data-label={t("adm.f19.col.affiliate")}><b>{p.name}</b>{p.code ? <span className="muted"> · {p.code}</span> : null}</td>
                <td className="r" data-label={t("adm.f19.col.amount")}><Money v={cents(p.cents)} /></td>
              </tr>
            ))}
          </tbody>
          <tfoot><tr><td data-label={t("adm.f19.prev.total")}><b>{t("adm.f19.prev.total")}</b></td><td className="r" data-label={t("adm.f19.col.amount")} data-testid="preview-total"><Money v={cents(preview.totalCents)} tone="none" /></td></tr></tfoot>
        </table>
      )}
      {previewOff && <p className="f19-err" role="alert" data-testid="preview-mismatch">{t("adm.f19.prev.mismatch")}</p>}
      {preview.over?.length > 0 && (
        <p className="f19-err" role="alert" data-testid="preview-over">{t("adm.f19.prev.over", { n: preview.over.length, names: preview.over.map((o) => o.name).join(", ") })}</p>
      )}
      {preview.skipped.length > 0 && (
        <details className="f19-skipped" open data-testid="preview-skipped">
          <summary>{t("adm.f19.prev.skipped", { n: preview.skipped.length })}</summary>
          <ul>
            {preview.skipped.map((s) => <li key={s.sellerId + s.reason} data-testid="preview-skip-row"><b>{s.name}</b> — {t(`adm.f19.skip.${skipKey(s.reason)}`)}{s.cents ? <> · <Money v={cents(s.cents)} /></> : null}</li>)}
          </ul>
        </details>
      )}
    </>
  );

  /* ── Historial ── */
  const rows = list?.rows || [];
  const histBody = lq.loading ? <Skeleton kind="row" rows={4} />
    : lq.status === "error" ? <ErrorState error={lq.error} onRetry={lq.retry} title={t("adm.f19.hist.failed")} />
    : !list ? null
    : rows.length === 0 ? <p className="muted" data-testid="hist-empty">{t("adm.f19.hist.empty")}</p>
    : (
      <table className="adm-table responsive f19-table" data-testid="payout-history">
        <thead><tr><th>{t("adm.f19.col.date")}</th><th>{t("adm.f19.col.affiliate")}</th><th className="r">{t("adm.f19.col.amount")}</th><th>{t("adm.f19.col.status")}</th><th>{t("adm.f19.col.how")}</th><th /></tr></thead>
        <tbody>
          {rows.map((p) => (
            <tr key={p.id} data-testid="payout-row" data-status={p.status} data-id={p.id}>
              <td data-label={t("adm.f19.col.date")}><button type="button" className="f19-link" onClick={() => openDetail(p)} data-testid="payout-open">{payDate(p, lang)}</button></td>
              <td data-label={t("adm.f19.col.affiliate")}><b>{p.name}</b></td>
              <td className="r" data-label={t("adm.f19.col.amount")}><Money v={cents(p.cents)} /></td>
              <td data-label={t("adm.f19.col.status")}>
                <PayStatus t={t} state={p.status} />
                {p.status === "failed" && <small className="f19-err f19-block" data-testid="payout-reason">{failText(t, p.reason) || t("adm.f19.fail.unknown")}</small>}
              </td>
              <td data-label={t("adm.f19.col.how")}>{p.trigger ? t(`adm.f19.trigger.${p.trigger}`) : "—"}</td>
              <td className="f19-acts">
                {p.status === "failed" && (
                  <>
                    <button type="button" className="btn-sm" disabled={busy} onClick={() => doRetry(p)} data-testid="payout-retry">{t("adm.f19.retry")}</button>
                    <button type="button" className="btn-sm" disabled={busy} onClick={() => { setRef(""); setAsk({ hand: p }); }} data-testid="payout-hand">{t("adm.f19.hand")}</button>
                    <button type="button" className="btn-sm" disabled={busy} onClick={() => doDiscard(p)} data-testid="payout-discard">{t("adm.f19.discard")}</button>
                  </>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    );

  const total = preview ? preview.totalCents : 0;
  const hand = ask?.hand;
  return (
    <div className="f19-tab" data-testid="payouts-tab">
      {dt.render()}
      <section className="adm-card f19-card" data-testid="next-run">
        <div className="f19-card-head">
          <span className="f18-public-title"><Icon name="clock" size={16} />{t("adm.f19.prev.title")}</span>
          {preview?.date && <span className="muted" data-testid="preview-date">{t("adm.f19.prev.date", { d: fmtDay(String(preview.date).slice(0, 10), { lang }) })}</span>}
        </div>
        {pay && !pay.auto && <p className="muted f19-note" data-testid="auto-off-note">{t("adm.f19.prev.autoOff")}</p>}
        {previewBody}
        {lastRun && <p className="muted" data-testid="last-run">{t("adm.f19.run.done", { paid: lastRun.paid, failed: lastRun.failed })}</p>}
        <div className="f19-save">
          <button type="button" className="btn-sm primary" disabled={busy || !preview || preview.pays.length === 0 || !stripeOk} onClick={() => setAsk("run")} data-testid="pay-now">
            <Icon name="wallet" size={14} />{t("adm.f19.payNow")}
          </button>
          {!stripeOk && <small className="muted" data-testid="pay-now-why">{t("adm.f19.payNow.needStripe")}</small>}
        </div>
      </section>

      <section className="adm-card f19-card" data-testid="payout-hist">
        <div className="f19-card-head">
          <span className="f18-public-title"><Icon name="receipt" size={16} />{t("adm.f19.hist.title")}</span>
        </div>
        <div className="f19-filters">
          <label className="adm-field">{t("adm.f19.filter.status")}
            <select className="adm-input" value={status} onChange={(e) => setStatus(e.target.value)} data-testid="hist-status">
              {STATUSES.map((s) => <option key={s || "all"} value={s}>{s ? t(`adm.ref.pstatus.${s}`) : t("adm.f19.filter.all")}</option>)}
            </select>
          </label>
          <label className="adm-field">{t("adm.f19.filter.from")}<input className="adm-input" type="date" value={from} max={to || undefined} onChange={(e) => setFrom(e.target.value)} data-testid="hist-from" /></label>
          <label className="adm-field">{t("adm.f19.filter.to")}<input className="adm-input" type="date" value={to} min={from || undefined} onChange={(e) => setTo(e.target.value)} data-testid="hist-to" /></label>
        </div>
        {histBody}
      </section>

      <Modal open={ask === "run"} onClose={() => !busy && setAsk(null)} size="md" title={t("adm.f19.confirm.title")} dismissible={!busy}
        footer={<>
          <button type="button" className="ux-btn" disabled={busy} onClick={() => setAsk(null)} data-testid="run-cancel">{t("adm.f19.cancel")}</button>
          <button type="button" className="ux-btn primary" disabled={busy} onClick={doRun} data-testid="run-confirm">{t("adm.f19.confirm.go", { amount: money(total / 100, "usd", lang) })}</button>
        </>}>
        {preview && (
          <div data-testid="run-confirm-body">
            <p className="f19-confirm-total">{t("adm.f19.confirm.total")} <b data-testid="run-total"><Money v={cents(total)} tone="none" /></b> · {t("adm.f19.confirm.n", { n: preview.pays.length })}</p>
            <ul className="f19-confirm-list">
              {preview.pays.map((p) => <li key={p.sellerId} data-testid="run-affiliate"><span>{p.name}</span><Money v={cents(p.cents)} /></li>)}
            </ul>
            <p className="muted">{t("adm.f19.confirm.warn")}</p>
          </div>
        )}
      </Modal>

      <Modal open={Boolean(hand)} onClose={() => !busy && setAsk(null)} size="md" title={t("adm.f19.hand.title", { name: hand?.name || "" })} dismissible={!busy}
        footer={<>
          <button type="button" className="ux-btn" disabled={busy} onClick={() => setAsk(null)} data-testid="hand-cancel">{t("adm.f19.cancel")}</button>
          <button type="button" className="ux-btn primary" disabled={busy} onClick={doHand} data-testid="hand-confirm">{t("adm.f19.hand.go")}</button>
        </>}>
        {hand && (
          <div data-testid="hand-body">
            <p className="f19-confirm-total">{t("adm.f19.hand.total")} <b data-testid="hand-total"><Money v={cents(hand.cents)} tone="none" /></b> · {hand.name}</p>
            <p className="muted">{t("adm.f19.hand.warn")}</p>
            <label className="adm-field">{t("adm.f19.hand.ref")}<input className="adm-input" value={ref} maxLength={120} onChange={(e) => setRef(e.target.value)} data-testid="hand-ref" /></label>
          </div>
        )}
      </Modal>
    </div>
  );
}
