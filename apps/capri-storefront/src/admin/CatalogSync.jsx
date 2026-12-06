// Dónde se usa: pestaña «Sincronización del catálogo» de /admin (grupo Catálogo).
// Estado del worker del scraper (app propia en Coolify), «Ejecutar ahora»,
// progreso y «Detener», resultado de la última corrida con los modelos nuevos,
// programación mensual e historial. Backend: /admin/catalog-sync.
//
// F8 (6-dic-2026): presentación nueva sobre las MISMAS llamadas (GET /admin/catalog-sync, GET …/runs/:id, POST …/runs, POST …/runs/:id/cancel,
// POST …/settings, con los mismos cuerpos y la misma confirmación de «Detener»).
//   · Estado claro: la insignia del worker, la ÚLTIMA sincronización con su estado, hora, duración, resultado y el motivo del fallo en frase.
//   · Estados: los seis del servidor (queued, running, succeeded, partial, failed, canceled) y cualquier otro se leen con `syncStatusLabel`
//     (adminF8.js): nunca aparece una clave cruda tipo «adm.sync.status.done».
//   · Progreso con porcentaje; historial en <DataTable> (tarjetas en el teléfono); «Guardar programación» con su estado (<SaveButton>).
// docs-panel/ADMINISTRACION.md.
// F11 (6-dic-2026): tres pestañas (Estado y ejecución · Programación · Historial) y «Guardar programación» en una barra pegada abajo; elegir una corrida
//      del historial vuelve a «Estado y ejecución», donde se ve su resultado.
// ── Mapa del módulo (FD · 6-dic-2026 · F11) ──
// Pantalla: pestaña `catalogsync` (Sincronización del catálogo) · grupo Administración · dueño y superadmin
// Lee: GET /admin/catalog-sync, /admin/catalog-sync/runs/:id (rutas detectadas en el código; las de lectura pasan por
//      useAdminQuery/adminCache)
// Escribe: POST /admin/catalog-sync/runs, POST /admin/catalog-sync/runs/:id/cancel, POST /admin/catalog-sync/settings
//          (toda escritura invalida la caché por prefijo)
// Usa: DataTable.jsx, adminAuth.js, adminF8.js, adminOrders.js, catalogSync.js, icons.jsx, ui/SaveButton.jsx,
//      ui/index.js, components/Feedback.jsx y 3 más
// Estilos: admin-f8.css, catalog-sync.css
// Lo usan: AdminDashboard.jsx
import { useCallback, useEffect, useMemo, useState } from "react";
import { useLang } from "../i18n/LanguageContext.jsx";
import { useFeedback } from "../components/Feedback.jsx";
import { useCatalog } from "../data/catalogStore.js";
import { resolveImage } from "../data/imageUrl.js";
import Icon from "./icons.jsx";
import { isDemoLogin } from "./adminAuth.js";
import { money } from "./adminOrders.js";
import {
  ACTIVE_POLL_MS, cancelSyncRun, dateTime, duration, fetchCatalogSync,
  fetchSyncRun, queueSyncRun, runPercent, saveSyncSettings, syncErrorKey,
} from "./catalogSync.js";
import DataTable from "./DataTable.jsx";
import { ActionBar, Badge, ErrorState, FormRow, PageHeader, Section, Skeleton, TabPanel, Tabs } from "./ui/index.js";
import SaveButton, { useSaveStatus } from "./ui/SaveButton.jsx";
import { syncPhaseLabel, syncReasonLabel, syncStatusLabel, syncStatusTone, syncTriggerLabel, syncViewsNoteLabel } from "./adminF8.js";
import "./catalog-sync.css";
import "./admin-f8.css";

const DAYS = Array.from({ length: 28 }, (_, i) => i + 1);
const HOURS = Array.from({ length: 24 }, (_, i) => i);

const STATUS_ICON = { queued: "clock", running: "refresh", succeeded: "checkCircle", partial: "alert", failed: "alert", canceled: "close" };
function StatusChip({ status, t }) {
  const n = String(status ?? "");
  return <Badge tone={syncStatusTone(n)} icon={STATUS_ICON[n] || "info"}>{syncStatusLabel(t, n)}</Badge>;
}

