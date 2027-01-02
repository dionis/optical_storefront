// F13: las ocho tarjetas (hoy, semana, mes, con saldo, por aprobar, anulaciones, listos, seguro) se abren en la ventana estándar (detail/DetailHost.jsx).
// F8: avisos de atención desconocidos se leen como frase (tOr/humanizeCode), nunca como clave cruda.
// Dónde se usa: pestaña «Estado de tienda» de /admin — la visión general de las
// tiendas AHORA MISMO, para el dueño, los superadmin (cualquier tienda) y el
// supervisor y el encargado (las suyas; arrancan aquí). Ventas de hoy contra
// ayer, semana y mes; quién vende; cada punto de venta con su caja; lo que
// espera a alguien; las últimas ventas y los avisos. Solo lectura: cada
// acción vive en su pestaña y aquí se llega con un clic. Backend:
// GET /admin/store-status (lib/store-status.ts), que responde UNA tienda por llamada.
//
// F3 (5-dic-2026) — obedece el filtro global de tienda:
//   · una tienda elegida → su estado, con PageHeader + KpiRow (5 y «Ver más»);
//   · «Todas las tiendas» (o la online, que no tiene cajas) → UN bloque por tienda
//     visible para quien mira, cada uno con su propia lectura (useAdminQuery, en
//     paralelo). Antes enseñaba solo la primera y lo decía en una nota.
// Sin ceros mientras carga (Skeleton), el dato anterior atenuado al cambiar de
// tienda, error con «Reintentar» por tienda. Dinero con <Money>, variación con
// <Delta>. Secciones de ui/ plegables y con el contenido montado solo al abrir.
//
// Exportar (barra global): reporte formal (ReportDoc.jsx) con cabecera en el color
// de la tienda, KPI, resúmenes y las tablas; Excel con hoja «Resumen» + una por
// bloque; CSV con el resumen arriba y las ventas recientes debajo. Es el reporte
// de UNA tienda: con varias a la vista, los tres botones quedan apagados y un
// aviso dice que elijas una (no se exporta «la primera» en silencio).
// ── Mapa del módulo (F13 · 6-dic-2026) ──
// Pantalla: pestaña `storestatus` (Estado de tienda) · grupo Resumen · dueño y superadmin; supervisor y encargado la
//           tienen de inicio
// Lee: GET /admin/store-status (rutas detectadas en el código; las de lectura pasan por useAdminQuery/adminCache)
// Usa: GlobalFilterBar.jsx, ReportDoc.jsx, SortTh.jsx, StoreFilter.jsx, adminF8.js, adminOrders.js, icons.jsx,
//      detail/DetailHost.jsx, detail/registry.jsx, ui/format.js, ui/index.js y 2 más
// Estilos: fit.css, screens.css
// Lo usan: AdminDashboard.jsx
import { humanizeCode, tOr } from "./adminF8.js";
import { useEffect, useMemo, useRef, useState } from "react";
import { useLang } from "../i18n/LanguageContext.jsx";
import Icon from "./icons.jsx";
import { shortDate } from "./adminOrders.js";
import { useStoreFilter } from "./StoreFilter.jsx";
import { retryStores } from "./useStoreTheme.js";
import { useRegisterExport } from "./GlobalFilterBar.jsx";
import { exportReport } from "./ReportDoc.jsx";
import { useSortable } from "./useSortable.js";
import SortTh from "./SortTh.jsx";
import { Chip, Delta, EmptyState, ErrorState, KpiRow, Money, PageHeader, Section, Skeleton, addDaysYmd, detailContext, todayYmd, useAdminQuery } from "./ui/index.js";
import { useDetail } from "./detail/DetailHost.jsx";
import AffiliateFailedAlert from "./AffiliateFailedAlert.jsx";
import StoreInvoice from "./StoreInvoice.jsx";
import { BODY } from "./detail/registry.jsx";
import { listSpec } from "./detail/StatKpi.jsx";
import { fmtMoney } from "./ui/format.js";
import "./screens.css";
import "./fit.css";

const timeOf = (iso, lang) => new Date(iso).toLocaleTimeString(lang === "en" ? "en-US" : "es", { hour: "2-digit", minute: "2-digit" });
const ATT_TARGET = { approvals_pending: "approvals", voids_requested: "possales", ready_to_hand: "possales", register_open_long: "cash", till_without_register: "cash", no_active_till: "stores", counter_seller_inactive: "sellers" };
const SEV_ORDER = { bad: 0, warn: 1, info: 2 };
const TTL = 60_000;
const pctDelta = (cur, prev) => (!prev ? null : Math.round(((cur - prev) / prev) * 100));

/** Las tiendas de las que se enseña el estado: la elegida, o todas las físicas del alcance de quien mira. */
function useShownStores(me) {
  const sf = useStoreFilter(me);
  const physical = useMemo(() => sf.stores.filter((s) => !s.online && s.id !== sf.online?.id), [sf.stores, sf.online]);
  const ids = sf.isAll || sf.isWeb ? physical.map((s) => s.id) : [sf.storeId];
  return { sf, ids, many: ids.length > 1 };
}

