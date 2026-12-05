// Hooks del Centro de políticas: SEO restaurable, entradas suaves al aparecer y
// sección activa del índice lateral.
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { setSeo } from "../../lib/seo.js";

// Todo lo que setSeo() escribe en el <head>. Se guarda su estado antes de pisarlo y
// se restaura al salir: las páginas de políticas no deben dejar su título ni su
// descripción puestos en la siguiente ruta.
const HEAD_SELECTORS = [
  ['meta[name="description"]', "content"],
  ['meta[property="og:title"]', "content"],
  ['meta[property="og:description"]', "content"],
  ['meta[property="og:url"]', "content"],
  ['meta[property="og:image"]', "content"],
  ['meta[property="og:type"]', "content"],
  ['meta[name="twitter:title"]', "content"],
  ['meta[name="twitter:description"]', "content"],
  ['meta[name="twitter:image"]', "content"],
  ['link[rel="canonical"]', "href"],
];

export function usePolicySeo({ title, description, path }) {
  useEffect(() => {
    // Slug desconocido: lo pinta NotFound con su propio título y noindex.
    if (!title) return undefined;
    const prevTitle = document.title;
    const snap = HEAD_SELECTORS.map(([sel, attr]) => {
      const el = document.head.querySelector(sel);
      return { sel, attr, existed: !!el, value: el ? el.getAttribute(attr) : null };
    });
    setSeo({ title, description, path });
    return () => {
      document.title = prevTitle;
      for (const s of snap) {
        const el = document.head.querySelector(s.sel);
        if (!el) continue;
        if (s.existed && s.value != null) el.setAttribute(s.attr, s.value);
        else if (!s.existed) el.remove();
      }
    };
  }, [title, description, path]);
}

const prefersReduced = () =>
  typeof window !== "undefined" && window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/** Anima la entrada de los `.pol-reveal` del contenedor al entrar en pantalla. Sin
 *  IntersectionObserver o con «reducir movimiento», todo se ve de inmediato. */
export function useReveal(rootRef, deps = []) {
  // useLayoutEffect: la clase que oculta se pone antes del primer pintado, así lo
  // que ya está a la vista no parpadea (visible → oculto → visible).
  useLayoutEffect(() => {
    const root = rootRef.current;
    if (!root) return undefined;
    const nodes = Array.from(root.querySelectorAll(".pol-reveal"));
    if (!nodes.length) return undefined;
    if (prefersReduced() || typeof IntersectionObserver === "undefined") {
      nodes.forEach((n) => n.classList.add("is-in"));
      return undefined;
    }
    root.classList.add("pol-anim");
    const io = new IntersectionObserver((entries) => {
      for (const e of entries) {
        if (e.isIntersecting) { e.target.classList.add("is-in"); io.unobserve(e.target); }
      }
    }, { rootMargin: "0px 0px -8% 0px", threshold: 0.06 });
    nodes.forEach((n) => io.observe(n));
    return () => { io.disconnect(); root.classList.remove("pol-anim"); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
}

/** Id de la sección visible: la última cuyo borde superior ya pasó la cabecera. */
export function useActiveSection(ids, offset = 150) {
  const [active, setActive] = useState(ids[0] || "");
  const idsKey = ids.join("|");
  const raf = useRef(0);
  useEffect(() => {
    if (!ids.length) return undefined;
    const compute = () => {
      raf.current = 0;
      let cur = ids[0];
      for (const id of ids) {
        const el = document.getElementById(id);
        if (el && el.getBoundingClientRect().top <= offset) cur = id;
      }
      // Al final de la página, la última sección manda aunque no llegue a la cabecera.
      if (window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 6) cur = ids[ids.length - 1];
      setActive(cur);
    };
    const onScroll = () => { if (!raf.current) raf.current = requestAnimationFrame(compute); };
    compute();
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onScroll);
    return () => {
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", onScroll);
      if (raf.current) cancelAnimationFrame(raf.current);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [idsKey, offset]);
  return active;
}

/** Desplaza hasta un id (suave salvo «reducir movimiento»), actualiza el hash y
 *  mueve el foco al título para que el teclado y los lectores sigan el salto. */
export function goToSection(id) {
  const el = document.getElementById(id);
  if (!el) return;
  el.scrollIntoView({ behavior: prefersReduced() ? "auto" : "smooth", block: "start" });
  try { window.history.replaceState(null, "", `#${id}`); } catch { /* sin history */ }
  const h = el.querySelector("h3");
  if (h) { h.setAttribute("tabindex", "-1"); h.focus({ preventScroll: true }); }
}
