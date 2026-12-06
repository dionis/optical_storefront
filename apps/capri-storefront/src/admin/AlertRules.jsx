// Dónde se usa: pestaña «Alertas» de /admin (dueño, superadmin y supervisor).
// Cada regla dice qué evento avisa, de qué tiendas, a qué direcciones de email
// (las que escribe quien la crea o edita: no hay destinatarios ocultos) y con
// qué frecuencia (solo dueño o superadmin). Debajo, el historial de envíos (HU-44).
//
// F8 (6-dic-2026): lista PRIORIZADA (reglas activas primero y por severidad: alta · media · baja, con <Badge>) en <DataTable>; la acción
// principal «Nueva regla» siempre visible; crear y editar en un <Drawer> (`ux-drawer`) con etiquetas visibles. La severidad solo ordena y
// pinta (adminF8.js): qué se envía, a quién y cuándo lo decide el servidor y no cambia. Mismas llamadas y cuerpos:
// GET /admin/sales-alerts/rules · GET …/deliveries · POST …/rules · POST …/rules/:id. docs-panel/ADMINISTRACION.md.
// ── Mapa del módulo (FD · 6-dic-2026 · F11b) ──
// F11 · 0: tras guardar, la lista se relee en silencio (sin esqueleto): las filas no desaparecen.
// Pantalla: pestaña `alerts` (Alertas) · grupo Administración · dueño y superadmin; el supervisor, solo las suyas
// Lee: GET /admin/pos/context, /admin/sales-alerts/deliveries, /admin/sales-alerts/rules, /admin/team (rutas detectadas
//      en el código; las de lectura pasan por useAdminQuery/adminCache)
// Usa: DataTable.jsx, adminApi.js, adminF8.js, adminTeam.js, icons.jsx, posApi.js, ui/index.js, components/Feedback.jsx,
//      i18n/LanguageContext.jsx
// Estilos: admin-f8.css
// Lo usan: AdminDashboard.jsx
import { useEffect, useState } from "react";
import { useLang } from "../i18n/LanguageContext.jsx";
import { useFeedback } from "../components/Feedback.jsx";
import { useToastRetry } from "./ui/toastRetry.jsx";
import Icon from "./icons.jsx";
import { adminFetch } from "./adminApi.js";
import { fetchTeam } from "./adminTeam.js";
import { posContext } from "./posApi.js";
import DataTable from "./DataTable.jsx";
import { Badge, Drawer, ErrorState, FormRow, PageHeader, Section } from "./ui/index.js";
import { SEVERITY_TONE, alertSeverity, sortRules } from "./adminF8.js";
import "./admin-f8.css";

const EVENTS = ["sale.created", "discount.applied", "discount.requested", "sale.below_min", "sale.voided", "sale.void_requested", "cash.diff", "store.idle", "digest"];
// Events that expect an answer: the server keeps them immediate whatever the author picks.
const IMMEDIATE_ONLY = ["discount.requested", "sale.void_requested"];
const MODES = ["immediate", "every_n_hours", "daily", "weekly"];
const EMPTY = { name: "", event: "sale.created", recipients: "", establishment_ids: [], conditions: {}, mode: "immediate", schedule: {}, locale: "es", is_active: true };
const errKey = (e) => (e?.reason ? `adm.err.pos.${e.reason}` : "adm.err.pos.generic");

