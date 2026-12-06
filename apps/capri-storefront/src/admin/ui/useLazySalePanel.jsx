// ─────────────────────────────────────────────────────────────────────────────
// ui/useLazySalePanel.jsx — `useSalePanel` sin pagar la ficha de venta al arrancar.
//
// Para qué sirve: AdminDashboard.jsx (el armazón, que carga SIEMPRE) importaba
// `useSalePanel` de SaleDetailPanel.jsx de forma estática, y con él arrastraba al
// arranque del panel la ficha completa (≈250 KB de JS + ≈110 KB de CSS, medidos en
// F2): receta, cobros, documentos, fotos… que solo se necesitan cuando alguien
// toca una venta. Este hook tiene EXACTAMENTE la misma API que `useSalePanel`
// (`{ open, close, panel, saleId, orderId }`) pero monta la ficha con `lazy()` la
// primera vez que se abre. Hasta entonces no se baja nada.
// Cuándo usarlo: en el armazón y en cualquier pantalla que SIEMPRE carga al
// arrancar. Las pantallas que viven en su propio trozo perezoso (PosSales,
// StoreOrders, PosCash…) pueden seguir con `useSalePanel` directo: su trozo ya es
// diferido.
// Ejemplo
//   const sp = useLazySalePanel({ me, onChanged: reload });
//   <tr onClick={() => sp.open(sale.id, { economics: row })}>…</tr>
//   {sp.panel}
// ─────────────────────────────────────────────────────────────────────────────
// ── Mapa del módulo (FD · 6-dic-2026) ──
// Usa: SaleDetailPanel.jsx
// Lo usan: AdminDashboard.jsx, OrdersTab.jsx
import { Suspense, lazy, useCallback, useState } from "react";

const SaleDetailPanel = lazy(() => import("../SaleDetailPanel.jsx"));

/**
 * Misma firma y mismo resultado que `useSalePanel` de SaleDetailPanel.jsx.
 * @param {{ me?: object, ctx?: object|null, onChanged?: () => void }} [o]
 * @returns {{ open: (ref: string|{saleId?: string, orderId?: string}, extra?: object) => void, close: () => void, panel: JSX.Element|null, saleId: string|null, orderId: string|null }}
 */
export function useLazySalePanel({ me, ctx = null, onChanged } = {}) {
  const [cur, setCur] = useState({ id: null, orderId: null, extra: {} });
  // La ficha se monta (y se baja) la primera vez que alguien abre una venta.
  const [wanted, setWanted] = useState(false);
  const open = useCallback((ref, extra = {}) => {
    const saleId = typeof ref === "string" ? ref : ref?.saleId || null;
    const orderId = (typeof ref === "object" && ref?.orderId) || extra?.orderId || null;
    if (saleId || orderId) { setWanted(true); setCur({ id: saleId, orderId, extra: extra || {} }); }
  }, []);
  const close = useCallback(() => setCur((c) => (c.id || c.orderId ? { ...c, id: null, orderId: null } : c)), []);
  const isOpen = Boolean(cur.id || cur.orderId);
  const panel = wanted ? (
    <Suspense fallback={null}>
      <SaleDetailPanel saleId={cur.id} orderId={cur.orderId} open={isOpen} onClose={close} onChanged={onChanged} me={me} ctx={ctx} economics={cur.extra.economics || null} />
    </Suspense>
  ) : null;
  return { open, close, panel, saleId: cur.id, orderId: cur.orderId };
}
