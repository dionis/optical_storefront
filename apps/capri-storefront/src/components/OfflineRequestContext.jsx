// Tienda sin conexión (T14): la SOLICITUD de pedido.
//
// CartContext prohíbe a propósito un carrito local silencioso (ese «respaldo»
// produjo el bug del carrito vacío en el checkout). Esto NO es un carrito: es una
// lista EXPLÍCITA que el cliente ve con su propio nombre («Tu solicitud»), sin
// precio inventado y sin cobro, que solo aparece cuando Medusa no responde
// (catálogo `offline`) o cuando añadir al carrito falla por red/5xx. El flujo
// normal con servidor no pasa por aquí.
//
// Contrato de la carga: /home/claude/store/CONTRATO-T14-pedido-sin-conexion.md
import { createContext, useContext, useState, useCallback, useMemo, useEffect, useRef } from "react";
import { useCatalog } from "../data/catalogStore.js";
import { useLang } from "../i18n/LanguageContext.jsx";
import { outbox, startOutbox, kickOutbox } from "../lib/outboxRuntime.js";
import { newId } from "../lib/outbox.js";
import { hasMoney, listPrice } from "../lib/money.js";

const KEY = "rl_offreq_v1";
export const MAX_ITEMS = 20;
export const MAX_QTY = 10;

const Ctx = createContext(null);

function load() {
  try {
    const v = JSON.parse(sessionStorage.getItem(KEY));
    return Array.isArray(v) ? v.filter((x) => x && x.rid && x.slug).slice(0, MAX_ITEMS) : [];
  } catch { return []; }
}
function persist(items) {
  try {
    if (!items.length) sessionStorage.removeItem(KEY); else sessionStorage.setItem(KEY, JSON.stringify(items));
  } catch { /* almacenamiento bloqueado: la lista sigue en memoria */ }
}

/**
 * ¿El fallo de un «añadir al carrito» es de red / servidor (5xx)? Entonces se
 * pasa a solicitud. Un 4xx de negocio (variante agotada, cantidad inválida…) NO:
 * ese error se le enseña al cliente como siempre.
 */
export function isNetworkOrServerError(e) {
  if (!e) return false;
  if (e.message === "no-variant") return false;
  const st = Number(e.status ?? e.response?.status);
  if (Number.isFinite(st) && st > 0) return st >= 500;
  if (e.name === "AbortError" || e.name === "TypeError") return true; // fetch sin red
  return /failed to fetch|network|load failed|timeout|timed out|abort|offline|ECONN|ENOTFOUND/i.test(String(e.message || ""));
}

/** Total de la solicitud: solo si TODOS los artículos tienen precio; si no, null. */
export function requestTotal(items) {
  if (!items.length) return null;
  let sum = 0;
  for (const it of items) {
    if (!(hasMoney(it.shown_price) && Number(it.shown_price) > 0)) return null;
    sum += Number(it.shown_price) * (it.qty || 1);
  }
  return Math.round(sum * 100) / 100;
}

