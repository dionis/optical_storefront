// Dónde se usa: pestaña «Solicitudes sin conexión» de /admin (dueño, superadmin,
// supervisor y encargado; el servidor rechaza con 403 al resto). Lo que los
// clientes dejaron cuando la tienda no tenía conexión con el servidor (T14).
// NO están cobradas: se llama al cliente y la venta se registra por el flujo
// normal. Aquí solo se lee y se cambia el estado (nueva → contactada →
// convertida / descartada, con vuelta atrás); nunca se borra.
// F6 (6-dic-2026): migrada al sistema de diseño — PageHeader, DataTable con
// tarjeta móvil (cliente · total · fecha/teléfono/estado), esqueleto y ErrorState
// con «Reintentar», y el detalle + los cambios de estado en un Drawer. La API
// (offlineRequestsApi.js: listar, leer, cambiar estado) NO cambió. Los datos de
// clientes viven solo en memoria (adminCache.js MEMORY_ONLY: `offline-requests`).
// ── Mapa del módulo (FD · 6-dic-2026) ──
// Pantalla: pestaña `offreq` (Solicitudes sin conexión) · grupo Comercial · dueño, superadmin, supervisor y encargado
// Lee: GET /admin/offline-requests, /admin/offline-requests/:id (rutas detectadas en el código; las de lectura pasan por
//      useAdminQuery/adminCache)
// Escribe: POST /admin/offline-requests/:id/status (toda escritura invalida la caché por prefijo)
// Usa: DataTable.jsx, adminAuth.js, adminOrders.js, offlineRequestsApi.js, ui/index.js, components/Feedback.jsx,
//      i18n/LanguageContext.jsx
// Estilos: offline-requests.css
// Lo usan: AdminDashboard.jsx
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useLang } from "../i18n/LanguageContext.jsx";
import { useFeedback } from "../components/Feedback.jsx";
import { isDemoLogin } from "./adminAuth.js";
import { money } from "./adminOrders.js";
import DataTable from "./DataTable.jsx";
import { Drawer, ErrorState, PageHeader, Section } from "./ui/index.js";
import { OFFREQ_STATUSES, OFFREQ_PAGE, listOfflineRequests, fetchOfflineRequest, setOfflineRequestStatus } from "./offlineRequestsApi.js";
import "./offline-requests.css";

/** Acciones por estado: la primera es el paso natural; `undo` vuelve atrás. */
const ACTIONS = {
  new: [{ to: "contacted", primary: true }, { to: "discarded" }],
  contacted: [{ to: "converted", primary: true }, { to: "discarded" }, { to: "new", undo: true }],
  converted: [{ to: "contacted", undo: true }],
  discarded: [{ to: "new", undo: true }],
};

/** Hora de Texas (el negocio está en Houston), nunca la del navegador de quien mira. */
const fmtWhen = (v, lang) => {
  if (!v) return "—";
  const d = new Date(v);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleString(lang === "en" ? "en-US" : "es-US", { timeZone: "America/Chicago", dateStyle: "short", timeStyle: "short" });
};

/** Texto legible de un artículo: «DC406 · Black · Progresivo · 1.67 × 2». */
const itemLine = (it) => [it.title || it.slug, it.color, it.lens_summary, it.qty > 1 ? `× ${it.qty}` : null].filter(Boolean).join(" · ");

function Items({ items, lang, t }) {
  if (!items || !items.length) return <span className="muted">—</span>;
  return (
    <ul className="orq-items">
      {items.map((it, i) => (
        <li key={i}>
          <span>{itemLine(it)}</span>
          <small className="muted">
            {it.shown_price != null ? `${money(it.shown_price, "usd", lang)} · ${t("adm.offreq.seen")}` : t("adm.offreq.noPrice")}
          </small>
        </li>
      ))}
    </ul>
  );
}

