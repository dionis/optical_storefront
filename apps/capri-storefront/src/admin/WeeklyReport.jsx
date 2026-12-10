// Dónde se usa: pestaña «Reporte semanal» de /admin (grupo Administración; solo dueño y administrador). F20 (10-dic-2026).
// Qué hace: enciende o apaga el envío semanal automático del PDF (apagado de serie), elige día/hora y destinatarios (con la marca «copia interna»),
//   enseña las cifras clave de la semana en curso y de la anterior por plataforma —cada bloque con su nota de cobertura—, descarga el PDF (cliente o
//   interno), envía una PRUEBA a un solo correo (con confirmación) y lista las últimas 26 semanas.
// Reglas: (1) NUNCA una cifra inventada: lo que el modelo no trae es «sin datos» y un bloque `available:false` dice su motivo; el cero real se enseña.
//   (2) Nada del cliente escrito aquí: marca, nombre/dominio de cada sitio y sucursales salen del modelo del servidor (adminWeeklyReport.js).
//   (3) Si el servidor responde 404 (aún sin F20) la pantalla lo explica y no ofrece ninguna acción.
// Lee: GET /admin/reports/weekly/settings, /admin/reports/weekly?week=, /admin/reports/weekly/history
// Escribe: PATCH /admin/reports/weekly/settings, POST /admin/reports/weekly/test; descarga GET …/pdf y …/sample.pdf
// Usa: adminWeeklyReport.js, adminApi.js, ui/index.js, DataTable.jsx, components/Feedback.jsx, i18n/LanguageContext.jsx
// Estilos: f20-weekly-report.css
// Lo usan: AdminDashboard.jsx
import { useEffect, useMemo, useState } from "react";
import { useLang } from "../i18n/LanguageContext.jsx";
import { useFeedback } from "../components/Feedback.jsx";
import Icon from "./icons.jsx";
import DataTable from "./DataTable.jsx";
import {
  Badge, Delta, EmptyState, ErrorState, FormRow, KpiRow, Modal, PageHeader, SaveButton, Section, Skeleton, Tabs, TabPanel, Toggle,
  addDaysYmd, fmtDateTime, fmtInt, fmtMoneyCents, fmtPct, fmtRangeLabel, getStoreTimeZone, useAdminQuery, useSaveStatus, useTabState, useToastRetry, useToggleQueue,
} from "./ui/index.js";
import {
  FIGURES, MAX_RECIPIENTS, PLATFORMS, branchCount, branchRows, cleanRecipients, currentWeekStart, fetchSamplePdf, fetchWeeklyPdf, isEmail,
  missingBlocks, platformCoverage, platformState, previousWeekStart, readFigure, recipientProblem, saveWeeklySettings, sendWeeklyTest, siteName,
} from "./adminWeeklyReport.js";
import "./f20-weekly-report.css";

const BASE = "/admin/reports/weekly";
const fileName = (week, audience) => `Reporte-semanal-${week}${audience === "internal" ? "-interno" : ""}.pdf`;

/** Entrega un PDF (Blob) a la persona: descarga con nombre. Devuelve true si el navegador lo aceptó. */
function saveBlob(blob, name) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url; a.download = name; a.rel = "noopener";
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
  return true;
}

/** Texto de un error de las llamadas de esta pantalla (por `reason` del servidor, o genérico). */
function errorText(t, e) {
  if (e?.status === 403) return t("adm.f20.err.noPerm");
  if (e?.status === 404) return t("adm.f20.unsupported.title");
  const r = e?.reason || e?.payload?.reason;
  const key = r ? `adm.f20.reason.${r}` : null;
  if (key) { const s = t(key); if (s !== key) return s; }
  if (typeof e?.message === "string" && e.message.startsWith("adm.")) return t(e.message);
  return t("adm.f20.err.generic");
}

const unitText = (v, unit, lang, cur) => (v == null ? null : unit === "money_cents" ? fmtMoneyCents(v, { lang, cur }) : unit === "pct" ? fmtPct(v, { lang, digits: 2 }) : fmtInt(v, { lang }));

/** «Sin datos» con su motivo: el recuadro gris de un bloque sin fuente. */
function NoData({ reason }) {
  const { t } = useLang();
  return (
    <div className="f20-nodata" data-testid="f20-nodata" role="status">
      <b>{t("adm.f20.nodata")}</b>
      <span>{reason || t("adm.f20.nodata.noReason")}</span>
    </div>
  );
}

