// ─────────────────────────────────────────────────────────────────────────────
// WarrantyConfig.jsx — tarjeta «Aviso de montura del cliente» de Punto de venta → Límites y recargos (F25 · P3).
//
// Dónde se usa: PosConfig.jsx (pestaña de límites; solo dueño y superadmin, el servidor lo vuelve a comprobar).
// Qué edita: el ajuste `own_frame_notice` del punto de venta ({ text: { es, en } }), con vista previa.
// F26: las garantías ya NO se configuran aquí: viven en Productos y precios → Garantías (pricing/WarrantiesSection.jsx).
// Lee: GET /admin/pos/settings · Escribe: POST /admin/pos/settings { own_frame_notice } (invalida el contexto del POS).
// Servidor anterior a F25 (sin `own_frame_notice`): la tarjeta no aparece.
// ── Mapa del módulo (F26) ──
// Usa: posApi.js, pos/warranty.js, ui/index.js, components/Feedback.jsx, i18n/LanguageContext.jsx, f24-ticket-age-warranty.css
// Lo usan: PosConfig.jsx
// ─────────────────────────────────────────────────────────────────────────────
import { useEffect, useState } from "react";
import { useLang } from "../i18n/LanguageContext.jsx";
import { useFeedback } from "../components/Feedback.jsx";
import Icon from "./icons.jsx";
import { FormRow, Section } from "./ui/index.js";
import { fetchPosSettings, savePosSettings } from "./posApi.js";
import { DEFAULT_OWN_NOTICE, NOTICE_TEXT_MAX, ownNoticeSetting } from "./pos/warranty.js";
import "./f24-ticket-age-warranty.css";

/** F25: el texto del aviso de montura del cliente, en los dos idiomas, con vista previa del recuadro impreso. */
function NoticeBlock({ initial }) {
  const { t } = useLang();
  const { toast } = useFeedback();
  const [saved, setSaved] = useState(initial);
  const [draft, setDraft] = useState(initial.text);
  const [busy, setBusy] = useState(false);
  const bad = (v) => !String(v).trim() || v.length > NOTICE_TEXT_MAX;
  const dirty = draft.es !== saved.text.es || draft.en !== saved.text.en;

  const save = async () => {
    if (bad(draft.es) || bad(draft.en)) { toast({ tone: "error", title: t("adm.f24.cfg.fix") }); return; }
    setBusy(true);
    try {
      const body = { text: { es: draft.es.trim(), en: draft.en.trim() } };
      const r = await savePosSettings({ own_frame_notice: body });
      const s = ownNoticeSetting(r.settings?.own_frame_notice) || body;
      setSaved(s); setDraft(s.text);
      toast({ tone: "success", title: t("adm.f24.cfg.saved") });
    } catch (e) {
      toast({ tone: "error", title: t(e.message) });
    } finally { setBusy(false); }
  };

  return (
    <div className="f24-cfg f25-cfg-block" data-testid="own-notice-config">
      <p className="f24-cfg-markers">{t("adm.f25.cfg.noticeSub")}</p>
      <div className="f24-cfg-text">
        {["es", "en"].map((lg) => (
          <div key={lg}>
            <FormRow label={t(`adm.f25.cfg.noticeText.${lg}`)} error={bad(draft[lg]) ? t("adm.f25.cfg.noticeErr", { max: NOTICE_TEXT_MAX }) : null} required>
              <textarea maxLength={NOTICE_TEXT_MAX + 50} value={draft[lg]} onChange={(e) => setDraft((d) => ({ ...d, [lg]: e.target.value }))} lang={lg} data-testid={`own-notice-text-${lg}`} />
            </FormRow>
            <small className="f24-cfg-count">{draft[lg].length}/{NOTICE_TEXT_MAX}</small>
            <p className="f24-cfg-preview" data-testid={`own-notice-preview-${lg}`}><b>{t("adm.f24.cfg.preview")}</b>{draft[lg]}</p>
          </div>
        ))}
      </div>
      <div className="f24-cfg-actions">
        <button type="button" className="ux-btn primary" disabled={busy || !dirty} onClick={save} data-testid="own-notice-save"><Icon name="save" size={14} /> {t("adm.f25.cfg.saveNotice")}</button>
        <button type="button" className="ux-btn" disabled={busy} onClick={() => setDraft({ ...DEFAULT_OWN_NOTICE })}>{t("adm.f24.cfg.resetText")}</button>
      </div>
    </div>
  );
}

export default function WarrantyConfig() {
  const { t } = useLang();
  const { toast } = useFeedback();
  const [notice, setNotice] = useState(null); // null = cargando o servidor anterior a F25

  useEffect(() => {
    let on = true;
    fetchPosSettings()
      .then((r) => { if (on) setNotice(ownNoticeSetting(r.settings?.own_frame_notice)); })
      .catch((e) => { if (on) toast({ tone: "error", title: t(e.message) }); });
    return () => { on = false; };
  }, [t, toast]);

  if (!notice) return null;
  return (
    <Section title={t("adm.f25.cfg.notice")} subtitle={t("adm.f26.cfg.sub")}>
      <NoticeBlock initial={notice} />
    </Section>
  );
}
