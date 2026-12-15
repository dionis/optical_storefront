// Dónde se usa: pestaña «Resultado por tienda» de /admin (E13): costos fijos,
// variables y compartidos de cada tienda, el resultado del mes con el punto de
// equilibrio, las comisiones por vendedor y la liquidación con las tiendas que
// no son propias (HU-33, HU-34, HU-90 a HU-97). Con el privilegio «Ver costos»
// se lee; con «Gestionar costos» se edita.
//
// NO tiene filtros propios: la tienda y el período salen de la barra de
// filtros GLOBAL del panel (GlobalFilterBar.jsx → useStoreFilter +
// usePeriodFilter) y PDF · Excel · CSV se registran en esa misma barra
// (useRegisterExport). El resultado es MENSUAL: del período elegido se toma su
// mes (el del final del rango), así que «Hoy» y «Mes» del mismo mes enseñan el
// mismo resultado — se dice en la pastilla del mes para que no parezca que el
// filtro no hace nada. Cambiar de tienda o de mes vuelve a pedir el resultado
// y los costos (el resultado llega con todas las tiendas y aquí se acota a la
// elegida: la ruta /admin/store-costs/pnl no toma tienda).
//
// F4 (5-dic-2026): la tabla del resultado es la CASCADA ÚNICA del panel (ui/Waterfall.jsx), la misma que el Estado
// mensual y Rentabilidad: venta bruta → impuesto → ingreso neto → costo de lo vendido → ganancia bruta → comisiones
// y reglas % (la reserva) → gastos variables → margen de contribución → gastos fijos del mes → resultado del mes.
// Las cifras salen de `waterfall` (por tienda y total) tal cual las manda el servidor; los campos viejos del
// resultado (`contribution`, `result`, `payment_fees`) NO restaban la reserva ni los variables manuales y ya no se
// leen (el punto de equilibrio y el desglose de gastos fijos y propios/compartidos siguen siendo los de antes).
// Cada costo de lo vendido abre su «Desglose del costo» (CostBreakdown) y la banda «Cuadra ✔» (ReconcileBand) juzga
// el mismo mes.
//
// F5 · P1 (6-dic-2026): «Ver de dónde sale» volvió a TODAS las cifras. El desglose (PnlBreakdown.jsx, ruta
// /admin/store-costs/breakdown) ya habla la cascada: sus cifras son las de esta tabla y las del Estado mensual, al
// centavo. Se abre desde las cinco tarjetas (Ingreso neto, Ganancia bruta, Margen de contribución, Resultado, Punto de
// equilibrio), desde CADA celda de la tabla (la de una tienda abre el desglose de esa tienda; la del total, el de lo
// que se ve) y desde «Ver el desglose de…». Qué pestaña abre cada fila lo decide `tabOfRow` (pnlBreakdownModel.js).
// F13b (6-dic-2026): el desglose se abre en la ventana de detalle ESTÁNDAR (PnlBreakdown ya es un <DetailModal>), no en un panel propio:
// las cinco tarjetas llevan el indicio «ver detalle» y `onOpen`, como las del Ejecutivo. Mismo desglose, mismas cifras.
// F11 (6-dic-2026): la cascada de costos va plegada (se recuerda); «Guardar» del formulario de costo en una barra pegada abajo.
// ── Mapa del módulo (FD · 6-dic-2026 · F11b) ──
// Pantalla: pestaña `storecosts` (Resultado por tienda) · grupo Tiendas · dueño y superadmin; cualquier rol con
//           privilegio costs.view o costs.manage
// Lee: GET /admin/pos/context, /admin/store-costs, /admin/store-costs/pnl (rutas detectadas en el código; las de lectura
//      pasan por useAdminQuery/adminCache)
// Escribe: DELETE /admin/store-costs/:id, POST /admin/store-costs, POST /admin/store-costs/:id (toda escritura invalida
//          la caché por prefijo)
// Usa: CostBreakdown.jsx, CostNameInput.jsx, DataTable.jsx, GlobalFilterBar.jsx, PnlBreakdown.jsx, Reconcile.jsx,
//      SortTh.jsx, StoreFilter.jsx, adminApi.js y 10 más
// Estilos: pnl-breakdown.css, screens.css
// Lo usan: AdminDashboard.jsx
// Regla: Resultado por tienda con la cascada única; reserva para devoluciones 3 % como regla de porcentaje del dueño (no
//        es una partida manual).
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useLang } from "../i18n/LanguageContext.jsx";
import { useFeedback } from "../components/Feedback.jsx";
import Icon from "./icons.jsx";
import { money } from "./adminOrders.js";
import { adminFetch } from "./adminApi.js";
import { posContext } from "./posApi.js";
import { useStoreFilter } from "./StoreFilter.jsx";
import { usePeriodFilter } from "./periodStore.js";
import { menuHandlers, useRegisterExport } from "./GlobalFilterBar.jsx";
import DataTable, { tableSpecFrom } from "./DataTable.jsx";
import { useColumns } from "./useColumns.js";
import { useSortable } from "./useSortable.js";
import SortTh from "./SortTh.jsx";
import CostBreakdown from "./CostBreakdown.jsx";
import { ReconcileBand, canSeeReconcile } from "./Reconcile.jsx";
import { ActionBar, Chip, KpiRow, Money, PageHeader, Pct, Section, Skeleton, ErrorState, Waterfall, fmtAcc, fmtPct, cascadeRows } from "./ui/index.js";
import PnlBreakdown from "./PnlBreakdown.jsx";
import { todayYmd } from "./ui/dates.js";
import ExplainFigure from "./ui/ExplainFigure.jsx";
import { STORE_CELL_ROWS, storeCellExplain, whyBlockOf } from "./accountingModel.js";
import { BREAKDOWN_TABS, tabOfRow } from "./pnlBreakdownModel.js";
import CostNameInput from "./CostNameInput.jsx";
import "./screens.css";
import "./pnl-breakdown.css";