/** Props: `go`/`tabs` (navegación) y `me` (GET /admin/team/me) para el filtro de tienda. */
export default function StoreStatus({ go, tabs = [], me }) {
  const { t } = useLang();
  const { sf, ids, many } = useShownStores(me);
  // Con varias tiendas a la vista no hay UN reporte que exportar: barra apagada (un solo useRegisterExport activo por pantalla).
  useRegisterExport(null);
  // F33 · «Invoice»: la ventana vive aquí para que no se cierre cuando el estado de la tienda se vuelve a leer.
  const [invoiceOpen, setInvoiceOpen] = useState(false);
  const physical = sf.stores.filter((s) => !s.online && s.id !== sf.online?.id);
  const invoiceBtn = (
    <button type="button" className="btn-xs ss-inv-btn" onClick={() => setInvoiceOpen(true)} aria-haspopup="dialog" data-testid="ss-invoice">
      <Icon name="sheet" size={13} /> {t("adm.f33.button")}
    </button>
  );
  const invoice = <StoreInvoice open={invoiceOpen} onClose={() => setInvoiceOpen(false)} stores={physical} storeId={many ? "" : ids[0]} me={me} />;
  // F13b: si la lista de tiendas FALLÓ no es «sin tienda asignada»: error con «Reintentar» (vuelve a pedir la lista).
  // F19: «Pagos a afiliados sin realizar» es de la tienda en línea y de «todas»; solo lo ve quien tiene Referidos.
  const alert = <AffiliateFailedAlert me={me} go={go} enabled={tabs.includes("referrals") && (sf.isAll || sf.isWeb)} />;
  if (!ids.length && sf.storesFailed) return <div className="adm-section"><ErrorState onRetry={retryStores} title={t("adm.ss.loadFailed")} /></div>;
  if (!ids.length) return <div className="adm-section">{alert}<EmptyState icon="store" title={t("adm.pos.noStores")} /></div>;
  if (!many) return <div className="adm-section ss">{alert}<StoreStatusOne id={ids[0]} go={go} tabs={tabs} me={me} solo invoiceBtn={invoiceBtn} />{invoice}</div>;
  return (
    <div className="adm-section ss ss-many">
      {alert}
      <PageHeader title={t("adm.tab.storestatus")} subtitle={t("adm.ss.sub")} help={{ topic: "storestatus.what" }} actions={invoiceBtn}
        meta={<Chip label={<Icon name="store" size={12} />} value={sf.isWeb ? t("adm.ss.webNote") : t("adm.theme.allStores")} />} />
      <p className="ss-export-note adm-noprint"><Icon name="info" size={13} /> {t("adm.ss.manyNote")}</p>
      <div className="ss-blocks">
        {ids.map((id, i) => <StoreStatusOne key={id} id={id} go={go} tabs={tabs} me={me} first={i === 0} />)}
      </div>
      {invoice}
    </div>
  );
}

