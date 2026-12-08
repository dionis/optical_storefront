// Dónde se usa: /promotor — tarjeta «Mis pagos» arriba del panel de la promotora (PromoterPortal.jsx). F19 (7-dic-2026).
// Qué muestra (todo lo calcula el SERVIDOR; aquí solo se pinta):
//   · la conexión con Stripe en tres pasos (Conectar → En revisión → Lista para cobrar) y su botón («Conectar con Stripe» /
//     «Terminar de conectar» / «Ver mis depósitos en Stripe»);
//   · lo disponible para cobrar y el próximo pago (la fecha, o el motivo por el que aún no: falta conectar, no llega al mínimo, en espera de N días);
//   · su preferencia de cobro, editable (mensual / semanal / por monto);
//   · el historial de pagos con su estado (Pagado · En proceso · No se pudo pagar + el motivo en palabras llanas). SOLO `paid` se pinta «Pagado».
// Al volver de Stripe (`/promotor?stripe=return`) consulta el estado y lo muestra; `?stripe=refresh` = el enlace caducó.
// Seguridad: nunca se piden ni se muestran datos bancarios (eso ocurre en la página de Stripe); el frente no calcula ni manda importes.
// Si el servidor es anterior a F19 (sin `stripe`/`payout_pref`/`next_payout`/`available` en el panel) la tarjeta no se ofrece (ver hasPayoutsApi).
// Lee: GET /store/promoter/stripe/status · Escribe: POST …/stripe/connect, POST …/stripe/dashboard, PATCH /store/promoter/payout-pref
// Usa: data/affiliatePayouts.js, components/PayoutPrefPicker.jsx · Estilos: styles/f19-payouts.css
import { useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { useLang } from "../i18n/LanguageContext.jsx";
import { useFeedback } from "../components/Feedback.jsx";
import PayoutPrefPicker from "../components/PayoutPrefPicker.jsx";
import Icon from "../admin/icons.jsx";
import { money as fmtMoney, shortDate } from "../admin/adminOrders.js";
import {
  availableCents, connectStripe, failCode, fetchStripeStatus, openStripeDashboard, payoutCents, payoutState, prefBody, prefProblem, prefToForm,
  readPref, safeStripeUrl, savePayoutPref, stripeStep,
} from "../data/affiliatePayouts.js";
import { setAffiliateToken } from "../data/affiliates.js";
import "../styles/f19-payouts.css";

const WD = (n, t) => t(`aff.pay.wd.${n}`);

/** El texto de «Próximo pago»: la fecha o el motivo (nunca un código crudo). */
export function nextPayoutText(t, lang, nx, minCents) {
  if (nx?.date) return { when: shortDate(`${nx.date}T12:00:00Z`, lang), reason: "" };
  const r = String(nx?.reason || "");
  if (/^(not_connected|stripe_not_connected|no_stripe|not_started)$/.test(r)) return { when: "—", reason: t("aff.mp.next.not_connected") };
  if (r === "payouts_disabled") return { when: "—", reason: t("aff.mp.next.payouts_disabled") };
  if (r === "inactive") return { when: "—", reason: t("aff.mp.next.inactive") };
  if (r === "below_threshold") return { when: "—", reason: t("aff.mp.next.below_threshold") };
  if (r === "no_balance") return { when: "—", reason: t("aff.mp.next.no_balance") };
  if (/^(disabled|auto_off|off|auto_payouts_disabled)$/.test(r)) return { when: "—", reason: t("aff.mp.next.disabled") };
  if (/^(below_min|min|below_minimum)$/.test(r)) {
    const m = Number(nx?.min_cents ?? minCents);
    return { when: "—", reason: Number.isFinite(m) && m > 0 ? t("aff.mp.next.below_minV", { v: fmtMoney(m / 100, "usd", lang) }) : t("aff.mp.next.below_min") };
  }
  if (/^(on_hold|hold)$/.test(r)) {
    const n = Number(nx?.days ?? nx?.hold_days ?? nx?.days_left);
    return { when: "—", reason: Number.isFinite(n) && n > 0 ? t("aff.mp.next.on_holdN", { n }) : t("aff.mp.next.on_hold") };
  }
  return { when: "—", reason: t("aff.mp.next.none") };
}

/** La preferencia como frase corta (para el resumen). */
export function prefSummary(t, lang, pref) {
  const p = readPref(pref);
  if (!p) return "";
  if (p.schedule === "weekly") return t("aff.mp.pref.summary.weekly", { d: WD(p.weekday, t) });
  if (p.schedule === "threshold") return t("aff.mp.pref.summary.threshold", { v: p.threshold_cents ? fmtMoney(p.threshold_cents / 100, "usd", lang) : "—" });
  return t("aff.mp.pref.summary.monthly", { d: p.day });
}

/**
 * @param {{ token: string, tokenFromUrl?: boolean, data: object, onReload: () => void }} props
 */
export default function MyPayouts({ token, tokenFromUrl = false, data, onReload }) {
  const { t, lang } = useLang();
  const { toast } = useFeedback();
  const [params, setParams] = useSearchParams();
  const stripeParam = params.get("stripe") || "";
  const [live, setLive] = useState(null); // estado fresco de Stripe tras volver
  const [busy, setBusy] = useState(""); // connect | dashboard | status
  const [msg, setMsg] = useState({ tone: "", text: "" });
  const stripe = { ...(data?.stripe || {}), ...(live || {}) };
  const step = stripeStep(stripe);
  const cur = data?.totals?.currency_code || "usd";
  const avail = availableCents(data);
  const minCents = Number.isFinite(Number(data?.min_cents ?? data?.payout_min_cents ?? data?.payout_limits?.min_cents)) ? Number(data?.min_cents ?? data?.payout_min_cents ?? data?.payout_limits?.min_cents) : null;
  const maxCents = Number.isFinite(Number(data?.max_per_payout_cents ?? data?.payout_limits?.max_cents)) ? Number(data?.max_per_payout_cents ?? data?.payout_limits?.max_cents) : null;
  const nx = nextPayoutText(t, lang, data?.next_payout, minCents);
  const payouts = Array.isArray(data?.payouts) ? data.payouts : [];

  // Al volver de Stripe: consulta el estado (la dirección no se queda con `?stripe=`).
  const handled = useRef("");
  useEffect(() => {
    if (!stripeParam || handled.current === stripeParam || !token) return;
    handled.current = stripeParam;
    const clean = () => { const next = new URLSearchParams(params); next.delete("stripe"); setParams(next, { replace: true }); };
    if (stripeParam === "refresh") { setMsg({ tone: "bad", text: t("aff.mp.expired") }); clean(); return; }
    if (stripeParam !== "return") { clean(); return; }
    setBusy("status");
    fetchStripeStatus(token)
      .then((s) => { setLive(s || {}); setMsg({ tone: "ok", text: t("aff.mp.returned") }); onReload?.(); })
      .catch(() => setMsg({ tone: "bad", text: t("aff.mp.statusErr") }))
      .finally(() => { setBusy(""); clean(); });
  }, [stripeParam, token]); // eslint-disable-line react-hooks/exhaustive-deps

  const go = async (kind) => {
    setMsg({ tone: "", text: "" });
    setBusy(kind);
    try {
      if (tokenFromUrl) setAffiliateToken(token); // al volver de Stripe (sin `?t=`) la sesión sigue en esta pestaña
      const res = await (kind === "dashboard" ? openStripeDashboard(token) : connectStripe(token));
      const url = safeStripeUrl(res?.url);
      if (!url) throw new Error("no url");
      window.location.assign(url);
    } catch {
      setMsg({ tone: "bad", text: t("aff.mp.connectErr") });
      setBusy("");
    }
  };

  // Preferencia de cobro
  const saved = useMemo(() => prefToForm(data?.payout_pref), [data?.payout_pref]); // eslint-disable-line react-hooks/exhaustive-deps
  const [form, setForm] = useState(saved);
  useEffect(() => { setForm(saved); }, [saved.schedule, saved.day, saved.weekday, saved.threshold]); // eslint-disable-line react-hooks/exhaustive-deps
  const [showErr, setShowErr] = useState(false);
  const [saving, setSaving] = useState(false);
  const problem = prefProblem(form, { minCents, maxCents });
  const dirty = JSON.stringify(prefBody(form)) !== JSON.stringify(prefBody(saved));
  const savePref = async () => {
    if (problem) { setShowErr(true); return; }
    setSaving(true);
    try {
      await savePayoutPref(token, prefBody(form));
      toast({ tone: "success", title: t("aff.mp.pref.saved") });
      setShowErr(false);
      onReload?.();
    } catch {
      toast({ tone: "error", title: t("aff.mp.pref.err") });
    } finally {
      setSaving(false);
    }
  };

  const stepMsg = step === 0 ? t("aff.mp.msg.0") : step === 1 ? t(stripe.requirements_due ? "aff.mp.msg.1due" : "aff.mp.msg.1") : t("aff.mp.msg.2");
  return (
    <div className="adm-card mp" data-testid="pd-mypayouts" data-step={step}>
      <h3><Icon name="wallet" size={16} />{t("aff.mp.title")}</h3>

      <ol className="mp-steps" aria-label={t("aff.mp.steps")} data-testid="mp-steps">
        {[0, 1, 2].map((i) => (
          <li key={i} className={`mp-step ${i < step ? "done" : ""} ${i === step ? "cur" : ""}`} aria-current={i === step ? "step" : undefined} data-step={i}>
            <b aria-hidden="true">{i < step ? "✓" : i + 1}</b>{t(`aff.mp.step.${i}`)}
          </li>
        ))}
      </ol>
      <p className="mp-msg" data-testid="mp-stepmsg">{stepMsg}</p>
      {stripe.bank_payout_failed === true && <p className="mp-msg bad" role="alert" data-testid="mp-bankfailed">{t("aff.mp.bankFailed")}</p>}
      {msg.text && <p className={`mp-msg ${msg.tone}`} role={msg.tone === "bad" ? "alert" : "status"} data-testid="mp-notice">{msg.text}</p>}
      <div className="mp-actions">
        <button type="button" className="btn-sm primary" disabled={Boolean(busy)} onClick={() => go(step === 2 ? "dashboard" : "connect")} data-testid="mp-stripe-btn">
          <Icon name={step === 2 ? "external" : "link"} size={14} />{busy === "connect" || busy === "dashboard" ? t("aff.mp.opening") : t(`aff.mp.btn.${step}`)}
        </button>
      </div>

      <div className="mp-kpis">
        <div className="mp-kpi good" data-testid="mp-available">
          <small>{t("aff.mp.avail")}</small>
          <b data-k="available">{avail == null ? "—" : fmtMoney(avail / 100, cur, lang)}</b>
          <em>{t("aff.mp.availHint")}</em>
        </div>
        <div className="mp-kpi" data-testid="mp-next">
          <small>{t("aff.mp.next")}</small>
          <b className={nx.reason ? "mp-when" : ""} data-k="next">{nx.when}</b>
          {nx.reason ? <em data-testid="mp-next-reason">{nx.reason}</em> : null}
        </div>
      </div>

      <details className="mp-fold" open data-testid="mp-pref">
        <summary><Icon name="calendar" size={16} />{t("aff.mp.pref.title")}{!showErr && saved && data?.payout_pref ? <small className="muted" style={{ fontWeight: 400 }}> · {prefSummary(t, lang, data.payout_pref)}</small> : null}</summary>
        <div style={{ display: "grid", gap: 10, marginTop: 8 }}>
          <PayoutPrefPicker value={form} onChange={setForm} minCents={minCents} maxCents={maxCents} showErrors={showErr} name="mp-pref" />
          <div className="mp-actions">
            <button type="button" className="btn-sm primary" disabled={saving || !dirty} onClick={savePref} data-testid="mp-pref-save">{saving ? t("aff.mp.pref.saving") : t("aff.mp.pref.save")}</button>
          </div>
        </div>
      </details>

      <div data-testid="mp-history">
        <h4 style={{ margin: "4px 0 8px", fontSize: 15 }}>{t("aff.mp.hist.title")}</h4>
        {payouts.length === 0 ? <p className="muted" style={{ margin: 0 }} data-testid="mp-hist-empty">{t("aff.mp.hist.empty")}</p> : (
          <ul className="mp-hist">
            {payouts.map((p) => {
              const st = payoutState(p.status);
              const when = st === "failed" ? p.failed_at || p.created_at : p.paid_at || p.created_at;
              const trig = ["auto", "manual", "retry"].includes(p.trigger) ? t(`aff.mp.trigger.${p.trigger}`) : "";
              return (
                <li key={p.id} className={st} data-testid="mp-pay-row" data-status={st}>
                  <span><b>{fmtMoney(payoutCents(p) / 100, p.currency_code || cur, lang)}</b> <small className="muted" style={{ display: "inline" }}>· {shortDate(when, lang)}{trig ? ` · ${trig}` : ""}</small></span>
                  <span className={`mp-chip ${st}`}>{st === "paid" ? <Icon name="check" size={12} /> : null}{t(`aff.mp.status.${st}`)}</span>
                  {st === "failed" ? <small data-testid="mp-fail-reason">{t(`aff.mp.fail.${failCode(p.failure_reason)}`)}</small> : null}
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </div>
  );
}
