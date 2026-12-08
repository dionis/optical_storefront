// Dónde se usa: pestaña Referidos / Promotores (/admin?tab=referrals) — solo tienda online.
// Alta/edición de promotores con foto de perfil, redes sociales (TikTok, Instagram,
// Facebook, YouTube, WhatsApp + otras), cuenta de pago, duración configurable (30d → indefinido),
// enlace corto + QR, seguimiento de accesos/clics, ventas web y liquidaciones.
// F7 (6-dic-2026): mismo patrón que Vendedores — tarjeta compacta (enlaces plegados, acciones secundarias en «⋯») y detalle en `Drawer`
// (ReferralDetailPanel.jsx). Lee GET /admin/referrals, /admin/referrals/stats, /admin/referrals/:id/activity; escribe POST/PATCH/DELETE
// /admin/referrals[/:id], rotate-link y liquidaciones (payouts) con los mismos cuerpos de siempre.
// ── Mapa del módulo (FD · 6-dic-2026 · F11) ──
// F11 (parte 0 pendiente): activar/desactivar un promotor es optimista (ui/useOptimisticToggle: cambia en el mismo fotograma, vuelve atrás con «Reintentar»
//      si falla); la escritura y su cuerpo son los de siempre.
// Pantalla: pestaña `referrals` (Referidos / Promotores) · grupo Comercial · dueño y superadmin; privilegio
//           referrals.manage
// Lee: GET /admin/referrals, /admin/referrals/:id, /admin/referrals/stats (rutas detectadas en el código; las de lectura
//      pasan por useAdminQuery/adminCache)
// Escribe: DELETE /admin/referrals/:id, PATCH /admin/referrals/:id, POST /admin/referrals, POST
//          /admin/referrals/:id/rotate-link, POST /admin/referrals/photo (toda escritura invalida la caché por prefijo)
// Usa: GlobalFilterBar.jsx, PayoutAccountFields.jsx, ReferralDetailPanel.jsx, adminAuth.js, adminOrders.js,
//      adminReferrals.js, adminSellers.js, icons.jsx, periodStore.js y 8 más
// Estilos: referrals.css, screens.css
// Lo usan: AdminDashboard.jsx
import { useEffect, useMemo, useRef, useState } from "react";
import { useLang } from "../i18n/LanguageContext.jsx";
import { useFeedback } from "../components/Feedback.jsx";
import { isDemoLogin } from "./adminAuth.js";
import { money as fmtMoney, stageErrorText } from "./adminOrders.js";
import {
  approveReferral,
  createReferral,
  deleteReferral,
  downloadQrSvg,
  fetchReferral,
  fetchReferrals,
  fetchReferralStats,
  fixPromoterOrigin,
  promoterLinks,
  qrSvgMarkup,
  readAffiliateSettings,
  rejectReferral,
  rotateReferralLink,
  saveAffiliateSettings,
  fetchAffiliateSettings,
  updateReferral,
  uploadReferralPhoto,
} from "./adminReferrals.js";
import { copyText } from "./adminSellers.js";
import Icon from "./icons.jsx";
import { ApproveModal, ByAffiliateTable, ByChannelPanel, ChannelLinks, CreatedLinkCard, PublicLinkCard, RequestsPanel } from "./ReferralsParts.jsx";
import PayoutAccountFields, { cleanPayoutPayload, hydratePayoutAccount } from "./PayoutAccountFields.jsx";
import ReferralDetailPanel from "./ReferralDetailPanel.jsx";
import AutoPayoutsCard from "./AutoPayoutsCard.jsx";
import PayoutsTab from "./PayoutsTab.jsx";
import { PayBadges } from "./payoutParts.jsx";
import { useFailedPayouts } from "./useFailedPayouts.js";
import { readPayoutSettings } from "./adminPayouts.js";
import { ActionMenu, Badge, ErrorState, TabPanel, Tabs, detailContext, useTabState, useToastRetry, useToggleQueue } from "./ui/index.js";
import FieldError from "../components/FieldError.jsx";
import { emailProblem, LIMITS, nameProblem, phoneProblem, typedEmail, typedPhone } from "../data/fieldRules.js";
import { usePeriodFilter } from "./periodStore.js";
import { useDetail } from "./detail/DetailHost.jsx";
import { StatKpi, peopleCard } from "./detail/StatKpi.jsx";
import { menuHandlers, useRegisterExport } from "./GlobalFilterBar.jsx";
import "./screens.css";
import "./referrals.css";

const EMPTY_SOCIAL = { tiktok: "", instagram: "", facebook: "", youtube: "", whatsapp: "", x: "", other: [] };
const ATTR_PRESETS = ["7", "15", "30", "60", "90", "365", "indefinite"];

const EMPTY = {
  name: "",
  code: "",
  email: "",
  phone: "",
  photo_url: "",
  commission_pct: "",
  customer_discount_pct: "",
  attribution_days: "30",
  storefront_origin: "",
  allow_self_edit: true,
  active: true,
  notes: "",
  social: EMPTY_SOCIAL,
  payout: hydratePayoutAccount(null, null),
};

const initials = (name) => String(name || "?").split(/\s+/).map((w) => w[0]).filter(Boolean).slice(0, 2).join("").toUpperCase();

