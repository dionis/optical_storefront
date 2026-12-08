// Dónde se usa: /promotor — acceso y panel de la promotora (afiliada). SellerDashboard.jsx lo monta en esa ruta; `/vendedor`
// sigue con el portal de siempre.
// Acceso (SPEC-F18 · P2):
//   · sin `?t=` ni sesión → formulario de email + contraseña («Olvidé mi contraseña»); `POST /store/affiliates/login`;
//   · el token devuelto (el MISMO del enlace del panel) vive en `sessionStorage` y se borra al salir o al caducar (401);
//   · `?t=TOKEN` (acceso antiguo) sigue funcionando igual;
//   · mensajes claros: pendiente (403 pending), inactiva (403 inactive), bloqueada (429 locked); un fallo cualquiera es SIEMPRE el
//     mismo mensaje genérico (no revela si el correo existe).
// Panel: su enlace + un botón por canal (copian `…/r/CODIGO/<canal>`), filtro de fechas (hoy, 7 días, mes, mes pasado, rango),
//   tarjetas Clics · Compras · Ventas · Ganado · Por cobrar, tabla «Por canal», lista de compras SIN datos del cliente, pagos
//   recibidos, «Mi forma de pago» (SelfEditForm) y «Cambiar contraseña». Pensado para el teléfono (390 px).
// Seguridad: la contraseña nunca va en URL, log ni almacenamiento; el token solo en sessionStorage; no se piden tarjetas.
// Lee: GET /store/seller-dashboard?token&from&to · Escribe: POST /store/affiliates/login|password/forgot, POST /store/promoter/password
import "../i18n/adminDict.js";
import { useCallback, useEffect, useMemo, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { useLang } from "../i18n/LanguageContext.jsx";
import { useFeedback } from "../components/Feedback.jsx";
import PasswordInput from "../components/PasswordInput.jsx";
import FieldError from "../components/FieldError.jsx";
import { TENANT } from "../config/tenant.js";
import { fetchSellerDashboard } from "../data/referral.js";
import {
  changeAffiliatePassword, clearAffiliateToken, forgotAffiliatePassword, getAffiliateToken, loginAffiliate,
  passwordProblem, passwordStrength, setAffiliateToken,
} from "../data/affiliates.js";
import { emailProblem, typedEmail } from "../data/fieldRules.js";
import { copyText, onThisOrigin } from "../admin/adminSellers.js";
import { downloadQrSvg, fixPromoterOrigin, qrSvgMarkup } from "../admin/adminReferrals.js";
import { money as fmtMoney, shortDate, stageErrorText } from "../admin/adminOrders.js";
import { addMonthsYmd, monthEndYmd, monthStartYmd, todayYmd, addDaysYmd, isYmd } from "../admin/ui/dates.js";
import Icon from "../admin/icons.jsx";
import SelfEditForm from "./SelfEditForm.jsx";
import MyPayouts from "./PromoterPayouts.jsx";
import { hasPayoutsApi, payoutState } from "../data/affiliatePayouts.js";
import "../admin/admin.css";
import "../admin/referrals.css";
import "../styles/affiliates.css";
import "../styles/promoter-portal.css";

export const CHANNEL_ORDER = ["facebook", "instagram", "tiktok", "youtube", "whatsapp", "x", "telegram", "email", "other"];
const CH_ICON = { facebook: "facebook", instagram: "instagram", tiktok: "tiktok", youtube: "youtube", whatsapp: "whatsapp", telegram: "message", x: "share", email: "mail", link: "link", other: "globe" };
const PRESETS = ["today", "7d", "month", "lastMonth", "custom"];

/** Ventana de fechas (YYYY-MM-DD, día de la tienda) de cada preajuste. `custom` usa lo que escribió la persona. */
export function presetRange(key, custom = {}, today = todayYmd()) {
  if (key === "today") return { from: today, to: today };
  if (key === "7d") return { from: addDaysYmd(today, -6), to: today };
  if (key === "lastMonth") { const p = addMonthsYmd(monthStartYmd(today), -1); return { from: monthStartYmd(p), to: monthEndYmd(p) }; }
  if (key === "custom") return { from: custom.from || "", to: custom.to || "" };
  return { from: monthStartYmd(today), to: today };
}

const fixUrl = (u) => {
  try { const x = new URL(u); return x.hostname === "localhost" || x.hostname === "127.0.0.1" ? `${window.location.origin}${x.pathname}${x.search}${x.hash}` : u; } catch { return u; }
};
const chLabel = (t, c) => (t(`aff.ch.${c}`) === `aff.ch.${c}` ? c : t(`aff.ch.${c}`));

/** Formulario de acceso con «Olvidé mi contraseña». Un fallo cualquiera dice lo mismo (no revela si el correo existe). */
function LoginForm({ onLoggedIn, notice }) {
  const { t } = useLang();
  const [mode, setMode] = useState("login"); // login | forgot | forgotDone
  const [email, setEmail] = useState("");
  const [pw, setPw] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [showErrors, setShowErrors] = useState(false);

  const submitLogin = async (e) => {
    e.preventDefault();
    setErr("");
    if (emailProblem(email, true) || !pw) { setShowErrors(true); return; }
    setBusy(true);
    try {
      const res = await loginAffiliate(email.trim(), pw);
      setPw("");
      if (!res?.token) throw Object.assign(new Error("no token"), { reason: "invalid" });
      onLoggedIn(res.token);
    } catch (ex) {
      const r = ex?.reason;
      setErr(r === "pending" ? t("aff.login.pending") : r === "inactive" ? t("aff.login.inactive") : r === "locked" || ex?.status === 429 ? t("aff.login.locked")
        : ex?.status && ex.status !== 401 && ex.status < 500 && !r ? t("aff.login.invalid") : ex?.status >= 500 || !ex?.status ? t("aff.err.generic") : t("aff.login.invalid"));
      setPw("");
    } finally {
      setBusy(false);
    }
  };
  const submitForgot = async (e) => {
    e.preventDefault();
    setErr("");
    if (emailProblem(email, true)) { setShowErrors(true); return; }
    setBusy(true);
    try { await forgotAffiliatePassword(email.trim()); } catch { /* siempre la misma respuesta: no se revela nada */ }
    setBusy(false);
    setMode("forgotDone");
  };

  return (
    <div className="aff-card pd-login" data-testid="pd-login">
      <h2>{mode === "login" ? t("aff.login.title") : t("aff.forgot.title")}</h2>
      {notice && <p className="pd-notice" role="status">{notice}</p>}
      {mode === "forgotDone" ? (
        <>
          <p role="status" data-testid="pd-forgot-done">{t("aff.forgot.done")}</p>
          <button type="button" className="btn btn-outline" onClick={() => setMode("login")}>{t("aff.forgot.back")}</button>
        </>
      ) : (
        <form onSubmit={mode === "login" ? submitLogin : submitForgot} noValidate style={{ display: "grid", gap: 14 }}>
          {mode === "forgot" && <p>{t("aff.forgot.lead")}</p>}
          <label className="aff-field">
            <span>{t("aff.f.email")}</span>
            <input type="email" inputMode="email" autoComplete="username" value={email} onChange={(e) => setEmail(typedEmail(e.target.value))} aria-invalid={showErrors && emailProblem(email, true) ? true : undefined} />
            {showErrors && <FieldError error={emailProblem(email, true)} />}
          </label>
          {mode === "login" && (
            <label className="aff-field">
              <span>{t("aff.f.password")}</span>
              <PasswordInput value={pw} maxLength={128} autoComplete="current-password" onChange={(e) => setPw(e.target.value)} aria-invalid={showErrors && !pw ? true : undefined} />
              {showErrors && !pw && <FieldError error="val.required" />}
            </label>
          )}
          {err && <p className="aff-error" role="alert" data-testid="pd-login-error">{err}</p>}
          <button className="btn btn-primary aff-submit" disabled={busy}>{busy ? <span className="btn-spin" aria-hidden="true" /> : mode === "login" ? t("aff.login.submit") : t("aff.forgot.send")}</button>
          <div className="pd-links">
            {mode === "login"
              ? <button type="button" onClick={() => { setMode("forgot"); setErr(""); }}>{t("aff.login.forgot")}</button>
              : <button type="button" onClick={() => { setMode("login"); setErr(""); }}>{t("aff.forgot.back")}</button>}
            <Link to="/afiliados" className="aff-link">{t("aff.login.apply")}</Link>
          </div>
        </form>
      )}
    </div>
  );
}

/** «Cambiar contraseña»: sin `current` la primera vez (promotoras dadas de alta por el dueño no tienen contraseña). */
function PasswordCard({ token, hasPassword, email, name, onChanged }) {
  const { t } = useLang();
  const { toast } = useFeedback();
  const [cur, setCur] = useState("");
  const [pw, setPw] = useState("");
  const [again, setAgain] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [showErrors, setShowErrors] = useState(false);
  const problem = passwordProblem(pw, { email, name });
  const mismatch = pw !== again ? "aff.err.pwMismatch" : null;
  const strength = passwordStrength(pw);
  const submit = async (e) => {
    e.preventDefault();
    setErr("");
    if (problem || mismatch || (hasPassword && !cur)) { setShowErrors(true); return; }
    setBusy(true);
    try {
      await changeAffiliatePassword(token, { ...(hasPassword ? { current: cur } : {}), password: pw });
      setCur(""); setPw(""); setAgain(""); setShowErrors(false);
      toast({ tone: "success", title: t("aff.pd.pwSaved") });
      onChanged?.();
    } catch (ex) {
      setErr(ex?.status === 401 || ex?.status === 403 ? t("aff.pd.pwWrong") : t("aff.err.generic"));
    } finally {
      setBusy(false);
    }
  };
  return (
    <details className="adm-card pd-fold" data-testid="pd-password">
      <summary><Icon name="lock" size={16} />{t("aff.pd.pwTitle")}</summary>
      <form onSubmit={submit} noValidate style={{ display: "grid", gap: 12, marginTop: 12 }}>
        <p className="muted" style={{ margin: 0, fontSize: 13 }}>{hasPassword ? t("aff.pd.pwHint") : t("aff.pd.pwFirst")}</p>
        {hasPassword && (
          <label className="aff-field"><span>{t("aff.pd.pwCurrent")}</span><PasswordInput value={cur} maxLength={128} autoComplete="current-password" onChange={(e) => setCur(e.target.value)} />{showErrors && !cur && <FieldError error="val.required" />}</label>
        )}
        <label className="aff-field">
          <span>{t("aff.reset.new")}</span>
          <PasswordInput value={pw} maxLength={128} autoComplete="new-password" onChange={(e) => setPw(e.target.value)} />
          <div className={`aff-meter s${strength}`} aria-hidden="true"><i /><i /><i /><i /></div>
          {showErrors && <FieldError error={problem} />}
        </label>
        <label className="aff-field"><span>{t("aff.reset.repeat")}</span><PasswordInput value={again} maxLength={128} autoComplete="new-password" onChange={(e) => setAgain(e.target.value)} />{showErrors && <FieldError error={mismatch} />}</label>
        {err && <p className="aff-error" role="alert">{err}</p>}
        <button className="btn btn-primary aff-submit" disabled={busy}>{busy ? <span className="btn-spin" aria-hidden="true" /> : t("aff.reset.save")}</button>
      </form>
    </details>
  );
}

export default function PromoterPortal() {
  const { t, lang } = useLang();
  const { toast } = useFeedback();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const urlToken = params.get("t") || "";
  const [sessionToken, setSessionToken] = useState(() => getAffiliateToken());
  const token = urlToken || sessionToken;
  const [preset, setPreset] = useState("month");
  const [custom, setCustom] = useState({ from: "", to: "" });
  const range = useMemo(() => presetRange(preset, custom), [preset, custom]);
  const rangeOk = preset !== "custom" || (isYmd(range.from) && isYmd(range.to) && range.from <= range.to);
  const [data, setData] = useState(null);
  const [state, setState] = useState(token ? "loading" : "login");
  const [notice, setNotice] = useState("");
  const [editOpen, setEditOpen] = useState(false);
  const [qrOpen, setQrOpen] = useState(false);
  const [reloadSeq, setReloadSeq] = useState(0);

  useEffect(() => { document.title = `${t("vd.title")} · ${TENANT.name}`; }, [t]);
  useEffect(() => {
    if (!token) { setState("login"); return undefined; }
    if (!rangeOk) return undefined;
    let on = true;
    setState((s) => (s === "ok" ? "refreshing" : "loading"));
    fetchSellerDashboard(token, { from: range.from, to: range.to })
      .then((d) => { if (on) { setData(d); setState("ok"); } })
      .catch((e) => {
        if (!on) return;
        if (e.status === 401) {
          // Sesión caducada o enlace revocado: se borra el token guardado y se vuelve al acceso.
          if (!urlToken) { clearAffiliateToken(); setSessionToken(""); setNotice(t("aff.pd.expired")); setState("login"); } else setState("badtoken");
        } else setState("error");
      });
    return () => { on = false; };
  }, [token, range.from, range.to, rangeOk, reloadSeq]); // eslint-disable-line react-hooks/exhaustive-deps

  const onLoggedIn = (tk) => { setAffiliateToken(tk); setSessionToken(tk); setNotice(""); setData(null); setState("loading"); };
  const logout = () => { clearAffiliateToken(); setSessionToken(""); setData(null); setNotice(""); setState("login"); if (urlToken) navigate("/promotor", { replace: true }); };

  const seller = data?.seller ? (data.seller.kind === "promoter" ? fixPromoterOrigin(data.seller) : onThisOrigin(data.seller)) : null;
  const link = fixUrl(data?.link || seller?.referral_url || seller?.short_url || "");
  const channelLinks = useMemo(() => {
    const given = data?.links_by_channel || {};
    return Object.fromEntries(CHANNEL_ORDER.map((c) => [c, fixUrl(given[c] || (link ? `${link.replace(/\/$/, "")}/${c}` : ""))]));
  }, [data, link]);
  const copy = async (v, label) => toast({ tone: (await copyText(v)) ? "success" : "error", title: label });
  const cur = data?.totals?.currency_code || "usd";
  const byChannel = Array.isArray(data?.by_channel) ? data.by_channel : null;
  const orders = data?.orders || [];
  const pending = data?.balance?.pending ?? null;
  const hasPassword = data?.has_password === true || data?.seller?.has_password === true;
  const discount = Number(data?.customer_discount_pct ?? seller?.customer_discount_pct ?? 0);
  const busy = state === "loading" || state === "refreshing";

  if (state === "login" || (!token && state !== "ok")) {
    return (
      <div className="vd-page pd-page"><LoginForm onLoggedIn={onLoggedIn} notice={notice} /></div>
    );
  }
  if (state === "badtoken") {
    return (
      <div className="vd-page pd-page">
        <div className="adm-card"><div className="adm-empty"><Icon name="lock" size={40} /><b>{t("vd.noAccess")}</b><p>{t("vd.noAccessHint", { name: TENANT.name })}</p>
          <button type="button" className="btn-sm primary" onClick={logout}>{t("aff.login.title")}</button></div></div>
      </div>
    );
  }
  if (state === "error") {
    return (
      <div className="vd-page pd-page">
        <div className="adm-login-err">{t("vd.error")}</div>
        <button type="button" className="btn-sm" style={{ marginTop: 12 }} onClick={() => setReloadSeq((n) => n + 1)}>{t("aff.pd.retry")}</button>
      </div>
    );
  }

  return (
    <div className="vd-page pd-page" data-testid="pd-page">
      <div className="pd-head">
        <div className="sel-head">
          {seller?.photo_url ? <img src={seller.photo_url} alt={seller.name} className="ref-avatar-img lg" /> : <span className="sel-avatar">{seller ? String(seller.name || "?").split(/\s+/).map((w) => w[0]).slice(0, 2).join("").toUpperCase() : <Icon name="sellers" size={20} />}</span>}
          <div className="sel-name">
            <b className="pd-hello">{seller ? t("vd.hello", { name: seller.name }) : <span className="adm-skel" style={{ display: "inline-block", width: 180, height: 22 }} />}</b>
            <small>{t("vd.sub", { name: TENANT.name })}</small>
          </div>
        </div>
        <button type="button" className="btn-sm" onClick={logout} data-testid="pd-logout"><Icon name="close" size={14} />{t("aff.pd.logout")}</button>
      </div>

      {/* F19 · «Mis pagos»: arriba, antes de las cifras del período (no depende del filtro de fechas). Solo si el servidor ya trae lo de F19. */}
      {seller && hasPayoutsApi(data) && <MyPayouts token={token} tokenFromUrl={Boolean(urlToken)} data={data} onReload={() => setReloadSeq((n) => n + 1)} />}

      {/* Filtro de fechas */}
      <div className="pd-range" role="group" aria-label={t("aff.pd.range")}>
        {PRESETS.map((k) => <button key={k} type="button" className={preset === k ? "on" : ""} aria-pressed={preset === k} onClick={() => setPreset(k)}>{t(`aff.pd.range.${k}`)}</button>)}
      </div>
      {preset === "custom" && (
        <div className="pd-custom">
          <label>{t("aff.pd.from")}<input type="date" value={custom.from} max={custom.to || undefined} onChange={(e) => setCustom((c) => ({ ...c, from: e.target.value }))} /></label>
          <label>{t("aff.pd.to")}<input type="date" value={custom.to} min={custom.from || undefined} onChange={(e) => setCustom((c) => ({ ...c, to: e.target.value }))} /></label>
          {!rangeOk && <small className="muted">{t("aff.pd.pickRange")}</small>}
        </div>
      )}
      {data?.period && <p className="pd-period muted">{shortDate(`${data.period.from}T12:00:00Z`, lang)} – {shortDate(`${data.period.to}T12:00:00Z`, lang)} · {t("aff.pd.tz")}</p>}

      {/* Cifras */}
      <div className={`pd-kpis ${busy ? "busy" : ""}`} data-testid="pd-kpis">
        <div className="pd-kpi"><small><Icon name="eye" size={13} />{t("aff.pd.clicks")}</small><b data-k="clicks">{data ? data.totals?.visits ?? 0 : "…"}</b><em>{data ? t("adm.ref.uniqueN", { n: data.totals?.unique_visitors ?? 0 }) : ""}</em></div>
        <div className="pd-kpi"><small><Icon name="orders" size={13} />{t("aff.pd.purchases")}</small><b data-k="orders">{data ? data.totals?.orders ?? 0 : "…"}</b><em>{data ? t("adm.ref.kpiConvVal", { pct: data.totals?.conversion_rate ?? 0 }) : ""}</em></div>
        <div className="pd-kpi"><small><Icon name="dollar" size={13} />{t("aff.pd.sales")}</small><b data-k="sales">{data ? fmtMoney(data.totals?.revenue ?? 0, cur, lang) : "…"}</b></div>
        <div className="pd-kpi good"><small><Icon name="percent" size={13} />{t("aff.pd.earned")}</small><b data-k="earned">{data ? fmtMoney(data.totals?.commission ?? 0, cur, lang) : "…"}</b><em>{seller ? t("aff.pd.pct", { pct: seller.commission_pct }) : ""}</em></div>
        <div className="pd-kpi warn wide"><small><Icon name="wallet" size={13} />{t("aff.pd.due")}</small><b data-k="due">{pending == null ? (data ? "—" : "…") : fmtMoney(pending, cur, lang)}</b><em>{t("aff.pd.dueHint")}</em></div>
      </div>

      {/* Su enlace y un botón por canal */}
      {seller && (
        <div className="adm-card pd-linkcard" data-testid="pd-link">
          <h3><Icon name="link" size={16} />{t("vd.yourLink")}</h3>
          <div className="pd-linkrow">
            <code title={link}>{link.replace(/^https?:\/\//, "")}</code>
            <button type="button" className="btn-sm primary" onClick={() => copy(link, t("adm.sel.copied"))}><Icon name="copy" size={14} />{t("adm.sel.copy")}</button>
          </div>
          {discount > 0 && <p className="pd-notice" style={{ margin: "10px 0 0" }}>{t("aff.pd.discount", { pct: discount })}</p>}
          <p className="muted" style={{ fontSize: 13, margin: "12px 0 8px" }}>{t("aff.pd.perChannel")}</p>
          <div className="pd-chbtns">
            {CHANNEL_ORDER.map((c) => (
              <button key={c} type="button" className="pd-chbtn" data-channel={c} onClick={() => copy(channelLinks[c], t("aff.pd.copiedFor", { ch: chLabel(t, c) }))}>
                <Icon name={CH_ICON[c] || "link"} size={16} /><span>{chLabel(t, c)}</span>
              </button>
            ))}
          </div>
          <div className="pd-qr">
            <button type="button" className="btn-xs" onClick={() => setQrOpen((v) => !v)}><Icon name="qr" size={13} />{t("adm.ref.qrShow")}</button>
            {qrOpen && (
              <div style={{ marginTop: 10, textAlign: "center" }}>
                <div className="ref-qr-box" dangerouslySetInnerHTML={{ __html: qrSvgMarkup(link) }} />
                <button type="button" className="btn-xs" onClick={() => downloadQrSvg(link, `qr-${seller.code}.svg`)}><Icon name="download" size={13} />{t("adm.ref.qrDownload")}</button>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Por canal */}
      <div className="adm-card" data-testid="pd-bychannel">
        <h3><Icon name="share" size={16} />{t("aff.pd.byChannel")}</h3>
        {!data ? <div className="adm-skel-rows"><div className="adm-skel" /></div> : !byChannel || !byChannel.length ? (
          <p className="muted" style={{ margin: 0 }}>{byChannel ? t("aff.pd.noChannel") : t("aff.pd.noChannelData")}</p>
        ) : (
          <div className="adm-table-wrap">
            <table className="adm-table responsive">
              <thead><tr><th>{t("aff.pd.col.channel")}</th><th className="r">{t("aff.pd.clicks")}</th><th className="r">{t("aff.pd.purchases")}</th><th className="r">{t("aff.pd.sales")}</th><th className="r">{t("aff.pd.earned")}</th></tr></thead>
              <tbody>
                {byChannel.map((c) => (
                  <tr key={c.channel}>
                    <td data-label={t("aff.pd.col.channel")}><span className="adm-chip neutral"><Icon name={CH_ICON[c.channel] || "link"} size={11} />{chLabel(t, c.channel)}</span></td>
                    <td data-label={t("aff.pd.clicks")} className="r num">{c.visits}</td>
                    <td data-label={t("aff.pd.purchases")} className="r num">{c.orders}</td>
                    <td data-label={t("aff.pd.sales")} className="r num">{fmtMoney(c.revenue, cur, lang)}</td>
                    <td data-label={t("aff.pd.earned")} className="r num"><b>{fmtMoney(c.commission, cur, lang)}</b></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Compras del período, SIN datos del cliente */}
      <div className="adm-card" data-testid="pd-orders">
        <h3><Icon name="sales" size={16} />{t("aff.pd.orders")}</h3>
        {!data ? <div className="adm-skel-rows"><div className="adm-skel" /></div> : orders.length === 0 ? (
          <div className="adm-empty"><Icon name="megaphone" size={32} /><b>{t("vd.noOrders")}</b><p>{t("vd.noOrdersHint")}</p></div>
        ) : (
          <div className="adm-table-wrap">
            <table className="adm-table responsive">
              <thead><tr><th>{t("adm.col.date")}</th><th>{t("adm.col.order")}</th><th className="r">{t("adm.col.total")}</th><th className="r">{t("vd.yourCommission")}</th><th>{t("aff.pd.col.channel")}</th></tr></thead>
              <tbody>
                {orders.map((o, i) => {
                  const ch = o.channel || o.source || "link";
                  return (
                    <tr key={`${o.display_id}-${i}`}>
                      <td data-label={t("adm.col.date")}>{shortDate(o.date || o.created_at, lang)}</td>
                      <td data-label={t("adm.col.order")}><b>#{o.display_id}</b></td>
                      <td data-label={t("adm.col.total")} className="r num">{fmtMoney(o.total, o.currency_code || cur, lang)}</td>
                      <td data-label={t("vd.yourCommission")} className="r num"><b>{fmtMoney(o.commission, o.currency_code || cur, lang)}</b></td>
                      <td data-label={t("aff.pd.col.channel")}><span className="adm-chip neutral"><Icon name={CH_ICON[ch] || "link"} size={11} />{chLabel(t, ch)}</span></td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
        <p className="muted" style={{ fontSize: 12, marginTop: 10 }}>{t("aff.pd.privacy")}</p>
      </div>

      {/* Pagos recibidos */}
      {data && !hasPayoutsApi(data) && (
        <div className="adm-card" data-testid="pd-payouts">
          <h3><Icon name="wallet" size={16} />{t("vd.payoutsTitle")}</h3>
          {(data.payouts || []).length === 0 ? <p className="muted" style={{ margin: 0 }}>{t("aff.pd.noPayouts")}</p> : (
            <div className="adm-table-wrap">
              <table className="adm-table responsive">
                <thead><tr><th>{t("adm.col.date")}</th><th>{t("adm.ref.payoutMethod")}</th><th>{t("adm.ref.payoutReference")}</th><th className="r">{t("adm.ref.payoutAmount")}</th><th>{t("adm.sel.status")}</th></tr></thead>
                <tbody>
                  {data.payouts.map((p) => (
                    <tr key={p.id}>
                      <td data-label={t("adm.col.date")}>{shortDate(p.paid_at || p.created_at, lang)}</td>
                      <td data-label={t("adm.ref.payoutMethod")}>{t(`adm.ref.method.${p.method}`) === `adm.ref.method.${p.method}` ? p.method : t(`adm.ref.method.${p.method}`)}</td>
                      <td data-label={t("adm.ref.payoutReference")}>{p.reference || "—"}</td>
                      <td data-label={t("adm.ref.payoutAmount")} className="r num"><b>{fmtMoney(p.amount, p.currency_code || cur, lang)}</b></td>
                      <td data-label={t("adm.sel.status")}><span className={`adm-chip ${payoutState(p.status) === "paid" ? "ok" : payoutState(p.status) === "processing" ? "" : "bad"}`}>{t(`adm.ref.pstatus.${p.status}`) === `adm.ref.pstatus.${p.status}` ? p.status : t(`adm.ref.pstatus.${p.status}`)}</span></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* Mi forma de pago y datos */}
      {seller && (
        <div className="adm-card" data-testid="pd-mypay">
          <h3><Icon name="wallet" size={16} />{t("aff.pd.myPay")}</h3>
          <div className="ref-payout-summary" style={{ marginBottom: 10 }}>
            <span>{seller.payout_account_masked?.summary || t("adm.ref.payoutEmpty")}</span>
          </div>
          {seller.allow_self_edit !== false && (
            <button type="button" className="btn-sm" onClick={() => setEditOpen((v) => !v)}><Icon name="edit" size={14} />{editOpen ? t("vd.closeEdit") : t("vd.editBtn")}</button>
          )}
          {editOpen && seller.allow_self_edit !== false && (
            <SelfEditForm key={`${seller.code}-${reloadSeq}`} seller={seller} token={token} onSaved={() => { setEditOpen(false); setReloadSeq((n) => n + 1); }} />
          )}
        </div>
      )}

      {seller && <PasswordCard token={token} hasPassword={hasPassword} email={seller.email} name={seller.name} onChanged={() => setReloadSeq((n) => n + 1)} />}
    </div>
  );
}