/** El estado de UNA tienda. `solo`: es la única a la vista (lleva cabecera de pantalla y exporta). */
function StoreStatusOne({ id, go, tabs, me, solo = false, first = false, invoiceBtn = null }) {
  const { t, lang } = useLang();
  const { setStoreId, store: globalStore, stores: allStores } = useStoreFilter(me);
  const q = useAdminQuery("/admin/store-status", { params: { store: id }, ttl: TTL });
  // F13: cada tarjeta se abre en la ventana estándar (detail/DetailHost.jsx); abre ya con la tienda de este bloque.
  const dt = useDetail({ me, go });
  const data = q.data || null;
  const s = data?.status;
  // La tienda elegida ya no está en su alcance: el filtro vuelve a «Todas».
  useEffect(() => { if (solo && id && (q.error?.reason === "store_not_found" || q.error?.reason === "forbidden_store")) setStoreId(null); }, [solo, id, q.error]); // eslint-disable-line react-hooks/exhaustive-deps
  const can = (tab) => tabs.includes(tab);
  const link = (tab, params) => (go && can(tab) ? () => go(tab, params) : undefined);
  const [openMap, setOpenMap] = useState({});
  const bodyRef = useRef(null);
  const m = (v) => fmtMoney(v, { lang });

  // Datos derivados, calculados una vez por respuesta.
  const d = useMemo(() => {
    if (!s) return null;
    const attention = [...s.attention].sort((a, b) => (SEV_ORDER[a.tone] ?? 9) - (SEV_ORDER[b.tone] ?? 9));
    const sev = { bad: 0, warn: 0, info: 0 };
    for (const a of attention) sev[a.tone] = (sev[a.tone] || 0) + 1;
    const openRegisters = s.tills.filter((x) => x.register).length;
    const activeTills = s.tills.filter((x) => x.is_active).length;
    // La caja es de toda la tienda (una sesión, `register.shared`): su dinero se
    // cuenta UNA vez aunque la enseñe cada punto de venta.
    const registers = new Map(s.tills.filter((x) => x.register).map((x) => [x.register.id, x.register]));
    const cashExpected = [...registers.values()].reduce((a, r) => a + (r.expected || 0), 0);
    const p = s.pending;
    const pendingN = p.approvals + p.voids + p.ready.length + p.with_balance.count + p.insurance_claims;
    const sellersActive = s.sellers.filter((v) => v.active).length;
    const sellersToday = s.sellers.reduce((a, v) => a + (v.today_total || 0), 0);
    const sellersCount = s.sellers.reduce((a, v) => a + (v.today_count || 0), 0);
    const recentTotal = s.recent.filter((r) => r.status !== "voided").reduce((a, r) => a + (r.total || 0), 0);
    // El bloque más urgente se abre junto a los avisos: caja larga → cajas; aprobaciones/anulaciones/listos → pendientes; si no, cajas.
    const first = attention[0]?.kind;
    const urgent = first === "register_open_long" || first === "till_without_register" || first === "no_active_till" ? "tills" : first ? "pending" : "tills";
    return { attention, sev, openRegisters, activeTills, cashExpected, pendingN, sellersActive, sellersToday, sellersCount, recentTotal, urgent, dToday: pctDelta(s.today.total, s.yesterday.total) };
  }, [s]);

  // Cabeceras que ordenan (useSortable.js). Antes de los `return` tempranos porque son hooks.
  const tillsSorted = useSortable(s?.tills || [], { id: "ss-tills", getters: { sellers: (x) => x.sellers.length, status: (x) => (!x.is_active ? 0 : x.register ? 2 : 1), opened: (x) => x.register?.opened_at || null, opening: (x) => x.register?.opening ?? null, expected: (x) => x.register?.expected ?? null } });
  const sellersSorted = useSortable(s?.sellers || [], { id: "ss-sellers", defaultKey: "today_total", defaultDir: "desc", getters: { kind: (v) => (v.has_user ? 1 : 0) } });
  const recentSorted = useSortable(s?.recent || [], { id: "ss-recent", defaultKey: "created_at", defaultDir: "desc", getters: { status: (r) => (r.status === "voided" ? 2 : r.delivered ? 1 : 0) } });
  const sth = (sorted, col, label, align = "") => <SortTh col={col} sort={sorted.sort} onSort={sorted.toggle} align={align}>{label}</SortTh>;

  // El reporte sale por la barra global SOLO cuando esta es la única tienda a la vista (ver StoreStatus).
  const reportRef = useRef(null);
  const run = (kind) => () => { if (reportRef.current) exportReport(kind, reportRef.current()); };
  // `audiences`: este reporte sale de ReportDoc, así que la barra puede ofrecer
  // las dos versiones (la del dueño y la de compartir, sin costos ni saldos).
  useRegisterExport(solo && s ? { pdf: run("pdf"), xlsx: run("xlsx"), csv: run("csv"), audiences: true, label: t("adm.tab.storestatus") } : null);

  const retry = () => q.retry();
  if (q.loading) return <div className="ss-one"><PageHeaderOrTitle solo={solo} t={t} label="" /><Skeleton kind="kpi" count={5} /><Skeleton kind="row" rows={3} /></div>;
  if (q.status === "error") return <div className="ss-one"><PageHeaderOrTitle solo={solo} t={t} label="" /><ErrorState error={q.error} onRetry={retry} title={t("adm.ss.loadFailed")} /></div>;
  if (!s) return <div className="ss-one"><EmptyState icon="store" title={t("adm.pos.noStores")} /></div>;

  const p = s.pending;
  const dim = q.dim;
  const storeLabel = `${s.store.code} · ${s.store.name}`;
  const stamp = new Date().toISOString().slice(0, 10);
  const fileBase = `${t("adm.fit.ss.exportName")}-${s.store.code}-${stamp}`;
  const sevText = (tone) => t(`adm.fit.ss.sev.${tone}`);
  // Sin `ref` el aviso es de la caja de la tienda (compartida), no de un punto de venta.
  // F8: un aviso nuevo del servidor sin texto propio se lee como frase (nunca la clave cruda «adm.ss.att.xxx»).
  const attText = (a) => tOr(t, a.kind === "register_open_long" && !a.ref ? "adm.ss.att.register_open_long_store" : `adm.ss.att.${a.kind}`, humanizeCode(a.kind), { n: a.n, ref: a.ref || "" });
  const tillStatus = (x) => (!x.is_active ? t("adm.stores.tills.status.inactive") : x.register ? t("adm.fit.ss.open") : t("adm.my.cashClosed"));
  const sellerKind = (v) => (v.has_user ? t("adm.sel.counterUser") : t("adm.ss.referralOnly"));
  const saleStatus = (r) => (r.status === "voided" ? t("adm.my.voided") : r.delivered ? t("adm.my.delivered") : t("adm.fit.ss.status.completed"));
  // Columnas compartidas por tablas, Excel y CSV.
  // `sortKey` es la columna por la que ordena la cabecera en pantalla (recentSorted).
  const recentCols = [
    { header: t("adm.fit.ss.col.sale"), key: "number", width: 14, sortKey: "number" },
    { header: t("adm.fit.ss.col.when"), get: (r) => `${shortDate(r.created_at, lang)} ${timeOf(r.created_at, lang)}`, width: 16, sortKey: "created_at" },
    { header: t("adm.fit.ss.col.seller"), key: "seller_code", width: 10, sortKey: "seller_code" },
    { header: t("adm.fit.ss.col.terminal"), key: "terminal_code", width: 10, sortKey: "terminal_code" },
    { header: t("adm.fit.ss.col.status"), get: saleStatus, width: 12, sortKey: "status" },
    { header: t("adm.fit.ss.col.total"), key: "total", type: "money", width: 12, sortKey: "total" },
    { header: t("adm.fit.ss.col.balance"), key: "balance", type: "money", width: 12, sortKey: "balance" },
  ];
  // El reporte (ReportDoc): cabecera con la tienda y su color, KPI, los resúmenes
  // de cada acordeón como pastillas y una tabla por bloque. `recent` es la tabla
  // principal (va al CSV debajo del resumen).
  const report = () => {
    const theme = (allStores || []).find((x) => x.id === s.store.id) || globalStore || null;
    const store = { code: s.store.code, name: s.store.name, color: theme?.color || null, address: theme?.address || null, phone: theme?.phone || null };
    const now = new Date();
    const noSummary = [{ label: "", value: t("adm.fit.ss.pill.none"), tone: "good" }];
    return {
      title: t("adm.rpt.statusTitle", { store: s.store.name || s.store.code }),
      subtitle: t("adm.rpt.asOf", { when: now.toLocaleString(lang === "en" ? "en-US" : "es-US", { dateStyle: "medium", timeStyle: "short" }) }),
      store, period: null, generatedAt: now, lang, t,
      filename: fileBase,
      kpis: [
        { label: t("adm.my.today"), value: m(s.today.total), raw: s.today.total, sub: `${d.dToday !== null ? `${d.dToday > 0 ? "+" : ""}${d.dToday}% ${t("adm.fit.ss.vs")} · ` : ""}${s.today.count} ${t("adm.scr.count")}`, tone: d.dToday !== null ? (d.dToday >= 0 ? "good" : "bad") : "" },
        { label: t("adm.my.week"), value: m(s.week.total), raw: s.week.total, sub: `${s.week.count} ${t("adm.scr.count")} · ${t("adm.fit.ss.avg", { v: m(s.week.avg_ticket) })}` },
        { label: t("adm.my.month"), value: m(s.month.total), raw: s.month.total, sub: `${s.month.count} ${t("adm.scr.count")} · ${t("adm.fit.ss.avg", { v: m(s.month.avg_ticket) })}` },
        { label: t("adm.ss.pend.approvals"), value: String(p.approvals), raw: p.approvals },
        { label: t("adm.ss.pend.voids"), value: String(p.voids), raw: p.voids },
        { label: t("adm.ss.pend.ready"), value: String(p.ready.length), raw: p.ready.length },
        { label: t("adm.ss.pend.balance"), value: String(p.with_balance.count), raw: p.with_balance.count, sub: p.with_balance.count > 0 ? m(p.with_balance.amount) : undefined, neg: p.with_balance.count > 0 },
        { label: t("adm.ss.pend.insurance"), value: String(p.insurance_claims), raw: p.insurance_claims, sub: p.insurance_claims > 0 ? m(s.insurance_due) : undefined },
        { label: t("adm.fit.ss.pill.cash"), value: m(d.cashExpected), raw: d.cashExpected, sub: t("adm.ss.tillsNote", { open: d.openRegisters, active: d.activeTills }) },
      ],
      summaries: [
        { title: t("adm.fit.ss.alerts"), pills: d.attention.length ? [
          d.sev.bad ? { label: t("adm.fit.ss.pill.bad"), value: d.sev.bad, tone: "bad", strong: true } : null,
          d.sev.warn ? { label: t("adm.fit.ss.pill.warn"), value: d.sev.warn, tone: "warn" } : null,
          d.sev.info ? { label: t("adm.fit.ss.pill.info"), value: d.sev.info, tone: "muted" } : null,
        ] : noSummary },
        { title: t("adm.ss.tills"), pills: [{ label: t("adm.fit.ss.pill.open"), value: `${d.openRegisters}/${d.activeTills}`, tone: d.activeTills && !d.openRegisters ? "warn" : "" }, { label: t("adm.fit.ss.pill.cash"), value: m(d.cashExpected), strong: true }] },
        { title: t("adm.fit.ss.pending"), pills: [{ label: t("adm.fit.ss.pill.pending"), value: d.pendingN, tone: d.pendingN ? "warn" : "muted", strong: !!d.pendingN }, { label: t("adm.fit.ss.pill.ready"), value: p.ready.length }, { label: t("adm.fit.ss.pill.balance"), value: m(p.with_balance.amount) }] },
        { title: t("adm.ss.sellersToday"), pills: [{ label: t("adm.fit.ss.pill.sellers"), value: `${d.sellersActive}/${s.sellers.length}` }, { label: t("adm.fit.ss.pill.sales"), value: d.sellersCount }, { label: t("adm.fit.ss.pill.today"), value: m(d.sellersToday), strong: true }] },
        { title: t("adm.ss.recent"), pills: [{ label: t("adm.fit.ss.pill.sales"), value: s.recent.length }, { label: t("adm.scr.total"), value: m(d.recentTotal), strong: true }] },
      ],
      tables: [
        { title: t("adm.ss.recent"), sheet: t("adm.fit.ss.sheet.recent"), cols: recentCols, rows: s.recent, totals: { total: d.recentTotal }, totalsLabel: t("adm.fit.stage.total"), empty: t("adm.ss.noRecent"), main: true, rowCls: (r) => (r.status === "voided" ? "voided" : "") },
        { title: t("adm.fit.ss.alerts"), sheet: t("adm.fit.ss.sheet.alerts"), cols: [{ header: t("adm.fit.ss.col.severity"), get: (a) => sevText(a.tone), width: 10, tag: true, cls: (a) => (a.tone === "bad" ? "bad" : a.tone === "warn" ? "on" : "") }, { header: t("adm.fit.ss.col.alert"), get: attText, width: 70 }], rows: d.attention, empty: t("adm.ss.allGood") },
        { title: t("adm.ss.tills"), sheet: t("adm.fit.ss.sheet.tills"), cols: [
          { header: t("adm.fit.ss.col.till"), get: (x) => `${x.code}${x.name ? ` · ${x.name}` : ""}`, width: 24 },
          { header: t("adm.fit.ss.col.sellers"), get: (x) => x.sellers.map((v) => v.code).join(", "), width: 20 },
          { header: t("adm.fit.ss.col.status"), get: tillStatus, width: 12, tag: true, cls: (x) => (!x.is_active ? "bad" : x.register ? "good" : "") },
          { header: t("adm.fit.ss.col.opened"), get: (x) => (x.register ? timeOf(x.register.opened_at, lang) : ""), width: 12 },
          { header: t("adm.fit.ss.col.opening"), get: (x) => x.register?.opening ?? "", type: "money", width: 12 },
          { header: t("adm.fit.ss.col.expected"), get: (x) => x.register?.expected ?? "", type: "money", width: 14 },
        ], rows: s.tills, empty: t("adm.stores.tills.empty") },
        { title: t("adm.fit.ss.pending"), sheet: t("adm.fit.ss.sheet.pending"), cols: [{ header: t("adm.fit.ss.col.item"), key: "k", width: 28 }, { header: t("adm.fit.ss.col.n"), key: "n", type: "int", width: 10 }, { header: t("adm.fit.ss.col.amount"), key: "v", type: "money", width: 14, text: (r) => (r.v != null && r.n > 0 ? m(r.v) : "—") }], rows: [
          { k: t("adm.ss.pend.approvals"), n: p.approvals }, { k: t("adm.ss.pend.voids"), n: p.voids }, { k: t("adm.ss.pend.ready"), n: p.ready.length },
          { k: t("adm.ss.pend.balance"), n: p.with_balance.count, v: p.with_balance.amount }, { k: t("adm.ss.pend.insurance"), n: p.insurance_claims, v: s.insurance_due },
        ] },
        ...(p.ready.length ? [{ title: t("adm.ss.pend.ready"), sheet: t("adm.fit.ss.sheet.ready"), cols: [{ header: t("adm.fit.ss.col.sale"), key: "number", width: 14 }, { header: t("adm.fit.ss.col.seller"), key: "seller_code", width: 10 }, { header: t("adm.fit.ss.col.stage"), get: (r) => t(`adm.my.stage.${r.stage}`), width: 24 }, { header: t("adm.fit.ss.col.balance"), key: "balance", type: "money", width: 12 }], rows: p.ready }] : []),
        { title: t("adm.ss.sellersToday"), sheet: t("adm.fit.ss.sheet.sellers"), cols: [
          { header: t("adm.fit.ss.col.seller"), key: "name", width: 24 }, { header: t("adm.fit.ss.col.code"), key: "code", width: 10 }, { header: t("adm.fit.ss.col.terminal"), key: "terminal_code", width: 10 },
          { header: t("adm.fit.ss.col.kind"), get: sellerKind, width: 18 }, { header: t("adm.fit.ss.col.status"), get: (v) => (v.active ? t("adm.fit.ss.active") : t("adm.stores.tills.status.inactive")), width: 10, tag: true, cls: (v) => (v.active ? "good" : "bad") },
          { header: t("adm.fit.ss.col.today"), key: "today_total", type: "money", width: 12 }, { header: t("adm.fit.ss.col.count"), key: "today_count", type: "int", width: 10 },
        ], rows: s.sellers, totals: { today_total: d.sellersToday, today_count: d.sellersCount }, totalsLabel: t("adm.fit.stage.total"), empty: t("adm.ss.noSellersStore") },
      ],
      landscape: true,
    };
  };
  reportRef.current = report;

  // Las tarjetas: hoy, semana y mes con su variación; después lo que espera a alguien. Cinco a la vista, el resto tras «Ver más».
  // Hoy, semana (lunes → hoy) y mes (1 → hoy) son los del servidor (lib/store-status.ts): la ventana los desglosa con «Ventas» de esa tienda y ese tramo.
  const today = todayYmd();
  const dow = new Date(`${today}T12:00:00Z`).getUTCDay() || 7;
  const span = { today: { from: today, to: today }, week: { from: addDaysYmd(today, 1 - dow), to: today }, month: { from: `${today.slice(0, 8)}01`, to: today } };
  const period = (key, label, extra = {}) => {
    const figure = <Money v={s[key].total} dim={dim} />;
    const hint = `${s[key].count} ${t("adm.scr.count")} · ${t("adm.fit.ss.avg", { v: m(s[key].avg_ticket) })}`;
    return { key, label, value: figure, hint, ...dt.card({ id: key, key: "sales", title: label, figure: <Money v={s[key].total} />, raw: s[key].total, hint, delta: extra.delta, scope: { ...span[key], storeId: id, label }, full: { tab: "salesboard" } }), ...extra };
  };
  // Las de conteo: `open` dice cómo se abre cada una (con su cuerpo propio, o sin desglose y por qué).
  const count = (key, label, n, open, extra = {}) => ({ key, label, value: <span>{n}</span>, tone: n > 0 ? "warn" : undefined, ...dt.card({ id: key, title: label, figure: String(n), raw: n, tone: n > 0 ? "warn" : undefined, hint: extra.hint, scope: { from: today, to: today, storeId: id, label: t("adm.d.nowCtx") }, ...open }), ...extra });
  // F15 · Anulaciones pedidas y Aseguradoras: las filas que manda el servidor (contrato F16: `pending.void_rows`, `pending.insurance_rows`, misma lista que el
  // contador). Servidor sin actualizar (campo ausente) → «sin desglose» con su porqué; si la lista no tiene tantas filas como la cifra, aviso estándar.
  const sCtx = detailContext(t, lang, { store: [s.store?.code, s.store?.name].filter(Boolean).join(" · "), label: t("adm.d.nowCtx"), from: today, to: today });
  const saleNo = (r) => r.number || (r.display_id ? `#${r.display_id}` : "—");
  const when = (iso) => (iso ? new Date(iso).toLocaleString(lang === "en" ? "en-US" : "es-US", { dateStyle: "short", timeStyle: "short", timeZone: "America/Chicago" }) : "—");
  const voidsOpen = Array.isArray(p.void_rows)
    ? listSpec({
      icon: "alert", context: sCtx, how: t("adm.d.how.ss.voids"), full: { tab: "possales" }, rows: p.void_rows, figures: p.void_rows.map(() => 1), raw: p.voids, count: "adm.d.unit.sales",
      listTitle: t("adm.d.ss.voids.list"), emptyTitle: t("adm.d.ss.voids.none"), rowKey: (r) => r.sale_id,
      cols: [{ key: "n", label: t("adm.d.col.sale"), cell: (r) => <b>{saleNo(r)}</b> }, { key: "w", label: t("adm.d.col.seller"), cell: (r) => r.seller_name || "—" }, { key: "d", label: t("adm.d.col.asked"), cell: (r) => when(r.requested_at) }, { key: "t", label: t("adm.d.col.total"), align: "r", cell: (r) => <Money v={r.total} /> }],
    })
    : { icon: "alert", lite: true, context: sCtx, how: t("adm.d.how.ss.voids"), why: t("adm.d.why.ss.voids"), full: { tab: "possales" } };
  const insSumEq = Array.isArray(p.insurance_rows) && Math.round(p.insurance_rows.reduce((a, r) => a + Math.round(r.amount_due * 100), 0)) === Math.round((Number(s.insurance_due) || 0) * 100);
  const insuranceOpen = Array.isArray(p.insurance_rows)
    ? listSpec({
      icon: "security", context: sCtx, how: t("adm.d.how.ss.insurance"), full: { tab: "possales" }, rows: p.insurance_rows, figures: p.insurance_rows.map(() => 1), raw: p.insurance_claims, count: "adm.d.unit.claims",
      listTitle: t("adm.d.ss.insurance.list"), emptyTitle: t("adm.d.ss.insurance.none"), rowKey: (r) => r.claim_id,
      foot: insSumEq ? <Money v={s.insurance_due} /> : null, note: insSumEq ? "" : t("adm.d.ss.insurance.diff", { v: m(s.insurance_due) }),
      cols: [{ key: "i", label: t("adm.d.col.insurer"), cell: (r) => <b>{r.insurer}</b> }, { key: "n", label: t("adm.d.col.sale"), cell: (r) => saleNo(r) }, { key: "d", label: t("adm.d.col.date"), cell: (r) => when(r.created_at) }, { key: "a", label: t("adm.ss.pend.insurance"), align: "r", cell: (r) => <Money v={r.amount_due} /> }],
    })
    : { icon: "security", lite: true, context: sCtx, how: t("adm.d.how.ss.insurance"), why: t("adm.d.why.ss.insurance"), full: { tab: "possales" } };
  const items = [
    period("today", t("adm.my.today"), { delta: d.dToday !== null ? <Delta v={d.dToday} kind="pct" dim={dim} /> : undefined }),
    period("week", t("adm.my.week")),
    period("month", t("adm.my.month")),
    count("balance", t("adm.ss.pend.balance"), p.with_balance.count, { icon: "dollar", how: t("adm.d.how.ss.balance"), Body: BODY.balances, bodyProps: { expectCents: Math.round(p.with_balance.amount * 100), expectCount: p.with_balance.count }, full: { tab: "pendingbalances" } }, { hint: p.with_balance.count > 0 ? m(p.with_balance.amount) : undefined }),
    count("approvals", t("adm.ss.pend.approvals"), p.approvals, { icon: "hand", how: t("adm.d.how.ss.approvals"), Body: BODY.approvals, bodyProps: { expectCount: p.approvals }, full: { tab: "approvals" } }),
    count("voids", t("adm.ss.pend.voids"), p.voids, voidsOpen),
    count("ready", t("adm.ss.pend.ready"), p.ready.length, { icon: "truck", how: t("adm.d.how.ss.ready"), Body: BODY.ready, bodyProps: { rows: p.ready, expectCount: p.ready.length }, full: { tab: "possales" } }),
    count("insurance", t("adm.ss.pend.insurance"), p.insurance_claims, insuranceOpen, { hint: p.insurance_claims > 0 ? m(s.insurance_due) : undefined }),
  ];
  // Secciones plegables con el contenido montado solo al abrir; lo urgente arranca abierto.
  const initial = { "ss-alerts": true, "ss-tills": d.urgent === "tills", "ss-pending": d.urgent === "pending" };
  const open = (sid) => openMap[sid] ?? initial[sid] ?? false;
  const toggled = (sid) => (o) => setOpenMap((prev) => ({ ...prev, [sid]: o }));
  const pills = (list) => list.filter(Boolean).map((x, i) => <Chip key={i} label={x.label} value={x.value} />);
  const sec = (sid, props, children) => <Section collapsible open={open(sid)} onToggle={toggled(sid)} {...props}>{open(sid) && children}</Section>;

  const body = (
    <div className={dim ? "ux-dim" : undefined} aria-busy={q.refreshing || undefined}>
      {q.stale && <ErrorState stale compact onRetry={retry} />}
      <KpiRow items={items} dim={dim} label={storeLabel} />
      <div className="ss-secs">
        {sec("ss-alerts", { title: t("adm.fit.ss.alerts"), subtitle: t("adm.fit.ss.alertsSub"), icon: "alert", summary: d.attention.length ? pills([d.sev.bad ? { label: t("adm.fit.ss.pill.bad"), value: d.sev.bad } : null, d.sev.warn ? { label: t("adm.fit.ss.pill.warn"), value: d.sev.warn } : null, d.sev.info ? { label: t("adm.fit.ss.pill.info"), value: d.sev.info } : null]) : <Chip value={t("adm.fit.ss.pill.none")} /> },
          d.attention.length === 0 ? <div className="ss-allgood"><Icon name="checkCircle" size={16} /> {t("adm.ss.allGood")}</div> : (
            <div className="adm-fit-alerts">
              {d.attention.map((a, i) => {
                const onClick = link(ATT_TARGET[a.kind]);
                return (
                  <button type="button" key={`${a.kind}-${a.ref || i}`} className={`ss-alert ${a.tone}`} onClick={onClick} disabled={!onClick}>
                    <Icon name={a.tone === "info" ? "info" : "alert"} size={14} />
                    <span>{attText(a)}</span>
                    {onClick && <Icon name="chevronRight" size={14} />}
                  </button>
                );
              })}
            </div>
          ))}

        {sec("ss-tills", { title: t("adm.ss.tills"), subtitle: t("adm.ss.tillsNote", { open: d.openRegisters, active: d.activeTills }), icon: "receipt", summary: pills([{ label: t("adm.fit.ss.pill.open"), value: `${d.openRegisters}/${d.activeTills}` }, { label: t("adm.fit.ss.pill.cash"), value: m(d.cashExpected) }]),
          actions: <>{link("cash") && <button type="button" className="btn-xs" onClick={link("cash")}>{t("adm.tab.cash")} <Icon name="arrowRight" size={12} /></button>}{link("stores") && <button type="button" className="btn-xs" onClick={link("stores")}>{t("adm.ss.manageTills")} <Icon name="arrowRight" size={12} /></button>}</> },
          !s.tills.length ? <EmptyState compact icon="receipt" title={t("adm.stores.tills.empty")} /> : (
            <div className="acc-scroll dense">
              <table className="adm-table adm-fit-table responsive">
                <thead><tr>{sth(tillsSorted, "code", t("adm.fit.ss.col.till"))}{sth(tillsSorted, "sellers", t("adm.fit.ss.col.sellers"))}{sth(tillsSorted, "status", t("adm.fit.ss.col.status"))}{sth(tillsSorted, "opened", t("adm.fit.ss.col.opened"))}{sth(tillsSorted, "opening", t("adm.fit.ss.col.opening"), "r")}{sth(tillsSorted, "expected", t("adm.fit.ss.col.expected"), "r")}</tr></thead>
                <tbody>
                  {tillsSorted.rows.map((x) => {
                    const onClick = link("cash");
                    return (
                      <tr key={x.id} className={`${onClick ? "row-go" : ""} ${x.is_active ? "" : "off"}`} onClick={onClick} title={onClick ? t("adm.fit.ss.goCash") : undefined}>
                        <td data-label={t("adm.fit.ss.col.till")}><b>{x.code}</b>{x.name ? ` · ${x.name}` : ""}</td>
                        <td data-label={t("adm.fit.ss.col.sellers")} className="muted">{x.sellers.length ? x.sellers.map((v) => v.code).join(", ") : t("adm.ss.noSellers")}</td>
                        <td data-label={t("adm.fit.ss.col.status")}>{!x.is_active ? <span className="adm-chip bad">{t("adm.stores.tills.status.inactive")}</span> : x.register ? <span className="adm-chip ok"><Icon name="wallet" size={11} />{t("adm.fit.ss.open")}</span> : <span className="adm-chip neutral"><Icon name="wallet" size={11} />{t("adm.my.cashClosed")}</span>}</td>
                        <td data-label={t("adm.fit.ss.col.opened")}>{x.register ? timeOf(x.register.opened_at, lang) : "—"}</td>
                        <td data-label={t("adm.fit.ss.col.opening")} className="num">{x.register ? <Money v={x.register.opening} /> : "—"}</td>
                        <td data-label={t("adm.fit.ss.col.expected")} className="num">{x.register ? <b><Money v={x.register.expected} /></b> : "—"}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          ))}

        {sec("ss-pending", { title: t("adm.fit.ss.pending"), subtitle: t("adm.fit.ss.pendingSub"), icon: "hand", summary: pills([{ label: t("adm.fit.ss.pill.pending"), value: d.pendingN }, { label: t("adm.fit.ss.pill.ready"), value: p.ready.length }]) },
          <>
            <div className="acc-scroll dense">
              <table className="adm-table adm-fit-table responsive">
                <thead><tr><th>{t("adm.fit.ss.col.item")}</th><th className="r">{t("adm.fit.ss.col.n")}</th><th className="r">{t("adm.fit.ss.col.amount")}</th></tr></thead>
                <tbody>
                  {[
                    { k: "approvals", n: p.approvals, tab: "approvals", title: t("adm.fit.ss.goApprovals") },
                    { k: "voids", n: p.voids, tab: "possales", title: t("adm.fit.ss.goSales") },
                    { k: "balance", n: p.with_balance.count, v: p.with_balance.amount, tab: "possales", title: t("adm.fit.ss.goSales") },
                    { k: "insurance", n: p.insurance_claims, v: s.insurance_due, tab: "possales", title: t("adm.fit.ss.goSales") },
                  ].map((x) => {
                    const onClick = link(x.tab);
                    return (
                      <tr key={x.k} className={onClick ? "row-go" : ""} onClick={onClick} title={onClick ? x.title : undefined}>
                        <td data-label={t("adm.fit.ss.col.item")}><b>{t(`adm.ss.pend.${x.k}`)}</b></td>
                        <td data-label={t("adm.fit.ss.col.n")} className="num">{x.n ? <span className="adm-chip warn">{x.n}</span> : <span className="muted">{x.n}</span>}</td>
                        <td data-label={t("adm.fit.ss.col.amount")} className="num">{x.v != null && x.n > 0 ? <Money v={x.v} /> : "—"}</td>
                      </tr>
                    );
                  })}
                  {p.ready.map((r) => {
                    const onClick = link("possales");
                    return (
                      <tr key={r.id} className={onClick ? "row-go" : ""} onClick={onClick} title={onClick ? t("adm.fit.ss.goSales") : undefined}>
                        <td data-label={t("adm.fit.ss.col.item")}><Icon name="hand" size={12} /> <b>{r.number}</b>{r.seller_code ? ` · ${r.seller_code}` : ""} <span className="muted">· {t(`adm.my.stage.${r.stage}`)}</span></td>
                        <td data-label={t("adm.fit.ss.col.n")} className="num"><span className="adm-chip ok">{t("adm.ss.pend.ready")}</span></td>
                        <td data-label={t("adm.fit.ss.col.amount")} className="num">{r.balance > 0 ? t("adm.my.toCollect", { v: m(r.balance) }) : "—"}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <p className="muted ss-foot">{t("adm.ss.balanceFoot", { v: m(s.balance_due) })}</p>
          </>)}

        {sec("ss-sellers", { title: t("adm.ss.sellersToday"), icon: "sellers", summary: pills([{ label: t("adm.fit.ss.pill.sellers"), value: `${d.sellersActive}/${s.sellers.length}` }, { label: t("adm.fit.ss.pill.sales"), value: d.sellersCount }]),
          actions: link("sellers") && <button type="button" className="btn-xs" onClick={link("sellers")}>{t("adm.tab.sellers")} <Icon name="arrowRight" size={12} /></button> },
          !s.sellers.length ? <EmptyState compact icon="sellers" title={t("adm.ss.noSellersStore")} /> : (
            <div className="acc-scroll dense">
              <table className="adm-table adm-fit-table responsive">
                <thead><tr>{sth(sellersSorted, "name", t("adm.fit.ss.col.seller"))}{sth(sellersSorted, "terminal_code", t("adm.fit.ss.col.terminal"))}{sth(sellersSorted, "kind", t("adm.fit.ss.col.kind"))}{sth(sellersSorted, "today_count", t("adm.fit.ss.col.count"), "r")}{sth(sellersSorted, "today_total", t("adm.fit.ss.col.today"), "r")}</tr></thead>
                <tbody>
                  {sellersSorted.rows.map((v) => {
                    const onClick = link("sellers");
                    return (
                      <tr key={v.id} className={`${onClick ? "row-go" : ""} ${v.active ? "" : "off"}`} onClick={onClick} title={onClick ? t("adm.fit.ss.goSellers") : undefined}>
                        <td data-label={t("adm.fit.ss.col.seller")}><b>{v.name}</b> <span className="sel-code">{v.code}</span>{!v.active && <span className="adm-chip bad" style={{ marginLeft: 6 }}>{t("adm.stores.tills.status.inactive")}</span>}</td>
                        <td data-label={t("adm.fit.ss.col.terminal")}>{v.terminal_code || "—"}</td>
                        <td data-label={t("adm.fit.ss.col.kind")} className="muted">{sellerKind(v)}</td>
                        <td data-label={t("adm.fit.ss.col.count")} className="num">{v.today_count}</td>
                        <td data-label={t("adm.fit.ss.col.today")} className="num"><b><Money v={v.today_total} /></b></td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          ))}

        {sec("ss-recent", { title: t("adm.ss.recent"), icon: "receipt", summary: pills([{ label: t("adm.fit.ss.pill.sales"), value: s.recent.length }]),
          actions: link("possales") && s.recent.length > 0 && <button type="button" className="btn-xs" onClick={link("possales")}>{t("adm.my.seeAll")} <Icon name="arrowRight" size={12} /></button> },
          !s.recent.length ? <EmptyState compact icon="receipt" title={t("adm.ss.noRecent")} /> : (
            <div className="acc-scroll dense">
              <table className="adm-table adm-fit-table responsive">
                <thead><tr>{recentCols.map((c) => <SortTh key={c.header} col={c.sortKey} sort={recentSorted.sort} onSort={recentSorted.toggle} align={c.type === "money" ? "r" : ""}>{c.header}</SortTh>)}</tr></thead>
                <tbody>
                  {recentSorted.rows.map((r) => {
                    const onClick = link("possales");
                    return (
                      <tr key={r.id} className={`${onClick ? "row-go" : ""} ${r.status === "voided" ? "off" : ""}`} onClick={onClick} title={onClick ? t("adm.fit.ss.goSales") : undefined}>
                        <td data-label={t("adm.fit.ss.col.sale")}><b>{r.number}</b></td>
                        <td data-label={t("adm.fit.ss.col.when")} className="muted">{shortDate(r.created_at, lang)} {timeOf(r.created_at, lang)}</td>
                        <td data-label={t("adm.fit.ss.col.seller")}>{r.seller_code || "—"}</td>
                        <td data-label={t("adm.fit.ss.col.terminal")}>{r.terminal_code || "—"}</td>
                        <td data-label={t("adm.fit.ss.col.status")}>{r.status === "voided" ? <span className="adm-chip bad">{t("adm.my.voided")}</span> : r.delivered ? <span className="adm-chip ok">{t("adm.my.delivered")}</span> : <span className="adm-chip neutral">{t("adm.fit.ss.status.completed")}</span>}</td>
                        <td data-label={t("adm.fit.ss.col.total")} className="num"><b><Money v={r.total} /></b></td>
                        <td data-label={t("adm.fit.ss.col.balance")} className="num">{r.status !== "voided" && r.balance > 0 ? <Money v={r.balance} /> : "—"}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          ))}
       </div>
      {dt.render()}
    </div>
  );
  if (solo) {
    return (
      <div className="ss-one" ref={bodyRef}>
        <PageHeader title={t("adm.tab.storestatus")} subtitle={t("adm.ss.sub")} help={{ topic: "storestatus.what" }}
          meta={<Chip label={<Icon name="store" size={12} />} value={storeLabel} />}
          actions={<>{invoiceBtn}<button type="button" className="btn-xs" onClick={() => q.refresh()} disabled={q.refreshing} aria-label={t("adm.my.refresh")} title={t("adm.my.refresh")}><Icon name="refresh" size={13} /></button></>} />
        {body}
      </div>
    );
  }
  // Varias tiendas: cada una es una sección con su nombre; la primera arranca abierta.
  return (
    <Section title={storeLabel} icon="store" collapsible defaultOpen={first} className="ss-store-block" summary={<Chip label={t("adm.my.today")} value={m(s.today.total)} />}>
      <div ref={bodyRef}>{body}</div>
    </Section>
  );
}

/** Cabecera mientras la tienda carga o falla (con varias a la vista, el título lo pone la pantalla). */
function PageHeaderOrTitle({ solo, t }) {
  return solo ? <PageHeader title={t("adm.tab.storestatus")} subtitle={t("adm.ss.sub")} help={{ topic: "storestatus.what" }} /> : null;
}
