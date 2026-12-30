// Dónde se usa: en toda pantalla que liste ventas o pedidos — Ventas de tienda
// (PosSales), Pedidos y etapas (StoreOrders, también dentro del Ejecutivo),
// Estado de cuenta (StoreStatement), Mi panel y Cobros pendientes. Al pulsar
// una venta o un pedido se abre esta ficha delante de la pantalla (fondo
// atenuado) con TODO: cliente, montura y lentes con foto (y la receta para
// quien puede verla), la ETAPA del pedido con su línea de tiempo y los botones
// para avanzarla, importes, cobros (y registrar uno), documentos e historial.
// Desde aquí también se entrega y se anula (o se pide anular).
//
//   const sp = useSalePanel({ me, onChanged: reload });
//   <tr onClick={() => sp.open(sale.id, { economics: row })}>…</tr>      // venta de caja
//   <tr onClick={() => sp.open({ orderId: order.id })}>…</tr>            // pedido web (sin venta de caja)
//   {sp.panel}
//
// Datos: GET /admin/pos/sales/:id (venta, cobros, seguros), GET …/documents?kind=receipt
// (líneas con foto, cliente, impuesto, impresiones — sin registrar impresión),
// GET /admin/pos/customers/:id (correo) y, solo para administradores, supervisores
// y encargados, GET …/documents?kind=job (valores de la receta). La etapa y, para
// un pedido web, los artículos, la dirección y los cobros de Medusa: GET
// /admin/order-board/:id (la venta de caja lleva `order_id`; un pedido de caja
// abierto por `orderId` lleva `pos_sale_id` y pasa a la ficha de venta). Avanzar
// = POST /admin/order-board/:id/stage con una de `next_stages`. Costo, comisión y
// ganancia nunca se piden aquí: llegan en `economics` desde la lista que ya los
// tenía (y solo si el servidor los dio).
// ── Mapa del módulo (FD · 6-dic-2026) ──
// Lee: GET /admin/order-board/:id, /admin/pos/context, /admin/pos/customers/:id, /admin/pos/sales/:id,
//      /admin/pos/sales/:id/documents (rutas detectadas en el código; las de lectura pasan por useAdminQuery/adminCache)
// Escribe: POST /admin/order-board/:id/stage, POST /admin/pos/sales/:id, POST /admin/pos/sales/:id/delete, POST
//          /admin/pos/sales/:id/deliver, POST /admin/pos/sales/:id/move, POST /admin/pos/sales/:id/payments, POST
//          /admin/pos/sales/:id/store-frame-cost, POST /admin/pos/sales/:id/store-frame-photo y 1 más (toda escritura
//          invalida la caché por prefijo)
// Usa: CostBreakdown.jsx, MissingData.jsx, PaymentCorrection.jsx, PosCapture.jsx, PosFramePhoto.jsx, PosRx.jsx,
//      SaleDocuments.jsx, StageBar.jsx, VisualAcuityCard.jsx y 10 más
// Estilos: sale-date.css, sale-detail.css
// F32: evolución de la receta (RxHistory.jsx: GET /admin/patients/:id), foto en grande y accesos a «Editar pedido».
// Lo usan: CashReport.jsx, PosCash.jsx, PosSale.jsx, PosSales.jsx, StoreOrders.jsx, StoreStatement.jsx,
//          ui/useLazySalePanel.jsx
import VisualAcuityCard, { VisualAcuityView } from "./VisualAcuityCard.jsx";
import { clinicalBody, clinicalForm, clinicalProblem } from "./visualAcuity.js";
import MissingData from "./MissingData.jsx";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useLang } from "../i18n/LanguageContext.jsx";
import { useFeedback } from "../components/Feedback.jsx";
import Icon from "./icons.jsx";
import { STAGES, STAGE_BY_KEY, money, orderLabel, setOrderStage, stageErrorText } from "./adminOrders.js";
import { adminFetch } from "./adminApi.js";
import { DELETE_REASONS, collectPayment, deleteSale, deliverSale, fetchCustomer, fetchSale, fetchSaleDocument, methodName, moveSale, photoDataUrl, posContext, setStoreFrameCost, setStoreFramePhoto, updateSale, voidSale } from "./posApi.js";
import PosCapture from "./PosCapture.jsx";
import RxForm from "./PosRx.jsx";
import { EMPTY_RX, fromRx, hasRxErrors, inferType, num, toRx, validateRx } from "./rxRules.js";
import PaymentCorrection from "./PaymentCorrection.jsx";
import { STORE_MARK_CSS, marksFor, storeMarkHtml } from "./print/storeMark.js";
import SaleDocuments from "./SaleDocuments.jsx";
import EditSaleWindow from "./EditSaleWindow.jsx";
import Modal from "./ui/Modal.jsx";
import { SaleRxHistory } from "./RxHistory.jsx";
import { editTabBlock } from "./pos/editTabs.js";
import { humanizeChange } from "./pos/correction.js";
import { RxUseChip, RxUseLine, WorkingRxTable } from "./pos/RxUseNote.jsx";
import PosFramePhoto from "./PosFramePhoto.jsx";
import { WearingPhotoPanel } from "./WearingPhoto.jsx";
import { StageChip, STAGE_ICON, STAGE_INDEX, nextForward, stageLabel } from "./StageBar.jsx";
import { DESIGNS, MATERIALS, PHOTO, AR_OPTIONS, L } from "../data/lensPricing.js";
import CostBreakdown from "./CostBreakdown.jsx";
import { ageOrMissing, ageYearsText, patientAge } from "./pos/age.js";
import { bilingual, docLineWarranties, warrantyDate, warrantyStatus } from "./pos/warranty.js";
import { warrantyZoneHtml } from "./SaleDocuments.jsx";
import { monthsText, warrantyTitle } from "./pos/WarrantyOffer.jsx";
import { todayIn } from "./SaleDateCard.jsx";
import "./f24-ticket-age-warranty.css";
import "./sale-detail.css";
import "./sale-date.css";

const fmt = (v, lang) => (v ? new Date(v).toLocaleString(lang === "en" ? "en-US" : "es-US", { dateStyle: "medium", timeStyle: "short" }) : "—");
const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;
/** Un YYYY-MM-DD como fecha local (new Date("2026-10-01") sería medianoche UTC: un día antes en América). */
const dayLabel = (day, lang) => {
  if (!day) return "—";
  if (!DAY_RE.test(day)) return fmt(day, lang);
  const d = new Date(Number(day.slice(0, 4)), Number(day.slice(5, 7)) - 1, Number(day.slice(8, 10)));
  return d.toLocaleDateString(lang === "en" ? "en-US" : "es", { year: "numeric", month: "short", day: "numeric" });
};
const bi = (o, lang) => (o ? o[lang] || o.es || "" : "");
const fmtRx = (v, digits = 2, sign = true) => (v === null || v === undefined ? null : `${sign && Number(v) > 0 ? "+" : ""}${Number(v).toFixed(digits)}`);
const errKey = (e) => (e?.reason ? `adm.err.pos.${e.reason}` : e?.message?.startsWith("adm.") ? e.message : "adm.err.pos.generic");

/** Receta = dato de salud: valores solo para administradores, supervisores y encargados; el resto ve «con/sin receta». */
export const canSeeRx = (who) => Boolean(who) && (who.is_admin !== false || ["supervisor", "manager"].includes(who.role));

// El contexto del POS (tiendas, formas de pago, permisos) se pide una vez por sesión del panel.
let ctxPromise = null;
const loadCtx = () => {
  if (!ctxPromise) ctxPromise = posContext().catch((e) => { ctxPromise = null; throw e; });
  return ctxPromise;
};

const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

