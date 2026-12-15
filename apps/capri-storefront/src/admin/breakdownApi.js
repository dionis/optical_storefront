// La lectura del desglose contable (GET /admin/store-costs/breakdown) con tienda y período (F21 · Parte P).
// Un mes → `month=`; un intervalo → `from=&to=` (servidor con S2). Un servidor que NO conoce períodos contesta sin `period` y con el mes que
// toca (ignora from/to): entonces se pide de nuevo `month=<último mes>` y se avisa con `periodIgnored` para que la pantalla lo diga.
// ── Mapa del módulo (F21) ──
// Usa: adminApi.js, accountingModel.js
// Lo usan: PnlBreakdown.jsx
import { adminFetch } from "./adminApi.js";
import { periodParams, supportsPeriod } from "./accountingModel.js";

/** @param {{store?:string|null, range:{from:string,to:string}}} p @returns {Promise<object>} */
export async function fetchBreakdown({ store = null, range }) {
  const q = (extra) => ({ ...extra, ...(store ? { store } : {}) });
  const first = await adminFetch("/admin/store-costs/breakdown", { query: q(periodParams(range)), cache: false });
  if (range.from === range.to || supportsPeriod(first)) return first;
  const again = await adminFetch("/admin/store-costs/breakdown", { query: q({ month: range.to }), cache: false });
  return { ...again, periodIgnored: true };
}
