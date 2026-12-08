// ─────────────────────────────────────────────────────────────────────────────
// OrdersTab.jsx — pestaña «Pedidos» (`orders`): los pedidos de la tienda y de la WEB.
//
// Dónde se usa: /admin?tab=orders (AdminDashboard la carga en diferido). Antes
// vivía dentro de AdminDashboard.jsx; en F6 (6-dic-2026) se movió aquí SIN
// cambiar las llamadas (GET /admin/order-board, POST etapa / guía / nota y la
// ficha de costo) y se migró al sistema de diseño (ui/):
//   · PERÍODO y TIENDA salen de la barra global (usePeriodFilter / useStoreFilter).
//     Se quitaron los «Desde / Hasta» y los chips 7/30/90 días propios, que
//     contradecían a la barra. Se conservan los filtros que la barra no tiene:
//     etapa, estado, tipo (con / sin receta) y vendedor, más la búsqueda de la lista.
//     Un enlace a un pedido (`?order=`) busca ese pedido SIN fechas, como antes («Todo»).
//   · DataTable con fila de totales (de lo que se ve) y tarjeta de 3 niveles en el móvil.
//   · «Avanzar a» solo aparece si el pedido tiene a dónde avanzar; ya no se repite
//     «Sin cambios disponibles» en cada fila.
//   · El detalle abre en un Drawer (no desplegado dentro de la tabla). El costo del
//     pedido enseña los nombres de la cascada (Venta bruta, Venta neta, Costo de
//     ventas, Ganancia bruta) y su cifra abre CostBreakdown, como en Estado de resultados.
//   · La ficha completa de venta (SaleDetailPanel) se baja solo al pulsar «Ver ficha».
//   · Exportar (PDF / CSV) pasa a la barra global (useRegisterExport): la misma
//     lista de la página, las mismas columnas que el CSV de antes.
// La paginación sigue en el servidor (20 por página): los totales son los de la página.
// ─────────────────────────────────────────────────────────────────────────────
// ── Mapa del módulo (FD · 6-dic-2026 · F11b) ──
// Pantalla: pestaña `orders` (Pedidos) · grupo Comercial · dueño y superadmin
// Lee: GET /admin/costing/orders/:id, /admin/order-board, /admin/prescriptions/:id (rutas detectadas en el código; las
//      de lectura pasan por useAdminQuery/adminCache)
// Escribe: POST /admin/order-board/:id/note, POST /admin/order-board/:id/stage, POST /admin/order-board/:id/tracking
//          (toda escritura invalida la caché por prefijo)
// Usa: CostBreakdown.jsx, DataTable.jsx, GlobalFilterBar.jsx, StoreFilter.jsx, adminCosting.js, adminOrders.js,
//      icons.jsx, periodStore.js, ui/dates.js y 5 más
// Estilos: orders-f6.css
// Lo usan: AdminDashboard.jsx
import { useState, useEffect, useRef, useMemo } from "react";
import { useLang } from "../i18n/LanguageContext.jsx";
import { useFeedback } from "../components/Feedback.jsx";
import {
  STAGES, STAGE_BY_KEY, TERMINALS, TERMINAL_BY_KEY,
  fetchOrders, setOrderStage, setOrderTracking, setOrderNote, ordersToCsv, downloadText,
  orderLabel, stageErrorText, money as fmtMoney, shortDate, fetchPrescription,
} from "./adminOrders.js";
import { fetchOrderCost, marginTone } from "./adminCosting.js";
import CostBreakdown from "./CostBreakdown.jsx";
import Icon from "./icons.jsx";
import { RxUseChip } from "./pos/RxUseNote.jsx";
import DataTable from "./DataTable.jsx";
import { Drawer, ErrorState, FilterFold, FormRow, PageHeader, Section } from "./ui/index.js";
import { useLazySalePanel } from "./ui/useLazySalePanel.jsx";
import { useStoreFilter } from "./StoreFilter.jsx";
import { usePeriodFilter } from "./periodStore.js";
import { menuHandlers, useRegisterExport } from "./GlobalFilterBar.jsx";
import { webStoreLabel } from "./useStoreTheme.js";
import { todayYmd } from "./ui/dates.js";
import "./orders-f6.css";

const PAGE_SIZE = 20;
const int = (n) => (Number(n) || 0).toLocaleString("en-US");

/** Icono profesional por etapa / estado terminal (sustituye a los emojis). */
const STAGE_ICON = { confirmed: "receipt", in_lab: "lab", shipped: "box", in_transit: "truck", delivered: "checkCircle", payment_pending: "clock", canceled: "alert", refunded: "undo" };

