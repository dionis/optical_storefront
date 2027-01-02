// Punto de venta (API real /admin/pos/*). Módulo sin hook de idioma: los
// errores viajan como CLAVES adm.err.pos.<reason> y traduce quien pinta; el
// servidor calcula todos los importes, aquí nunca se suma un precio.
// ── Mapa del módulo (FD · 6-dic-2026) ──
// Lee: GET /admin/pos/cash-sessions, /admin/pos/context, /admin/pos/customers, /admin/pos/customers/:id,
//      /admin/pos/products, /admin/pos/sales, /admin/pos/sales/:id, /admin/pos/sales/:id/wearing-photo y 1 más (rutas
//      detectadas en el código; las de lectura pasan por useAdminQuery/adminCache)
// Escribe: DELETE /admin/pos/sales/:id/wearing-photo, DELETE /admin/pos/terminals, DELETE /admin/pos/terminals/:id, POST
//          /admin/patients, POST /admin/patients/:id, POST /admin/pos/cash-deposits, POST /admin/pos/cash-deposits/:id,
//          POST /admin/pos/cash-deposits/:id/void y 32 más (toda escritura invalida la caché por prefijo)
// Usa: adminApi.js, adminCache.js, lib/imagePrep.js
// Lo usan: AdminDashboard.jsx, AlertRules.jsx, CashClosePanel.jsx, CashDeposits.jsx, CashMovementPanel.jsx,
//          LabSurcharges.jsx, Patients.jsx, PaymentCorrection.jsx y 19 más
import { adminFetch, adminFetchBlob, adminUpload } from "./adminApi.js";
import { cachedGet, invalidate } from "./adminCache.js";
import { preparePrescriptionFile } from "../lib/imagePrep.js";

/** Error con la clave de traducción y los datos extra del servidor (método, validación…). */
function posErr(e, fallback = "adm.err.pos.generic") {
  const reason = (e && e.reason) || (e && e.payload && e.payload.reason);
  const err = new Error(reason ? `adm.err.pos.${reason}` : e?.message?.startsWith("adm.") ? e.message : fallback);
  err.reason = reason || null;
  err.payload = e?.payload || null;
  return err;
}

const call = async (path, options, fallback) => {
  try {
    return await adminFetch(path, options);
  } catch (e) {
    throw posErr(e, fallback);
  }
};
const qs = (o) => {
  const p = new URLSearchParams();
  // Claves ordenadas: la misma consulta siempre da la misma URL (clave de la caché).
  for (const [k, v] of Object.entries(o || {}).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))) if (v !== undefined && v !== null && v !== "") p.set(k, String(v));
  const s = p.toString();
  return s ? `?${s}` : "";
};
/**
 * Lectura con caché (adminCache.js): lo ya leído se devuelve al instante y se
 * refresca por detrás pasado `ttl`; dos pantallas pidiendo lo mismo = una
 * petición. Las mutaciones de abajo invalidan por prefijo (`after`).
 */
const cached = (path, ttl, fallback) => cachedGet(path, { ttl, fetcher: () => call(path, { raw: true }, fallback) });
/** Tras una mutación: olvida esas lecturas y vuelve a pedir las que estén en pantalla. */
const after = (prefixes) => (r) => { invalidate(prefixes); return r; };
/** Lo que cambia al registrar, cobrar, entregar o anular una venta. F10: también los informes del mes (estado mensual, partidas, libro, finanzas): un ticket atrasado cambia SU mes y no se congela ninguno. */
const SALE_READS = ["/admin/pos/sales", "/admin/sales-analytics", "/admin/pos/cash", "/admin/pos/statement", "/admin/order-board", "/admin/store-costs/pnl", "/admin/store-costs/statement", "/admin/store-costs/accounts", "/admin/store-costs/journal", "/admin/finance", "/admin/pos/start-map", "/admin/pos/customers", "/admin/patients"];
const CASH_READS = ["/admin/pos/cash", "/admin/pos/start-map"];
const CONTEXT_READS = ["/admin/pos/context", "/admin/pos/terminals", "/admin/pos/payment-methods", "/admin/pos/settings", "/admin/establishments"];
// T20: datos de referencia 5 min, de trabajo 30 s (y cualquier escritura vacía todo: adminApi.adminFetch).
const TTL = { context: 300_000, list: 30_000, short: 30_000 };

