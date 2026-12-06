// Dónde se usa: /promotor?t=TOKEN y /vendedor?t=TOKEN — portal público del
// promotor online (o vendedor): enlaces para compartir + QR, accesos y
// conversión, ventas, comisiones pagadas/pendientes y edición de sus propios
// datos (nombre, foto, contacto, redes sociales y cuenta de pago).
// Texto del panel: va aparte del diccionario de la tienda (i18n/adminDict.js). Debe ser
// el PRIMER import: algunos módulos del panel leen T al evaluarse.
import "../i18n/adminDict.js";
import { useEffect, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { useLang } from "../i18n/LanguageContext.jsx";
import { useFeedback } from "../components/Feedback.jsx";
import { fetchSellerDashboard, updatePromoterProfile, uploadPromoterPhoto } from "../data/referral.js";
import { copyText, onThisOrigin } from "../admin/adminSellers.js";
import { downloadQrSvg, fixPromoterOrigin, prepareProfilePhoto, qrSvgMarkup } from "../admin/adminReferrals.js";
import { money as fmtMoney, shortDate, STAGE_BY_KEY, stageErrorText, TERMINAL_BY_KEY } from "../admin/adminOrders.js";
import { TENANT } from "../config/tenant.js";
import Icon from "../admin/icons.jsx";
import { SocialLinks, SOURCE_ICON } from "../admin/sellerShared.jsx";
import PayoutAccountFields, { cleanPayoutPayload, hydratePayoutAccount } from "../admin/PayoutAccountFields.jsx";
import FieldError from "../components/FieldError.jsx";
import { emailProblem, LIMITS, nameProblem, phoneProblem, typedEmail, typedPhone } from "../data/fieldRules.js";
import "../admin/admin.css";
import "../admin/referrals.css";
import { todayYmd, daysAgoYmd } from "../admin/ui/dates.js";

/**
 * «Desde» (YYYY-MM-DD) del período del portal de vendedores, en el día de la
 * TIENDA (ui/dates.js). Antes `toISOString()` (UTC): pasadas las 19:00 de Texas
 * el rango empezaba un día tarde y la venta de ese día no entraba en las
 * cifras de «30 d / 90 d»; «Mes» tomaba el reloj del navegador.
 */
function rangeFrom(k) {
  if (k === "all") return "";
  if (k === "month") return `${todayYmd().slice(0, 7)}-01`;
  return daysAgoYmd({ "30d": 30, "90d": 90 }[k] || 30);
}
const RANGES = ["month", "30d", "90d", "all"];

const initials = (name) => String(name || "?").split(/\s+/).map((w) => w[0]).filter(Boolean).slice(0, 2).join("").toUpperCase();

function SelfEditForm({ seller, token, onSaved }) {
  const { t } = useLang();
  const { toast } = useFeedback();
  const s = seller.social || {};
  const [f, setF] = useState({
    name: seller.name || "",
    email: seller.email || "",
    phone: seller.phone || "",
    photo_url: seller.photo_url || "",
    social: {
      tiktok: s.tiktok || "",
      instagram: s.instagram || "",
      facebook: s.facebook || "",
      youtube: s.youtube || "",
      whatsapp: s.whatsapp || "",
      x: s.x || "",
      other: Array.isArray(s.other) ? s.other : [],
    },
    payout: hydratePayoutAccount(null, seller.payout_account_masked),
  });
  const [busy, setBusy] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [showErrors, setShowErrors] = useState(false);
  const fileRef = useRef(null);

  const set = (k, v) => setF((x) => ({ ...x, [k]: v }));
  const setS = (k, v) => setF((x) => ({ ...x, social: { ...x.social, [k]: v } }));
  const addOther = () => setF((x) => ({ ...x, social: { ...x.social, other: [...(x.social.other || []), { label: "", value: "" }] } }));
  const setOther = (idx, key, val) =>
    setF((x) => ({
      ...x,
      social: {
        ...x.social,
        other: (x.social.other || []).map((row, i) => (i === idx ? { ...row, [key]: val } : row)),
      },
    }));
  const delOther = (idx) =>
    setF((x) => ({
      ...x,
      social: { ...x.social, other: (x.social.other || []).filter((_, i) => i !== idx) },
    }));

  const problems = {
    name: nameProblem(f.name, true),
    email: emailProblem(f.email),
    phone: phoneProblem(f.phone),
    whatsapp: phoneProblem(f.social.whatsapp),
  };
  const shown = (k) => (showErrors || (f[k] ?? f.social[k]) ? problems[k] : null);

  const handlePhoto = async (e) => {
    const rawFile = e.target.files?.[0];
    e.target.value = "";
    if (!rawFile) return;
    setUploading(true);
    try {
      const prepared = await prepareProfilePhoto(rawFile);
      const res = await uploadPromoterPhoto(token, prepared);
      if (res?.url) set("photo_url", res.url);
      toast({ tone: "success", title: t("adm.ref.photoUploaded") });
      onSaved?.();
    } catch (err) {
      toast({ tone: "error", title: stageErrorText(t, err, "adm.err.sel.saveFailed") });
    } finally {
      setUploading(false);
    }
  };

  const submit = async (e) => {
    e.preventDefault();
    if (Object.values(problems).some(Boolean)) {
      setShowErrors(true);
      return;
    }
    setBusy(true);
    try {
      const payload = {
        name: f.name.trim(),
        email: f.email.trim() || null,
        phone: f.phone.trim() || null,
        photo_url: f.photo_url.trim() || null,
        social: f.social,
      };
      if (f.payout.method) {
        payload.payout_account = cleanPayoutPayload(f.payout);
      } else if (seller.payout_account_masked) {
        payload.payout_account = null;
      }
      await updatePromoterProfile(token, payload);
      toast({ tone: "success", title: t("vd.selfUpdated") });
      onSaved?.();
    } catch (err) {
      toast({ tone: "error", title: stageErrorText(t, err, "adm.err.sel.saveFailed") });
    } finally {
      setBusy(false);
    }
  };

  return (
    <form className="adm-card ref-form" style={{ marginTop: 16 }} onSubmit={submit}>
      <h3><Icon name="edit" size={16} />{t("vd.editTitle")}</h3>
      <p className="adm-sub" style={{ marginTop: -8, marginBottom: 0 }}>{t("vd.editHint")}</p>

      <div className="ref-avatar-wrap">
        {f.photo_url ? (
          <img src={f.photo_url} alt={f.name || "avatar"} className="ref-avatar-img lg" />
        ) : (
          <span className="ref-avatar-fallback">{initials(f.name)}</span>
        )}
        <div>
          <div style={{ fontWeight: 700, fontSize: 13, marginBottom: 6, color: "var(--adm-ink)" }}>{t("adm.ref.photo")}</div>
          <div className="adm-actions">
            <input ref={fileRef} type="file" accept="image/jpeg,image/png,image/webp" hidden onChange={handlePhoto} />
            <button type="button" className="btn-sm" disabled={uploading} onClick={() => fileRef.current?.click()}>
              <Icon name="camera" size={14} />{uploading ? t("adm.ref.uploading") : t("adm.ref.uploadPhoto")}
            </button>
            {f.photo_url && (
              <button type="button" className="btn-xs warn" onClick={() => set("photo_url", "")}>
                <Icon name="trash" size={13} />{t("adm.ref.removePhoto")}
              </button>
            )}
          </div>
        </div>
      </div>

      <div className="ref-section">
        <div className="ref-section-head">
          <span className="ref-section-title"><Icon name="user" size={15} />{t("adm.ref.secGeneral")}</span>
        </div>
        <div className="ref-form-grid">
          <label className="adm-field">
            {t("adm.ref.fullName")} *
            <input className="adm-input" required maxLength={LIMITS.name} aria-invalid={shown("name") ? true : undefined} value={f.name} onChange={(e) => set("name", e.target.value)} />
            <FieldError error={shown("name")} />
          </label>
          <label className="adm-field">
            {t("adm.login.email")}
            <input className="adm-input" type="email" maxLength={LIMITS.email} aria-invalid={shown("email") ? true : undefined} value={f.email} onChange={(e) => set("email", typedEmail(e.target.value))} />
            <FieldError error={shown("email")} />
          </label>
          <label className="adm-field">
            {t("adm.sel.phone")}
            <input className="adm-input" type="tel" maxLength={LIMITS.phone} aria-invalid={shown("phone") ? true : undefined} value={f.phone} onChange={(e) => set("phone", typedPhone(e.target.value))} />
            <FieldError error={shown("phone")} />
          </label>
        </div>
      </div>

      <div className="ref-section">
        <div className="ref-section-head">
          <span className="ref-section-title"><Icon name="share" size={15} />{t("adm.ref.secSocials")}</span>
        </div>
        <div className="ref-form-grid">
          <label className="adm-field">TikTok<input className="adm-input" value={f.social.tiktok} onChange={(e) => setS("tiktok", e.target.value)} placeholder="@usuario" /></label>
          <label className="adm-field">Instagram<input className="adm-input" value={f.social.instagram} onChange={(e) => setS("instagram", e.target.value)} placeholder="@usuario" /></label>
          <label className="adm-field">Facebook<input className="adm-input" value={f.social.facebook} onChange={(e) => setS("facebook", e.target.value)} /></label>
          <label className="adm-field">YouTube<input className="adm-input" value={f.social.youtube} onChange={(e) => setS("youtube", e.target.value)} placeholder="@canal" /></label>
          <label className="adm-field">
            WhatsApp
            <input className="adm-input" type="tel" maxLength={LIMITS.phone} aria-invalid={shown("whatsapp") ? true : undefined} value={f.social.whatsapp} onChange={(e) => setS("whatsapp", typedPhone(e.target.value))} placeholder="+1 ..." />
            <FieldError error={shown("whatsapp")} />
          </label>
          <label className="adm-field">X<input className="adm-input" value={f.social.x} onChange={(e) => setS("x", e.target.value)} placeholder="@usuario" /></label>
        </div>

        <div className="ref-social-other">
          <div className="adm-actions" style={{ justifyContent: "space-between" }}>
            <b style={{ fontSize: 13 }}>{t("adm.ref.otherSocials")}</b>
            <button type="button" className="btn-xs" onClick={addOther}><Icon name="plus" size={12} />{t("adm.ref.addSocial")}</button>
          </div>
          {(f.social.other || []).map((row, idx) => (
            <div className="ref-social-other-row" key={idx}>
              <input className="adm-input" placeholder={t("adm.ref.otherSocialLabelPh")} value={row.label} onChange={(e) => setOther(idx, "label", e.target.value)} />
              <input className="adm-input" placeholder={t("adm.ref.otherSocialValPh")} value={row.value} onChange={(e) => setOther(idx, "value", e.target.value)} />
              <button type="button" className="btn-xs warn" onClick={() => delOther(idx)}><Icon name="trash" size={12} /></button>
            </div>
          ))}
        </div>
      </div>

      <PayoutAccountFields value={f.payout} onChange={(p) => set("payout", p)} />

      <div className="ref-form-foot">
        <button className="btn-sm primary" disabled={busy || uploading}><Icon name="save" size={14} />{t("adm.sel.save")}</button>
      </div>
    </form>
  );
}

export default function SellerDashboard() {
  const { t, lang } = useLang();
  const { toast } = useFeedback();
  const [params] = useSearchParams();
  const token = params.get("t") || "";
  const [range, setRange] = useState("month");
  const [data, setData] = useState(null);
  const [state, setState] = useState(token ? "loading" : "notoken");
  const [editOpen, setEditOpen] = useState(false);
  const [qrOpen, setQrOpen] = useState(false);
  const [reloadSeq, setReloadSeq] = useState(0);

  useEffect(() => { document.title = `${t("vd.title")} · ${TENANT.name}`; }, [t]);
  useEffect(() => {
    if (!token) return undefined;
    let on = true;
    setState("loading");
    fetchSellerDashboard(token, { from: rangeFrom(range) })
      .then((d) => { if (on) { setData(d); setState("ok"); } })
      .catch((e) => { if (on) setState(e.status === 401 ? "badtoken" : "error"); });
    return () => { on = false; };
  }, [token, range, reloadSeq]);

  const rawSeller = data?.seller;
  const seller = rawSeller?.kind === "promoter" ? fixPromoterOrigin(rawSeller) : onThisOrigin(rawSeller);
  const isPromoter = seller?.kind === "promoter";
  const text = t("adm.sel.shareText", { name: TENANT.name });
  const copy = async (v, label) => toast({ tone: (await copyText(v)) ? "success" : "error", title: label });
  const stageText = (o) => (o.terminal && o.terminal !== "payment_pending" ? t(TERMINAL_BY_KEY[o.terminal]?.label || o.terminal) : t(STAGE_BY_KEY[o.stage]?.label || o.stage));
  const mainLink = seller?.referral_url || seller?.short_url || "";
  const cur = data?.totals?.currency_code || "usd";

  return (
    <div className="vd-page" style={{ maxWidth: 1040, margin: "0 auto", padding: "26px 16px 60px", fontFamily: "var(--adm-font)" }}>
      {state === "notoken" || state === "badtoken" ? (
        <div className="adm-card"><div className="adm-empty"><Icon name="lock" size={40} /><b>{t("vd.noAccess")}</b><p>{t("vd.noAccessHint", { name: TENANT.name })}</p><Link to="/" className="btn-sm primary">{t("adm.viewStore")}</Link></div></div>
      ) : state === "error" ? (
        <div className="adm-login-err">{t("vd.error")}</div>
      ) : (
        <>
          <div className="adm-head-row" style={{ marginBottom: 6 }}>
            <div className="sel-head">
              {seller?.photo_url ? (
                <img src={seller.photo_url} alt={seller.name} className="ref-avatar-img lg" />
              ) : (
                <span className="sel-avatar">{seller ? initials(seller.name) : <Icon name="sellers" size={20} />}</span>
              )}
              <div className="sel-name">
                <b style={{ fontSize: 22, fontFamily: "var(--adm-display)" }}>{seller ? t("vd.hello", { name: seller.name }) : <span className="adm-skel" style={{ display: "inline-block", width: 180, height: 22 }} />}</b>
                <small>{t("vd.sub", { name: TENANT.name })}</small>
              </div>
            </div>
            <div className="adm-actions">
              {isPromoter && seller?.allow_self_edit !== false && (
                <button type="button" className="btn-sm" onClick={() => setEditOpen((v) => !v)}>
                  <Icon name="edit" size={14} />{editOpen ? t("vd.closeEdit") : t("vd.editBtn")}
                </button>
              )}
              <div className="adm-range">{RANGES.map((k) => <button key={k} className={range === k ? "on" : ""} onClick={() => setRange(k)}>{t(`vd.range.${k}`)}</button>)}</div>
            </div>
          </div>

          {editOpen && isPromoter && seller?.allow_self_edit !== false && (
            <SelfEditForm key={`${seller.code}-${reloadSeq}`} seller={seller} token={token} onSaved={() => { setEditOpen(false); setReloadSeq((n) => n + 1); }} />
          )}

          {seller && (
            <div className="adm-card" style={{ marginBottom: 16, marginTop: 12 }}>
              <div className="adm-head-row" style={{ marginBottom: 6 }}>
                <h3 style={{ margin: 0 }}><Icon name="link" size={16} />{t("vd.yourLink")}</h3>
                {isPromoter && (
                  <span className="adm-chip neutral">
                    {seller.attribution_days == null ? t("adm.ref.indefinite") : t("adm.ref.daysCount", { n: seller.attribution_days })}
                  </span>
                )}
              </div>
              <p className="adm-sub">{t("vd.linkHint")}</p>
              <div className="sel-link" style={{ fontSize: 14 }}>
                <Icon name="link" size={15} />
                <code style={{ fontSize: 14 }}>{mainLink}</code>
                <button type="button" className="btn-sm primary" onClick={() => copy(mainLink, t("adm.sel.copied"))}><Icon name="copy" size={14} />{t("adm.sel.copy")}</button>
                <button type="button" className="btn-sm" onClick={() => setQrOpen((v) => !v)}><Icon name="qr" size={14} />{t("adm.ref.qrShow")}</button>
              </div>
              {qrOpen && (
                <div style={{ marginTop: 12, textAlign: "center" }}>
                  <div className="ref-qr-box" dangerouslySetInnerHTML={{ __html: qrSvgMarkup(mainLink) }} />
                  <button type="button" className="btn-xs" onClick={() => downloadQrSvg(mainLink, `qr-${seller.code}.svg`)}><Icon name="download" size={13} />{t("adm.ref.qrDownload")}</button>
                </div>
              )}
              <p className="muted" style={{ fontSize: 12.5, margin: "12px 0 6px" }}>{t("vd.perNetwork")}</p>
              <SocialLinks seller={seller} text={text} stat={{ by_source: data?.totals?.by_source || [] }} onCopy={copy} big />
              <p className="muted" style={{ fontSize: 12.5, marginTop: 10 }}><Icon name="sparkles" size={12} /> {t("vd.codeHint", { code: seller.code })}</p>
              {isPromoter && (
                <div className="ref-payout-summary" style={{ marginTop: 10, marginBottom: 0 }}>
                  <b>{t("adm.ref.payoutDest")}:</b>{" "}
                  <span>{seller.payout_account_masked?.summary || t("adm.ref.payoutEmpty")}</span>
                </div>
              )}
            </div>
          )}

          <div className="cost-kpi-row">
            {isPromoter && (
              <div className="cost-kpi">
                <small><Icon name="eye" size={13} />{t("adm.ref.kpiVisits")}</small>
                <b>{data?.totals?.visits ?? "…"}</b>
                <em>{data ? t("adm.ref.uniqueN", { n: data.totals.unique_visitors ?? 0 }) : ""}</em>
              </div>
            )}
            <div className="cost-kpi">
              <small><Icon name="orders" size={13} />{t("vd.orders")}</small>
              <b>{data?.totals?.orders ?? <span className="adm-skel" style={{ display: "inline-block", width: 40, height: 24 }} />}</b>
              <em>{isPromoter && data ? t("adm.ref.kpiConvVal", { pct: data.totals.conversion_rate ?? 0 }) : t(`vd.range.${range}`)}</em>
            </div>
            <div className="cost-kpi"><small><Icon name="dollar" size={13} />{t("vd.sales")}</small><b>{data ? fmtMoney(data.totals.revenue, cur, lang) : "…"}</b></div>
            <div className="cost-kpi good"><small><Icon name="percent" size={13} />{t("vd.commission", { pct: seller?.commission_pct ?? "" })}</small><b>{data ? fmtMoney(data.totals.commission, cur, lang) : "…"}</b></div>
            {isPromoter ? (
              <>
                <div className="cost-kpi"><small><Icon name="check" size={13} />{t("adm.ref.paidAll")}</small><b>{data ? fmtMoney(data.balance?.paid ?? 0, cur, lang) : "…"}</b></div>
                <div className="cost-kpi warn"><small><Icon name="wallet" size={13} />{t("adm.ref.pendingAll")}</small><b>{data ? fmtMoney(data.balance?.pending ?? 0, cur, lang) : "…"}</b></div>
              </>
            ) : (
              <div className="cost-kpi"><small><Icon name="trendUp" size={13} />{t("vd.allTime")}</small><b>{data ? fmtMoney(data.all_time.commission, cur, lang) : "…"}</b><em>{data ? t("vd.allTimeSub", { n: data.all_time.orders, amount: fmtMoney(data.all_time.revenue, cur, lang) }) : ""}</em></div>
            )}
          </div>

          <div className="adm-card">
            <h3><Icon name="sales" size={16} />{t("vd.recent")}</h3>
            {state === "loading" && !data ? <div className="adm-skel-rows"><div className="adm-skel" /><div className="adm-skel" /></div> : (data?.orders || []).length === 0 ? (
              <div className="adm-empty"><Icon name="megaphone" size={36} /><b>{t("vd.noOrders")}</b><p>{t("vd.noOrdersHint")}</p></div>
            ) : (
              <div className="adm-table-wrap">
                <table className="adm-table responsive">
                  <thead><tr><th>{t("adm.col.order")}</th><th>{t("adm.col.date")}</th><th>{t("vd.customer")}</th><th className="r">{t("adm.col.items")}</th><th className="r">{t("adm.col.total")}</th><th>{t("adm.ord.colStage")}</th><th className="r">{t("vd.yourCommission")}</th></tr></thead>
                  <tbody>
                    {data.orders.map((o) => (
                      <tr key={o.display_id}>
                        <td data-label={t("adm.col.order")}><b>#{o.display_id}</b></td>
                        <td data-label={t("adm.col.date")}>{shortDate(o.created_at, lang)}</td>
                        <td data-label={t("vd.customer")}>{o.customer || "—"}{o.source && <span className="adm-chip neutral" style={{ marginLeft: 6, fontSize: 10.5 }}><Icon name={SOURCE_ICON[o.source] || "link"} size={11} />{t(`adm.src.${o.source}`) === `adm.src.${o.source}` ? o.source : t(`adm.src.${o.source}`)}</span>}</td>
                        <td data-label={t("adm.col.items")} className="r num">{o.items}</td>
                        <td data-label={t("adm.col.total")} className="r num">{fmtMoney(o.total, o.currency_code, lang)}</td>
                        <td data-label={t("adm.ord.colStage")}><span className={`adm-chip ${o.terminal && o.terminal !== "payment_pending" ? "bad" : o.stage === "delivered" ? "ok" : ""}`}>{stageText(o)}</span></td>
                        <td data-label={t("vd.yourCommission")} className="r num"><b>{fmtMoney(o.commission, o.currency_code, lang)}</b></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            <p className="muted" style={{ fontSize: 12, marginTop: 10 }}>{t("vd.privacy")}</p>
          </div>

          {isPromoter && (data?.payouts || []).length > 0 && (
            <div className="adm-card" style={{ marginTop: 16 }}>
              <h3><Icon name="wallet" size={16} />{t("vd.payoutsTitle")}</h3>
              <div className="adm-table-wrap">
                <table className="adm-table responsive">
                  <thead><tr><th>{t("adm.col.date")}</th><th>{t("adm.ref.payoutMethod")}</th><th>{t("adm.ref.payoutReference")}</th><th className="r">{t("adm.ref.payoutAmount")}</th><th>{t("adm.sel.status")}</th></tr></thead>
                  <tbody>
                    {data.payouts.map((p) => (
                      <tr key={p.id}>
                        <td data-label={t("adm.col.date")}>{shortDate(p.paid_at || p.created_at, lang)}</td>
                        <td data-label={t("adm.ref.payoutMethod")}>{t(`adm.ref.method.${p.method}`) === `adm.ref.method.${p.method}` ? p.method : t(`adm.ref.method.${p.method}`)}</td>
                        <td data-label={t("adm.ref.payoutReference")}>{p.reference || "—"}</td>
                        <td data-label={t("adm.ref.payoutAmount")} className="r num"><b>{fmtMoney(p.amount, p.currency_code, lang)}</b></td>
                        <td data-label={t("adm.sel.status")}><span className={`adm-chip ${p.status === "voided" || p.status === "failed" ? "bad" : "ok"}`}>{t(`adm.ref.pstatus.${p.status}`)}</span></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}