function RuleForm({ initial, stores, canSchedule, suggestions, onSave, onCancel }) {
  const { t } = useLang();
  const [f, setF] = useState(() => ({ ...EMPTY, ...initial, recipients: (initial?.recipients || []).join(", "), establishment_ids: initial?.establishment_ids || [], conditions: initial?.conditions || {}, schedule: initial?.schedule || {} }));
  const set = (k, v) => setF((x) => ({ ...x, [k]: v }));
  const cond = (k, v) => setF((x) => ({ ...x, conditions: { ...x.conditions, [k]: v } }));
  const sch = (k, v) => setF((x) => ({ ...x, schedule: { ...x.schedule, [k]: v } }));
  const addRecipient = (email) => setF((x) => ({ ...x, recipients: x.recipients.split(/[,;\s]+/).filter(Boolean).includes(email) ? x.recipients : [x.recipients, email].filter(Boolean).join(", ") }));
  const submit = (e) => {
    e.preventDefault();
    onSave({ ...f, recipients: f.recipients.split(/[,;\s]+/).filter(Boolean) });
  };
  return (
    <form id="f8-alert-form" className="alr-form f8-form" onSubmit={submit}>
      <div className="ux-form-grid">
        <FormRow label={t("adm.alerts.name")} required>
          <input className="ux-input" required value={f.name} onChange={(e) => set("name", e.target.value)} />
        </FormRow>
        <FormRow label={t("adm.alerts.event")} hint={t(`adm.f8.alerts.sev.${alertSeverity(f.event)}`)}>
          <select className="ux-input" value={f.event} onChange={(e) => set("event", e.target.value)}>
            {EVENTS.map((ev) => <option key={ev} value={ev}>{t(`adm.alerts.ev.${ev}`)}</option>)}
          </select>
        </FormRow>
        {f.event === "sale.created" && <FormRow label={t("adm.alerts.minTotal")}><input className="ux-input" type="number" min="0" step="1" value={f.conditions.min_total ?? ""} onChange={(e) => cond("min_total", e.target.value)} /></FormRow>}
        {f.event === "discount.applied" && <FormRow label={t("adm.alerts.minPct")}><input className="ux-input" type="number" min="0" max="100" step="1" value={f.conditions.min_discount_pct ?? ""} onChange={(e) => cond("min_discount_pct", e.target.value)} /></FormRow>}
        {f.event === "store.idle" && <FormRow label={t("adm.alerts.idleAfter")}><input className="ux-input" type="time" value={f.conditions.idle_after ?? "14:00"} onChange={(e) => cond("idle_after", e.target.value)} /></FormRow>}
        <FormRow label={t("adm.alerts.locale")}>
          <select className="ux-input" value={f.locale} onChange={(e) => set("locale", e.target.value)}><option value="es">Español</option><option value="en">English</option></select>
        </FormRow>
      </div>
      <FormRow label={t("adm.alerts.recipients")} hint={t("adm.f8.alerts.h.recipients")} required>
        <textarea className="ux-input" rows={2} required value={f.recipients} onChange={(e) => set("recipients", e.target.value)} placeholder="dueno@ejemplo.com, encargado@ejemplo.com" />
      </FormRow>
      {suggestions.length > 0 && (
        <div className="alr-suggest">
          <small className="muted">{t("adm.alerts.suggest")}</small>
          {suggestions.map((s) => <button type="button" key={s.email} className="ux-btn" onClick={() => addRecipient(s.email)}>{s.label}</button>)}
        </div>
      )}
      <fieldset className="alr-stores">
        <legend>{t("adm.alerts.stores")}</legend>
        {stores.map((s) => (
          <label key={s.id}><input type="checkbox" checked={f.establishment_ids.includes(s.id)} onChange={() => set("establishment_ids", f.establishment_ids.includes(s.id) ? f.establishment_ids.filter((x) => x !== s.id) : [...f.establishment_ids, s.id])} /> {s.code}</label>
        ))}
        <small className="muted">{t("adm.alerts.storesHint")}</small>
        {["sale.created", "digest"].includes(f.event) && (
          <label><input type="checkbox" checked={Boolean(f.conditions.include_web)} onChange={(e) => cond("include_web", e.target.checked)} /> {t("adm.alerts.includeWeb")}</label>
        )}
      </fieldset>
      {canSchedule && !IMMEDIATE_ONLY.includes(f.event) && (
        <div className="ux-form-grid">
          <FormRow label={t("adm.alerts.mode")}>
            <select className="ux-input" value={f.mode} onChange={(e) => set("mode", e.target.value)}>
              {MODES.filter((m) => !(["digest", "store.idle"].includes(f.event) && m === "immediate")).map((m) => <option key={m} value={m}>{t(`adm.alerts.mode.${m}`)}</option>)}
            </select>
          </FormRow>
          {f.mode === "every_n_hours" && <FormRow label={t("adm.alerts.hours")}><input className="ux-input" type="number" min="1" max="12" value={f.schedule.hours ?? 3} onChange={(e) => sch("hours", Number(e.target.value))} /></FormRow>}
          {(f.mode === "daily" || f.mode === "weekly") && <FormRow label={t("adm.alerts.at")}><input className="ux-input" type="time" value={f.schedule.at ?? "20:00"} onChange={(e) => sch("at", e.target.value)} /></FormRow>}
          {f.mode === "weekly" && (
            <FormRow label={t("adm.alerts.weekday")}>
              <select className="ux-input" value={f.schedule.weekday ?? 1} onChange={(e) => sch("weekday", Number(e.target.value))}>
                {[1, 2, 3, 4, 5, 6, 0].map((d) => <option key={d} value={d}>{t(`adm.dow.${d}`)}</option>)}
              </select>
            </FormRow>
          )}
        </div>
      )}
      {!canSchedule && <small className="muted">{t("adm.alerts.noSchedule")}</small>}
      <label className="f8-check"><input type="checkbox" checked={f.is_active} onChange={(e) => set("is_active", e.target.checked)} /> {t("adm.alerts.active")}</label>
      <div className="f8-foot">
        <button className="ux-btn primary"><Icon name="save" size={14} /> {t("adm.alerts.save")}</button>
        <button type="button" className="ux-btn" onClick={onCancel}>{t("adm.alerts.cancel")}</button>
      </div>
    </form>
  );
}