// F18 · «Nuevo promotor» en 4 campos (nombre, email, celular, comisión) y un botón «Crear y copiar enlace». Todo lo demás (código,
// descuento al cliente, días de atribución, redes, forma de pago, notas, foto) está bajo «Más opciones», plegado. Al EDITAR se ve todo.
// El cuerpo de la alta rápida lleva solo lo que la persona tocó: `{ name, email, phone, commission_pct }` y, si los llenó, lo opcional.
function PromoterForm({ initial, defaultPct, origins, canEditPayout, discountOff, onSubmit, onCancel, busy }) {
  const { t } = useLang();
  const { toast } = useFeedback();
  const isEdit = Boolean(initial?.id);

  const [f, setF] = useState(() => {
    if (!initial) {
      return { ...EMPTY, commission_pct: defaultPct !== undefined && defaultPct !== null ? String(defaultPct) : "" };
    }
    const s = initial.social || {};
    return {
      ...EMPTY,
      ...initial,
      email: initial.email || "",
      phone: initial.phone || "",
      photo_url: initial.photo_url || "",
      commission_pct: String(initial.commission_pct ?? ""),
      customer_discount_pct: initial.customer_discount_pct == null ? "" : String(initial.customer_discount_pct),
      attribution_days: initial.attribution_days == null ? "indefinite" : String(initial.attribution_days),
      storefront_origin: initial.storefront_origin || "",
      allow_self_edit: initial.allow_self_edit !== false,
      active: initial.active !== false,
      notes: initial.notes || "",
      social: {
        ...EMPTY_SOCIAL,
        ...s,
        other: Array.isArray(s.other) ? s.other : [],
      },
      payout: hydratePayoutAccount(initial.payout_account, initial.payout_account_masked),
    };
  });

  const [uploadingPhoto, setUploadingPhoto] = useState(false);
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

  const discNum = f.customer_discount_pct === "" ? null : Number(f.customer_discount_pct);
  const problems = {
    name: nameProblem(f.name, true),
    email: emailProblem(f.email, !isEdit),
    phone: phoneProblem(f.phone, !isEdit),
    whatsapp: phoneProblem(f.social.whatsapp),
    commission: String(f.commission_pct).trim() === "" ? (isEdit ? null : "val.required") : Number(f.commission_pct) >= 0 && Number(f.commission_pct) <= 100 ? null : "adm.aff.err.pct",
    discount: discNum == null || (discNum >= 0 && discNum <= 50) ? null : "adm.aff.err.discount",
  };
  const shown = (k) => (showErrors || (f[k] ?? f.social[k]) ? problems[k] : null);
  const shownAlways = (k) => (showErrors ? problems[k] : null);

  const handlePhoto = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setUploadingPhoto(true);
    try {
      const res = await uploadReferralPhoto(file);
      if (res?.url) set("photo_url", res.url);
      toast({ tone: "success", title: t("adm.ref.photoUploaded") });
    } catch (err) {
      toast({ tone: "error", title: stageErrorText(t, err, "adm.err.sel.saveFailed") });
    } finally {
      setUploadingPhoto(false);
    }
  };

  const submit = (e) => {
    e.preventDefault();
    if (Object.values(problems).some(Boolean)) {
      setShowErrors(true);
      return;
    }
    const commission = String(f.commission_pct).trim() === "" ? undefined : Number(f.commission_pct) || 0;
    const discount = discNum == null || discountOff ? undefined : discNum;
    if (!isEdit) {
      // Alta rápida: lo mínimo + solo lo que se tocó en «Más opciones».
      const touchedSocial = Object.entries(f.social).some(([k, v]) => (k === "other" ? (v || []).some((r) => r.label || r.value) : String(v || "").trim()));
      onSubmit({
        name: f.name.trim(),
        email: f.email.trim(),
        phone: f.phone.trim(),
        commission_pct: commission,
        ...(f.code.trim() ? { code: f.code.trim() } : {}),
        ...(discount !== undefined && discount > 0 ? { customer_discount_pct: discount } : {}),
        ...(f.attribution_days !== "30" ? { attribution_days: f.attribution_days === "indefinite" ? null : Number(f.attribution_days) || 30 } : {}),
        ...(f.photo_url.trim() ? { photo_url: f.photo_url.trim() } : {}),
        ...(f.storefront_origin ? { storefront_origin: f.storefront_origin } : {}),
        ...(f.allow_self_edit === false ? { allow_self_edit: false } : {}),
        ...(f.notes.trim() ? { notes: f.notes.trim() } : {}),
        ...(touchedSocial ? { social: f.social } : {}),
        ...(canEditPayout && f.payout.method ? { payout_account: cleanPayoutPayload(f.payout) } : {}),
      });
      return;
    }
    const payload = {
      name: f.name.trim(),
      email: f.email.trim() || null,
      phone: f.phone.trim() || null,
      photo_url: f.photo_url.trim() || null,
      commission_pct: commission,
      ...(discount !== undefined ? { customer_discount_pct: discount } : discNum == null && !discountOff && initial.customer_discount_pct ? { customer_discount_pct: 0 } : {}),
      attribution_days: f.attribution_days === "indefinite" ? null : Number(f.attribution_days) || 30,
      storefront_origin: f.storefront_origin || null,
      allow_self_edit: Boolean(f.allow_self_edit),
      active: Boolean(f.active),
      notes: f.notes.trim() || null,
      social: f.social,
      ...(canEditPayout ? { payout_account: cleanPayoutPayload(f.payout) } : {}),
    };
    onSubmit(payload);
  };

  const isCustomDays = !ATTR_PRESETS.includes(f.attribution_days);

  const core = (
    <div className="f18-core">
      <label className="adm-field">
        {t("adm.ref.fullName")} *
        <input className="adm-input" required maxLength={LIMITS.name} aria-invalid={shown("name") ? true : undefined} value={f.name} onChange={(e) => set("name", e.target.value)} placeholder={t("adm.sel.namePh")} data-testid="np-name" />
        <FieldError error={shown("name")} />
      </label>
      <label className="adm-field">
        {t("adm.login.email")}{isEdit ? "" : " *"}
        <input className="adm-input" type="email" maxLength={LIMITS.email} aria-invalid={shown("email") ? true : undefined} value={f.email} onChange={(e) => set("email", typedEmail(e.target.value))} data-testid="np-email" />
        <FieldError error={shown("email")} />
      </label>
      <label className="adm-field">
        {t("adm.sel.phone")}{isEdit ? "" : " *"}
        <input className="adm-input" type="tel" inputMode="tel" maxLength={LIMITS.phone} aria-invalid={shown("phone") ? true : undefined} value={f.phone} onChange={(e) => set("phone", typedPhone(e.target.value))} data-testid="np-phone" />
        <FieldError error={shown("phone")} />
      </label>
      <label className="adm-field">
        {t("adm.sel.commission")} *
        <input className="adm-input" type="number" min="0" max="100" step="0.5" inputMode="decimal" aria-invalid={shownAlways("commission") ? true : undefined} value={f.commission_pct} onChange={(e) => set("commission_pct", e.target.value)} data-testid="np-commission" />
        <FieldError error={shownAlways("commission")} />
      </label>
    </div>
  );

  const more = (
    <>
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
            <button type="button" className="btn-sm" disabled={uploadingPhoto} onClick={() => fileRef.current?.click()}>
              <Icon name="camera" size={14} />{uploadingPhoto ? t("adm.ref.uploading") : t("adm.ref.uploadPhoto")}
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
          <div className="adm-field">
            {t("adm.sel.code")}
            {isEdit ? (
              <span className="ref-code-ro" title={t("adm.sel.codeFixed")}>{initial.code}</span>
            ) : (
              <input className="adm-input" maxLength={12} value={f.code} onChange={(e) => set("code", e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ""))} placeholder={t("adm.aff.codePh")} data-testid="np-code" />
            )}
          </div>

          <label className="adm-field">
            {t("adm.aff.discount")}
            <span className="f18-unit">
              <input className="adm-input" type="number" min="0" max="50" step="0.5" inputMode="decimal" disabled={discountOff} aria-invalid={shownAlways("discount") ? true : undefined} value={f.customer_discount_pct} onChange={(e) => set("customer_discount_pct", e.target.value)} placeholder="0" data-testid="np-discount" />
              <i>%</i>
            </span>
            <FieldError error={shownAlways("discount")} />
            <small className="f18-disc-help">{discountOff ? t("adm.aff.discountOffShort") : t("adm.aff.discountHelp")}</small>
          </label>

          <label className="adm-field">
            {t("adm.ref.attrWindow")}
            <select
              className="adm-input"
              value={isCustomDays ? "custom" : f.attribution_days}
              onChange={(e) => set("attribution_days", e.target.value === "custom" ? "45" : e.target.value)}
            >
              <option value="7">{t("adm.ref.daysCount", { n: 7 })}</option>
              <option value="15">{t("adm.ref.daysCount", { n: 15 })}</option>
              <option value="30">{t("adm.ref.daysCount", { n: 30 })}</option>
              <option value="60">{t("adm.ref.daysCount", { n: 60 })}</option>
              <option value="90">{t("adm.ref.daysCount", { n: 90 })}</option>
              <option value="365">{t("adm.ref.daysCount", { n: 365 })}</option>
              <option value="indefinite">{t("adm.ref.indefinite")}</option>
              <option value="custom">{t("adm.ref.customDays")}</option>
            </select>
          </label>

          {isCustomDays && (
            <label className="adm-field">
              {t("adm.ref.customDaysInput")}
              <input className="adm-input" type="number" min="1" max="3650" value={f.attribution_days} onChange={(e) => set("attribution_days", e.target.value)} />
            </label>
          )}

          {origins.length > 1 && (
            <label className="adm-field">
              {t("adm.ref.storeOrigin")}
              <select className="adm-input" value={f.storefront_origin} onChange={(e) => set("storefront_origin", e.target.value)}>
                <option value="">{t("adm.ref.storeOriginAuto")}</option>
                {origins.map((o) => <option key={o} value={o}>{o}</option>)}
              </select>
            </label>
          )}

          {isEdit && (
            <label className="adm-field">
              {t("adm.sel.status")}
              <select className="adm-input" value={f.active ? "1" : "0"} onChange={(e) => set("active", e.target.value === "1")}>
                <option value="1">{t("adm.sel.statusActive")}</option>
                <option value="0">{t("adm.sel.statusInactive")}</option>
              </select>
            </label>
          )}

          <label className="adm-field">
            {t("adm.ref.selfEdit")}
            <select className="adm-input" value={f.allow_self_edit ? "1" : "0"} onChange={(e) => set("allow_self_edit", e.target.value === "1")}>
              <option value="1">{t("adm.ref.yes")}</option>
              <option value="0">{t("adm.ref.no")}</option>
            </select>
          </label>
        </div>
      </div>

      <div className="ref-section">
        <div className="ref-section-head">
          <span className="ref-section-title"><Icon name="share" size={15} />{t("adm.ref.secSocials")}</span>
        </div>
        <div className="ref-form-grid">
          <label className="adm-field">TikTok<input className="adm-input" value={f.social.tiktok || ""} onChange={(e) => setS("tiktok", e.target.value)} placeholder="@usuario" /></label>
          <label className="adm-field">Instagram<input className="adm-input" value={f.social.instagram || ""} onChange={(e) => setS("instagram", e.target.value)} placeholder="@usuario" /></label>
          <label className="adm-field">Facebook<input className="adm-input" value={f.social.facebook || ""} onChange={(e) => setS("facebook", e.target.value)} placeholder="facebook.com/..." /></label>
          <label className="adm-field">YouTube<input className="adm-input" value={f.social.youtube || ""} onChange={(e) => setS("youtube", e.target.value)} placeholder="@canal" /></label>
          <label className="adm-field">
            WhatsApp
            <input className="adm-input" type="tel" maxLength={LIMITS.phone} aria-invalid={shown("whatsapp") ? true : undefined} value={f.social.whatsapp || ""} onChange={(e) => setS("whatsapp", typedPhone(e.target.value))} placeholder="+1 ..." />
            <FieldError error={shown("whatsapp")} />
          </label>
          <label className="adm-field">X<input className="adm-input" value={f.social.x || ""} onChange={(e) => setS("x", e.target.value)} placeholder="@usuario" /></label>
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

      <PayoutAccountFields value={f.payout} onChange={(p) => set("payout", p)} readOnly={!canEditPayout} />

      <label className="adm-field">
        {t("adm.sel.notes")}
        <input className="adm-input" value={f.notes} onChange={(e) => set("notes", e.target.value)} />
      </label>
    </>
  );

  return (
    <form className="adm-card ref-form" onSubmit={submit} noValidate data-testid={isEdit ? "edit-form" : "new-form"}>
      <h3><Icon name={isEdit ? "edit" : "plus"} size={16} />{isEdit ? t("adm.ref.editTitle", { name: initial.name }) : t("adm.ref.newTitle")}</h3>
      {core}
      {isEdit ? more : (
        <details className="f18-more" data-testid="more-options">
          <summary>{t("adm.aff.more")}</summary>
          {more}
        </details>
      )}
      <div className="ref-form-foot">
        <button className="btn-sm primary" disabled={busy || uploadingPhoto} data-testid="np-submit"><Icon name={isEdit ? "save" : "link"} size={14} />{isEdit ? t("adm.sel.save") : t("adm.aff.createCopy")}</button>
        <button type="button" className="btn-sm" onClick={onCancel}>{t("adm.ord.cancel")}</button>
      </div>
    </form>
  );
}

