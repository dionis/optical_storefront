// Banco de pruebas del SISTEMA DE DISEÑO del panel (F2): todos los componentes de
// src/admin/ui/ en una sola página, con una API simulada (fetch interceptado, sin
// servidores reales). Sirve para mirar cada componente en claro/oscuro, es/en y
// 390/1440 px, y para las capturas de docs-panel/UI.md.
//   /harness/ui.html?lang=es|en&mode=light|dark[&fail=1][&open=drawer|modal]
//     lang   idioma del panel (por defecto es)
//     mode   modo claro u oscuro (por defecto light)
//     fail   la consulta en vivo de la sección 4 falla (para ver ErrorState/stale)
//     open   abre el Drawer o el Modal al cargar (para capturarlos)
// Cómo correrlo: `npx vite` en apps/capri-storefront y abrir /harness/ui.html, o
// `node harness/panel-mock/shots.mjs`-style con Playwright (ver docs-panel/UI.md).
import "/src/i18n/adminDict.js";
import React, { useMemo, useState } from "react";
import { createRoot } from "react-dom/client";
import { LanguageProvider, useLang } from "/src/i18n/LanguageContext.jsx";
import "/src/admin/admin.css";
import "/src/admin/admin-theme.css";
import "/src/admin/polish.css";
import "/src/admin/responsive.css";
import DataTable from "/src/admin/DataTable.jsx";
import {
  Money, Pct, Delta, PageHeader, Section, KpiCard, KpiRow, Badge, Chip, EmptyState, Skeleton, ErrorState, Tabs, TabPanel, useTabState,
  FormRow, Drawer, Modal, ExportMenu, FilterBar, useAdminQuery, fmtMoney, fmtPct, todayYmd, daysAgoYmd,
} from "/src/admin/ui/index.js";

const Q = new URLSearchParams(location.search);
const MODE = Q.get("mode") === "dark" ? "dark" : "light";
const LANG = Q.get("lang") === "en" ? "en" : "es";
const FAIL = Q.get("fail") === "1";
try { localStorage.setItem("oer_lang", LANG); } catch {}
try { localStorage.setItem("adm_color_mode", MODE); } catch {}
try { localStorage.removeItem("adm_active_store"); } catch {}
try { sessionStorage.setItem("oer_admin_session", JSON.stringify({ user: "dueno@optica.com", token: "x.e30.y", exp: Date.now() + 3600e3 })); } catch {}

/* ── API simulada ─────────────────────────────────────────────────────────── */
const STORES = [
  { id: "est_01", code: "Op1", name: "Fry Family Clinic", color: "#1B7F4C", is_active: true, kind: "partner" },
  { id: "est_02", code: "Op2", name: "El Rancho 39", color: "#B5651D", is_active: true, kind: "own" },
];
const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
const realFetch = window.fetch.bind(window);
window.fetch = async (input, init) => {
  const url = new URL(typeof input === "string" ? input : input.url, location.origin);
  if (!url.pathname.startsWith("/medusa/admin/")) return realFetch(input, init);
  const p = url.pathname.replace("/medusa", "");
  await new Promise((r) => setTimeout(r, 650));
  if (p === "/admin/establishments") return json({ establishments: STORES, stores: STORES });
  if (p === "/admin/demo/kpis") {
    if (FAIL || url.searchParams.get("boom") === "1") return json({ message: "demo_failure" }, 500);
    const seed = [...(url.searchParams.get("from") || "x")].reduce((a, c) => a + c.charCodeAt(0), 0);
    const sales = 12000 + (seed % 90) * 137.5;
    return json({ sales, profit: sales * 0.42, margin: 42 + (seed % 7) / 10, balance: 1840.5 + (seed % 5) * 20, ticket: 312.4 + (seed % 9), vs: ((seed % 40) - 12) / 2 });
  }
  return json({});
};