/** Detalle: nota y, SOLO si el servidor la devolvió, la selección de lentes / receta en un bloque plegado. */
function Detail({ id, t, lang }) {
  const [st, setSt] = useState({ state: "loading", row: null });
  useEffect(() => {
    let on = true;
    fetchOfflineRequest(id)
      .then((r) => on && setSt({ state: "ok", row: r.request }))
      .catch(() => on && setSt({ state: "error", row: null }));
    return () => { on = false; };
  }, [id]);
  if (st.state === "loading") return <div className="adm-src-note loading">{t("adm.offreq.loading")}</div>;
  if (st.state === "error") return <div className="adm-demo-banner" role="alert">{t("adm.offreq.detailFailed")}</div>;
  const r = st.row;
  const rx = (r.items || []).filter((it) => it.lens_selection);
  return (
    <div className="orq-detail">
      <dl className="orq-dl">
        <dt>{t("adm.offreq.note")}</dt><dd>{r.note ? r.note : <span className="muted">{t("adm.offreq.noNote")}</span>}</dd>
        {r.email && <><dt>{t("adm.offreq.email")}</dt><dd><a href={`mailto:${r.email}`}>{r.email}</a></dd></>}
        <dt>{t("adm.offreq.received")}</dt><dd>{fmtWhen(r.created_at, lang)} <small className="muted">({t("adm.offreq.tz")})</small></dd>
        {r.handled_at && <><dt>{t("adm.offreq.handled")}</dt><dd>{fmtWhen(r.handled_at, lang)}</dd></>}
      </dl>
      {rx.length > 0 && (
        <details className="orq-rx">
          <summary>{t("adm.offreq.rx.title")}</summary>
          <p className="muted">{t("adm.offreq.rx.hint")}</p>
          {rx.map((it, i) => (
            <div key={i}>
              <b>{it.title || it.slug}</b>
              <pre>{JSON.stringify(it.lens_selection, null, 2)}</pre>
            </div>
          ))}
        </details>
      )}
    </div>
  );
}

/**
 * Pantalla de pestaña `offreq` (Solicitudes sin conexión). Sin props. El contexto, los datos y las reglas
 * están en la cabecera de este archivo.
 */