/** Coloured pill for the stage, or for the terminal state that replaced it. */
function StageBadge({ order }) {
  const { t } = useLang();
  const term = order.terminal && TERMINAL_BY_KEY[order.terminal];
  if (term && order.terminal !== "payment_pending") {
    return <span className="ord-badge" style={{ background: term.bg, color: term.color }}><Icon name={STAGE_ICON[order.terminal]} size={13} /> {t(term.label)}</span>;
  }
  const st = STAGE_BY_KEY[order.stage] || STAGE_BY_KEY.confirmed;
  return (
    <span className="ord-badge" style={{ background: st.bg, color: st.color }}>
      <Icon name={STAGE_ICON[st.key]} size={13} /> {t(st.label)}
      {term && <span className="ord-badge-sub" title={t("adm.ord.paymentPending")}> · <Icon name="clock" size={12} /></span>}
    </span>
  );
}

/**
 * The "advance" control. Only `order.next_stages` is offered. Moving to
 * `in_transit` asks for the courier reference first, because that number is
 * what the customer's tracking page renders.
 */
function StageControl({ order, busy, onMove }) {
  const { t } = useLang();
  const [asking, setAsking] = useState(null);
  const [tracking, setTracking] = useState(order.tracking_number || "");
  const [trackUrl, setTrackUrl] = useState(order.tracking_url || "");
  const next = order.next_stages || [];

  // Sin movimientos posibles no se pinta nada (antes «Sin cambios disponibles» salía en cada fila).
  if (!next.length) return null;

  if (asking) {
    return (
      <form
        className="ord-track-form"
        onClick={(e) => e.stopPropagation()}
        onSubmit={(e) => {
          e.preventDefault();
          onMove(asking, { trackingNumber: tracking.trim(), trackingUrl: trackUrl.trim() });
          setAsking(null);
        }}
      >
        <input autoFocus placeholder={t("adm.ord.trackingPh")} value={tracking} onChange={(e) => setTracking(e.target.value)} />
        <input type="url" placeholder={t("adm.ord.trackingUrlPh")} value={trackUrl} onChange={(e) => setTrackUrl(e.target.value)} />
        <button className="btn-sm primary" disabled={busy}><Icon name="check" size={14} />{t("adm.ord.confirm")}</button>
        <button type="button" className="btn-sm" onClick={() => setAsking(null)}>{t("adm.ord.cancel")}</button>
      </form>
    );
  }

  return (
    <div className="ord-moves" onClick={(e) => e.stopPropagation()}>
      {next.map((key) => {
        const st = STAGE_BY_KEY[key];
        return (
          <button key={key} className="btn-sm ord-move" disabled={busy} title={t(st.action)}
            onClick={() => (key === "in_transit" ? setAsking(key) : onMove(key, {}))}>
            <Icon name={STAGE_ICON[key]} size={14} /> {t(st.label)}
          </button>
        );
      })}
    </div>
  );
}

// Visor bajo demanda de la receta de una línea: valores clave + imágenes
// (prueba virtual y receta subida) desde /admin/prescriptions/:id.
function RxImages({ prescriptionId }) {
  const { t } = useLang();
  const [state, setState] = useState("idle");
  const [data, setData] = useState(null);
  const load = async () => {
    if (state === "loading") return;
    setState("loading");
    try { setData(await fetchPrescription(prescriptionId)); setState("done"); } catch { setState("error"); }
  };
  if (state === "idle") return <button type="button" className="ord-rxbtn" onClick={load}><Icon name="eye" size={14} />{t("adm.ord.viewRx")}</button>;
  if (state === "loading") return <p className="ord-rxnote muted">{t("adm.ord.rxLoading")}</p>;
  if (state === "error") return <button type="button" className="ord-rxbtn" onClick={load}><Icon name="refresh" size={14} />{t("adm.ord.rxRetry")}</button>;
  const rx = data?.prescription || {};
  const tryon = data?.tryon_download_url;
  const file = data?.file_download_url;
  const mm = (v) => (v == null ? "—" : `${v} mm`);
  const patient = rx.patient_for === "other" ? (rx.patient_name || t("adm.ord.rxOther")) : rx.patient_for === "me" ? t("adm.ord.rxMe") : null;
  const pdText = rx.pd != null ? mm(rx.pd) : `OD ${mm(rx.pd_od)} · OS ${mm(rx.pd_os)}`;
  return (
    <div className="ord-rxview">
      <div className="ord-rxvals">
        {patient && <span><b>{t("adm.ord.rxFor")}:</b> {patient}</span>}
        <span><b>{t("lens.pd")}:</b> {pdText}</span>
        {rx.seg_height != null && <span><b>{t("adm.ord.rxHeight")}:</b> {mm(rx.seg_height)}</span>}
      </div>
      {(tryon || file) ? (
        <div className="ord-rximgs">
          {tryon && <a href={tryon} target="_blank" rel="noopener noreferrer"><img src={tryon} alt={t("adm.ord.rxTryon")} loading="lazy" /><span>{t("adm.ord.rxTryon")}</span></a>}
          {file && <a href={file} target="_blank" rel="noopener noreferrer"><img src={file} alt={t("adm.ord.rxPhotoImg")} loading="lazy" /><span>{t("adm.ord.rxPhotoImg")}</span></a>}
        </div>
      ) : <p className="ord-rxnote muted">{t("adm.ord.rxNoImages")}</p>}
    </div>
  );
}