/** Receta de solo lectura: misma cuadrícula que la ficha de laboratorio, sin controles. */
function RxGrid({ rx }) {
  const { t } = useLang();
  const cell = (v) => (v == null ? <td className="empty">—</td> : <td>{v}</td>);
  const prism = (e) => (e?.prism == null ? null : `${fmtRx(e.prism, 2, false)}${e.base ? ` ${e.base}` : ""}`);
  return (
    <div className="sd-rx-scroll">
      <table className="sd-rx-grid">
        <thead>
          <tr><th /><th>{t("adm.sd.rx.sph")}</th><th>{t("adm.sd.rx.cyl")}</th><th>{t("adm.sd.rx.axis")}</th><th>{t("adm.sd.rx.add")}</th><th>{t("adm.sd.rx.prism")}</th><th>{t("adm.sd.rx.pd")}</th></tr>
        </thead>
        <tbody>
          {["od", "os"].map((eye) => {
            const e = rx?.[eye] || {};
            return (
              <tr key={eye}>
                <th>{t(`adm.sd.rx.${eye}`)}</th>
                {cell(fmtRx(e.sph))}{cell(fmtRx(e.cyl))}{cell(e.axis == null ? null : String(e.axis))}{cell(fmtRx(e.add))}{cell(prism(e))}{cell(fmtRx(rx?.[`pd_${eye}`], 2, false))}
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

/**
 * «Corregir datos»: cliente, receta nueva, entrega, fecha prometida y nota
 * interna (POST /admin/pos/sales/:id). Solo se manda lo que cambió; el
 * servidor vuelve a validar todo con las reglas de la caja y nunca toca
 * artículos, precios ni cobros.
 */
function SaleEditForm({ part = "data", sale, customer, address, rx, rxAllowed, startWithRx = false, rxMulti = false, busy, onSave, onCancel }) {
  // «Graduación pendiente» (backend lib/rx-pending.ts): la receta se escribe aquí por primera vez.
  const rxPending = sale.rx_pending === true && !rx;
  const { t } = useLang();
  const { toast } = useFeedback();
  const initCust = useMemo(() => ({
    first_name: customer?.first_name || "", last_name: customer?.last_name || "", email: customer?.email || "", phone: customer?.phone || "", birth_date: customer?.birth_date || "",
    address_1: address?.address_1 || "", city: address?.city || "", province: address?.province || "", postal_code: address?.postal_code || "",
  }), [customer, address]);
  const [cust, setCust] = useState(initCust);
  useEffect(() => setCust(initCust), [initCust]);
  const [delivery, setDelivery] = useState(sale.delivery === "ship" ? "ship" : "pickup");
  const [promised, setPromised] = useState(sale.promised_on || "");
  const [note, setNote] = useState(sale.internal_note || "");
  const [rxOpen, setRxOpen] = useState(startWithRx);
  const isRx = part === "rx";
  // Pendiente: el formulario arranca en el tipo del lente vendido (un progresivo pide la adición).
  const initRx = useMemo(() => (rx ? fromRx(rx) : rxPending ? { ...EMPTY_RX, type: rxMulti ? "multifocal" : "sv", od: { ...EMPTY_RX.od }, os: { ...EMPTY_RX.os } } : null), [rx, rxPending, rxMulti]);
  const [rxForm, setRxForm] = useState(initRx);
  useEffect(() => setRxForm(initRx), [initRx]);
  const [showRxErrors, setShowRxErrors] = useState(false);
  // Agudeza visual y ojo dominante de esa receta (VisualAcuityCard.jsx).
  const initClinical = rx?.clinical || null;
  const [vaForm, setVaForm] = useState(() => clinicalForm(initClinical));
  useEffect(() => setVaForm(clinicalForm(initClinical)), [initClinical]);

  const custChanged = Boolean(customer) && JSON.stringify(cust) !== JSON.stringify(initCust);
  const rxChanged = rxOpen && Boolean(rxForm) && JSON.stringify(rxForm) !== JSON.stringify(initRx);
  const body = () => {
    const b = {};
    if (custChanged) {
      const hasAddr = cust.address_1 || cust.city || cust.postal_code;
      b.customer = {
        first_name: cust.first_name, last_name: cust.last_name, email: cust.email, phone: cust.phone, birth_date: cust.birth_date || null,
        address: hasAddr ? { address_1: cust.address_1, city: cust.city, province: cust.province || null, postal_code: cust.postal_code, country_code: "us" } : null,
      };
    }
    if (delivery !== (sale.delivery === "ship" ? "ship" : "pickup")) b.delivery = delivery;
    if ((promised || null) !== (sale.promised_on || null)) b.promised_on = promised || null;
    if (note.trim() !== (sale.internal_note || "").trim()) b.internal_note = note.trim() || null;
    const clinicalChanged = rxOpen && JSON.stringify(clinicalBody(vaForm)) !== JSON.stringify(clinicalBody(clinicalForm(initClinical)));
    if (rxChanged || clinicalChanged) b.prescription = { rx: toRx(rxForm), rx_date: rxForm.rx_date || null, clinical: clinicalBody(vaForm) };
    return b;
  };
  const changes = Object.keys(body()).length;
  const save = () => {
    if (rxChanged && hasRxErrors(validateRx(rxForm, rxForm.type || inferType(rxForm)).errors)) { setShowRxErrors(true); return; }
    if (rxOpen && clinicalProblem(vaForm)) { toast({ tone: "error", title: t("adm.va.badLong") }); return; }
    // La receta que estaba pendiente necesita al menos la esfera de los dos ojos.
    if (rxPending && rxOpen && (num(rxForm?.od?.sph) === null || num(rxForm?.os?.sph) === null)) { setShowRxErrors(true); return; }
    onSave(body());
  };
  const field = (k, label, extra = {}) => (
    <label className="sd-edit-field"><span>{t(label)}</span><input value={cust[k]} onChange={(e) => setCust((c) => ({ ...c, [k]: e.target.value }))} aria-label={t(label)} disabled={busy} {...extra} /></label>
  );
  return (
    <div className="sd-edit adm-noprint">
      <p className="sd-edit-title">{t("adm.sd.edit.title")}</p>
      {!isRx && <p className="sd-hint">{t("adm.sd.edit.hint")}</p>}
      {isRx ? null : customer ? (
        <fieldset className="sd-edit-group">
          <legend>{t("adm.sd.edit.customer")}</legend>
          <div className="sd-edit-grid">
            {field("first_name", "adm.sd.edit.firstName")}
            {field("last_name", "adm.sd.edit.lastName")}
            {field("email", "adm.sd.edit.email", { type: "email", inputMode: "email" })}
            {field("phone", "adm.sd.edit.phone", { inputMode: "tel" })}
            {field("birth_date", "adm.sd.edit.birthDate", { type: "date" })}
            {field("address_1", "adm.sd.edit.address")}
            {field("city", "adm.sd.edit.city")}
            {field("province", "adm.sd.edit.province")}
            {field("postal_code", "adm.sd.edit.zip", { inputMode: "numeric" })}
          </div>
          <small className="sd-hint">{t("adm.sd.edit.customerHint")}</small>
        </fieldset>
      ) : sale.customer_id ? <p className="sd-hint">{t("adm.sd.edit.loading")}</p> : null}
      {!isRx && <><div className="sd-edit-grid">
        <label className="sd-edit-field"><span>{t("adm.sd.edit.delivery")}</span>
          <select value={delivery} onChange={(e) => setDelivery(e.target.value)} aria-label={t("adm.sd.edit.delivery")} disabled={busy}>
            <option value="pickup">{t("adm.sd.delivery.pickup")}</option>
            <option value="ship">{t("adm.sd.delivery.ship")}</option>
          </select>
        </label>
        <label className="sd-edit-field"><span>{t("adm.sd.edit.promised")}</span><input type="date" value={promised} onChange={(e) => setPromised(e.target.value)} aria-label={t("adm.sd.edit.promised")} disabled={busy} /></label>
      </div>
      <label className="sd-edit-field"><span>{t("adm.sd.edit.note")}</span>
        <textarea rows={3} maxLength={1000} value={note} onChange={(e) => setNote(e.target.value)} placeholder={t("adm.sd.edit.notePh")} aria-label={t("adm.sd.edit.note")} disabled={busy} />
      </label></>}
      {isRx && !initRx && <p className="sd-empty">{t("adm.f27.noRxToEdit")}</p>}
      {isRx && rxAllowed && initRx && (
        <fieldset className="sd-edit-group">
          <legend>{t(rxPending ? "adm.sd.edit.rxAdd" : "adm.sd.edit.rx")}</legend>
          {!rxOpen ? (
            <div><button type="button" className="btn-sm" disabled={busy} onClick={() => setRxOpen(true)}><Icon name="eye" size={13} /> {t(rxPending ? "adm.sd.edit.rxAdd" : "adm.sd.edit.rxEdit")}</button></div>
          ) : (
            <>
              <RxForm value={rxForm} onChange={setRxForm} mode="new" disabled={busy} showErrors={showRxErrors} idp="sd-edit-rx" />
              <VisualAcuityCard value={vaForm} onChange={setVaForm} disabled={busy} idp="sd-edit-va" />
              <small className="sd-hint">{t(rxPending ? "adm.sd.edit.rxAddHint" : "adm.sd.edit.rxHint")}</small>
            </>
          )}
        </fieldset>
      )}
      {!(isRx && !initRx) && <div className="sd-void-row">
        <button type="button" className="btn-sm primary" disabled={busy || !changes} onClick={save}><Icon name="check" size={14} /> {t("adm.sd.edit.save")}</button>
        <button type="button" className="btn-sm" disabled={busy} onClick={onCancel}>{t("adm.sd.edit.cancel")}</button>
      </div>}
    </div>
  );
}

/** F32: la foto de la montura al frente, con la ventana emergente del panel (fondo difuminado, Esc, clic fuera, foco). */
function FramePhotoZoom({ photo, onClose }) {
  const { t } = useLang();
  const [src, setSrc] = useState(photo.src);
  return (
    <Modal open onClose={onClose} size="lg" className="sd-photo-modal" scrimClass="sd-photo-scrim" title={photo.title}
      footer={<button type="button" className="ux-btn" data-autofocus onClick={onClose}>{t("adm.sd.close")}</button>}>
      <img className="sd-photo-big" data-testid="frame-photo-big" src={src} alt={photo.title} onError={() => setSrc(photo.fallback)} />
    </Modal>
  );
}

function Section({ icon, title, right, children }) {
  return (
    <section className="sd-card">
      <h3 className="sd-card-head"><Icon name={icon} size={14} /> {title}{right && <span className="sd-right">{right}</span>}</h3>
      {children}
    </section>
  );
}

/** Etiqueta de un código de lente de un pedido web (lensPricing.js), o el código tal cual. */
const lensCodeLabel = (list, code, lang) => { if (!code) return ""; const x = (Array.isArray(list) ? list : []).find((i) => i.id === code); return x ? L(x.label, lang) : String(code); };
const lensChipsOf = (lens, lang) => (lens ? [lensCodeLabel(DESIGNS, lens.design_code, lang), lensCodeLabel(MATERIALS, lens.material_code, lang), lensCodeLabel(PHOTO, lens.photo_code, lang), lensCodeLabel(AR_OPTIONS, lens.ar_code, lang)].filter(Boolean) : []);
/** Proveedor de pago de Medusa, legible: «pp_stripe_stripe» → «stripe»; el manual del POS, «caja». */
const providerName = (id, t) => { const k = String(id || "").replace(/^pp_/, "").split("_")[0]; return !k ? "—" : k === "system" ? t("adm.sd.order.posSale") : k; };

/**
 * Cuándo alcanzó el pedido cada etapa: el historial que escribe transitionOrderStage
 * (`stage_history`), y si falta, lo que Medusa registró (creación, preparación,
 * envío, entrega) o la entrega en caja. null = sin fecha conocida.
 */
export function stageDateOf(order, key) {
  if (!order) return null;
  const hist = (order.stage_history || []).filter((h) => h.stage === key).at(-1)?.at;
  if (hist) return hist;
  const live = (order.fulfillments || []).filter((f) => !f.canceled_at);
  switch (key) {
    case "confirmed": return order.created_at || null;
    case "shipped": return live.map((f) => f.packed_at || f.created_at).find(Boolean) || null;
    case "in_transit": return live.map((f) => f.shipped_at).find(Boolean) || null;
    case "delivered": return live.map((f) => f.delivered_at).find(Boolean) || order.pos_delivered_at || null;
    default: return null;
  }
}

/**
 * Bloque «Etapa del pedido»: la línea de las cinco etapas con su fecha, el
 * estado terminal si lo hay, y un botón por cada etapa que el servidor acepta
 * ahora (`next_stages`) — la siguiente natural en primario. Lo usan la ficha
 * de venta (por `sale.order_id`) y la de pedido web.
 */
function StageBlock({ order, state, moving, onMove, tracking, setTracking }) {
  const { t, lang } = useLang();
  if (state === "none") return <p className="sd-empty">{t("adm.sd.stage.noOrder")}</p>;
  if (state === "loading" || !order) return <p className="sd-hint">{state === "error" ? t("adm.sd.stage.failed") : t("adm.sd.stage.loading")}</p>;
  const cur = order.terminal ? -1 : STAGE_INDEX[order.stage] ?? 0;
  const next = order.next_stages || [];
  const natural = nextForward(order);
  const needsTracking = next.includes("in_transit");
  return (
    <>
      <ol className="sd-stages">
        {STAGES.map((st, i) => {
          const at = stageDateOf(order, st.key);
          const tone = order.terminal ? "off" : i < cur ? "done" : i === cur ? "current" : "todo";
          return (
            <li key={st.key} className={`sd-stage ${tone}`}>
              <span className="sd-stage-dot"><Icon name={STAGE_ICON[st.key]} size={12} /></span>
              <b>{t(st.label)}</b>
              <small>{at && tone !== "todo" ? fmt(at, lang) : tone === "current" ? t("adm.sd.stage.now") : t("adm.sd.stage.pendingStep")}</small>
            </li>
          );
        })}
      </ol>
      {order.terminal && <div className={`sd-banner ${order.terminal === "payment_pending" ? "warn" : "bad"}`}>{t("adm.sd.stage.terminal", { state: stageLabel(order.terminal, t) })}</div>}
      {order.pos_delivered_at && <p className="sd-hint"><Icon name="hand" size={12} /> {t("adm.sd.stage.posDelivered")} · {fmt(order.pos_delivered_at, lang)}</p>}
      {next.length ? (
        <div className="sd-stage-actions adm-noprint">
          {needsTracking && <input value={tracking} onChange={(e) => setTracking(e.target.value)} placeholder={t("adm.sd.stage.tracking")} aria-label={t("adm.sd.stage.tracking")} />}
          {next.map((k) => (
            <button key={k} type="button" className={`btn-sm ${k === natural ? "primary" : ""}`} disabled={moving} onClick={() => onMove(k)} title={t(STAGE_BY_KEY[k].action)}>
              <Icon name={STAGE_ICON[k]} size={13} /> {t("adm.sd.stage.moveTo", { stage: t(STAGE_BY_KEY[k].label) })}
            </button>
          ))}
        </div>
      ) : !order.terminal && <p className="sd-hint">{t("adm.sd.stage.none")}</p>}
    </>
  );
}

/**
 * Props: `saleId` (venta de caja) o `orderId` (pedido de Medusa, p. ej. web),
 * `open`, `onClose`, `onChanged` (tras cobrar/entregar/anular/avanzar, para
 * que la lista se refresque), `me` (GET /admin/team/me; sin él se usa el
 * contexto del POS), `economics` (fila de /admin/sales-analytics/sales con
 * cost/fee/commission/profit/margin_pct, opcional), `ctx` (contexto del POS si
 * la pantalla ya lo tiene; opcional).
 */
/**
 * Montura de la tienda fuera de catálogo: subir o cambiar su foto después de la
 * venta (POST /admin/pos/sales/:id/store-frame-photo). La foto se guarda con las
 * imágenes públicas del catálogo y sale en el recibo, el correo y esta ficha.
 * `onSaved(url)` pinta la foto nueva sin recargar la ficha.
 */
function StoreFramePhotoControl({ saleId, has, onSaved }) {
  const { t } = useLang();
  const { toast } = useFeedback();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const onFile = async (f) => {
    setBusy(true);
    try {
      const photo = await photoDataUrl(f);
      const r = await setStoreFramePhoto(saleId, photo);
      if (r?.photo_url) onSaved(r.photo_url);
      setOpen(false);
      toast({ tone: "success", title: t("adm.pos.store.photoSaved") });
    } catch (e) {
      toast({ tone: "error", title: t(e?.message?.startsWith("adm.") ? e.message : "adm.err.pos.photo_upload_failed") });
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="sd-sfphoto adm-noprint">
      {!has && !open && <small className="sd-muted">{t("adm.pos.store.photoMissing")}</small>}
      {!open ? (
        <button type="button" className="btn-xs" onClick={() => setOpen(true)}><Icon name="camera" size={13} /> {t(has ? "adm.pos.store.photoChange" : "adm.pos.store.photoAdd")}</button>
      ) : (
        <div className="sd-sfphoto-pick">
          <PosCapture onFile={onFile} cameraLabel={t("adm.pos.own.photo")} fileLabel={t("adm.pos.own.file")} busy={busy} busyLabel={t("adm.wear.loading")} previewAlt={t("adm.pos.store.tag")} />
          <button type="button" className="btn-xs" disabled={busy} onClick={() => setOpen(false)}>{t("adm.wear.cancel")}</button>
        </div>
      )}
    </div>
  );
}

/**
 * Costo de la montura de la tienda fuera de catálogo (T09): lo que la óptica pagó por ella. Solo lo ve quien tiene
 * «Ver costos» (el servidor no manda el dato a nadie más) y solo lo escribe «Gestionar costos» (`can_edit`). Una venta
 * anterior al campo no lo tiene: se dice «Costo sin definir», nunca $0.00. `onSaved(centavos)` repinta sin recargar.
 */
function StoreFrameCostControl({ saleId, cost, onSaved }) {
  const { t, lang } = useLang();
  const { toast } = useFeedback();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [val, setVal] = useState("");
  const known = cost.cost_cents != null;
  const s = String(val).trim();
  const n = Number(s.replace(/[$,\s]/g, ""));
  const bad = s !== "" && (!Number.isFinite(n) || n < 0 || n > 5000);
  const save = async () => {
    if (!s || bad) return;
    setBusy(true);
    try {
      const r = await setStoreFrameCost(saleId, n);
      onSaved(r.cost_cents);
      setOpen(false);
      toast({ tone: "success", title: t("adm.sd.sfCost.saved") });
    } catch (e) {
      toast({ tone: "error", title: t(e?.message?.startsWith("adm.") ? e.message : "adm.err.pos.generic") });
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="sd-sfcost adm-noprint">
      <span>{t("adm.sd.sfCost.label")}: {known ? <b>{money(cost.cost_cents / 100, "usd", lang)}</b> : <span className="adm-chip warn">{t("adm.sd.sfCost.undefined")}</span>}</span>
      {cost.can_edit && !open && (
        <button type="button" className="btn-xs" onClick={() => { setVal(known ? String(cost.cost_cents / 100) : ""); setOpen(true); }}>{t(known ? "adm.sd.sfCost.change" : "adm.sd.sfCost.add")}</button>
      )}
      {cost.can_edit && open && (
        <div className="sd-sfcost-edit">
          <span className="sd-sfcost-in"><b>$</b>
            <input inputMode="decimal" maxLength={9} value={val} placeholder="0.00" aria-label={t("adm.sd.sfCost.label")} aria-invalid={bad || undefined} autoFocus
              onChange={(e) => setVal(e.target.value.replace(/[^\d.]/g, ""))} onKeyDown={(e) => { if (e.key === "Enter") save(); }} enterKeyHint="done" />
          </span>
          <button type="button" className="btn-xs primary" disabled={busy || !s || bad} onClick={save}>{t("adm.sd.sfCost.save")}</button>
          <button type="button" className="btn-xs" disabled={busy} onClick={() => setOpen(false)}>{t("adm.wear.cancel")}</button>
          {bad && <small className="field-err" role="alert">{t("adm.pos.store.costRange", { max: 5000 })}</small>}
        </div>
      )}
      <small className="sd-muted">{t("adm.sd.sfCost.hint")}</small>
    </div>
  );
}

/**
 * Componente React `SaleDetailPanel`. Props: saleId: givenSaleId, orderId: givenOrderId, open, onClose,
 * onChanged, me, economics, ctx: givenCtx. El contexto, los datos y las reglas están en la cabecera de este
 * archivo.
 */
export default function SaleDetailPanel({ saleId: givenSaleId, orderId: givenOrderId = null, open, onClose, onChanged, me, economics = null, ctx: givenCtx = null }) {
  const { t, lang } = useLang();
  const { toast, confirm } = useFeedback();
  const [ctx, setCtx] = useState(givenCtx);
  const [data, setData] = useState(null);
  const [doc, setDoc] = useState(null);
  const [customer, setCustomer] = useState(null);
  const [rxDoc, setRxDoc] = useState(null);
  const [state, setState] = useState("idle");
  const [busy, setBusy] = useState(false);
  const [pay, setPay] = useState({ method_code: "", amount: "", details: {} });
  const [voiding, setVoiding] = useState({ open: false, reason: "", note: "" });
  // Después de la venta: "move" (otra tienda) o "delete"; solo uno abierto a la vez.
  const [mode, setMode] = useState(null);
  // F27 «Editar pedido»: la sección abierta (null = ventana cerrada) y si ya se guardó algo en ella.
  const [editTab, setEditTab] = useState(null);
  const [editSaved, setEditSaved] = useState(false);
  const loadedId = useRef(null);
  // F32: foto de montura abierta en grande y cuántas veces se guardó la receta (para releer su evolución).
  const [zoom, setZoom] = useState(null);
  const [rxRev, setRxRev] = useState(0);
  const openEdit = (tab) => { setEditSaved(false); setMode(null); setEditTab(tab); };
  const [moveTo, setMoveTo] = useState("");
  const [del, setDel] = useState({ reason: "", note: "" });
  const [tick, setTick] = useState(0);
  // El pedido de Medusa detrás (etapa, next_stages, historial; artículos y cobros de un pedido web).
  const [order, setOrder] = useState(null);
  const [orderState, setOrderState] = useState("idle");
  const [moving, setMoving] = useState(false);
  const [tracking, setTracking] = useState("");
  const [oTick, setOTick] = useState(0);
  const panelRef = useRef(null);
  const m = (v) => money(v, "usd", lang);

  useEffect(() => { if (givenCtx) setCtx(givenCtx); else loadCtx().then(setCtx).catch(() => setCtx({ stores: [], payment_methods: [], void_reasons: [], can_void: false })); }, [givenCtx]);

  const who = me || (ctx && ctx.role !== undefined ? { is_admin: ctx.is_admin, role: ctx.role } : null);
  // Por rol (administración, supervisión, encargado); la receta de UNA venta la ve además quien la hizo (`permissions.can_view_rx`).
  const roleSeesRx = canSeeRx(who);

  // Un pedido de caja abierto por `orderId` lleva `pos_sale_id`: se pinta la ficha de venta completa.
  const saleId = givenSaleId || (!givenSaleId && order && givenOrderId && order.id === givenOrderId ? order.pos_sale_id : null) || null;
  const orderMode = !saleId && Boolean(givenOrderId);

  // Carga: venta + documento (líneas, cliente, impuesto, impresiones) y, aparte, correo del cliente y receta.
  useEffect(() => {
    // Se espera al contexto (una vez por sesión): decide qué rol tiene quien mira y, con él, si se pide la receta.
    if (!open || !saleId || !ctx) return undefined;
    let on = true;
    // Releer la MISMA venta (tras guardar) no la borra de la pantalla: la ventana «Editar pedido» sigue abierta con lo nuevo.
    if (loadedId.current !== saleId) {
      loadedId.current = saleId;
      setState("loading");
      setData(null); setDoc(null); setCustomer(null); setRxDoc(null);
      setEditTab(null);
    }
    setPay({ method_code: "", amount: "", details: {} });
    setVoiding({ open: false, reason: "", note: "" });
    setMode(null); setMoveTo(""); setDel({ reason: "", note: "" });
    Promise.all([fetchSale(saleId), fetchSaleDocument(saleId, "receipt").then((r) => r.document).catch(() => null)])
      .then(([d, dc]) => {
        if (!on) return;
        setData(d); setDoc(dc); setState("ok");
        if (d.sale.customer_id) fetchCustomer(d.sale.customer_id).then((r) => on && setCustomer(r.customer || null)).catch(() => null);
        if ((roleSeesRx || d.permissions?.can_view_rx) && dc?.lines?.some((l) => l.prescription_id)) fetchSaleDocument(saleId, "job").then((r) => on && setRxDoc(r.document)).catch(() => on && setRxDoc({ tickets: [] }));
      })
      .catch((e) => { if (on) { setState("error"); toast({ tone: "error", title: t(errKey(e)) }); } });
    return () => { on = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, saleId, tick, roleSeesRx, Boolean(ctx)]);

  // El pedido: el dado (`orderId`) o el de la venta (`sale.order_id`). Sin pedido, sin etapas.
  const orderIdToLoad = givenOrderId || data?.sale?.order_id || null;
  // El tablero de pedidos no admite al vendedor (boardAccessFor: forbidden_role):
  // no se pide, y la sección de etapa no se pinta en vez de decir «no se pudo
  // leer», que suena a avería.
  const canReadBoard = !who || who.is_admin !== false || who.role === "supervisor" || who.role === "manager";
  useEffect(() => {
    if (!open) return undefined;
    if (!canReadBoard) { setOrder(null); setOrderState("none"); return undefined; }
    if (!orderIdToLoad) { if (givenSaleId && data) { setOrder(null); setOrderState("none"); } else { setOrder(null); setOrderState("idle"); } return undefined; }
    let on = true;
    setOrderState("loading");
    setTracking("");
    adminFetch(`/admin/order-board/${encodeURIComponent(orderIdToLoad)}`)
      .then((r) => { if (on) { setOrder(r.order || null); setOrderState(r.order ? "ok" : "error"); } })
      .catch(() => { if (on) { setOrder(null); setOrderState("error"); } });
    return () => { on = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, orderIdToLoad, tick, oTick, Boolean(data), canReadBoard]);
  useEffect(() => { if (!open) { setOrder(null); setOrderState("idle"); } }, [open]);
  // Sin venta (ficha de pedido web, o cerrada): nada de la venta anterior se queda pintado.
  useEffect(() => { if (!saleId) { loadedId.current = null; setData(null); setDoc(null); setCustomer(null); setRxDoc(null); setState("idle"); setEditTab(null); } }, [saleId]);
  useEffect(() => { if (!open) { loadedId.current = null; setEditTab(null); } }, [open]);
  useEffect(() => { setZoom(null); }, [open, givenSaleId, givenOrderId]);

  // Avanzar (o retroceder la nota de laboratorio): una de `next_stages`, confirmada; el servidor devuelve el pedido ya movido.
  const moveStage = async (stage) => {
    if (!order) return;
    const st = STAGE_BY_KEY[stage];
    const n = data?.sale?.number || orderLabel(order);
    if (!(await confirm({ title: t("adm.sd.stage.confirm", { n, stage: t(st.label) }), message: t(st.action) }))) return;
    setMoving(true);
    try {
      const after = await setOrderStage(order.id, stage, { trackingNumber: stage === "in_transit" ? tracking.trim() : "" });
      if (after) setOrder((o) => ({ ...(o || {}), ...after })); else setTick((x) => x + 1);
      toast({ tone: "success", title: t("adm.sd.stage.moved", { stage: t(st.label) }) });
      onChanged?.();
    } catch (e) { toast({ tone: "error", title: stageErrorText(t, e) }); }
    finally { setMoving(false); }
  };

  // Cajón abierto: sin scroll detrás, foco dentro, Escape cierra, y al cerrar vuelve el foco a la fila.
  useEffect(() => {
    if (!open) return undefined;
    const prev = document.activeElement;
    const prevOverflow = document.body.style.overflow;
    document.body.classList.add("sd-open");
    document.body.style.overflow = "hidden";
    const id = setTimeout(() => panelRef.current?.focus(), 30);
    return () => {
      clearTimeout(id);
      document.body.classList.remove("sd-open");
      document.body.style.overflow = prevOverflow;
      if (prev && typeof prev.focus === "function") prev.focus();
    };
  }, [open]);

  const onKey = (e) => {
    if (e.key === "Escape") { e.stopPropagation(); onClose?.(); return; }
    if (e.key !== "Tab" || !panelRef.current) return;
    const items = [...panelRef.current.querySelectorAll(FOCUSABLE)].filter((el) => el.offsetParent !== null);
    if (!items.length) { e.preventDefault(); return; }
    const first = items[0];
    const last = items[items.length - 1];
    if (e.shiftKey && (document.activeElement === first || document.activeElement === panelRef.current)) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
  };

  const s = data?.sale;
  const rxAllowed = roleSeesRx || Boolean(data?.permissions?.can_view_rx);
  const store = useMemo(() => (s && ctx ? (ctx.stores || []).find((x) => x.id === s.establishment_id) : null), [s, ctx]);
  const terminal = store?.terminals?.find((x) => x.id === s?.terminal_id) || null;
  const methods = useMemo(() => (ctx?.payment_methods || []).filter((x) => (!store || (store.payment_methods || []).includes(x.code)) && !(x.kind === "insurance" || x.receivable)), [ctx, store]);
  const meth = methods.find((x) => x.code === pay.method_code);
  // El monto propuesto es el saldo; cambia cuando la venta cambia (tras un cobro parcial).
  useEffect(() => { if (s) setPay((p) => ({ ...p, amount: s.balance > 0 ? String(s.balance) : "" })); }, [s?.balance]); // eslint-disable-line react-hooks/exhaustive-deps

  const run = async (fn, ok) => {
    setBusy(true);
    try {
      const r = await fn();
      if (r?.sale) setData((d) => ({ ...d, sale: r.sale }));
      toast({ tone: "success", title: ok(r) });
      // Entregar / anular mueven el pedido de Medusa (entrega en caja, cancelación): la etapa se relee.
      setOTick((n) => n + 1);
      onChanged?.();
    } catch (e) { toast({ tone: "error", title: t(errKey(e)) }); }
    finally { setBusy(false); }
  };
  const collect = () => run(
    () => collectPayment(s.id, payRow()),
    () => { setPay({ method_code: "", amount: "", details: {} }); return t("adm.pos.sales.collected"); },
  );
  const deliver = async () => {
    if (!(await confirm({ title: t("adm.pos.sales.deliverConfirm", { n: s.number }), message: s.has_wearing_photo ? `${t("adm.wear.compare")} ${t("adm.ops.deliver.body")}` : t("adm.ops.deliver.body") }))) return;
    run(() => deliverSale(s.id), () => t("adm.pos.sales.delivered"));
  };
  // HU-32: the whole balance and the hand-over in one call (POST …/deliver with payments).
  const payRow = () => [{ method_code: pay.method_code, amount: pay.amount, details: pay.details }];
  const collectAndDeliver = async () => {
    if (!(await confirm({ title: t("adm.ops.collectDeliver.confirm", { v: m(s.balance), n: s.number }), message: t("adm.ops.collectDeliver.hint") }))) return;
    run(
      () => deliverSale(s.id, payRow()),
      () => { setPay({ method_code: "", amount: "", details: {} }); return t("adm.ops.collectDeliver.done"); },
    );
  };
  // The footer shortcut: the balance as the amount and the collection form in view.
  const collectRef = useRef(null);
  const startCollectDeliver = () => {
    setPay((p) => ({ ...p, amount: String(s.balance) }));
    collectRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
    collectRef.current?.querySelector("select")?.focus();
  };
  const doVoid = () => run(
    () => voidSale(s.id, voiding.reason, voiding.note),
    (r) => { setVoiding({ open: false, reason: "", note: "" }); return r.requested ? t("adm.pos.sales.voidRequested") : t("adm.pos.sales.voided"); },
  );

  const afterEdit = () => { setEditSaved(true); setTick((n) => n + 1); setOTick((n) => n + 1); };
  const saveEdit = (patch) => run(
    () => updateSale(s.id, patch),
    () => { afterEdit(); if (patch.prescription) setRxRev((n) => n + 1); return t("adm.sd.edit.saved"); },
  );
  const doMove = async () => {
    const target = (ctx?.stores || []).find((x) => x.id === moveTo);
    if (!target || !(await confirm({ title: t("adm.sd.move.confirm", { n: s.number, store: `${target.code} · ${target.name}` }), message: t("adm.sd.move.hint") }))) return;
    run(() => moveSale(s.id, target.id), (r) => { setMode(null); setMoveTo(""); setTick((n) => n + 1); return t("adm.sd.move.done", { n: r.sale?.number || "" }); });
  };
  const doDelete = async () => {
    if (!(await confirm({ title: t("adm.sd.del.confirm", { n: s.number }), message: t("adm.sd.del.hint") }))) return;
    setBusy(true);
    try {
      await deleteSale(s.id, del.reason, del.note);
      toast({ tone: "success", title: t("adm.sd.del.done") });
      onChanged?.();
      onClose?.();
    } catch (e) { toast({ tone: "error", title: t(errKey(e)) }); }
    finally { setBusy(false); }
  };

  if (!open || typeof document === "undefined") return null;

  const status = !s ? null : s.status === "voided" ? ["voided", "bad"] : s.delivered_at ? ["delivered", "ok"] : s.balance > 0 ? ["balance", "warn"] : ["completed", ""];
  const lines = doc?.lines || [];
  const custName = doc?.customer?.name || [customer?.first_name, customer?.last_name].filter(Boolean).join(" ") || "";
  const custPhone = customer?.phone || doc?.customer?.phone || "";
  const rxFor = (line) => (rxDoc?.tickets || []).find((tk) => tk.line?.prescription_id && tk.line.prescription_id === line.prescription_id)?.rx || null;
  const methodLabel = (p) => methodName((ctx?.payment_methods || []).find((x) => x.code === p.method_code), t, lang) || bi(p.method, lang) || p.method_code;
  const econ = economics && (economics.profit != null || economics.cost != null || economics.commission != null) ? economics : null;
  // T18: «Costo» = solo materiales (waterfall.cogs); comisión del cobro, del vendedor y reserva van aparte.
  const wf = econ?.waterfall || null;
  const costOf = (r) => (wf ? wf.cogs : r.cost == null ? null : Number(r.cost) || 0);
  const pct = (v) => (v == null || Number.isNaN(Number(v)) ? "—" : `${Math.round(Number(v) * 10) / 10}%`);

  // Historial: lo que pasó, en orden, desde las marcas de tiempo y los cobros; lo prometido al final si falta.
  const history = !s ? [] : [
    { at: s.created_at, key: "created", tone: "accent", icon: "receipt", what: t("adm.sd.h.created"), sub: [s.seller_code, terminal?.code].filter(Boolean).join(" · ") },
    ...s.payments.map((p, i) => ({
      at: p.created_at, key: `p${i}`, tone: p.kind === "refund" ? "bad" : "ok", icon: "dollar",
      what: `${t(`adm.sd.h.${p.kind}`)} · ${m(p.amount)}`, sub: [methodLabel(p), p.reference].filter(Boolean).join(" · "),
    })),
    s.void_requested_at ? { at: s.void_requested_at, key: "voidAsked", tone: "warn", icon: "alert", what: t("adm.sd.h.voidAsked"), sub: [s.void_reason ? t(`adm.pos.void.${s.void_reason}`) : "", s.void_note].filter(Boolean).join(" · ") } : null,
    s.delivered_at ? { at: s.delivered_at, key: "delivered", tone: "ok", icon: "hand", what: t("adm.sd.h.delivered"), sub: "" } : null,
    s.edited_at ? { at: s.edited_at, key: "edited", tone: "", icon: "edit", what: t("adm.sd.h.edited"), sub: "" } : null,
    ...(s.previous_numbers || []).map((pn, i) => ({ at: pn.moved_at, key: `mv${i}`, tone: "accent", icon: "store", what: t("adm.sd.h.moved", { n: pn.number }), sub: "" })),
    s.voided_at ? { at: s.voided_at, key: "voided", tone: "bad", icon: "undo", what: t("adm.sd.h.voided"), sub: [s.void_reason ? t(`adm.pos.void.${s.void_reason}`) : "", s.void_note].filter(Boolean).join(" · ") } : null,
  ].filter(Boolean).sort((a, b) => new Date(a.at) - new Date(b.at));
  if (s && s.promised_on && !s.delivered_at && s.status !== "voided") history.push({ at: null, key: "promised", tone: "", icon: "clock", future: true, what: t("adm.sd.h.promised"), sub: `${dayLabel(s.promised_on, lang)} · ${t("adm.sd.h.pending")}` });

  const canCollect = s && s.status !== "voided" && s.balance > 0;
  const canDeliver = s && s.status !== "voided" && !s.delivered_at;
  // One step for both (HU-32), only when the amount typed is exactly the balance.
  const canCollectDeliver = canCollect && canDeliver;
  const fullAmount = s ? Math.round((Number(pay.amount) || 0) * 100) === Math.round(s.balance * 100) : false;
  const canVoidBtn = s && s.status !== "voided";
  // Lo que el servidor dice que esta persona puede hacer con la venta (lib/sale-permissions.ts); cada ruta lo vuelve a comprobar.
  const perms = data?.permissions || {};
  const moveTargets = (ctx?.stores || []).filter((x) => s && x.id !== s.establishment_id);
  // F27: los artículos y los pagos los corrige solo dueño/superadmin (así lo exige el servidor); el costo, «Gestionar costos».
  const canData = Boolean(perms.can_edit);
  const canLines = canData && (!who || who.is_admin !== false);
  const canEditSale = Boolean(s) && s.status !== "voided" && (canData || Boolean(data?.store_frame_cost?.can_edit));

  // F32: accesos directos a «Editar pedido», con el mismo motivo de bloqueo que sus pestañas. Una venta anulada no se edita.
  const editable = Boolean(s) && s.status !== "voided";
  const editPerms = { canData, canLines, canCost: Boolean(data?.store_frame_cost?.can_edit), rxAllowed };
  const editLink = (tab, label, icon, testid, cls) => {
    const why = editTabBlock(tab, editPerms);
    return (
      <button type="button" className={`btn-xs adm-noprint ${cls}`} data-testid={testid} disabled={busy || Boolean(why)} title={why ? t(why) : undefined} onClick={() => openEdit(tab)}>
        <Icon name={why ? "lock" : icon} size={13} /> {label}
      </button>
    );
  };
  // F32: la evolución va una sola vez, bajo la primera línea con receta.
  const rxLines = lines.filter((l) => l.prescription_id);
  const rxIds = new Set(rxLines.map((l) => l.prescription_id));

  // Pedido web (sin venta de caja): cabecera, cliente, artículos, importes y cobros salen del pedido.
  const o = orderMode ? order : null;
  const oStage = o ? (o.terminal === "canceled" || o.terminal === "refunded" ? "voided" : o.terminal || o.stage) : null;
  const oStoreLabel = o ? (o.channel === "pos" ? ((ctx?.stores || []).find((x) => x.id === o.establishment_id) || null) : null) : null;
  const oHistory = !o ? [] : [
    { at: o.created_at, key: "created", tone: "accent", icon: "receipt", what: t("adm.sd.h.created"), sub: o.seller_code || "" },
    ...(o.stage_history || []).map((h, i) => ({ at: h.at, key: `h${i}`, tone: h.stage === "delivered" ? "ok" : "", icon: STAGE_ICON[h.stage] || "box", what: stageLabel(h.stage, t), sub: "" })),
    ...(o.payments || []).filter((p) => p.captured > 0 || p.refunded > 0).map((p, i) => ({ at: p.captured_at || p.created_at, key: `p${i}`, tone: p.refunded > 0 && p.captured === 0 ? "bad" : "ok", icon: "dollar", what: `${t("adm.sd.pay.captured")} · ${money(p.captured, p.currency_code, lang)}`, sub: providerName(p.provider_id, t) })),
  ].filter((h) => h.at).sort((a, b) => new Date(a.at) - new Date(b.at));
  const headNumber = s ? s.number : o ? orderLabel(o) : "…";
  const stageRight = order && orderState === "ok" ? <StageChip stage={order.terminal === "canceled" || order.terminal === "refunded" ? "voided" : order.terminal || order.stage} t={t} /> : null;
  const stageSection = !canReadBoard ? null : (
    <Section icon="layers" title={t("adm.sd.sec.stage")} right={stageRight}>
      <StageBlock order={order} state={orderState} moving={moving} onMove={moveStage} tracking={tracking} setTracking={setTracking} />
    </Section>
  );

  // Color y nombre salen de donde los de los tickets: el documento de la venta y, si no lo trae, la ficha de la tienda. Un pedido web no tiene tienda.
  const printStore = s
    ? (doc?.store || store ? { code: doc?.store?.code || store?.code, name: doc?.store?.name || store?.name, color: doc?.store?.color || store?.color || null } : null)
    : oStoreLabel ? { code: oStoreLabel.code, name: oStoreLabel.name, color: oStoreLabel.color || null } : null;

  // F27: los formularios de siempre (datos, receta y pagos), ahora como secciones de la ventana «Editar pedido».
  const editForm = (part) => (
    <SaleEditForm key={part} part={part} sale={s} customer={customer} address={order?.shipping_address || null}
      rx={(rxDoc?.tickets || []).find((tk) => tk.rx)?.rx || null} rxAllowed={rxAllowed} startWithRx={part === "rx"}
      rxMulti={lines.some((l) => l.lens && l.lens.category && l.lens.category !== "sv")} busy={busy} onSave={saveEdit} onCancel={() => setEditTab(null)} />
  );
  const editWindow = editTab && s && canEditSale ? (
    <EditSaleWindow
      tab={editTab} setTab={setEditTab} onClose={() => setEditTab(null)} sale={s} doc={doc} ctx={ctx} detailLines={data?.lines || []}
      frameCost={data?.store_frame_cost || null} rx={(rxDoc?.tickets || []).find((tk) => tk.rx)?.rx || null}
      canLines={canLines} canData={canData} rxAllowed={rxAllowed} tick={tick} saved={editSaved}
      printer={terminal?.printer ?? doc?.terminal?.printer ?? null}
      onSaved={() => { afterEdit(); onChanged?.(); }}
      renderData={() => editForm("data")}
      renderRx={() => editForm("rx")}
      renderPay={() => (
        <PaymentCorrection
          key={(s.payments || []).map((p) => `${p.id}:${p.amount}`).join()}
          sale={s}
          methods={ctx?.payment_methods || []}
          storeMethods={store?.payment_methods || null}
          storeLabel={store ? store.code : ""}
          onCancel={() => setEditTab(null)}
          onDone={(r) => { if (r?.sale) setData((d) => ({ ...d, sale: r.sale })); afterEdit(); onChanged?.(); }}
        />
      )}
    />
  ) : null;

  return (<>{createPortal(
    <div className="sd-root" role="presentation" onKeyDown={onKey}>
      <div className="sd-backdrop" onClick={onClose} aria-hidden="true" />
      <aside className="sd-panel" role="dialog" aria-modal="true" aria-label={`${orderMode ? t("adm.sd.order.title") : t("adm.sd.title")} ${headNumber}`} tabIndex={-1} ref={panelRef}>
        <header className="sd-head">
          {/* F25: la ficha IMPRESA empieza con la franja de color de su tienda, como los tickets (en pantalla no se ve). */}
          {printStore && (
            <>
              <style>{STORE_MARK_CSS}</style>
              <div className="sd-printband" dangerouslySetInnerHTML={{ __html: storeMarkHtml(marksFor(printStore)) }} />
            </>
          )}
          <div className="sd-head-row">
            <div style={{ minWidth: 0 }}>
              <p className="sd-kicker">{orderMode ? t("adm.sd.order.title") : t("adm.sd.title")}</p>
              <h2 className="sd-number">
                {headNumber}
                {status && <span className={`adm-chip ${status[1]}`}>{t(`adm.sd.st.${status[0]}`)}</span>}
                {s?.void_requested_at && s.status !== "voided" && <span className="adm-chip warn">{t("adm.sd.st.voidAsked")}</span>}
                {o && <StageChip stage={oStage} t={t} />}
                {o && !o.terminal && <span className={`adm-chip ${o.paid ? "ok" : "warn"}`}>{t(o.paid ? "adm.sd.order.paid" : "adm.sd.order.unpaid")}</span>}
              </h2>
            </div>
            <div className="sd-head-actions adm-noprint">
              <button type="button" className="sd-icobtn" onClick={() => window.print()} title={t("adm.sd.print")} aria-label={t("adm.sd.print")} disabled={!s && !o}><Icon name="printer" size={15} /></button>
              <button type="button" className="sd-icobtn" onClick={onClose} title={t("adm.sd.close")} aria-label={t("adm.sd.close")}><Icon name="close" size={16} /></button>
            </div>
          </div>
          {s && (
            <ul className="sd-meta">
              <li><Icon name="calendar" size={13} /> <b>{fmt(s.created_at, lang)}</b></li>
              {(store || doc?.store) && <li><span className="sd-dot" style={{ background: store?.color || "var(--adm-line)" }} /> {t("adm.sd.store")}: <b>{store ? `${store.code} · ${store.name}` : `${doc.store.code} · ${doc.store.name}`}</b></li>}
              {s.seller_code && <li><Icon name="user" size={13} /> {t("adm.sd.seller")}: <b>{s.seller_code}</b></li>}
              {(s.previous_numbers || []).length > 0 && <li><Icon name="history" size={13} /> {t("adm.sd.movedFrom", { n: s.previous_numbers.map((x) => x.number).join(", ") })}</li>}
              {(terminal?.code || doc?.terminal?.code) && <li><Icon name="store" size={13} /> {t("adm.sd.terminal")}: <b>{terminal?.code || doc.terminal.code}</b></li>}
            </ul>
          )}
          {o && (
            <ul className="sd-meta">
              <li><Icon name="calendar" size={13} /> <b>{fmt(o.created_at, lang)}</b></li>
              <li>{o.channel === "pos" ? <span className="sd-dot" style={{ background: oStoreLabel?.color || "var(--adm-line)" }} /> : <Icon name="globe" size={13} />} {t("adm.sd.store")}: <b>{o.channel === "pos" ? (oStoreLabel ? `${oStoreLabel.code} · ${oStoreLabel.name}` : o.establishment_id || "—") : [t("adm.sd.order.web"), o.storefront?.name || o.storefront?.host].filter(Boolean).join(" · ")}</b></li>
              {o.seller_code && <li><Icon name="user" size={13} /> {t("adm.sd.order.seller")}: <b>{o.seller_code}</b></li>}
              {o.has_prescription && <li><Icon name="eye" size={13} /> <b>{t("adm.sd.rxYes")}</b></li>}
            </ul>
          )}
        </header>

        <div className="sd-body">
          {(state === "loading" || (orderMode && orderState === "loading")) && <div className="sd-loading" aria-busy="true"><div className="sd-skel" /><div className="sd-skel" /><div className="sd-skel" /><p className="sd-empty">{t("adm.sd.loading")}</p></div>}
          {(state === "error" || (orderMode && orderState === "error")) && (
            <div className="sd-card"><p className="sd-empty">{orderMode ? t("adm.sd.order.notFound") : t("adm.sd.notFound")}</p><div><button type="button" className="btn-sm" onClick={() => setTick((n) => n + 1)}><Icon name="refresh" size={14} /> {t("adm.sd.retry")}</button></div></div>
          )}
          {o && orderState === "ok" && (
            <>
              {o.owner_note && <div className="sd-banner info"><b>{t("adm.sd.order.note")}:</b> {o.owner_note}</div>}
              {stageSection}

              <Section icon="user" title={t("adm.sd.sec.customer")}>
                {o.customer?.name ? <div className="sd-name" data-patient-name>{o.customer.name}</div> : <p className="sd-empty">{t("adm.sd.noCustomer")}</p>}
                <dl className="sd-kv">
                  {o.customer?.phone && <><dt>{t("adm.sd.phone")}</dt><dd><a href={`tel:${o.customer.phone}`}>{o.customer.phone}</a></dd></>}
                  {o.customer?.email && <><dt>{t("adm.sd.email")}</dt><dd><a href={`mailto:${o.customer.email}`}>{o.customer.email}</a></dd></>}
                  <dt>{t("adm.sd.order.address")}</dt>
                  <dd>{o.shipping_address ? [o.shipping_address.address_1, o.shipping_address.address_2, [o.shipping_address.city, o.shipping_address.province, o.shipping_address.postal_code].filter(Boolean).join(", "), String(o.shipping_address.country_code || "").toUpperCase()].filter(Boolean).join(" · ") : <span className="sd-muted">{t("adm.sd.order.noAddress")}</span>}</dd>
                  {o.shipping_method && <><dt>{t("adm.sd.order.shippingMethod")}</dt><dd>{o.shipping_method}</dd></>}
                  {o.tracking_number && <><dt>{t("adm.sd.order.tracking")}</dt><dd>{o.tracking_url ? <a href={o.tracking_url} target="_blank" rel="noreferrer">{o.tracking_number}</a> : <b>{o.tracking_number}</b>}</dd></>}
                </dl>
              </Section>

              <Section icon="glasses" title={t("adm.sd.order.items")}>
                {!(o.items || []).length && <p className="sd-empty">{t("adm.sd.order.noItems")}</p>}
                {(o.items || []).map((it, i) => {
                  const lens = lensChipsOf(it.lens, lang);
                  return (
                    <div key={it.id || i} className="sd-line">
                      <PosFramePhoto line={{ kind: "frame", image: it.thumbnail, title: it.title }} size="md" onZoom={setZoom} />
                      <div className="sd-line-info">
                        <div className="sd-line-title">{it.title}</div>
                        <div className="sd-line-sub">
                          {it.variant_title && <span>{t("adm.sd.color")}: <b>{it.variant_title}</b></span>}
                          {it.sku && <span>{t("adm.sd.sku")}: <b>{it.sku}</b></span>}
                          {it.quantity > 1 && <span>×{it.quantity}</span>}
                        </div>
                        <div className="sd-chips">
                          {lens.length ? lens.map((x) => <span key={x} className="adm-chip neutral">{x}</span>) : <span className="adm-chip neutral">{t("adm.sd.frameOnly")}</span>}
                          <span className={`adm-chip ${it.has_prescription ? "ok" : "neutral"}`}>{it.has_prescription ? t("adm.sd.rxYes") : t("adm.sd.rxNo")}</span>
                        </div>
                        <div className="sd-line-price">{money(it.total, o.currency_code, lang)}</div>
                      </div>
                    </div>
                  );
                })}
              </Section>

              <Section icon="dollar" title={t("adm.sd.sec.amounts")}>
                <dl className="sd-totals">
                  <div><dt>{t("adm.sd.order.subtotal")}</dt><dd>{money(o.item_total, o.currency_code, lang)}</dd></div>
                  {Number(o.discount_total) > 0 && <div><dt>{t("adm.sd.order.discountTotal")}</dt><dd>−{money(o.discount_total, o.currency_code, lang)}</dd></div>}
                  {Number(o.shipping_total) > 0 && <div><dt>{t("adm.sd.order.shippingTotal")}</dt><dd>{money(o.shipping_total, o.currency_code, lang)}</dd></div>}
                  {Number(o.tax_total) > 0 && <div><dt>{t("adm.sd.tax")}</dt><dd>{money(o.tax_total, o.currency_code, lang)}</dd></div>}
                  <div className="sd-total"><dt>{t("adm.sd.total")}</dt><dd>{money(o.total, o.currency_code, lang)}</dd></div>
                </dl>
                {econ && (
                  <div className="sd-econ">
                    <p className="sd-hint"><Icon name="lock" size={12} /> {t("adm.sd.econ.title")}</p>
                    <div className="sd-econ-grid">
                      {costOf(econ) != null && <div className="sd-econ-kpi"><small>{t("adm.sd.econ.cost")}</small><b>{(givenOrderId || data?.sale?.order_id) ? <CostBreakdown orderId={givenOrderId || data?.sale?.order_id} expected={costOf(econ)}>{m(costOf(econ))}</CostBreakdown> : m(costOf(econ))}</b></div>}
                      {econ.commission != null && <div className="sd-econ-kpi"><small>{t("adm.sd.econ.commission")}</small><b>{m(wf ? wf.variable.seller_commission : econ.commission)}</b></div>}
                      {econ.profit != null && <div className="sd-econ-kpi"><small>{t("adm.sd.econ.profit")}</small><b className={Number(wf ? wf.gross_profit : econ.profit) < 0 ? "neg" : "pos"}>{m(wf ? wf.gross_profit : econ.profit)}</b></div>}
                      {wf && wf.variable.total > 0 && <div className="sd-econ-kpi"><small>{t("adm.sd.econ.fee")}</small><b>{m(wf.variable.payment_fee)}</b></div>}
                      {wf && wf.variable.total > 0 && <div className="sd-econ-kpi"><small>{t("adm.sd.econ.contribution")}</small><b className={Number(wf.contribution) < 0 ? "neg" : "pos"}>{m(wf.contribution)}</b></div>}
                      {econ.profit != null && <div className="sd-econ-kpi"><small>{t("adm.sd.econ.margin")}</small><b>{pct(wf ? wf.gross_profit_pct : econ.margin_pct)}</b></div>}
                    </div>
                    {econ.missing_cost && <p className="sd-hint">{t("adm.sd.econ.missing")}</p>}
                  </div>
                )}
              </Section>

              <Section icon="wallet" title={t("adm.sd.sec.payments")}>
                {!(o.payments || []).length ? <p className="sd-empty">{t("adm.sd.pay.empty")}</p> : (
                  <table className="sd-table">
                    <thead><tr><th>{t("adm.sd.pay.when")}</th><th>{t("adm.sd.pay.provider")}</th><th>{t("adm.sd.pay.kind")}</th><th className="r">{t("adm.sd.pay.amount")}</th></tr></thead>
                    <tbody>
                      {o.payments.map((p, i) => (
                        <tr key={p.id || i}>
                          <td>{fmt(p.captured_at || p.created_at, lang)}</td>
                          <td>{providerName(p.provider_id, t)}</td>
                          <td>{p.canceled_at ? t("adm.sd.pay.canceled") : p.refunded > 0 ? `${t("adm.sd.pay.refunded")} · ${money(p.refunded, p.currency_code, lang)}` : p.captured > 0 ? t("adm.sd.pay.captured") : t("adm.sd.pay.pending")}</td>
                          <td className={`r ${p.canceled_at ? "neg" : ""}`}><b>{money(p.captured > 0 ? p.captured : p.amount, p.currency_code, lang)}</b></td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </Section>

              <Section icon="history" title={t("adm.sd.sec.history")}>
                <ol className="sd-timeline">
                  {oHistory.map((h) => (
                    <li key={h.key} className={`sd-tl ${h.tone}`}>
                      <span className="sd-tl-dot"><Icon name={h.icon} size={10} /></span>
                      <span className="sd-tl-what">{h.what}{h.sub && <small>{h.sub}</small>}</span>
                      <span className="sd-tl-when">{fmt(h.at, lang)}</span>
                    </li>
                  ))}
                </ol>
              </Section>
            </>
          )}
          {s && (
            <>
              {/* The free text of the request travels with the sale (void_note): the
                  person who confirms reads WHY the seller asked, not just the category. */}
              {s.void_requested_at && s.status !== "voided" && <div className="sd-banner warn">{t("adm.pos.sales.voidPending", { reason: t(`adm.pos.void.${s.void_reason}`) })}{s.void_note ? <><br /><small>{t("adm.pos.sales.voidNote", { note: s.void_note })}</small></> : null}</div>}
              {/* Registrada con otra fecha (lib/sale-date.ts): el día que cuenta y cuándo se registró de verdad. */}
              {s.backdate ? (
                <div className="sd-banner info sd-backdate">
                  <Icon name="calendar" size={14} /> <b>{t("adm.sdt.kind.update")}</b> · {t("adm.sdt.detail", { date: s.backdate.date, time: s.backdate.time, recorded: new Date(s.backdate.recorded_at).toLocaleString(lang === "en" ? "en-US" : "es-US", { dateStyle: "medium", timeStyle: "short" }) })}
                  {s.backdate.money_on ? <><br /><small>{t(s.backdate.money_on === "today" ? "adm.sdt.detailMoneyToday" : "adm.sdt.detailMoneySale")}{s.backdate.delivered ? ` · ${t("adm.sdt.detailDelivered")}` : ""}</small></> : null}
                  {s.backdate.note ? <><br /><small>{t("adm.sdt.detailNote", { note: s.backdate.note })}</small></> : null}
                </div>
              ) : (
                // Toda venta dice cuándo se registró: aquí, el mismo momento de la venta.
                <p className="sdt-recorded"><Icon name="clock" size={12} /> {t("adm.sdt.kind.day")} · {t("adm.sdt.recordedAt", { at: new Date(s.recorded_at || s.created_at).toLocaleString(lang === "en" ? "en-US" : "es-US", { dateStyle: "medium", timeStyle: "short" }) })}</p>
              )}
              {s.internal_note && <div className="sd-banner info"><b>{t("adm.sd.note")}:</b> <span className="sd-note-text">{s.internal_note}</span></div>}
              {s.rx_pending && s.status !== "voided" && (
                <div className="sd-banner warn sd-rx-pending">
                  <span><b>{t("adm.pos.rx.pending")}</b> · {t("adm.sd.rxPending.body")}</span>
                  {perms.can_edit && rxAllowed && (
                    <button type="button" className="btn-sm primary" onClick={() => openEdit("rx")}><Icon name="eye" size={14} /> {t("adm.sd.edit.rxAdd")}</button>
                  )}
                </div>
              )}
              {/* Registrada con datos pendientes (backend lib/pos.ts saleMissing): qué falta y cómo completarlo.
                  La receta pendiente tiene su propio aviso arriba; el anticipo se cobra en Pagos. */}
              {s.status !== "voided" && (() => {
                const shown = (s.missing || []).filter((k) => k !== "prescription");
                const data = shown.filter((k) => ["first_name", "last_name", "phone", "address"].includes(k));
                return <MissingData missing={shown} compact onComplete={perms.can_edit && data.length ? () => openEdit("data") : null} completeLabel={t("adm.pos.missing.completeData")} />;
              })()}
              {s.status === "voided" && <div className="sd-banner bad">{t("adm.pos.sales.voidedAt", { date: fmt(s.voided_at, lang), reason: t(`adm.pos.void.${s.void_reason}`) })}{s.void_note ? <><br /><small>{t("adm.pos.sales.voidNote", { note: s.void_note })}</small></> : null}</div>}
              {stageSection}

              <Section icon="user" title={t("adm.sd.sec.customer")}>
                {custName ? (
                  <div className="sd-patient">
                    <div className="sd-name" data-patient-name>{custName}</div>
                    {/* F26: en la ficha impresa, la edad al lado del nombre como en la orden de laboratorio. */}
                    <span className={`sd-name-age f24-age ${doc?.customer?.age == null && patientAge(customer?.birth_date) === null ? "missing" : ""}`}>{doc?.customer?.age != null ? ageYearsText(t, doc.customer.age) : ageOrMissing(t, customer?.birth_date)}</span>
                  </div>
                ) : <p className="sd-empty">{t("adm.sd.noCustomer")}</p>}
                <dl className="sd-kv">
                  {custPhone && <><dt>{t("adm.sd.phone")}</dt><dd><a href={`tel:${custPhone}`}>{custPhone}</a></dd></>}
                  {customer?.email && <><dt>{t("adm.sd.email")}</dt><dd><a href={`mailto:${customer.email}`}>{customer.email}</a></dd></>}
                  {/* F24: la edad SIEMPRE junto al paciente (la del día de la venta si el servidor la manda; si no, por la fecha de nacimiento). */}
                  {(custName || customer) && <><dt>{t("adm.f24.sd.age")}</dt><dd data-testid="sale-patient-age"><span className={`f24-age ${doc?.customer?.age == null && patientAge(customer?.birth_date) === null ? "missing" : ""}`}>{doc?.customer?.age != null ? ageYearsText(t, doc.customer.age) : ageOrMissing(t, customer?.birth_date)}</span></dd></>}
                  <dt>{t("adm.sd.delivery")}</dt><dd>{s.delivery === "ship" ? <><Icon name="truck" size={13} /> {t("adm.sd.delivery.ship")}</> : <><Icon name="store" size={13} /> {t("adm.sd.delivery.pickup")}</>}</dd>
                  {s.promised_on && <><dt>{t("adm.sd.promised")}</dt><dd><b>{dayLabel(s.promised_on, lang)}</b></dd></>}
                  {s.tray && <><dt>{t("adm.sd.tray")}</dt><dd><b>{s.tray}</b></dd></>}
                </dl>
              </Section>

              {(s.has_wearing_photo || (perms.can_wearing_photo && s.status !== "voided")) && (
                <Section icon="camera" title={t("adm.wear.title")} right={!s.has_wearing_photo ? <span className="adm-chip">{t("adm.wear.optional")}</span> : null}>
                  <WearingPhotoPanel sale={s} canManage={Boolean(perms.can_wearing_photo)} pickup={canDeliver} onSale={(sale) => { setData((d) => ({ ...d, sale: { ...d.sale, ...sale } })); onChanged?.(); }} />
                </Section>
              )}

              <Section icon="glasses" title={t("adm.sd.sec.frame")}>
                {lines.length === 0 && <p className="sd-empty">{t("adm.sd.noLines")}</p>}
                {lines.map((l0, i) => {
                  // F24: la garantía se lee de la PROPIA línea del recibo (el servidor la saca del mismo artículo): nunca se casa por posición con otra lista.
                  const l = l0;
                  const own = l.kind === "own_frame";
                  const lens = l.lens ? [bi(l.lens.design, lang), bi(l.lens.material, lang), bi(l.lens.photo, lang), bi(l.lens.ar, lang)].filter(Boolean) : [];
                  const rx = l.prescription_id ? rxFor(l) : null;
                  const lineName = own ? t("adm.sd.ownFrame") : [l.frame?.brand && !String(l.title || "").toLowerCase().startsWith(String(l.frame.brand).toLowerCase()) ? l.frame.brand : null, l.title].filter(Boolean).join(" ");
                  return (
                    <div key={i} className="sd-line">
                      <PosFramePhoto line={{ kind: l.kind, image: own ? null : l.image_url, photo: own ? l.image_url : null, title: l.title }} size="md" onZoom={setZoom} zoomTitle={lineName} />
                      <div className="sd-line-info">
                        <div className="sd-line-title">{lineName}</div>
                        <div className="sd-line-sub">
                          {own ? (
                            <>
                              {l.own_frame?.brand && <span>{t("adm.sd.brand")}: <b>{[l.own_frame.brand, l.own_frame.model].filter(Boolean).join(" ")}</b></span>}
                              {!l.own_frame?.brand && l.own_frame?.model && <span>{t("adm.pos.own.model")}: <b>{l.own_frame.model}</b></span>}
                              {l.own_frame?.color && <span>{t("adm.sd.color")}: <b>{l.own_frame.color}</b></span>}
                              {l.own_frame?.eye_size != null && <span>{t("adm.pos.own.size")}: <b>{[l.own_frame.eye_size, l.own_frame.bridge, l.own_frame.temple].filter((v) => v != null).join("-")}</b></span>}
                              {!(l.own_frame?.brand || l.own_frame?.model || l.own_frame?.eye_size != null) && <span>{l.own_frame?.description || l.title || t("adm.sd.ownNoDesc")}</span>}
                            </>
                          ) : (
                            <>
                              {l.frame?.off_catalog && <span className="adm-chip warn">{t("adm.pos.store.tag")}</span>}
                              {l.frame?.brand && <span>{t("adm.sd.brand")}: <b>{l.frame.brand}</b></span>}
                              {l.frame?.off_catalog && l.frame?.model && <span>{t("adm.pos.own.model")}: <b>{l.frame.model}</b></span>}
                              {(l.variant_title || l.frame?.color) && <span>{t("adm.sd.color")}: <b>{l.variant_title || l.frame.color}</b></span>}
                              {l.frame?.off_catalog && l.frame?.eye_size != null && <span>{t("adm.pos.own.size")}: <b>{[l.frame.eye_size, l.frame.bridge, l.frame.temple].filter((v) => v != null).join("-")}</b></span>}
                              {l.sku && <span>{t("adm.sd.sku")}: <b>{l.sku}</b></span>}
                            </>
                          )}
                          {l.quantity > 1 && <span>×{l.quantity}</span>}
                        </div>
                        <div className="sd-chips">
                          {lens.length ? lens.map((x) => <span key={x} className="adm-chip neutral">{x}</span>) : <span className="adm-chip neutral">{t("adm.sd.frameOnly")}</span>}
                          <span className={`adm-chip ${l.prescription_id ? "ok" : "neutral"}`}>{l.prescription_id ? t("adm.sd.rxYes") : t("adm.sd.rxNo")}</span>
                          {l.prescription_id && <RxUseChip use={s.rx_use || "full"} />}
                          {/* F26: cada garantía de la línea (la de montura, la del antirreflejo, las incluidas…): vigente hasta / vencida el */}
                          {docLineWarranties(l).map((w, k) => {
                            const st = warrantyStatus(w.expires_on, todayIn(ctx?.timezone));
                            const name = bilingual(w.name, lang);
                            return <span key={`${w.applies_to}-${k}`} className={`f24-warr-chip ${st === "expired" ? "expired" : ""}`} data-testid="sale-warranty" data-applies={w.applies_to} title={warrantyTitle(t, lang, w)}>{w.expires_on ? t(st === "expired" ? "adm.f26.warr.expired" : "adm.f26.warr.active", { name, date: warrantyDate(w.expires_on, lang) }) : name}</span>;
                          })}
                          {editable && editLink("frame", t(l.lens?.ar ? "adm.f32.changeLens" : "adm.f32.addAr"), "edit", "sale-edit-lens", "sd-lens-go")}
                        </div>
                        {l.frame?.off_catalog && perms.can_edit && s.status !== "voided" && (
                          <StoreFramePhotoControl saleId={s.id} has={Boolean(l.image_url)}
                            onSaved={(url) => setDoc((d) => (d ? { ...d, lines: d.lines.map((x, j) => (j === i ? { ...x, image_url: url } : x)) } : d))} />
                        )}
                        {l.frame?.off_catalog && data?.store_frame_cost && (
                          <StoreFrameCostControl saleId={s.id} cost={{ ...data.store_frame_cost, can_edit: false }}
                            onSaved={(cents) => { setData((d) => (d ? { ...d, store_frame_cost: { ...d.store_frame_cost, cost_cents: cents } } : d)); onChanged?.(); }} />
                        )}
                        <div className="sd-line-price">{l.frame_price > 0 || l.lens_price > 0 ? <>{t("adm.pos.sum.frame")} {m(l.frame_price)} · {t("adm.sd.lenses")} {m(l.lens_price)}</> : m(l.unit_price - docLineWarranties(l).reduce((sum, w) => sum + (w.price || 0) + (w.tax || 0), 0))}{docLineWarranties(l).filter((w) => !w.included).map((w, k) => <span key={k}> · {warrantyTitle(t, lang, w)} {m(w.price)}</span>)}</div>
                        {l.prescription_id && rxAllowed && (
                          <div className="sd-rx">
                            {!rxDoc && <p className="sd-hint">{t("adm.sd.rxLoading")}</p>}
                            {rxDoc && !rx && <p className="sd-hint">{t("adm.pos.sum.noRx")}</p>}
                            {rx && (
                              <>
                                <div className="sd-rx-head">{rx.rx_number && <span>{t("adm.sd.rxNumber")} <b>{rx.rx_number}</b></span>}{rx.seg_height != null && <span className="sd-muted">{t("adm.sd.rx.seg")}: {fmtRx(rx.seg_height, 2, false)}</span>}{editable && editLink("rx", t("adm.f32.editRx"), "eye", "sale-edit-rx", "sd-rx-go")}</div>
                                <RxGrid rx={rx} />
                                {/* F17: para qué se hacen los lentes y la graduación que se fabrica (la receta de arriba es la completa) */}
                                <RxUseLine use={s.rx_use || "full"} multi={Boolean(rxDoc?.sale?.rx_multifocal)} />
                                <WorkingRxTable rx={rx} use={s.rx_use || "full"} work={(rxDoc?.tickets || []).find((tk) => tk.working_rx)?.working_rx || null} />
                                <VisualAcuityView clinical={rx.clinical} />
                              </>
                            )}
                            {s.customer_id && l === rxLines[0] && <SaleRxHistory key={s.id} customerId={s.customer_id} thisIds={rxIds} rev={rxRev} />}
                          </div>
                        )}
                        {l.prescription_id && !rxAllowed && <p className="sd-hint">{t("adm.sd.rxHidden")} {editable && editLink("rx", t("adm.f32.editRx"), "eye", "sale-edit-rx", "sd-rx-go")}</p>}
                      </div>
                    </div>
                  );
                })}
              </Section>

              {/* F26: la zona fija «Garantías», la misma de los tickets (en pantalla y en la ficha impresa). */}
              {doc && lines.length > 0 && <div className="sd-card sd-warranty-zone" data-testid="sale-warranty-zone" dangerouslySetInnerHTML={{ __html: warrantyZoneHtml(doc, lines, lang, t) }} />}

              {(data?.corrections || []).length > 0 && (
                <Section icon="history" title={t("adm.f27.history")}>
                  <ol className="es-history" data-testid="sale-corrections">
                    {data.corrections.map((c, i) => (
                      <li key={i}>
                        <p><b>{fmt(c.at, lang)}</b> · {c.by?.name || c.by || "—"} · {t(`adm.f27.reason.${c.reason}`)}{c.note ? ` · ${c.note}` : ""}</p>
                        <p className="sd-muted">{t("adm.sd.total")}: {m(c.before_total)} → {m(c.after_total)}</p>
                        <ul>{(c.changes || []).map((x, k) => <li key={k}>{humanizeChange(x[lang] || x.es, { DESIGNS, MATERIALS, PHOTO, AR: AR_OPTIONS }, lang)}</li>)}</ul>
                      </li>
                    ))}
                  </ol>
                </Section>
              )}

              <Section icon="dollar" title={t("adm.sd.sec.amounts")}>
                <dl className="sd-totals">
                  <div><dt>{t("adm.sd.list")}</dt><dd>{m(s.list)}</dd></div>
                  {s.discount > 0 && <div><dt>{s.promotion?.priced ? t("adm.promo.pos.line", { name: s.promotion.name, n: s.discount_pct }) : t("adm.sd.discount", { n: s.discount_pct })}</dt><dd>−{m(s.discount)}</dd></div>}
                  {/* Promoción sin dinero (examen gratis, regalo) o la que perdió frente a un descuento mayor: se dice igual. */}
                  {s.promotion && !s.promotion.priced && <div><dt>{t(s.promotion.pct ? "adm.promo.pos.notPriced" : "adm.promo.pos.included", { name: s.promotion.name })}</dt><dd>{s.promotion.value_cents ? m(s.promotion.value_cents / 100) : "✓"}</dd></div>}
                  {s.promotion?.ref && <div><dt>{t("adm.doc.rcpt.promoRef", { ref: s.promotion.ref })}</dt><dd /></div>}
                  {doc?.totals?.tax > 0 && <div><dt>{t("adm.sd.tax")}</dt><dd>{m(doc.totals.tax)}</dd></div>}
                  <div className="sd-total"><dt>{t("adm.sd.total")}</dt><dd>{m(s.total)}</dd></div>
                  <div><dt>{t("adm.sd.paid")}</dt><dd>{m(s.paid)}</dd></div>
                  {s.insurance > 0 && <div><dt>{t("adm.sd.insurance")}</dt><dd>{m(s.insurance)}</dd></div>}
                  <div className="sd-due"><dt>{t("adm.sd.balance")}</dt><dd className={s.balance > 0 ? "pos" : "ok"}>{m(s.balance)}</dd></div>
                </dl>
                {econ && (
                  <div className="sd-econ">
                    <p className="sd-hint"><Icon name="lock" size={12} /> {t("adm.sd.econ.title")}</p>
                    <div className="sd-econ-grid">
                      {costOf(econ) != null && <div className="sd-econ-kpi"><small>{t("adm.sd.econ.cost")}</small><b>{(givenOrderId || data?.sale?.order_id) ? <CostBreakdown orderId={givenOrderId || data?.sale?.order_id} expected={costOf(econ)}>{m(costOf(econ))}</CostBreakdown> : m(costOf(econ))}</b></div>}
                      {econ.commission != null && <div className="sd-econ-kpi"><small>{t("adm.sd.econ.commission")}</small><b>{m(wf ? wf.variable.seller_commission : econ.commission)}</b></div>}
                      {econ.profit != null && <div className="sd-econ-kpi"><small>{t("adm.sd.econ.profit")}</small><b className={Number(wf ? wf.gross_profit : econ.profit) < 0 ? "neg" : "pos"}>{m(wf ? wf.gross_profit : econ.profit)}</b></div>}
                      {wf && wf.variable.total > 0 && <div className="sd-econ-kpi"><small>{t("adm.sd.econ.fee")}</small><b>{m(wf.variable.payment_fee)}</b></div>}
                      {wf && wf.variable.total > 0 && <div className="sd-econ-kpi"><small>{t("adm.sd.econ.contribution")}</small><b className={Number(wf.contribution) < 0 ? "neg" : "pos"}>{m(wf.contribution)}</b></div>}
                      {econ.profit != null && <div className="sd-econ-kpi"><small>{t("adm.sd.econ.margin")}</small><b>{pct(wf ? wf.gross_profit_pct : econ.margin_pct)}</b></div>}
                    </div>
                    {econ.missing_cost && <p className="sd-hint">{t("adm.sd.econ.missing")}</p>}
                  </div>
                )}
              </Section>

              <Section icon="wallet" title={t("adm.sd.sec.payments")} right={s.balance > 0 ? <span className="adm-chip warn">{t("adm.sd.balance")} {m(s.balance)}</span> : null}>
                {s.payments.length === 0 ? <p className="sd-empty">{t("adm.sd.pay.empty")}</p> : (
                  <table className="sd-table">
                    <thead><tr><th>{t("adm.sd.pay.when")}</th><th>{t("adm.sd.pay.method")}</th><th>{t("adm.sd.pay.kind")}</th><th className="r">{t("adm.sd.pay.amount")}</th></tr></thead>
                    <tbody>
                      {s.payments.map((p, i) => (
                        <tr key={i}>
                          <td>{fmt(p.created_at, lang)}</td>
                          <td>{methodLabel(p)}{p.reference && <><br /><small className="sd-muted">{t("adm.sd.pay.reference")}: {p.reference}</small></>}{p.corrected_at && <><br /><span className="adm-chip sd-corrected" title={fmt(p.corrected_at, lang)}>{t("adm.sd.payfix.corrected")}</span></>}</td>
                          <td>{t(`adm.pos.sales.pay.${p.kind}`)}</td>
                          <td className={`r ${p.kind === "refund" || p.amount < 0 ? "neg" : ""}`}><b>{m(p.amount)}</b></td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
                {data.insurance_claims?.length > 0 && (
                  <p className="sd-hint">{t("adm.sd.claims")}: {data.insurance_claims.map((c) => `${c.payer_name}: ${m(c.covered)} · ${t(`adm.pos.claims.status.${c.status}`)}`).join(" — ")}</p>
                )}
                {canCollect && (
                  <div className="sd-collect adm-noprint" ref={collectRef}>
                    <h4 className="sd-card-head"><Icon name="plus" size={13} /> {t("adm.sd.collect.title")}</h4>
                    <div className="sd-collect-row">
                      <select value={pay.method_code} onChange={(e) => setPay((p) => ({ ...p, method_code: e.target.value, details: {} }))} aria-label={t("adm.pos.pay.method")} title={t("adm.pos.pay.method")}>
                        <option value="">{t("adm.pos.pay.method")}</option>
                        {methods.map((x) => <option key={x.code} value={x.code}>{methodName(x, t, lang)}</option>)}
                      </select>
                      <input inputMode="decimal" value={pay.amount} onChange={(e) => setPay((p) => ({ ...p, amount: e.target.value.replace(/[^\d.]/g, "") }))} placeholder={t("adm.pos.pay.amount")} aria-label={t("adm.pos.pay.amount")} />
                      <button type="button" className="btn-xs" onClick={() => setPay((p) => ({ ...p, amount: String(s.balance) }))}>{t("adm.pos.pay.rest")}</button>
                    </div>
                    {meth?.reference_fields?.length > 0 && (
                      <div className="sd-collect-row">
                        {meth.reference_fields.map((f) => (
                          <input key={f.key} value={pay.details[f.key] || ""} onChange={(e) => setPay((p) => ({ ...p, details: { ...p.details, [f.key]: e.target.value } }))}
                            placeholder={`${meth.builtin ? t(`adm.pos.ref.${f.key}`) : (lang === "en" && f.label_en) || f.label || f.key}${f.required ? " *" : ""}`}
                            aria-label={meth.builtin ? t(`adm.pos.ref.${f.key}`) : f.label || f.key} />
                        ))}
                      </div>
                    )}
                    <div className="sd-collect-row">
                      <button type="button" className={`btn-sm ${canCollectDeliver ? "" : "primary"}`} disabled={busy || !pay.method_code || !Number(pay.amount)} onClick={collect}><Icon name="check" size={14} /> {t("adm.sd.collect.btn")}</button>
                      {canCollectDeliver && (
                        <button type="button" className="btn-sm primary" disabled={busy || !pay.method_code || !fullAmount} title={!fullAmount ? t("adm.ops.collectDeliver.full", { v: m(s.balance) }) : undefined} onClick={collectAndDeliver}>
                          <Icon name="hand" size={14} /> {t("adm.ops.collectDeliver")}
                        </button>
                      )}
                      <p className="sd-hint">{canCollectDeliver ? t("adm.ops.collectDeliver.hint") : t("adm.sd.collect.hint")}</p>
                    </div>
                  </div>
                )}
              </Section>

              <Section icon="printer" title={t("adm.sd.sec.documents")} right={doc ? (doc.print.count > 0 ? t("adm.sd.reprints", { n: doc.print.count }) : t("adm.sd.noReprints")) : null}>
                <SaleDocuments saleId={s.id} compact printer={terminal?.printer ?? doc?.terminal?.printer ?? null} rxPending={s.rx_pending === true} />
              </Section>

              <Section icon="history" title={t("adm.sd.sec.history")}>
                <ol className="sd-timeline">
                  {history.map((h) => (
                    <li key={h.key} className={`sd-tl ${h.tone} ${h.future ? "future" : ""}`}>
                      <span className="sd-tl-dot"><Icon name={h.icon} size={10} /></span>
                      <span className="sd-tl-what">{h.what}{h.sub && <small>{h.sub}</small>}</span>
                      <span className="sd-tl-when">{h.at ? fmt(h.at, lang) : ""}</span>
                    </li>
                  ))}
                </ol>
              </Section>
            </>
          )}
        </div>

        <footer className="sd-foot adm-noprint">
          {canCollectDeliver && !orderMode && (
            <button type="button" className="btn-sm primary" disabled={busy} onClick={startCollectDeliver}><Icon name="hand" size={14} /> {t("adm.ops.collectDeliver")}</button>
          )}
          {canDeliver && (
            <button type="button" className={`btn-sm ${canCollectDeliver ? "" : "primary"}`} disabled={busy || s.balance > 0} title={s.balance > 0 ? t("adm.err.pos.balance_due") : undefined} onClick={deliver}><Icon name="hand" size={14} /> {t("adm.sd.act.deliver")}</button>
          )}
          {canEditSale && (
            <button type="button" className="btn-sm" data-testid="edit-sale-open" disabled={busy} onClick={() => openEdit(canData ? "data" : "cost")}><Icon name="edit" size={14} /> {t("adm.f27.button")}</button>
          )}
          {perms.can_move && moveTargets.length > 0 && (
            <button type="button" className="btn-sm" disabled={busy} aria-pressed={mode === "move"} onClick={() => setMode((m0) => (m0 === "move" ? null : "move"))}><Icon name="store" size={14} /> {t("adm.sd.act.move")}</button>
          )}
          {perms.can_delete && (
            <button type="button" className="btn-sm danger" disabled={busy} aria-pressed={mode === "delete"} onClick={() => setMode((m0) => (m0 === "delete" ? null : "delete"))}><Icon name="trash" size={14} /> {t("adm.sd.act.delete")}</button>
          )}
          {canVoidBtn && (
            <button type="button" className="btn-sm danger" disabled={busy} onClick={() => setVoiding((v) => ({ ...v, open: !v.open, reason: v.reason || s.void_reason || "" }))}>
              <Icon name="undo" size={14} /> {ctx?.can_void ? (s.void_requested_at ? t("adm.sd.act.confirmVoid") : t("adm.sd.act.void")) : t("adm.sd.act.requestVoid")}
            </button>
          )}
          <span className="sd-spacer" />
          <button type="button" className="btn-sm" onClick={onClose}><Icon name="close" size={14} /> {t("adm.sd.close")}</button>
          {mode === "move" && s && (
            <div className="sd-void sd-move">
              <p className="sd-void-title">{t("adm.sd.move.title")}</p>
              <div className="sd-void-row">
                <select value={moveTo} onChange={(e) => setMoveTo(e.target.value)} aria-label={t("adm.sd.move.store")} title={t("adm.sd.move.store")}>
                  <option value="">{t("adm.sd.move.store")}</option>
                  {moveTargets.map((x) => <option key={x.id} value={x.id}>{x.code} · {x.name}</option>)}
                </select>
                <button type="button" className="btn-sm primary" disabled={busy || !moveTo} onClick={doMove}>{t("adm.sd.move.btn")}</button>
                <button type="button" className="btn-sm" disabled={busy} onClick={() => setMode(null)}>{t("adm.sd.void.cancel")}</button>
              </div>
              <small className="sd-hint">{t("adm.sd.move.hint")}</small>
            </div>
          )}
          {mode === "delete" && s && (
            <div className="sd-void">
              <p className="sd-void-title">{t("adm.sd.del.title")}</p>
              <div className="sd-void-row">
                <select value={del.reason} onChange={(e) => setDel((d) => ({ ...d, reason: e.target.value }))} aria-label={t("adm.sd.del.reason")} title={t("adm.sd.del.reason")}>
                  <option value="">{t("adm.sd.del.reason")}</option>
                  {DELETE_REASONS.map((r) => <option key={r} value={r}>{t(`adm.sd.del.reason.${r}`)}</option>)}
                </select>
                <input value={del.note} maxLength={300} onChange={(e) => setDel((d) => ({ ...d, note: e.target.value }))} placeholder={t("adm.sd.del.note")} aria-label={t("adm.sd.del.note")} />
              </div>
              <div className="sd-void-row">
                <button type="button" className="btn-sm danger" disabled={busy || !del.reason || (del.reason === "other" && !del.note.trim())} onClick={doDelete}><Icon name="trash" size={14} /> {t("adm.sd.del.btn")}</button>
                <button type="button" className="btn-sm" disabled={busy} onClick={() => setMode(null)}>{t("adm.sd.void.cancel")}</button>
                <small className="sd-hint">{t("adm.sd.del.hint")}</small>
              </div>
            </div>
          )}
          {voiding.open && s && (
            <div className="sd-void">
              <p className="sd-void-title">{t("adm.sd.void.title")}</p>
              <div className="sd-void-row">
                <select value={voiding.reason} onChange={(e) => setVoiding((v) => ({ ...v, reason: e.target.value }))} aria-label={t("adm.pos.sales.voidReason")} title={t("adm.pos.sales.voidReason")}>
                  <option value="">{t("adm.pos.sales.voidReason")}</option>
                  {(ctx?.void_reasons || []).map((r) => <option key={r} value={r}>{t(`adm.pos.void.${r}`)}</option>)}
                </select>
                <input value={voiding.note} onChange={(e) => setVoiding((v) => ({ ...v, note: e.target.value }))} placeholder={t("adm.pos.sales.voidNote")} aria-label={t("adm.pos.sales.voidNote")} />
              </div>
              <div className="sd-void-row">
                <button type="button" className="btn-sm warn" disabled={busy || !voiding.reason} onClick={doVoid}>{ctx?.can_void ? t("adm.sd.act.void") : t("adm.sd.act.requestVoid")}</button>
                <button type="button" className="btn-sm" disabled={busy} onClick={() => setVoiding({ open: false, reason: "", note: "" })}>{t("adm.sd.void.cancel")}</button>
                <small className="sd-hint">{t("adm.pos.sales.voidHint")}</small>
              </div>
            </div>
          )}
        </footer>
      </aside>
    </div>,
    // Dentro del armazón (.adm-shell) para heredar los tokens del modo claro/oscuro y del tema de la tienda; el cajón es fixed, así que da igual dónde cuelgue.
    document.querySelector(".adm-shell") || document.body,
  )}{editWindow}{zoom && <FramePhotoZoom key={zoom.src} photo={zoom} onClose={() => setZoom(null)} />}</>);
}

/**
 * Dos líneas para que cualquier pantalla abra la ficha:
 *   const sp = useSalePanel({ me, ctx?, onChanged? });
 *   …onClick={() => sp.open(sale.id, { economics: row })}… {sp.panel}        // venta de caja
 *   …onClick={() => sp.open({ orderId: order.id }, { economics: row })}…     // pedido web / de Medusa
 * `sp.open` acepta el id de la venta (string) o `{ saleId }` / `{ orderId }`.
 * `sp.saleId` / `sp.orderId` es lo abierto (para resaltar su fila); `sp.close()` la cierra.
 */
export function useSalePanel({ me, ctx = null, onChanged } = {}) {
  const [cur, setCur] = useState({ id: null, orderId: null, extra: {} });
  const open = useCallback((ref, extra = {}) => {
    const saleId = typeof ref === "string" ? ref : ref?.saleId || null;
    const orderId = (typeof ref === "object" && ref?.orderId) || extra?.orderId || null;
    if (saleId || orderId) setCur({ id: saleId, orderId, extra: extra || {} });
  }, []);
  const close = useCallback(() => setCur((c) => (c.id || c.orderId ? { ...c, id: null, orderId: null } : c)), []);
  const isOpen = Boolean(cur.id || cur.orderId);
  const panel = <SaleDetailPanel saleId={cur.id} orderId={cur.orderId} open={isOpen} onClose={close} onChanged={onChanged} me={me} ctx={ctx} economics={cur.extra.economics || null} />;
  return { open, close, panel, saleId: cur.id, orderId: cur.orderId };
}
