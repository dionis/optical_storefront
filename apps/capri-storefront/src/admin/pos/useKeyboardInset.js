// ─────────────────────────────────────────────────────────────────────────────
// pos/useKeyboardInset.js — el teclado en pantalla de la tablet.
//
// Para qué sirve: iOS Safari y Android Chrome no encogen el viewport de diseño al abrir
// el teclado; este hook lo mide con visualViewport y lo publica como `--pos-kb` en la raíz
// del POS (más la clase `kb-open`). Movido tal cual desde PosSale.jsx (F6): no cambia nada.
// Cómo se usa: `const rootRef = useRef(null); useKeyboardInset(rootRef);` y `ref={rootRef}`.
// ─────────────────────────────────────────────────────────────────────────────
// ── Mapa del módulo (FD · 6-dic-2026) ──
// Lo usan: PosSale.jsx
import { useEffect } from "react";

/**
 * Teclado en pantalla (tablet): mide cuánto tapa el teclado con visualViewport
 * y lo publica como `--pos-kb` en la raíz del POS, más la clase `kb-open`. La
 * barra Atrás/Siguiente, pegada abajo, sube por encima del teclado (iOS Safari
 * y Android Chrome no encogen el viewport de diseño al abrirlo) y la cabecera
 * pegajosa se compacta para dejar sitio a la cuadrícula de la receta.
 */
export function useKeyboardInset(ref) {
  useEffect(() => {
    const el = ref.current;
    const vv = typeof window !== "undefined" ? window.visualViewport : null;
    if (!el || !vv) return undefined;
    let raf = 0;
    const apply = () => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => {
        const kb = Math.max(0, Math.round(window.innerHeight - vv.height - vv.offsetTop));
        el.style.setProperty("--pos-kb", `${kb}px`);
        el.classList.toggle("kb-open", kb > 120);
      });
    };
    apply();
    vv.addEventListener("resize", apply);
    vv.addEventListener("scroll", apply);
    return () => { cancelAnimationFrame(raf); vv.removeEventListener("resize", apply); vv.removeEventListener("scroll", apply); };
  }, [ref]);
}
