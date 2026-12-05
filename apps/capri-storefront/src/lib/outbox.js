// Bandeja de salida de las SOLICITUDES de pedido hechas sin conexión (T14).
//
// Lógica pura: no importa nada de la tienda (ni React ni Medusa), todo lo que
// toca el mundo entra por `createOutbox(deps)` — así se prueba con node
// (src/lib/outbox.test.mjs) simulando fetch, almacenamiento y reloj.
// El cableado real (URLs, clave publicable, temporizadores) vive en
// lib/outboxRuntime.js.
//
// Contrato: /home/claude/store/CONTRATO-T14-pedido-sin-conexion.md
//   · Destino A (hoja de Google + correo al negocio): carga SIN variant_id,
//     SIN lens_selection, SIN nada de receta.
//   · Destino B (Medusa, POST /store/offline-requests): carga completa.
//   · Ambos son idempotentes por `id`; 200/201/409 = hecho (`done`).
//   · 400, 413 y 422 = rechazo DEFINITIVO de ESE destino (`rejected`): la carga
//     no va a ser aceptada nunca ahí, no se reintenta más en ese destino.
//   · Cualquier otra cosa (404 si el servidor aún no tiene la ruta, 429, 5xx,
//     red, tiempo agotado) = sigue pendiente y se reintenta con espera creciente.
//   · La entrada se borra cuando cada destino está `done` o `rejected` y al
//     menos uno `done`. Si los DOS quedan `rejected` se conserva hasta caducar
//     (7 días) para que la confirmación pueda decir «no pudimos enviarla».
//
// Sin dinero aquí: `shown_price` es solo lo que el cliente VIO; nunca se cobra.

export const OUTBOX_KEY = "rl_outbox_v1";
export const MAX_AGE_MS = 7 * 24 * 3600 * 1000; // caducidad: 7 días
// Espera tras el intento n (1, 2, 5, 15 min, luego 60).
export const BACKOFF_MS = [1, 2, 5, 15, 60].map((m) => m * 60 * 1000);
export const REQUEST_TIMEOUT_MS = 20000;
const OK_STATUS = new Set([200, 201, 409]);
export const REJECT_STATUS = new Set([400, 413, 422]);

/** uuid v4: crypto.randomUUID si existe, respaldo con getRandomValues / Math.random. */
export function newId() {
  try {
    const c = globalThis.crypto;
    if (c && typeof c.randomUUID === "function") return c.randomUUID();
    const b = new Uint8Array(16);
    if (c && typeof c.getRandomValues === "function") c.getRandomValues(b);
    else for (let i = 0; i < 16; i++) b[i] = Math.floor(Math.random() * 256);
    b[6] = (b[6] & 0x0f) | 0x40;
    b[8] = (b[8] & 0x3f) | 0x80;
    const h = Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("");
    return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
  } catch {
    return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, (ch) => {
      const r = (Math.random() * 16) | 0;
      return (ch === "x" ? r : (r & 0x3) | 0x8).toString(16);
    });
  }
}

const SHEET_ITEM_FIELDS = ["kind", "slug", "title", "sku", "color", "qty", "shown_price", "lens_summary"];

/**
 * Carga para el destino A: lista blanca de campos. Nada de variant_id,
 * lens_selection ni valores de receta — aunque alguien los añada al artículo.
 */
export function sanitizeForSheet(payload) {
  const out = {};
  for (const k of ["v", "id", "created_at", "locale", "consent", "shown_total", "note", "website"]) out[k] = payload[k];
  const c = payload.contact || {};
  out.contact = { name: c.name, phone: c.phone, email: c.email || "" };
  out.items = (payload.items || []).map((it) => {
    const o = {};
    for (const k of SHEET_ITEM_FIELDS) o[k] = it[k];
    return o;
  });
  return out;
}

/** Carga para el destino B (Medusa): completa, tal cual. */
export const forMedusa = (payload) => payload;

/** Quita de los artículos todo lo que sea receta (lens_selection). */
function stripRx(payload) {
  return { ...payload, items: (payload.items || []).map((it) => { const { lens_selection, ...rest } = it; return rest; }) };
}

/**
 * @param {object} deps
 * @param {{getItem:Function,setItem:Function,removeItem:Function}} deps.storage
 * @param {Function} deps.fetchImpl   fetch compatible
 * @param {Function} [deps.now]       () => ms
 * @param {string} deps.sinkUrl       destino A
 * @param {string} deps.medusaUrl     destino B (URL completa de la ruta)
 * @param {Record<string,string>} [deps.medusaHeaders]  p. ej. x-publishable-api-key
 * @param {number} [deps.timeoutMs]
 */
