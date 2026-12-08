// Dónde se usa: Referrals.jsx (pestaña Referidos del panel) y ReferralDetailPanel.jsx. Piezas de F18 «Afiliados simples»:
//   · ChannelLinks — un botón por canal (cada uno copia `…/r/CODIGO/<canal>`) para la tarjeta, el cajón y el aviso de «creado».
//   · CreatedLinkCard — tras «Crear y copiar enlace»: el enlace grande, Copiar, canales, QR y «Enviar por WhatsApp / correo».
//   · PublicLinkCard — el enlace público `…/afiliados` con sus ajustes (interruptores de respuesta inmediata, patrón F10).
//   · RequestsPanel + ApproveModal — solicitudes pendientes: Aprobar (pide comisión y descuento) y Rechazar (con confirmación).
//   · ByAffiliateTable y ByChannelPanel — el reporte («Por afiliado», «Por canal» con una barra simple).
// Contrato del servidor (SPEC-F18 · Parte S): ver adminReferrals.js. Si un campo nuevo falta, la pieza se degrada sin romperse
// (enlaces armados con la misma regla, ajustes ocultos, «sin desglose por canal»).
// Usa: adminReferrals.js, DataTable.jsx, charts.jsx, ui/index.js · Estilos: f18-affiliates.css
import { useEffect, useMemo, useState } from "react";
import { useLang } from "../i18n/LanguageContext.jsx";
import { useFeedback } from "../components/Feedback.jsx";
import Icon from "./icons.jsx";
import DataTable from "./DataTable.jsx";
import { BarChart } from "./charts.jsx";
import { affiliatesUrl, CHANNELS, promoterLinks, promoterShareLinks, qrSvgMarkup, downloadQrSvg } from "./adminReferrals.js";
import { copyText } from "./adminSellers.js";
import { shortDate, money as fmtMoney } from "./adminOrders.js";
import { Badge, Modal, Toggle, exactly, usePhone } from "./ui/index.js";
import { SOURCE_ICON } from "./sellerShared.jsx";
import "./f18-affiliates.css";

export const chLabel = (t, c) => (t(`adm.aff.ch.${c}`) === `adm.aff.ch.${c}` ? c : t(`adm.aff.ch.${c}`));
const iconOf = (c) => SOURCE_ICON[c] || "link";

/** Copia y avisa. */
export function useCopy() {
  const { t } = useLang();
  const { toast } = useFeedback();
  return async (value, label) => toast({ tone: (await copyText(value)) ? "success" : "error", title: label || t("adm.sel.copied") });
}

/** Un botón por canal; cada uno copia su enlace. Con `stat.by_channel` muestra cuántas compras trajo cada canal. */
export function ChannelLinks({ p, origins, stat }) {
  const { t } = useLang();
  const copy = useCopy();
  const { byChannel } = promoterLinks(p, origins);
  const rows = Object.fromEntries((stat?.by_channel || []).map((r) => [r.channel, r]));
  return (
    <div className="f18-chs" data-testid="channel-links">
      {CHANNELS.map((c) => (
        <button key={c} type="button" className="f18-ch" data-channel={c} data-link={byChannel[c]} title={byChannel[c]}
          onClick={() => copy(byChannel[c], t("adm.aff.copiedCh", { ch: chLabel(t, c) }))}>
          <Icon name={iconOf(c)} size={14} /><span>{chLabel(t, c)}</span>
          {rows[c]?.orders ? <i className="adm-chip ok">{rows[c].orders}</i> : null}
        </button>
      ))}
    </div>
  );
}

/** Tras crear: la tarjeta con el enlace grande y todo lo necesario para mandárselo. */
export function CreatedLinkCard({ p, origins, onClose }) {
  const { t } = useLang();
  const copy = useCopy();
  const { link } = promoterLinks(p, origins);
  const [qr, setQr] = useState(false);
  const msg = t("adm.aff.shareMsg", { name: p.name });
  const { wa, mail } = promoterShareLinks(p, link, msg);
  return (
    <div className="adm-card f18-created" role="status" data-testid="created-card">
      <div className="f18-created-head">
        <b><Icon name="check" size={16} />{t("adm.aff.created", { name: p.name })}</b>
        <button type="button" className="btn-xs" onClick={onClose} aria-label={t("adm.aff.close")}><Icon name="close" size={14} /></button>
      </div>
      <div className="f18-bigrow">
        <code className="f18-biglink" data-testid="created-link">{link}</code>
        <button type="button" className="btn-sm primary" onClick={() => copy(link, t("adm.sel.copied"))}><Icon name="copy" size={14} />{t("adm.sel.copy")}</button>
      </div>
      <p className="muted f18-hint">{t("adm.aff.createdHint", { code: p.code })}</p>
      <ChannelLinks p={p} origins={origins} />
      <div className="f18-actions">
        {wa ? <a className="btn-sm" href={wa} target="_blank" rel="noopener noreferrer"><Icon name="whatsapp" size={14} />{t("adm.aff.sendWa")}</a> : null}
        {mail ? <a className="btn-sm" href={mail}><Icon name="mail" size={14} />{t("adm.aff.sendMail")}</a> : null}
        <button type="button" className="btn-sm" onClick={() => setQr((v) => !v)}><Icon name="qr" size={14} />{t("adm.ref.qrShow")}</button>
      </div>
      {qr && (
        <div className="f18-qr">
          <div className="ref-qr-box" dangerouslySetInnerHTML={{ __html: qrSvgMarkup(link) }} />
          <button type="button" className="btn-xs" onClick={() => downloadQrSvg(link, `qr-${p.code}.svg`)}><Icon name="download" size={13} />{t("adm.ref.qrDownload")}</button>
        </div>
      )}
    </div>
  );
}

