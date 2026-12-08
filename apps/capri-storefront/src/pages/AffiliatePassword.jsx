// Dónde se usa: /afiliados/clave?t=TOKEN — la afiliada llega desde el enlace del correo de «Olvidé mi contraseña» y fija una
// contraseña nueva. El token se lee una vez y se QUITA de la barra de direcciones (history.replaceState); viaja solo en el cuerpo
// del POST /store/affiliates/password/reset. La contraseña nunca va en la URL, ni en un log, ni en el almacenamiento del navegador.
import { useEffect, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { useLang } from "../i18n/LanguageContext.jsx";
import { pageTitle } from "../config/tenant.js";
import PasswordInput from "../components/PasswordInput.jsx";
import FieldError from "../components/FieldError.jsx";
import { passwordProblem, passwordStrength, resetAffiliatePassword } from "../data/affiliates.js";
import "../styles/affiliates.css";

export default function AffiliatePassword() {
  const { t } = useLang();
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const [token] = useState(() => params.get("t") || "");
  const [pw, setPw] = useState("");
  const [again, setAgain] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [done, setDone] = useState(false);
  const [showErrors, setShowErrors] = useState(false);

  useEffect(() => {
    const prev = document.title;
    document.title = pageTitle(t("aff.reset.title"));
    return () => { document.title = prev; };
  }, [t]);
  // El token ya está en memoria: fuera de la dirección (historial, capturas, «compartir página»).
  useEffect(() => { if (token) navigate("/afiliados/clave", { replace: true }); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const problem = passwordProblem(pw);
  const mismatch = pw !== again ? "aff.err.pwMismatch" : null;
  const strength = passwordStrength(pw);

  const submit = async (e) => {
    e.preventDefault();
    setErr("");
    if (problem || mismatch) { setShowErrors(true); return; }
    setBusy(true);
    try {
      await resetAffiliatePassword(token, pw);
      setPw(""); setAgain("");
      setDone(true);
    } catch (ex) {
      setErr(ex?.status === 400 || ex?.status === 401 || ex?.status === 410 ? t("aff.reset.expired") : t("aff.err.generic"));
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="aff-wrap aff-narrow">
      <header className="aff-hero"><h1>{t("aff.reset.title")}</h1></header>
      {done ? (
        <div className="aff-card aff-done" role="status" data-testid="aff-reset-done">
          <h2>{t("aff.reset.done")}</h2>
          <Link className="btn btn-primary" to="/promotor">{t("aff.loginLink")}</Link>
        </div>
      ) : !token ? (
        <div className="aff-card" role="alert"><p>{t("aff.reset.expired")}</p><Link className="btn btn-primary" to="/promotor">{t("aff.reset.again")}</Link></div>
      ) : (
        <form className="aff-card" onSubmit={submit} noValidate>
          <label className="aff-field">
            <span>{t("aff.reset.new")}</span>
            <PasswordInput value={pw} maxLength={128} autoComplete="new-password" onChange={(e) => setPw(e.target.value)} />
            <div className={`aff-meter s${strength}`} aria-hidden="true"><i /><i /><i /><i /></div>
            <small>{pw ? t(`aff.pw.${strength}`) : t("aff.f.passwordHint")}</small>
            {showErrors && <FieldError error={problem} />}
          </label>
          <label className="aff-field">
            <span>{t("aff.reset.repeat")}</span>
            <PasswordInput value={again} maxLength={128} autoComplete="new-password" onChange={(e) => setAgain(e.target.value)} />
            {showErrors && <FieldError error={mismatch} />}
          </label>
          {err && <p className="aff-error" role="alert">{err}</p>}
          <button className="btn btn-primary aff-submit" disabled={busy}>{busy ? <span className="btn-spin" aria-hidden="true" /> : t("aff.reset.save")}</button>
        </form>
      )}
    </section>
  );
}
