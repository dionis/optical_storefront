// Dónde se usa: /promotor (PromoterPortal.jsx) y /vendedor (SellerDashboard.jsx) — formulario con el que la promotora edita sus propios
// datos: nombre, foto, contacto, redes sociales y forma de pago (cuenta de cobro; sin números de tarjeta).
import { useRef, useState } from "react";
import { useLang } from "../i18n/LanguageContext.jsx";
import { useFeedback } from "../components/Feedback.jsx";
import { updatePromoterProfile, uploadPromoterPhoto } from "../data/referral.js";
import { prepareProfilePhoto } from "../admin/adminReferrals.js";
import { stageErrorText } from "../admin/adminOrders.js";
import Icon from "../admin/icons.jsx";
import PayoutAccountFields, { cleanPayoutPayload, hydratePayoutAccount } from "../admin/PayoutAccountFields.jsx";
import FieldError from "../components/FieldError.jsx";
import { emailProblem, LIMITS, nameProblem, phoneProblem, typedEmail, typedPhone } from "../data/fieldRules.js";

const initials = (name) => String(name || "?").split(/\s+/).map((w) => w[0]).filter(Boolean).slice(0, 2).join("").toUpperCase();

export default function SelfEditForm({ seller, token, onSaved }) {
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