/** Los números de una corrida terminada, como tarjetas. */
function SummaryKpis({ summary, t, lang }) {
  const s = summary || {};
  const items = [
    ["new", s.new, "gold"],
    ["updated", s.updated],
    ["unchanged", s.unchanged],
    ["failed", s.failed, s.failed ? "bad" : ""],
    ["drafted", s.drafted],
    ["found", s.found],
  ];
  return (
    <div className="cs-kpis">
      {items.map(([key, value, tone]) => (
        <div key={key} className={`cs-kpi ${tone || ""}`}>
          <b>{value ?? 0}</b>
          <small>{t(`adm.sync.kpi.${key}`)}</small>
        </div>
      ))}
      <div className="cs-kpi views">
        <b>{s.views_generated ?? 0}</b>
        <small>
          {t("adm.sync.kpi.views", { cost: money(s.views_cost_usd || 0, "usd", lang) })}
          {s.views_note ? <> · {syncViewsNoteLabel(t, s.views_note)}</> : null}
        </small>
      </div>
    </div>
  );
}

/** Detalle de una corrida: números, modelos nuevos, errores y registro. */
function RunDetail({ run, t, lang }) {
  const [full, setFull] = useState(null);
  const [showLog, setShowLog] = useState(false);
  const [showErrors, setShowErrors] = useState(false);
  useEffect(() => { setFull(null); setShowLog(false); setShowErrors(false); }, [run?.id]);

  const detail = full || run;
  const loadFull = () => {
    if (full) return Promise.resolve(full);
    return fetchSyncRun(run.id).then((r) => { setFull(r); return r; });
  };
  const toggleLog = () => {
    if (showLog) { setShowLog(false); return; }
    loadFull().then(() => setShowLog(true)).catch(() => setShowLog(false));
  };
  const toggleErrors = () => {
    if (showErrors) { setShowErrors(false); return; }
    loadFull().then(() => setShowErrors(true)).catch(() => setShowErrors(false));
  };

  const newProducts = detail.new_products || [];
  const errors = detail.errors || [];
  const opts = detail.options || {};

  return (
    <div className="cs-detail">
      <div className="cs-meta">
        <StatusChip status={detail.status} t={t} />
        <Badge tone="neutral">{syncTriggerLabel(t, detail.trigger)}</Badge>
        {opts.full && <Badge tone="neutral">{t("adm.sync.opt.full")}</Badge>}
        {opts.collection && <Badge tone="neutral">{opts.collection}</Badge>}
        <span className="muted">
          {dateTime(detail.started_at || detail.created_at, lang)} · {duration(detail.started_at, detail.finished_at)}
        </span>
      </div>
      {detail.error_reason && <p className="cs-reason" role="alert"><Icon name="alert" size={14} /> {syncReasonLabel(t, detail.error_reason)}</p>}

      <SummaryKpis summary={detail.summary} t={t} lang={lang} />

      <h4 className="cs-h4">
        <Icon name="sparkles" size={15} /> {t("adm.sync.newModels", { n: detail.summary?.new ?? newProducts.length })}
      </h4>
      {/* El historial no trae la lista (pesa); se pide al abrir la corrida. */}
      {!Array.isArray(detail.new_products) && (
        <button className="btn-xs" onClick={() => loadFull().catch(() => {})}>{t("adm.sync.loadNew")}</button>
      )}
      {Array.isArray(detail.new_products) && newProducts.length === 0 && <p className="adm-sub">{t("adm.sync.noNew")}</p>}
      {newProducts.length > 0 && (
        <div className="cs-new-grid">
          {newProducts.map((p) => (
            <div key={p.handle} className="cs-new">
              <div className="cs-new-img">
                {p.thumbnail ? <img src={resolveImage(p.thumbnail)} alt="" loading="lazy" /> : <Icon name="glasses" size={22} />}
                <span className="cs-new-badge">{t("adm.sync.newBadge")}</span>
              </div>
              <b title={p.handle}>{p.title || p.handle}</b>
              <small className="muted">{p.brand || "—"} · {t("adm.sync.colors", { n: p.colors || 0 })}</small>
            </div>
          ))}
        </div>
      )}

      <div className="cs-actions">
        {(detail.summary?.failed > 0 || detail.summary?.views_failed > 0 || errors.length > 0) && (
          <button className="btn-xs" onClick={toggleErrors}>
            <Icon name="alert" size={13} /> {t(showErrors ? "adm.sync.hideErrors" : "adm.sync.showErrors")}
          </button>
        )}
        <button className="btn-xs" onClick={toggleLog}>
          <Icon name="clipboard" size={13} /> {t(showLog ? "adm.sync.hideLog" : "adm.sync.showLog")}
        </button>
      </div>
      {showErrors && (
        errors.length
          ? <ul className="cs-errors">{errors.map((e, i) => <li key={i}><b>{e.handle || "—"}</b> <span>{e.message}</span></li>)}</ul>
          : <p className="adm-sub">{t("adm.sync.noErrors")}</p>
      )}
      {showLog && <pre className="cs-log">{detail.log_tail || t("adm.sync.noLog")}</pre>}
    </div>
  );
}

