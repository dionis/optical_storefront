// Dónde se usa: /afiliados — página pública del programa de afiliados (el enlace que se cuelga en redes). Explica el programa
// y recibe la solicitud: nombre, email, celular, contraseña, nota opcional y forma de pago opcional.
// Reglas (SPEC-F18 · P2): la solicitud queda PENDIENTE hasta que el dueño la aprueba (o se aprueba sola si él lo activó);
//   · la contraseña va solo en el cuerpo del POST (nunca en la URL, nunca en el almacenamiento del navegador);
//   · el campo `website` es una trampa oculta: una persona lo deja vacío; con él relleno el servidor responde 200 sin crear nada,
//     y esta pantalla muestra «recibida» igual (no bloquea nada);
//   · sin tarjeta de débito/crédito: la forma de pago es Zelle, PayPal, Venmo, Cash App, transferencia u otro, y es opcional;
//   · si el servidor dice `signup_enabled: false`, solo se muestra «No estamos aceptando solicitudes ahora».
// F19 (7-dic-2026): «¿Cómo quieres cobrar?» (mensual · semanal · por monto) se envía como `payout_pref`. Solo se ofrece si el servidor ya lo
//   entiende (su `config` trae `payout_min_cents`); con un servidor anterior no se muestra algo que se ignoraría. Con F19 tampoco se piden
//   datos bancarios aquí (la conexión con Stripe va después de la aprobación).
// Lee: GET /store/affiliates/config · Escribe: POST /store/affiliates/apply
// Usa: data/affiliates.js, data/fieldRules.js, components/PasswordInput.jsx, data/policies/slugs.js
import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { useLang } from "../i18n/LanguageContext.jsx";
import { TENANT, pageTitle } from "../config/tenant.js";
import PasswordInput from "../components/PasswordInput.jsx";
import FieldError from "../components/FieldError.jsx";
import { applyAffiliate, fetchAffiliateConfig, passwordProblem, passwordStrength } from "../data/affiliates.js";
import { prefBody, prefProblem, prefToForm } from "../data/affiliatePayouts.js";
import PayoutPrefPicker from "../components/PayoutPrefPicker.jsx";
import { emailProblem, LIMITS, nameProblem, phoneProblem, typedEmail, typedPhone } from "../data/fieldRules.js";
import { track } from "../data/telemetry.js";
import "../styles/affiliates.css";

const DEFAULT_METHODS = ["zelle", "paypal", "venmo", "cashapp", "bank_transfer", "other"];
const methodKey = (m) => String(m?.key ?? m?.id ?? m?.value ?? m ?? "");

/** Cuenta de pago de la solicitud: solo lo que pide el método (sin tarjetas, sin número de tarjeta). null si no eligió método. */
export function buildApplyPayout(p) {
  if (!p?.method) return null;
  const out = { method: p.method, holder_name: String(p.holder_name || "").trim(), entity_type: "individual", country: "US", currency: "USD" };
  if (p.method === "bank_transfer") {
    out.bank_name = String(p.bank_name || "").trim();
    out.account_type = "checking";
    out.account_number = String(p.account_number || "").trim();
    if (String(p.routing || "").trim()) out.routing_or_swift = String(p.routing).trim();
  } else if (p.method === "paypal") {
    out.paypal_recipient_type = "EMAIL";
    out.paypal_recipient_value = String(p.identifier || "").trim();
  } else {
    out.identifier = String(p.identifier || "").trim();
  }
  return out;
}

const EMPTY = { name: "", email: "", phone: "", password: "", note: "", accept: false, website: "", payout: { method: "", holder_name: "", identifier: "", bank_name: "", account_number: "", routing: "" } };