/**
 * Llama a `POST /admin/pos/context`. Lectura con caché (adminCache); no se pide de nuevo mientras el dato sea
 * reciente. Al ser una escritura, quien la llama debe invalidar la caché de lo que cambia.
 */
export const posContext = () => cached("/admin/pos/context", TTL.context);
/**
 * Llama a `POST /admin/pos/products…)}`. Al ser una escritura, quien la llama debe invalidar la caché de lo
 * que cambia.
 */
export const searchProducts = (store, q) => call(`/admin/pos/products${qs({ store, q })}`);
/** Llama a `POST /admin/pos/customers…)}`. Al terminar invalida las lecturas SALE_READS. */
export const searchCustomers = (q) => call(`/admin/pos/customers${qs({ q })}`);
/**
 * Llama a `POST /admin/pos/customers/:id`. Lectura con caché (adminCache); no se pide de nuevo mientras el
 * dato sea reciente. Al terminar invalida las lecturas SALE_READS.
 */
export const fetchCustomer = (id) => cached(`/admin/pos/customers/${encodeURIComponent(id)}`, TTL.short);
/** «Pacientes» (docs/PATIENTS.md): lista con totales y la ficha completa de una persona. */
export const fetchPatients = (filters) => cached(`/admin/patients${qs(filters)}`, TTL.short);
/**
 * Llama a `POST /admin/patients/:id`. Lectura con caché (adminCache); no se pide de nuevo mientras el dato sea
 * reciente. Al terminar invalida las lecturas SALE_READS.
 */
export const fetchPatient = (id) => cached(`/admin/patients/${encodeURIComponent(id)}`, TTL.short);
/** Llama a `POST /admin/pos/quote`. Al terminar invalida las lecturas SALE_READS. */
export const quote = (body) => call("/admin/pos/quote", { method: "POST", body });

/** Llama a `POST /admin/pos/discount-approvals`. Al terminar invalida las lecturas SALE_READS. */
export const requestApproval = (body) => call("/admin/pos/discount-approvals", { method: "POST", body });
/** Llama a `POST /admin/pos/discount-approvals/:id`. Al terminar invalida las lecturas SALE_READS. */
export const fetchApproval = (id) => call(`/admin/pos/discount-approvals/${encodeURIComponent(id)}`);
/**
 * Llama a `POST /admin/pos/discount-approvals…)}`. Lectura con caché (adminCache); no se pide de nuevo
 * mientras el dato sea reciente. Al terminar invalida las lecturas SALE_READS.
 */
export const listApprovals = (status) => cached(`/admin/pos/discount-approvals${qs({ status })}`, TTL.short);
/** Llama a `POST /admin/pos/discount-approvals/:id/decide`. Al terminar invalida las lecturas SALE_READS. */
export const decideApproval = (id, decision, note) =>
  call(`/admin/pos/discount-approvals/${encodeURIComponent(id)}/decide`, { method: "POST", body: { decision, note } }).then(after(["/admin/pos/discount-approvals", "/admin/pos/start-map"]));

/** Llama a `POST /admin/pos/sales`. Al terminar invalida las lecturas SALE_READS. */
export const createSale = (body) => call("/admin/pos/sales", { method: "POST", body }, "adm.err.pos.sale_failed").then(after(SALE_READS));
/**
 * Llama a `POST /admin/pos/sales?…`. Lectura con caché (adminCache); no se pide de nuevo mientras el dato sea
 * reciente. Al terminar invalida las lecturas SALE_READS.
 */