const CATEGORIES = ["rent", "maintenance", "utilities", "salaries", "insurance", "licenses", "subscriptions", "equipment", "supplies", "shipping", "repairs", "remakes", "accounting", "other"];
// Every frequency the server accepts (lib/store-costs.ts, «Reglas y comisiones»): a weekly or
// daily item opened here showed a raw key and a select that silently read «Mensual» (QA v2).
const FREQS = ["daily", "weekly", "biweekly", "monthly", "quarterly", "annual", "one_time"];
const errKey = (e) => (e?.reason ? `adm.err.pos.${e.reason}` : "adm.err.pos.generic");
const thisMonth = () => new Date().toISOString().slice(0, 7);
const EMPTY = { establishment_id: "", kind: "fixed", category: "rent", description: "", amount: "", frequency: "monthly", amortize_months: "", starts_on: `${thisMonth()}-01`, ends_on: "", vendor: "", notes: "", allocation: { method: "sales", shares: {} }, attachment: null };

const fileToDataUrl = (file) => new Promise((resolve, reject) => { const r = new FileReader(); r.onload = () => resolve(String(r.result)); r.onerror = reject; r.readAsDataURL(file); });

/** Último día del mes «YYYY-MM» (para el desglose del costo del mes). */
const monthEnd = (ym) => { const [y, mo] = String(ym).split("-").map(Number); return `${ym}-${String(new Date(Date.UTC(y, mo, 0)).getUTCDate()).padStart(2, "0")}`; };

/**
 * Pantalla de pestaña `storecosts` (Resultado por tienda). Props: me, go. El contexto, los datos y las reglas
 * están en la cabecera de este archivo.
 */
