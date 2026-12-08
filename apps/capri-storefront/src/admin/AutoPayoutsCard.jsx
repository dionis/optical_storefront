// Dónde se usa: Referidos (/admin?tab=referrals), tarjeta «Pagos automáticos» sobre las pestañas. F19 (7-dic-2026): estado de Stripe (no configurado / modo de
// prueba / en vivo; webhook sí o no), interruptor «Pagar automáticamente» (respuesta inmediata, patrón F10; apagado y con explicación si Stripe no está
// configurado), días de espera, mínimo por pago, topes y correos de aviso. Son AJUSTES del dueño: el importe de cada pago lo calcula el servidor.
// Lee: GET /admin/referrals/settings (lo lee Referrals.jsx y se lo pasa; claves F19 + `stripe`)
// Escribe: PATCH /admin/referrals/settings { auto_payouts_enabled } o { payout_hold_days, payout_min_cents, max_per_payout_cents, max_per_day_cents, payout_notify_emails }
// Usa: adminPayouts.js, adminReferrals.js, ui/index.js
// Lo usan: Referrals.jsx
// Estilos: f19-payouts.css
import { useEffect, useState } from "react";
import { useLang } from "../i18n/LanguageContext.jsx";
import { useFeedback } from "../components/Feedback.jsx";
import Icon from "./icons.jsx";
import { saveAffiliateSettings } from "./adminReferrals.js";
import { dollarsToCents } from "./adminPayouts.js";
import { Badge, Toggle } from "./ui/index.js";
import "./f19-payouts.css";

const cents2s = (c) => (c == null ? "" : (c / 100).toFixed(2).replace(/\.00$/, ""));
const EMAIL = /^[^\s@,;]+@[^\s@,;]+\.[^\s@,;]{2,}$/;
const splitEmails = (v) => String(v || "").split(/[\s,;]+/).map((x) => x.trim()).filter(Boolean);

/** Valida el formulario. Devuelve `{ field: claveDeError }` (vacío = bien). Los importes son configuración del dueño, no un pago. */
export function problemsOf(f) {
  const e = {};
  const hold = f.hold === "" ? null : Number(f.hold);
  if (hold != null && (!Number.isInteger(hold) || hold < 0 || hold > 365)) e.hold = "adm.f19.err.hold";
  const min = f.min === "" ? null : dollarsToCents(f.min);
  const mp = f.maxPayout === "" ? null : dollarsToCents(f.maxPayout);
  const md = f.maxDay === "" ? null : dollarsToCents(f.maxDay);
  if (f.min !== "" && min == null) e.min = "adm.f19.err.money";
  if (f.maxPayout !== "" && (mp == null || mp <= 0)) e.maxPayout = "adm.f19.err.money";
  if (f.maxDay !== "" && (md == null || md <= 0)) e.maxDay = "adm.f19.err.money";
  if (!e.min && !e.maxPayout && min != null && mp != null && mp < min) e.maxPayout = "adm.f19.err.maxLtMin";
  if (!e.maxPayout && !e.maxDay && mp != null && md != null && md < mp) e.maxDay = "adm.f19.err.dayLtPayout";
  const mails = splitEmails(f.emails);
  if (mails.length > 10 || mails.some((m) => !EMAIL.test(m))) e.emails = "adm.f19.err.emails";
  return e;
}

