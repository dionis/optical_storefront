// ─────────────────────────────────────────────────────────────────────────────
// pricing/frameCost.js — el interruptor «Costo de la montura» de cada tienda (T19), para pintarlo donde el dueño lo busca.
//
// Contexto contable: el interruptor por tienda `frame_cost:all` decide si el costo de la montura cuenta como costo de
// lo vendido EN ESA tienda. Apagado = la montura no es costo de la óptica ahí (la pone el cliente o la clínica); no
// cambia precios ni lo que paga el cliente, solo el costo de lo vendido y la ganancia. Antes solo se podía tocar en
// Reglas y comisiones → «Costos por venta» (una fila suelta, y con «Todas las tiendas» salía «—»). Desde F11 también
// está en la cabecera de cada tienda de Monturas y en la tarjeta «Qué cuenta como costo en cada tienda».
//
// Qué lee y qué escribe (NADA nuevo en el servidor):
//   · LEE `GET /admin/finance/rules?store=<id>` — ya trae `rules[]` con `enabled` de la tienda consultada. Una lectura por
//     tienda, TODAS EN PARALELO y por la caché de lecturas (adminCache): no frena la tabla ni se hacen en serie.
//   · ESCRIBE la misma escritura de siempre: `POST /admin/pricing/costs/toggle { kind:"rule", ref_id:"frame_cost:all",
//     store, enabled }` (financeApi.toggleRuleInStore). Mismo cuerpo, mismo orden.
//   · Es optimista (ui/useOptimisticToggle.js): el control se mueve en el mismo fotograma; si falla, vuelve y avisa con
//     «Reintentar»; al quedar quieto se vuelve a leer SOLO el estado de las tiendas tocadas, en segundo plano.
//
// Ningún cálculo cambia: este módulo solo muestra el interruptor y lo escribe.
// ── Mapa del módulo (F11 · 6-dic-2026) ──
// Lee: GET /admin/finance/rules (una vez por tienda, en paralelo, con caché)
// Escribe: POST /admin/pricing/costs/toggle (toda escritura invalida la caché por prefijo)
// Usa: adminApi.js, adminCache.js, finance/financeApi.js, ui/useOptimisticToggle.js, ui/toastRetry.jsx
// Lo usan: pricing/PriceMatrix.jsx, pricing/CostsSection.jsx, pricing/FrameCostSwitch.jsx
// Regla: sin dato todavía NO se pinta «se cuenta» ni «no se cuenta» (sería un cero falso): el control espera, atenuado.
// ─────────────────────────────────────────────────────────────────────────────
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { adminGet, queryKey } from "../adminApi.js";
import { peek } from "../adminCache.js";
import { toggleRuleInStore } from "../finance/financeApi.js";
import { useToggleQueue } from "../ui/useOptimisticToggle.js";
import { useToastRetry } from "../ui/toastRetry.jsx";
import { storesWithoutFrames } from "./matrix/model.js";
import { useLang } from "../../i18n/LanguageContext.jsx";

/** El id de la regla sintética del servidor (lib/finance-rules.ts). */
export const FRAME_COST_REF = "frame_cost:all";
const RULES_PATH = "/admin/finance/rules";
/** Frescura de la lectura: un minuto (cualquier escritura la vacía de todos modos). */
const TTL = 60_000;

/**
 * ¿La respuesta de `GET /admin/finance/rules` dice que el costo de la montura se cuenta en la tienda consultada?
 * @param {any} data
 * @returns {boolean|null} true/false, o null si la respuesta no trae la regla (no se adivina).
 */
export function frameCostCounted(data) {
  const rule = (data?.rules || []).find((r) => r.id === FRAME_COST_REF || r.kind === "frame_cost");
  return rule ? rule.enabled !== false : null;
}

const urlOf = (store) => queryKey(RULES_PATH, { store });

/**
 * El estado del costo de montura de cada tienda, con su escritura optimista.
 * @param {Array<{id: string, code?: string}>} stores Las tiendas a leer (una lectura por tienda, en paralelo).
 * @param {object} [o]
 * @param {boolean} [o.enabled=true] false = no lee nada (p. ej. sin permiso).
 * @param {() => void} [o.onIdle] Corre cuando una ráfaga de clics terminó de guardarse (aquí la pantalla revalida lo suyo).
 * @returns {{
 *   status: "loading"|"ok"|"error",
 *   counted: (id: string) => boolean|null,
 *   saving: (id: string) => boolean,
 *   set: (store: {id: string, code?: string}, next: boolean) => void,
 *   reload: () => void,
 * }}
 */