/**
 * Pantalla de pestaña `catalogsync` (Sincronización del catálogo). Sin props. El contexto, los datos y las
 * reglas están en la cabecera de este archivo.
 */
export default function CatalogSync() {
  const { t, lang } = useLang();
  const { toast, confirm } = useFeedback();
  const demo = isDemoLogin();
  const { products } = useCatalog();
  const [data, setData] = useState(null);
  const [state, setState] = useState("loading"); // loading | ready | error
  const [busy, setBusy] = useState(null);         // "run" | "cancel" | "settings"
  const [runOpts, setRunOpts] = useState({ full: false, collection: "", views_max_cost: "" });
  const [draft, setDraft] = useState(null);       // ajustes en edición
  const [selected, setSelected] = useState(null); // corrida elegida en el historial
  const [tab, setTab] = useState("sync");          // F11: pestaña (Estado y ejecución · Programación · Historial)
  const sv = useSaveStatus();

  const load = useCallback(() => {
    if (demo) { setState("error"); return Promise.resolve(); }
    return fetchCatalogSync()
      .then((r) => { setData(r); setState("ready"); })
      .catch(() => setState("error"));
  }, [demo]);

  useEffect(() => { load(); }, [load]);
  useEffect(() => {
    if (data?.settings && !draft) setDraft(data.settings);
  }, [data, draft]);

  // Con una corrida en cola o en curso, refresco frecuente; si no, cada minuto (el worker puede conectarse).
  const active = data?.active || null;
  useEffect(() => {
    if (state !== "ready") return undefined;
    const id = setInterval(load, active ? ACTIVE_POLL_MS : 60000);
    return () => clearInterval(id);
  }, [state, active, load]);

  const collections = useMemo(() => {
    const set = new Set(products.map((p) => p.brand_slug).filter(Boolean));
    return [...set].sort();
  }, [products]);

  const run = async () => {
    setBusy("run");
    try {
      const body = { full: runOpts.full };
      if (runOpts.collection) body.collection = runOpts.collection;
      if (runOpts.views_max_cost !== "") body.views_max_cost = Number(runOpts.views_max_cost);
      await queueSyncRun(body);
      toast({ tone: "success", title: t("adm.sync.queued") });
      await load();
    } catch (err) {
      toast({ tone: "error", title: t(syncErrorKey(err)) });
    } finally { setBusy(null); }
  };

  const cancel = async () => {
    if (!active) return;
    const ok = await confirm({ title: t("adm.sync.cancelConfirm"), message: t("adm.sync.cancelBody") });
    if (!ok) return;
    setBusy("cancel");
    try {
      const r = await cancelSyncRun(active.id);
      toast({ tone: "info", title: t(r.status === "canceled" ? "adm.sync.canceled" : "adm.sync.cancelRequested") });
      await load();
    } catch (err) {
      toast({ tone: "error", title: t(syncErrorKey(err)) });
    } finally { setBusy(null); }
  };

  const saveSettings = async () => {
    setBusy("settings"); sv.begin();
    try {
      const saved = await saveSyncSettings({ ...draft, views_max_cost: Number(draft.views_max_cost) });
      setDraft(saved);
      toast({ tone: "success", title: t("adm.sync.settingsSaved") });
      sv.done();
      await load();
    } catch (err) {
      sv.fail();
      toast({ tone: "error", title: t(syncErrorKey(err)) });
    } finally { setBusy(null); }
  };

  if (demo) return <div className="adm-section f8-page"><PageHeader title={t("adm.sync.title")} subtitle={t("adm.sync.demo")} /></div>;
  if (state === "loading") return <div className="adm-section f8-page"><PageHeader title={t("adm.sync.title")} /><Skeleton kind="row" rows={4} /></div>;
  if (state === "error" || !data) {
    return (
      <div className="adm-section f8-page">
        <PageHeader title={t("adm.sync.title")} />
        <ErrorState error={t("adm.sync.loadFailed")} onRetry={() => { setState("loading"); load(); }} />
      </div>
    );
  }

  const worker = data.worker || {};
  const shown = selected || data.last;
  const pct = runPercent(active?.progress);
  const settingsDirty = draft && JSON.stringify(draft) !== JSON.stringify(data.settings);
  const localHour = (h) => {
    const d = new Date();
    d.setUTCHours(h, 0, 0, 0);
    return d.toLocaleTimeString(lang === "en" ? "en-US" : "es", { hour: "2-digit", minute: "2-digit" });
  };

  const historyCols = [
    { key: "when", header: t("adm.sync.col.when"), level: 1, essential: true, get: (r) => r.started_at || r.created_at, type: "datetime",
      render: (r) => <span>{dateTime(r.started_at || r.created_at, lang)}<small className="muted"> · {syncTriggerLabel(t, r.trigger)}</small></span> },
    { key: "status", header: t("adm.sync.col.status"), level: 2, essential: true, get: (r) => syncStatusLabel(t, r.status), render: (r) => <StatusChip status={r.status} t={t} /> },
    { key: "new", header: t("adm.sync.kpi.new"), level: 3, type: "int", get: (r) => r.summary?.new ?? null },
    { key: "updated", header: t("adm.sync.kpi.updated"), level: 3, type: "int", get: (r) => r.summary?.updated ?? null },
    { key: "failed", header: t("adm.sync.kpi.failed"), level: 3, type: "int", get: (r) => r.summary?.failed ?? null },
    { key: "dur", header: t("adm.sync.col.duration"), level: 3, sortable: false, get: (r) => duration(r.started_at, r.finished_at) },
  ];

  return (
    <div className="cs-wrap adm-section f8-page">
      <PageHeader
        title={t("adm.sync.title")}
        subtitle={t("adm.sync.sub")}
        meta={(
          <Badge tone={worker.online ? "ok" : "bad"} icon={worker.online ? "checkCircle" : "alert"} title={worker.id || undefined}>
            {worker.online ? t("adm.sync.workerOnline") : t("adm.sync.workerOffline")}
          </Badge>
        )}
      />

      <Tabs idBase="sync" items={[
        { key: "sync", label: t("adm.f11.sc.sync.state"), count: active ? 1 : undefined },
        { key: "schedule", label: t("adm.sync.scheduleTitle") },
        { key: "history", label: t("adm.sync.history") },
      ]} value={tab} onChange={setTab} ariaLabel={t("adm.sync.title")} />

      <TabPanel idBase="sync" value="sync" current={tab} keep>
      {/* Estado de la última sincronización: lo primero que se lee */}
      <Section
        title={t("adm.f8.sync.statusTitle")}
        icon="refresh"
        summary={data.last ? <StatusChip status={data.last.status} t={t} /> : <Badge tone="neutral">{t("adm.f8.sync.never")}</Badge>}
      >
        <ul className="f8-facts">
          <li><span>{t("adm.f8.sync.lastRun")}</span><b>{data.last ? `${dateTime(data.last.finished_at || data.last.started_at || data.last.created_at, lang)} · ${duration(data.last.started_at, data.last.finished_at)}` : "—"}</b></li>
          <li><span>{t("adm.f8.sync.next")}</span><b>{data.next_scheduled_at ? dateTime(data.next_scheduled_at, lang) : t("adm.sync.scheduleOff")}</b></li>
          <li><span>{t("adm.f8.sync.worker")}</span><b>{worker.online ? t("adm.sync.workerOnline") : (worker.seen_at ? t("adm.sync.workerLastSeen", { when: dateTime(worker.seen_at, lang) }) : t("adm.sync.workerNever"))}</b></li>
        </ul>
        {data.last?.error_reason && <p className="cs-reason" role="alert"><Icon name="alert" size={14} /> {syncReasonLabel(t, data.last.error_reason)}</p>}
      </Section>

      {/* Ejecutar ahora */}
      <Section title={t("adm.f8.sync.runTitle")} subtitle={t("adm.f8.sync.runSub")} icon="refresh">
        <div className="ux-form-grid cs-run-form">
          <FormRow label={t("adm.sync.opt.collection")}>
            <select className="ux-input" value={runOpts.collection} disabled={!!active}
                    onChange={(e) => setRunOpts((o) => ({ ...o, collection: e.target.value }))}>
              <option value="">{t("adm.sync.opt.allCollections")}</option>
              {collections.map((c) => <option key={c} value={c}>{c}</option>)}
            </select>
          </FormRow>
          <FormRow label={t("adm.sync.opt.viewsBudget")}>
            <input className="ux-input" type="number" min="0" max="100" step="1" disabled={!!active}
                   placeholder={String(data.settings.views_max_cost)} value={runOpts.views_max_cost}
                   onChange={(e) => setRunOpts((o) => ({ ...o, views_max_cost: e.target.value }))} />
          </FormRow>
        </div>
        <label className="f8-check">
          <input type="checkbox" checked={runOpts.full} disabled={!!active} onChange={(e) => setRunOpts((o) => ({ ...o, full: e.target.checked }))} /> {t("adm.sync.opt.full")}
        </label>
        <p className="f8-help">{t("adm.sync.opt.fullHint")}</p>
        <div className="f8-foot">
          <button type="button" className="ux-btn primary" disabled={!!active || busy === "run"} onClick={run}>
            <Icon name="refresh" size={14} /> {t("adm.sync.runNow")}
          </button>
          {active && <span className="muted">{t("adm.sync.oneAtATime")}</span>}
        </div>
      </Section>

      {/* Corrida en cola o en curso */}
      {active && (
        <Section
          className="cs-active"
          title={<span className="f8-inline"><StatusChip status={active.status} t={t} /> {syncTriggerLabel(t, active.trigger)}</span>}
          actions={(
            <button type="button" className="ux-btn is-warn" disabled={busy === "cancel" || active.cancel_requested} onClick={cancel}>
              {t(active.cancel_requested ? "adm.sync.stopping" : "adm.sync.stop")}
            </button>
          )}
        >
          {active.status === "queued" && (
            <p className="adm-sub">{worker.online ? t("adm.sync.waitingWorker") : t("adm.sync.queuedOffline")}</p>
          )}
          {active.status === "running" && (
            <>
              <div className="cs-bar" role="progressbar" aria-label={t("adm.sync.progress")}
                   aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct ?? undefined}>
                <span style={{ width: `${pct ?? 3}%` }} className={pct == null ? "indeterminate" : ""} />
              </div>
              <p className="cs-progress muted">
                {pct != null ? <b>{pct}% · </b> : null}
                {syncPhaseLabel(t, active.progress?.phase)}
                {active.progress?.collection ? ` · ${active.progress.collection}` : ""}
                {active.progress?.total ? ` · ${active.progress.position}/${active.progress.total}` : ""}
                {active.progress?.collections_total
                  ? ` · ${t("adm.sync.collectionsDone", { done: active.progress.collections_done || 0, total: active.progress.collections_total })}`
                  : ""}
                {" · "}{duration(active.started_at)}
              </p>
            </>
          )}
        </Section>
      )}

      {/* Resultado: la última corrida terminada, o la elegida en el historial */}
      <Section
        title={selected ? t("adm.sync.selectedRun") : t("adm.sync.lastRun")}
        icon="clipboard"
        actions={selected ? <button type="button" className="ux-btn" onClick={() => setSelected(null)}>{t("adm.sync.backToLast")}</button> : null}
      >
        {shown ? <RunDetail run={shown} t={t} lang={lang} /> : <p className="adm-sub">{t("adm.sync.noRuns")}</p>}
      </Section>

      </TabPanel>

      {/* Programación mensual */}
      <TabPanel idBase="sync" value="schedule" current={tab} keep>
      {draft && (
        <Section title={t("adm.sync.scheduleTitle")} subtitle={t("adm.sync.scheduleSub")} icon="calendar">
          <label className="f8-check">
            <input type="checkbox" checked={draft.schedule_enabled}
                   onChange={(e) => { sv.reset(); setDraft((d) => ({ ...d, schedule_enabled: e.target.checked })); }} /> {t("adm.sync.scheduleEnabled")}
          </label>
          <div className="ux-form-grid">
            <FormRow label={t("adm.sync.scheduleDay")}>
              <select className="ux-input" value={draft.schedule_day} disabled={!draft.schedule_enabled}
                      onChange={(e) => { sv.reset(); setDraft((d) => ({ ...d, schedule_day: Number(e.target.value) })); }}>
                {DAYS.map((d) => <option key={d} value={d}>{d}</option>)}
              </select>
            </FormRow>
            <FormRow label={t("adm.sync.scheduleHour")}>
              <select className="ux-input" value={draft.schedule_hour} disabled={!draft.schedule_enabled}
                      onChange={(e) => { sv.reset(); setDraft((d) => ({ ...d, schedule_hour: Number(e.target.value) })); }}>
                {HOURS.map((h) => (
                  <option key={h} value={h}>{`${String(h).padStart(2, "0")}:00 UTC · ${localHour(h)}`}</option>
                ))}
              </select>
            </FormRow>
            <FormRow label={t("adm.sync.viewsBudgetDefault")} hint={t("adm.sync.viewsHint")}>
              <input className="ux-input" type="number" min="0" max="100" step="1" value={draft.views_max_cost}
                     onChange={(e) => { sv.reset(); setDraft((d) => ({ ...d, views_max_cost: e.target.value })); }} />
            </FormRow>
          </div>
          <label className="f8-check">
            <input type="checkbox" checked={draft.schedule_full} disabled={!draft.schedule_enabled}
                   onChange={(e) => { sv.reset(); setDraft((d) => ({ ...d, schedule_full: e.target.checked })); }} /> {t("adm.sync.scheduleFull")}
          </label>
          <p className="f8-help">{t("adm.sync.opt.fullHint")}</p>
        </Section>
      )}
      {/* F11: «Guardar programación» pegado abajo: siempre a la vista. */}
      {draft && (
        <ActionBar summary={settingsDirty ? <span>{t("adm.f11.sc.unsaved")}</span> : null} label={t("adm.sync.scheduleTitle")}>
          <SaveButton type="button" status={sv.status} disabled={!settingsDirty || busy === "settings"} onClick={saveSettings}>{t("adm.sync.saveSettings")}</SaveButton>
        </ActionBar>
      )}
      </TabPanel>

      {/* Historial */}
      <TabPanel idBase="sync" value="history" current={tab} keep>
      <Section title={t("adm.sync.history")} icon="history" flush>
        <DataTable
          id="catalog-sync-history"
          cols={historyCols}
          rows={data.runs}
          rowKey="id"
          cards
          onRowClick={(r) => { setSelected(r); setTab("sync"); }}
          rowClass={(r) => (shown?.id === r.id ? "on" : "")}
          emptyText={t("adm.sync.noRuns")}
          defaultSort={{ key: "when", dir: "desc" }}
        />
      </Section>
      </TabPanel>
    </div>
  );
}