export function OfflineRequestProvider({ children }) {
  const { offline } = useCatalog();
  const { lang } = useLang();
  const [items, setItems] = useState(load);
  const [confirmation, setConfirmation] = useState(null); // { id }
  const itemsRef = useRef(items);
  itemsRef.current = items;

  useEffect(() => { persist(items); }, [items]);
  // Reintentos de la bandeja: al cargar la app, al volver `online`, cada 60 s.
  useEffect(() => { startOutbox(); }, []);

  /** Añade un artículo. Devuelve "ok" | "full". Lo igual (sin lentes) suma cantidad. */
  const add = useCallback((item) => {
    const cur = itemsRef.current;
    const row = {
      rid: newId(),
      kind: item.kind || "frame",
      slug: String(item.slug || ""),
      title: String(item.title || item.slug || ""),
      sku: String(item.sku || ""),
      color: String(item.color || ""),
      qty: Math.min(MAX_QTY, Math.max(1, parseInt(item.qty, 10) || 1)),
      shown_price: listPrice(item.shown_price),
      lens_summary: String(item.lens_summary || ""),
      variant_id: item.variant_id || null,
      lens_selection: item.lens_selection || null,
      image: item.image || "",
    };
    const same = row.kind !== "configured" && cur.findIndex((x) => x.kind === row.kind && x.slug === row.slug && x.color === row.color && !x.lens_selection);
    if (same !== false && same >= 0) {
      const next = cur.map((x, i) => (i === same ? { ...x, qty: Math.min(MAX_QTY, x.qty + row.qty) } : x));
      itemsRef.current = next; setItems(next);
      return "ok";
    }
    if (cur.length >= MAX_ITEMS) return "full";
    const next = [...cur, row];
    itemsRef.current = next; setItems(next);
    return "ok";
  }, []);

  const remove = useCallback((rid) => {
    const next = itemsRef.current.filter((x) => x.rid !== rid);
    itemsRef.current = next; setItems(next);
  }, []);
  const clear = useCallback(() => { itemsRef.current = []; setItems([]); }, []);

  /**
   * Compra o solicitud. En modo sin conexión añade DIRECTO a la solicitud; con
   * servidor ejecuta `run` (el añadir-al-carrito de siempre) y solo si falla por
   * red/5xx cae a la solicitud. Un 4xx se relanza intacto.
   * Devuelve "cart" | "request" | "full".
   */
  const buyOrRequest = useCallback(async (item, run) => {
    const toRequest = () => (add(item) === "full" ? "full" : "request");
    if (offline) return toRequest();
    try { await run(); return "cart"; }
    catch (e) { if (isNetworkOrServerError(e)) return toRequest(); throw e; }
  }, [offline, add]);

  /**
   * Envía la solicitud: arma la carga del contrato, la guarda en la bandeja y
   * lanza el envío. `form` ya viene validado por el formulario.
   * Devuelve { ok:true, id } | { ok:false, reason:"empty"|"save" }.
   */
  const submit = useCallback((form) => {
    const cur = itemsRef.current;
    if (!cur.length) return { ok: false, reason: "empty" };
    // Campo trampa lleno = bot: se responde «ok» y se descarta sin enviar nada.
    if (form.website) { clear(); setConfirmation({ id: newId(), discarded: true }); return { ok: true, id: null }; }
    const payload = {
      v: 1,
      id: newId(),
      created_at: new Date().toISOString(),
      locale: lang === "en" ? "en" : "es",
      contact: { name: form.name.trim(), phone: form.phone.trim(), email: (form.email || "").trim() },
      consent: true,
      items: cur.map((x) => ({
        kind: x.kind, slug: x.slug, title: x.title, sku: x.sku, color: x.color, qty: x.qty,
        shown_price: x.shown_price, lens_summary: x.lens_summary,
        variant_id: x.variant_id, lens_selection: x.lens_selection,
      })),
      shown_total: requestTotal(cur),
      note: (form.note || "").trim().slice(0, 500),
      website: "",
    };
    if (!outbox.enqueue(payload)) return { ok: false, reason: "save" };
    clear();
    setConfirmation({ id: payload.id });
    kickOutbox();
    return { ok: true, id: payload.id };
  }, [lang, clear]);

  const dismissConfirmation = useCallback(() => setConfirmation(null), []);

  const value = useMemo(() => ({
    offline, items, count: items.reduce((s, i) => s + (i.qty || 1), 0), total: requestTotal(items),
    add, remove, clear, buyOrRequest, submit, confirmation, dismissConfirmation,
  }), [offline, items, add, remove, clear, buyOrRequest, submit, confirmation, dismissConfirmation]);

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useOfflineRequest() {
  const v = useContext(Ctx);
  // Fuera del proveedor (p. ej. el panel /admin, que no lo monta) todo queda inerte.
  return v || NOOP;
}

const NOOP = {
  offline: false, items: [], count: 0, total: null, confirmation: null,
  add: () => "ok", remove() {}, clear() {}, dismissConfirmation() {},
  buyOrRequest: async (_item, run) => { await run(); return "cart"; },
  submit: () => ({ ok: false, reason: "empty" }),
};