export const listSales = (filters) => cached(`/admin/pos/sales${qs(filters)}`, TTL.list);
/** Llama a `POST /admin/pos/sales/:id`. Al terminar invalida las lecturas SALE_READS. */
export const fetchSale = (id) => call(`/admin/pos/sales/${encodeURIComponent(id)}`);
/** Datos de un documento de la venta SIN registrar impresión (líneas con foto, cliente, totales; `job` trae la receta). */
export const fetchSaleDocument = (id, kind) => call(`/admin/pos/sales/${encodeURIComponent(id)}/documents${qs({ kind })}`);
/** Llama a `POST /admin/pos/sales/:id/payments`. Al terminar invalida las lecturas SALE_READS. */
export const collectPayment = (id, payments) => call(`/admin/pos/sales/${encodeURIComponent(id)}/payments`, { method: "POST", body: { payments } }).then(after(SALE_READS));
/** Hand over; with `payments` (same rows as collectPayment) the balance is collected in the same call (HU-32). */
export const deliverSale = (id, payments = null) => call(`/admin/pos/sales/${encodeURIComponent(id)}/deliver`, { method: "POST", body: payments?.length ? { payments } : {} }).then(after(SALE_READS));
/** Llama a `POST /admin/pos/sales/:id/void`. Al terminar invalida las lecturas SALE_READS. */
export const voidSale = (id, reason, note) => call(`/admin/pos/sales/${encodeURIComponent(id)}/void`, { method: "POST", body: { reason, note } }).then(after(SALE_READS));
// After the sale (backend lib/pos-sale-admin.ts): correct the details (the seller who made it or someone above them),
// and — owner and superadmin only — hide it, bring it back, or move it to another store (new number there).
// Corregir los pagos de una venta (backend lib/payment-correction.ts): la lista COMO DEBE QUEDAR
// (filas con `id` se conservan o cambian, sin `id` se añaden, la que falta se quita), con motivo.
export const correctPayments = (id, body) => call(`/admin/pos/sales/${encodeURIComponent(id)}/payments/correct`, { method: "POST", body }).then(after(SALE_READS));
/** Llama a `POST /admin/pos/sales/:id`. Al terminar invalida las lecturas SALE_READS. */
/** F27: la comparación antes → después de corregir los artículos. No guarda nada (por eso no invalida la caché). */
export const previewLines = (id, body) => call(`/admin/pos/sales/${encodeURIComponent(id)}/lines/preview`, { method: "POST", body });
/** F27: aplica lo que la vista previa mostró. Cambia las cifras de la venta y de su mes. */
export const correctLines = (id, body) => call(`/admin/pos/sales/${encodeURIComponent(id)}/lines`, { method: "POST", body }).then(after(SALE_READS));
export const updateSale = (id, patch) => call(`/admin/pos/sales/${encodeURIComponent(id)}`, { method: "POST", body: patch }).then(after(SALE_READS));
/** Llama a `POST /admin/pos/sales/:id/delete`. Al terminar invalida las lecturas SALE_READS. */
export const deleteSale = (id, reason, note) => call(`/admin/pos/sales/${encodeURIComponent(id)}/delete`, { method: "POST", body: { reason, note } }).then(after(SALE_READS));
/** Llama a `POST /admin/pos/sales/:id/restore`. Al terminar invalida las lecturas SALE_READS. */
export const restoreSale = (id) => call(`/admin/pos/sales/${encodeURIComponent(id)}/restore`, { method: "POST", body: {} }).then(after(SALE_READS));
/** Llama a `POST /admin/pos/sales/:id/move`. Al terminar invalida las lecturas SALE_READS. */
export const moveSale = (id, store) => call(`/admin/pos/sales/${encodeURIComponent(id)}/move`, { method: "POST", body: { store } }).then(after(SALE_READS));
/** Llama a `POST /admin/pos/sales…)}`. Al terminar invalida las lecturas CONTEXT_READS. */
export const listDeletedSales = (store) => call(`/admin/pos/sales${qs({ deleted: 1, store })}`);
/** Motivos con los que el dueño puede eliminar una venta de tienda. */
export const DELETE_REASONS = ["duplicate", "test", "wrong_store", "entered_by_mistake", "other"];

