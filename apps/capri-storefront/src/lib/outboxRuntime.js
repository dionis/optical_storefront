// Cableado real de la bandeja de salida (lib/outbox.js): almacenamiento del
// navegador, URLs, clave publicable de Medusa y los disparadores de reintento
// (al cargar la app, al volver `online`, cada 60 s mientras haya pendientes).
import { createOutbox } from "./outbox.js";
import { MEDUSA_URL, MEDUSA_PUBLISHABLE_KEY } from "../data/medusa.js";

// Destino A (hoja de Google «Pedidos sin conexión» + correo al negocio).
export const OFFLINE_SINK_URL =
  (import.meta.env && import.meta.env.VITE_OFFLINE_SINK_URL) ||
  "https://opticaelrancho.com/api/tienda/pedido-pendiente";

// Destino B (Medusa): la misma base de la API que usan medusaCart.js / medusaCatalog.js.
export const MEDUSA_OFFLINE_URL = `${String(MEDUSA_URL).replace(/\/$/, "")}/store/offline-requests`;

// localStorage puede lanzar (modo privado, datos bloqueados): la tienda no se rompe.
const storage = {
  getItem: (k) => { try { return localStorage.getItem(k); } catch { return null; } },
  setItem: (k, v) => { localStorage.setItem(k, v); }, // lanza → enqueue devuelve false
  removeItem: (k) => { try { localStorage.removeItem(k); } catch { /* nada */ } },
};

export const outbox = createOutbox({
  storage,
  fetchImpl: (...a) => fetch(...a),
  sinkUrl: OFFLINE_SINK_URL,
  medusaUrl: MEDUSA_OFFLINE_URL,
  medusaHeaders: MEDUSA_PUBLISHABLE_KEY ? { "x-publishable-api-key": MEDUSA_PUBLISHABLE_KEY } : {},
});

let started = false;
/** Arranca los reintentos. Seguro llamarlo varias veces; fuera del navegador no hace nada. */
export function startOutbox() {
  if (started || typeof window === "undefined") return;
  started = true;
  const run = (force) => { try { outbox.flush({ force }).catch(() => {}); } catch { /* nada */ } };
  run(false); // al cargar la app (solo las que ya les toca)
  window.addEventListener("online", () => run(true));
  setInterval(() => { try { if (outbox.pendingCount() > 0) run(false); } catch { /* nada */ } }, 60 * 1000);
}

/** Tras encolar una solicitud: primer envío inmediato. */
export function kickOutbox() {
  try { outbox.flush({ force: true }).catch(() => {}); } catch { /* nada */ }
}
