// Dónde se usa: Referrals.jsx (cajón de un promotor). F7 (6-dic-2026): pasó de un modal propio (`ref-modal`) al `Drawer` del sistema de
// diseño (atrapa el foco, Esc, devuelve el foco, pantalla completa en el móvil). Contenido y llamadas SIN cambios:
// GET /admin/referrals/:id/activity (visitas, pedidos, liquidaciones), POST /admin/referrals/:id/payouts, POST …/payouts/:pid/void.
// ── Mapa del módulo (FD · 6-dic-2026) ──
// Lee: GET /admin/referrals/:id/activity (rutas detectadas en el código; las de lectura pasan por
//      useAdminQuery/adminCache)
// Escribe: POST /admin/referrals/:id/payouts, POST /admin/referrals/:id/payouts/:id/void (toda escritura invalida la
//          caché por prefijo)
// Usa: PayoutAccountFields.jsx, adminOrders.js, adminReferrals.js, icons.jsx, sellerShared.jsx, ui/index.js,
//      components/Feedback.jsx, i18n/LanguageContext.jsx
// Lo usan: Referrals.jsx
import { useEffect, useState } from "react";
import { useLang } from "../i18n/LanguageContext.jsx";
import { useFeedback } from "../components/Feedback.jsx";
import Icon from "./icons.jsx";
import { money as fmtMoney, shortDate, STAGE_BY_KEY, stageErrorText, TERMINAL_BY_KEY } from "./adminOrders.js";
import { createReferralPayout, fetchReferralActivity, voidReferralPayout } from "./adminReferrals.js";
import { PAYOUT_METHOD_OPTIONS } from "./PayoutAccountFields.jsx";
import { SOURCE_ICON } from "./sellerShared.jsx";
import { ChannelLinks, chLabel } from "./ReferralsParts.jsx";
import { Drawer, Money, detailContext, exactly } from "./ui/index.js";
import { useDetail } from "./detail/DetailHost.jsx";
import { StatKpi, formulaCard, listCard, plainCard } from "./detail/StatKpi.jsx";
import { PayBadges, PayStatus, failText } from "./payoutParts.jsx";
import { stateOf } from "./adminPayouts.js";

/**
 * Componente React `ReferralDetailPanel`. Props: promoter, stat, from, to, canPayout, go, onClose,
 * onPayoutChanged. F15: sus cinco cifras abren su ventana de detalle (`over`: encima de este cajón). El contexto, los datos y las reglas están en la cabecera de este archivo.
 */