/**
 * Llama a `POST /admin/pos/terminals…)}`. Lectura con caché (adminCache); no se pide de nuevo mientras el dato
 * sea reciente. Al terminar invalida las lecturas CONTEXT_READS.
 */
export const listTerminals = (store) => cached(`/admin/pos/terminals${qs({ store })}`, TTL.context);
/** Llama a `POST /admin/pos/terminals`. Al terminar invalida las lecturas CONTEXT_READS. */
export const createTerminal = (body) => call("/admin/pos/terminals", { method: "POST", body }).then(after(CONTEXT_READS));
/** Llama a `POST /admin/pos/terminals/:id`. Al terminar invalida las lecturas CONTEXT_READS. */
export const updateTerminal = (id, body) => call(`/admin/pos/terminals/${encodeURIComponent(id)}`, { method: "POST", body }).then(after(CONTEXT_READS));
/** Con el uso de cada uno (ventas, cajas, vendedores): lo que decide si se puede borrar o desactivar. */
export const listTerminalsWithUsage = (store) => call(`/admin/pos/terminals${qs({ store, usage: 1 })}`);
/** Llama a `DELETE /admin/pos/terminals/:id`. Al terminar invalida las lecturas CONTEXT_READS. */
export const deleteTerminal = (id) => call(`/admin/pos/terminals/${encodeURIComponent(id)}`, { method: "DELETE" }).then(after(CONTEXT_READS));

/**
 * Llama a `POST /admin/pos/settings`. Lectura con caché (adminCache); no se pide de nuevo mientras el dato sea
 * reciente. Al terminar invalida las lecturas CONTEXT_READS.
 */
export const fetchPosSettings = () => cached("/admin/pos/settings", TTL.context);
/** Llama a `POST /admin/pos/settings`. Al terminar invalida las lecturas CONTEXT_READS. */
export const savePosSettings = (body) => call("/admin/pos/settings", { method: "POST", body }).then(after(CONTEXT_READS));

/** Llama a `POST /admin/pos/insurance-claims?…`. Al terminar invalida las lecturas CASH_READS. */
export const listClaims = (filters) => call(`/admin/pos/insurance-claims${qs(filters)}`);
/** Llama a `POST /admin/pos/insurance-claims/:id`. Al terminar invalida las lecturas CASH_READS. */
export const setClaim = (id, status, paid) => call(`/admin/pos/insurance-claims/${encodeURIComponent(id)}`, { method: "POST", body: { status, paid } }).then(after(["/admin/pos/insurance-claims", ...SALE_READS]));

/** Estado de cuenta de una tienda ({ establishment_id: id | "all", from, to } en YYYY-MM-DD; sin fechas = mes en curso). */
export const fetchStatement = (params) => cached(`/admin/pos/statement${qs(params)}`, TTL.list);