export default function Affiliates() {
  const { t } = useLang();
  const [cfg, setCfg] = useState(null);
  // F20: la página de solicitud se vio (medición anónima; ningún dato del formulario).
  useEffect(() => { track("affiliate_signup_view"); }, []);
  const minRaw = cfg?.payout?.min_cents ?? cfg?.payout_min_cents, maxRaw = cfg?.payout?.max_per_payout_cents ?? cfg?.max_per_payout_cents;
  const minCents = Number.isFinite(Number(minRaw)) && minRaw !== null && minRaw !== undefined ? Number(minRaw) : null;
  const maxCents = Number.isFinite(Number(maxRaw)) && maxRaw !== null && maxRaw !== undefined ? Number(maxRaw) : null;
  const f19 = minCents != null; // el servidor entiende `payout_pref`
  const [f, setF] = useState(EMPTY);
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [done, setDone] = useState(false);
  const [pref, setPref] = useState(() => prefToForm(null));

  useEffect(() => {
    const prev = document.title;
    document.title = pageTitle(t("aff.meta.title"));
    return () => { document.title = prev; };
  }, [t]);
  useEffect(() => {
    let on = true;
    fetchAffiliateConfig().then((c) => { if (on) setCfg(c || {}); }).catch(() => { if (on) setCfg({ _failed: true }); });
    return () => { on = false; };
  }, []);

  const methods = useMemo(() => {
    const list = Array.isArray(cfg?.payout_methods) && cfg.payout_methods.length ? cfg.payout_methods.map(methodKey).filter(Boolean) : DEFAULT_METHODS;
    return list.filter((m) => m !== "stripe_connect" && !(f19 && m === "bank_transfer"));
  }, [cfg, f19]);

  const set = (k, v) => setF((x) => ({ ...x, [k]: v }));
  const setP = (k, v) => setF((x) => ({ ...x, payout: { ...x.payout, [k]: v } }));
  const pwKey = passwordProblem(f.password, { email: f.email, name: f.name });
  const problems = {
    name: nameProblem(f.name, true),
    email: emailProblem(f.email, true),
    phone: phoneProblem(f.phone, true),
    password: f.password ? pwKey : "aff.err.pwShort",
    accept: f.accept ? null : "aff.err.accept",
    pref: f19 ? prefProblem(pref, { minCents, maxCents }) : null,
  };
  const [showErrors, setShowErrors] = useState(false);
  const shown = (k) => (showErrors || (k !== "accept" && f[k]) ? problems[k] : null);
  const strength = passwordStrength(f.password);

  const submit = async (e) => {
    e.preventDefault();
    setErr("");
    if (Object.values(problems).some(Boolean)) { setShowErrors(true); return; }
    setBusy(true);
    try {
      const body = {
        name: f.name.trim(),
        email: f.email.trim(),
        phone: f.phone.trim(),
        password: f.password,
        website: f.website,
        ...(f.note.trim() ? { signup_note: f.note.trim() } : {}),
        ...(f.payout.method ? { payout_account: buildApplyPayout(f.payout) } : {}),
        ...(f19 ? { payout_pref: prefBody(pref) } : {}),
      };
      await applyAffiliate(body);
      setF(EMPTY); // la contraseña no queda en memoria de la pantalla
      setPref(prefToForm(null));
      setDone(true);
    } catch (ex) {
      setErr(ex?.status === 429 ? t("aff.err.tooMany") : ex?.status === 400 || ex?.status === 422 ? t("aff.err.invalid") : t("aff.err.generic"));
    } finally {
      setBusy(false);
    }
  };

  const closed = cfg && cfg.signup_enabled === false;

  return (
    <section className="aff-wrap">
      <header className="aff-hero">
        <p className="aff-eyebrow">{t("aff.eyebrow", { brand: TENANT.name })}</p>
        <h1>{t("aff.title")}</h1>
        <p className="aff-lead">{t("aff.lead", { brand: TENANT.name })}</p>
      </header>

      <ol className="aff-steps" aria-label={t("aff.how.title")}>
        <li><b>1</b><span><strong>{t("aff.how.1.t")}</strong>{t("aff.how.1.d")}</span></li>
        <li><b>2</b><span><strong>{t("aff.how.2.t")}</strong>{t("aff.how.2.d")}</span></li>
        <li><b>3</b><span><strong>{t("aff.how.3.t")}</strong>{t("aff.how.3.d")}</span></li>
      </ol>

      {done ? (
        <div className="aff-card aff-done" role="status" data-testid="aff-done">
          <h2>{t("aff.done.title")}</h2>
          <p>{t("aff.done.body")}</p>
          <Link className="btn btn-primary" to="/">{t("aff.done.home")}</Link>
        </div>
      ) : !cfg ? (
        <div className="aff-card" aria-busy="true"><div className="aff-skel" /><div className="aff-skel" /><div className="aff-skel" /></div>
      ) : closed ? (
        <div className="aff-card aff-closed" role="status" data-testid="aff-closed">
          <h2>{t("aff.closed.title")}</h2>
          <p>{t("aff.closed.body")}</p>
        </div>
      ) : (
        <form className="aff-card" onSubmit={submit} noValidate data-testid="aff-form">
          <h2>{t("aff.form.title")}</h2>
          <div className="aff-grid">
            <label className="aff-field">
              <span>{t("aff.f.name")} *</span>
              <input value={f.name} maxLength={LIMITS.name} autoComplete="name" aria-invalid={shown("name") ? true : undefined} onChange={(e) => set("name", e.target.value)} />
              <FieldError error={shown("name")} />
            </label>
            <label className="aff-field">
              <span>{t("aff.f.email")} *</span>
              <input type="email" inputMode="email" value={f.email} maxLength={LIMITS.email} autoComplete="email" aria-invalid={shown("email") ? true : undefined} onChange={(e) => set("email", typedEmail(e.target.value))} />
              <FieldError error={shown("email")} />
              <small>{t("aff.f.emailHint")}</small>
            </label>
            <label className="aff-field">
              <span>{t("aff.f.phone")} *</span>
              <input type="tel" inputMode="tel" value={f.phone} maxLength={LIMITS.phone} autoComplete="tel" aria-invalid={shown("phone") ? true : undefined} onChange={(e) => set("phone", typedPhone(e.target.value))} />
              <FieldError error={shown("phone")} />
            </label>
            <label className="aff-field">
              <span>{t("aff.f.password")} *</span>
              <PasswordInput value={f.password} maxLength={128} autoComplete="new-password" aria-invalid={shown("password") ? true : undefined} onChange={(e) => set("password", e.target.value)} />
              <div className={`aff-meter s${strength}`} aria-hidden="true"><i /><i /><i /><i /></div>
              <small>{f.password ? t(`aff.pw.${strength}`) : t("aff.f.passwordHint")}</small>
              <FieldError error={shown("password")} />
            </label>
          </div>

          <label className="aff-field">
            <span>{t("aff.f.note")}</span>
            <textarea rows={3} maxLength={500} value={f.note} onChange={(e) => set("note", e.target.value)} placeholder={t("aff.f.notePh")} />
          </label>

          {f19 && (
            <section className="aff-pay-intro" data-testid="aff-how-paid">
              <h3 style={{ margin: 0, fontSize: 17, color: "#182a4e" }}>{t("aff.pay.how.title")}</h3>
              <PayoutPrefPicker value={pref} onChange={setPref} minCents={minCents} maxCents={maxCents} showErrors={showErrors} name="aff-pref" />
              <p className="pp-note">{t("aff.pay.how.note")}</p>
            </section>
          )}

          <details className="aff-more">
            <summary>{t("aff.pay.title")}</summary>
            <p className="aff-hint">{t("aff.pay.hint")}</p>
            <div className="aff-grid">
              <label className="aff-field">
                <span>{t("aff.pay.method")}</span>
                <select value={f.payout.method} onChange={(e) => setP("method", e.target.value)}>
                  <option value="">{t("aff.pay.later")}</option>
                  {methods.map((m) => <option key={m} value={m}>{t(`aff.method.${m}`) === `aff.method.${m}` ? m : t(`aff.method.${m}`)}</option>)}
                </select>
              </label>
              {f.payout.method && (
                <label className="aff-field">
                  <span>{t("aff.pay.holder")}</span>
                  <input value={f.payout.holder_name} maxLength={120} onChange={(e) => setP("holder_name", e.target.value)} />
                </label>
              )}
              {f.payout.method === "bank_transfer" ? (
                <>
                  <label className="aff-field"><span>{t("aff.pay.bank")}</span><input value={f.payout.bank_name} onChange={(e) => setP("bank_name", e.target.value)} /></label>
                  <label className="aff-field"><span>{t("aff.pay.account")}</span><input inputMode="numeric" autoComplete="off" value={f.payout.account_number} onChange={(e) => setP("account_number", e.target.value.replace(/[^\d\s-]/g, ""))} /></label>
                  <label className="aff-field"><span>{t("aff.pay.routing")}</span><input inputMode="numeric" autoComplete="off" value={f.payout.routing} onChange={(e) => setP("routing", e.target.value.replace(/[^\dA-Za-z\s-]/g, ""))} /></label>
                </>
              ) : f.payout.method ? (
                <label className="aff-field"><span>{t(f.payout.method === "paypal" ? "aff.pay.paypal" : "aff.pay.identifier")}</span><input value={f.payout.identifier} onChange={(e) => setP("identifier", e.target.value)} /></label>
              ) : null}
            </div>
            <p className="aff-hint">{t("aff.pay.noCards")}</p>
          </details>

          {/* Campo trampa: fuera de la vista y del teclado. Una persona no lo ve ni lo llena. */}
          <div className="aff-trap" aria-hidden="true">
            <label>Website<input tabIndex={-1} autoComplete="off" name="website" value={f.website} onChange={(e) => set("website", e.target.value)} /></label>
          </div>

          <label className="aff-check">
            <input type="checkbox" checked={f.accept} onChange={(e) => set("accept", e.target.checked)} aria-invalid={shown("accept") ? true : undefined} />
            <span>
              {t("aff.accept.pre")} <Link to="/politicas/terminos" target="_blank" rel="noopener">{t("aff.accept.terms")}</Link> {t("aff.accept.and")} <Link to="/politicas/privacidad" target="_blank" rel="noopener">{t("aff.accept.privacy")}</Link>.
            </span>
          </label>
          <FieldError error={shown("accept")} />

          {err && <p className="aff-error" role="alert">{err}</p>}
          <button className="btn btn-primary aff-submit" disabled={busy}>{busy ? <><span className="btn-spin" aria-hidden="true" /> {t("aff.sending")}</> : t("aff.send")}</button>
          <p className="aff-login">{t("aff.haveAccount")} <Link to="/promotor">{t("aff.loginLink")}</Link></p>
        </form>
      )}
    </section>
  );
}