export default function OfflineRequests() {
  const { t, lang } = useLang();
  const { toast } = useFeedback();
  const demo = isDemoLogin();
  const [status, setStatus] = useState("");
  const [offset, setOffset] = useState(0);
  const [data, setData] = useState({ requests: [], count: 0, counts: {} });
  const [state, setState] = useState(demo ? "demo" : "loading"); // loading | ok | error | forbidden | unavailable | demo
  const [open, setOpen] = useState(null);
  const [busy, setBusy] = useState("");
  const seq = useRef(0);

  const load = useCallback(() => {
    if (demo) return;
    const mine = ++seq.current; // solo la última petición pinta
    setState("loading");
    listOfflineRequests({ status, limit: OFFREQ_PAGE, offset })
      .then((r) => {
        if (mine !== seq.current) return;
        // Se pidió una página que ya no existe (p. ej. tras cambiar de estado): vuelve a la anterior.
        if (!(r.requests || []).length && offset > 0 && r.count > 0) { setOffset(Math.max(0, offset - OFFREQ_PAGE)); return; }
        setData({ requests: r.requests || [], count: Number(r.count) || 0, counts: r.counts || {} });
        setState("ok");
      })
      .catch((e) => {
        if (mine !== seq.current) return;
        setState(e.status === 403 ? "forbidden" : e.status === 404 ? "unavailable" : "error");
      });
  }, [status, offset, demo]);
  useEffect(load, [load]);

  const change = async (row, to) => {
    setBusy(row.id);
    try {
      await setOfflineRequestStatus(row.id, to);
      toast({ tone: "success", title: t("adm.offreq.changed", { status: t(`adm.offreq.status.${to}`) }) });
      setOpen(null);
      load();
    } catch (e) {
      toast({ tone: "error", title: t(e.message === "adm.offreq.loadFailed" ? "adm.offreq.changeFailed" : e.message) });
    } finally { setBusy(""); }
  };

  const counts = data.counts || {};
  const all = OFFREQ_STATUSES.reduce((s, k) => s + (Number(counts[k]) || 0), 0);
  const pick = (s) => { setStatus(s); setOffset(0); setOpen(null); };
  const from = data.count ? offset + 1 : 0;
  const to = Math.min(offset + OFFREQ_PAGE, data.count);
  const openRow = open ? data.requests.find((r) => r.id === open) || null : null;

  const cols = useMemo(() => [
    { key: "date", header: `${t("adm.offreq.col.date")} (${t("adm.offreq.tz")})`, level: 3, get: (r) => r.client_created_at || r.created_at, render: (r) => fmtWhen(r.client_created_at || r.created_at, lang) },
    { key: "name", header: t("adm.offreq.col.name"), level: 1, get: (r) => r.name, render: (r) => <b>{r.name}</b> },
    { key: "phone", header: t("adm.offreq.col.phone"), level: 3, get: (r) => r.phone || "", render: (r) => (r.phone ? <a href={`tel:${r.phone}`} onClick={(e) => e.stopPropagation()}>{r.phone}</a> : "—") },
    { key: "items", header: t("adm.offreq.col.items"), level: 0, sortable: false, get: (r) => (r.items || []).map(itemLine).join(" | "), render: (r) => <Items items={r.items} lang={lang} t={t} /> },
    { key: "shown_total", header: t("adm.offreq.col.total"), level: 2, type: "money", get: (r) => (r.shown_total == null ? null : Number(r.shown_total)), render: (r) => (r.shown_total != null ? <>{money(r.shown_total, "usd", lang)}<br /><small className="muted">{t("adm.offreq.seen")}</small></> : "—") },
    { key: "status", header: t("adm.offreq.col.status"), level: 3, get: (r) => t(`adm.offreq.status.${r.status}`), render: (r) => <span className={`orq-st ${r.status}`}>{t(`adm.offreq.status.${r.status}`)}</span> },
  ], [t, lang]);

  const blocked = state === "demo" || state === "forbidden" || state === "unavailable";
  return (
    <div className="adm-section orq">
      <PageHeader title={t("adm.tab.offreq")} icon="phone" subtitle={t("adm.offreq.help")} />

      <div className="orq-tabs" role="tablist" aria-label={t("adm.offreq.filter")}>
        {[["", all], ...OFFREQ_STATUSES.map((s) => [s, Number(counts[s]) || 0])].map(([s, n]) => (
          <button key={s || "all"} type="button" role="tab" aria-selected={status === s} className={`orq-tab ${status === s ? "on" : ""}`} onClick={() => pick(s)}>
            {t(s ? `adm.offreq.status.${s}` : "adm.offreq.status.all")}
            <em className={`orq-n ${s === "new" && n ? "hot" : ""}`}>{state === "demo" ? 0 : (state === "loading" || state === "error") && !data.requests.length && !data.count ? (state === "error" ? "—" : "…") : n}</em>
          </button>
        ))}
      </div>

      {state === "demo" && <div className="adm-demo-banner">{t("adm.offreq.demo")}</div>}
      {state === "forbidden" && <div className="adm-demo-banner" role="alert">{t("adm.offreq.forbidden")}</div>}
      {state === "unavailable" && <div className="adm-demo-banner" role="alert">{t("adm.offreq.notAvailable")}</div>}
      {state === "error" && <ErrorState error={new Error(t("adm.offreq.loadFailed"))} onRetry={load} stale={data.requests.length > 0} compact={data.requests.length > 0} />}

      {!blocked && (
        <Section title={t("adm.tab.offreq")} icon="phone" level={3} flush>
          <DataTable
            id="offreq" cols={cols} rows={data.requests} rowKey="id" cards dense skeleton
            loading={state === "loading"} refreshing={state === "loading" && data.requests.length > 0}
            emptyText={t(status ? "adm.offreq.emptyFilter" : "adm.offreq.empty")} emptyIcon="phone"
            onRowClick={(r) => setOpen(r.id)} rowTitle={t("adm.offreq.details")} activeKey={open}
          />
          {data.requests.length > 0 && (
            <div className="orq-pager">
              <small className="muted">{t("adm.offreq.shown", { from, to, total: data.count })}</small>
              <span>
                <button type="button" className="ux-btn" disabled={offset === 0 || state === "loading"} onClick={() => { setOffset(Math.max(0, offset - OFFREQ_PAGE)); setOpen(null); }}>{t("adm.offreq.prev")}</button>
                <button type="button" className="ux-btn" disabled={offset + OFFREQ_PAGE >= data.count || state === "loading"} onClick={() => { setOffset(offset + OFFREQ_PAGE); setOpen(null); }}>{t("adm.offreq.next")}</button>
              </span>
            </div>
          )}
        </Section>
      )}

      <Drawer open={Boolean(openRow)} onClose={() => setOpen(null)} width={560}
        title={openRow ? openRow.name : ""} subtitle={openRow ? <>{fmtWhen(openRow.client_created_at || openRow.created_at, lang)} · <span className={`orq-st ${openRow.status}`}>{t(`adm.offreq.status.${openRow.status}`)}</span></> : undefined}
        footer={openRow ? (ACTIONS[openRow.status] || []).map((a) => (
          <button key={a.to} type="button" className={`ux-btn ${a.primary ? "primary" : ""} ${a.to === "discarded" ? "danger" : ""}`} disabled={busy === openRow.id} onClick={() => change(openRow, a.to)}>
            {t(a.undo ? "adm.offreq.undo" : `adm.offreq.act.${a.to}`, { status: t(`adm.offreq.status.${a.to}`) })}
          </button>
        )) : null}>
        {openRow && (
          <>
            <dl className="orq-dl">
              <dt>{t("adm.offreq.col.phone")}</dt><dd>{openRow.phone ? <a href={`tel:${openRow.phone}`}>{openRow.phone}</a> : "—"}</dd>
              <dt>{t("adm.offreq.col.total")}</dt><dd>{openRow.shown_total != null ? <>{money(openRow.shown_total, "usd", lang)} <small className="muted">{t("adm.offreq.seen")}</small></> : "—"}</dd>
            </dl>
            <Items items={openRow.items} lang={lang} t={t} />
            <Detail id={openRow.id} t={t} lang={lang} />
          </>
        )}
      </Drawer>
    </div>
  );
}
