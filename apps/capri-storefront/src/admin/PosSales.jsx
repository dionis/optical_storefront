// Dónde se usa: pestaña «Ventas de tienda» de /admin. El vendedor ve las suyas;
// encargado y supervisor, las de sus tiendas; dueño y superadmin, todas (matriz
// de permisos acordada). Al pulsar una venta se abre su ficha (SaleDetailPanel):
// desde ahí se cobra el saldo, se entrega, se anula (o se pide anular) y se
// reimprimen documentos. Los importes vienen del servidor.
//
// Regla del dueño: la lista no se recorta. Cada venta lleva TODAS sus columnas
// (nº, fecha, tienda, punto de venta, vendedor, cliente, teléfono, marca, modelo,
// color, SKU, montura propia, receta, lentes, artículos, total, descuento,
// cobrado, saldo, prometida, entrega, bandeja, estado y, para quien puede verlo,
// costo real, comisión, ganancia y margen) y quien mira elige en «Columnas»
// cuáles ver (DataTable.jsx; de serie, las esenciales). El reporte PDF/Excel/CSV
// lleva exactamente las columnas visibles.
//
// Datos: la lista sale de GET /admin/pos/sales (filtros de caja: punto de venta,
// estado, saldo, número, cliente) y ya trae de quién fue y qué se vendió —
// cliente, teléfono, marca, modelo, color, SKU, montura propia, receta, lentes
// y artículos — leído de las tablas de origen, así que esas columnas se pintan
// sin esperar a nada. La segunda llamada, GET /admin/sales-analytics/sales
// (useSaleDetails), queda SOLO para la economía de la venta: costo, comisión,
// ganancia y margen, que viven en la analítica y solo las ve quien puede.
//
// F5 (6-dic-2026): migrada a src/admin/ui — PageHeader, KpiRow (ventas · total · por cobrar · anuladas), Section, DataTable
// en tarjeta móvil de 3 niveles (cliente · saldo · nº/fecha/estado), Badge de estado, Skeleton/ErrorState y useAdminQuery
// con `fresh`: la lista de ventas NO se sirve de la caché (regla T20, cobrar o anular la cambia al instante). Mismas
// columnas, mismos filtros, misma exportación y mismas llamadas; sin respuesta se pinta «—», nunca ceros.
// F10 (6-dic-2026): con el período global en un mes o rango PASADO, la cabecera lleva «Agregar ticket atrasado»
// (AddLateTicketButton.jsx): abre Nueva venta con el último día de ese mes. Ojo: esta lista NO filtra por el período global (pide
// las ventas más recientes de la tienda); el botón solo usa ese período para saber a qué mes agregar. Los meses no se congelan.
// ── Mapa del módulo (FD · 6-dic-2026 · F11b) ──
// Pantalla: pestaña `possales` (Ventas de tienda) · grupo Mi trabajo · todos los roles
// Lee: GET /admin/pos/context, /admin/pos/customers, /admin/pos/sales, /admin/sales-analytics/sales (rutas detectadas en
//      el código; las de lectura pasan por useAdminQuery/adminCache)
// Escribe: POST /admin/pos/sales/:id/restore (toda escritura invalida la caché por prefijo)
// Usa: DataTable.jsx, SaleDetailPanel.jsx, StoreFilter.jsx, adminApi.js, adminOrders.js, icons.jsx, posApi.js, ui.jsx,
//      ui/index.js y 3 más
// Estilos: sale-date.css, screens.css
// Lo usan: AdminDashboard.jsx, PendingBalances.jsx
import { useEffect, useMemo, useRef, useState } from "react";
import { useLang } from "../i18n/LanguageContext.jsx";
import Icon from "./icons.jsx";
import "./sale-date.css";
import { adminFetch } from "./adminApi.js";
import { money } from "./adminOrders.js";
import { listDeletedSales, posContext, restoreSale, searchCustomers } from "./posApi.js";
import { useFeedback } from "../components/Feedback.jsx";
import { Badge, ErrorState, KpiRow, Money, PageHeader, Section, useAdminQuery } from "./ui/index.js";
import { useDetail } from "./detail/DetailHost.jsx";
import { listCard, plainCard } from "./detail/StatKpi.jsx";
import DataTable, { tableSpecFrom } from "./DataTable.jsx";
import { useColumns } from "./useColumns.js";
import { useSalePanel } from "./SaleDetailPanel.jsx";
import { useStoreFilter } from "./StoreFilter.jsx";
import { usePeriodFilter } from "./periodStore.js";
import AddLateTicketButton from "./AddLateTicketButton.jsx";
import { periodMonth } from "./lateTicket.js";
import { todayYmd } from "./ui/dates.js";
import { ExportMenu } from "./ui.jsx";
import "./screens.css";

