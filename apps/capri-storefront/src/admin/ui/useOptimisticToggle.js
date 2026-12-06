// ─────────────────────────────────────────────────────────────────────────────
// ui/useOptimisticToggle.js — interruptores que cambian en el MISMO fotograma del clic.
//
// Por qué existe (dueño, 6-dic-2026): «CUANDO SE DA CLIC EN UN SWITCH HAY UN RETARDO MUY GRANDE EN QUE COJA EL
// CAMBIO». Antes un interruptor esperaba al POST y a la relectura del servidor (≈ 1,8 s) antes de moverse. Ahora el
// control se mueve al instante y la escritura va por detrás; la pantalla no se bloquea ni se recarga.
//
// Qué garantiza (spec F11 · parte 0.A):
//   · CAMBIO INMEDIATO: `apply(next)` corre de forma síncrona dentro del clic (un solo setState → un solo fotograma).
//   · «GUARDANDO» SUTIL: `pending` dice qué claves tienen una escritura en camino; el control se atenúa un poco
//     (`aria-busy`), sin bloquear el resto de la pantalla ni ponerse `disabled` (un clic rápido siempre entra).
//   · ERROR: el control vuelve a la última posición que el servidor aceptó (`revert`) y `onFail(error, retry)`
//     recibe un `retry` para volver a intentarlo (el aviso con «Reintentar» lo pinta `toastRetry`).
//   · CLICS RÁPIDOS: por cada clave hay UNA sola escritura en vuelo; los clics que llegan mientras tanto solo
//     recuerdan el último estado deseado, que se envía cuando termina la anterior. Nunca hay dos POST a la vez ni
//     carreras: la pantalla siempre acaba igual que el servidor. Si el último estado deseado ya es el del
//     servidor (clic, clic de vuelta), no se envía nada.
//   · RELECTURA UNA SOLA VEZ: `onIdle` corre cuando NO queda ninguna escritura en vuelo en toda la cola (no por
//     cada interruptor). Ahí es donde la pantalla revalida en segundo plano lo que depende del dato.
//
// Lo que NO cambia: el cuerpo y el orden de cada escritura. `send(next)` hace exactamente la misma llamada que
// hacía el control antes; este módulo solo decide CUÁNDO se mueve el control y CUÁNDO se relee.
//
// Dos formas de usarlo:
//   1) `useToggleQueue()` — varias claves (una matriz con cientos de interruptores): `queue.run(key, next, {...})`.
//   2) `useOptimisticToggle({ value, save })` — UN control cuya verdad llega por props: `{ checked, saving, set }`.
//
// La lógica vive en `createToggleQueue` (sin React) para poder probarla con `node --test`
// (useOptimisticToggle.test.mjs); los hooks son envolturas finas.
// ── Mapa del módulo (F11 · 6-dic-2026) ──
// Lee: nada. Escribe: lo que le pase quien lo usa en `send` (este archivo no llama a la API).
// Usa: react
// Lo usan: ui/index.js, ui/toastRetry.jsx, pricing/PriceMatrix.jsx, pricing/CostsSection.jsx, pricing/RulesView.jsx,
//          pricing/FrameCostSwitch.jsx, PosConfig.jsx, Promotions.jsx, Team.jsx, Costs.jsx, AlertRules.jsx
// ─────────────────────────────────────────────────────────────────────────────
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

/**
 * @typedef {object} ToggleHandlers
 * @property {boolean} base  Valor que el SERVIDOR tiene ahora (lo que el control mostraba antes del clic). Solo cuenta
 *                           al abrir la clave; mientras haya escritura en vuelo manda lo que el servidor aceptó.
 * @property {(next: boolean) => void} apply   Mueve el control YA (síncrono; típicamente un `setState`).
 * @property {(next: boolean) => Promise<any>} send   La escritura de siempre. Rechaza si el servidor falla.
 * @property {(back: boolean) => void} [revert]   Devuelve el control a `back` (la última posición aceptada).
 * @property {(error: any, retry: () => void) => void} [onFail]   Tras revertir; `retry()` repite el último intento.
 * @property {(confirmed: boolean) => void} [onSaved]   Cuando la clave queda quieta y algo se escribió.
 */

/**
 * Cola de interruptores optimistas, una «carril» por clave. Sin React.
 * @param {{ onPending?: (keys: Set<string>) => void, onIdle?: (info: { wrote: boolean, failed: boolean }) => void }} [o]
 *   `onPending(keys)`: cambia el conjunto de claves con escritura en camino. `onIdle`: no queda ninguna.
 */