/** La nota de cobertura de un bloque: completo o parcial, desde cuándo se mide y la nota del servidor. */
function Coverage({ cov }) {
  const { t, lang } = useLang();
  if (!cov) return null;
  const complete = cov.complete === true;
  return (
    <p className="f20-cov" data-testid="f20-cov" data-complete={complete ? "1" : "0"}>
      <Badge tone={complete ? "ok" : "warn"} dot>{complete ? t("adm.f20.cov.complete") : t("adm.f20.cov.partial")}</Badge>
      <span>
        {cov.from && cov.to ? fmtRangeLabel(cov.from, cov.to, { lang }) : ""}
        {cov.since ? ` · ${t("adm.f20.cov.since", { date: fmtRangeLabel(cov.since, cov.since, { lang }) })}` : ""}
        {cov.note ? ` · ${cov.note}` : ""}
      </span>
    </p>
  );
}

const BRANCH_ACTIONS = ["whatsapp", "call", "map", "book", "store"];
const BRANCH_LEADS = ["booking", "contact", "subscribe"];
/** Acciones y contactos por sucursal; los nombres de las sucursales vienen del modelo (`rows[].name`). */
function Branches({ landing }) {
  const { t, lang } = useLang();
  const rows = branchRows(landing);
  if (!rows.length) return null;
  const cell = (blk, id, k) => { const v = branchCount(blk, id, k); return v == null ? "—" : fmtInt(v, { lang }); };
  return (
    <div className="f20-branches" data-testid="f20-branches">
      {rows.map((b) => (
        <div className="f20-branch" key={b.id} data-branch={b.id}>
          <h4>{b.name}</h4>
          <dl>
            {BRANCH_ACTIONS.map((k) => <div key={k}><dt>{t(`adm.f20.act.${k}`)}</dt><dd>{cell(landing.actions, b.id, k)}</dd></div>)}
            {BRANCH_LEADS.map((k) => <div key={k} className="lead"><dt>{t(`adm.f20.lead.${k}`)}</dt><dd>{cell(landing.leads, b.id, k)}</dd></div>)}
          </dl>
        </div>
      ))}
    </div>
  );
}

/** Una plataforma: título con el nombre del sitio (del modelo), cobertura, cifras o «sin datos» con los motivos. */
function PlatformSection({ report, platform }) {
  const { t, lang } = useLang();
  const obj = report?.[platform];
  const state = platformState(obj);
  const cur = String(report?.tenant?.currency || "usd").toLowerCase();
  const name = siteName(report, platform) || t(`adm.f20.platform.${platform}`);
  const missing = missingBlocks(obj);
  const items = state === "ok" ? FIGURES[platform].map((d) => {
    const v = readFigure(obj, d);
    return { key: d.key, label: t(`adm.f20.fig.${platform}.${d.key}`), value: v == null ? t("adm.f20.nofig") : unitText(v, d.unit, lang, cur), tone: v != null && d.bad && v > 0 ? "warn" : "none" };
  }) : [];
  const outages = obj?.availability?.available ? obj.availability.data?.outages : null;
  const steps = platform === "store" && obj?.funnel?.available ? obj.funnel.data?.steps : null;
  return (
    <Section title={name} subtitle={t(`adm.f20.purpose.${platform}`)} icon={platform === "store" ? "store" : platform === "landing" ? "globe" : platform === "panel" ? "team" : "security"} className={`f20-sec f20-${platform}`}>
      <div data-testid={`f20-block-${platform}`} data-state={state}>
        {state === "ok" ? (
          <>
            <Coverage cov={platformCoverage(obj, platform)} />
            <KpiRow items={items} dense label={name} />
            {platform === "store" || platform === "landing" ? <p className="f20-note">{t("adm.f20.uniques.note")}</p> : null}
            {Array.isArray(steps) && steps.length ? (
              <ul className="f20-list" data-testid="f20-funnel">
                {steps.map((st) => <li key={st.key}>{st.label}: {st.value == null ? t("adm.f20.nofig") : fmtInt(st.value, { lang })}{typeof st.rate_pct === "number" ? ` (${fmtPct(st.rate_pct, { lang })})` : ""}</li>)}
              </ul>
            ) : null}
            {platform === "landing" ? <Branches landing={obj} /> : null}
            {Array.isArray(outages) && outages.length > 0 ? (
              <ul className="f20-list" data-testid="f20-outages">
                {outages.slice(0, 5).map((o, i) => <li key={i}>{fmtDateTime(o.from, { lang })} → {fmtDateTime(o.to, { lang })}{typeof o.minutes === "number" ? ` · ${t("adm.f20.minutes", { n: o.minutes })}` : ""}</li>)}
              </ul>
            ) : null}
            {platform === "security" ? <p className="f20-note">{t("adm.f20.security.note")}</p> : null}
            {missing.length ? (
              <ul className="f20-missing" data-testid="f20-missing">
                {missing.map((m) => <li key={m.block}><b>{t("adm.f20.nodata")}</b> · {m.reason || t("adm.f20.nodata.noReason")}</li>)}
              </ul>
            ) : null}
          </>
        ) : (
          <>
            <Coverage cov={platformCoverage(obj, platform)} />
            <NoData reason={state === "off" ? missing.map((m) => m.reason).filter(Boolean)[0] : t("adm.f20.nodata.missing")} />
          </>
        )}
      </div>
    </Section>
  );
}

