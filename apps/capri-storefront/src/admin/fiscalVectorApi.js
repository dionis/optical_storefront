// La lectura del «Vector fiscal» (GET /admin/finance/fiscal-vector, F22): un mes (`month=`) o un intervalo (`from=&to=`), de una tienda o de todas.
// Un servidor que aún no tiene la ruta contesta 404 (o algo que no es el documento): se devuelve `{ noServer: true }` para que la ventana lo explique
// sin cifras; nunca se inventa nada. Sin caché: es el libro tal como está AHORA.
// ── Mapa del módulo (F22) ──
// Usa: adminApi.js, accountingModel.js, fiscalVectorModel.js
// Lo usan: FiscalVector.jsx
import { adminFetch } from "./adminApi.js";
import { periodParams } from "./accountingModel.js";
import { isFiscalVector } from "./fiscalVectorModel.js";

/** @param {{store?:string|null, range:{from:string,to:string}}} p @returns {Promise<{fv?:object, noServer?:boolean}>} */
export async function fetchFiscalVector({ store = null, range }) {
  try {
    const fv = await adminFetch("/admin/finance/fiscal-vector", { query: { ...periodParams(range), ...(store ? { store } : {}) }, cache: false });
    return isFiscalVector(fv) ? { fv } : { noServer: true };
  } catch (e) {
    if (e && (e.status === 404 || e.status === 405) && e.reason !== "store_not_found") return { noServer: true };
    throw e;
  }
}
