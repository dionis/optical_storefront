// Dónde se usa: pantallas del panel con una lista o una tabla que ya se desplaza
// por dentro — Pacientes (Patients.jsx) y la matriz de Productos y precios
// (pricing/PriceMatrix.jsx).
//
// Problema que resuelve: esas pantallas tenían DOS barras de desplazamiento, la
// de su lista y, más a la derecha, la de la página, porque el alto de la lista
// se calculaba con un número fijo («100vh − 250px») que no coincidía con lo que
// de verdad hay encima y debajo. Aquí se mide: se publica en el elemento la
// variable CSS `--fit-h` = el alto que le queda para que la página termine justo
// en el borde inferior de la pantalla. La hoja de estilos decide cómo usarla
// (`max-height: var(--fit-h, <lo de antes>)`), así que sin JavaScript, o en un
// ancho donde la regla no aplica, todo sigue como estaba.
//
// «Lo que hay debajo» se mide contra el final del contenido de .adm-body (su
// último hijo en el flujo: el pie del panel) más su relleno, no contra el alto de
// la página: así el resultado no depende del alto que el propio elemento tenga en
// ese momento y la variable vuelve a crecer cuando la ventana crece.
// ── Mapa del módulo (FD · 6-dic-2026) ──
// Lo usan: pricing/PriceMatrix.jsx
import { useLayoutEffect } from "react";

/**
 * @param {{ current: HTMLElement | null }} ref  the element that scrolls inside (or the grid whose columns do)
 * @param {{ min?: number }} [options]  with less room than this (px) the variable is withdrawn: on a very short screen the style sheet's own fallback applies and the page scrolls, as it did before
 * @param {unknown[]} [deps]  re-attach when these change (the element may not exist while the screen loads)
 */
export default function useFitHeight(ref, { min = 280 } = {}, deps = []) {
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el || typeof window === "undefined") return undefined;
    const body = el.closest(".adm-body");
    // The screen's own block (the child of .adm-body that holds the element).
    let root = el;
    while (root.parentElement && root.parentElement !== body && root.parentElement !== document.body) root = root.parentElement;
    // Where the content ends: the lowest in-flow child of .adm-body (the panel's
    // footer line comes after the screen). Heights there follow the content.
    const contentEnd = () => {
      let end = root.getBoundingClientRect().bottom;
      for (const child of body ? body.children : []) {
        const pos = getComputedStyle(child).position;
        if (pos === "fixed" || pos === "absolute") continue;
        end = Math.max(end, child.getBoundingClientRect().bottom);
      }
      return end;
    };

    const apply = () => {
      const box = el.getBoundingClientRect();
      const pad = body ? parseFloat(getComputedStyle(body).paddingBottom) || 0 : 0;
      const below = Math.max(0, contentEnd() - box.bottom) + pad;
      const fit = Math.floor(window.innerHeight - (box.top + window.scrollY) - below);
      // Too little room to be usable: step aside and let the fallback rule apply.
      const next = fit >= min ? `${fit}px` : "";
      if (el.style.getPropertyValue("--fit-h") === next) return;
      if (next) el.style.setProperty("--fit-h", next);
      else el.style.removeProperty("--fit-h");
    };

    apply();
    window.addEventListener("resize", apply);
    // Anything that grows or shrinks above or below (filters that wrap, a notice,
    // the global bar) changes the room that is left.
    const ro = typeof ResizeObserver !== "undefined" ? new ResizeObserver(apply) : null;
    ro?.observe(root);
    if (body) ro?.observe(body);
    // .adm-body slides in when a tab opens: measure again once it has settled.
    const timer = window.setTimeout(apply, 450);
    return () => {
      window.removeEventListener("resize", apply);
      ro?.disconnect();
      window.clearTimeout(timer);
      el.style.removeProperty("--fit-h");
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
}