export function createToggleQueue({ onPending, onIdle } = {}) {
  /** @type {Map<string, {confirmed: boolean, desired: boolean, sending: boolean, wrote: boolean, h: ToggleHandlers}>} */
  const lanes = new Map();
  let writes = 0; // cuántos clics ha habido: una relectura que SALIÓ antes de un clic no debe pisar el control
  let burstWrote = false;
  let burstFailed = false;
  const emit = () => { try { onPending?.(new Set(lanes.keys())); } catch { /* un oyente roto no para la cola */ } };

  async function pump(key) {
    const lane = lanes.get(key);
    if (!lane) return;
    lane.sending = true;
    for (;;) {
      const value = lane.desired;
      if (value === lane.confirmed) break; // se volvió a la posición del servidor: nada que enviar
      try {
        await lane.h.send(value);
      } catch (error) {
        const back = lane.confirmed;
        const { h } = lane;
        lanes.delete(key);
        burstFailed = true;
        emit();
        try { h.revert?.(back); } catch { /* noop */ }
        try { h.onFail?.(error, () => run(key, value, { ...h, base: back })); } catch { /* noop */ }
        finish();
        return;
      }
      lane.confirmed = value;
      lane.wrote = true;
      burstWrote = true;
    }
    const { h, confirmed, wrote } = lane;
    lanes.delete(key);
    emit();
    if (wrote) { try { h.onSaved?.(confirmed); } catch { /* noop */ } }
    finish();
  }

  function finish() {
    if (lanes.size) return;
    const info = { wrote: burstWrote, failed: burstFailed };
    burstWrote = false;
    burstFailed = false;
    if (info.wrote || info.failed) { try { onIdle?.(info); } catch { /* noop */ } }
  }

  /**
   * Cambia la clave a `next` AHORA y la guarda por detrás.
   * @param {string} key
   * @param {boolean} next
   * @param {ToggleHandlers} h
   */
  function run(key, next, h) {
    writes += 1;
    let lane = lanes.get(key);
    if (!lane) {
      lane = { confirmed: Boolean(h.base), desired: Boolean(next), sending: false, wrote: false, h };
      lanes.set(key, lane);
      emit();
    }
    lane.desired = Boolean(next);
    lane.h = h; // los manejadores del último clic (ven el estado más nuevo)
    h.apply(Boolean(next)); // ← el control se mueve aquí, en el mismo fotograma del clic
    if (!lane.sending) pump(key);
  }

  return {
    run,
    /** ¿Esta clave tiene una escritura en camino? */
    isPending: (key) => lanes.has(key),
    /** ¿Hay alguna? */
    busy: () => lanes.size > 0,
    /** Contador de clics: sube con cada `run`. Sirve para descartar una relectura que empezó antes de un clic. */
    writes: () => writes,
  };
}

/**
 * Hook de cola: devuelve `{ run, isPending, busy, writes }` estables; `isPending` se repinta al cambiar.
 * @param {{ onIdle?: (info: { wrote: boolean, failed: boolean }) => void }} [o]  `onIdle` va siempre por la última versión.
 */
export function useToggleQueue({ onIdle } = {}) {
  const [pending, setPending] = useState(() => new Set());
  const idle = useRef(onIdle);
  idle.current = onIdle;
  const alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  const q = useRef(null);
  if (!q.current) {
    q.current = createToggleQueue({
      onPending: (keys) => { if (alive.current) setPending(keys); },
      onIdle: (info) => { if (alive.current) idle.current?.(info); },
    });
  }
  const core = q.current;
  const isPending = useCallback((key) => pending.has(key), [pending]);
  return useMemo(() => ({ run: core.run, isPending, busy: core.busy, writes: core.writes, pending }), [core, isPending, pending]);
}

/**
 * Un control cuya verdad llega por props (`value`). Se mueve al clic, guarda por detrás y, si falla, vuelve atrás.
 * Mientras hay escritura en camino ignora los cambios de `value` (una relectura anterior podría traer el valor viejo);
 * al quedar quieto adopta el siguiente `value` que llegue.
 *
 *   const sw = useOptimisticToggle({ value: row.active, save: (v) => saveActive(row.id, v), onFail: toastRetry(...) });
 *   <Toggle on={sw.checked} saving={sw.saving} onChange={sw.set} label="…" />
 *
 * @param {{ value: boolean, save: (next: boolean) => Promise<any>, onSaved?: (v: boolean) => void,
 *           onFail?: (error: any, retry: () => void) => void, onIdle?: (info: object) => void }} o
 * @returns {{ checked: boolean, saving: boolean, set: (next?: boolean) => void }}
 */
export function useOptimisticToggle({ value, save, onSaved, onFail, onIdle }) {
  const [shown, setShown] = useState(Boolean(value));
  const shownRef = useRef(shown);
  shownRef.current = shown;
  const queue = useToggleQueue({ onIdle });
  const busyRef = useRef(false);
  busyRef.current = queue.pending.size > 0;
  // La verdad cambió por fuera (relectura, otra persona): se adopta si no hay nada en camino.
  useEffect(() => { if (!busyRef.current) setShown(Boolean(value)); }, [value]);
  const handlers = useRef({ save, onSaved, onFail });
  handlers.current = { save, onSaved, onFail };
  const run = queue.run;
  const set = useCallback((next) => {
    const to = typeof next === "boolean" ? next : !shownRef.current;
    run("t", to, {
      base: shownRef.current,
      apply: (v) => { shownRef.current = v; setShown(v); },
      send: (v) => handlers.current.save(v),
      revert: (v) => { shownRef.current = v; setShown(v); },
      onSaved: (v) => handlers.current.onSaved?.(v),
      onFail: (e, retry) => handlers.current.onFail?.(e, retry),
    });
  }, [run]);
  return { checked: shown, saving: queue.pending.size > 0, set };
}
