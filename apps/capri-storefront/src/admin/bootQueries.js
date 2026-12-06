// Dónde se usa: adminBoot.js (arranque del panel), ExecutiveHub.jsx y StoreOrders.jsx.
// Las lecturas que hace el Ejecutivo y la lista de pedidos, descritas en UN solo
// sitio: la pantalla y el arranque piden EXACTAMENTE la misma URL (misma clave de
// caché), así lo que el arranque pide por adelantado es lo que la pantalla luego
// encuentra ya hecho (o en vuelo). Sin imports pesados: se carga en el primer trozo.
// ── Mapa del módulo (FD · 6-dic-2026) ──
// Usa: periodStore.js
// Lo usan: ExecutiveHub.jsx, StoreOrders.jsx, adminBoot.js
import { ymd } from "./periodStore.js";

/** Tamaño de página de la lista de ventas (el de useStoreSales). */
export const PAGE_LIMIT = 200;
/** Mueve un día YYYY-MM-DD n días (negativo = atrás). */
export const shiftDay = (day, n) => { const d = new Date(`${day}T12:00:00`); d.setDate(d.getDate() + n); return ymd(d); };

/** TTL de lo que cambia con el trabajo (ventas, pedidos, caja, insights) y de lo de referencia. */
export const WORK_TTL = 30_000;
/** Tiempo (ms) que se reutilizan los datos de referencia (tiendas, métodos de pago) antes de pedirlos de nuevo. */
export const REFERENCE_TTL = 300_000;

/** Lo que pide el Ejecutivo para un rango y una tienda: insights y, si no es la web, caja. */
export function execQueries({ from, to, storeId, isAll, isWeb }) {
  const q = { from, to, by: "seller" };
  if (!isAll) q.stores = storeId;
  const out = [{ path: "/admin/sales-analytics/insights", query: q, ttl: WORK_TTL }];
  if (!isWeb) {
    const cq = { from, to };
    if (!isAll) cq.establishment_id = storeId;
    out.push({ path: "/admin/pos/cash-report", query: cq, ttl: WORK_TTL });
  }
  return out;
}

/** Lo que pide la lista de pedidos (y el Ejecutivo, que la monta) para un rango y una tienda. */
export function storeOrdersQueries({ from, to, storeId }) {
  // Mismo `limit` que useStoreSales: si no coincidiera, lo que se precarga
  // quedaría en otra clave de caché y la lista lo pediría otra vez.
  // `voided: 1`: la lista pinta también las anuladas (QA roles 5-nov-2026).
  const q = { from, to, page: 0, limit: PAGE_LIMIT, voided: 1 };
  if (storeId && storeId !== "all") q.stores = storeId;
  const b = { from: shiftDay(from, -1), to: shiftDay(to, 1), view: "stages", limit: 300 };
  if (storeId && storeId !== "all") b.store = storeId;
  return [
    { path: "/admin/sales-analytics/sales", query: q, ttl: WORK_TTL },
    { path: "/admin/order-board", query: b, ttl: WORK_TTL },
  ];
}

/** La tira de pendientes (BacklogStrip y WelcomeBriefing comparten la lectura). */
export const startMapQuery = (storeId) => ({ path: "/admin/pos/start-map", query: { store: !storeId || storeId === "all" ? "" : storeId }, ttl: WORK_TTL });

/** Datos de referencia que el Ejecutivo (y el armazón) leen al arrancar el dueño. */
export const OWNER_REFERENCE_READS = [
  { path: "/admin/establishments", ttl: REFERENCE_TTL },
  { path: "/admin/sellers", ttl: REFERENCE_TTL },
  { path: "/admin/tenant/setup", ttl: REFERENCE_TTL },
  { path: "/admin/ai-usage/status", ttl: REFERENCE_TTL },
  { path: "/admin/pos/context", ttl: REFERENCE_TTL },
];

/** Todo lo que el Ejecutivo de dueño/superadmin lee en frío, dado el período guardado y la tienda activa. */
export function execBootReads({ period, from, to, prevRange, storeId }) {
  const isAll = !storeId || storeId === "all";
  const isWeb = storeId === "web";
  const reads = [...OWNER_REFERENCE_READS, startMapQuery(storeId)];
  reads.push(...execQueries({ from, to, storeId, isAll, isWeb }));
  if (prevRange) reads.push(...execQueries({ from: prevRange.from, to: prevRange.to, storeId, isAll, isWeb }));
  reads.push(...storeOrdersQueries({ from, to, storeId: isAll ? "all" : storeId }));
  return reads;
}