/** Mini ficha de costo del pedido (lectura; la edición vive en Costos). */
function OrderCostMini({ orderId, onGoCosts }) {
  const { t, lang } = useLang();
  const [sheet, setSheet] = useState(null);
  const [state, setState] = useState("loading");
  useEffect(() => {
    let on = true;
    fetchOrderCost(orderId).then((s) => { if (on) { setSheet(s); setState("ok"); } }).catch(() => { if (on) setState("error"); });
    return () => { on = false; };
  }, [orderId]);
  if (state === "loading") return <div className="adm-skel" style={{ height: 36, marginTop: 8 }} />;
  if (state === "error" || !sheet) return null;
  const good = sheet.profit_gap == null ? marginTone(sheet.margin_pct) !== "bad" : sheet.profit_gap >= 0;
  return (
    <div className="ord-cost-mini">
      <span>{t("adm.wf.gross")}: <b>{fmtMoney(sheet.gross ?? sheet.revenue, sheet.currency_code, lang)}</b></span>
      <span>{t("adm.wf.net")}: <b>{fmtMoney(sheet.net_base, sheet.currency_code, lang)}</b></span>
      <span>{t("adm.wf.cogs")}: <b className="bad"><CostBreakdown orderId={orderId} expected={sheet.waterfall ? sheet.waterfall.cogs : null}>{fmtMoney(sheet.waterfall ? sheet.waterfall.cogs : sheet.cost_total, sheet.currency_code, lang)}</CostBreakdown></b></span>
      <span>{t("adm.wf.grossProfit")}: <b className={good ? "good" : "bad"}>{fmtMoney(sheet.waterfall ? sheet.waterfall.gross_profit : sheet.margin, sheet.currency_code, lang)}</b> <span className={`margin-pct ${good ? "good" : "bad"}`}>{sheet.profit_pct_net == null ? "" : `${Math.round(sheet.profit_pct_net)}% ${t("adm.cost.ofNetShort")}`}</span></span>
      {sheet.profit_target_pct != null && <span className={`adm-chip ${good ? "ok" : "bad"}`}><Icon name="gauge" size={12} />{t("adm.cost.targetLine", { pct: sheet.profit_target_pct })} · {good ? "+" : "−"}{fmtMoney(Math.abs(sheet.profit_gap || 0), sheet.currency_code, lang)}</span>}
      {sheet.manual && <span className="adm-chip gold"><Icon name="edit" size={12} />{t("adm.cost.manual")}</span>}
      <button type="button" className="btn-xs" onClick={(e) => { e.stopPropagation(); onGoCosts(orderId); }}><Icon name="costs" size={13} />{t("adm.cost.openSheet")}</button>
    </div>
  );
}

/**
 * "Cambiar estado": el mismo cambio que los botones de la fila, como lista
 * desplegable con la etapa actual marcada. Solo ofrece las etapas que el
 * servidor acepta (`next_stages`); "En camino" pide la guía antes de confirmar.
 */
function StageSelect({ order, busy, onMove }) {
  const { t } = useLang();
  const [target, setTarget] = useState("");
  const [tracking, setTracking] = useState(order.tracking_number || "");
  const [trackUrl, setTrackUrl] = useState(order.tracking_url || "");
  const next = order.next_stages || [];
  const current = order.terminal && order.terminal !== "payment_pending" ? TERMINAL_BY_KEY[order.terminal] : STAGE_BY_KEY[order.stage];
  const submit = (e) => { e.preventDefault(); if (!target) return; onMove(target, target === "in_transit" ? { trackingNumber: tracking.trim(), trackingUrl: trackUrl.trim() } : {}); setTarget(""); };
  return (
    <form className="ord-edit-row ord-stage-form" onSubmit={submit}>
      <select className="adm-sel" value={target} onChange={(e) => setTarget(e.target.value)} disabled={busy || !next.length} style={{ flex: 1, minWidth: 160 }}>
        <option value="">{t("adm.ord.currentStage", { stage: current ? t(current.label) : order.stage })}</option>
        {next.map((k) => <option key={k} value={k}>→ {t(STAGE_BY_KEY[k].label)}</option>)}
      </select>
      {target === "in_transit" && (
        <>
          <input value={tracking} placeholder={t("adm.ord.trackingPh")} onChange={(e) => setTracking(e.target.value)} />
          <input type="url" value={trackUrl} placeholder={t("adm.ord.trackingUrlPh")} onChange={(e) => setTrackUrl(e.target.value)} />
        </>
      )}
      <button className="btn-sm primary" disabled={!target || busy}><Icon name="check" size={14} />{t("adm.ord.applyStage")}</button>
    </form>
  );
}

