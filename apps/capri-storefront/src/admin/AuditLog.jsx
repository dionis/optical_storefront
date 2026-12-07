// Dónde se usa: pestaña «Auditoría» de /admin (dueño y superadmin): quién cambió
// precios, roles, privilegios, descuentos, anulaciones… (HU-72). Solo lectura.
// La tienda y el período los fija la barra de filtros global del panel
// (StoreFilter → ?store=; el período se aplica aquí sobre `created_at`, la
// ruta no filtra por fecha).
//
// F8 (6-dic-2026): es la vista «Cambios» de la Bitácora (Logbook.jsx). Una sola <DataTable> (tarjetas en el teléfono) con buscador de texto,
// filtros por persona, por tipo de cambio y por fecha (desde/hasta, además del período global) y, al abrir una fila, un <Drawer> con el
// antes/después campo por campo (lo que cambió, resaltado). Mismas lecturas que antes: GET /admin/team, GET /admin/stores y
// GET /admin/audit?action=&store=; el resto del filtrado es en pantalla. No escribe nada. docs-panel/ADMINISTRACION.md.
// ── Mapa del módulo (FD · 6-dic-2026) ──
// Pantalla: sub-pestaña «Cambios» de `logbook` (Bitácora) · dueño y superadmin
// Lee: GET /admin/audit, /admin/establishments, /admin/team (rutas detectadas en el código; las de lectura pasan por
//      useAdminQuery/adminCache)
// Usa: DataTable.jsx, StoreFilter.jsx, adminApi.js, adminAuth.js, adminF8.js, adminStores.js, adminTeam.js,
//      periodStore.js, ui/index.js y 1 más
// Estilos: admin-f8.css, screens.css
// Lo usan: Logbook.jsx
import { useEffect, useMemo, useState } from "react";
import { useLang } from "../i18n/LanguageContext.jsx";
import { adminFetch } from "./adminApi.js";
import { fetchTeam } from "./adminTeam.js";
import { fetchStores } from "./adminStores.js";
import { isDemoLogin } from "./adminAuth.js";
import DataTable from "./DataTable.jsx";
import { Badge, Drawer, ErrorState, FormRow, PageHeader } from "./ui/index.js";
import { diffRows, eventHaystack, humanizeCode, showValue, tOr } from "./adminF8.js";
import { useStoreFilter } from "./StoreFilter.jsx";
import { boundsOf, usePeriodFilter } from "./periodStore.js";
import "./screens.css";
import "./admin-f8.css";

const fmtWhen = (v, lang) =>
  new Date(v).toLocaleString(lang === "en" ? "en-US" : "es-ES", { dateStyle: "short", timeStyle: "short" });

/**
 * Pantalla de sub-pestaña «Cambios» de `logbook` (Bitácora). Props: me, embedded. El contexto, los datos y las
 * reglas están en la cabecera de este archivo.
 */
