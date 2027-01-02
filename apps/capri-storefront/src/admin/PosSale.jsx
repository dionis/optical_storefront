// Dónde se usa: pestaña «Nueva venta» de /admin — el punto de venta de cada
// tienda, pensado para tablet o móvil en el mostrador. Sigue los pasos del
// documento acordado: cliente → montura → receta → lentes → precio y
// descuento → pago → confirmación. Todos los importes los calcula el servidor
// (POST /admin/pos/quote y /sales): esta pantalla solo elige y enseña.
//
// F6 (6-dic-2026): el archivo se partió SIN tocar la lógica. Aquí queda el ESTADO, los efectos, las
// validaciones (stepIssues), la cotización y el alta de la venta (los mismos estados, las mismas llamadas
// con los mismos cuerpos, el mismo orden de pasos). Lo que se pinta vive en src/admin/pos/, movido tal cual:
//   PosHead · PosStepper · PosNav      cabecera, pasos con el total en curso y barra Atrás/Siguiente
//   StepCustomer · StepFrame · StepRx · StepLenses · StepPrice · StepPayment · StepDone   un archivo por paso
//   LensPicker · OpticalChange         piezas de los pasos Lentes y Precio
//   posSaleRules.js · useKeyboardInset.js   constantes y funciones puras
// Documentación del flujo y de las llamadas al servidor: docs-panel/VENTA-Y-PEDIDOS.md.
// F10 (6-dic-2026) «Mes abierto y ticket atrasado»: LOS MESES NO SE CONGELAN (dueño, 6-dic-2026). Nueva venta acepta `params.late`
// ({ date, store, month, from }) que le manda el botón «Agregar ticket atrasado» de los informes del mes: abre con la fecha ya
// puesta (un solo estado `soldOn`), muestra la franja fija pos/PosDateStrip.jsx en todos los pasos y, al registrar, dice a qué
// mes entró y ofrece volver a la pantalla de origen con ese mes. El cuerpo de POST /admin/pos/sales es el de siempre.
// ── Mapa del módulo (FD · 6-dic-2026 · F10) ──
// Pantalla: pestaña `pos` (Nueva venta) · grupo Mi trabajo · todos los roles
// Lee: GET /admin/pos/context, /admin/pos/customers, /admin/pos/customers/:id, /admin/pos/discount-approvals/:id,
//      /admin/pos/sales/:id (rutas detectadas en el código; las de lectura pasan por useAdminQuery/adminCache)
// Escribe: POST /admin/pos/discount-approvals, POST /admin/pos/prescriptions/ocr, POST /admin/pos/quote, POST
//          /admin/pos/sales, POST /admin/pos/sales/:id/wearing-photo (toda escritura invalida la caché por prefijo)
// Usa: AdminFrameCard.jsx, PosFrameCard.jsx, SaleDateCard.jsx, SaleDetailPanel.jsx, adminOrders.js, icons.jsx,
//      pos/LensPicker.jsx, pos/PosHead.jsx, pos/PosNav.jsx y 20 más
// Estilos: pos-frame-modes.css, pos-tablet.css, pos.css, pricing/promo.css, promotions.css
// Lo usan: AdminDashboard.jsx
// Regla: El servidor es la única verdad de importes (POST /admin/pos/quote); un descuento por encima del límite del rol
//        devuelve `needs_approval`. La venta se crea con `idempotency_key`.
import { useEffect, useMemo, useRef, useState } from "react";
import { useLang } from "../i18n/LanguageContext.jsx";
import { useFeedback } from "../components/Feedback.jsx";
import { useAdminLensCatalog } from "../data/lensCatalog.js";
import Icon from "./icons.jsx";
import { money } from "./adminOrders.js";
import {
  createSale,
  fetchApproval,
  fetchCustomer,
  newIdempotencyKey,
  ocrPrescription,
  photoDataUrl,
  posContext,
  quote as fetchQuote,
  requestApproval,
  searchCustomers,
  setWearingPhoto,
  fetchSale,
} from "./posApi.js";
import "./pos-frame-modes.css";
import PosFrameCard, { frameLineFields } from "./PosFrameCard.jsx";
import { setActiveStore } from "./useStoreTheme.js";
import AdminFrameCard from "./AdminFrameCard.jsx";
import { useCatalog } from "../data/catalogStore.js";
import { customerProblems, emailProblem, paymentProblem } from "../data/fieldRules.js";
import { useSalePanel } from "./SaleDetailPanel.jsx";
import { clinicalBody, clinicalProblem, EMPTY_CLINICAL } from "./visualAcuity.js";
import { EMPTY_SOLD_ON, soldOnBody, soldOnDeliveredProblem, soldOnProblem, todayIn } from "./SaleDateCard.jsx";
import "./pos.css";
import "./pos-tablet.css";
import { EMPTY_RX, fromRx, hasRxErrors, toRx, validateRx } from "./rxRules.js";
import "./pricing/promo.css";
import { hoursStatus } from "./storeHours.js";
import "./promotions.css";
import {
  EMPTY_CUSTOMER, EMPTY_OWN, EMPTY_PAYMENT, EMPTY_WORN_FRAME, OWN_SIZE, QUOTE_FROM, RX_FROM, STEPS,
  emailKey, finishFor, isMulti, maxPower, num, ownSizeBad, ownTitle, phoneComplete, phoneKey,
  read, rxFilled, saleNeedsBirth, storeCostBad, storePriceBad, withSuggestedAmounts, write,
} from "./pos/posSaleRules.js";
import { apiWarranty, catalogFromContext, chosenIn, ownNoticeSetting, toggleWarranty } from "./pos/warranty.js";
import { useKeyboardInset } from "./pos/useKeyboardInset.js";
import { effectiveRxUse, rxUseSetting, wantsMultifocalLens } from "./pos/rxUse.js";
import PosHead from "./pos/PosHead.jsx";
import PosStepper from "./pos/PosStepper.jsx";
import PosNav from "./pos/PosNav.jsx";
import StepCustomer from "./pos/StepCustomer.jsx";
import StepFrame from "./pos/StepFrame.jsx";
import StepRx from "./pos/StepRx.jsx";
import StepLenses from "./pos/StepLenses.jsx";
import StepPrice from "./pos/StepPrice.jsx";
import StepPayment from "./pos/StepPayment.jsx";
import StepDone from "./pos/StepDone.jsx";
import PosDateStrip from "./pos/PosDateStrip.jsx";
import { canOpenTab } from "./lateTicketAccess.js";
import { lateSoldOn, monthOfYmd } from "./lateTicket.js";
import { setPeriodState } from "./periodStore.js";
import { monthEndYmd } from "./ui/dates.js";

// Los dos nombres que este módulo exportaba antes de partirse siguen disponibles desde aquí.
export { ageFrom } from "./pos/posSaleRules.js";
export { lensPresets } from "./pos/LensPicker.jsx";

/**
 * Pantalla de pestaña `pos` (Nueva venta). Props: me. El contexto, los datos y las reglas están en la cabecera
 * de este archivo. F10: `params.late` y `go` (ver la cabecera).
 */
/** Códigos 422 de garantías (F26 y los de F24, que sigue en producción). */
const WARRANTY_ERR = /adm\.err\.pos\.warranty_(disabled|not_allowed|not_found|not_in_store)$/;
const dropWarranties = (ls) => (ls.some((l) => l.warranty_ids?.length) ? ls.map((l) => ({ ...l, warranty_ids: [] })) : ls);