export function useFrameCost(stores, { enabled = true, onIdle } = {}) {
  const { t } = useLang();
  const failToast = useToastRetry();
  const ids = useMemo(() => (stores || []).map((s) => s.id).filter(Boolean), [stores]);
  const idsKey = ids.join("|");
  // Lo que ya hay en la caché se pinta al instante (sin parpadeo al volver a la pantalla).
  const [flags, setFlags] = useState(() => {
    const out = {};
    for (const id of ids) { const v = frameCostCounted(peek(urlOf(id))); if (v !== null) out[id] = v; }
    return out;
  });
  const [status, setStatus] = useState(() => (!enabled || !ids.length || ids.every((id) => frameCostCounted(peek(urlOf(id))) !== null) ? "ok" : "loading"));
  const idleRef = useRef(onIdle);
  idleRef.current = onIdle;
  const queueRef = useRef(null);
  const alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);

  /** Lee las tiendas (todas a la vez). Con `skipIfClicked`, una respuesta que salió antes de un clic no pisa el control. */
  const read = useCallback(async (which, { force = false, quiet = false } = {}) => {
    const started = queueRef.current ? queueRef.current.writes() : 0;
    if (!quiet) setStatus((s) => (s === "ok" ? s : "loading"));
    const results = await Promise.all(which.map((id) => adminGet(RULES_PATH, { query: { store: id }, ttl: TTL, force }).then((d) => [id, frameCostCounted(d)], () => [id, undefined])));
    if (!alive.current) return;
    if (queueRef.current && queueRef.current.writes() !== started) return; // hubo un clic mientras tanto: lo revalidará el siguiente reposo
    setFlags((f) => {
      const next = { ...f };
      for (const [id, v] of results) if (typeof v === "boolean") next[id] = v;
      return next;
    });
    setStatus(results.some(([, v]) => v === undefined) && !results.some(([, v]) => typeof v === "boolean") ? "error" : "ok");
  }, []);

  /** Tiendas tocadas desde la última relectura: solo esas se vuelven a leer. */
  const touched = useRef([]);
  const queue = useToggleQueue({
    onIdle: (info) => {
      if (info.wrote) read(touched.current.splice(0), { force: true, quiet: true });
      idleRef.current?.(info);
    },
  });
  queueRef.current = queue;

  useEffect(() => {
    if (!enabled || !ids.length) { setStatus("ok"); return undefined; }
    read(ids);
    return undefined;
  }, [idsKey, enabled]); // eslint-disable-line react-hooks/exhaustive-deps

  const counted = useCallback((id) => (typeof flags[id] === "boolean" ? flags[id] : null), [flags]);
  const saving = useCallback((id) => queue.isPending(`fc:${id}`), [queue]);
  const set = useCallback((store, next) => {
    const id = store.id;
    const base = typeof flags[id] === "boolean" ? flags[id] : !next;
    queue.run(`fc:${id}`, next, {
      base,
      apply: (v) => { if (!touched.current.includes(id)) touched.current.push(id); setFlags((f) => ({ ...f, [id]: v })); },
      send: (v) => toggleRuleInStore({ refId: FRAME_COST_REF, store: id, enabled: v }),
      revert: (v) => setFlags((f) => ({ ...f, [id]: v })),
      onFail: (e, retry) => failToast(t(e?.message || "adm.err.fin.save_failed"), retry),
    });
  }, [flags, queue, failToast, t]);

  return { status, counted, saving, set, reload: () => read(ids, { force: true }) };
}

/**
 * Tiendas donde no se vende ninguna montura (para el aviso de incoherencia de la tarjeta de Reglas y comisiones). Es la
 * ÚNICA lectura nueva de F11: la misma matriz de Monturas que ya lee la pantalla de Monturas, en segundo plano y con
 * caché (adminGet); la tarjeta no espera por ella. Si la matriz viene recortada no se juzga nada (no se acusa a ciegas).
 * @param {string[]} storeIds Tiendas a juzgar.
 * @param {boolean} enabled Solo se lee cuando la persona puede ver costos.
 * @returns {Set<string>}
 */
export function useFramesWithoutSales(storeIds, enabled) {
  const [data, setData] = useState(null);
  useEffect(() => {
    if (!enabled) return undefined;
    let on = true;
    adminGet("/admin/pricing/matrix", { query: { section: "frames" }, ttl: TTL, onFresh: (d) => { if (on) setData(d); } })
      .then((d) => { if (on) setData(d); })
      .catch(() => {});
    return () => { on = false; };
  }, [enabled]);
  const key = storeIds.join("|");
  return useMemo(() => (enabled && data && !data.truncated && Array.isArray(data.groups) ? storesWithoutFrames(data.groups, key ? key.split("|") : []) : new Set()), [enabled, data, key]);
}