// F7 «Comercial»: misma tarjeta compacta que Vendedores. A la vista: promotor, ventana de atribución, cuenta de pago, % y cifras del período;
// plegado: enlace corto + QR, redes y portal. Acciones: «Ver detalle» (abre el cajón), «Editar» y el resto en «⋯». Mismos manejadores.
function PromoterCard({ p, stat, lang, origins, onEdit, onToggle, onDelete, onRotate, onOpen, onQr }) {
  const { t } = useLang();
  const { toast } = useFeedback();
  const copy = async (v, label) => { toast({ tone: (await copyText(v)) ? "success" : "error", title: label }); };
  const mainLink = promoterLinks(p, origins).link;

  return (
    <div className={`sel-card sel-compact ${p.active ? "" : "off"}`}>
      <div className="sel-head">
        {p.photo_url ? (
          <img className="ref-avatar-img" src={p.photo_url} alt={p.name} />
        ) : (
          <span className="sel-avatar">{initials(p.name)}</span>
        )}
        <div className="sel-name">
          <b>{p.name}</b>
          <small>{[p.email, p.phone].filter(Boolean).join(" · ") || t("adm.sel.noContact")}</small>
        </div>
        <span className="sel-code" title={t("adm.sel.codeTitle")}>{p.code}</span>
      </div>

      <div className="sel-tags">
        <Badge tone="info" icon="percent">{t("adm.f7.sel.pct", { pct: p.commission_pct })}</Badge>
        {Number(p.customer_discount_pct) > 0 && <Badge tone="ok" icon="tag">{t("adm.aff.badge.discount", { pct: p.customer_discount_pct })}</Badge>}
        <Badge tone="neutral">{p.attribution_days == null ? t("adm.ref.indefinite") : t("adm.ref.daysCount", { n: p.attribution_days })}</Badge>
        {p.payout_account_masked ? (
          <Badge tone="ok" icon="wallet" title={p.payout_account_masked.summary}>{p.payout_account_masked.summary}</Badge>
        ) : (
          <Badge tone="neutral">{t("adm.ref.payoutEmpty")}</Badge>
        )}
        <PayBadges t={t} lang={lang} p={p} />
        {p.status === "rejected" ? <Badge tone="bad" icon="alert">{t("adm.aff.badge.rejected")}</Badge> : !p.active && <Badge tone="bad" icon="alert">{t("adm.sel.inactive")}</Badge>}
      </div>

      <div className="sel-stats sp-rowlink" onClick={() => onOpen(p)} role="button" tabIndex={0} onKeyDown={(e) => { if (e.key === "Enter") onOpen(p); }}>
        <div className="sel-stat"><small>{t("adm.ref.kpiVisits")}</small><b>{stat?.visits ?? 0}</b></div>
        <div className="sel-stat"><small>{t("adm.kpi.orders")}</small><b>{stat?.orders ?? 0} ({stat?.conversion_rate ?? 0}%)</b></div>
        <div className="sel-stat"><small>{t("adm.sel.commissionShort", { pct: p.commission_pct })}</small><b>{fmtMoney(stat?.commission ?? 0, "usd", lang)}</b></div>
      </div>

      <details className="sel-more">
        <summary>{t("adm.f7.sel.links")}</summary>
        <div className="sel-link" title={mainLink}>
          <Icon name="link" size={14} />
          <code>{mainLink}</code>
          <button type="button" className="btn-xs" onClick={() => copy(mainLink, t("adm.sel.copied"))}><Icon name="copy" size={13} />{t("adm.sel.copy")}</button>
          <button type="button" className="btn-xs" onClick={() => onQr({ ...p, referral_url: mainLink })} title={t("adm.ref.qrShow")} aria-label={t("adm.ref.qrShow")}><Icon name="qr" size={13} /></button>
        </div>
        <ChannelLinks p={p} origins={origins} stat={stat} />
        <div className="sel-link" title={p.dashboard_url}>
          <Icon name="dashboard" size={14} />
          <code>{t("adm.ref.portalLink")}</code>
          <button type="button" className="btn-xs" onClick={() => copy(p.dashboard_url, t("adm.sel.copiedDash"))}><Icon name="copy" size={13} />{t("adm.sel.copy")}</button>
          <a className="btn-xs" href={p.dashboard_url} target="_blank" rel="noopener noreferrer" aria-label={t("adm.ref.portalLink")}><Icon name="external" size={13} /></a>
        </div>
      </details>

      <div className="sel-actions">
        <button type="button" className="btn-xs primary" onClick={() => onOpen(p)}><Icon name="overview" size={13} />{t("adm.ref.detailBtn")}</button>
        <button type="button" className="btn-xs" onClick={() => onEdit(p)}><Icon name="edit" size={13} />{t("adm.sel.edit")}</button>
        <ActionMenu label={t("adm.f7.moreActions")} items={[
          { key: "toggle", icon: p.active ? "lock" : "check", label: p.active ? t("adm.sel.deactivate") : t("adm.sel.activate"), onSelect: () => onToggle(p) },
          { key: "rotate", icon: "rotate", label: t("adm.sel.rotate"), onSelect: () => onRotate(p) },
          { key: "delete", icon: "trash", label: t("adm.sel.delete"), tone: "danger", onSelect: () => onDelete(p) },
        ]} />
      </div>
    </div>
  );
}