/**
 * Tarjeta fija arriba: el enlace público de afiliados + sus ajustes. Los interruptores cambian al instante (useToggleQueue de la pantalla);
 * los dos porcentajes por defecto se guardan con su botón. Sin `settings` (el servidor aún no tiene la ruta) solo se ve el enlace.
 */
export function PublicLinkCard({ origins, settings, setSettings, toggles, failToast, saveSettings, errText }) {
  const { t } = useLang();
  const { toast } = useFeedback();
  const copy = useCopy();
  const phone = usePhone();
  const url = affiliatesUrl(origins);
  const [pct, setPct] = useState({ c: "", d: "" });
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (settings) setPct({ c: String(settings.default_commission_pct ?? ""), d: String(settings.default_discount_pct ?? "") }); }, [settings?.default_commission_pct, settings?.default_discount_pct]); // eslint-disable-line react-hooks/exhaustive-deps

  const flip = (key, field, next) => {
    const put = (v) => setSettings((s) => ({ ...s, [field]: v }));
    toggles.run(`aff:${key}`, next, {
      base: Boolean(settings[field]),
      apply: put,
      revert: put,
      send: (v) => saveSettings({ [key]: v }),
      onSaved: () => toast({ tone: "success", title: t("adm.aff.set.saved") }),
      onFail: (e, retry) => failToast(errText(e), retry),
    });
  };
  const cNum = Number(pct.c), dNum = Number(pct.d);
  const valid = pct.c !== "" && pct.d !== "" && cNum >= 0 && cNum <= 100 && dNum >= 0 && dNum <= 50;
  const dirty = settings && (cNum !== settings.default_commission_pct || dNum !== settings.default_discount_pct);
  const savePct = async () => {
    if (!valid) return;
    setBusy(true);
    try {
      await saveSettings({ affiliate_default_commission_pct: cNum, affiliate_default_discount_pct: dNum });
      setSettings((s) => ({ ...s, default_commission_pct: cNum, default_discount_pct: dNum }));
      toast({ tone: "success", title: t("adm.aff.set.saved") });
    } catch (e) { toast({ tone: "error", title: errText(e) }); } finally { setBusy(false); }
  };

  return (
    <div className="adm-card f18-public" data-testid="public-link-card">
      <div className="f18-public-head">
        <span className="f18-public-title"><Icon name="megaphone" size={16} />{t("adm.aff.public.title")}</span>
        <code className="f18-public-url" data-testid="public-link">{url}</code>
        <button type="button" className="btn-sm primary" onClick={() => copy(url, t("adm.sel.copied"))}><Icon name="copy" size={14} />{t("adm.sel.copy")}</button>
      </div>
      <p className="muted f18-hint">{t("adm.aff.public.hint")}</p>
      {settings ? (
        <details className="f18-settings" open={!phone}>
          <summary>{t("adm.aff.set.title")}</summary>
          <div className="f18-set-grid">
            <div className="f18-set-row">
              <Toggle on={settings.signup_enabled} label={t("adm.aff.set.signup")} onChange={(v) => flip("affiliate_signup_enabled", "signup_enabled", v)} testId="set-signup" />
              <span>{t("adm.aff.set.signup")}</span>
            </div>
            <div className="f18-set-row">
              <Toggle on={settings.auto_approve} label={t("adm.aff.set.auto")} onChange={(v) => flip("affiliate_auto_approve", "auto_approve", v)} testId="set-auto" />
              <span>{t("adm.aff.set.auto")}</span>
            </div>
            <label className="adm-field f18-num">
              {t("adm.aff.set.defCommission")}
              <span className="f18-unit"><input className="adm-input" type="number" min="0" max="100" step="0.5" inputMode="decimal" value={pct.c} onChange={(e) => setPct((x) => ({ ...x, c: e.target.value }))} data-testid="set-commission" /><i>%</i></span>
            </label>
            <label className="adm-field f18-num">
              {t("adm.aff.set.defDiscount")}
              <span className="f18-unit"><input className="adm-input" type="number" min="0" max="50" step="0.5" inputMode="decimal" value={pct.d} onChange={(e) => setPct((x) => ({ ...x, d: e.target.value }))} data-testid="set-discount" /><i>%</i></span>
            </label>
            <button type="button" className="btn-sm primary f18-save" disabled={!dirty || !valid || busy} onClick={savePct} data-testid="set-save">{t("adm.aff.set.save")}</button>
          </div>
          {settings.discount_enabled === false && <p className="f18-warnline">{t("adm.aff.discountOff")}</p>}
        </details>
      ) : null}
    </div>
  );
}