export default function ReferralDetailPanel({ promoter, stat, origins = [], from, to, canPayout, go, onClose, onPayoutChanged }) {
  const { t, lang } = useLang();
  const { toast, confirm } = useFeedback();
  const [tab, setTab] = useState("visits");
  const [loading, setLoading] = useState(true);
  const [activity, setActivity] = useState(null);
  const [busy, setBusy] = useState(false);
  const dt = useDetail({ go });
  const [payForm, setPayForm] = useState({
    amount: "",
    method: promoter?.payout_account_masked?.method || "bank_transfer",
    reference: "",
    period_from: from || "",
    period_to: to || "",
    notes: "",
  });

  const load = () => {
    if (!promoter?.id) return;
    setLoading(true);
    fetchReferralActivity(promoter.id, { from, to, limit: 150 })
      .then((res) => {
        setActivity(res);
        setPayForm((f) => ({
          ...f,
          amount: f.amount || (res?.balance?.pending > 0 ? String(res.balance.pending) : ""),
        }));
      })
      .catch(() => setActivity(null))
      .finally(() => setLoading(false));
  };

  useEffect(load, [promoter?.id, from, to]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!promoter) return null;

  const submitPayout = async (e) => {
    e.preventDefault();
    setBusy(true);
    try {
      await createReferralPayout(promoter.id, {
        amount: Number(payForm.amount),
        method: payForm.method,
        reference: payForm.reference,
        period_from: payForm.period_from,
        period_to: payForm.period_to,
        notes: payForm.notes,
      });
      toast({ tone: "success", title: t("adm.ref.payoutCreated") });
      setPayForm((f) => ({ ...f, amount: "", reference: "", notes: "" }));
      load();
      onPayoutChanged?.();
    } catch (err) {
      toast({ tone: "error", title: stageErrorText(t, err, "adm.err.sel.saveFailed") });
    } finally {
      setBusy(false);
    }
  };

  const handleVoid = async (p) => {
    if (!(await confirm({ tone: "danger", title: t("adm.ref.voidTitle"), message: t("adm.ref.voidBody"), confirmLabel: t("adm.ref.voidAction") }))) return;
    setBusy(true);
    try {
      await voidReferralPayout(promoter.id, p.id);
      toast({ tone: "success", title: t("adm.ref.payoutVoided") });
      load();
      onPayoutChanged?.();
    } catch (err) {
      toast({ tone: "error", title: stageErrorText(t, err, "adm.err.sel.saveFailed") });
    } finally {
      setBusy(false);
    }
  };

  const stageText = (o) => (o.terminal && o.terminal !== "payment_pending" ? t(TERMINAL_BY_KEY[o.terminal]?.label || o.terminal) : t(STAGE_BY_KEY[o.stage]?.label || o.stage));
  const bal = activity?.balance || { earned: stat?.commission_all_time ?? 0, paid: stat?.commission_paid ?? 0, pending: stat?.commission_pending ?? 0 };

  // F15 · las cinco cifras del promotor. Visitas → las visitas del período (la lectura entrega las 150 más recientes: si hay más, no hay desglose) ·
  // Conversión → la cuenta pedidos ÷ visitantes únicos · Ganado histórico → sin desglose (la lectura solo trae los pedidos del período, no todos los de siempre) ·
  // Pagado → las liquidaciones que cuentan (no anuladas ni fallidas) · Pendiente → la cuenta ganado − pagado. Total = cifra al centavo o «sin desglose» con su porqué.
  const ctx = from && to ? detailContext(t, lang, { store: `${promoter.name} · ${promoter.code}`, label: t("adm.ref.onlineOnly"), from, to }) : `${promoter.name} · ${promoter.code}`;
  const base = { over: true, context: ctx };
  const visitsList = activity?.visits || [];
  const visitsCard = activity && stat
    ? listCard(dt, {
      ...base, id: "visits", icon: "eye", title: t("adm.ref.kpiVisits"), figure: String(stat.visits ?? 0), how: t("adm.d.how.rd.visits"), why: t("adm.d.why.rd.visits"),
      raw: stat.visits ?? 0, count: "adm.d.unit.visits", partial: visitsList.length >= 150, rows: visitsList, figures: visitsList.map(() => 1), rowKey: (v) => v.id, listTitle: t("adm.ref.tabVisits"), emptyTitle: t("adm.ref.noVisits"),
      cols: [
        { key: "d", label: t("adm.col.date"), cell: (v) => shortDate(v.visited_at, lang) },
        { key: "s", label: t("adm.ref.colSource"), cell: (v) => v.source },
        { key: "p", label: t("adm.ref.colPath"), cell: (v) => <code>{v.landing_path || "/"}</code> },
        { key: "c", label: t("adm.ref.colConverted"), align: "r", cell: (v) => (v.converted_order_id ? t("adm.ref.yes") : "—") },
      ],
    })
    : plainCard(dt, { ...base, id: "visits", icon: "eye", title: t("adm.ref.kpiVisits"), figure: String(stat?.visits ?? 0), how: t("adm.d.how.rd.visits"), why: t("adm.d.why.rd.noActivity") });
  const convOk = Boolean(stat) && Number(stat.unique_visitors) > 0 && Math.round((Number(stat.orders || 0) / Number(stat.unique_visitors)) * 1000) / 10 === Number(stat.conversion_rate);
  const convCard = formulaCard(dt, {
    ...base, id: "conv", icon: "percent", title: t("adm.ref.kpiConv"), figure: `${stat?.conversion_rate ?? 0}%`, how: t("adm.d.how.rd.conv"), why: t("adm.d.why.rd.conv"),
    ok: convOk, formulaTitle: t("adm.ref.kpiConv"),
    lines: convOk ? [{ id: "o", label: t("adm.ref.ordersN", { n: stat.orders }), value: <span className="ux-num">{stat.orders}</span> }, { id: "v", op: "÷", label: t("adm.ref.uniqueN", { n: stat.unique_visitors }), value: <span className="ux-num">{stat.unique_visitors}</span> }] : [],
    result: { label: t("adm.ref.kpiConv"), value: `${stat?.conversion_rate ?? 0}%` },
  });
  const earnedCard = plainCard(dt, { ...base, id: "earned", icon: "trendUp", title: t("adm.ref.earnedAll"), figure: fmtMoney(bal.earned, "usd", lang), how: t("adm.d.how.rd.earned"), why: t("adm.d.why.rd.earned") });
  const counted = (activity?.payouts || []).filter((p) => p.status !== "voided" && p.status !== "failed");
  const paidCard = activity
    ? listCard(dt, {
      ...base, id: "paid", icon: "check", title: t("adm.ref.paidAll"), figure: fmtMoney(bal.paid, "usd", lang), how: t("adm.d.how.rd.paid"), why: t("adm.d.why.rd.paid"),
      raw: bal.paid, rows: counted, figures: counted.map((p) => p.amount), rowKey: (p) => p.id, listTitle: t("adm.ref.tabPayouts"), emptyTitle: t("adm.ref.noPayouts"),
      cols: [
        { key: "d", label: t("adm.col.date"), cell: (p) => shortDate(p.paid_at || p.created_at, lang) },
        { key: "r", label: t("adm.ref.payoutReference"), cell: (p) => p.reference || "—" },
        { key: "a", label: t("adm.ref.payoutAmount"), align: "r", cell: (p) => <Money v={p.amount} /> },
      ],
    })
    : plainCard(dt, { ...base, id: "paid", icon: "check", title: t("adm.ref.paidAll"), figure: fmtMoney(bal.paid, "usd", lang), how: t("adm.d.how.rd.paid"), why: t("adm.d.why.rd.noActivity") });
  const pendOk = exactly([bal.earned, -bal.paid], bal.pending).ok;
  const pendCard = formulaCard(dt, {
    ...base, id: "pending", icon: "clock", title: t("adm.ref.pendingAll"), figure: fmtMoney(bal.pending, "usd", lang), how: t("adm.d.how.rd.pending"), why: t("adm.d.why.rd.pending"),
    ok: pendOk, formulaTitle: t("adm.ref.pendingAll"),
    lines: [{ id: "e", label: t("adm.ref.earnedAll"), value: <Money v={bal.earned} /> }, { id: "p", op: "−", label: t("adm.ref.paidAll"), value: <Money v={bal.paid} /> }],
    result: { label: t("adm.ref.pendingAll"), value: <Money v={bal.pending} /> },
  });

  return (
    <Drawer open onClose={onClose} width={760}
      title={promoter.name}
      subtitle={`${promoter.code} · ${promoter.commission_pct}% · ${promoter.attribution_days == null ? t("adm.ref.indefinite") : t("adm.ref.daysCount", { n: promoter.attribution_days })}${Number(promoter.customer_discount_pct) > 0 ? ` · ${t("adm.aff.detail.discount", { pct: promoter.customer_discount_pct })}` : ""}`}>
      <div className="ref-drawer">
        {dt.render()}
        <div className="cost-kpi-row" style={{ marginBottom: 14 }}>
          <StatKpi icon="eye" label={t("adm.ref.kpiVisits")} {...visitsCard}><b>{stat?.visits ?? 0}</b><em>{t("adm.ref.uniqueN", { n: stat?.unique_visitors ?? 0 })}</em></StatKpi>
          <StatKpi icon="percent" label={t("adm.ref.kpiConv")} {...convCard}><b>{stat?.conversion_rate ?? 0}%</b><em>{t("adm.ref.ordersN", { n: stat?.orders ?? 0 })}</em></StatKpi>
          <StatKpi icon="trendUp" label={t("adm.ref.earnedAll")} {...earnedCard}><b>{fmtMoney(bal.earned, "usd", lang)}</b></StatKpi>
          <StatKpi icon="check" label={t("adm.ref.paidAll")} tone="good" {...paidCard}><b>{fmtMoney(bal.paid, "usd", lang)}</b></StatKpi>
          <StatKpi icon="clock" label={t("adm.ref.pendingAll")} tone="warn" {...pendCard}><b>{fmtMoney(bal.pending, "usd", lang)}</b></StatKpi>
        </div>

        <div className="adm-card f18-detail-ch" data-testid="detail-channels">
          <h4>{t("adm.aff.detail.byChannel")}</h4>
          {Array.isArray(stat?.by_channel) && stat.by_channel.length > 0 ? (
            <div className="exec-sources">
              {stat.by_channel.map((x) => (
                <span key={x.channel} className="adm-chip neutral">{chLabel(t, x.channel)} · {x.visits} · {x.orders} · {fmtMoney(x.revenue, "usd", lang)}</span>
              ))}
            </div>
          ) : <p className="muted" style={{ margin: 0 }}>{t("adm.aff.detail.noChannel")}</p>}
          <ChannelLinks p={promoter} origins={origins} stat={stat} />
        </div>

        <div className="ref-tabs">
          <button type="button" className={tab === "visits" ? "on" : ""} onClick={() => setTab("visits")}>{t("adm.ref.tabVisits")}</button>
          <button type="button" className={tab === "orders" ? "on" : ""} onClick={() => setTab("orders")}>{t("adm.ref.tabOrders")}</button>
          <button type="button" className={tab === "payouts" ? "on" : ""} onClick={() => setTab("payouts")}>{t("adm.ref.tabPayouts")}</button>
        </div>

        {loading ? (
          <div className="adm-skel-rows"><div className="adm-skel" /><div className="adm-skel" /></div>
        ) : tab === "visits" ? (
          <div className="ref-tab-body">
            {(stat?.visits_by_source || []).length > 0 && (
              <div className="exec-sources" style={{ marginBottom: 12 }}>
                {stat.visits_by_source.map((x) => (
                  <span key={x.source} className="adm-chip neutral">
                    <Icon name={SOURCE_ICON[x.source] || "link"} size={12} />
                    {t(`adm.src.${x.source}`) === `adm.src.${x.source}` ? x.source : t(`adm.src.${x.source}`)} · {x.visits} ({x.unique_visitors})
                  </span>
                ))}
              </div>
            )}
            {!(activity?.visits || []).length ? (
              <p className="muted">{t("adm.ref.noVisits")}</p>
            ) : (
              <div className="adm-table-wrap">
                <table className="adm-table responsive">
                  <thead><tr><th>{t("adm.col.date")}</th><th>{t("adm.ref.colSource")}</th><th>{t("adm.ref.colPath")}</th><th>{t("adm.ref.colReferrer")}</th><th>{t("adm.ref.colConverted")}</th></tr></thead>
                  <tbody>
                    {activity.visits.map((v) => (
                      <tr key={v.id}>
                        <td data-label={t("adm.col.date")}>{shortDate(v.visited_at, lang)}</td>
                        <td data-label={t("adm.ref.colSource")}><span className="adm-chip neutral"><Icon name={SOURCE_ICON[v.source] || "link"} size={11} />{v.source}</span></td>
                        <td data-label={t("adm.ref.colPath")}><code>{v.landing_path || "/"}</code></td>
                        <td data-label={t("adm.ref.colReferrer")}>{v.referrer_host || "—"}</td>
                        <td data-label={t("adm.ref.colConverted")}>
                          {v.converted_order_id ? <span className="adm-chip ok"><Icon name="check" size={11} />{t("adm.ref.yes")}</span> : <span className="muted">—</span>}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        ) : tab === "orders" ? (
          <div className="ref-tab-body">
            {!(activity?.orders || []).length ? (
              <p className="muted">{t("adm.ref.noOrders")}</p>
            ) : (
              <div className="adm-table-wrap">
                <table className="adm-table responsive">
                  <thead><tr><th>{t("adm.col.order")}</th><th>{t("adm.col.date")}</th><th>{t("adm.ref.colSource")}</th><th className="r">{t("adm.col.total")}</th><th className="r">{t("adm.sel.commissions")}</th><th>{t("adm.ord.colStage")}</th></tr></thead>
                  <tbody>
                    {activity.orders.map((o) => (
                      <tr key={o.id} className={go ? "sp-rowlink" : ""} onClick={() => { if (go) { onClose(); go("orders", { search: String(o.display_id || o.id) }); } }}>
                        <td data-label={t("adm.col.order")}><b>#{o.display_id || o.id}</b></td>
                        <td data-label={t("adm.col.date")}>{shortDate(o.created_at, lang)}</td>
                        <td data-label={t("adm.ref.colSource")}><span className="adm-chip neutral"><Icon name={SOURCE_ICON[o.source] || "link"} size={11} />{o.source}</span></td>
                        <td data-label={t("adm.col.total")} className="r num">{fmtMoney(o.total, o.currency_code, lang)}</td>
                        <td data-label={t("adm.sel.commissions")} className="r num"><b>{fmtMoney(o.commission, o.currency_code, lang)}</b></td>
                        <td data-label={t("adm.ord.colStage")}><span className={`adm-chip ${o.terminal && o.terminal !== "payment_pending" ? "bad" : o.stage === "delivered" ? "ok" : ""}`}>{stageText(o)}</span></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        ) : (
          <div className="ref-tab-body">
            <div className="ref-payout-summary">
              <b>{t("adm.ref.payoutDest")}:</b>{" "}
              <span>{promoter.payout_account_masked?.summary || t("adm.ref.payoutEmpty")}</span>
              <div className="f19-badges" data-testid="detail-paybadges"><PayBadges t={t} lang={lang} p={promoter} /></div>
            </div>
            {canPayout && (
              <form className="adm-card" style={{ marginBottom: 14 }} onSubmit={submitPayout}>
                <h4 style={{ marginTop: 0 }}>{t("adm.ref.newPayout")}</h4>
                <div className="adm-form-grid">
                  <label className="adm-field">
                    {t("adm.ref.payoutAmount")} *
                    <input className="adm-input" type="number" step="0.01" min="0.01" required value={payForm.amount} onChange={(e) => setPayForm((f) => ({ ...f, amount: e.target.value }))} />
                  </label>
                  <label className="adm-field">
                    {t("adm.ref.payoutMethod")}
                    <select className="adm-input" value={payForm.method} onChange={(e) => setPayForm((f) => ({ ...f, method: e.target.value }))}>
                      {PAYOUT_METHOD_OPTIONS.map((m) => (
                        <option key={m} value={m}>{t(`adm.ref.method.${m}`)}</option>
                      ))}
                    </select>
                  </label>
                  <label className="adm-field">
                    {t("adm.ref.payoutReference")}
                    <input className="adm-input" value={payForm.reference} onChange={(e) => setPayForm((f) => ({ ...f, reference: e.target.value }))} placeholder="TX-..." />
                  </label>
                  <label className="adm-field">
                    {t("adm.ref.payoutNotes")}
                    <input className="adm-input" value={payForm.notes} onChange={(e) => setPayForm((f) => ({ ...f, notes: e.target.value }))} />
                  </label>
                </div>
                <div className="adm-actions" style={{ marginTop: 10 }}>
                  <button className="btn-sm primary" disabled={busy}><Icon name="check" size={14} />{t("adm.ref.recordPayout")}</button>
                </div>
              </form>
            )}
            {!(activity?.payouts || []).length ? (
              <p className="muted">{t("adm.ref.noPayouts")}</p>
            ) : (
              <div className="adm-table-wrap">
                <table className="adm-table responsive">
                  <thead><tr><th>{t("adm.col.date")}</th><th>{t("adm.ref.payoutMethod")}</th><th>{t("adm.ref.payoutReference")}</th><th className="r">{t("adm.ref.payoutAmount")}</th><th>{t("adm.sel.status")}</th>{canPayout && <th />}</tr></thead>
                  <tbody>
                    {activity.payouts.map((p) => (
                      <tr key={p.id}>
                        <td data-label={t("adm.col.date")}>{shortDate(p.paid_at || p.created_at, lang)}</td>
                        <td data-label={t("adm.ref.payoutMethod")}>{t(`adm.ref.method.${p.method}`) === `adm.ref.method.${p.method}` ? p.method : t(`adm.ref.method.${p.method}`)}</td>
                        <td data-label={t("adm.ref.payoutReference")}>{p.reference || "—"}</td>
                        <td data-label={t("adm.ref.payoutAmount")} className="r num"><b>{fmtMoney(p.amount, p.currency_code, lang)}</b></td>
                        <td data-label={t("adm.sel.status")}>
                          <PayStatus t={t} state={stateOf(p.status)} />
                          {p.status === "failed" && <small className="f19-err f19-block">{failText(t, p.failure_reason) || t("adm.f19.fail.unknown")}</small>}
                        </td>
                        {canPayout && (
                          <td>
                            {p.status !== "voided" && (
                              <button type="button" className="btn-xs warn" disabled={busy} onClick={() => handleVoid(p)}>{t("adm.ref.voidAction")}</button>
                            )}
                          </td>
                        )}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}
      </div>
    </Drawer>
  );
}