const DAY = 86400000;
const MAX_PAGES = 5;
const ymd = (ms) => { const d = new Date(ms); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };

/**
 * Añade a las ventas del POS la economía que solo existe en la analítica
 * (costo, comisión, ganancia, margen) leyendo /admin/sales-analytics/sales en
 * la ventana de fechas de la lista y uniendo por `sale_id`. Cliente, montura,
 * lentes y artículos NO se piden aquí: los trae ya /admin/pos/sales desde las
 * tablas de origen, y depender de la analítica para describir la venta era lo
 * que dejaba las columnas en blanco cuando `sale_fact` no tenía fila.
 *
 * Devuelve { map: Map<saleId, fila>, access, status:
 * "idle" | "loading" | "ok" | "partial" | "error" }. `access` dice si quien
 * mira puede ver esas cifras (`profit`, `commission`): sin eso no hay nada que
 * completar y no se avisa de nada. Las filas `limited` (de un compañero, solo
 * para cobrar) no se piden: el servidor no las daría.
 */
export function useSaleDetails(sales, { store = "", enabled = true } = {}) {
  const [state, setState] = useState({ map: new Map(), access: null, status: "idle" });
  useEffect(() => {
    const ids = (sales || []).filter((s) => s?.id && !s.limited).map((s) => s.id);
    if (!enabled || !ids.length) { setState({ map: new Map(), access: null, status: "ok" }); return undefined; }
    let on = true;
    setState((st) => ({ ...st, status: "loading" }));
    (async () => {
      const stamps = sales.map((s) => Date.parse(s.created_at)).filter(Number.isFinite);
      const from = ymd(Math.min(...stamps) - DAY);
      const to = ymd(Math.max(...stamps) + DAY);
      const want = new Set(ids);
      const map = new Map();
      let access = null;
      for (let page = 0; page < MAX_PAGES && want.size; page++) {
        const q = { from, to, page, voided: 1 };
        if (store) q.stores = store;
        const r = await adminFetch("/admin/sales-analytics/sales", { query: q });
        access = r.access || access;
        for (const row of r.sales || []) if (row.sale_id && want.has(row.sale_id)) { map.set(row.sale_id, row); want.delete(row.sale_id); }
        if (!r.has_more) break;
      }
      if (on) setState({ map, access, status: want.size ? "partial" : "ok" });
    })().catch(() => { if (on) setState({ map: new Map(), access: null, status: "error" }); });
    return () => { on = false; };
  }, [sales, store, enabled]);
  return state;
}

/**
 * La venta de la lista, lista para pintar. Lo que ya trae la venta manda: de
 * la fila de analítica (`d`, opcional) solo se toma la economía y, como
 * respaldo, lo descriptivo que la venta no traiga — una venta de la web o
 * cualquier fila sin esos campos.
 */
/** Lo que la venta tiene pendiente de completar, sin el anticipo (el saldo ya tiene su columna). */
const pendingOf = (s) => (s.status === "voided" ? [] : (s.missing || []).filter((k) => k !== "deposit"));

/**
 * Mezcla una fila de la lista de ventas con el detalle ya cargado de esa venta: lo que la lista trae manda y
 * el detalle completa lo que falta, para que el panel lateral abra sin parpadeo.
 */
export function mergeSaleDetails(s, d) {
  const pick = (mine, theirs) => (mine === undefined || mine === null ? theirs ?? null : mine);
  const row = {
    ...s,
    customer: pick(s.customer_name, pick(s.customer, d?.customer)),
    customer_phone: pick(s.customer_phone, d?.customer_phone),
    frame_brand: pick(s.frame_brand, d?.frame_brand),
    frame_model: pick(s.frame_model, d?.frame_model),
    frame_color: pick(s.frame_color, d?.frame_color),
    frame_sku: pick(s.frame_sku, d?.frame_sku),
    own_frame: Boolean(pick(s.own_frame, d?.own_frame)),
    has_rx: Boolean(pick(s.has_rx, d?.has_rx)),
    lens_summary: pick(s.lens_summary, d?.lens_summary),
    items: pick(s.items, d?.items),
  };
  if (!d) return row;
  return {
    ...row,
    // T18: «Costo» = solo materiales; la comisión del cobro ya no se suma.
    cost: d.waterfall ? d.waterfall.cogs : d.cost == null ? null : Number(d.cost) || 0,
    commission: d.commission ?? null,
    profit: d.profit ?? null,
    margin_pct: d.margin_pct ?? null,
  };
}