/** Caja de la TIENDA (HU-32): sesiones con su libro de movimientos; `store` = id de la tienda. */
export const listCashSessions = (store, limit) => cached(`/admin/pos/cash-sessions${qs({ store, limit })}`, TTL.short);
/** Una sesión con su libro completo, las ventas enlazadas ({ [sale_id]: { number, customer_name… } }) y su auditoría. */
export const fetchCashSession = (id) => call(`/admin/pos/cash-sessions/${encodeURIComponent(id)}`);
/** { store, opening, signature (iniciales), note?, terminal_id? } abre la caja de la tienda. */
export const openCashSession = (body) => call("/admin/pos/cash-sessions", { method: "POST", body }).then(after(CASH_READS));
/** { kind, amount, category, note, terminal_id? } entrada o salida manual. */
export const addCashMovement = (id, body) => call(`/admin/pos/cash-sessions/${encodeURIComponent(id)}/movement`, { method: "POST", body }).then(after(CASH_READS));
/** { counted, signature, note?, approval_signature? } cierra con el conteo y las iniciales. */
export const closeCashSession = (id, body) => call(`/admin/pos/cash-sessions/${encodeURIComponent(id)}/close`, { method: "POST", body }).then(after(CASH_READS));
/** { approval_signature } el dueño autoriza una diferencia con sus iniciales. */
export const approveCashSession = (id, approvalSignature) => call(`/admin/pos/cash-sessions/${encodeURIComponent(id)}/approve`, { method: "POST", body: { approval_signature: approvalSignature } }).then(after(CASH_READS));
/** Documento de apertura o cierre; `print` registra la impresión en auditoría. */
export const fetchCashDocument = (id, kind, print = false) => call(`/admin/pos/cash-sessions/${encodeURIComponent(id)}/document${qs({ kind, print: print ? 1 : "" })}`);
/** Reenvía el documento al dueño y a la lista de administradores. */
export const emailCashDocument = (id, kind) => call(`/admin/pos/cash-sessions/${encodeURIComponent(id)}/email`, { method: "POST", body: { kind } });

/* Depósitos bancarios del efectivo contado (FC-6, F5). Las LECTURAS las hace useAdminQuery con `fresh` (CashDeposits.jsx);
   aquí solo las escrituras, que invalidan las lecturas de caja (CASH_READS). El servidor valida: el importe no pasa de lo contado. */
/** { session_id, amount, bank, deposited_on?, account_last4?, reference?, note? } registra un depósito de una caja CERRADA. */
export const createCashDeposit = (body) => call("/admin/pos/cash-deposits", { method: "POST", body }).then(after(CASH_READS));
/** Corrige un depósito activo (mismo cuerpo que al registrarlo). */
export const editCashDeposit = (id, body) => call(`/admin/pos/cash-deposits/${encodeURIComponent(id)}`, { method: "POST", body }).then(after(CASH_READS));
/** { reason } anula un depósito (solo dueño y superadmin): no se borra, queda «anulado» con quién y por qué. */
export const voidCashDeposit = (id, reason) => call(`/admin/pos/cash-deposits/${encodeURIComponent(id)}/void`, { method: "POST", body: { reason } }).then(after(CASH_READS));

/**
 * Llama a `POST /admin/pos/payment-methods`. Lectura con caché (adminCache); no se pide de nuevo mientras el
 * dato sea reciente. Al terminar invalida las lecturas CONTEXT_READS.
 */
export const listMethods = () => cached("/admin/pos/payment-methods", TTL.context);
/** Llama a `POST /admin/pos/payment-methods`. Al terminar invalida las lecturas CONTEXT_READS. */
export const createMethod = (body) => call("/admin/pos/payment-methods", { method: "POST", body }).then(after(CONTEXT_READS));
/** Llama a `POST /admin/pos/payment-methods/:id`. Al terminar invalida las lecturas CONTEXT_READS. */
export const updateMethod = (id, body) => call(`/admin/pos/payment-methods/${encodeURIComponent(id)}`, { method: "POST", body }).then(after(CONTEXT_READS));

/** Lectura automática de la receta (mismo lector que la web). Devuelve { prescription, validation }. */
export async function ocrPrescription(file) {
  const form = new FormData();
  form.append("file", await preparePrescriptionFile(file));
  try {
    return await adminUpload("/admin/pos/prescriptions/ocr", form);
  } catch (e) {
    throw posErr(e, "adm.err.pos.ocr_failed");
  }
}

/** Foto de la montura del cliente como data URL JPEG reducida (se guarda en el bucket privado). */
/**
 * La foto del paciente con la montura puesta (docs/WEARING-PHOTO.md): se queda
 * en la tienda. Subir/reemplazar exige el consentimiento del paciente; leerla
 * devuelve un Blob (nunca un enlace) y cada lectura queda en Auditoría.
 */