export default function AutoPayoutsCard({ pay, setPay, toggles, failToast, errText }) {
  const { t } = useLang();
  const { toast } = useFeedback();
  const [f, setF] = useState({ hold: "", min: "", maxPayout: "", maxDay: "", emails: "" });
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    setF({ hold: String(pay.holdDays ?? ""), min: cents2s(pay.minCents), maxPayout: cents2s(pay.maxPerPayoutCents), maxDay: cents2s(pay.maxPerDayCents), emails: pay.emails || "" });
  }, [pay.holdDays, pay.minCents, pay.maxPerPayoutCents, pay.maxPerDayCents, pay.emails]);

  const st = pay.stripe;
  const stripeTone = !st.configured ? "warn" : st.mode === "live" ? "ok" : "info";
  const stripeText = !st.configured ? t("adm.f19.stripe.none") : st.mode === "live" ? t("adm.f19.stripe.live") : t("adm.f19.stripe.test");
  const errs = problemsOf(f);
  const dirty = f.hold !== String(pay.holdDays ?? "") || f.min !== cents2s(pay.minCents) || f.maxPayout !== cents2s(pay.maxPerPayoutCents) || f.maxDay !== cents2s(pay.maxPerDayCents) || f.emails !== (pay.emails || "");

  const flip = (next) => toggles.run("aff:auto_payouts", next, {
    base: Boolean(pay.auto),
    apply: (v) => setPay((s) => ({ ...s, auto: v })),
    revert: (v) => setPay((s) => ({ ...s, auto: v })),
    send: (v) => saveAffiliateSettings({ auto_payouts_enabled: v }),
    onSaved: () => toast({ tone: "success", title: t("adm.f19.card.saved") }),
    onFail: (e, retry) => failToast(e?.reason === "stripe_not_configured" ? t("adm.f19.err.noStripe") : e?.status === 403 ? t("adm.f19.err.noPerm") : errText(e), retry),
  });

  const save = async () => {
    if (Object.keys(errs).length) return;
    const body = {};
    if (f.hold !== "") body.payout_hold_days = Number(f.hold);
    if (f.min !== "") body.payout_min_cents = dollarsToCents(f.min);
    if (f.maxPayout !== "") body.max_per_payout_cents = dollarsToCents(f.maxPayout);
    if (f.maxDay !== "") body.max_per_day_cents = dollarsToCents(f.maxDay);
    body.payout_notify_emails = splitEmails(f.emails).join(", ");
    setBusy(true);
    try {
      await saveAffiliateSettings(body);
      setPay((s) => ({ ...s, holdDays: body.payout_hold_days ?? s.holdDays, minCents: body.payout_min_cents ?? s.minCents, maxPerPayoutCents: body.max_per_payout_cents ?? s.maxPerPayoutCents, maxPerDayCents: body.max_per_day_cents ?? s.maxPerDayCents, emails: body.payout_notify_emails }));
      toast({ tone: "success", title: t("adm.f19.card.saved") });
    } catch (e) { toast({ tone: "error", title: e?.status === 403 ? t("adm.f19.err.noPerm") : errText(e) }); } finally { setBusy(false); }
  };

  const field = (key, label, hint, unit, props = {}) => (
    <label className="adm-field f19-field">
      {label}
      <span className="f18-unit">
        {unit === "$" && <i>$</i>}
        <input className="adm-input" value={f[key]} onChange={(e) => setF((x) => ({ ...x, [key]: e.target.value }))} aria-invalid={errs[key] ? true : undefined} data-testid={`pay-${key}`} {...props} />
        {unit && unit !== "$" && <i>{unit}</i>}
      </span>
      {errs[key] ? <small className="f19-err" role="alert">{t(errs[key])}</small> : hint ? <small className="muted">{hint}</small> : null}
    </label>
  );

  return (
    <div className="adm-card f19-card" data-testid="auto-payouts-card">
      <div className="f19-card-head">
        <span className="f18-public-title"><Icon name="wallet" size={16} />{t("adm.f19.card.title")}</span>
        <span className="f19-badges" data-testid="stripe-state" data-configured={st.configured ? "1" : "0"} data-mode={st.mode || ""}>
          <Badge tone={stripeTone} dot>{stripeText}</Badge>
          {st.configured && <Badge tone={st.webhook ? "ok" : "warn"} dot>{st.webhook ? t("adm.f19.webhook.yes") : t("adm.f19.webhook.no")}</Badge>}
        </span>
      </div>
      <div className="f19-auto">
        <Toggle on={pay.auto} disabled={!st.configured} label={t("adm.f19.auto.label")} onChange={flip} testId="set-auto-payouts" />
        <span>
          <b>{t("adm.f19.auto.label")}</b>
          <small className="muted f19-block" data-testid="auto-hint">{st.configured ? (pay.auto ? t("adm.f19.auto.onHint") : t("adm.f19.auto.offHint")) : t("adm.f19.auto.needStripe")}</small>
          {st.configured && !st.webhook && <small className="f19-err f19-block" data-testid="webhook-warn">{t("adm.f19.webhook.warn")}</small>}
        </span>
      </div>
      <details className="f18-settings" open>
        <summary>{t("adm.f19.card.rules")}</summary>
        <div className="f19-grid">
          {field("hold", t("adm.f19.field.hold"), t("adm.f19.field.holdHint"), t("adm.f19.unit.days"), { type: "number", min: "0", max: "365", step: "1", inputMode: "numeric" })}
          {field("min", t("adm.f19.field.min"), t("adm.f19.field.minHint"), "$", { inputMode: "decimal" })}
          {field("maxPayout", t("adm.f19.field.maxPayout"), t("adm.f19.field.maxPayoutHint"), "$", { inputMode: "decimal" })}
          {field("maxDay", t("adm.f19.field.maxDay"), t("adm.f19.field.maxDayHint"), "$", { inputMode: "decimal" })}
          <label className="adm-field f19-field f19-wide">
            {t("adm.f19.field.emails")}
            <input className="adm-input" type="text" value={f.emails} onChange={(e) => setF((x) => ({ ...x, emails: e.target.value }))} aria-invalid={errs.emails ? true : undefined} placeholder="dueno@ejemplo.com, caja@ejemplo.com" data-testid="pay-emails" />
            {errs.emails ? <small className="f19-err" role="alert">{t(errs.emails)}</small> : <small className="muted">{t("adm.f19.field.emailsHint")}</small>}
          </label>
        </div>
        <div className="f19-save">
          <button type="button" className="btn-sm primary" disabled={busy || !dirty || Object.keys(errs).length > 0} onClick={save} data-testid="pay-save">{t("adm.f19.card.save")}</button>
        </div>
      </details>
    </div>
  );
}