/** Ventana «Enviar prueba a…»: pide el correo, y SIEMPRE confirma antes de enviar (un solo destinatario, asunto «[PRUEBA]»). */
function TestDialog({ open, onClose, week, me }) {
  const { t, lang } = useLang();
  const { toast } = useFeedback();
  const [email, setEmail] = useState("");
  const [audience, setAudience] = useState("client");
  const [step, setStep] = useState("form");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  useEffect(() => { if (open) { setEmail(me?.email || ""); setAudience("client"); setStep("form"); setErr(""); setBusy(false); } }, [open, me?.email]);
  const bad = email && !isEmail(email);
  const range = week ? fmtRangeLabel(week, addDaysYmd(week, 6), { lang }) : "";
  const send = async () => {
    setBusy(true); setErr("");
    try {
      await sendWeeklyTest({ email: email.trim(), week, audience });
      toast({ tone: "success", title: t("adm.f20.test.sent", { email: email.trim() }) });
      onClose();
    } catch (e) { setErr(errorText(t, e)); setStep("form"); } finally { setBusy(false); }
  };
  return (
    <Modal open={open} onClose={busy ? () => {} : onClose} size="sm" title={t("adm.f20.test.title")} subtitle={t("adm.f20.test.sub")}
      footer={step === "form" ? (
        <>
          <button type="button" className="ux-btn" onClick={onClose}>{t("adm.f20.cancel")}</button>
          <button type="button" className="ux-btn primary" disabled={!email || bad} onClick={() => setStep("confirm")} data-testid="f20-test-next">{t("adm.f20.test.next")}</button>
        </>
      ) : (
        <>
          <button type="button" className="ux-btn" disabled={busy} onClick={() => setStep("form")}>{t("adm.f20.back")}</button>
          <button type="button" className="ux-btn primary" disabled={busy} onClick={send} data-testid="f20-test-confirm">{busy ? t("adm.f20.sending") : t("adm.f20.test.confirm")}</button>
        </>
      )}>
      {step === "form" ? (
        <div className="f20-test-form">
          <FormRow label={t("adm.f20.test.email")} error={bad ? t("adm.f20.err.email") : undefined} required>
            <input className="ux-input" type="email" inputMode="email" autoComplete="off" value={email} onChange={(e) => setEmail(e.target.value)} data-testid="f20-test-email" />
          </FormRow>
          <FormRow label={t("adm.f20.test.audience")}>
            <select className="ux-input" value={audience} onChange={(e) => setAudience(e.target.value)} data-testid="f20-test-audience">
              <option value="client">{t("adm.f20.aud.client")}</option>
              <option value="internal">{t("adm.f20.aud.internal")}</option>
            </select>
          </FormRow>
          {err ? <p className="f20-err" role="alert" data-testid="f20-test-err">{err}</p> : null}
        </div>
      ) : (
        <p className="f20-confirm" data-testid="f20-test-summary">{t("adm.f20.test.summary", { email: email.trim(), week: range || week, audience: t(`adm.f20.aud.${audience}`) })}</p>
      )}
    </Modal>
  );
}