function OrderDetail({ order, onPatched, onGoCosts, onMove }) {
  const { t, lang } = useLang();
  const { toast } = useFeedback();
  const addr = order.shipping_address;
  const [tracking, setTracking] = useState(order.tracking_number || "");
  const [trackUrl, setTrackUrl] = useState(order.tracking_url || "");
  const [note, setNote] = useState(order.owner_note || "");
  const [busy, setBusy] = useState("");
  useEffect(() => { setTracking(order.tracking_number || ""); setTrackUrl(order.tracking_url || ""); setNote(order.owner_note || ""); }, [order]);

  const saveTracking = async () => {
    setBusy("tracking");
    try {
      const o = await setOrderTracking(order.id, { trackingNumber: tracking.trim(), trackingUrl: trackUrl.trim() });
      toast({ tone: "success", title: t("adm.ord.trackingSaved") });
      onPatched(o);
    } catch (e) { toast({ tone: "error", title: stageErrorText(t, e, "adm.ord.saveFailed") }); } finally { setBusy(""); }
  };
  const saveNote = async () => {
    setBusy("note");
    try {
      const o = await setOrderNote(order.id, note.trim());
      toast({ tone: "success", title: t("adm.ord.noteSaved") });
      onPatched(o);
    } catch (e) { toast({ tone: "error", title: stageErrorText(t, e, "adm.ord.saveFailed") }); } finally { setBusy(""); }
  };
  const history = order.stage_history || [];

  return (
    <div className="ord-detail-grid" onClick={(e) => e.stopPropagation()}>
      <div>
        <b>{t("adm.ord.itemsTitle")}</b>
        <ul>
          {order.items.map((it) => (
            <li key={it.id} className="ord-li">
              <div className="ord-li-row">
                <span>
                  {it.quantity > 1 && <em className="ord-qty">{it.quantity}× </em>}
                  {it.title}
                  {it.has_prescription && <span className="ord-rx" title={t("adm.ord.rxTitle")}><Icon name="glasses" size={12} />{t("adm.ord.rx")}</span>}
                </span>
                <b>{fmtMoney(it.total, order.currency_code, lang)}</b>
              </div>
              {it.has_prescription && it.prescription_id && <RxImages prescriptionId={it.prescription_id} />}
            </li>
          ))}
        </ul>
        <p className="ord-totals muted">
          {t("adm.ord.totalsLine", {
            items: fmtMoney(order.item_total, order.currency_code, lang),
            shipping: fmtMoney(order.shipping_total, order.currency_code, lang),
            tax: fmtMoney(order.tax_total, order.currency_code, lang),
          })}
        </p>
        <OrderCostMini orderId={order.id} onGoCosts={onGoCosts} />
        {history.length > 0 && (
          <>
            <b style={{ display: "block", marginTop: 12 }}>{t("adm.ord.timeline")}</b>
            <ul className="ord-timeline">
              {history.slice().reverse().map((h, i) => (
                <li className="ord-tl" key={i}><b>{STAGE_BY_KEY[h.stage] ? t(STAGE_BY_KEY[h.stage].label) : h.stage}</b><span>{new Date(h.at).toLocaleString(lang === "en" ? "en-US" : "es")}</span></li>
              ))}
            </ul>
          </>
        )}
      </div>
      <div>
        <b>{addr ? t("adm.ord.deliveryTitle") : t("adm.ord.pickupTitle")}</b>
        {addr ? (
          <p className="ord-addr">
            <span><Icon name="mapPin" size={14} />{[addr.address_1, addr.address_2].filter(Boolean).join(", ")}{addr.city ? `, ${addr.city}` : ""}{addr.postal_code ? ` (${addr.postal_code})` : ""}</span>
            <span><Icon name="user" size={14} />{order.customer.name || "—"}{order.customer.phone ? ` · ${order.customer.phone}` : ""}</span>
            <span><Icon name="mail" size={14} />{order.customer.email || "—"}</span>
            {order.shipping_method && <span><Icon name="truck" size={14} />{order.shipping_method}</span>}
          </p>
        ) : (
          <p className="ord-addr muted">
            <span><Icon name="store" size={14} />{t("adm.ord.noAddress")}</span>
            <span><Icon name="user" size={14} />{order.customer.name || "—"}{order.customer.phone ? ` · ${order.customer.phone}` : ""}</span>
            <span><Icon name="mail" size={14} />{order.customer.email || "—"}</span>
          </p>
        )}
        {order.seller_code && <p className="ord-addr"><span><Icon name="sellers" size={14} />{t("adm.ord.seller")}: <b>{order.seller_code}</b>{order.seller_source ? <span className="adm-chip neutral" style={{ marginLeft: 6 }}>{t(`adm.src.${order.seller_source}`) === `adm.src.${order.seller_source}` ? order.seller_source : t(`adm.src.${order.seller_source}`)}</span> : null}</span></p>}
        <b style={{ display: "block", marginTop: 12 }}>{t("adm.ord.changeStage")}</b>
        <StageSelect order={order} busy={busy === "stage"} onMove={onMove} />
        {order.lab_stage && <p className="ord-addr muted"><span><Icon name="lab" size={14} />{t("adm.ord.labPinned", { stage: t(STAGE_BY_KEY[order.lab_stage]?.label ?? order.lab_stage) })}</span></p>}

        <b style={{ display: "block", marginTop: 12 }}>{t("adm.ord.tracking")}</b>
        <div className="ord-edit-row">
          <input value={tracking} aria-label={t("adm.ord.trackingPh")} placeholder={t("adm.ord.trackingPh")} onChange={(e) => setTracking(e.target.value)} />
          <input type="url" value={trackUrl} aria-label={t("adm.ord.trackingUrlPh")} placeholder={t("adm.ord.trackingUrlPh")} onChange={(e) => setTrackUrl(e.target.value)} />
          <button type="button" className="btn-sm primary" disabled={busy === "tracking" || (tracking.trim() === (order.tracking_number || "") && trackUrl.trim() === (order.tracking_url || ""))} onClick={saveTracking}><Icon name="save" size={14} />{t("adm.ord.save")}</button>
        </div>
        <b style={{ display: "block", marginTop: 12 }}>{t("adm.ord.note")}</b>
        <div className="ord-edit-row">
          <textarea value={note} aria-label={t("adm.ord.note")} maxLength={1000} placeholder={t("adm.ord.notePh")} onChange={(e) => setNote(e.target.value)} />
          <button type="button" className="btn-sm primary" disabled={busy === "note" || note.trim() === (order.owner_note || "")} onClick={saveNote}><Icon name="save" size={14} />{t("adm.ord.save")}</button>
        </div>
        <p className="muted" style={{ fontSize: 12, marginTop: 6 }}><Icon name="sheet" size={12} /> {t("adm.ord.sheetSync")}</p>
      </div>
    </div>
  );
}