export function createOutbox(deps) {
  const { storage, fetchImpl, sinkUrl, medusaUrl } = deps;
  const now = deps.now || (() => Date.now());
  const medusaHeaders = deps.medusaHeaders || {};
  const timeoutMs = deps.timeoutMs || REQUEST_TIMEOUT_MS;
  // Candado en memoria: nunca dos envíos simultáneos de la misma entrada.
  const locks = new Set();

  function load() {
    try {
      const raw = storage.getItem(OUTBOX_KEY);
      if (!raw) return [];
      const v = JSON.parse(raw);
      return Array.isArray(v) ? v.filter((e) => e && e.payload && e.payload.id) : [];
    } catch { return []; }
  }
  function save(list) {
    try {
      if (!list.length) storage.removeItem(OUTBOX_KEY);
      else storage.setItem(OUTBOX_KEY, JSON.stringify(list));
      return true;
    } catch { return false; }
  }
  // Lectura-modificación-escritura de UNA entrada, sobre lo que haya ahora en
  // el almacenamiento (otro envío o pestaña pudo cambiar la lista mientras
  // esperábamos la red).
  function patch(id, fn) {
    const list = load();
    const i = list.findIndex((e) => e.payload.id === id);
    if (i < 0) return;
    const next = fn(list[i]);
    if (next === null) list.splice(i, 1); else list[i] = next;
    save(list);
  }

  /** Guarda una solicitud nueva. Idempotente por id. Devuelve false si el almacenamiento falla. */
  function enqueue(payload) {
    const list = load();
    if (list.some((e) => e.payload.id === payload.id)) return true;
    list.push({ payload, sheet: "pending", medusa: "pending", tries: 0, next_at: 0, created_at: now() });
    return save(list);
  }

  // Entradas que aún tienen algún destino por reintentar (las rechazadas por
  // los dos destinos solo esperan a caducar y no cuentan).
  const hasWork = (e) => !(settled(e.sheet) && settled(e.medusa));
  function pendingCount() {
    return load().filter(hasWork).length;
  }

  async function post(url, body, headers) {
    const ctl = typeof AbortController !== "undefined" ? new AbortController() : null;
    const timer = ctl ? setTimeout(() => ctl.abort(), timeoutMs) : null;
    try {
      const res = await fetchImpl(url, {
        method: "POST",
        headers: { "Content-Type": "application/json", Accept: "application/json", ...(headers || {}) },
        body: JSON.stringify(body),
        credentials: "omit",
        signal: ctl ? ctl.signal : undefined,
      });
      if (OK_STATUS.has(res.status)) return "done";
      if (REJECT_STATUS.has(res.status)) return "rejected";
      return "pending"; // 404, 429, 5xx…: se reintenta
    } catch {
      return "pending"; // red caída, tiempo agotado, CORS…: sigue pendiente
    } finally {
      if (timer) clearTimeout(timer);
    }
  }
  const settled = (st) => st === "done" || st === "rejected";

  /** Un intento sobre una entrada. Nunca lanza. */
  async function attempt(entry) {
    const id = entry.payload.id;
    if (locks.has(id)) return "locked";
    locks.add(id);
    try {
      let sheet = entry.sheet;
      let medusa = entry.medusa;
      // Un destino ya resuelto (done / rejected) no se vuelve a llamar.
      if (!settled(sheet)) sheet = await post(sinkUrl, sanitizeForSheet(entry.payload), null);
      if (!settled(medusa)) medusa = await post(medusaUrl, forMedusa(entry.payload), medusaHeaders);
      patch(id, (cur) => {
        // Todo resuelto y al menos uno entregado: se borra. Los dos rechazados
        // se conservan (sin receta) hasta caducar, para poder avisar al cliente.
        if (settled(sheet) && settled(medusa) && (sheet === "done" || medusa === "done")) return null;
        const tries = (cur.tries || 0) + 1;
        let payload = cur.payload;
        // Regla de la receta (T07): una vez Medusa la tiene —o la rechazó para
        // siempre— ya no se guarda aquí.
        if (settled(medusa)) payload = stripRx(payload);
        return { ...cur, payload, sheet, medusa, tries, next_at: now() + BACKOFF_MS[Math.min(tries - 1, BACKOFF_MS.length - 1)] };
      });
      if (settled(sheet) && settled(medusa)) return sheet === "done" || medusa === "done" ? "done" : "rejected";
      return "pending";
    } finally {
      locks.delete(id);
    }
  }

  /**
   * Un barrido: borra las caducadas (7 días) y reintenta las que ya toca.
   * `force` ignora la espera (p. ej. al volver `online` o justo al encolar).
   */
  async function flush({ force = false } = {}) {
    const t = now();
    const list = load();
    const keep = list.filter((e) => t - (e.created_at || 0) < MAX_AGE_MS);
    if (keep.length !== list.length) save(keep);
    const due = keep.filter((e) => hasWork(e) && (force || (e.next_at || 0) <= t));
    const results = [];
    // En serie: una solicitud a la vez, sin saturar una red que acaba de volver.
    for (const e of due) results.push(await attempt(e));
    return { attempted: due.length, results, remaining: load().length };
  }

  /**
   * "sent" (destino A entregado o entrada ya borrada) | "failed" (los dos
   * destinos la rechazaron) | "pending".
   */
  function statusOf(id) {
    const e = load().find((x) => x.payload.id === id);
    if (!e || e.sheet === "done") return "sent";
    if (e.sheet === "rejected" && e.medusa === "rejected") return "failed";
    return "pending";
  }

  return { enqueue, flush, pendingCount, load, statusOf, _locks: locks };
}