/** «Aprobar»: pide la comisión y el descuento (con los valores por defecto). */
export function ApproveModal({ row, settings, discountOff, busy, onClose, onConfirm }) {
  const { t } = useLang();
  const [c, setC] = useState("");
  const [d, setD] = useState("");
  useEffect(() => {
    if (row) { setC(String(row.commission_pct ?? settings?.default_commission_pct ?? 10)); setD(String(row.customer_discount_pct ?? settings?.default_discount_pct ?? 0)); }
  }, [row?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!row) return null;
  const cn = Number(c), dn = Number(d);
  const bad = c === "" || !(cn >= 0 && cn <= 100) || (!discountOff && (d === "" || !(dn >= 0 && dn <= 50)));
  return (
    <Modal open onClose={onClose} size="sm" title={t("adm.aff.approve.title", { name: row.name })}
      footer={<><button type="button" className="btn-sm" onClick={onClose}>{t("adm.ord.cancel")}</button><button type="button" className="btn-sm primary" disabled={busy || bad} onClick={() => onConfirm({ commission_pct: cn, ...(discountOff ? {} : { customer_discount_pct: dn }) })} data-testid="approve-confirm"><Icon name="check" size={14} />{t("adm.aff.approve")}</button></>}>
      <div className="f18-approve">
        <label className="adm-field">{t("adm.sel.commission")}<span className="f18-unit"><input className="adm-input" type="number" min="0" max="100" step="0.5" inputMode="decimal" value={c} onChange={(e) => setC(e.target.value)} data-testid="approve-commission" /><i>%</i></span></label>
        <label className="adm-field">{t("adm.aff.discount")}<span className="f18-unit"><input className="adm-input" type="number" min="0" max="50" step="0.5" inputMode="decimal" value={d} disabled={discountOff} onChange={(e) => setD(e.target.value)} data-testid="approve-discount" /><i>%</i></span></label>
        <p className="muted f18-hint">{discountOff ? t("adm.aff.discountOffShort") : t("adm.aff.discountHelp")}</p>
      </div>
    </Modal>
  );
}

/** Solicitudes pendientes (`status: "pending"`): una fila por solicitante con Aprobar / Rechazar. */
export function RequestsPanel({ rows, lang, busy, onApprove, onReject }) {
  const { t } = useLang();
  const cols = [
    { key: "name", header: t("adm.sel.name"), level: 1, essential: true, render: (r) => <b>{r.name}</b> },
    { key: "email", header: t("adm.login.email"), level: 3, get: (r) => r.email || "" },
    { key: "phone", header: t("adm.sel.phone"), level: 3, get: (r) => r.phone || "" },
    { key: "applied_at", header: t("adm.aff.req.date"), type: "date", level: 2, get: (r) => r.applied_at || r.created_at || "" },
    { key: "note", header: t("adm.aff.req.note"), level: 3, get: (r) => r.signup_note || "", render: (r) => (r.signup_note ? <span className="f18-note" title={r.signup_note}>{r.signup_note}</span> : null) },
    { key: "act", header: "", type: "action", always: true, export: false, render: (r) => (
      <span className="f18-rowact">
        <button type="button" className="btn-xs primary" disabled={busy} onClick={() => onApprove(r)} data-testid={`approve-${r.code}`}><Icon name="check" size={13} />{t("adm.aff.approve")}</button>
        <button type="button" className="btn-xs warn" disabled={busy} onClick={() => onReject(r)} data-testid={`reject-${r.code}`}><Icon name="close" size={13} />{t("adm.aff.reject")}</button>
      </span>
    ) },
  ];
  return (
    <DataTable id="referral-requests" cols={cols} rows={rows} rowKey="id" cards emptyIcon="megaphone" emptyText={t("adm.aff.req.empty")} defaultSort={{ key: "applied_at", dir: "asc" }} />
  );
}

const sumTo = (rows, key) => Math.round(rows.reduce((a, r) => a + (Number(r[key]) || 0), 0) * 100) / 100;

/** Ranking por afiliado: clics, visitantes únicos, compras, conversión, ventas, comisión, pagado y lo que se le debe. */
export function ByAffiliateTable({ rows, totals, lang, onOpen }) {
  const { t } = useLang();
  const cols = [
    { key: "name", header: t("adm.sel.name"), level: 1, essential: true, render: (r) => <b>{r.name}</b> },
    { key: "code", header: t("adm.sel.code"), level: 3, render: (r) => <span className="sel-code">{r.code}</span> },
    { key: "visits", header: t("adm.ref.kpiVisits"), type: "int", level: 3 },
    { key: "unique_visitors", header: t("adm.aff.col.unique"), type: "int", hiddenByDefault: true },
    { key: "orders", header: t("adm.kpi.orders"), type: "int", level: 3 },
    { key: "conversion_rate", header: t("adm.ref.kpiConv"), type: "pct", hiddenByDefault: true },
    { key: "revenue", header: t("adm.sel.sales"), type: "money", level: 2, essential: true },
    { key: "commission", header: t("adm.sel.commissions"), type: "money", level: 3 },
    { key: "commission_paid", header: t("adm.ref.paidAll"), type: "money", hiddenByDefault: true },
    { key: "commission_pending", header: t("adm.aff.col.owed"), type: "money", essential: true, tone: () => "warn" },
  ];
  return (
    <DataTable id="referral-by-affiliate" cols={cols} rows={rows} rowKey="id" cards totals={totals} defaultSort={{ key: "revenue", dir: "desc" }}
      onRowClick={onOpen} rowTitle={t("adm.ref.detailBtn")} emptyIcon="megaphone" emptyText={t("adm.ref.empty")} />
  );
}

/** Reporte por canal: la misma tabla por canal (+ barra de ventas). Si las filas no suman el total, lo dice. */
export function ByChannelPanel({ rows, totals, lang, hasData }) {
  const { t } = useLang();
  const list = useMemo(() => (rows || []).filter((r) => r && r.channel), [rows]);
  const cols = [
    { key: "channel", header: t("adm.aff.col.channel"), level: 1, essential: true, get: (r) => chLabel(t, r.channel), render: (r) => <span className="adm-chip neutral"><Icon name={iconOf(r.channel)} size={12} />{chLabel(t, r.channel)}</span> },
    { key: "visits", header: t("adm.ref.kpiVisits"), type: "int", level: 3 },
    { key: "unique_visitors", header: t("adm.aff.col.unique"), type: "int", hiddenByDefault: true },
    { key: "orders", header: t("adm.kpi.orders"), type: "int", level: 3 },
    { key: "conversion_pct", header: t("adm.ref.kpiConv"), type: "pct", hiddenByDefault: true },
    { key: "revenue", header: t("adm.sel.sales"), type: "money", level: 2, essential: true },
    { key: "commission", header: t("adm.sel.commissions"), type: "money", level: 3, essential: true },
  ];
  const tot = totals ? { visits: totals.visits, unique_visitors: totals.unique_visitors, orders: totals.orders, revenue: totals.revenue, commission: totals.commission } : null;
  const ok = tot ? exactly([sumTo(list, "revenue")], tot.revenue).ok && exactly([sumTo(list, "commission")], tot.commission).ok && sumTo(list, "orders") === Number(tot.orders) && sumTo(list, "visits") === Number(tot.visits) : true;
  const bars = list.filter((r) => r.revenue > 0 || r.orders > 0).sort((a, b) => b.revenue - a.revenue).map((r) => ({ label: chLabel(t, r.channel), value: r.revenue }));
  if (!hasData) return <div className="adm-card"><p className="muted" style={{ margin: 0 }}>{t("adm.aff.noChannelData")}</p></div>;
  return (
    <div data-testid="by-channel">
      {!ok && <p className="f18-warnline" role="alert" data-testid="channel-mismatch">{t("adm.aff.channelMismatch")}</p>}
      {bars.length > 0 && (
        <div className="adm-card f18-bar" data-testid="channel-bar">
          <h4>{t("adm.aff.bestChannel")}</h4>
          <BarChart data={bars} horizontal height={Math.max(90, bars.length * 30 + 12)} valuePrefix="$" />
        </div>
      )}
      <DataTable id="referral-by-channel" cols={cols} rows={list} rowKey="channel" cards totals={tot} defaultSort={{ key: "revenue", dir: "desc" }} emptyIcon="megaphone" emptyText={t("adm.aff.noChannel")} />
    </div>
  );
}

export { Badge };