/** Una semana: cifras clave por plataforma y los botones de PDF. */
function WeekReport({ week, current, me, onTest }) {
  const { t, lang } = useLang();
  const { toast } = useFeedback();
  const q = useAdminQuery(BASE, { params: { week }, ttl: 0 });
  const [busy, setBusy] = useState("");
  const report = q.data?.report ?? null;
  const download = async (audience) => {
    setBusy(audience);
    try { saveBlob(await fetchWeeklyPdf({ week, audience }), fileName(week, audience)); } catch (e) { toast({ tone: "error", title: errorText(t, e) }); } finally { setBusy(""); }
  };
  if (q.status === "error" && !report) return <ErrorState error={q.error} onRetry={q.retry} />;
  if (q.loading && !report) return <Skeleton kind="kpi" count={4} />;
  const figs = Array.isArray(report?.summary?.figures) ? report.summary.figures : [];
  // Las cifras clave las rotula el servidor (`label`); solo se pintan las que traen valor (una sin valor es «sin datos», no 0).
  const sumItems = figs.filter((f) => typeof f?.value === "number").map((f) => ({ key: f.key, label: f.label || f.key, value: unitText(f.unit === "usd" ? Math.round(f.value * 100) : f.value, f.unit === "usd" ? "money_cents" : f.unit, lang, String(report?.tenant?.currency || "usd").toLowerCase()), hint: f.note || undefined, delta: typeof f.delta_pct === "number" ? <Delta v={f.delta_pct} /> : undefined }));
  const sumMissing = figs.filter((f) => typeof f?.value !== "number").length;
  return (
    <div className={q.dim ? "ux-dim" : ""} data-testid={`f20-week-${current ? "current" : "previous"}`} data-week={week}>
      <div className="f20-weekhead">
        <p className="f20-range">
          <b>{fmtRangeLabel(report?.week?.start || week, report?.week?.end || week, { lang })}</b>
          <Badge tone={report?.partial ? "warn" : "ok"} dot>{report?.partial ? t("adm.f20.week.partial") : t("adm.f20.week.full")}</Badge>
          {report?.generated_at ? <span className="muted">{t("adm.f20.generated", { date: fmtDateTime(report.generated_at, { lang }) })}</span> : null}
        </p>
        <div className="f20-actions">
          <button type="button" className="ux-btn" disabled={Boolean(busy)} onClick={() => download("client")} data-testid="f20-dl-client"><Icon name="download" size={15} />{busy === "client" ? t("adm.f20.downloading") : t("adm.f20.dl.client")}</button>
          <button type="button" className="ux-btn" disabled={Boolean(busy)} onClick={() => download("internal")} data-testid="f20-dl-internal"><Icon name="download" size={15} />{busy === "internal" ? t("adm.f20.downloading") : t("adm.f20.dl.internal")}</button>
          <button type="button" className="ux-btn" onClick={() => onTest(week)} data-testid="f20-test-open"><Icon name="mail" size={15} />{t("adm.f20.test.open")}</button>
        </div>
      </div>
      {report?.partial ? <p className="f20-note" data-testid="f20-partial-note">{t("adm.f20.week.partialNote")}</p> : null}
      <Section title={t("adm.f20.summary")} icon="sparkles" className="f20-sec f20-summary">
        {sumItems.length ? <KpiRow items={sumItems} dense label={t("adm.f20.summary")} /> : <NoData reason={t("adm.f20.nodata.missing")} />}
        {sumItems.length && sumMissing ? <p className="f20-note" data-testid="f20-sum-missing">{t("adm.f20.sum.missing", { n: sumMissing })}</p> : null}
      </Section>
      {PLATFORMS.map((p) => <PlatformSection key={p} report={report} platform={p} />)}
    </div>
  );
}

