// ─────────────────────────────────────────────────────────────────────────────
// ui/useShortViewport.js — ¿la ventana es BAJA (alto ≤ 760 px, p. ej. 1280×720)? Se actualiza al redimensionar (F15).
//
// Para qué sirve: decidir por estado cuántas filas caben sin desplazar de más (DataTable pagina de 10 en ventana baja). Antes cada
// tabla lo medía UNA vez al montarse (`isShort()`), así que al agrandar o girar la ventana se quedaba con la medida vieja. Es el
// mismo patrón que `usePhone` (un `matchMedia` compartido, no un `innerHeight` leído a mano). Solo presentación: nunca cambia datos.
// Ejemplo
//   const short = useShortViewport();
//   const rowsPerPage = short ? 10 : 15;
// ─────────────────────────────────────────────────────────────────────────────
// ── Mapa del módulo (F15 · 6-dic-2026) ──
// Usa: react
// Lo usan: ui/index.js, DataTable.jsx
import { useEffect, useState } from "react";

/** Debe coincidir con `SHORT_PAGE` de DataTable: ventana baja = 760 px de alto o menos. */
const QUERY = "(max-height: 760px)";

/** @returns {boolean} true mientras la ventana mide 760 px de alto o menos. */
export default function useShortViewport() {
  const [short, setShort] = useState(() => (typeof window !== "undefined" && window.matchMedia ? window.matchMedia(QUERY).matches : false));
  useEffect(() => {
    if (typeof window === "undefined" || !window.matchMedia) return undefined;
    const mq = window.matchMedia(QUERY);
    const on = () => setShort(mq.matches);
    on();
    mq.addEventListener?.("change", on);
    return () => mq.removeEventListener?.("change", on);
  }, []);
  return short;
}