// Enlace directo a un pedido (`/admin?tab=orders&order=<id>`), tal como lo
// enlaza la hoja de Google (Archivo → receta / foto de la prueba virtual).
function deepLinkedOrder() {
  if (typeof window === "undefined") return "";
  return (new URLSearchParams(window.location.search).get("order") || "").trim();
}

/**
 * Pantalla de pestaña `orders` (Pedidos). Props: onGoCosts, sellers, params. El contexto, los datos y las
 * reglas están en la cabecera de este archivo.
 */
export function Orders({ onGoCosts, sellers = [], params = {}, me = null }) {
  const { t, lang } = useLang();
  const { toast } = useFeedback();
  // La tienda y el período salen de la barra global; las dos filtran la lista en el servidor.
  const sf = useStoreFilter(me);
  const per = usePeriodFilter();
  const store = sf.isAll ? "" : sf.storeId;
  const storeById = new Map(sf.stores.map((x) => [x.id, x]));
  // Llega desde la hoja (`?order=`) o desde otra pantalla del panel (`go("orders", {...})`).
  const [linked] = useState(() => params.order || deepLinkedOrder());
  // «Todo»: un enlace a un pedido o `preset: "all"` (Vendedores, Costos) piden SIN fechas, como antes; un aviso lo dice y se quita con un clic.
  const [allDates, setAllDates] = useState(() => Boolean(linked) || params.preset === "all");
  const [query, setQuery] = useState(linked || params.q || "");
  const [debounced, setDebounced] = useState(linked || params.q || "");
  const [stage, setStage] = useState(params.stage || "");
  const [terminal, setTerminal] = useState(params.terminal || "");
  const [rx, setRx] = useState("");
  const [seller, setSeller] = useState(params.seller || "");
  const tableRef = useRef(null);
  const [page, setPage] = useState(0);
  const [openId, setOpenId] = useState(null);
  const [busyId, setBusyId] = useState(null);
  const [data, setData] = useState(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [reloadKey, setReloadKey] = useState(0);
  const sp = useLazySalePanel({ me, onChanged: () => setReloadKey((k) => k + 1) });
  const from = allDates ? "" : per.from;
  const to = allDates ? "" : per.to;

  useEffect(() => { const id = setTimeout(() => setDebounced(query.trim()), 300); return () => clearTimeout(id); }, [query]);
  useEffect(() => { setPage(0); }, [debounced, from, to, stage, terminal, rx, seller, store]);

  useEffect(() => {
    let alive = true;
    setLoading(true);
    fetchOrders({ q: debounced, from, to, stage, terminal, hasPrescription: rx, seller, store, limit: PAGE_SIZE, offset: page * PAGE_SIZE })
      .then((result) => {
        if (!alive) return;
        setData(result); setError("");
        if (linked && debounced === linked) {
          const hit = (result?.orders ?? []).find((o) => o.id === linked || `#${o.display_id}` === linked);
          if (hit) setOpenId(hit.id);
        }
      })
      .catch((e) => {
        if (!alive) return;
        setError(e.status === 401 ? t("adm.err.sessionExpired") : stageErrorText(t, e, "adm.err.orders.loadFailed"));
        if (e.status === 401) setData(null);
      })
      .finally(() => alive && setLoading(false));
    return () => { alive = false; };
  }, [debounced, from, to, stage, terminal, rx, seller, store, page, reloadKey]);

  const orders = data?.orders ?? [];
  const count = data?.count ?? 0;
  const pages = Math.max(1, Math.ceil(count / PAGE_SIZE));
  const hasFilters = stage || terminal || rx || seller || debounced;
  const openOrder = openId ? orders.find((o) => o.id === openId) || null : null;
  // De dónde viene cada pedido: la tienda online (con el nombre de su web si lo tiene) o la tienda que lo vendió.
  const originText = (o) => {
    // Con la web llevada como una tienda del panel, su código delante (Op4 · la web de donde vino).
    if (o.channel !== "pos") return [webStoreLabel(sf.stores, t, { short: true }), o.storefront?.name || o.storefront?.host].filter(Boolean).join(" · ");
    const st = storeById.get(o.establishment_id);
    return st ? [st.code, st.name].filter(Boolean).join(" · ") : "—";
  };

  async function move(order, target, opts) {
    setBusyId(order.id);
    try {
      const updated = await setOrderStage(order.id, target, opts);
      const reached = STAGE_BY_KEY[updated?.stage ?? target];
      toast({ tone: "success", title: t("adm.ord.moved", { order: orderLabel(order), stage: reached ? t(reached.label) : target }), message: updated?.__notified ? t("adm.ord.notified") : undefined });
      setReloadKey((k) => k + 1);
    } catch (e) {
      toast({ tone: "error", title: stageErrorText(t, e), duration: 8000 });
    } finally { setBusyId(null); }
  }

  // Un pedido editado (guía/nota) se repinta en sitio: el servidor devolvió la verdad.
  const patch = (o) => { if (o) setData((d) => d ? { ...d, orders: d.orders.map((x) => (x.id === o.id ? o : x)) } : d); };

  // El CSV de siempre (mismas columnas), ahora desde la barra global.
  const exportCsv = () => {
    const stageText = (o) => o.terminal && o.terminal !== "payment_pending" ? t(TERMINAL_BY_KEY[o.terminal].label) : t(STAGE_BY_KEY[o.stage]?.label || o.stage);
    const csv = ordersToCsv(orders, [
      [t("adm.col.order"), (o) => orderLabel(o)], [t("adm.ord.colOrigin"), originText], [t("adm.col.date"), (o) => shortDate(o.created_at, lang)],
      [t("adm.ord.colCustomer"), (o) => o.customer.name || ""], [t("adm.login.email"), (o) => o.customer.email || ""], [t("adm.sel.phone"), (o) => o.customer.phone || ""],
      [t("adm.ord.colDelivery"), (o) => o.shipping_address?.city || t("adm.ord.pickup")], [t("adm.col.total"), (o) => Number(o.total || 0).toFixed(2)],
      [t("adm.ord.colStage"), stageText], [t("adm.ord.tracking"), (o) => o.tracking_number || ""], [t("adm.ord.seller"), (o) => o.seller_code || ""],
      [t("adm.col.items"), (o) => o.items.map((i) => `${i.quantity}× ${i.title}`).join(" | ")], [t("adm.ord.note"), (o) => o.owner_note || ""],
    ]);
    downloadText(`pedidos-${todayYmd()}.csv`, csv);
  };
  useRegisterExport(orders.length ? menuHandlers({ targetRef: tableRef, title: t("adm.ord.title"), onCsv: exportCsv, name: "pedidos", meta: `${sf.isAll ? t("adm.ex.scope.all") : sf.isWeb ? t("adm.ex.scope.web") : `${sf.store?.code || ""} ${sf.store?.name || ""}`.trim()} · ${allDates ? t("adm.f6.ord.allDates") : `${per.from} → ${per.to}`}` }) : null);

  // Total de LO QUE SE VE (la página): solo si todos los pedidos van en la misma moneda.
  const currencies = new Set(orders.map((o) => o.currency_code));
  const cur = currencies.size === 1 ? [...currencies][0] : null;
  const totals = cur && orders.length ? { total: orders.reduce((a, o) => a + (Number(o.total) || 0), 0) } : undefined;

  const cols = useMemo(() => [
    { key: "number", header: t("adm.col.order"), level: 1, get: (o) => orderLabel(o), render: (o) => (
      <span><b>{orderLabel(o)}</b>
        {o.has_prescription && <span className="ord-rx" title={t("adm.ord.rxTitle")}><Icon name="glasses" size={13} /></span>}
        {o.has_tryon && <span className="ord-tryon" title={t("adm.ord.tryonTitle")}><Icon name="camera" size={13} /></span>}
        {o.owner_note && <span className="ord-tryon" title={o.owner_note}><Icon name="clipboard" size={13} /></span>}
      </span>) },
    { key: "origin", header: t("adm.ord.colOrigin"), level: 3, phoneRank: 3, get: (o) => originText(o), render: (o) => (
      o.channel !== "pos" ? (
        <span className="ord-origin web" title={originText(o)}><Icon name="globe" size={13} /><b>{t("adm.ord.originWeb")}</b>{(o.storefront?.name || o.storefront?.host) && <small>{o.storefront.name || o.storefront.host}</small>}</span>
      ) : (
        <span className="ord-origin" title={originText(o)}><i className="dot" style={{ background: storeById.get(o.establishment_id)?.color || "var(--adm-line)" }} /><b>{storeById.get(o.establishment_id)?.code || "—"}</b>{storeById.get(o.establishment_id)?.name && <small>{storeById.get(o.establishment_id).name}</small>}</span>
      )) },
    { key: "created_at", header: t("adm.col.date"), level: 3, get: (o) => o.created_at, render: (o) => shortDate(o.created_at, lang) },
    { key: "customer", header: t("adm.ord.colCustomer"), level: 3, phoneRank: 1, get: (o) => o.customer?.name || o.customer?.email || "", render: (o) => (
      <span><span title={o.customer.email || ""}>{o.customer.name || o.customer.email || "—"}</span>{o.seller_code && <span className="adm-chip gold ord-seller-chip">{o.seller_code}</span>}<RxUseChip use={o.rx_use} /></span>) },
    { key: "delivery", header: t("adm.ord.colDelivery"), level: 3, get: (o) => o.shipping_address?.city || t("adm.ord.pickup"), render: (o) => (
      <span className="ord-deliv"><Icon name={o.shipping_address?.city ? "truck" : "store"} size={13} />{o.shipping_address?.city || t("adm.ord.pickup")}</span>) },
    { key: "total", header: t("adm.col.total"), level: 2, type: "money", get: (o) => Number(o.total) || 0, render: (o) => fmtMoney(o.total, o.currency_code, lang), totalRender: (v) => fmtMoney(v, cur, lang) },
    { key: "stage", header: t("adm.ord.colStage"), level: 3, phoneRank: 2, get: (o) => (o.terminal && o.terminal !== "payment_pending" ? t(TERMINAL_BY_KEY[o.terminal].label) : t(STAGE_BY_KEY[o.stage]?.label || o.stage)), render: (o) => <StageBadge order={o} /> },
    { key: "advance", header: t("adm.ord.colAdvance"), level: 3, type: "action", always: true, render: (o) => ((o.next_stages || []).length ? <StageControl order={o} busy={busyId === o.id} onMove={(target, opts) => move(o, target, opts)} /> : null) },
  ], [t, lang, busyId, sf.stores, cur]); // eslint-disable-line react-hooks/exhaustive-deps

  const scopeText = sf.isAll ? t("adm.ex.scope.all") : sf.isWeb ? t("adm.ex.scope.web") : `${sf.store?.code || ""} ${sf.store?.name || ""}`.trim();

  return (
    <div className="adm-section ord-f6">
      <PageHeader title={t("adm.ord.title")} icon="orders" subtitle={t("adm.f6.ord.sub")}
        meta={<span className="muted ord-scope"><Icon name="calendar" size={12} /> {scopeText} · {allDates ? t("adm.f6.ord.allDates") : `${per.from} → ${per.to}`}</span>} />

      <FilterFold className="adm-card ord-filters" count={[stage, terminal, rx, seller].filter(Boolean).length}
        lead={(
          <FormRow label={t("adm.f6.ord.searchLbl")}>
            <span className="adm-find compact" title={t("adm.ord.searchTitle")}>
              <Icon name="search" size={15} />
              <input placeholder={t("adm.ord.search")} value={query} onChange={(e) => setQuery(e.target.value)} />
              {query && <button type="button" className="adm-find-x" title={t("adm.ord.clear")} aria-label={t("adm.ord.clear")} onClick={() => setQuery("")}><Icon name="close" size={12} /></button>}
            </span>
          </FormRow>
        )}
        tail={(
          <div className="ord-filter-actions">
            {hasFilters && <button type="button" className="ux-btn" onClick={() => { setStage(""); setTerminal(""); setRx(""); setSeller(""); setQuery(""); }}><Icon name="close" size={14} />{t("adm.ord.clearFilters")}</button>}
            <button type="button" className="ux-btn" onClick={() => setReloadKey((k) => k + 1)} title={t("adm.sec.refresh")} aria-label={t("adm.sec.refresh")}><Icon name="refresh" size={15} /></button>
          </div>
        )}>
        <FormRow label={t("adm.ord.stage")}>
          <select className="ux-input" value={stage} onChange={(e) => setStage(e.target.value)}>
            <option value="">{t("adm.ord.allF")}</option>
            {STAGES.map((s) => <option key={s.key} value={s.key}>{t(s.label)}</option>)}
          </select>
        </FormRow>
        <FormRow label={t("adm.ord.state")}>
          <select className="ux-input" value={terminal} onChange={(e) => setTerminal(e.target.value)}>
            <option value="">{t("adm.ord.allM")}</option>
            {TERMINALS.map((s) => <option key={s.key} value={s.key}>{t(s.label)}</option>)}
          </select>
        </FormRow>
        <FormRow label={t("adm.ord.kind")}>
          <select className="ux-input" value={rx} onChange={(e) => setRx(e.target.value)}>
            <option value="">{t("adm.ord.allM")}</option>
            <option value="true">{t("adm.ord.withRx")}</option>
            <option value="false">{t("adm.ord.withoutRx")}</option>
          </select>
        </FormRow>
        <FormRow label={t("adm.ord.seller")}>
          <select className="ux-input" value={seller} onChange={(e) => setSeller(e.target.value)}>
            <option value="">{t("adm.ord.allM")}</option>
            <option value="none">{t("adm.ord.noSeller")}</option>
            {sellers.map((s) => <option key={s.code} value={s.code}>{s.code} · {s.name}</option>)}
          </select>
        </FormRow>
      </FilterFold>

      {allDates && (
        <p className="ord-alldates muted"><Icon name="info" size={13} /> {t("adm.f6.ord.allDatesNote")} <button type="button" className="ux-btn" onClick={() => setAllDates(false)}>{t("adm.f6.ord.useBar")}</button></p>
      )}
      {error && !orders.length && <ErrorState error={new Error(error)} onRetry={() => setReloadKey((k) => k + 1)} />}
      {error && orders.length > 0 && <ErrorState stale compact error={new Error(error)} onRetry={() => setReloadKey((k) => k + 1)} />}
      {data?.truncated && <div className="adm-find-note muted">{t("adm.ord.truncated", { n: data.scan_limit })}</div>}

      <Section title={t("adm.ord.title")} icon="orders" level={3} flush>
        <div ref={tableRef}>
          <DataTable
            id="orders" cols={cols} rows={orders} rowKey="id" totals={totals} totalsLabel={t("adm.f6.ord.pageTotal", { n: orders.length })}
            loading={loading} skeleton refreshing={loading && orders.length > 0} cards dense pageSize={0}
            emptyText={hasFilters ? t("adm.ord.noResults") : t("adm.ord.noneInRange")} emptyIcon="orders"
            onRowClick={(o) => setOpenId(o.id)} rowTitle={t("adm.sd.openHint")} activeKey={openId}
          />
        </div>
        <div className="adm-pager">
          <span className="muted">
            {count === 0 ? t("adm.ord.pagerEmpty") : t("adm.ord.pagerRange", { first: page * PAGE_SIZE + 1, last: Math.min((page + 1) * PAGE_SIZE, count), total: int(count) })}
            {loading && orders.length ? t("adm.ord.updating") : ""}
          </span>
          <div>
            <button className="ux-btn" disabled={page === 0 || loading} onClick={() => setPage((p) => Math.max(0, p - 1))}>{t("adm.ord.prev")}</button>
            <span className="adm-pager-n">{page + 1} / {pages}</span>
            <button className="ux-btn" disabled={page + 1 >= pages || loading} onClick={() => setPage((p) => p + 1)}>{t("adm.ord.next")}</button>
          </div>
        </div>
      </Section>

      <Drawer open={Boolean(openOrder)} onClose={() => setOpenId(null)} width={760}
        title={openOrder ? `${t("adm.col.order")} ${orderLabel(openOrder)}` : ""} subtitle={openOrder ? `${shortDate(openOrder.created_at, lang)} · ${originText(openOrder)}` : undefined}
        footer={openOrder ? (
          <>
            <button type="button" className="ux-btn" onClick={() => setOpenId(null)}>{t("adm.f6.ord.close")}</button>
            <button type="button" className="ux-btn primary" onClick={() => sp.open({ orderId: openOrder.id }, {})}><Icon name="receipt" size={14} />{t("adm.f6.ord.viewSheet")}</button>
          </>
        ) : null}>
        {openOrder && (
          <>
            <p className="ord-drawer-badge"><StageBadge order={openOrder} /></p>
            <OrderDetail order={openOrder} onPatched={patch} onGoCosts={onGoCosts} onMove={(target, opts) => move(openOrder, target, opts)} />
          </>
        )}
      </Drawer>
      {sp.panel}
    </div>
  );
}

export default Orders;