/** El envío semanal: interruptor, horario y destinatarios. */
function SendCard({ data, setData }) {
  const { t, lang } = useLang();
  const { toast } = useFeedback();
  const failToast = useToastRetry();
  const toggles = useToggleQueue({});
  const saved = data.settings;
  const [draft, setDraft] = useState(() => ({ recipients: cleanRecipients(saved.recipients), dow: Number(saved.send_dow ?? 1), hour: Number(saved.send_hour ?? 7) }));
  const [newMail, setNewMail] = useState("");
  const [newInternal, setNewInternal] = useState(false);
  const [mailErr, setMailErr] = useState("");
  const save = useSaveStatus();
  const [saveErr, setSaveErr] = useState("");
  useEffect(() => { setDraft({ recipients: cleanRecipients(saved.recipients), dow: Number(saved.send_dow ?? 1), hour: Number(saved.send_hour ?? 7) }); }, [saved.recipients, saved.send_dow, saved.send_hour]);
  const savedList = cleanRecipients(saved.recipients);
  const dirty = JSON.stringify(draft.recipients) !== JSON.stringify(savedList) || draft.dow !== Number(saved.send_dow ?? 1) || draft.hour !== Number(saved.send_hour ?? 7);
  const on = Boolean(saved.enabled);
  const canOn = savedList.length > 0 && !dirty;
  const dayName = (d) => new Intl.DateTimeFormat(lang === "en" ? "en-US" : "es-US", { weekday: "long", timeZone: "UTC" }).format(new Date(Date.UTC(2026, 11, 6 + d)));
  const hourName = (h) => new Intl.DateTimeFormat(lang === "en" ? "en-US" : "es-US", { hour: "numeric", minute: "2-digit", timeZone: "UTC" }).format(new Date(Date.UTC(2026, 0, 1, h)));
  const tz = String(data.timezone || saved.timezone || getStoreTimeZone()).replace(/_/g, " ");

  const flip = (next) => toggles.run("f20:enabled", next, {
    base: on,
    apply: (v) => setData((d) => ({ ...d, settings: { ...d.settings, enabled: v } })),
    revert: (v) => setData((d) => ({ ...d, settings: { ...d.settings, enabled: v } })),
    send: (v) => saveWeeklySettings({ enabled: v }),
    onSaved: () => toast({ tone: "success", title: t("adm.f20.saved") }),
    onFail: (e, retry) => failToast(errorText(t, e), retry),
  });
  const add = () => {
    const p = recipientProblem(draft.recipients, newMail);
    if (p) { setMailErr(t(p)); return; }
    setDraft((d) => ({ ...d, recipients: [...d.recipients, { email: newMail.trim().toLowerCase(), internal: newInternal }] }));
    setNewMail(""); setNewInternal(false); setMailErr("");
  };
  const commit = async () => {
    save.begin(); setSaveErr("");
    try {
      const r = await saveWeeklySettings({ recipients: draft.recipients, send_dow: draft.dow, send_hour: draft.hour });
      setData((d) => ({ ...d, settings: r?.settings ? r.settings : { ...d.settings, recipients: draft.recipients, send_dow: draft.dow, send_hour: draft.hour } }));
      save.done();
      toast({ tone: "success", title: t("adm.f20.saved") });
    } catch (e) { save.fail(); setSaveErr(errorText(t, e)); }
  };
  return (
    <Section title={t("adm.f20.send.title")} subtitle={t("adm.f20.send.sub")} icon="mail" className="f20-sec f20-send" summary={<Badge tone={on ? "ok" : "neutral"} dot>{on ? t("adm.f20.state.on") : t("adm.f20.state.off")}</Badge>}>
      <div data-testid="f20-send-card" data-enabled={on ? "1" : "0"}>
        <div className="f20-switch">
          <Toggle on={on} label={t("adm.f20.toggle")} disabled={!on && !canOn} onChange={flip} testId="f20-toggle" />
          <span>
            <b>{t("adm.f20.toggle")}</b>
            <small className="muted f20-block" data-testid="f20-toggle-hint">
              {on ? t("adm.f20.on.hint", { day: dayName(Number(saved.send_dow ?? 1)), hour: hourName(Number(saved.send_hour ?? 7)), tz, n: savedList.length })
                : !savedList.length ? t("adm.f20.off.needRecipients") : dirty ? t("adm.f20.off.saveFirst") : t("adm.f20.off.hint")}
            </small>
          </span>
        </div>
        {data.email_provider === false ? <p className="f20-warn" role="alert" data-testid="f20-no-mail"><Icon name="alert" size={15} />{t("adm.f20.noMail")}</p> : null}
        <div className="f20-grid">
          <FormRow label={t("adm.f20.dow")}>
            <select className="ux-input" value={draft.dow} onChange={(e) => setDraft((d) => ({ ...d, dow: Number(e.target.value) }))} data-testid="f20-dow">
              {[1, 2, 3, 4, 5, 6, 0].map((d) => <option key={d} value={d}>{dayName(d)}</option>)}
            </select>
          </FormRow>
          <FormRow label={t("adm.f20.hour", { tz })}>
            <select className="ux-input" value={draft.hour} onChange={(e) => setDraft((d) => ({ ...d, hour: Number(e.target.value) }))} data-testid="f20-hour">
              {Array.from({ length: 24 }, (_, h) => <option key={h} value={h}>{hourName(h)}</option>)}
            </select>
          </FormRow>
        </div>
        <h4 className="f20-h4">{t("adm.f20.recipients")} <span className="muted">({draft.recipients.length}/{MAX_RECIPIENTS})</span></h4>
        {draft.recipients.length === 0 ? <p className="f20-note" data-testid="f20-norecipients">{t("adm.f20.recipients.none")}</p> : (
          <ul className="f20-recipients" data-testid="f20-recipients">
            {draft.recipients.map((r) => (
              <li key={r.email}>
                <span className="f20-mail">{r.email}</span>
                <label className="f20-internal"><input type="checkbox" checked={r.internal} onChange={(e) => setDraft((d) => ({ ...d, recipients: d.recipients.map((x) => (x.email === r.email ? { ...x, internal: e.target.checked } : x)) }))} />{t("adm.f20.internal")}</label>
                <button type="button" className="ux-btn ghost" aria-label={t("adm.f20.remove", { email: r.email })} onClick={() => setDraft((d) => ({ ...d, recipients: d.recipients.filter((x) => x.email !== r.email) }))} data-testid="f20-remove"><Icon name="trash" size={15} /></button>
              </li>
            ))}
          </ul>
        )}
        <div className="f20-add">
          <label className="f20-add-field">
            <span>{t("adm.f20.add.label")}</span>
            <input className="ux-input" type="email" inputMode="email" autoComplete="off" value={newMail} placeholder={t("adm.f20.add.ph")} aria-invalid={mailErr ? true : undefined} onChange={(e) => { setNewMail(e.target.value); setMailErr(""); }} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); add(); } }} data-testid="f20-add-email" />
          </label>
          <label className="f20-internal"><input type="checkbox" checked={newInternal} onChange={(e) => setNewInternal(e.target.checked)} data-testid="f20-add-internal" />{t("adm.f20.internal")}</label>
          <button type="button" className="ux-btn" onClick={add} disabled={!newMail} data-testid="f20-add"><Icon name="plus" size={15} />{t("adm.f20.add")}</button>
        </div>
        {mailErr ? <p className="f20-err" role="alert" data-testid="f20-add-err">{mailErr}</p> : null}
        <p className="f20-note">{t("adm.f20.internal.hint")}</p>
        <div className="f20-save">
          <SaveButton type="button" status={save.status} onClick={commit} disabled={!dirty} className="f20-savebtn">{t("adm.f20.save")}</SaveButton>
          {saveErr ? <span className="f20-err" role="alert" data-testid="f20-save-err">{saveErr}</span> : null}
        </div>
      </div>
    </Section>
  );
}

