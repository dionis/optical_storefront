// ─────────────────────────────────────────────────────────────────────────────
// ui/usePhone.js — ¿la ventana es de teléfono (≤ 768 px)? Se actualiza al girar o redimensionar.
//
// Para qué sirve (F11): decidir por estado qué se muestra plegado en el teléfono (filtros tras «Filtros», páginas de 12 filas) sin
// duplicar el `matchMedia` en cada pantalla. Es solo presentación: nunca cambia datos.
// Ejemplo
//   const phone = usePhone();
//   <Section title="Filtros" collapsible={phone} defaultOpen={!phone}> … </Section>
// ─────────────────────────────────────────────────────────────────────────────
// ── Mapa del módulo (F11 · 6-dic-2026) ──
// Usa: react
// Lo usan: ui/index.js, DataTable.jsx, OrdersTab.jsx, y las pantallas con filtros plegables en el teléfono
import { useEffect, useState } from "react";

const QUERY = "(max-width: 768px)";

/** @returns {boolean} true en una ventana de teléfono. */
export default function usePhone() {
  const [phone, setPhone] = useState(() => (typeof window !== "undefined" && window.matchMedia ? window.matchMedia(QUERY).matches : false));
  useEffect(() => {
    if (typeof window === "undefined" || !window.matchMedia) return undefined;
    const mq = window.matchMedia(QUERY);
    const on = () => setPhone(mq.matches);
    on();
    mq.addEventListener?.("change", on);
    return () => mq.removeEventListener?.("change", on);
  }, []);
  return phone;
}