/**
 * Pantalla de pestaña `referrals` (Referidos / Promotores). Props: onChanged, go. El contexto, los datos y las
 * reglas están en la cabecera de este archivo.
 * F18: enlace público de afiliados con sus ajustes, «Nuevo promotor» en 4 campos, pestañas Promotores · Solicitudes (n) ·
 * Por afiliado · Por canal.
 */
export default function Referrals({ onChanged, go, me }) {
  const { t, lang } = useLang();
  const { toast, confirm } = useFeedback();
  const demo = isDemoLogin();
  const { from, to, label: periodLabel } = usePeriodFilter();
  const dt = useDetail({ go });
  const [promoters, setPromoters] = useState([]);
  const [stats, setStats] = useState(null);
  const [caps, setCaps] = useState({ can_payout: false, can_view_payout_secret: false });
  const [origins, setOrigins] = useState([]);
  const [defaultPct, setDefaultPct] = useState(0);
  const [settings, setSettings] = useState(null);
  // F19: ajustes de pagos automáticos. undefined = aún no se sabe; { supported:false } = el servidor es anterior a F19 (no se ofrece nada).
  const [pay, setPay] = useState(undefined);
  const [discountOff, setDiscountOff] = useState(false);
  const [state, setState] = useState("loading");
  const [creating, setCreating] = useState(false);
  const [created, setCreated] = useState(null);
  const [editing, setEditing] = useState(null);
  const [detail, setDetail] = useState(null);
  const [qrTarget, setQrTarget] = useState(null);
  const [approveRow, setApproveRow] = useState(null);
  const [busy, setBusy] = useState(false);
  const failToast = useToastRetry();
  const toggles = useToggleQueue({ onIdle: () => { load(true); onChanged?.(); } });
  const [q, setQ] = useState("");
  const rootRef = useRef(null);

  const loadSeq = useRef(0);
  const load = (silent = false) => {
    const seq = ++loadSeq.current;
    if (demo) { setPay(null); setState("demo"); return; }
    if (silent !== true) setState("loading"); // F11: tras un interruptor la relectura va en segundo plano
    // Los ajustes son de F18: si el servidor aún no tiene la ruta, la pantalla sigue sin esa tarjeta (degradación limpia).
    Promise.all([fetchReferrals(), fetchReferralStats({ from, to }), fetchAffiliateSettings().catch(() => null)])
      .then(([a, b, c]) => {
        if (seq !== loadSeq.current) return;
        setPromoters((a.promoters || []).map(fixPromoterOrigin));
        setCaps(a.capabilities || { can_payout: false, can_view_payout_secret: false });
        setOrigins(a.storefront_origins || []);
        setDefaultPct(a.default_commission_pct ?? 0);
        setStats(b);
        const st = readAffiliateSettings(c);
        setSettings(st);
        setPay(readPayoutSettings(c));
        setDiscountOff((a.affiliate_discount_enabled ?? st?.discount_enabled) === false);
        setState("ok");
      })
      .catch(() => { if (seq === loadSeq.current) setState("error"); });
  };
  useEffect(load, [from, to, demo]); // eslint-disable-line react-hooks/exhaustive-deps

  const statBy = useMemo(() => Object.fromEntries((stats?.promoters || []).map((s) => [s.id, s])), [stats]);
  const pendingRows = useMemo(() => promoters.filter((p) => p.status === "pending"), [promoters]);
  const approved = useMemo(() => promoters.filter((p) => p.status !== "pending"), [promoters]);
  const list = approved.filter((p) => !q || `${p.name} ${p.code} ${p.email || ""}`.toLowerCase().includes(q.toLowerCase()));

  const { failed: failedPay } = useFailedPayouts(!demo && pay?.supported === true);
  const tabItems = [
    { key: "list", label: t("adm.aff.tab.list"), count: approved.length },
    { key: "requests", label: t("adm.aff.tab.requests"), count: pendingRows.length },
    { key: "byAff", label: t("adm.aff.tab.byAff") },
    { key: "byChan", label: t("adm.aff.tab.byChan") },
    ...(pay === undefined || pay?.supported ? [{ key: "payouts", label: t("adm.f19.tab"), count: failedPay?.n || undefined }] : []),
  ];
  const tab = useTabState(tabItems, { defaultValue: "list" });
  // Un servidor anterior a F19 no tiene la pestaña: si la dirección pedía `sub=payouts`, se vuelve a la lista.
  useEffect(() => { if (tab.value === "payouts" && (demo || (pay !== undefined && !pay?.supported))) tab.set("list"); }, [pay, demo]); // eslint-disable-line react-hooks/exhaustive-deps

  const openEdit = async (p) => {
    setCreating(false);
    setEditing(p);
    window.scrollTo({ top: 0, behavior: "smooth" });
    if (caps.can_view_payout_secret) {
      try {
        const res = await fetchReferral(p.id);
        if (res?.promoter) setEditing(fixPromoterOrigin(res.promoter));
      } catch { /* fallback to masked card data */ }
    }
  };

  const run = async (fn, okKey) => {
    setBusy(true);
    try {
      await fn();
      toast({ tone: "success", title: t(okKey) });
      setCreating(false);
      setEditing(null);
      load();
      onChanged?.();
    } catch (e) {
      toast({ tone: "error", title: stageErrorText(t, e, "adm.err.sel.saveFailed") });
    } finally {
      setBusy(false);
    }
  };

  // F18 · «Crear y copiar enlace»: crea con los 4 campos, copia el enlace y enseña la tarjeta con el enlace grande y los canales.
  const createQuick = async (body) => {
    setBusy(true);
    try {
      const res = await createReferral(body);
      const p = fixPromoterOrigin(res?.promoter || res || {});
      const { link } = promoterLinks(p, origins);
      const copied = link ? await copyText(link) : false;
      toast({ tone: "success", title: t(copied ? "adm.aff.createdCopied" : "adm.ref.created") });
      setCreating(false);
      setEditing(null);
      setCreated(p);
      tab.set("list");
      load();
      onChanged?.();
    } catch (e) {
      toast({ tone: "error", title: stageErrorText(t, e, "adm.err.sel.saveFailed") });
    } finally {
      setBusy(false);
    }
  };

  // F11 · 0.A: activar/desactivar cambia en el mismo fotograma; updateReferral (la misma escritura) va por detrás y la relectura va
  // después, en segundo plano. Si falla, vuelve y ofrece «Reintentar».
  const flipActive = (x) => {
    const put = (v) => setPromoters((l) => l.map((y) => (y.id === x.id ? { ...y, active: v } : y)));
    toggles.run(`referral:${x.id}`, !x.active, {
      base: Boolean(x.active),
      apply: put,
      revert: put,
      send: (v) => updateReferral(x.id, { active: v }),
      onSaved: (v) => { toast({ tone: "success", title: t(v ? "adm.sel.activated" : "adm.sel.deactivated") }); setCreating(false); setEditing(null); },
      onFail: (e, retry) => failToast(stageErrorText(t, e, "adm.err.sel.saveFailed"), retry),
    });
  };

  const onDelete = async (p) => {
    if (!(await confirm({ tone: "danger", title: t("adm.ref.deleteTitle", { name: p.name }), message: t("adm.ref.deleteBody"), confirmLabel: t("adm.sel.delete") }))) return;
    run(() => deleteReferral(p.id), "adm.ref.deleted");
  };

  const onRotate = async (p) => {
    if (!(await confirm({ tone: "danger", title: t("adm.sel.rotateTitle"), message: t("adm.sel.rotateBody"), confirmLabel: t("adm.sel.rotate") }))) return;
    run(() => rotateReferralLink(p.id), "adm.sel.rotated");
  };

  // F18 · solicitudes: aprobar (con comisión y descuento) y rechazar (con confirmación).
  const doApprove = async (body) => {
    const row = approveRow;
    setBusy(true);
    try {
      await approveReferral(row.id, body);
      toast({ tone: "success", title: t("adm.aff.approved", { name: row.name }) });
      setApproveRow(null);
      load();
      onChanged?.();
    } catch (e) {
      toast({ tone: "error", title: stageErrorText(t, e, "adm.err.sel.saveFailed") });
    } finally {
      setBusy(false);
    }
  };
  const doReject = async (row) => {
    if (!(await confirm({ tone: "danger", title: t("adm.aff.reject.title", { name: row.name }), message: t("adm.aff.reject.body"), confirmLabel: t("adm.aff.reject") }))) return;
    setBusy(true);
    try {
      await rejectReferral(row.id);
      toast({ tone: "success", title: t("adm.aff.rejected", { name: row.name }) });
      load();
      onChanged?.();
    } catch (e) {
      toast({ tone: "error", title: stageErrorText(t, e, "adm.err.sel.saveFailed") });
    } finally {
      setBusy(false);
    }
  };

  const errText = (e) => stageErrorText(t, e, "adm.err.sel.saveFailed");
  const rankRows = useMemo(() => (stats?.promoters || []).filter((p) => p.status !== "pending").slice().sort((a, b) => b.revenue - a.revenue || b.visits - a.visits), [stats]);
  const channelRows = stats?.channels || [];
  const rankCols = [
    [t("adm.sel.name"), "name"],
    [t("adm.sel.code"), "code"],
    [t("adm.ref.kpiVisits"), "visits"],
    [t("adm.kpi.orders"), "orders"],
    [t("adm.ref.kpiConv"), "conversion_rate"],
    [t("adm.sel.sales"), "revenue"],
    [t("adm.sel.commissions"), "commission"],
    [t("adm.ref.paidAll"), "commission_paid"],
    [t("adm.ref.pendingAll"), "commission_pending"],
  ];
  const chanCols = [
    [t("adm.aff.col.channel"), "channel"],
    [t("adm.ref.kpiVisits"), "visits"],
    [t("adm.kpi.orders"), "orders"],
    [t("adm.ref.kpiConv"), "conversion_pct"],
    [t("adm.sel.sales"), "revenue"],
    [t("adm.sel.commissions"), "commission"],
  ];

  // F13b: las cifras de arriba abren la ventana común: una fila por promotor; su Total es la cifra de la tarjeta (o «sin desglose»).
  const dRows = stats?.promoters || [];
  const dCtx = detailContext(t, lang, { store: t("adm.ref.onlineOnly"), label: periodLabel(t), from, to });
  const dCard = (id, icon, title, figure, rows, pick, raw, o = {}) => peopleCard(dt, { id, icon, title, figure, rows, pick, raw, context: dCtx, how: t(`adm.d.how.ref.${id}`), t, listTitle: t("adm.d.ref.list"), emptyTitle: t("adm.ref.empty"), ...o });
  const activeRows = promoters.filter((p) => p.active);
  useRegisterExport(stats ? menuHandlers({
    targetRef: rootRef,
    title: t("adm.tab.referrals"),
    name: tab.value === "byChan" ? "referidos-por-canal" : "referidos-promotores",
    meta: `${periodLabel(t)} · ${from} → ${to}`,
    csv: tab.value === "byChan" ? { cols: chanCols, rows: channelRows } : { cols: rankCols, rows: rankRows },
  }) : null);

  const totalsAff = stats ? { visits: stats.totals.visits, unique_visitors: stats.totals.unique_visitors, orders: stats.totals.orders, revenue: stats.totals.revenue, commission: stats.totals.commission, commission_paid: stats.totals.commission_paid, commission_pending: stats.totals.commission_pending } : null;
  const openFull = (r) => { const full = promoters.find((x) => x.id === r.id); if (full) setDetail(full); };

  return (
    <div className="adm-section" ref={rootRef}>
      <div className="adm-head-row">
        <div>
          <h2 style={{ marginBottom: 4 }}>{t("adm.tab.referrals")}</h2>
          <p className="adm-sub" style={{ margin: 0 }}>{t("adm.ref.intro")}</p>
        </div>
        <div className="adm-orders-tools">
          <label className="adm-find compact"><Icon name="search" size={15} /><input placeholder={t("adm.ref.searchPh")} value={q} onChange={(e) => setQ(e.target.value)} /></label>
          <button className="btn-sm primary" disabled={demo} onClick={() => { setCreating(true); setEditing(null); setCreated(null); tab.set("list"); }} data-testid="new-promoter"><Icon name="plus" size={14} />{t("adm.ref.new")}</button>
        </div>
      </div>

      {dt.render()}
      {demo && <div className="adm-demo-banner">{t("adm.sec.demoNote")}</div>}
      {state === "error" && <ErrorState title={t("adm.err.ref.loadFailed")} onRetry={load} />}

      {!demo && state !== "error" && settings && (
        <PublicLinkCard origins={origins} settings={settings} setSettings={setSettings} toggles={toggles} failToast={failToast} errText={errText}
          saveSettings={async (body) => { await saveAffiliateSettings(body); }} />
      )}

      {!demo && state !== "error" && pay?.supported && (
        <AutoPayoutsCard pay={pay} setPay={setPay} toggles={toggles} failToast={failToast} errText={errText} />
      )}

      {stats && (
        <div className="cost-kpi-row">
          <StatKpi icon="megaphone" label={t("adm.ref.kpiActive")} {...dCard("active", "megaphone", t("adm.ref.kpiActive"), String(stats.totals.active), activeRows, () => 1, stats.totals.active, { count: "adm.d.unit.promoters" })}><b>{stats.totals.active}</b><em>{t("adm.ref.onlineOnly")}</em></StatKpi>
          <StatKpi icon="eye" label={t("adm.ref.kpiVisits")} {...dCard("visits", "eye", t("adm.ref.kpiVisits"), String(stats.totals.visits), dRows, (r) => r.visits, stats.totals.visits, { count: "adm.d.unit.visits" })}><b>{stats.totals.visits}</b><em>{t("adm.ref.uniqueN", { n: stats.totals.unique_visitors })}</em></StatKpi>
          <StatKpi icon="orders" label={t("adm.ref.kpiOrders")} {...dCard("orders", "orders", t("adm.ref.kpiOrders"), String(stats.totals.orders), dRows, (r) => r.orders, stats.totals.orders, { count: "adm.d.unit.orders" })}><b>{stats.totals.orders}</b><em>{t("adm.ref.kpiConvVal", { pct: stats.totals.conversion_rate })}</em></StatKpi>
          <StatKpi icon="dollar" label={t("adm.sel.sales")} {...dCard("revenue", "dollar", t("adm.sel.sales"), fmtMoney(stats.totals.revenue, "usd", lang), dRows, (r) => r.revenue, stats.totals.revenue, { money: true })}><b>{fmtMoney(stats.totals.revenue, "usd", lang)}</b></StatKpi>
          <StatKpi icon="percent" tone="good" label={t("adm.ref.kpiEarned")} {...dCard("earned", "percent", t("adm.ref.kpiEarned"), fmtMoney(stats.totals.commission, "usd", lang), dRows, (r) => r.commission, stats.totals.commission, { money: true, tone: "pos" })}><b>{fmtMoney(stats.totals.commission, "usd", lang)}</b></StatKpi>
          <StatKpi icon="wallet" tone="warn" label={t("adm.ref.pendingAll")} {...dCard("pending", "wallet", t("adm.ref.pendingAll"), fmtMoney(stats.totals.commission_pending, "usd", lang), dRows, (r) => r.commission_pending, stats.totals.commission_pending, { money: true, tone: "warn" })}><b>{fmtMoney(stats.totals.commission_pending, "usd", lang)}</b></StatKpi>
        </div>
      )}

      {created && <CreatedLinkCard p={created} origins={origins} onClose={() => setCreated(null)} />}
      {creating && (
        <div style={{ marginBottom: 16 }}>
          <PromoterForm defaultPct={settings?.default_commission_pct ?? defaultPct} origins={origins} canEditPayout discountOff={discountOff} busy={busy} onCancel={() => setCreating(false)} onSubmit={createQuick} />
        </div>
      )}
      {editing && (
        <div style={{ marginBottom: 16 }}>
          <PromoterForm key={editing.id} initial={editing} defaultPct={defaultPct} origins={origins} discountOff={discountOff} canEditPayout={caps.can_view_payout_secret || !editing.payout_account_masked} busy={busy} onCancel={() => setEditing(null)} onSubmit={(body) => run(() => updateReferral(editing.id, body), "adm.ref.updated")} />
        </div>
      )}

      <div className="f18-tabs">
        <Tabs idBase="refs" items={tabItems} value={tab.value} onChange={tab.set} ariaLabel={t("adm.tab.referrals")} />
        <TabPanel idBase="refs" value="list" current={tab.value}>
          {state === "loading" && !promoters.length ? (
            <div className="adm-skel-rows"><div className="adm-skel" style={{ height: 160 }} /></div>
          ) : !demo && list.length === 0 ? (
            <div className="adm-card"><div className="adm-empty"><Icon name="megaphone" size={40} /><b>{t("adm.ref.empty")}</b><p>{t("adm.ref.emptyHint")}</p><button className="btn-sm primary" onClick={() => setCreating(true)}><Icon name="plus" size={14} />{t("adm.ref.new")}</button></div></div>
          ) : (
            <div className="sel-grid">
              {list.map((p) => (
                <PromoterCard
                  key={p.id}
                  p={p}
                  stat={statBy[p.id]}
                  lang={lang}
                  origins={origins}
                  onEdit={openEdit}
                  onToggle={flipActive}
                  onDelete={onDelete}
                  onRotate={onRotate}
                  onOpen={setDetail}
                  onQr={setQrTarget}
                />
              ))}
            </div>
          )}
        </TabPanel>
        <TabPanel idBase="refs" value="requests" current={tab.value}>
          <RequestsPanel rows={pendingRows} lang={lang} busy={busy} onApprove={setApproveRow} onReject={doReject} />
        </TabPanel>
        <TabPanel idBase="refs" value="byAff" current={tab.value}>
          {stats ? <ByAffiliateTable rows={rankRows} totals={totalsAff} lang={lang} onOpen={openFull} /> : <div className="adm-skel-rows"><div className="adm-skel" style={{ height: 120 }} /></div>}
        </TabPanel>
        <TabPanel idBase="refs" value="byChan" current={tab.value}>
          {stats ? <ByChannelPanel rows={channelRows} totals={stats.totals} lang={lang} hasData={Array.isArray(stats.channels)} /> : <div className="adm-skel-rows"><div className="adm-skel" style={{ height: 120 }} /></div>}
        </TabPanel>
        <TabPanel idBase="refs" value="payouts" current={tab.value}>
          {!demo && pay?.supported ? <PayoutsTab me={me} go={go} pay={pay} /> : null}
        </TabPanel>
      </div>

      <ApproveModal row={approveRow} settings={settings} discountOff={discountOff} busy={busy} onClose={() => setApproveRow(null)} onConfirm={doApprove} />

      {detail && (
        <ReferralDetailPanel
          promoter={detail}
          stat={statBy[detail.id]}
          origins={origins}
          from={from}
          to={to}
          canPayout={caps.can_payout}
          go={go}
          onClose={() => setDetail(null)}
          onPayoutChanged={load}
        />
      )}

      {qrTarget && (
        <div className="ref-modal-backdrop" onClick={() => setQrTarget(null)}>
          <div className="ref-modal qr" onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true">
            <div className="ref-modal-head">
              <b>{qrTarget.name} · {qrTarget.code}</b>
              <button type="button" className="btn-xs" onClick={() => setQrTarget(null)}><Icon name="close" size={14} /></button>
            </div>
            <div className="ref-qr-box" dangerouslySetInnerHTML={{ __html: qrSvgMarkup(qrTarget.referral_url || qrTarget.short_url) }} />
            <code style={{ fontSize: 12, wordBreak: "break-all" }}>{qrTarget.referral_url || qrTarget.short_url}</code>
            <div className="adm-actions" style={{ justifyContent: "center", marginTop: 14 }}>
              <button type="button" className="btn-sm primary" onClick={() => downloadQrSvg(qrTarget.referral_url || qrTarget.short_url, `qr-${qrTarget.code}.svg`)}>
                <Icon name="download" size={14} />{t("adm.ref.qrDownload")}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