export const setWearingPhoto = (id, photo) =>
  call(`/admin/pos/sales/${encodeURIComponent(id)}/wearing-photo`, { method: "POST", body: { photo, consent: true } }).then(after(["/admin/pos/sales"]));
/**
 * Llama a `DELETE /admin/pos/sales/:id/wearing-photo`. Al ser una escritura, quien la llama debe invalidar la
 * caché de lo que cambia.
 */
export const removeWearingPhoto = (id) =>
  call(`/admin/pos/sales/${encodeURIComponent(id)}/wearing-photo`, { method: "DELETE" }).then(after(["/admin/pos/sales"]));
/**
 * Foto de una montura fuera del catálogo (montura de la tienda): se guarda con
 * las imágenes públicas del catálogo y sale en el recibo, el correo y la ficha.
 */
export const setStoreFramePhoto = (id, photo) =>
  call(`/admin/pos/sales/${encodeURIComponent(id)}/store-frame-photo`, { method: "POST", body: { photo } }).then(after(["/admin/pos/sales"]));
/**
 * Lo que la óptica pagó por la montura de la tienda fuera de catálogo (T09), escrito DESPUÉS de la venta: para las
 * ventas anteriores al campo y para corregir un error. `cost` en dólares (0 vale). Solo «Gestionar costos»; cambia la
 * ganancia de la venta, así que refresca lo que la lee.
 */
export const setStoreFrameCost = (id, cost) =>
  call(`/admin/pos/sales/${encodeURIComponent(id)}/store-frame-cost`, { method: "POST", body: { cost } }).then(after(SALE_READS));
/**
 * Descarga (como imagen) la foto «con el armazón puesto» de una venta, o null si no la hay. Dato personal: no
 * se guarda en caché.
 */
export async function fetchWearingPhoto(id) {
  try {
    return await adminFetchBlob(`/admin/pos/sales/${encodeURIComponent(id)}/wearing-photo`);
  } catch (e) {
    throw posErr(e);
  }
}

/** Lo que el servidor guarda como foto de una montura (lib/store-frame-photo.ts, own-frame). */
const PHOTO_TYPES = new Set(["image/jpeg", "image/png", "image/webp"]);

/**
 * La foto de una montura, de la cámara o de un archivo, como `data:` URL lista
 * para viajar con la venta: reducida a JPEG de 1600 px (una foto de tableta
 * pesa 4–12 MB). Si el navegador no pudo leerla (un formato raro), se avisa
 * AQUÍ en vez de mandar algo que el servidor descartaría en silencio.
 */
export async function photoDataUrl(file) {
  const prepared = await preparePrescriptionFile(file);
  if (!PHOTO_TYPES.has(String(prepared?.type || "").toLowerCase())) throw new Error("adm.err.pos.photo_format");
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result));
    r.onerror = () => reject(new Error("adm.err.pos.photo_failed"));
    r.readAsDataURL(prepared);
  });
}

/** Nombre de una forma de pago: las de serie desde el diccionario, las del dueño con su texto. */
export const methodName = (m, t, lang) => {
  if (!m) return "";
  if (!m.builtin) return (lang === "en" && m.label_en) || m.label || m.code;
  // Una forma «de serie» que el diccionario no conoce nunca enseña la clave del texto: se muestra su etiqueta o su código.
  const key = `adm.pos.method.${m.code}`;
  const s = t(key);
  return s && s !== key ? s : (lang === "en" && m.label_en) || m.label || m.code;
};

/** Clave nueva por venta: un reintento con la misma clave nunca la registra dos veces. */
export const newIdempotencyKey = () =>
  (typeof crypto !== "undefined" && crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2)}`).replace(/[^A-Za-z0-9_-]/g, "");