/* ── Datos de muestra ─────────────────────────────────────────────────────── */
const NAMES = ["María González", "Juan Pérez", "Ana Rodríguez", "Luis Martínez", "Carla Sánchez", "Pedro Ramírez", "Sofía Torres", "Diego Flores"];
const ROWS = Array.from({ length: 42 }, (_, i) => {
  const total = 180 + ((i * 97) % 640) + (i % 3) * 0.5;
  const paid = i % 4 === 0 ? total * 0.5 : total;
  return { id: i + 1, number: `OP2-${1040 + i}`, customer: NAMES[i % NAMES.length], total, paid, balance: Math.round((total - paid) * 100) / 100, date: daysAgoYmd(i % 28), status: i % 4 === 0 ? "pending" : i % 9 === 0 ? "void" : "paid" };
});

function Harness() {
  const { t, lang, toggle } = useLang();
  const me = { is_admin: true, role: "owner" };
  const [period, setPeriod] = useState(0);
  const [boom, setBoom] = useState(false);
  const range = useMemo(() => ({ from: daysAgoYmd(30 + period * 7), to: todayYmd() }), [period]);
  const live = useAdminQuery("/admin/demo/kpis", { params: { ...range, boom: boom ? 1 : "" }, ttl: 5_000 });
  const tabsA = useTabState([{ key: "month" }, { key: "payments" }, { key: "costs" }], { urlParam: null });
  const tabsB = useTabState([{ key: "all" }, { key: "open" }, { key: "late" }], { urlParam: null });
  const [search, setSearch] = useState("");
  const [drawer, setDrawer] = useState(Q.get("open") === "drawer");
  const [modal, setModal] = useState(Q.get("open") === "modal");
  const [chipOn, setChipOn] = useState(true);
  const [name, setName] = useState("");
  const [tableMode, setTableMode] = useState("ready");
  const items = [
    { label: lang === "es" ? "Ventas" : "Sales", value: <Money v={48250.75} />, delta: <Delta v={12.3} />, hint: t("adm.ux.vsPrev"), icon: "sales" },
    { label: lang === "es" ? "Ganancia bruta" : "Gross profit", value: <Money v={20265.31} />, tone: "pos", delta: <Delta v={-2.4} /> },
    { label: lang === "es" ? "Margen" : "Margin", value: <Pct v={42.0} />, delta: <Delta v={1.2} kind="pt" /> },
    { label: lang === "es" ? "Por cobrar" : "Receivable", value: <Money v={1840.5} />, tone: "warn", delta: <Delta v={5.2} kind="money" inverse />, onClick: () => {} },
    { label: lang === "es" ? "Ticket medio" : "Avg. ticket", value: <Money v={312.4} /> },
    { label: lang === "es" ? "Costos" : "Costs", value: <Money v={-15980} tone="neg" /> },
    { label: lang === "es" ? "Sin dato" : "No data", value: <Money v={null} /> },
  ];
  const cols = useMemo(() => [
    { key: "number", header: lang === "es" ? "Venta" : "Sale", level: 1, essential: true },
    { key: "customer", header: lang === "es" ? "Paciente" : "Patient", level: 3 },
    { key: "date", header: lang === "es" ? "Fecha" : "Date", type: "date", level: 3 },
    { key: "total", header: "Total", type: "money", level: 2, essential: true },
    { key: "paid", header: lang === "es" ? "Cobrado" : "Paid", type: "money", level: 0 },
    { key: "balance", header: lang === "es" ? "Saldo" : "Balance", type: "money", level: 3 },
    { key: "status", header: lang === "es" ? "Estado" : "Status", level: 0, render: (r) => <Badge tone={r.status === "paid" ? "ok" : r.status === "pending" ? "warn" : "neutral"} dot>{r.status === "paid" ? (lang === "es" ? "Pagada" : "Paid") : r.status === "pending" ? (lang === "es" ? "Con saldo" : "Open balance") : (lang === "es" ? "Anulada" : "Void")}</Badge> },
  ], [lang]);
  const es = lang === "es";
  return (
    <div className="adm-shell ux-scope" data-mode={MODE} style={{ display: "block", minHeight: "100vh" }}>
      <main className="uxh">
        <style>{`.uxh{max-width:1180px;margin:0 auto;padding:var(--adm-sp-5) var(--adm-gutter) var(--adm-sp-7)}
        .uxh-grid{display:flex;flex-wrap:wrap;gap:var(--adm-sp-3);align-items:center}
        .uxh-note{color:var(--adm-muted);font-size:var(--adm-fs-xs);margin:0 0 var(--adm-sp-3)}
        .uxh-top{display:flex;gap:var(--adm-sp-2);margin-bottom:var(--adm-sp-4);flex-wrap:wrap}
        .uxh-cols{display:grid;grid-template-columns:repeat(auto-fit,minmax(260px,1fr));gap:var(--adm-sp-4)}
        .uxh-mat td,.uxh-mat th{padding:6px 10px;text-align:left;border-bottom:1px solid var(--adm-line);font-size:var(--adm-fs-sm)}`}</style>
        <div className="uxh-top adm-noprint">
          <button className="ux-btn" onClick={toggle}>{es ? "Idioma: ES" : "Language: EN"}</button>
          <a className="ux-btn" href={`?lang=${LANG}&mode=${MODE === "dark" ? "light" : "dark"}`}>{MODE === "dark" ? "☀ light" : "☾ dark"}</a>
        </div>

        <PageHeader
          title={es ? "Resumen del dueño" : "Owner summary"}
          subtitle={es ? "Cifras del período elegido, la misma cascada en todas las pantallas." : "Figures for the selected period, the same waterfall on every screen."}
          help={{ title: es ? "Resumen" : "Summary", body: es ? "Ayuda de ejemplo." : "Sample help." }}
          meta={<><Chip label={t("adm.ux.store")} value={es ? "Todas las tiendas" : "All stores"} /><Chip label={t("adm.ux.period")} value={es ? "1 nov – 5 dic" : "Nov 1 – Dec 5"} /></>}
          back={() => {}}
          actions={<ExportMenu onExport={() => {}} />}
        />

        <Section title="1 · FilterBar" subtitle={es ? "Tienda y período globales; tienda fijada; búsqueda." : "Global store and period; locked store; search."}>
          <FilterBar me={me} scope={["search", "store", "period"]} search={search} onSearch={setSearch} end={<ExportMenu onExport={() => {}} />} />
          <p className="uxh-note">{es ? "Con la tienda fijada:" : "With the store locked:"}</p>
          <FilterBar me={me} scope={["store", "period"]} lockStore={es ? "Este corte es de la caja abierta" : "This count belongs to the open till"} />
        </Section>

        <div style={{ height: "var(--adm-sp-5)" }} />
        <Section title={`2 · KpiRow (${es ? "máx. 5 + «Ver más»" : "max 5 + “Show more”"})`}>
          <KpiRow items={items} />
          <p className="uxh-note" style={{ marginTop: "var(--adm-sp-4)" }}>{es ? "Cargando (sin ceros) y atenuado (dato anterior):" : "Loading (no zeros) and dimmed (previous data):"}</p>
          <KpiRow items={items.slice(0, 3)} loading />
          <div style={{ height: "var(--adm-sp-3)" }} />
          <KpiRow items={items.slice(0, 3)} dim />
        </Section>

        <div style={{ height: "var(--adm-sp-5)" }} />
        <Section title={`3 · useAdminQuery ${es ? "en vivo" : "live"}`} subtitle={es ? "Cambia el período: el dato anterior queda atenuado hasta que llega el nuevo." : "Change the period: the previous data stays dimmed until the new one arrives."}
          actions={<span className="uxh-grid"><button className="ux-btn" onClick={() => setPeriod((p) => p + 1)}>{es ? "Cambiar período" : "Change period"}</button><button className="ux-btn" onClick={() => setBoom((b) => !b)}>{boom ? (es ? "Quitar fallo" : "Clear failure") : (es ? "Forzar fallo" : "Force failure")}</button></span>}>
          <p className="uxh-note" data-testid="live-status">status: <b>{live.status}</b> · {range.from} → {range.to}</p>
          {live.status === "error" ? <ErrorState error={live.error} onRetry={live.retry} /> : (
            <>
              {live.stale && <ErrorState stale compact error={live.error} onRetry={live.retry} />}
              <div style={{ height: live.stale ? "var(--adm-sp-3)" : 0 }} />
              <KpiRow loading={live.loading} dim={live.dim} items={live.data ? [
                { label: es ? "Ventas" : "Sales", value: <Money v={live.data.sales} />, delta: <Delta v={live.data.vs} /> },
                { label: es ? "Ganancia" : "Profit", value: <Money v={live.data.profit} tone="pos" /> },
                { label: es ? "Margen" : "Margin", value: <Pct v={live.data.margin} /> },
                { label: es ? "Por cobrar" : "Receivable", value: <Money v={live.data.balance} />, tone: "warn" },
                { label: es ? "Ticket" : "Ticket", value: <Money v={live.data.ticket} /> },
              ] : [{ label: "…" }, { label: "…" }, { label: "…" }, { label: "…" }, { label: "…" }]} />
            </>
          )}
        </Section>

        <div style={{ height: "var(--adm-sp-5)" }} />
        <Section title="4 · Money · Pct · Delta" subtitle={es ? "Cero real ≠ sin dato; un solo formato de %." : "Real zero ≠ no data; one % format."}>
          <div className="adm-table-wrap" style={{ overflowX: "auto" }}>
            <table className="uxh-mat"><tbody>
              <tr><th>Money</th><td><Money v={1234.5} /></td><td><Money v={0} /></td><td><Money v={-40} tone="auto" /></td><td><Money v={40} tone="auto" sign /></td><td><Money v={12345} cents /></td><td><Money v={null} /></td></tr>
              <tr><th>Pct</th><td><Pct v={68.66} /></td><td><Pct v={69} /></td><td><Pct v={0} /></td><td><Pct v={-3.24} tone="auto" /></td><td><Pct v={0.687} ratio /></td><td><Pct v={undefined} /></td></tr>
              <tr><th>Delta</th><td><Delta v={12.3} /></td><td><Delta v={-3.2} /></td><td><Delta v={0} /></td><td><Delta v={40} kind="money" /></td><td><Delta v={5.2} kind="money" inverse /></td><td><Delta v={1.2} kind="pt" /></td></tr>
              <tr><th>text</th><td>{fmtMoney(1234.5, { lang })}</td><td>{fmtPct(68.66, { lang })}</td><td colSpan={5}><small>fmtMoney / fmtPct</small></td></tr>
            </tbody></table>
          </div>
        </Section>

        <div style={{ height: "var(--adm-sp-5)" }} />
        <Section title="5 · Badge · Chip">
          <div className="uxh-grid">
            <Badge tone="ok" icon="checkCircle">{es ? "Pagada" : "Paid"}</Badge>
            <Badge tone="warn" icon="clock">{es ? "Con saldo" : "Open balance"}</Badge>
            <Badge tone="bad" icon="alert">{es ? "Atrasada 12 días" : "12 days late"}</Badge>
            <Badge tone="info">{es ? "En laboratorio" : "In lab"}</Badge>
            <Badge tone="gold">{es ? "Destacada" : "Featured"}</Badge>
            <Badge tone="neutral">{es ? "Anulada" : "Void"}</Badge>
            <Badge dot>{es ? "Acento" : "Accent"}</Badge>
          </div>
          <div className="uxh-grid" style={{ marginTop: "var(--adm-sp-3)" }}>
            <Chip label={t("adm.ux.store")} value="El Rancho 39" />
            <Chip label={es ? "Atrasadas" : "Late"} value={12} selected={chipOn} onClick={() => setChipOn(!chipOn)} />
            <Chip label={es ? "Con saldo" : "Open balance"} value={30} selected={false} onClick={() => {}} />
            <Chip value={es ? "Vendedor: Ana" : "Seller: Ana"} onRemove={() => {}} />
          </div>
        </Section>

        <div style={{ height: "var(--adm-sp-5)" }} />
        <Section title="6 · Tabs">
          <Tabs idBase="ta" ariaLabel={t("adm.ux.sections")} items={[{ key: "month", label: es ? "Mes" : "Month" }, { key: "payments", label: es ? "Pagos" : "Payments", count: 12 }, { key: "costs", label: es ? "Costos" : "Costs" }]} value={tabsA.value} onChange={tabsA.set} />
          <TabPanel idBase="ta" value="month" current={tabsA.value}><p className="uxh-note" style={{ padding: "var(--adm-sp-3) 0 0" }}>{es ? "Contenido de «Mes». Usa ← → Inicio Fin para moverte." : "“Month” content. Use ← → Home End to move."}</p></TabPanel>
          <TabPanel idBase="ta" value="payments" current={tabsA.value}><p className="uxh-note" style={{ padding: "var(--adm-sp-3) 0 0" }}>{es ? "Contenido de «Pagos»." : "“Payments” content."}</p></TabPanel>
          <TabPanel idBase="ta" value="costs" current={tabsA.value}><p className="uxh-note" style={{ padding: "var(--adm-sp-3) 0 0" }}>{es ? "Contenido de «Costos»." : "“Costs” content."}</p></TabPanel>
          <div style={{ height: "var(--adm-sp-4)" }} />
          <Tabs variant="pill" idBase="tb" ariaLabel={t("adm.ux.sections")} items={[{ key: "all", label: es ? "Todas" : "All" }, { key: "open", label: es ? "Abiertas" : "Open", count: 8 }, { key: "late", label: es ? "Atrasadas" : "Late", count: 3 }]} value={tabsB.value} onChange={tabsB.set} />
        </Section>

        <div style={{ height: "var(--adm-sp-5)" }} />
        <Section title={`7 · DataTable (${es ? "paginación, densidad, tarjeta móvil" : "pagination, density, mobile card"})`} flush
          actions={<span className="ux-seg" role="group" aria-label="state">{["ready", "loading", "refreshing", "error", "stale", "empty"].map((m) => <button key={m} type="button" aria-pressed={tableMode === m} onClick={() => setTableMode(m)}>{m}</button>)}</span>}>
          <div style={{ padding: "var(--adm-sp-3) var(--adm-sp-4) var(--adm-sp-4)" }}>
            <DataTable id="ui-harness" title={es ? "Ventas" : "Sales"} cols={cols} rows={tableMode === "loading" || tableMode === "error" || tableMode === "empty" ? [] : ROWS}
              loading={tableMode === "loading"} skeleton refreshing={tableMode === "refreshing"} error={tableMode === "error" || tableMode === "stale" ? new Error("adm.err.tenant.load_failed") : undefined} onRetry={() => setTableMode("ready")}
              pageSize={10} pageSizes={[10, 25, 50]} densityToggle cards defaultSort={{ key: "number", dir: "desc" }}
              totals={{ total: ROWS.reduce((a, r) => a + r.total, 0), balance: ROWS.reduce((a, r) => a + r.balance, 0) }} />
          </div>
        </Section>

        <div style={{ height: "var(--adm-sp-5)" }} />
        <Section title="8 · EmptyState · Skeleton · ErrorState">
          <div className="uxh-cols">
            <EmptyState icon="receipt" title={es ? "Sin ventas en este período" : "No sales in this period"} hint={es ? "Prueba otro período; lo anterior sigue ahí." : "Try another period; earlier data is still there."} action={<button className="ux-btn">{es ? "Ver mes pasado" : "Show last month"}</button>} />
            <div><p className="uxh-note">Skeleton kpi / row / chart / text</p><Skeleton kind="kpi" count={2} /><div style={{ height: 12 }} /><Skeleton kind="row" rows={3} /><div style={{ height: 12 }} /><Skeleton kind="chart" /><div style={{ height: 12 }} /><Skeleton lines={3} /></div>
            <div style={{ display: "grid", gap: "var(--adm-sp-3)", alignContent: "start" }}>
              <ErrorState error={new Error("adm.err.tenant.load_failed")} onRetry={() => {}} />
              <ErrorState stale compact error="HTTP 503" onRetry={() => {}} />
            </div>
          </div>
        </Section>

        <div style={{ height: "var(--adm-sp-5)" }} />
        <Section title="9 · FormRow">
          <div className="ux-form-grid">
            <FormRow label={es ? "Nombre" : "Name"} hint={es ? "Como sale en el recibo" : "As shown on the receipt"} required><input className="ux-input" value={name} onChange={(e) => setName(e.target.value)} /></FormRow>
            <FormRow label={es ? "Correo" : "Email"} error={es ? "Escribe un correo válido" : "Enter a valid email"}><input className="ux-input" defaultValue="no-es-correo" /></FormRow>
            <FormRow label={es ? "Notas" : "Notes"}><textarea className="ux-input" /></FormRow>
          </div>
        </Section>

        <div style={{ height: "var(--adm-sp-5)" }} />
        <Section title={`10 · Drawer · Modal · ${es ? "Sección plegable" : "Collapsible section"}`}>
          <div className="uxh-grid">
            <button className="ux-btn primary" data-testid="open-drawer" onClick={() => setDrawer(true)}>Drawer</button>
            <button className="ux-btn" data-testid="open-modal" onClick={() => setModal(true)}>Modal</button>
          </div>
          <div style={{ height: "var(--adm-sp-4)" }} />
          <Section title={es ? "Vendedores" : "Sellers"} icon="sellers" collapsible defaultOpen={false} summary={<><Chip label={es ? "Vendedores" : "Sellers"} value="6" /><Chip label={es ? "Ventas" : "Sales"} value={fmtMoney(48250.75, { lang })} /></>}>
            <p className="uxh-note">{es ? "Contenido plegable: el resumen se ve aun cerrada." : "Collapsible content: the summary shows even when closed."}</p>
          </Section>
        </Section>
      </main>

      <Drawer open={drawer} onClose={() => setDrawer(false)} title={`${es ? "Venta" : "Sale"} OP2-1042`} subtitle="5 dic 2026" width={480}
        footer={<><button className="ux-btn" onClick={() => setDrawer(false)}>{t("adm.ux.close")}</button><button className="ux-btn primary">{es ? "Cobrar saldo" : "Collect balance"}</button></>}>
        <div className="ux-kpis" style={{ gridTemplateColumns: "repeat(2, minmax(0,1fr))" }}><KpiCard label="Total" value={<Money v={412.5} />} /><KpiCard label={es ? "Saldo" : "Balance"} value={<Money v={206.25} />} tone="warn" /></div>
        <div style={{ height: "var(--adm-sp-4)" }} />
        <FormRow label={es ? "Monto a cobrar" : "Amount to collect"} required><input className="ux-input" defaultValue="206.25" /></FormRow>
        <p className="uxh-note" style={{ marginTop: "var(--adm-sp-4)" }}>{es ? "Esc, clic fuera o la × cierran; el foco vuelve al botón." : "Esc, outside click or × close; focus returns to the button."}</p>
      </Drawer>
      <Modal open={modal} onClose={() => setModal(false)} size="sm" title={es ? "Anular venta" : "Void sale"}
        footer={<><button className="ux-btn" onClick={() => setModal(false)}>{es ? "Cancelar" : "Cancel"}</button><button className="ux-btn primary" onClick={() => setModal(false)}>{es ? "Anular" : "Void"}</button></>}>
        {es ? "Esta acción no se puede deshacer." : "This can't be undone."}
      </Modal>
    </div>
  );
}

createRoot(document.getElementById("root")).render(<LanguageProvider><Harness /></LanguageProvider>);