export default function AuditLog({ me, embedded = false }) {
  const { t, lang } = useLang();
  const demo = isDemoLogin();
  const [events, setEvents] = useState([]);
  const [actions, setActions] = useState([]);
  const [action, setAction] = useState("");
  const [state, setState] = useState(demo ? "demo" : "loading");
  const [people, setPeople] = useState({});
  const [stores, setStores] = useState({});
  const [q, setQ] = useState("");
  const [user, setUser] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [open, setOpen] = useState(null);
  const { storeId, isAll, isWeb } = useStoreFilter(me);
  // La tienda online no genera eventos de tienda: con ella elegida se enseñan todos.
  const storeParam = isAll || isWeb ? "" : storeId;
  const { range } = usePeriodFilter();

  useEffect(() => {
    if (demo) return;
    fetchTeam().then((r) => setPeople(Object.fromEntries((r.team || []).map((m) => [m.id, m])))).catch(() => {});
    fetchStores().then((r) => setStores(Object.fromEntries((r.establishments || []).map((s) => [s.id, s.code])))).catch(() => {});
  }, [demo]);

  const [tick, setTick] = useState(0);
  useEffect(() => {
    if (demo) return undefined;
    let on = true;
    setState("loading");
    const qs0 = new URLSearchParams();
    if (action) qs0.set("action", action);
    if (storeParam) qs0.set("store", storeParam);
    const qs = qs0.toString();
    adminFetch(`/admin/audit${qs ? `?${qs}` : ""}`)
      .then((r) => { if (on) { setEvents(r.events || []); setActions(r.actions || []); setState("ok"); } })
      .catch(() => on && setState("error"));
    return () => { on = false; };
  }, [action, storeParam, demo, tick]);

  const who = useMemo(() => (id) => {
    const m = people[id];
    if (!m) return id ? "…" : t("adm.audit.system");
    return m.seller_code || [m.first_name, m.last_name].filter(Boolean).join(" ") || m.email;
  }, [people, t]);
  const actionName = (a) => tOr(t, `adm.audit.action.${a}`, humanizeCode(a));
  const what = (e) => `${actionName(e.action)}${e.entity_id ? ` · ${people[e.entity_id]?.email || e.entity_id}` : ""}`;

  // Período global + fechas propias + persona + texto. El orden (más reciente primero) lo trae el servidor.
  const rows = useMemo(() => {
    const { from: f0, to: t0 } = boundsOf(range);
    const fromD = from ? new Date(`${from}T00:00:00`) : null;
    const toD = to ? new Date(`${to}T23:59:59`) : null;
    const needle = q.trim().toLowerCase();
    return events.filter((e) => {
      const at = new Date(e.created_at);
      if (at < f0 || at > t0) return false;
      if (fromD && at < fromD) return false;
      if (toD && at > toD) return false;
      if (user && e.actor_user_id !== user) return false;
      if (needle && !eventHaystack([who(e.actor_user_id), what(e), e.establishment_id ? stores[e.establishment_id] : "", showValue(e.before), showValue(e.after)]).includes(needle)) return false;
      return true;
    });
  }, [events, range, from, to, user, q, who, people, stores]); // eslint-disable-line react-hooks/exhaustive-deps

  const actors = useMemo(() => [...new Set(events.map((e) => e.actor_user_id).filter(Boolean))], [events]);

  const cols = [
    { key: "created_at", header: t("adm.audit.when"), level: 3, essential: true, type: "datetime", get: (e) => e.created_at },
    { key: "who", header: t("adm.audit.who"), level: 2, essential: true, get: (e) => who(e.actor_user_id) },
    { key: "what", header: t("adm.audit.what"), level: 1, essential: true, get: (e) => what(e),
      render: (e) => (<span><Badge tone="info">{actionName(e.action)}</Badge>{e.entity_id && <small className="muted"> {people[e.entity_id]?.email || e.entity_id}</small>}</span>) },
    { key: "store", header: t("adm.audit.store"), level: 3, get: (e) => (e.establishment_id ? stores[e.establishment_id] || "…" : "—") },
    { key: "change", header: t("adm.f8.log.change"), level: 3, sortable: false, get: (e) => diffRows(e.before, e.after).filter((r) => r.changed).map((r) => r.key).join(", ") || "—" },
    { key: "open", header: "", type: "action", always: true, level: 0, export: false,
      render: (e) => <button type="button" className="ux-btn" onClick={() => setOpen(e)}>{t("adm.f8.log.detail")}</button> },
  ];

  const detail = open ? diffRows(open.before, open.after) : [];
  const filtered = Boolean(q || user || from || to || action);

  return (
    <div className={embedded ? "f8-page" : "adm-section f8-page"}>
      {!embedded && <PageHeader title={t("adm.tab.audit")} subtitle={t("adm.audit.sub")} />}
      {embedded && <p className="adm-sub">{t("adm.audit.sub")}</p>}
      {demo && <div className="adm-demo-banner">{t("adm.team.demoNote")}</div>}
      {state === "error" && <ErrorState error={t("adm.err.audit.loadFailed")} onRetry={() => setTick((n) => n + 1)} />}

      <div className="f8-filters">
        <FormRow label={t("adm.f8.log.search")}>
          <input className="ux-input" type="search" value={q} placeholder={t("adm.f8.log.searchPh")} onChange={(e) => setQ(e.target.value)} />
        </FormRow>
        <FormRow label={t("adm.audit.who")}>
          <select className="ux-input" value={user} onChange={(e) => setUser(e.target.value)}>
            <option value="">{t("adm.f8.log.allPeople")}</option>
            {actors.map((id) => <option key={id} value={id}>{who(id)}</option>)}
          </select>
        </FormRow>
        <FormRow label={t("adm.f8.log.type")}>
          <select className="ux-input" value={action} onChange={(e) => setAction(e.target.value)}>
            <option value="">{t("adm.audit.all")}</option>
            {actions.map((a) => <option key={a} value={a}>{actionName(a)}</option>)}
          </select>
        </FormRow>
        <FormRow label={t("adm.f8.log.from")}><input className="ux-input" type="date" value={from} max={to || undefined} onChange={(e) => setFrom(e.target.value)} /></FormRow>
        <FormRow label={t("adm.f8.log.to")}><input className="ux-input" type="date" value={to} min={from || undefined} onChange={(e) => setTo(e.target.value)} /></FormRow>
        {filtered && (
          <div className="f8-filters-clear">
            <button type="button" className="ux-btn" onClick={() => { setQ(""); setUser(""); setAction(""); setFrom(""); setTo(""); }}>{t("adm.f8.log.clear")}</button>
          </div>
        )}
      </div>

      <DataTable
        id="logbook-changes"
        cols={cols}
        rows={rows}
        rowKey="id"
        cards
        pageSize={15} pageSizes={[15, 25, 50]} dense
        loading={state === "loading"}
        skeleton
        onRowClick={(e) => setOpen(e)}
        rowTitle={t("adm.f8.log.detail")}
        emptyText={t("adm.audit.empty")}
        emptyIcon="history"
        defaultSort={{ key: "created_at", dir: "desc" }}
      />

      <Drawer
        open={Boolean(open)}
        onClose={() => setOpen(null)}
        title={open ? actionName(open.action) : ""}
        subtitle={open ? `${fmtWhen(open.created_at, lang)} · ${who(open.actor_user_id)}${open.establishment_id ? ` · ${stores[open.establishment_id] || "…"}` : ""}` : undefined}
        width={560}
        footer={<button type="button" className="ux-btn primary" onClick={() => setOpen(null)}>{t("adm.f8.close")}</button>}
      >
        {open && (
          <div className="f8-form">
            {open.entity_id && <p className="f8-help"><b>{t("adm.audit.what")}:</b> {people[open.entity_id]?.email || open.entity_id}</p>}
            {detail.length === 0 ? <p className="adm-sub">{t("adm.f8.log.noDetail")}</p> : (
              <table className="adm-table f8-diff">
                <thead><tr><th>{t("adm.f8.log.field")}</th><th>{t("adm.audit.before")}</th><th>{t("adm.audit.after")}</th></tr></thead>
                <tbody>
                  {detail.map((r) => (
                    <tr key={r.key} className={r.changed ? "chg" : ""}>
                      <th scope="row">{r.key}{r.changed ? <Badge tone="warn">{t("adm.f8.log.changed")}</Badge> : null}</th>
                      <td><code className="adm-audit-val">{showValue(r.before)}</code></td>
                      <td><code className="adm-audit-val">{showValue(r.after)}</code></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        )}
      </Drawer>
    </div>
  );
}
