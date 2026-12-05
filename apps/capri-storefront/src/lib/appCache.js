// Caché de la app (pedido del dueño): todo lo que el cliente va haciendo —
// selecciones del asistente de lentes, datos del checkout, "¿para quién son?" —
// queda guardado en localStorage y se recupera al volver. Complementa lo que
// ya persistía por su cuenta: favoritos y carrito (CartContext), idioma,
// resultados de medición por producto (tryOnState), sesión de pedidos y mute.
// Nunca se guardan datos de pago. try/catch siempre: localStorage puede faltar.

// ── Caducidad de seguridad ──
// La receta, el nombre del paciente y la dirección son datos personales: si la
// compra se abandona en un equipo compartido no deben quedarse para siempre.
// Sólo las claves de abajo caducan (el resto —quién compra, punto de retomar—
// no contiene la receta ni la dirección). El plazo cuenta desde la ÚLTIMA
// ESCRITURA, así que mientras el cliente siga avanzando no se le pierde nada.
export const CACHE_TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7 días
const expires = (key) => key === "rl_checkout_form" || key.startsWith("rl_lens_");

// Formato de lo que caduca: { __rl: 1, ts, v }. Lo guardado ANTES de este cambio
// es el valor a pelo (sin sobre); se acepta tal cual y se le pone la marca al
// leerlo, para que la compra a medias de un cliente real no se pierda al desplegar.
const isEnvelope = (x) => x && typeof x === "object" && x.__rl === 1 && "v" in x;

export function loadCache(key, fallback = null) {
  try {
    const raw = localStorage.getItem(key);
    if (raw == null) return fallback;
    let v = JSON.parse(raw);
    if (expires(key)) {
      if (isEnvelope(v) && Number.isFinite(v.ts)) {
        if (Date.now() - v.ts > CACHE_TTL_MS) { // vencida: se borra y no existe
          try { localStorage.removeItem(key); } catch { /* nada */ }
          return fallback;
        }
        v = v.v;
      } else {
        // Entrada antigua (sin sobre) o con marca ilegible: se acepta y se estampa ahora.
        const plain = isEnvelope(v) ? v.v : v;
        if (plain != null) {
          try { localStorage.setItem(key, JSON.stringify({ __rl: 1, ts: Date.now(), v: plain })); } catch { /* nada */ }
        }
        v = plain;
      }
    }
    return v == null ? fallback : v;
  } catch { return fallback; }
}
export function saveCache(key, value) {
  try { localStorage.setItem(key, JSON.stringify(expires(key) ? { __rl: 1, ts: Date.now(), v: value } : value)); } catch { /* lleno/privado */ }
}
export function clearCache(key) {
  try { localStorage.removeItem(key); } catch { /* nada */ }
}

// Se llama SOLO cuando el pedido ya está confirmado de verdad (la orden existe):
// borra del navegador la receta, el nombre del paciente y el formulario del
// checkout. Nunca ante un pago fallido, cancelado o pendiente: ahí el cliente
// debe poder retomar. No toca carrito, idioma, favoritos, sesión de pedidos,
// referido ni el marcador de pago pendiente (oer_pending_order). Un
// almacenamiento bloqueado no debe romper la pantalla de confirmación.
export function clearPurchaseData() {
  for (const k of ["rl_checkout_form", "rl_checkout_notify", "rl_whofor", "rl_whofor_name", "rl_resume"]) {
    clearCache(k);
  }
  try {
    const lens = [];
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (k && k.startsWith("rl_lens_")) lens.push(k); // primero se reúnen: borrar mientras se recorre salta índices
    }
    lens.forEach(clearCache);
  } catch { /* nada */ }
}