/** Las últimas 26 semanas: estado y descarga. */
function History({ weeks }) {
  const { t, lang } = useLang();
  const { toast } = useFeedback();
  const [busy, setBusy] = useState("");
  const dl = async (week, audience) => {
    setBusy(week);
    try { saveBlob(await fetchWeeklyPdf({ week, audience }), fileName(week, audience)); } catch (e) { toast({ tone: "error", title: errorText(t, e) }); } finally { setBusy(""); }
  };
  const tone = { sent: "ok", generated: "info", failed: "bad", skipped: "neutral" };
  const cols = [
    { key: "week_start", header: t("adm.f20.h.week"), level: 1, get: (r) => r.week_start, render: (r) => fmtRangeLabel(r.week_start, addDaysYmd(r.week_start, 6), { lang }) },
    { key: "status", header: t("adm.f20.h.status"), level: 2, get: (r) => r.status, render: (r) => <Badge tone={tone[r.status] || "neutral"} dot>{t(`adm.f20.status.${r.status}`)}</Badge> },
    { key: "sent_at", header: t("adm.f20.h.sent"), level: 3, get: (r) => r.sent_at || "", render: (r) => (r.sent_at ? `${fmtDateTime(r.sent_at, { lang })}${typeof r.sent_to_count === "number" ? ` · ${r.sent_to_count}` : ""}` : "—") },
    { key: "error", header: t("adm.f20.h.note"), level: 3, get: (r) => r.error || "", render: (r) => (r.error ? (t(`adm.f20.reason.${r.error}`) !== `adm.f20.reason.${r.error}` ? t(`adm.f20.reason.${r.error}`) : r.error) : "—") },
    { key: "dl", header: "", type: "action", always: true, export: false, render: (r) => <button type="button" className="ux-btn" disabled={busy === r.week_start} onClick={() => dl(r.week_start, "client")} aria-label={t("adm.f20.h.dl", { week: r.week_start })} data-testid="f20-hist-dl"><Icon name="download" size={14} />{t("adm.f20.h.pdf")}</button> },
  ];
  return (
    <Section title={t("adm.f20.history")} subtitle={t("adm.f20.history.sub")} icon="history" collapsible defaultOpen={false} rememberAs="f20.history" className="f20-sec" summary={<Badge tone="neutral">{weeks.length}</Badge>}>
      <div data-testid="f20-history">
        {weeks.length === 0 ? <EmptyState compact icon="history" title={t("adm.f20.history.empty")} /> : <DataTable id="f20-history" cols={cols} rows={weeks} pageSize={10} cards />}
      </div>
    </Section>
  );
}