export default function PosSale({ me, params = null, go = null }) {
  const { t, lang } = useLang();
  const { toast, dialog, confirm } = useFeedback();
  const [ctx, setCtx] = useState(null);
  const [ctxError, setCtxError] = useState(null);
  const [storeId, setStoreId] = useState("");
  // The lens list of the store being sold in (GET /admin/pos/lens-matrix): the
  // owner's cells and finishes, at that store's prices. Until it arrives, or
  // if it fails, the bundled list — and the lens step says so (`catalog.live`).
  // Solo con la tienda ya decidida: antes se pedía la lista maestra y luego la de la tienda, una detrás de otra.
  const catalog = useAdminLensCatalog(storeId, { enabled: Boolean(storeId) });
  const [terminalId, setTerminalId] = useState("");
  const [step, setStep] = useState(0);
  // El paso más lejano al que se llegó en esta venta: hasta ahí se puede saltar con los botones de pasos.
  const [maxStep, setMaxStep] = useState(0);
  useEffect(() => { if (STEPS[step] !== "done") setMaxStep((m) => Math.max(m, step)); }, [step]);
  const rootRef = useRef(null);
  useKeyboardInset(rootRef);
  // Cada paso empieza arriba: en la tablet el botón Siguiente queda al final de un formulario largo.
  const firstStep = useRef(true);
  useEffect(() => {
    if (firstStep.current) { firstStep.current = false; return; }
    const top = rootRef.current?.getBoundingClientRect().top;
    if (top != null && top < 0) window.scrollBy({ top: top - 8, behavior: "smooth" });
  }, [step]);
  const [busy, setBusy] = useState(false);

  // 1 · cliente
  const [custQ, setCustQ] = useState("");
  const [custHits, setCustHits] = useState([]);
  const [customer, setCustomer] = useState(EMPTY_CUSTOMER);
  const [touched, setTouched] = useState({});
  const [showCustErrors, setShowCustErrors] = useState(false);
  const addressRef = useRef(null);
  const [customerId, setCustomerId] = useState(null);
  const [custInfo, setCustInfo] = useState(null);
  const [wears, setWears] = useState(null);
  // HU-18: cliente ya registrado con ese teléfono o correo, y lo que se descartó («es otra persona») por valor.
  const [dup, setDup] = useState({ phone: null, email: null });
  const dupDismissed = useRef({ phone: new Set(), email: new Set() });
  const dupSeq = useRef({ phone: 0, email: 0 });
  // 2 · monturas
  const [lines, setLines] = useState([]);
  const [frameListOpen, setFrameListOpen] = useState(false);
  const [own, setOwn] = useState(EMPTY_OWN);
  const [frameMode, setFrameMode] = useState("catalog");
  // Se intentó añadir (o avanzar) con la montura escrita a mano incompleta: lo que falta se marca en rojo.
  const [ownTried, setOwnTried] = useState(false);
  const [cardProduct, setCardProduct] = useState(null);
  const { products: catProducts = [], cases: catCases = [] } = useCatalog();
  // Ficha completa de una montura (AdminFrameCard) desde el buscador, o null si el catálogo local no la tiene.
  const frameCardOf = (productId) => catProducts.find((x) => x.medusaId === productId) || catCases.find((x) => x.medusaId === productId) || null;
  const viewFrame = (p) => { const full = frameCardOf(p.product_id); if (full) setCardProduct(full); };
  // 3 · receta
  const [noRx, setNoRx] = useState(false);
  // «Graduación pendiente» (dueño, 15-nov-2026): el paciente paga, va al examen y la receta llega horas después;
  // la venta se termina igual y la receta se agrega desde la venta (backend lib/rx-pending.ts).
  const [rxPending, setRxPending] = useState(false);
  const [rxNew, setRxNew] = useState(EMPTY_RX);
  // F17 «Para qué se hacen los lentes»: lo que eligió quien vende (null = nadie lo tocó → el defecto de la tienda). La receta
  // se guarda siempre completa; esto solo cambia qué lentes se ofrecen y qué se fabrica (pos/rxUse.js). Solo en memoria.
  const [rxUseChoice, setRxUseChoice] = useState(null);
  // Agudeza visual sin/con lentes y ojo dominante de la receta nueva (VisualAcuityCard.jsx).
  const [clinical, setClinical] = useState(EMPTY_CLINICAL);
  // Sin receta escrita y sin marcar nada: la venta sigue como «graduación pendiente» (dueño, 17-nov-2026:
  // «se debe poder registrar la venta aunque falten datos»). Se avisa al pasar de paso y al registrar.
  const pendingRx = rxPending || (!noRx && !rxFilled(rxNew));
  // F17: el selector solo sale con receta multifocal escrita y el ajuste de la tienda activo; el uso vigente es «full» en todo lo demás.
  // Un servidor anterior a F17 no manda `rx_use` en el contexto: ignoraría la opción en silencio, así que no se ofrece.
  const rxUseSet = ctx?.rx_use ? rxUseSetting(ctx.rx_use) : { enabled: false, default: "full" };
  const rxUseOn = rxUseSet.enabled && !noRx && !pendingRx && isMulti(rxNew);
  const rxUseEff = effectiveRxUse(rxUseChoice, rxUseSet, { multi: isMulti(rxNew), noRx, pending: pendingRx });
  // Lo que se ofrece en Lentes: bifocal o progresivo solo con receta multifocal Y uso «completa»; si no, visión sencilla.
  const multiLens = wantsMultifocalLens(isMulti(rxNew), rxUseEff);
  const [ocr, setOcr] = useState({ status: "idle", confirmed: true });
  const [rxWorn, setRxWorn] = useState(EMPTY_RX);
  const [worn, setWorn] = useState({ source: "previous_rx", dateMode: "exact", date: "", months: "" });
  const [wornFrame, setWornFrame] = useState(EMPTY_WORN_FRAME);
  // 5 · precio
  const [discount, setDiscount] = useState("");
  // Promoción de la tienda elegida para esta venta (backend lib/promotions.ts): no se suma al descuento, gana la mayor.
  const [promoId, setPromoId] = useState("");
  const [promoRef, setPromoRef] = useState("");
  const [q, setQ] = useState(null);
  // "idle" | "loading" | "ok" | "error": estado de la última cotización; en error se conserva `q` para la franja.
  const [qStatus, setQStatus] = useState("idle");
  const quoteSeq = useRef(0);
  const quoteErr = useRef(null);
  const [approval, setApproval] = useState(null);
  const [reason, setReason] = useState("");
  // 6 · pago
  const [payments, setPayments] = useState([EMPTY_PAYMENT]);
  const [delivery, setDelivery] = useState("pickup");
  const [notifyEmail, setNotifyEmail] = useState(true);
  // Foto y receta en el correo: se decide en cada venta, nunca se recuerda.
  const [receiptDetail, setReceiptDetail] = useState(false);
  // Avisos al paciente por SMS (etapas del pedido): apagado salvo que lo pida.
  const [notifySms, setNotifySms] = useState(false);
  // Foto del paciente con la montura puesta (opcional, se queda en la tienda; WearingPhoto.jsx).
  const [wear, setWear] = useState({ consent: false, photo: null });
  const [wearSaved, setWearSaved] = useState(null);
  // Fecha de la venta: hoy, o un día anterior (SaleDateCard.jsx, lib/sale-date.ts).
  const [soldOn, setSoldOn] = useState(EMPTY_SOLD_ON);
  const [result, setResult] = useState(null);
  const idem = useRef(null);

  useEffect(() => {
    posContext()
      .then((c) => {
        setCtx(c);
        // The store picked in the panel's global filter wins over the last one
        // sold in: opening the POS must not move the global picker back.
        const late = params?.late || null;
        const picked = (late?.store && c.stores.some((x) => x.id === late.store) ? late.store : "") || read("adm_active_store");
        const saved = read("pos_store");
        const s = c.stores.find((x) => x.id === picked) || c.stores.find((x) => x.id === saved) || c.stores[0];
        if (s) setStoreId(s.id);
        // F10: el botón «Agregar ticket atrasado» trae el día; con hoy (o futuro) no hay atraso y la venta es normal.
        const so = late?.date ? lateSoldOn(late.date, todayIn(c.timezone)) : null;
        if (so) setSoldOn(so);
      })
      .catch((e) => setCtxError(e.message));
  }, []);
  const store = ctx?.stores.find((s) => s.id === storeId) || null;
  // ¿Cerrada según su horario? Se vuelve a mirar cada minuto (la caja se queda abierta horas).
  const [clock, setClock] = useState(() => Date.now());
  useEffect(() => { const h = setInterval(() => setClock(Date.now()), 60_000); return () => clearInterval(h); }, []);
  const afterHours = useMemo(() => {
    const st = hoursStatus(store?.hours, new Date(clock), ctx?.timezone);
    return st.known && !st.open ? st : null;
  }, [store?.hours, clock, ctx?.timezone]);
  useEffect(() => {
    if (!store) return;
    write("pos_store", store.id);
    setActiveStore(store.id); // el panel toma los colores de la tienda en la que se vende
    const saved = read(`pos_terminal:${store.id}`);
    setTerminalId((store.terminals.find((x) => x.id === saved) || store.terminals[0])?.id || "");
  }, [store]);
  useEffect(() => { if (store && terminalId) write(`pos_terminal:${store.id}`, terminalId); }, [store, terminalId]);
  // The global store filter drives the POS too. Mid-sale the store is locked
  // (prices and stock are that store's): the filter snaps back, with a word why.
  const liveRef = useRef({ ctx: null, storeId: "", step: 0 });
  liveRef.current = { ctx, storeId, step };
  useEffect(() => {
    const onPick = (e) => {
      const { ctx: c, storeId: cur, step: st } = liveRef.current;
      if (!c || !cur) return;
      const id = e?.detail || null;
      if (id === cur) return;
      const target = id ? c.stores.find((x) => x.id === id) : null;
      const midSale = st > 0 && STEPS[st] !== "done";
      if (target && !midSale) { setStoreId(target.id); return; }
      const here = c.stores.find((x) => x.id === cur);
      toast({ tone: "info", title: t(midSale ? "adm.pos.storeLocked" : "adm.pos.storeNeeded", { store: here ? here.code : "" }) });
      setTimeout(() => setActiveStore(cur), 0);
    };
    window.addEventListener("adm:active-store", onPick);
    return () => window.removeEventListener("adm:active-store", onPick);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const terminal = store?.terminals.find((x) => x.id === terminalId) || null;
  const methods = useMemo(() => (ctx?.payment_methods || []).filter((m) => store?.payment_methods.includes(m.code)), [ctx, store]);

  // Búsquedas con espera corta para no consultar en cada tecla.
  useEffect(() => {
    if (custQ.trim().length < 2) { setCustHits([]); return undefined; }
    const h = setTimeout(() => searchCustomers(custQ).then((r) => setCustHits(r.customers || [])).catch(() => setCustHits([])), 300);
    return () => clearTimeout(h);
  }, [custQ]);

  // HU-18: al escribir un teléfono completo (o un correo válido) de un cliente
  // NUEVO se consulta la misma búsqueda del buscador; si hay un registrado con
  // ese número (últimos 10 dígitos) o ese correo, se avisa sin bloquear.
  const lookupDup = (kind, value, key, matches) => {
    const seq = ++dupSeq.current[kind];
    if (customerId || !key || dupDismissed.current[kind].has(key)) { setDup((d) => (d[kind] ? { ...d, [kind]: null } : d)); return undefined; }
    const h = setTimeout(() => {
      searchCustomers(value)
        .then((r) => {
          if (seq !== dupSeq.current[kind]) return; // llegó tarde: ya se escribió otra cosa
          const hit = (r.customers || []).find(matches) || null;
          setDup((d) => ({ ...d, [kind]: hit ? { key, hit } : null }));
        })
        .catch(() => { if (seq === dupSeq.current[kind]) setDup((d) => ({ ...d, [kind]: null })); });
    }, 400);
    return () => clearTimeout(h);
  };
  useEffect(() => lookupDup("phone", customer.phone.trim(), phoneComplete(customer.phone) ? phoneKey(customer.phone) : "", (c) => phoneKey(c.phone) === phoneKey(customer.phone)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [customer.phone, customerId]);
  useEffect(() => lookupDup("email", customer.email.trim(), emailProblem(customer.email, true) === null ? emailKey(customer.email) : "", (c) => emailKey(c.email) === emailKey(customer.email)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [customer.email, customerId]);
  const dismissDup = (kind) => { if (dup[kind]) dupDismissed.current[kind].add(dup[kind].key); setDup((d) => ({ ...d, [kind]: null })); };
  // Un mismo cliente que coincide por teléfono y por correo se avisa una vez.
  const dupNotices = ["phone", "email"].filter((k, i, all) => dup[k] && !(i > 0 && dup[all[0]]?.hit?.id === dup[k].hit.id));

  const pickCustomer = async (c) => {
    setDup({ phone: null, email: null });
    setCustomerId(c.id);
    setCustomer({ ...EMPTY_CUSTOMER, first_name: c.first_name || "", last_name: c.last_name || "", email: c.email || "", phone: c.phone || "", birth_date: c.birth_date || "" });
    setCustHits([]); setCustQ("");
    try {
      const info = await fetchCustomer(c.id);
      setCustInfo(info);
      // HU-120: lo último que se le hizo se propone como la graduación que usa hoy.
      if (info.last_prescription) {
        setRxWorn({ ...fromRx(info.last_prescription) });
        setWorn((w) => ({ ...w, source: "prior_sale", dateMode: info.last_prescription.rx_date ? "exact" : "approx", date: info.last_prescription.rx_date || info.last_prescription.created_at.slice(0, 10) }));
      }
    } catch { setCustInfo(null); }
  };
  const newCustomer = () => { setCustomerId(null); setCustInfo(null); setCustomer(EMPTY_CUSTOMER); setTouched({}); setShowCustErrors(false); };

  const addFrame = (p, v) => {
    setLines([{ key: `${v.id}-${Date.now()}`, kind: "frame", variant_id: v.id, ...frameLineFields(p, v), selection: { design_code: "frame-only", material_code: null, photo_code: null, ar_code: null, finish: null } }]);
    setOwn(EMPTY_OWN);
  };
  // Qué le falta a la montura escrita a mano (obligatorio: marca o modelo —o una nota, la del paciente—; y el precio, la de la tienda).
  const ownProblems = {
    name: frameMode === "store" ? !own.brand.trim() && !own.model.trim() : !own.brand.trim() && !own.model.trim() && !own.description.trim(),
    size: Object.keys(OWN_SIZE).some((k) => ownSizeBad(k, own[k])),
    price: frameMode === "store" && (!String(own.price).trim() || storePriceBad(own.price)),
    cost: frameMode === "store" && (!String(own.cost).trim() || storeCostBad(own.cost)),
  };
  const nameBad = ownTried && ownProblems.name;
  const priceBad = (ownTried && ownProblems.price) || storePriceBad(own.price);
  const costBad = (ownTried && ownProblems.cost) || storeCostBad(own.cost);
  // La montura escrita a mano: la del paciente (no se cobra) o una de la tienda fuera del catálogo (se cobra).
  const addOwn = () => {
    const store = frameMode === "store";
    const title = ownTitle(own);
    const p = ownProblems;
    if (p.name || p.size || p.price || p.cost) {
      // En rojo lo que falta, y el foco en el primer campo a corregir.
      setOwnTried(true);
      toast({ tone: "error", title: t(p.name ? (store ? "adm.err.pos.store_frame_needs_name" : "adm.pos.own.needDescription") : p.price ? "adm.err.pos.bad_store_frame_price" : p.cost ? (String(own.cost).trim() ? "adm.err.pos.bad_store_frame_cost" : "adm.pos.store.costMissing") : "adm.err.pos.bad_own_frame") });
      requestAnimationFrame(() => { const el = document.querySelector('.pos-own [aria-invalid="true"]'); el?.scrollIntoView({ block: "center" }); el?.focus(); });
      return false;
    }
    const specs = { brand: own.brand.trim(), model: own.model.trim(), color: own.color.trim(), eye_size: own.eye_size.trim(), bridge: own.bridge.trim(), temple: own.temple.trim() };
    const base = { variant_id: null, title, description: own.description.trim(), own_frame: specs, photo: own.photo };
    setLines([store
      ? { key: `store-${Date.now()}`, kind: "store_frame", ...base, store_price: Number(String(own.price).replace(/[$,\s]/g, "")), store_cost: Number(String(own.cost).replace(/[$,\s]/g, "")), selection: { design_code: "frame-only", material_code: null, photo_code: null, ar_code: null, finish: null } }
      : { key: `own-${Date.now()}`, kind: "own_frame", ...base, selection: { design_code: "sv", material_code: null, photo_code: null, ar_code: null, finish: "stock" } }]);
    setOwn(EMPTY_OWN);
    setOwnTried(false);
    return true;
  };
  // Reciben el archivo ya elegido (PosCapture vacía el input para que repetir la misma foto dispare otra vez).
  const onOwnPhoto = async (f) => {
    if (!f) return;
    try { setOwn((o) => ({ ...o, photo: null })); const url = await photoDataUrl(f); setOwn((o) => ({ ...o, photo: url })); } catch (err) { toast({ tone: "error", title: t(err.message) }); }
  };
  const onOcr = async (f) => {
    if (!f) return;
    setOcr({ status: "loading", confirmed: false });
    try {
      const r = await ocrPrescription(f);
      // El tipo sale de lo leído: con adición es multifocal.
      setRxNew({ ...fromRx(r.prescription), rx_date: rxNew.rx_date });
      setOcr({ status: "done", confirmed: false });
    } catch (err) {
      setOcr({ status: "error", confirmed: true });
      toast({ tone: "error", title: t(err.message) });
    }
  };

  // Al entrar en Lentes, cada línea arranca con un diseño coherente con la receta.
  useEffect(() => {
    if (STEPS[step] !== "lenses") return;
    setLines((ls) => ls.map((l) => {
      if (noRx) return { ...l, selection: { design_code: "frame-only", material_code: null, photo_code: null, ar_code: null, finish: null } };
      const multi = multiLens;
      const d = l.selection.design_code;
      // F17: un lente que dejó de valer al cambiar «para qué se hacen» queda sin elegir (el vendedor lo elige de nuevo, nunca en silencio).
      if (d === "") return l;
      // Sin graduación todavía, cualquier diseño vale (lo decide lo que el paciente compra).
      const fits = d === "frame-only" ? l.kind !== "own_frame" : catalog.DESIGNS.some((x) => x.id === d && (pendingRx || (multi ? x.cat !== "sv" : x.cat === "sv")));
      if (fits && !(l.kind !== "own_frame" && d === "frame-only" && l.touched !== true && !noRx)) return l;
      const first = catalog.DESIGNS.find((x) => (multi ? x.cat === "prog" : x.cat === "sv"));
      const power = maxPower(rxNew);
      const mat = catalog.MATERIALS.find((m) => power <= m.maxAbs) || catalog.MATERIALS[catalog.MATERIALS.length - 1];
      return { ...l, touched: true, selection: { design_code: first?.id || "sv", material_code: mat?.id || null, photo_code: null, ar_code: null, finish: finishFor(catalog, first?.id || "sv") } };
    }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [step]);

  /**
   * F17: cambia «para qué se hacen los lentes». Si ya había un lente elegido que deja de valer (un progresivo al pasar a
   * «solo lejos»; visión sencilla al volver a «completa»), se quita CON un aviso claro y la línea queda sin elegir:
   * nunca en silencio y nunca con un lente incompatible. La receta no se toca.
   */
  const changeRxUse = (next) => {
    if (next === rxUseEff) return;
    const nextMulti = wantsMultifocalLens(isMulti(rxNew), next);
    const stale = (l) => {
      const d = l.selection.design_code;
      if (!d || d === "frame-only") return false;
      const cat = catalog.DESIGNS.find((x) => x.id === d)?.cat;
      return !cat || (nextMulti ? cat === "sv" : cat !== "sv");
    };
    setRxUseChoice(next);
    if (lines.some(stale)) {
      setLines((ls) => ls.map((l) => (stale(l) ? { ...l, touched: true, selection: { design_code: "", material_code: null, photo_code: null, ar_code: null, finish: null } } : l)));
      toast({ tone: "warning", title: t(nextMulti ? "adm.f17.relens.multi" : "adm.f17.relens.sv") });
    }
  };

  // F26: las garantías que ofrece la tienda (catálogo del contexto; con el servidor de F24, su único ajuste de montura).
  const warrantyList = useMemo(() => catalogFromContext(ctx, store?.id), [ctx, store?.id]);
  // Si la línea deja de poder llevar una garantía (se quitó el antirreflejo, se cambió de tienda…), se quita: el cliente la vuelve a decidir.
  useEffect(() => {
    if (!ctx) return;
    const keep = (l) => (l.warranty_ids || []).filter((id) => chosenIn(warrantyList, l).some((w) => w.id === id));
    if (lines.some((l) => keep(l).length !== (l.warranty_ids || []).length)) setLines((ls) => ls.map((l) => ({ ...l, warranty_ids: keep(l) })));
  }, [lines, warrantyList]); // eslint-disable-line react-hooks/exhaustive-deps

  const apiLines = () => lines.map((l) => ({ kind: l.kind, variant_id: l.variant_id, selection: l.selection, description: l.description || null, photo: l.photo || null, ...(l.kind === "own_frame" ? { own_frame: l.own_frame || null } : {}), ...(l.kind === "store_frame" ? { store_frame: { ...(l.own_frame || {}), price: l.store_price, cost: l.store_cost } } : {}), ...apiWarranty(warrantyList, l) }));
  const wornBody = () => (wears && !noRx ? {
    rx: toRx(rxWorn),
    worn_source: worn.source,
    ...(worn.dateMode === "approx" ? { approx_months_ago: Number(worn.months) || 0 } : { rx_date: worn.date || null }),
    frame_measures: Object.values(wornFrame).some((v) => v && v !== "good") ? {
      lens_width: num(wornFrame.lens_width), bridge: num(wornFrame.bridge),
      temple: num(wornFrame.temple), lens_height: num(wornFrame.lens_height),
      total_width: num(wornFrame.total_width), condition: wornFrame.condition,
    } : null,
  } : null);
  // Leída de la foto → `ocr` y verificada solo si el vendedor confirmó la lectura.
  const newBody = () => (noRx || pendingRx ? null : { rx: toRx(rxNew, ocr.status === "done" ? "ocr" : "manual", ocr.status !== "done" || ocr.confirmed === true), rx_date: rxNew.rx_date || null, clinical: clinicalBody(clinical) });

  // Cotización en curso: se pide al servidor desde que hay montura (paso
  // Montura) y cada vez que cambia algo que afecta al precio, con una espera
  // corta. La receta viaja desde Lentes (ya cerrada), que es lo que decide
  // `rx_check` y el cambio óptico en Precio. El cuerpo serializado es la
  // dependencia: dos renders con la misma venta no vuelven a preguntar.
  // Lo más lejos que se llegó: al volver a un paso anterior (saltos entre pasos) la cotización sigue viva.
  const reached = Math.max(step, maxStep);
  // La promoción elegida, si sigue entre las de hoy de esta tienda. Un «compre N, lleve M» espera el número de la venta pagada.
  const promo = (store?.promotions || []).find((p) => p.id === promoId) || null;
  const promoWaitsRef = Boolean(promo && promo.kind === "bogo" && !promoRef.trim());
  const promoParams = () => (promo && !promoWaitsRef ? { promotion_id: promo.id, promotion_ref: promo.kind === "bogo" ? promoRef.trim() : null } : {});
  const withRx = reached >= RX_FROM && !noRx && !rxPending && rxFilled(rxNew);
  // F17: la cotización usa las mismas reglas de lentes que la venta (el servidor repite la comprobación).
  const quoteUse = withRx && rxUseEff !== "full" ? { rx_use: rxUseEff } : {};
  // Una línea con lente pero sin material (la montura del cliente antes de
  // Lentes, o el material quitado) no tiene precio posible: no se pregunta.
  const quotable = lines.every((l) => l.selection.design_code === "frame-only" || l.selection.material_code);
  const quoteBody = useMemo(() => (store && lines.length && quotable && reached >= QUOTE_FROM && STEPS[step] !== "done"
    ? JSON.stringify({ store: store.id, customer_id: customerId || null, lines: apiLines().map((l) => ({ ...l, photo: null })), discount_pct: discount || 0, ...promoParams(), prescription: withRx ? newBody() : null, worn: withRx ? wornBody() : null, ...quoteUse })
    : null),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [store?.id, customerId, lines, discount, promoId, promoRef, quotable && reached >= QUOTE_FROM && STEPS[step] !== "done", withRx, withRx && rxNew, withRx && rxWorn, withRx && worn, withRx && wornFrame, withRx && wears, withRx && ocr.status, withRx && rxUseEff]);
  useEffect(() => {
    if (!quoteBody) { quoteSeq.current += 1; setQ(null); setQStatus("idle"); return undefined; }
    const seq = ++quoteSeq.current;
    setQStatus("loading");
    const h = setTimeout(() => {
      fetchQuote(JSON.parse(quoteBody))
        .then((r) => { if (seq !== quoteSeq.current) return; setQ(r); setQStatus("ok"); quoteErr.current = null; })
        .catch((err) => {
          if (seq !== quoteSeq.current) return; // respuesta vieja: ya hay otra en camino
          setQStatus("error");
          // Si el servidor ya no admite una garantía (la ocultaron, no es de esta tienda o la línea no puede llevarla) se quita: nunca se queda pegada.
          if (WARRANTY_ERR.test(err.message)) setLines(dropWarranties);
          // Se avisa donde el precio es lo que se mira (Lentes en adelante) y una sola vez por motivo:
          // en Montura una línea a medio elegir todavía no es un error de nadie.
          if (step >= RX_FROM && quoteErr.current !== err.message) toast({ tone: "error", title: t(err.message) });
          quoteErr.current = err.message;
        });
    }, 400);
    return () => clearTimeout(h);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [quoteBody]);
  // Un descuento distinto invalida la aprobación pedida para el anterior.
  useEffect(() => { setApproval(null); }, [discount, lines, promoId]);
  // Otra tienda, otras promociones.
  useEffect(() => { setPromoId(""); setPromoRef(""); }, [storeId]);

  // La caja espera la decisión del dueño o un superadmin consultando cada pocos segundos.
  useEffect(() => {
    if (!approval || approval.status !== "pending") return undefined;
    const h = setInterval(async () => {
      try {
        const r = await fetchApproval(approval.id);
        setApproval(r.approval);
        if (r.approval.status === "approved") toast({ tone: "success", title: t("adm.pos.approval.approved") });
        if (r.approval.status === "rejected") toast({ tone: "error", title: t("adm.pos.approval.rejected") });
      } catch { /* sigue esperando */ }
    }, 6000);
    return () => clearInterval(h);
  }, [approval, t, toast]);

  const askApproval = async () => {
    setBusy(true);
    try {
      const r = await requestApproval({ store: store.id, terminal_id: terminalId, lines: apiLines().map((l) => ({ ...l, photo: null })), discount_pct: discount || 0, reason });
      setApproval(r.approval);
      toast({ tone: "success", title: t("adm.pos.approval.sent", { n: r.notified }) });
    } catch (err) { toast({ tone: "error", title: t(err.message) }); } finally { setBusy(false); }
  };

  const total = q?.quote?.total ?? 0;
  const payRows = useMemo(() => withSuggestedAmounts(payments, total), [payments, total]);
  // Una fila sugerida sin forma de pago aún no es un error: no se ha empezado a rellenar.
  const rowProblem = (p) => (p.suggested && !p.method_code ? null : paymentProblem(p, methods.find((x) => x.code === p.method_code)));
  const payState = useMemo(() => {
    const byCode = new Map(methods.map((m) => [m.code, m]));
    let paid = 0; let ins = 0;
    for (const p of payRows) {
      const m = byCode.get(p.method_code);
      const a = Number(p.amount) || 0;
      if (!m || a <= 0) continue;
      if (m.kind === "insurance" || m.receivable) ins += a; else paid += a;
    }
    return { paid: Math.round(paid * 100) / 100, ins: Math.round(ins * 100) / 100, balance: Math.round((total - paid - ins) * 100) / 100 };
  }, [payRows, methods, total]);

  // Lo que usa hoy: graduación de ambos ojos, dentro de rango, y cuándo se la hicieron.
  const wornCheck = validateRx(rxWorn, rxWorn.type, { mode: "worn" });
  const wornReady = rxFilled(rxWorn) && wornCheck.ok && (worn.dateMode === "approx" ? worn.months !== "" : Boolean(worn.date));
  // Receta nueva: el servidor es la última palabra, pero lo que el laboratorio no corta no sale de aquí.
  const rxCheck = validateRx(rxNew, rxNew.type, { mode: "new" });
  const fmtEye = (e) => [e.sph, e.cyl && `${e.cyl}×${e.axis || "—"}`, e.add && `ADD ${e.add}`].filter(Boolean).join(" ");
  // Formato de moneda del panel. Va ANTES de `frameCards`: ese `.map` se evalúa
  // en cada render en cuanto la venta tiene una montura, así que declararlo
  // más abajo dejaba `m` en zona muerta temporal y la pantalla entera
  // reventaba (ReferenceError) justo al elegir el color de la montura.
  const m = (v) => money(v, "usd", lang);
  // F25: el aviso de montura del cliente que se le lee al cliente. F26: el interruptor de cada garantía.
  const ownNotice = ownNoticeSetting(ctx?.own_frame_notice);
  const setWarranty = (key, id, on) => setLines((ls) => ls.map((l) => (l.key === key ? toggleWarranty(l, id, on) : l)));
  // La montura que se está vendiendo, siempre a la vista en los pasos siguientes.
  const frameCards = lines.filter((l) => l.kind === "frame").map((l) => <PosFrameCard key={l.key} frame={l} money={m} compact />);
  const wornSummary = wornReady ? `${t("adm.pos.rx.od")} ${fmtEye(rxWorn.od)} · ${t("adm.pos.rx.os")} ${fmtEye(rxWorn.os)}` : t("adm.pos.worn.missing");
  // El correo solo es obligatorio en la tienda online; en el mostrador es opcional.
  const requireEmail = store?.kind === "online";
  const hasEmail = Boolean(customer.email.trim());
  // Lo que está MAL escrito (o el correo de la tienda online): eso sí hay que corregirlo. Lo que está
  // VACÍO (nombre, apellido, teléfono, dirección de envío) se avisa y la venta se registra igual.
  // F24: la fecha de nacimiento es obligatoria cuando la venta lleva lentes (el laboratorista decide según la edad del paciente).
  const needsBirth = saleNeedsBirth(lines);
  const custProblems = customerProblems(customer, { requireEmail, lenient: true, requireBirth: needsBirth });
  const needsLensRx = lines.some((l) => l.selection.design_code !== "frame-only");
  const multiSold = lines.some((l) => { const d = catalog.DESIGNS.find((x) => x.id === l.selection.design_code); return d && d.cat !== "sv"; });
  // Solo falta la altura de montaje (progresivo/bifocal): se avisa; el resto de errores de la receta se corrige.
  const rxSegOnly = !rxCheck.ok && rxCheck.errors.seg_height === "adm.pos.rx.err.segRequired" && !hasRxErrors({ ...rxCheck.errors, seg_height: null });
  const W = (key, extra) => ({ key, label: t(`adm.pos.warn.${key}`, extra), how: t(`adm.pos.warn.how.${key}`, extra) });

  /**
   * Lo que impide pasar de un paso (`hard`: se explica en una ventana y se lleva
   * al campo) y lo que solo se avisa (`soft`: la persona elige seguir y lo
   * completa después desde la venta → Editar). Una sola fuente para Siguiente,
   * los botones de pasos y «Registrar venta».
   */
  function stepIssues(name) {
    const soft = [];
    let hard = null;
    switch (name) {
      case "customer": {
        if (custProblems.birth_date === "val.birthLens" && Object.keys(custProblems).length === 1) hard = { key: "birthNeeded", focus: true };
        else if (Object.keys(custProblems).length) hard = { key: "custBad", focus: true };
        else if (!customer.first_name.trim() && !customer.phone.trim()) hard = { key: "identity", focus: true };
        for (const k of ["first_name", "last_name", "phone"]) if (!String(customer[k] || "").trim()) soft.push(W(`miss.${k}`));
        if (wears === null) soft.push(W("worn.unanswered"));
        else if (wears && !wornReady) soft.push(W("worn.incomplete"));
        break;
      }
      case "frame": if (!lines.length) hard = { key: "noFrame" }; break;
      case "rx":
        if (noRx) { if (lines.some((l) => l.kind === "own_frame")) hard = { key: "ownFrameNoRx" }; break; }
        if (pendingRx) { if (!rxPending) soft.push(W("rx.missing")); break; }
        if (ocr.status === "done" && !ocr.confirmed) { hard = { key: "rxOcr" }; break; }
        if (rxSegOnly) soft.push(W("rx.seg"));
        else if (!rxCheck.ok) hard = { key: "rxInvalid", choice: "pending" };
        break;
      case "lenses":
        if (!lines.every((l) => l.selection.design_code === "frame-only" || l.selection.material_code)) hard = { key: "noMaterial" };
        // F24: con lentes en la venta, el nacimiento del paciente ya es obligatorio: se avisa aquí y se lleva al paso Paciente.
        else if (needsBirth && !String(customer.birth_date || "").trim()) hard = { key: "birthNeeded", goto: "customer", focus: true };
        else if (!pendingRx && !noRx && multiSold && num(rxNew.seg_height) === null) soft.push(W("rx.seg"));
        break;
      case "price":
        if (!q || qStatus === "error") hard = { key: "noQuote" };
        else if (q.rx_check?.fulfillable === false) hard = { key: "rxUnfulfillable", choice: "pending" };
        else if (q.needs_approval && approval?.status !== "approved") hard = { key: "approval" };
        break;
      case "payment":
        if (payState.balance < 0) hard = { key: "overpaid" };
        else if (payRows.some(rowProblem)) hard = { key: "payRow" };
        else {
          if (total > 0 && payState.paid + payState.ins <= 0) soft.push(W("deposit", { total: m(total) }));
          if (delivery === "ship" && !customer.address_1.trim()) soft.push(W("address"));
        }
        break;
      default: break;
    }
    return { hard, soft };
  }
  const canNext = () => canPass(STEPS[step]);
  function canPass(name) { return !stepIssues(name).hard; }
  // Avisos ya aceptados («Seguir sin estos datos»), por clave: no se vuelven a preguntar al pasar de paso.
  const acked = useRef(new Set());
  // La ficha de la venta recién registrada, para completar lo que faltó sin salir de la caja.
  const salePanel = useSalePanel({ me, ctx, onChanged: () => {
    if (!result?.id) return;
    fetchSale(result.id).then((r) => setResult((cur) => (cur ? { ...cur, missing: r.sale?.missing || [] } : cur))).catch(() => {});
  } });
  const issueList = (items) => (
    <ul className="pos-warn-list">
      {items.map((i) => <li key={i.key}><b>{i.label}</b><span>{i.how}</span></li>)}
    </ul>
  );
  /** Explica en una ventana por qué no se puede seguir. Con `choice: "pending"` ofrece dejar la receta pendiente. Devuelve true si se resolvió así. */
  const explainHard = async (h) => {
    if (h.choice === "pending") {
      const yes = await confirm({ tone: "warning", title: t(`adm.pos.block.${h.key}.title`), message: t(`adm.pos.block.${h.key}.msg`), detail: <p className="pos-warn-how">{t("adm.pos.block.pendingChoice")}</p>, confirmLabel: t("adm.pos.block.makePending"), cancelLabel: t("adm.pos.block.fix") });
      if (yes) { setRxPending(true); setNoRx(false); toast({ tone: "warning", title: t("adm.pos.warn.madePending") }); return true; }
      return false;
    }
    await dialog({ tone: "warning", title: t(`adm.pos.block.${h.key}.title`), message: t(`adm.pos.block.${h.key}.msg`), confirmLabel: t("adm.pos.block.ok") });
    return false;
  };
  /** Avisa lo que falta en un paso y deja elegir: seguir (se completa luego) o completarlo ahora. */
  const askSoft = async (name, soft) => {
    const fresh = soft.filter((i) => !acked.current.has(i.key));
    if (!fresh.length) return true;
    const yes = await confirm({
      tone: "warning",
      title: t("adm.pos.warn.stepTitle", { step: t(`adm.pos.step.${name}`) }),
      message: t("adm.pos.warn.stepMsg"),
      detail: issueList(fresh),
      confirmLabel: t("adm.pos.warn.continue"),
      cancelLabel: t("adm.pos.warn.completeNow"),
    });
    if (yes) fresh.forEach((i) => acked.current.add(i.key));
    return yes;
  };

  // Saltar entre pasos ya visitados (dueño, 15-nov-2026: «que tú puedas saltarte de ventana en ventana»):
  // hacia atrás siempre; hacia delante hasta el más lejano al que se llegó, y si algo de en medio
  // dejó de estar completo, se para ahí para que no se pierda.
  const jumpTo = (i) => {
    if (i <= step) { setStep(i); return; }
    for (let k = step; k < i; k += 1) {
      if (!canPass(STEPS[k])) { setStep(k); if (k !== step) toast({ tone: "warning", title: t("adm.pos.steps.incomplete", { step: t(`adm.pos.step.${STEPS[k]}`) }) }); return; }
    }
    setStep(i);
  };

  // Siguiente: lo que impide seguir se explica en una ventana; lo que falta se avisa y se elige.
  const next = async () => {
    // Montura escrita a mano sin «Añadir»: Siguiente la añade si está completa, o marca en rojo lo que falta.
    if (stepName === "frame" && !lines.length && frameMode !== "catalog") { if (addOwn()) setStep((s) => s + 1); return; }
    const { hard, soft } = stepIssues(stepName);
    if (hard) {
      if (stepName === "frame") setOwnTried(true);
      if (hard.focus) {
        setShowCustErrors(true);
        const fields = Object.keys(custProblems);
        if (fields.some((k) => ["address_1", "city", "state", "postal_code"].includes(k)) && addressRef.current) addressRef.current.open = true;
      }
      const solved = await explainHard(hard);
      if (!solved) {
        if (hard.goto) { setStep(STEPS.indexOf(hard.goto)); setShowCustErrors(true); }
        if (hard.focus) setTimeout(() => document.querySelector('.pos-card [aria-invalid="true"], .pos-card input[name="first_name"]')?.focus(), hard.goto ? 120 : 0);
        return;
      }
    }
    if (!(await askSoft(stepName, soft))) {
      setShowCustErrors(true);
      return;
    }
    // «Sin receta» aceptado: se marca de verdad como pendiente (los lentes ofrecen todos los diseños).
    if (stepName === "rx" && soft.some((i) => i.key === "rx.missing")) setRxPending(true);
    setShowCustErrors(false);
    setStep((s) => s + 1);
  };

  /** Todo lo que la venta lleva pendiente, de todos los pasos (para el aviso final). */
  const allSoft = () => {
    const seen = new Set();
    // La graduación pendiente marcada a mano también se recuerda al registrar.
    const rxItem = pendingRx && !noRx && needsLensRx ? [W("rx.missing")] : [];
    return [...["customer", "rx", "lenses", "payment"].flatMap((n) => stepIssues(n).soft), ...rxItem]
      .filter((i) => (seen.has(i.key) ? false : (seen.add(i.key), true)))
      .filter((i) => i.key !== "rx.missing" || needsLensRx);
  };

  /** Registrar: primero lo que lo impide (y en qué paso), luego el resumen de lo pendiente. */
  const tryConfirm = async () => {
    if (busy) return;
    if (!noRx && !pendingRx && clinicalProblem(clinical)) {
      setStep(STEPS.indexOf("rx"));
      await dialog({ tone: "warning", title: t("adm.va.title"), message: t("adm.va.badLong"), confirmLabel: t("adm.sdt.fix") });
      return;
    }
    const dateProblem = soldOnProblem(soldOn, todayIn(ctx?.timezone), ctx?.backdate_max_days ?? 366) || soldOnDeliveredProblem(soldOn, todayIn(ctx?.timezone), payState.balance);
    if (dateProblem) {
      await dialog({ tone: "warning", title: t("adm.sdt.title"), message: t(dateProblem, { max: ctx?.backdate_max_days ?? 366, min: "" }), confirmLabel: t("adm.sdt.fix") });
      return;
    }
    for (const n of STEPS.slice(0, -1)) {
      const { hard } = stepIssues(n);
      if (!hard) continue;
      if (n !== stepName) setStep(STEPS.indexOf(n));
      if (hard.focus) setShowCustErrors(true);
      const solved = await explainHard(hard);
      if (!solved) { if (hard.focus) setTimeout(() => document.querySelector('.pos-card [aria-invalid="true"]')?.focus(), 120); return; }
    }
    const pending = allSoft();
    if (pending.length) {
      const yes = await confirm({
        tone: "warning",
        title: t("adm.pos.warn.finalTitle", { n: pending.length }),
        message: t("adm.pos.warn.finalMsg"),
        detail: issueList(pending),
        confirmLabel: t("adm.pos.warn.finalYes"),
        cancelLabel: t("adm.pos.warn.finalNo"),
      });
      if (!yes) return;
    }
    // Con otra fecha, se confirma a la vista (el día cuenta en informes y recibo; el cobro, hoy).
    const back = soldOnBody(soldOn, todayIn(ctx?.timezone));
    if (back) {
      const ok = await confirm({
        tone: "warning",
        title: t("adm.sdt.confirmTitle"),
        message: t(back.money_on === "today" ? "adm.sdt.confirmMsgToday" : "adm.sdt.confirmMsgSale", { date: back.date, time: back.time || "12:00" }) + (back.delivered ? ` ${t("adm.sdt.confirmDelivered")}` : ""),
        confirmLabel: t("adm.sdt.confirmYes"),
        cancelLabel: t("adm.sdt.confirmNo"),
      });
      if (!ok) return;
    }
    confirmSale();
  };

  const confirmSale = async () => {
    if (busy) return;
    setBusy(true);
    if (!idem.current) idem.current = newIdempotencyKey();
    try {
      const r = await createSale({
        store: store.id,
        terminal_id: terminalId,
        customer_id: customerId,
        customer: {
          first_name: customer.first_name, last_name: customer.last_name, email: customer.email, phone: customer.phone, birth_date: customer.birth_date,
          address: customer.address_1 ? { address_1: customer.address_1, city: customer.city, province: customer.province, postal_code: customer.postal_code } : null,
        },
        lines: apiLines(),
        discount_pct: discount || 0,
        ...promoParams(),
        approval_id: approval?.status === "approved" ? approval.id : null,
        payments: payRows.filter((p) => p.method_code && Number(p.amount) > 0).map(({ method_code, amount, details }) => ({ method_code, amount, details })),
        prescriptions: { new: newBody(), worn: wornBody() },
        delivery,
        notify_email: notifyEmail && hasEmail,
        notify_sms: notifySms,
        receipt_detail: notifyEmail && hasEmail && receiptDetail,
        idempotency_key: idem.current,
        rx_pending: pendingRx && !noRx,
        // F17: para qué se hacen los lentes; la receta completa viaja arriba, en `prescriptions.new`, sin tocar.
        rx_use: rxUseEff,
        sold_on: soldOnBody(soldOn, todayIn(ctx?.timezone)),
      });
      // Las fotos de la montura escrita a mano se quedan en esta pantalla: si el
      // servidor no pudo guardarlas, el recibo de ahora las imprime igual.
      setResult({ ...r.sale, optical_change: r.sale.optical_change || q?.optical_change || null, frame_photos: lines.map((l) => (l.kind !== "frame" ? l.photo || null : null)) });
      setStep(STEPS.indexOf("done"));
      // La foto con la montura va aparte, una vez registrada la venta: si falla, la venta queda y se añade desde su ficha.
      if (wear.consent && wear.photo && r.sale?.id) {
        setWearSaved("saving");
        setWearingPhoto(r.sale.id, wear.photo)
          .then(() => setWearSaved("saved"))
          .catch(() => { setWearSaved("failed"); toast({ tone: "error", title: t("adm.wear.saleNoPhoto") }); });
      }
    } catch (err) {
      if (WARRANTY_ERR.test(err.message)) setLines(dropWarranties);
      toast({ tone: "error", title: t(err.message) });
    } finally { setBusy(false); }
  };

  // F10: tras un ticket atrasado, «Ver el estado de ese mes»: el período global pasa a ese mes y se vuelve a la pantalla de origen
  // (la de donde salió el botón; por defecto el Estado de cuenta, vista mensual). Sin esa pantalla en el menú no se ofrece.
  const origin = params?.late?.from?.tab ? params.late.from : { tab: "statement" };
  const viewMonth = go && canOpenTab(me, origin.tab) ? (date) => {
    const first = `${monthOfYmd(date)}-01`;
    setPeriodState({ period: "range", from: first, to: monthEndYmd(first) }, { explicit: true });
    if (storeId) setActiveStore(storeId);
    if (origin.tab === "statement") { try { localStorage.setItem("adm_statement_view", "month"); } catch { /* sin almacenamiento */ } }
    go(origin.tab, origin.sub ? { sub: origin.sub } : {});
  } : null;

  const reset = () => {
    idem.current = null;
    acked.current.clear();
    setStep(0); setMaxStep(0); setTouched({}); setShowCustErrors(false); setCustomer(EMPTY_CUSTOMER); setCustomerId(null); setCustInfo(null); setWears(null);
    setLines([]); setOwn(EMPTY_OWN); setFrameMode("catalog"); setOwnTried(false); setNoRx(false); setRxPending(false); setRxNew(EMPTY_RX); setClinical(EMPTY_CLINICAL); setRxUseChoice(null); setRxWorn(EMPTY_RX); setOcr({ status: "idle", confirmed: true });
    setWorn({ source: "previous_rx", dateMode: "exact", date: "", months: "" });
    setDiscount(""); setQ(null); setQStatus("idle"); setApproval(null); setReason("");
    setDup({ phone: null, email: null }); dupDismissed.current = { phone: new Set(), email: new Set() };
    setPayments([EMPTY_PAYMENT]); setDelivery("pickup"); setNotifyEmail(true); setReceiptDetail(false); setResult(null);
    setWear({ consent: false, photo: null }); setWearSaved(null); setSoldOn(EMPTY_SOLD_ON);
  };

  if (ctxError) return <div className="adm-section"><div className="adm-demo-banner">{t(ctxError)}</div></div>;
  if (!ctx) return <div className="adm-section"><div className="adm-src-note loading">{t("adm.ord.loading")}</div></div>;
  if (ctx.seller_block) return <div className="adm-section"><div className="adm-empty"><Icon name="lock" size={36} /><b>{t(`adm.err.pos.${ctx.seller_block}`)}</b><p>{t("adm.pos.sellerBlockHint")}</p></div></div>;
  if (!ctx.stores.length) return <div className="adm-section"><div className="adm-empty"><Icon name="store" size={36} /><b>{t("adm.pos.noStores")}</b></div></div>;

  const setC = (k, typed = (v) => v) => (e) => setCustomer((c) => ({ ...c, [k]: typed(e.target.value) }));
  // Un error se enseña al salir del campo, o de golpe al intentar avanzar: no mientras se escribe.
  const custField = (k) => {
    const problem = (showCustErrors || touched[k]) ? custProblems[k] || (k === "province" ? custProblems.state : null) : null;
    return { problem, props: { name: k, "aria-invalid": problem ? true : undefined, onBlur: () => setTouched((x) => ({ ...x, [k]: true })) } };
  };
  const stepName = STEPS[step];


  return (
    <div className="adm-section pos" ref={rootRef}>
      <PosHead ctx={ctx} storeId={storeId} setStoreId={setStoreId} step={step} stepName={stepName} store={store} terminalId={terminalId} setTerminalId={setTerminalId} terminal={terminal} afterHours={afterHours} />

      <PosStepper stepName={stepName} step={step} maxStep={maxStep} busy={busy} canPass={canPass} jumpTo={jumpTo} q={q} qStatus={qStatus} lines={lines} catalog={catalog} m={m}
        strip={<PosDateStrip soldOn={soldOn} setSoldOn={setSoldOn} timeZone={ctx?.timezone} maxDays={ctx?.backdate_max_days ?? 366} balance={payState.balance} busy={busy} />} />

      <div className={`adm-card pos-card ${frameListOpen ? "ac-open" : ""}`}>
        {stepName === "customer" && (
          <StepCustomer custQ={custQ} setCustQ={setCustQ} custHits={custHits} pickCustomer={pickCustomer} customerId={customerId} dupNotices={dupNotices} dup={dup} dismissDup={dismissDup} customer={customer} setCustomer={setCustomer} setC={setC} custField={custField} requireEmail={requireEmail} needsBirth={needsBirth} custInfo={custInfo} m={m} newCustomer={newCustomer} addressRef={addressRef} wears={wears} setWears={setWears} showCustErrors={showCustErrors} rxWorn={rxWorn} setRxWorn={setRxWorn} wornCheck={wornCheck} worn={worn} setWorn={setWorn} wornFrame={wornFrame} setWornFrame={setWornFrame} />
        )}

        {stepName === "frame" && (
          <StepFrame ownNotice={ownNotice} lines={lines} setLines={setLines} frameMode={frameMode} setFrameMode={setFrameMode} ownTried={ownTried} setOwnTried={setOwnTried} store={store} m={m} addFrame={addFrame} setFrameListOpen={setFrameListOpen} viewFrame={viewFrame} own={own} setOwn={setOwn} nameBad={nameBad} priceBad={priceBad} costBad={costBad} addOwn={addOwn} onOwnPhoto={onOwnPhoto} />
        )}

        {stepName === "rx" && (
          <StepRx frameCards={frameCards} rxPending={rxPending} setRxPending={setRxPending} noRx={noRx} setNoRx={setNoRx} lines={lines} ocr={ocr} setOcr={setOcr} onOcr={onOcr} wears={wears} wornSummary={wornSummary} setStep={setStep} rxNew={rxNew} setRxNew={setRxNew} rxCheck={rxCheck} clinical={clinical} setClinical={setClinical} rxUseOn={rxUseOn} rxUse={rxUseEff} onRxUse={changeRxUse} />
        )}

        {stepName === "lenses" && (
          <StepLenses lines={lines} setLines={setLines} warranties={warrantyList} money={m} catalog={catalog} rxNew={rxNew} noRx={noRx} pendingRx={pendingRx} multi={multiLens} rxUse={rxUseEff} />
        )}

        {stepName === "price" && (
          <StepPrice lines={lines} warranties={warrantyList} onWarranty={setWarranty} frameCards={frameCards} q={q} qStatus={qStatus} store={store} promoId={promoId} setPromoId={setPromoId} promoRef={promoRef} setPromoRef={setPromoRef} promo={promo} promoWaitsRef={promoWaitsRef} custInfo={custInfo} discount={discount} setDiscount={setDiscount} ctx={ctx} m={m} busy={busy} askApproval={askApproval} approval={approval} reason={reason} setReason={setReason} />
        )}

        {stepName === "payment" && q && (
          <StepPayment customer={customer} customerId={customerId} q={q} lines={lines} catalog={catalog} rxNew={rxNew} noRx={noRx} pendingRx={pendingRx} rxUse={rxUseEff} approval={approval} delivery={delivery} setDelivery={setDelivery} notifyEmail={notifyEmail} setNotifyEmail={setNotifyEmail} hasEmail={hasEmail} notifySms={notifySms} setNotifySms={setNotifySms} receiptDetail={receiptDetail} setReceiptDetail={setReceiptDetail} store={store} terminal={terminal} ctx={ctx} m={m} setStep={setStep} total={total} payRows={payRows} methods={methods} payments={payments} setPayments={setPayments} rowProblem={rowProblem} payState={payState} soldOn={soldOn} setSoldOn={setSoldOn} busy={busy} wear={wear} setWear={setWear} />
        )}

        {stepName === "done" && result && (
          <StepDone result={result} wearSaved={wearSaved} terminal={terminal} salePanel={salePanel} m={m} reset={reset} onViewMonth={viewMonth} />
        )}
      </div>

      <PosNav stepName={stepName} step={step} busy={busy} setStep={setStep} canNext={canNext} tryConfirm={tryConfirm} next={next} total={total} m={m} />
      {terminal && <p className="muted pos-foot">{terminal.code} · {me?.email || ""}</p>}
      {cardProduct && <AdminFrameCard product={cardProduct} onClose={() => setCardProduct(null)} />}
      {salePanel.panel}
    </div>
  );
}