/**
 * Ventas eliminadas (ocultas) de la tienda elegida, para restaurarlas. Solo
 * dueño y superadmin (GET /admin/pos/sales?deleted=1, POST …/:id/restore;
 * backend lib/pos-sale-admin.ts). Restaurar la devuelve tal como estaba.
 */
function DeletedSales({ store, storeById, onRestored }) {
  const { t, lang } = useLang();
  const { toast, confirm } = useFeedback();
  const [rows, setRows] = useState(null);
  const [busy, setBusy] = useState(false);
  const [tick, setTick] = useState(0);
  useEffect(() => {
    let on = true;
    setRows(null);
    listDeletedSales(store || undefined).then((r) => on && setRows(r.sales || [])).catch(() => on && setRows([]));
    return () => { on = false; };
  }, [store, tick]);
  const fmt = (v) => (v ? new Date(v).toLocaleString(lang === "en" ? "en-US" : "es-US", { dateStyle: "medium", timeStyle: "short" }) : "—");
  const reasonText = (r) => {
    const [code, ...rest] = String(r || "").split(": ");
    const known = ["duplicate", "test", "wrong_store", "entered_by_mistake", "other"].includes(code);
    return [known ? t(`adm.sd.del.reason.${code}`) : code, rest.join(": ")].filter(Boolean).join(" · ");
  };
  const restore = async (s) => {
    if (!(await confirm({ title: t("adm.pos.sales.restoreConfirm", { n: s.number }), message: t("adm.pos.sales.restoreBody") }))) return;
    setBusy(true);
    try {
      await restoreSale(s.id);
      toast({ tone: "success", title: t("adm.pos.sales.restored", { n: s.number }) });
      setTick((n) => n + 1);
      onRestored?.();
    } catch (e) { toast({ tone: "error", title: t(e?.reason ? `adm.err.pos.${e.reason}` : "adm.err.pos.generic") }); }
    finally { setBusy(false); }
  };
  if (rows === null) return <p className="adm-sub">{t("adm.pos.sales.deletedLoading")}</p>;
  if (!rows.length) return <p className="adm-sub">{t("adm.pos.sales.deletedEmpty")}</p>;
  return (
    <div className="adm-table-wrap">
      <table className="adm-table responsive">
        <thead><tr><th>{t("adm.pos.sales.number")}</th><th>{t("adm.pos.sales.when")}</th><th>{t("adm.tbl.store")}</th><th>{t("adm.tbl.customer")}</th><th className="r">{t("adm.pos.price.total")}</th><th>{t("adm.pos.sales.deletedAt")}</th><th>{t("adm.pos.sales.deletedReason")}</th><th /></tr></thead>
        <tbody>
          {rows.map((s) => (
            <tr key={s.id}>
              <td data-label={t("adm.pos.sales.number")}><b>{s.number}</b></td>
              <td data-label={t("adm.pos.sales.when")}>{fmt(s.created_at)}</td>
              <td data-label={t("adm.tbl.store")}>{storeById.get(s.establishment_id)?.code || ""}</td>
              <td data-label={t("adm.tbl.customer")}>{s.customer_name || ""}</td>
              <td data-label={t("adm.pos.price.total")} className="r">{money(s.total, "usd", lang)}</td>
              <td data-label={t("adm.pos.sales.deletedAt")}>{fmt(s.deleted_at)}</td>
              <td data-label={t("adm.pos.sales.deletedReason")}>{reasonText(s.delete_reason)}</td>
              <td><button type="button" className="btn-sm" disabled={busy} onClick={() => restore(s)}><Icon name="undo" size={13} /> {t("adm.pos.sales.restore")}</button></td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** El servidor entrega, como mucho, las 50 ventas más recientes de GET /admin/pos/sales (límite por omisión de la ruta). */
const SERVER_CAP = 50;

/** Props: `me` (GET /admin/team/me) para el filtro de tienda global; sin él se deduce del contexto del POS.
 *  `params.number` (de la URL, `?tab=possales&number=Op2-000147`) precarga el filtro por número y abre esa
 *  venta: es el enlace que llevan los avisos por correo (p. ej. «anulación solicitada»). */
export default function PosSales({ me, params, go = null }) {
  const { t, lang } = useLang();
  const [ctx, setCtx] = useState(null);
  const [ctxFailed, setCtxFailed] = useState(false);
  const linkedNumber = String(params?.number || "").trim();
  const [f, setF] = useState({ terminal: "", with_balance: false, status: "", number: linkedNumber });
  // La tienda la decide el filtro global del panel (StoreFilter); la online no tiene ventas de mostrador.
  const who = me || (ctx ? { is_admin: ctx.is_admin, role: ctx.role } : undefined);
  const { storeId, isAll, isWeb } = useStoreFilter(who);
  const store = isAll || isWeb ? "" : storeId;
  const per = usePeriodFilter();
  const pastMonth = periodMonth(per.period, per.from, per.to);
  const [custQ, setCustQ] = useState("");
  const [custHits, setCustHits] = useState([]);
  const [customer, setCustomer] = useState(null);
  // Dueño y superadmin: ver las ventas eliminadas para restaurarlas.
  const [showDeleted, setShowDeleted] = useState(false);
  const isAdmin = Boolean(ctx?.is_admin);
  const q = useAdminQuery("/admin/pos/sales", { params: { store, terminal: f.terminal, with_balance: f.with_balance ? 1 : "", status: f.status, number: f.number.trim(), customer: customer?.id }, enabled: Boolean(ctx), fresh: true });
  const sales = useMemo(() => q.data?.sales || [], [q.data]);
  const noData = !q.data; // sin respuesta (carga o fallo): «—», nunca ceros
  // La ficha de la venta (cajón lateral): abrirla no cambia la lista; cobrar/entregar/anular la refresca.
  const dt = useDetail({ me: who, go });
  const sp = useSalePanel({ me: who, ctx, onChanged: () => q.refresh() });
  // Llegó por enlace con número: en cuanto la lista trae esa venta, se abre su ficha (una sola vez).
  const openedLink = useRef("");
  useEffect(() => {
    if (!linkedNumber || openedLink.current === linkedNumber) return;
    const hit = sales.find((s) => String(s.number) === linkedNumber);
    if (hit) { openedLink.current = linkedNumber; sp.open(hit.id); }
  }, [linkedNumber, sales, sp]);

  useEffect(() => { posContext().then(setCtx).catch(() => setCtxFailed(true)); }, []);
  // Cambiar de tienda suelta el punto de venta: el anterior es de otra tienda.
  useEffect(() => { setF((x) => (x.terminal ? { ...x, terminal: "" } : x)); }, [store]);
  useEffect(() => {
    if (custQ.trim().length < 2) { setCustHits([]); return undefined; }
    const h = setTimeout(() => searchCustomers(custQ).then((r) => setCustHits(r.customers || [])).catch(() => setCustHits([])), 300);
    return () => clearTimeout(h);
  }, [custQ]);

  const storeById = useMemo(() => new Map((ctx?.stores || []).map((s) => [s.id, s])), [ctx]);
  const terminals = store ? storeById.get(store)?.terminals || [] : (ctx?.stores || []).flatMap((s) => s.terminals);
  const termById = useMemo(() => new Map((ctx?.stores || []).flatMap((s) => s.terminals.map((x) => [x.id, x]))), [ctx]);
  const set = (k) => (e) => setF((x) => ({ ...x, [k]: e.target.type === "checkbox" ? e.target.checked : e.target.value }));

  // La economía de la venta (costo, comisión, ganancia, margen) es lo único que sigue llegando de la analítica.
  const details = useSaleDetails(sales, { store });
  const rows = useMemo(() => sales.map((s) => mergeSaleDetails(s, details.map.get(s.id))), [sales, details.map]);
  const hasEcon = rows.some((r) => r.cost != null || r.profit != null);
  const hasCommission = rows.some((r) => r.commission != null);
  // Solo quien puede ver esas cifras necesita saber si se pudieron completar.
  const econVisible = Boolean(details.access?.profit || details.access?.commission);

  // Resumen ejecutivo del acordeón: cuántas, cuánto y cuánto queda por cobrar (las anuladas aparte).
  const sums = useMemo(() => {
    const live = rows.filter((s) => s.status !== "voided");
    const sum = (k) => Math.round(live.reduce((a, s) => a + (Number(s[k]) || 0), 0) * 100) / 100;
    const total = sum("total");
    const profit = hasEcon ? sum("profit") : null;
    return {
      n: live.length, voided: rows.length - live.length,
      total, discount: sum("discount"), paid: sum("paid"), balance: sum("balance"),
      cost: hasEcon ? sum("cost") : null, profit, margin_pct: hasEcon && total > 0 ? Math.round((profit / total) * 1000) / 10 : null,
      commission: hasCommission ? sum("commission") : null,
    };
  }, [rows, hasEcon, hasCommission]);
  const fmtWhen = (v) => (v ? new Date(v).toLocaleString(lang === "en" ? "en-US" : "es-US", { dateStyle: "short", timeStyle: "short" }) : "");
  const statusText = (s) => (s.status === "voided" ? t("adm.pos.sales.st.voided") : s.delivered_at ? t("adm.pos.sales.st.delivered") : t("adm.pos.sales.st.completed"));
  const storeCode = (s) => storeById.get(s.establishment_id)?.code || "";
  // Todas las columnas de una venta; `essential` es lo de serie, el resto se enciende en «Columnas».
  const baseCols = useMemo(() => [
    { key: "number", header: t("adm.pos.sales.number"), essential: true, width: 12, render: (s) => <b>{s.number}</b> },
    { key: "created_at", header: t("adm.pos.sales.when"), type: "datetime", essential: true, width: 16 },
    // Cuándo se escribió en el sistema (dueño, 19-nov-2026): «venta del día» o «actualización» (registrada después con la fecha de la venta).
    {
      key: "recorded_at", header: t("adm.sdt.col.recorded"), essential: true, width: 16,
      get: (s) => (s.backdated ? `${t("adm.sdt.kind.update")} · ${fmtWhen(s.recorded_at)}` : t("adm.sdt.kind.day")),
      sortValue: (s) => s.recorded_at || s.created_at,
      render: (s) => (s.backdated
        ? <span className="sdt-recorded is-back" title={t("adm.sdt.flagHint", { recorded: fmtWhen(s.recorded_at) })}><Icon name="clock" size={12} /> {t("adm.sdt.kind.update")}<small> · {fmtWhen(s.recorded_at)}</small></span>
        : <span className="sdt-recorded">{t("adm.sdt.kind.day")}</span>),
    },
    { key: "store", header: t("adm.tbl.store"), get: storeCode, hiddenByDefault: !isAll, width: 8 },
    { key: "terminal", header: t("adm.pos.terminal"), get: (s) => termById.get(s.terminal_id)?.code || "", hiddenByDefault: true, width: 8 },
    { key: "seller_code", header: t("adm.pos.sales.seller"), essential: true, width: 8 },
    { key: "customer", header: t("adm.tbl.customer"), essential: true, width: 22, render: (s) => s.customer || <span className="muted">{t("adm.pos.missing.noName")}</span> },
    { key: "customer_phone", header: t("adm.tbl.phone"), hiddenByDefault: true, width: 14 },
    { key: "frame_brand", header: t("adm.rpt.col.brand"), get: (s) => s.frame_brand || (s.own_frame ? t("adm.rpt.ownFrame") : ""), essential: true, width: 14 },
    { key: "frame_model", header: t("adm.rpt.col.model"), essential: true, width: 18 },
    { key: "frame_color", header: t("adm.rpt.col.color"), hiddenByDefault: true, width: 12 },
    { key: "frame_sku", header: t("adm.tbl.sku"), hiddenByDefault: true, width: 14, cls: () => "muted" },
    { key: "own_frame", header: t("adm.tbl.ownFrame"), type: "bool", hiddenByDefault: true, width: 8, align: "c" },
    { key: "has_rx", header: t("adm.tbl.rx"), type: "bool", hiddenByDefault: true, width: 8, align: "c" },
    { key: "lens", header: t("adm.tbl.lenses"), get: (s) => (s.lens_summary ? (lang === "en" ? s.lens_summary.en : s.lens_summary.es) || "" : ""), hiddenByDefault: true, width: 26 },
    { key: "items", header: t("adm.tbl.items"), hiddenByDefault: true, width: 36 },
    { key: "total", header: t("adm.pos.price.total"), type: "money", essential: true, width: 11 },
    { key: "discount", header: t("adm.tbl.discount"), type: "money", hiddenByDefault: true, width: 10, render: (s) => (Number(s.discount) > 0 ? `−${money(s.discount, "usd", lang)}` : null), cls: () => "muted" },
    { key: "paid", header: t("adm.tbl.paid"), type: "money", hiddenByDefault: true, width: 11 },
    { key: "balance", header: t("adm.pos.pay.balance"), type: "money", essential: true, width: 11, render: (s) => (s.balance > 0 ? <b className="pos-due">{money(s.balance, "usd", lang)}</b> : null), cls: (s) => (s.balance > 0 ? "neg" : "muted") },
    { key: "promised_on", header: t("adm.tbl.promised"), type: "date", hiddenByDefault: true, width: 11 },
    { key: "delivery", header: t("adm.tbl.delivery"), get: (s) => (s.delivery ? t(s.delivery === "ship" ? "adm.tbl.delivery.ship" : "adm.tbl.delivery.pickup") : ""), hiddenByDefault: true, width: 12 },
    { key: "tray", header: t("adm.tbl.tray"), hiddenByDefault: true, width: 9 },
    ...(hasEcon ? [
      { key: "cost", header: t("adm.tbl.cost"), type: "money", hiddenByDefault: true, width: 11 },
      { key: "profit", header: t("adm.tbl.profit"), type: "money", hiddenByDefault: true, width: 11, cls: (s) => (s.profit == null ? "" : Number(s.profit) < 0 ? "neg" : "pos") },
      { key: "margin_pct", header: t("adm.tbl.margin"), type: "pct", hiddenByDefault: true, width: 8 },
    ] : []),
    ...(hasCommission ? [{ key: "commission", header: t("adm.tbl.commission"), type: "money", hiddenByDefault: true, width: 11 }] : []),
    {
      key: "status", header: t("adm.pos.sales.status"), type: "chip", essential: true, width: 12,
      get: statusText, sortValue: (s) => (s.status === "voided" ? 2 : s.delivered_at ? 1 : 0),
      tone: (s) => (s.status === "voided" ? "bad" : s.delivered_at ? "ok" : "neutral"),
      render: (s) => (
        <>
          <Badge tone={s.status === "voided" ? "bad" : s.delivered_at ? "ok" : "neutral"} dot>{statusText(s)}</Badge>
          {s.void_requested_at && s.status !== "voided" ? <small className="pos-flag"> {t("adm.pos.sales.st.voidAsked")}</small> : null}
          {/* Registrada con datos pendientes (sin contar el saldo, que tiene su columna). */}
          {pendingOf(s).length ? <small className="pos-flag pos-flag-missing" title={pendingOf(s).map((k) => t(`adm.pos.missing.${k}`)).join(" · ")}> {t("adm.pos.missing.flag", { n: pendingOf(s).length })}</small> : null}
          {/* Registrada después, con la fecha del día en que se vendió (lib/sale-date.ts). */}
          {s.backdate ? <small className="pos-flag" title={t("adm.sdt.flagHint", { recorded: fmtWhen(s.backdate.recorded_at) })}> {t("adm.sdt.flag")}</small> : null}
        </>
      ),
      text: (s) => `${statusText(s)}${s.void_requested_at && s.status !== "voided" ? ` · ${t("adm.pos.sales.st.voidAsked")}` : ""}${pendingOf(s).length ? ` · ${t("adm.pos.missing.flag", { n: pendingOf(s).length })}` : ""}`,
    },
  ], [t, lang, isAll, termById, storeById, hasEcon, hasCommission]); // eslint-disable-line react-hooks/exhaustive-deps
  // Tarjeta móvil de 3 niveles: título = cliente, cifra clave = saldo, el resto es meta.
  const LEVEL = { customer: 1, balance: 2 };
  const cols = useMemo(() => baseCols.map((c) => ({ ...c, level: LEVEL[c.key] ?? 3 })), [baseCols]); // eslint-disable-line react-hooks/exhaustive-deps
  const columns = useColumns("pos-sales", cols);
  const totals = { total: sums.total, discount: sums.discount || null, paid: sums.paid, balance: sums.balance || null, cost: sums.cost, profit: sums.profit, margin_pct: sums.margin_pct, commission: sums.commission };

  // El reporte (PDF, Excel, CSV) lleva las columnas visibles, ni una más ni una menos.
  const report = () => {
    const st = store ? storeById.get(store) : null;
    const scopeName = st ? st.name || st.code : isWeb ? t("adm.rpt.web") : t("adm.rpt.allStores");
    const m = (v) => money(v, "usd", lang);
    return {
      title: t("adm.rpt.salesTitle", { store: scopeName }),
      subtitle: t("adm.tab.possales"),
      store: st ? { code: st.code, name: st.name, color: st.color, address: st.address, phone: st.phone } : null,
      scope: st ? undefined : scopeName,
      kpis: [
        { label: t("adm.pos.price.total"), value: m(sums.total), raw: sums.total, sub: t("adm.ex.so.rows", { n: sums.n }) },
        { label: t("adm.tbl.paid"), value: m(sums.paid), raw: sums.paid },
        { label: t("adm.pos.pay.balance"), value: m(sums.balance), raw: sums.balance, neg: sums.balance > 0 },
        sums.discount > 0 ? { label: t("adm.tbl.discount"), value: m(sums.discount), raw: sums.discount } : null,
        hasEcon ? { label: t("adm.tbl.cost"), value: m(sums.cost), raw: sums.cost } : null,
        hasEcon ? { label: t("adm.tbl.profit"), value: m(sums.profit), raw: sums.profit, neg: sums.profit < 0 } : null,
        hasCommission ? { label: t("adm.tbl.commission"), value: m(sums.commission), raw: sums.commission } : null,
      ],
      tables: [tableSpecFrom(cols, columns.keys, rows, totals, { title: t("adm.scr.sales"), totalsLabel: t("adm.tbl.total"), empty: t("adm.pos.sales.empty"), main: true, rowCls: (r) => (r.status === "voided" ? "voided" : ""), lang, t })],
      landscape: true, lang, t,
      filename: `ventas-tienda-${st?.code || "all"}-${new Date().toISOString().slice(0, 10)}`,
    };
  };

  // F15 · las cuatro tarjetas listan las ventas que esta pantalla ya tiene en memoria. El servidor entrega las 50 más recientes (tope fijo, sin «hay más»):
  // si llegan 50 no se sabe si faltan, así que la cifra es la de esa lista y NO hay desglose (se dice en su porqué). Con menos de 50 la lista está entera.
  const live = rows.filter((x) => x.status !== "voided");
  const owing = live.filter((x) => Number(x.balance) > 0);
  const voidedRows = rows.filter((x) => x.status === "voided");
  const capped = sales.length >= SERVER_CAP;
  const dCtx = `${isAll || isWeb ? t("adm.ex.scope.all") : (storeById.get(store)?.name || "")} · ${t("adm.d.ctx.screen")}`.replace(/^ · /, "");
  const saleCard = (id, title, figure, list, o) => {
    const base = { id, icon: id === "n" ? "receipt" : id === "t" ? "dollar" : id === "b" ? "wallet" : "close", title, figure, context: dCtx };
    if (capped) return plainCard(dt, { ...base, how: o.how, why: t("adm.d.why.ps.cap", { n: SERVER_CAP }) });
    const key = o.valueKey || "total";
    return listCard(dt, {
      ...base, how: o.how, raw: o.raw, count: o.count, figures: o.figures, rows: list, rowKey: (x) => x.id, listTitle: t("adm.scr.sales"), emptyTitle: t("adm.pos.sales.empty"),
      cols: [
        { key: "n", label: t("adm.pos.sales.number"), cell: (x) => <b>{x.number}</b> },
        { key: "w", label: t("adm.pos.sales.when"), cell: (x) => fmtWhen(x.created_at) },
        { key: "c", label: t("adm.tbl.customer"), cell: (x) => x.customer || "—" },
        { key: "v", label: title, align: "r", cell: (x) => (o.count ? statusText(x) : <Money v={Number(x[key]) || 0} />) },
      ],
    });
  };

  if (ctxFailed && !ctx) return <div className="adm-section"><ErrorState error={new Error("adm.err.pos.generic")} onRetry={() => { setCtxFailed(false); posContext().then(setCtx).catch(() => setCtxFailed(true)); }} /></div>;

  return (
    <div className="adm-section pos">
      <PageHeader title={t("adm.tab.possales")} icon="receipt" subtitle={ctx && !ctx.is_admin && ctx.role === "seller" ? t("adm.pos.sales.subSeller") : t("adm.pos.sales.sub")}
        actions={pastMonth && pastMonth < todayYmd().slice(0, 7) ? <AddLateTicketButton me={who} go={go} month={pastMonth} storeId={store} from={{ tab: "possales" }} /> : null} />
      <KpiRow loading={!ctx || q.loading} dim={q.dim} more={false} label={t("adm.tab.possales")} items={[
        { key: "n", label: t("adm.scr.count"), value: noData ? "—" : sums.n, ...(noData ? {} : saleCard("n", t("adm.scr.count"), String(sums.n), live, { raw: sums.n, count: "adm.d.unit.sales", figures: live.map(() => 1), how: t("adm.d.how.ps.count") })) },
        { key: "t", label: t("adm.scr.total"), value: noData ? "—" : money(sums.total, "usd", lang), size: "lg", ...(noData ? {} : saleCard("t", t("adm.scr.total"), money(sums.total, "usd", lang), live, { raw: sums.total, figures: live.map((s) => s.total), how: t("adm.d.how.ps.total") })) },
        { key: "b", label: t("adm.scr.balance"), value: noData ? "—" : money(sums.balance, "usd", lang), tone: !noData && sums.balance > 0 ? "warn" : "none", ...(noData ? {} : saleCard("b", t("adm.scr.balance"), money(sums.balance, "usd", lang), owing, { raw: sums.balance, figures: owing.map((s) => s.balance), valueKey: "balance", how: t("adm.d.how.ps.balance") })) },
        { key: "v", label: t("adm.scr.voided"), value: noData ? "—" : sums.voided, ...(noData ? {} : saleCard("v", t("adm.scr.voided"), String(sums.voided), voidedRows, { raw: sums.voided, count: "adm.d.unit.sales", figures: voidedRows.map(() => 1), how: t("adm.d.how.ps.voided") })) },
      ]} />
      {dt.render()}
      {q.status === "error" && <ErrorState error={q.error} onRetry={q.retry} />}
      {q.stale && <ErrorState stale compact error={q.error} onRetry={q.retry} />}
      <div className="adm-card pos-filters">
        {/* Filtrar por punto de venta solo tiene sentido si hay más de uno (un vendedor tiene el suyo fijo). */}
        {terminals.length > 1 && (
          <select value={f.terminal} onChange={set("terminal")} aria-label={t("adm.pos.terminal")} title={t("adm.pos.terminal")}>
            <option value="">{t("adm.pos.sales.allTerminals")}</option>
            {terminals.map((x) => <option key={x.id} value={x.id}>{x.code}</option>)}
          </select>
        )}
        <select value={f.status} onChange={set("status")} aria-label={t("adm.pos.sales.status")} title={t("adm.pos.sales.status")}>
          <option value="">{t("adm.pos.sales.anyStatus")}</option>
          <option value="completed">{t("adm.pos.sales.st.completed")}</option>
          <option value="voided">{t("adm.pos.sales.st.voided")}</option>
        </select>
        <label className="pos-check"><input type="checkbox" checked={f.with_balance} onChange={set("with_balance")} /> {t("adm.pos.sales.withBalance")}</label>
        <input value={f.number} onChange={set("number")} placeholder={t("adm.pos.sales.number")} aria-label={t("adm.pos.sales.number")} />
        {isAdmin && (
          <button type="button" className={`btn-sm ${showDeleted ? "primary" : ""}`} aria-pressed={showDeleted} title={t("adm.pos.sales.showDeletedHint")} onClick={() => setShowDeleted((v) => !v)}>
            <Icon name={showDeleted ? "receipt" : "trash"} size={13} /> {showDeleted ? t("adm.pos.sales.back") : t("adm.pos.sales.showDeleted")}
          </button>
        )}
        <div className="pos-cust-filter">
          {customer ? (
            <span className="pos-picked">{[customer.first_name, customer.last_name].filter(Boolean).join(" ")} <button type="button" className="btn-xs" onClick={() => setCustomer(null)} aria-label={t("adm.ord.clear")}><Icon name="close" size={12} /></button></span>
          ) : (
            <input value={custQ} onChange={(e) => setCustQ(e.target.value)} placeholder={t("adm.pos.sales.customer")} aria-label={t("adm.pos.sales.customer")} />
          )}
          {custHits.length > 0 && !customer && (
            <ul className="pos-hits">
              {custHits.map((c) => <li key={c.id}><button type="button" onClick={() => { setCustomer(c); setCustQ(""); setCustHits([]); }}><b>{[c.first_name, c.last_name].filter(Boolean).join(" ")}</b> <small className="muted">{c.phone}</small></button></li>)}
            </ul>
          )}
        </div>
      </div>
      {isAdmin && showDeleted && (
        <Section title={t("adm.pos.sales.showDeleted")} icon="trash" level={3}>
          <DeletedSales store={store} storeById={storeById} onRestored={() => q.refresh()} />
        </Section>
      )}
      <Section title={t("adm.scr.sales")} icon="receipt" level={3} flush>
        <DataTable
          id="pos-sales" cols={cols} columns={columns} rows={rows} rowKey="id" totals={totals} totalsLabel={t("adm.tbl.total")}
          defaultSort={{ key: "created_at", dir: "desc" }} loading={q.loading} skeleton refreshing={q.dim} cards emptyText={t("adm.pos.sales.empty")} emptyIcon="receipt"
          onRowClick={(s) => sp.open(s.id)} rowTitle={t("adm.sd.openHint")} activeKey={sp.saleId} rowClass={(s) => (s.status === "voided" ? "muted" : "")}
          dense pageSize={15} pageSizes={[15, 25, 50, 100]}
          right={<ExportMenu title={t("adm.tab.possales")} name="ventas-tienda" report={report} />}
        >
          {econVisible && details.status === "loading" && <span className="dt-loading">{t("adm.tbl.completing")}</span>}
          {econVisible && (details.status === "partial" || details.status === "error") && <span className="dt-loading" title={t("adm.tbl.partial")}>{t("adm.tbl.partial")}</span>}
        </DataTable>
      </Section>
      {sp.panel}
    </div>
  );
}