export default function WeeklyReport({ me }) {
  const { t } = useLang();
  const { toast } = useFeedback();
  const allowed = !me || me.is_admin !== false;
  const settingsQ = useAdminQuery(`${BASE}/settings`, { ttl: 0, enabled: allowed });
  const [data, setData] = useState(null);
  useEffect(() => { if (settingsQ.data) setData(settingsQ.data); }, [settingsQ.data]);
  const supported = !(settingsQ.status === "error" && settingsQ.error?.status === 404);
  const histQ = useAdminQuery(`${BASE}/history`, { ttl: 0, enabled: allowed && Boolean(data) });
  const weeks = useMemo(() => (Array.isArray(histQ.data?.weeks) ? histQ.data.weeks : []), [histQ.data]);
  const cur = currentWeekStart(), prev = previousWeekStart();
  const tabsItems = [{ key: "current", label: t("adm.f20.tab.current") }, { key: "previous", label: t("adm.f20.tab.previous") }];
  const tab = useTabState(tabsItems, { defaultValue: "previous", urlParam: "wk" });
  const [testWeek, setTestWeek] = useState(null);
  const sample = async () => {
    const w = window.open("", "_blank");
    try {
      const blob = await fetchSamplePdf();
      const url = URL.createObjectURL(new Blob([blob], { type: "application/pdf" }));
      if (w) w.location.href = url; else saveBlob(blob, "Reporte-semanal-muestra.pdf");
      setTimeout(() => URL.revokeObjectURL(url), 60_000);
    } catch (e) { if (w) w.close(); toast({ tone: "error", title: errorText(t, e) }); }
  };
  const header = (actions) => <PageHeader title={t("adm.tab.weeklyreport")} subtitle={t("adm.f20.subtitle")} icon="clipboard" actions={actions} />;

  if (!allowed) return <div className="adm-section f8-page f20-page">{header(null)}<EmptyState icon="lock" title={t("adm.f20.noPerm.title")} hint={t("adm.f20.noPerm.hint")} /></div>;
  if (!supported) {
    return (
      <div className="adm-section f8-page f20-page" data-testid="f20-unsupported">
        {header(null)}
        <EmptyState icon="info" title={t("adm.f20.unsupported.title")} hint={t("adm.f20.unsupported.hint")} />
      </div>
    );
  }
  return (
    <div className="adm-section f8-page f20-page" data-testid="f20-page">
      {header(<button type="button" className="ux-btn" onClick={sample} data-testid="f20-sample"><Icon name="eye" size={15} />{t("adm.f20.sample")}</button>)}
      {settingsQ.status === "error" && !data ? <ErrorState error={settingsQ.error} onRetry={settingsQ.retry} /> : !data ? <Skeleton kind="text" lines={4} /> : <SendCard data={data} setData={setData} />}
      {data ? (
        <>
          <Tabs idBase="f20" items={tabsItems} value={tab.value} onChange={tab.set} ariaLabel={t("adm.f20.tabs")} />
          <TabPanel idBase="f20" value="current" current={tab.value} keep><WeekReport week={cur} current me={me} onTest={setTestWeek} /></TabPanel>
          <TabPanel idBase="f20" value="previous" current={tab.value} keep><WeekReport week={prev} me={me} onTest={setTestWeek} /></TabPanel>
          <History weeks={weeks} />
        </>
      ) : null}
      <TestDialog open={Boolean(testWeek)} onClose={() => setTestWeek(null)} week={testWeek} me={me} />
    </div>
  );
}
