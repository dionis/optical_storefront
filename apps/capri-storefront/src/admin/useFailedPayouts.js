// Dónde se usa: el aviso de pagos a afiliadas sin realizar (AffiliateFailedAlert.jsx), la pestaña Referidos (Referrals.jsx) y la insignia del menú
// (AdminDashboard.jsx). F19 (7-dic-2026). Un archivo aparte y pequeño para que el panel principal no cargue la ventana de detalle solo por leer un número.
// Lee: GET /admin/referrals/payouts?status=failed (en caché: los tres sitios comparten UNA petición)
// Escribe: nada
// Usa: adminPayouts.js, ui/useAdminQuery.js
// Lo usan: AffiliateFailedAlert.jsx, Referrals.jsx, AdminDashboard.jsx
import { useMemo } from "react";
import { useAdminQuery } from "./ui/useAdminQuery.js";
import { readFailed } from "./adminPayouts.js";

/** Los pagos fallidos: `{ n, cents, rows }`, o `null` si no se pidió, aún se lee o el servidor no tiene la ruta (nunca un cero inventado). */
export function useFailedPayouts(enabled) {
  const q = useAdminQuery("/admin/referrals/payouts", { params: { status: "failed" }, ttl: 60_000, enabled: Boolean(enabled) });
  const failed = useMemo(() => (enabled && q.data ? readFailed(q.data) : null), [enabled, q.data]);
  return { failed, q };
}