export default function StoreCosts({ me, go = null }) {
  const { t, lang } = useLang();
  const { toast, confirm } = useFeedback();
  const [ctx, setCtx] = useState(null);
  // Período global del panel → el MES que se lee (el del final del período).
  const { to: periodTo, from: periodFrom, label: periodLabel } = usePeriodFilter();
  const month = String(periodTo || "").slice(0, 7) || thisMonth();
  const [pnl, setPnl] = useState(null);
  const [items, setItems] = useState([]);
  const [state, setState] = useState("loading");
  const [form, setForm] = useState(null); // EMPTY o el costo en edición (con id)
  // Todos los costos (de todas las tiendas que se pueden ver): el autocompletado y «también en otras tiendas».
  const [allItems, setAllItems] = useState([]);
  // Tienda(s) a las que se aplica el costo nuevo o el cambio: id → true.
  const [alsoIn, setAlsoIn] = useState({});
  // Desglose abierto: { tab, store } (store = id de la tienda de la columna, o null = lo que se ve); null = cerrado.
  const [brk, setBrk] = useState(null);
  const canManage = !me || me.is_admin !== false || (me.privileges || []).includes("costs.manage");
  const isAdmin = !me || me.is_admin !== false;
  const m = (v) => (v === null || v === undefined ? "—" : money(v, "usd", lang));
  // Tienda del filtro global del panel: acota los costos (?store=) y la columna
  // del resultado. La online no tiene costos de tienda: se enseña el negocio.
  const who = me || (ctx ? { is_admin: ctx.is_admin, role: ctx.role } : undefined);
  // Con la web llevada como una tienda del panel (tipo «Tienda online»), sus
  // costos son los de esa tienda: `establishmentId` es su id real.
  const { isWeb, establishmentId } = useStoreFilter(who);
  const storeOnly = establishmentId;

  useEffect(() => { posContext().then(setCtx).catch(() => setCtx({ stores: [] })); }, []);
  // Cada cambio de mes o de tienda vuelve a pedir las dos lecturas (y se
  // descarta la respuesta de una petición que ya quedó vieja). El contador
  // cubre también la relectura tras guardar o borrar, que no pasa por la
  // limpieza del efecto: solo la última petición pinta.
  const loadSeq = useRef(0);
  const load = useCallback(() => {
    const seq = ++loadSeq.current;
    let cancelled = false;
    setState("loading");
    Promise.all([
      adminFetch(`/admin/store-costs/pnl?month=${month}`).catch(() => null),
      adminFetch(`/admin/store-costs${storeOnly ? `?store=${encodeURIComponent(storeOnly)}` : ""}`).catch(() => null),
      storeOnly ? adminFetch("/admin/store-costs").catch(() => null) : Promise.resolve(null),
    ]).then(([p, list, every]) => {
      if (cancelled || seq !== loadSeq.current) return;
      setPnl(p);
      setItems(list?.items || []);
      setAllItems((every || list)?.items || []);
      setState(p || list ? "ready" : "error");
    });
    return () => { cancelled = true; };
  }, [month, storeOnly]);
  useEffect(load, [load]);

  // Con una tienda elegida, el resultado enseña solo su columna (y no el total del negocio).
  const pnlStores = useMemo(() => (pnl ? (storeOnly ? pnl.stores.filter((s) => s.establishment_id === storeOnly) : pnl.stores) : []), [pnl, storeOnly]);
  const showTotal = !storeOnly && pnlStores.length > 1;
  // La columna que manda en los indicadores: la tienda elegida o el negocio entero.
  const focus = storeOnly ? pnlStores[0] : pnl?.total;
  // Cambió el mes o la tienda y aún no llega la respuesta de ESA selección: lo
  // de antes se atenúa (no pasa por el dato nuevo) hasta que llegue.
  const stale = state === "loading" && Boolean(pnl);
  const storeName = (id) => { const s = ctx?.stores.find((x) => x.id === id); return s ? `${s.code} · ${s.name}` : id; };
  const storeCode = (id) => (id ? ctx?.stores.find((s) => s.id === id)?.code || "…" : t("adm.costs2.shared"));
  const scopeLabel = storeOnly ? storeName(storeOnly) : t("adm.theme.allStores");

  const settlementRows = useMemo(() => pnlStores.filter((s) => s.settlement), [pnlStores]);
  const settleSorted = useSortable(settlementRows, { id: "costs-settlement", defaultKey: "net_sales", defaultDir: "desc", getters: { store_share: (s) => s.settlement.store_share, owner_share: (s) => s.settlement.owner_share } });
  const commSorted = useSortable(pnl?.sellers || [], { id: "costs-commissions", defaultKey: "commission", defaultDir: "desc" });
  const sth = (sorted, col, label, align = "") => <SortTh col={col} sort={sorted.sort} onSort={sorted.toggle} align={align}>{label}</SortTh>;

  // ── Guardar: una tienda, varias (una copia por tienda, cada una editable por su lado) o compartido;
  // al editar, el mismo cambio puede aplicarse a ese costo en otras tiendas (o agregarlo a las que no lo tienen).
  const norm = (v) => String(v || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();
  const siblingsOf = (f) => (f?.description ? allItems.filter((it) => it.id !== f.id && it.establishment_id && norm(it.description) === norm(f.description)) : []);
  const COPY_FIELDS = ["kind", "category", "tax_category", "description", "amount", "frequency", "amortize_months", "per_sale", "starts_on", "ends_on", "vendor", "notes"];
  const copyOf = (f) => Object.fromEntries(COPY_FIELDS.filter((k) => f[k] !== undefined).map((k) => [k, f[k]]));
  const save = async (e) => {
    e.preventDefault();
    const targets = Object.keys(alsoIn).filter((id) => alsoIn[id]);
    const multi = !form.id && form.establishment_id === "__multi";
    if (multi && !targets.length) { toast({ tone: "warning", title: t("adm.cst.pickStores") }); return; }
    const sibs = siblingsOf(form);
    try {
      if (multi) {
        for (const id of targets) await adminFetch("/admin/store-costs", { method: "POST", body: { ...form, establishment_id: id, allocation: null } });
      } else {
        await adminFetch(form.id ? `/admin/store-costs/${form.id}` : "/admin/store-costs", { method: "POST", body: { ...form, establishment_id: form.establishment_id || null } });
        // También en otras tiendas: la que ya lo tiene se actualiza con estos datos; la que no, lo recibe.
        for (const id of targets) {
          const sib = sibs.find((x) => x.establishment_id === id);
          const body = { ...copyOf(form), attachment: null, allocation: null, establishment_id: id };
          if (sib) await adminFetch(`/admin/store-costs/${sib.id}`, { method: "POST", body: { ...sib, ...body, amount: String(body.amount) } });
          else await adminFetch("/admin/store-costs", { method: "POST", body });
        }
      }
      toast({ tone: "success", title: targets.length > (multi ? 1 : 0) ? t("adm.cst.savedMany", { n: multi ? targets.length : targets.length + 1 }) : t("adm.costs2.saved") });
      setForm(null);
      setAlsoIn({});
      load();
    } catch (err) { toast({ tone: "error", title: t(errKey(err)) }); }
  };
  const remove = async (it) => {
    if (!(await confirm({ tone: "danger", title: t("adm.costs2.deleteConfirm"), message: t("adm.costs2.deleteBody") }))) return;
    try { await adminFetch(`/admin/store-costs/${it.id}`, { method: "DELETE" }); load(); } catch (err) { toast({ tone: "error", title: t(errKey(err)) }); }
  };
  const set = (k, v) => setForm((f) => ({ ...f, [k]: v }));
  // F11: al abrir el formulario se lleva a la vista (su «Guardar» queda pegado abajo).
  const formOpen = Boolean(form);
  useEffect(() => { if (formOpen) document.querySelector(".sc-items form")?.scrollIntoView({ block: "nearest" }); }, [formOpen]);
  const edit = (it) => { setAlsoIn({}); setForm({ ...EMPTY, ...it, establishment_id: it.establishment_id || "", amount: String(it.amount), amortize_months: it.amortize_months ?? "", ends_on: it.ends_on || "", allocation: it.allocation || { method: "sales", shares: {} }, attachment: null }); };

  // ── Costos registrados: una sola tabla con orden y selector de columnas ──
  const cols = useMemo(() => [
    { key: "store", header: t("adm.pos.store"), get: (it) => storeCode(it.establishment_id), essential: true, width: 10, level: 3, phoneRank: 1 },
    { key: "category", header: t("adm.costs2.category"), get: (it) => t(`adm.costs2.cat.${it.category}`), essential: true, width: 22, level: 1 },
    { key: "kind", header: t("adm.costs2.kind"), get: (it) => t(`adm.costs2.kind.${it.kind}`), type: "chip", tone: (it) => (it.kind === "fixed" ? "neutral" : "warn"), width: 10, level: 3, phoneRank: 3 },
    { key: "description", header: t("adm.costs2.description"), get: (it) => it.description || "", width: 26, level: 3, phoneRank: 4 },
    { key: "amount", header: t("adm.pos.pay.amount"), type: "money", essential: true, width: 12, level: 2 },
    { key: "frequency", header: t("adm.costs2.frequency"), get: (it) => t(`adm.costs2.freq.${it.frequency}`), essential: true, width: 12, level: 3, phoneRank: 2 },
    { key: "validity", header: t("adm.costs2.validity"), get: (it) => `${it.starts_on || ""}${it.ends_on ? ` → ${it.ends_on}` : ""}`, sortValue: (it) => it.starts_on || "", width: 20, level: 3, phoneRank: 5 },
    { key: "vendor", header: t("adm.costs2.vendor"), get: (it) => it.vendor || "", hiddenByDefault: true, width: 18 },
    { key: "notes", header: t("adm.costs2.notes"), get: (it) => it.notes || "", hiddenByDefault: true, width: 26 },
    {
      key: "acts", header: "", type: "action", always: true, export: false, level: 3,
      render: (it) => (
        <span className="pos-actions">
          {it.attachment_url && <a className="btn-xs" href={it.attachment_url} target="_blank" rel="noreferrer" title={t("adm.scr.sc.receipt")} aria-label={t("adm.scr.sc.receipt")}><Icon name="receipt" size={12} /></a>}
          {canManage && <button type="button" className="btn-xs" onClick={() => edit(it)} title={t("adm.stores.edit")} aria-label={t("adm.stores.edit")}><Icon name="edit" size={12} /></button>}
          {canManage && <button type="button" className="btn-xs warn" onClick={() => remove(it)} aria-label={t("adm.pos.remove")} title={t("adm.pos.remove")}><Icon name="trash" size={12} /></button>}
        </span>
      ),
    },
  ], [t, lang, ctx, canManage]); // eslint-disable-line react-hooks/exhaustive-deps
  const columns = useColumns("store-costs-items", cols);
  const itemsTotal = useMemo(() => items.reduce((a, it) => a + (Number(it.amount) || 0), 0), [items]);

  // ── La cascada única (F4): una columna por tienda y, con varias, el total. Cifras = `waterfall` del servidor. ──
  const cascadeCols = useMemo(() => [
    ...pnlStores.map((s) => ({ key: s.establishment_id, label: s.code, title: s.name, w: s.waterfall || null, p: s })),
    ...(showTotal && pnl ? [{ key: "total", label: t("adm.costs2.total"), w: pnl.total?.waterfall || null, p: pnl.total, strong: true }] : []),
  ], [pnlStores, showTotal, pnl, t]);
  const missingWaterfall = Boolean(pnl) && cascadeCols.length > 0 && cascadeCols.every((c) => !c.w);
  // Lo que cuelga de la cascada y NO es una línea suya: el gasto fijo partido en propio y compartido y el punto de
  // equilibrio. Son los campos de siempre del resultado (`fixed`, `shared`, `break_even`): no cambiaron.
  // La cifra de una celda como botón que abre SU desglose (la pestaña la decide la fila; la tienda, la columna).
  const openBrk = useCallback((rowKey, colKey) => setBrk({ tab: tabOfRow(rowKey), store: colKey === "total" ? storeOnly || null : colKey }), [storeOnly]);
  const linkCell = useCallback((rowKey, colKey, text) => (tabOfRow(rowKey) && text !== "—" ? (
    <button type="button" className="brk-link" onClick={() => openBrk(rowKey, colKey)} aria-haspopup="dialog" title={t("adm.brk.open")}>{text}</button>
  ) : text), [openBrk, t]);
  // F23b: las cifras de cada tienda (ventas netas, contribución, fijos, resultado, equilibrio) son «cifras explicables»: frase, fórmula con las cifras de esa
  // tienda y, si son negativas, por qué; «Ver desglose completo» abre la ventana de contabilidad de ESA tienda.
  const cellFig = useCallback((rowKey, col, text) => {
    const rowName = t(rowKey === "break_even" ? "adm.wf.breakEven" : `adm.wf.${rowKey}`);
    const fm = (v) => fmtAcc(v, { lang });
    return (
      <ExplainFigure
        testid="sc-xf" data-cell={`${rowKey}:${col.key}`} label={`${col.title || col.label}, ${rowName}: ${text}`}
        className={`brk-link ${String(text).startsWith("(") ? "neg" : ""}`}
        explain={() => {
          const who = col.key === "total" ? `${t("adm.costs2.total")} (${scopeLabel})` : [col.label, col.title].filter(Boolean).join(" · ");
          const x = storeCellExplain(rowKey, { w: col.w, p: col.p, who }, { t, m: fm, pct: (v) => fmtPct(v, { lang }) });
          return {
            title: `${who} — ${rowName}`, figure: text, tone: x?.tone || "none", sentence: x?.sentence, formula: x?.formula,
            why: x?.why ? whyBlockOf(x.why, t, fm) : null,
            full: { label: t("adm.f23.xf.full"), onOpen: () => openBrk(rowKey, col.key) },
          };
        }}
      >{text}</ExplainFigure>
    );
  }, [t, lang, scopeLabel, openBrk]);
  const decorate = useCallback((rows) => {
    const cellsOf = (get, rowKey) => Object.fromEntries(cascadeCols.map((c) => [c.key, c.p ? linkCell(rowKey, c.key, fmtAcc(get(c.p), { lang })) : "—"]));
    const out = [];
    for (const r of rows) {
      out.push(r);
      if (r.key === "fixed") {
        out.push({ key: "fixed_own", kind: "item", label: t("adm.wf.fixedOwn"), cells: cellsOf((p) => p.fixed, "fixed_own") });
        out.push({ key: "fixed_shared", kind: "item", label: t("adm.wf.fixedShared"), cells: cellsOf((p) => p.shared, "fixed_shared") });
      }
    }
    out.push({ key: "break_even", kind: "line", label: t("adm.wf.breakEven"), cells: Object.fromEntries(cascadeCols.map((c) => [c.key, c.p?.break_even == null ? "—" : c.w ? cellFig("break_even", c, fmtAcc(c.p.break_even, { lang })) : linkCell("break_even", c.key, fmtAcc(c.p.break_even, { lang }))])) });
    return out;
  }, [cascadeCols, lang, t, linkCell, cellFig]);
  // El costo de lo vendido de cada columna abre SU desglose (la tienda, o todas en el total): importe = el de la tabla.
  // Las demás filas (neto, ganancia bruta, comisiones, reserva, margen, fijos, resultado) abren el desglose de la cascada.
  const renderCell = useCallback((row, col, text) => (row.key === "cogs" ? (
    <CostBreakdown from={`${month}-01`} to={monthEnd(month)} store={col.key === "total" ? storeOnly || "" : col.key} expected={col.w ? col.w.cogs : null} title={`${t("adm.cb.title")} · ${col.key === "total" ? t("adm.costs2.total") : col.label} · ${month}`}>{text}</CostBreakdown>
  ) : STORE_CELL_ROWS.includes(row.key) && col.w ? cellFig(row.key, col, text)  : linkCell(row.key, col.key, text)), [month, storeOnly, t, linkCell, cellFig]);

  // ── PDF · Excel · CSV desde la barra global (un solo reporte, tres formatos) ──
  const report = useCallback(() => {
    if (!pnl) return null;
    const colsOf = [
      { header: t("adm.scr.sc.concept"), key: "concept", width: 38 },
      ...cascadeCols.map((c) => ({ header: c.label, key: c.key, type: "money", width: 13 })),
    ];
    // Las filas del informe son las de la tabla: la misma cascada, con los mismos nombres.
    const tableRows = cascadeRows(cascadeCols.map((c) => ({ key: c.key, w: c.w })));
    const rows = [
      ...tableRows.map((r) => ({ concept: r.label || t(r.name), ...Object.fromEntries(cascadeCols.map((c) => [c.key, r.cells[c.key]?.v ?? ""])) })),
      { concept: t("adm.wf.fixedOwn"), ...Object.fromEntries(cascadeCols.map((c) => [c.key, c.p?.fixed ?? ""])) },
      { concept: t("adm.wf.fixedShared"), ...Object.fromEntries(cascadeCols.map((c) => [c.key, c.p?.shared ?? ""])) },
      { concept: t("adm.wf.breakEven"), ...Object.fromEntries(cascadeCols.map((c) => [c.key, c.p?.break_even ?? ""])) },
    ];
    const store = storeOnly ? ctx?.stores.find((s) => s.id === storeOnly) : null;
    return {
      title: t("adm.scr.sc.reportTitle", { month }),
      subtitle: `${scopeLabel} · ${periodLabel(t)}`,
      store: store ? { code: store.code, name: store.name, color: store.color, address: store.address, phone: store.phone } : null,
      period: { from: periodFrom, to: periodTo },
      kpis: [
        { label: t("adm.wf.net"), value: m(focus?.waterfall?.net) },
        { label: t("adm.wf.grossProfit"), value: m(focus?.waterfall?.gross_profit) },
        { label: t("adm.wf.contribution"), value: m(focus?.waterfall?.contribution) },
        { label: t("adm.wf.result"), value: m(focus?.waterfall?.result), tone: (focus?.waterfall?.result ?? 0) < 0 ? "bad" : "good", neg: (focus?.waterfall?.result ?? 0) < 0 },
        { label: t("adm.wf.breakEven"), value: m(focus?.break_even) },
      ],
      summaries: [],
      tables: [
        { title: t("adm.costs2.pnlTitle"), sheet: t("adm.costs2.pnlTitle"), cols: colsOf, rows },
        { ...tableSpecFrom(cols, columns.keys, items, { amount: itemsTotal }, { title: t("adm.costs2.items"), totalsLabel: t("adm.costs2.total"), lang, t }), main: true, sheet: t("adm.costs2.items") },
        ...(pnl.sellers?.length ? [{
          title: t("adm.costs2.commissions"), sheet: t("adm.costs2.commissions"),
          cols: [{ header: t("adm.pos.sales.seller"), key: "seller_code", width: 14 }, { header: t("adm.wf.net"), key: "net_sales", type: "money", width: 13 }, { header: "%", key: "pct", width: 8 }, { header: t("adm.wf.sellerCommission"), key: "commission", type: "money", width: 13 }],
          rows: pnl.sellers,
        }] : []),
        ...(settlementRows.length ? [{
          title: t("adm.costs2.settlement"), sheet: t("adm.costs2.settlement"),
          cols: [{ header: t("adm.pos.store"), key: "code", width: 10 }, { header: t("adm.wf.net"), key: "net_sales", type: "money", width: 13 }, { header: t("adm.costs2.storeShare"), get: (s) => s.settlement.store_share, type: "money", width: 14 }, { header: t("adm.costs2.ownerShare"), get: (s) => s.settlement.owner_share, type: "money", width: 14 }],
          rows: settlementRows,
        }] : []),
      ],
      landscape: pnlStores.length > 3,
      lang,
      t,
      filename: `resultado-${storeOnly ? storeCode(storeOnly) : "todas"}-${month}`,
    };
  }, [pnl, pnlStores, cascadeCols, items, columns.keys, month, storeOnly, lang, t]); // eslint-disable-line react-hooks/exhaustive-deps
  useRegisterExport(pnl ? menuHandlers({ report, title: t("adm.scr.sc.reportTitle", { month }), name: "resultado" }) : null);

  const w = focus?.waterfall || null;
  const loadingFirst = state === "loading" && !pnl;
  const windowOver = { from: `${month}-01`, to: monthEnd(month), store: storeOnly || "" };
  const kpiItems = [
    { key: "net", label: t("adm.wf.net"), value: <Money v={w?.net} dim={stale} />, onOpen: () => setBrk({ tab: "sales", store: storeOnly || null }) },
    { key: "gp", label: t("adm.wf.grossProfit"), value: <Money v={w?.gross_profit} dim={stale} />, hint: w?.gross_profit_pct == null ? null : <Pct v={w.gross_profit_pct} />, onOpen: () => setBrk({ tab: "gross", store: storeOnly || null }) },
    { key: "ct", label: t("adm.wf.contribution"), value: <Money v={w?.contribution} dim={stale} />, hint: w?.contribution_pct == null ? null : <Pct v={w.contribution_pct} />, onOpen: () => setBrk({ tab: "margin", store: storeOnly || null }) },
    { key: "res", label: t("adm.wf.result"), value: <Money v={w?.result} dim={stale} tone={w && Number(w.result) < 0 ? "neg" : "none"} />, tone: w && Number(w.result) < 0 ? "neg" : "accent", onOpen: () => setBrk({ tab: "result", store: storeOnly || null }) },
    { key: "be", label: t("adm.wf.breakEven"), value: <Money v={focus?.break_even} dim={stale} />, hint: t("adm.costs2.breakEvenHint"), onOpen: () => setBrk({ tab: "breakeven", store: storeOnly || null }) },
  ];

  return (
    <div className="adm-section pos sc">
      <PageHeader
        icon="costs"
        title={t("adm.tab.storecosts")}
        subtitle={t("adm.f4.sc.sub")}
        actions={canManage && !form ? (
          <button type="button" className="ux-btn primary" onClick={() => { setAlsoIn({}); setForm({ ...EMPTY, establishment_id: storeOnly || (isAdmin ? "" : ctx?.stores[0]?.id || "") }); }}><Icon name="plus" size={14} /> {t("adm.costs2.add")}</button>
        ) : null}
        meta={<>
          <Chip label={t("adm.costs2.month")} value={month} title={t("adm.scr.sc.monthly")} />
          <Chip label={t("adm.ux.store")} value={scopeLabel} />
        </>}
      />
      {/* Tienda y período: barra de filtros global. Aquí solo se dice qué mes y qué tienda se están leyendo. */}
      <p className="adm-sub sc-note"><Icon name="info" size={13} /> {t("adm.scr.sc.monthly")}</p>
      {isWeb && !establishmentId && <div className="adm-demo-banner">{t("adm.scr.sc.webNote")}</div>}
      {pnl?.cost_rules_missing && <div className="adm-demo-banner">{t("adm.costs2.noRules")}</div>}
      {loadingFirst && <Skeleton kind="row" rows={6} />}
      {state === "error" && <ErrorState onRetry={() => load()} title={t("adm.err.pos.generic")} />}
      {missingWaterfall && <div className="adm-demo-banner" role="alert">{t("adm.f4.sc.noWaterfall")}</div>}

      {pnl && (
        <>
          <KpiRow items={kpiItems} more={false} dim={stale} label={t("adm.tab.storecosts")} className="sc-kpis-f4" />
          {canSeeReconcile(me) && <ReconcileBand me={me} go={go} over={windowOver} />}
        </>
      )}
      {brk && (
        <PnlBreakdown month={month} storeId={brk.store} scopeLabel={brk.store ? storeName(brk.store) : scopeLabel} tab={brk.tab} paymentMethods={ctx?.payment_methods || []} stores={ctx?.stores?.length ? ctx.stores : null} cur={todayYmd().slice(0, 7)} me={me}
          onClose={() => setBrk(null)} onGoSales={go ? () => { setBrk(null); go("possales"); } : null} />
      )}

      {pnl && (
        <Section title={t("adm.f4.sc.cascade", { month })} subtitle={storeOnly ? t("adm.scr.onlyStore") : undefined} icon="layers" collapsible defaultOpen={false} rememberAs="storecosts.cascade" className={stale ? "adm-revalidating" : undefined}>
          <Waterfall columns={cascadeCols} renderCell={renderCell} decorate={decorate} caption={t("adm.f4.sc.cascade", { month })} testid="sc-cascade" />
          {pnlStores.length === 0 && <div className="adm-nodata">{t("adm.scr.sc.noStore")}</div>}
          <p className="adm-sub sc-note"><Icon name="info" size={13} /> {t("adm.f4.sc.reserveNote")}</p>
          <div className="sc-detail adm-noprint">
            <span>{t("adm.f4.sc.detail")}</span>
            {BREAKDOWN_TABS.map((k) => <button key={k} type="button" className="btn-sm ghost" onClick={() => setBrk({ tab: k, store: storeOnly || null })} aria-haspopup="dialog">{t(`adm.f4.sc.tab.${k}`)}</button>)}
          </div>
        </Section>
      )}

      {settlementRows.length > 0 && (
        <Section title={t("adm.costs2.settlement")} icon="layers" collapsible defaultOpen={false} rememberAs="storecosts.settlement" className="sc-card"
          summary={<span className="adm-chip">{settlementRows.length}</span>}>
          <table className="adm-table responsive">
            <thead><tr>{sth(settleSorted, "code", t("adm.pos.store"))}{sth(settleSorted, "net_sales", t("adm.wf.net"), "num")}{sth(settleSorted, "store_share", t("adm.costs2.storeShare"), "num")}{sth(settleSorted, "owner_share", t("adm.costs2.ownerShare"), "num")}</tr></thead>
            <tbody>
              {settleSorted.rows.map((s) => (
                <tr key={s.establishment_id}>
                  <td data-label={t("adm.pos.store")}>{s.code} · {t(`adm.stores.kind.${s.kind}`)}</td>
                  <td data-label={t("adm.wf.net")} className="num">{m(s.net_sales)}</td>
                  <td data-label={t("adm.costs2.storeShare")} className="num">{m(s.settlement.store_share)} ({fmtPct(s.settlement.pct, { lang })})</td>
                  <td data-label={t("adm.costs2.ownerShare")} className="num"><b>{m(s.settlement.owner_share)}</b></td>
                </tr>
              ))}
            </tbody>
          </table>
        </Section>
      )}

      {pnl && pnl.sellers.length > 0 && (
        <Section title={t("adm.costs2.commissions")} icon="layers" collapsible defaultOpen={false} rememberAs="storecosts.commissions" className="sc-card"
          summary={<span className="adm-chip">{pnl.sellers.length}</span>}>
          <table className="adm-table responsive">
            <thead><tr>{sth(commSorted, "seller_code", t("adm.pos.sales.seller"))}{sth(commSorted, "net_sales", t("adm.wf.net"), "num")}{sth(commSorted, "pct", "%", "num")}{sth(commSorted, "commission", t("adm.wf.sellerCommission"), "num")}</tr></thead>
            <tbody>
              {commSorted.rows.map((s, i) => (
                <tr key={i}><td data-label={t("adm.pos.sales.seller")}>{s.seller_code || "—"}</td><td data-label={t("adm.wf.net")} className="num">{m(s.net_sales)}</td><td data-label="%" className="num">{s.pct == null ? "—" : fmtPct(s.pct, { lang })}</td><td data-label={t("adm.wf.sellerCommission")} className="num"><b>{m(s.commission)}</b></td></tr>
              ))}
            </tbody>
          </table>
          <small className="muted">{t("adm.costs2.commissionHint")}</small>
        </Section>
      )}

      <div className="adm-card sc-card sc-items">
        {form && (
          <form className="alr-form" onSubmit={save}>
            <div className="pos-form">
              <label>{t("adm.pos.store")}
                <select value={form.establishment_id} onChange={(e) => { set("establishment_id", e.target.value); setAlsoIn({}); }}>
                  {isAdmin && <option value="">{t("adm.costs2.shared")}</option>}
                  {ctx?.stores.map((s) => <option key={s.id} value={s.id}>{s.code} · {s.name}</option>)}
                  {/* Una copia por tienda: el mismo costo en varias, y luego cada una se cambia por su lado. */}
                  {!form.id && (ctx?.stores.length || 0) > 1 && <option value="__multi">{t("adm.cst.multi")}</option>}
                </select>
              </label>
              <label>{t("adm.costs2.kind")}
                <select value={form.kind} onChange={(e) => set("kind", e.target.value)}><option value="fixed">{t("adm.costs2.kind.fixed")}</option><option value="variable">{t("adm.costs2.kind.variable")}</option></select>
              </label>
              <label>{t("adm.costs2.category")}
                <select value={form.category} onChange={(e) => set("category", e.target.value)}>{CATEGORIES.map((c) => <option key={c} value={c}>{t(`adm.costs2.cat.${c}`)}</option>)}</select>
              </label>
              <label>{t("adm.costs2.description")}
                <CostNameInput value={form.description || ""} items={allItems} storeCode={(id) => ctx?.stores.find((x) => x.id === id)?.code || ""}
                  placeholder={t("adm.cst.namePh")} ariaLabel={t("adm.costs2.description")}
                  onChange={(v) => set("description", v)}
                  onPick={(fields) => setForm((f) => ({ ...f, ...fields, amount: String(fields.amount ?? ""), establishment_id: f.establishment_id, id: f.id }))} />
              </label>
              <label>{t("adm.pos.pay.amount")}<input inputMode="decimal" required value={form.amount} onChange={(e) => set("amount", e.target.value.replace(/[^\d.]/g, ""))} /></label>
              <label>{t("adm.costs2.frequency")}
                <select value={form.frequency} onChange={(e) => set("frequency", e.target.value)}>{FREQS.map((f) => <option key={f} value={f}>{t(`adm.costs2.freq.${f}`)}</option>)}</select>
              </label>
              {form.frequency === "one_time" && <label>{t("adm.costs2.amortize")}<input type="number" min="1" max="120" value={form.amortize_months} onChange={(e) => set("amortize_months", e.target.value)} /></label>}
              <label>{t("adm.costs2.starts")}<input type="date" required value={form.starts_on} onChange={(e) => set("starts_on", e.target.value)} /></label>
              <label>{t("adm.costs2.ends")}<input type="date" value={form.ends_on || ""} onChange={(e) => set("ends_on", e.target.value)} /></label>
              <label>{t("adm.costs2.vendor")}<input value={form.vendor || ""} onChange={(e) => set("vendor", e.target.value)} /></label>
            </div>
            {(() => {
              const others = (ctx?.stores || []).filter((x) => x.id !== form.establishment_id);
              if (!others.length || (form.id && !form.establishment_id) || (!form.id && form.establishment_id === "")) return null;
              const multi = !form.id && form.establishment_id === "__multi";
              const sibs = siblingsOf(form);
              return (
                <fieldset className="cst-stores">
                  <legend>{t(multi ? "adm.cst.storesLegend" : "adm.cst.alsoLegend")}</legend>
                  {(multi ? ctx.stores : others).map((x) => {
                    const sib = sibs.find((y) => y.establishment_id === x.id);
                    return (
                      <label key={x.id}>
                        <input type="checkbox" checked={Boolean(alsoIn[x.id])} onChange={(e) => setAlsoIn((a) => ({ ...a, [x.id]: e.target.checked }))} />
                        <b>{x.code}</b> {sib ? t("adm.cst.hasIt", { v: m(sib.amount) }) : multi ? "" : t("adm.cst.addIt")}
                      </label>
                    );
                  })}
                  {multi && <button type="button" className="btn-xs" onClick={() => setAlsoIn(Object.fromEntries(ctx.stores.map((x) => [x.id, true])))}>{t("adm.cst.all")}</button>}
                  <span className="hint">{t(multi ? "adm.cst.multiHint" : "adm.cst.alsoHint")}</span>
                </fieldset>
              );
            })()}
            {!form.establishment_id && (
              <fieldset className="alr-stores">
                <legend>{t("adm.costs2.allocation")}</legend>
                <label><input type="radio" checked={form.allocation?.method !== "percent"} onChange={() => set("allocation", { method: "sales", shares: {} })} /> {t("adm.costs2.bySales")}</label>
                <label><input type="radio" checked={form.allocation?.method === "percent"} onChange={() => set("allocation", { method: "percent", shares: form.allocation?.shares || {} })} /> {t("adm.costs2.byPercent")}</label>
                {form.allocation?.method === "percent" && ctx?.stores.map((s) => (
                  <label key={s.id}>{s.code} <input type="number" min="0" max="100" style={{ width: 70 }} value={form.allocation.shares[s.id] ?? ""} onChange={(e) => set("allocation", { method: "percent", shares: { ...form.allocation.shares, [s.id]: e.target.value } })} /> %</label>
                ))}
              </fieldset>
            )}
            <label className="pos-file"><Icon name="upload" size={14} /> {form.attachment ? t("adm.costs2.attached") : t("adm.costs2.receipt")}
              <input type="file" accept="image/*,application/pdf" onChange={async (e) => { const f = e.target.files?.[0]; if (f) set("attachment", await fileToDataUrl(f)); }} />
            </label>
            <label className="alr-recipients">{t("adm.costs2.notes")}<textarea rows={2} value={form.notes || ""} onChange={(e) => set("notes", e.target.value)} /></label>
            <ActionBar label={t("adm.costs2.save")}>
              <button type="button" className="ux-btn" onClick={() => setForm(null)}>{t("adm.alerts.cancel")}</button>
              <button className="ux-btn primary"><Icon name="save" size={14} /> {t("adm.costs2.save")}</button>
            </ActionBar>
          </form>
        )}
        <DataTable
          id="store-costs-items"
          cols={cols}
          columns={columns}
          rows={items}
          rowKey="id"
          cards
          dense
          title={t("adm.costs2.items")}
          loading={state === "loading"}
          emptyText={t("adm.costs2.empty")}
          emptyIcon="costs"
          defaultSort={{ key: "amount", dir: "desc" }}
          totals={{ amount: itemsTotal }}
          totalsLabel={t("adm.costs2.total")}
        />
      </div>
    </div>
  );
}