/**
 * Pantalla de pestaña `alerts` (Alertas). Props: me. El contexto, los datos y las reglas están en la cabecera
 * de este archivo.
 */
export default function AlertRules({ me = null }) {
  const { t, lang } = useLang();
  const { toast } = useFeedback();
  const failToast = useToastRetry();
  const [rules, setRules] = useState([]);
  const [canSchedule, setCanSchedule] = useState(false);
  const [stores, setStores] = useState([]);
  const [suggestions, setSuggestions] = useState([]);
  const [editing, setEditing] = useState(null); // "new" | rule id
  const [deliveries, setDeliveries] = useState([]);
  const [state, setState] = useState("loading");

  // `quiet`: releer SIN tapar la lista con el esqueleto (F11: tras guardar, las filas se quedan donde están).
  const load = (quiet = false) => {
    if (!quiet) setState("loading");
    Promise.all([adminFetch("/admin/sales-alerts/rules"), adminFetch("/admin/sales-alerts/deliveries")])
      .then(([r, d]) => { setRules(r.rules || []); setCanSchedule(Boolean(r.can_schedule)); setDeliveries(d.deliveries || []); setState("ok"); })
      .catch(() => setState("error"));
  };
  useEffect(() => {
    load();
    posContext().then((c) => setStores(c.stores || [])).catch(() => {});
    // Sugerencias: el email de avisos de cada persona del equipo (o su login); se guarda la dirección, no la persona.
    // Solo para quien administra: /admin/team responde 403 a un supervisor (y la pantalla no debe pedir lo que no puede leer).
    if (me && me.is_admin === false) setSuggestions([]);
    else fetchTeam()
      .then((r) => setSuggestions((r.team || []).map((m) => ({ email: m.email, label: m.seller_code || [m.first_name, m.last_name].filter(Boolean).join(" ") || m.email }))))
      .catch(() => setSuggestions([]));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const save = async (rule) => {
    try {
      await adminFetch(editing === "new" ? "/admin/sales-alerts/rules" : `/admin/sales-alerts/rules/${encodeURIComponent(editing)}`, { method: "POST", body: rule });
      toast({ tone: "success", title: t("adm.alerts.saved") });
      setEditing(null);
      load(true);
    } catch (e) { failToast(t(errKey(e)), () => save(rule)); } // F11b: el aviso de error trae «Reintentar» (la misma escritura)
  };
  const ruleName = (id) => rules.find((r) => r.id === id)?.name || "…";
  const freq = (r) => r.mode === "immediate" ? t("adm.alerts.mode.immediate")
    : r.mode === "every_n_hours" ? t("adm.alerts.everyN", { n: r.schedule?.hours ?? 1 })
    : r.mode === "daily" ? t("adm.alerts.dailyAt", { at: r.schedule?.at ?? "20:00" })
    : t("adm.alerts.weeklyAt", { day: t(`adm.dow.${r.schedule?.weekday ?? 1}`), at: r.schedule?.at ?? "20:00" });

  const editingRule = editing && editing !== "new" ? rules.find((r) => r.id === editing) : null;
  const sorted = sortRules(rules);
  const sevBadge = (ev) => { const sv = alertSeverity(ev); return <Badge tone={SEVERITY_TONE[sv]} icon={sv === "high" ? "alert" : sv === "medium" ? "bell" : "info"}>{t(`adm.f8.alerts.sevName.${sv}`)}</Badge>; };

  const ruleCols = [
    { key: "name", header: t("adm.alerts.name"), level: 1, essential: true, get: (r) => r.name,
      render: (r) => <span><b>{r.name}</b>{r.establishment_ids?.length ? <small className="muted"> · {r.establishment_ids.map((id) => stores.find((s) => s.id === id)?.code || "…").join(", ")}</small> : null}</span> },
    { key: "sev", header: t("adm.f8.alerts.severity"), level: 2, essential: true, get: (r) => ({ high: 0, medium: 1, low: 2 }[alertSeverity(r.event)]), render: (r) => sevBadge(r.event) },
    { key: "event", header: t("adm.alerts.event"), level: 3, get: (r) => t(`adm.alerts.ev.${r.event}`) },
    { key: "recipients", header: t("adm.alerts.recipients"), level: 3, get: (r) => r.recipients.join(", "), render: (r) => <small>{r.recipients.join(", ")}</small> },
    { key: "mode", header: t("adm.alerts.mode"), level: 3, get: (r) => freq(r) },
    { key: "state", header: t("adm.f8.alerts.state"), level: 3, get: (r) => (r.is_active ? 1 : 0), render: (r) => (r.is_active ? <Badge tone="ok" icon="check">{t("adm.f8.alerts.on")}</Badge> : <Badge tone="neutral">{t("adm.f8.alerts.off")}</Badge>) },
    { key: "edit", header: "", type: "action", always: true, level: 0, export: false,
      render: (r) => <button type="button" className="ux-btn" onClick={() => setEditing(r.id)}><Icon name="edit" size={14} /> {t("adm.alerts.edit")}</button> },
  ];
  const histCols = [
    { key: "when", header: t("adm.audit.when"), level: 1, get: (d) => d.sent_at || d.created_at, type: "datetime" },
    { key: "rule", header: t("adm.alerts.name"), level: 2, get: (d) => ruleName(d.rule_id), render: (d) => <span>{ruleName(d.rule_id)} <small className="muted">· {t(`adm.alerts.ev.${d.event}`)}{d.payload?.number ? ` ${d.payload.number}` : ""}</small></span> },
    { key: "to", header: t("adm.alerts.to"), level: 3, get: (d) => d.recipient_email },
    { key: "status", header: t("adm.pos.sales.status"), level: 3, get: (d) => d.status,
      render: (d) => <Badge tone={d.status === "sent" ? "ok" : d.status === "failed" ? "bad" : "neutral"} title={d.error || undefined}>{t(`adm.alerts.st.${d.status}`)}</Badge> },
  ];

  return (
    <div className="adm-section pos f8-page">
      <PageHeader
        title={t("adm.tab.alerts")}
        subtitle={t("adm.alerts.sub")}
        actions={<button type="button" className="ux-btn primary" onClick={() => setEditing("new")}><Icon name="plus" size={14} /> {t("adm.alerts.new")}</button>}
      />
      {state === "error" && <ErrorState error={t("adm.err.pos.generic")} onRetry={() => load()} />}

      <Section title={t("adm.f8.alerts.rulesTitle", { n: rules.length })} subtitle={t("adm.f8.alerts.rulesSub")} icon="bell" flush>
        <DataTable id="alert-rules" cols={ruleCols} rows={sorted} rowKey="id" cards loading={state === "loading"} skeleton
          onRowClick={(r) => setEditing(r.id)} rowTitle={t("adm.alerts.edit")}
          rowClass={(r) => (r.is_active ? "" : "muted")} emptyText={t("adm.alerts.empty")} />
      </Section>

      <Section title={t("adm.alerts.history")} icon="history" flush>
        <DataTable id="alert-deliveries" cols={histCols} rows={deliveries} rowKey="id" cards pageSize={10} emptyText={t("adm.alerts.noHistory")} defaultSort={{ key: "when", dir: "desc" }} />
      </Section>

      <Drawer
        open={editing != null && (editing === "new" || Boolean(editingRule))}
        onClose={() => setEditing(null)}
        title={editing === "new" ? t("adm.alerts.new") : editingRule?.name}
        subtitle={t("adm.alerts.sub")}
        width={540}
      >
        {(editing === "new" || editingRule) && (
          <RuleForm key={editing} initial={editingRule || undefined} stores={stores} canSchedule={canSchedule} suggestions={suggestions} onSave={save} onCancel={() => setEditing(null)} />
        )}
      </Drawer>
    </div>
  );
}
