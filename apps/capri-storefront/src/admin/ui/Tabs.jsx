// ─────────────────────────────────────────────────────────────────────────────
// ui/Tabs.jsx — pestañas de una pantalla (Estado de cuenta, Productos, Caja…).
//
// Para qué sirve: cada pantalla con sub-vistas tenía su propia fila de botones
// con su CSS. Esta es accesible de verdad (WAI-ARIA «tabs»): `role="tablist"`,
// una sola pestaña en el orden de tabulación, flechas ← → Inicio Fin para moverse,
// `aria-selected`, y `aria-controls` hacia su <TabPanel>. Opcionalmente sincroniza
// la pestaña con la URL (`?sub=…`) para que un enlace o un «recargar» vuelvan al
// mismo sitio. Dos estilos: `underline` (por defecto) y `pill` (segmentado).
// Cuándo usarlo: sub-vistas del MISMO conjunto de datos. Para cambiar de pantalla
// completa se usa el menú lateral, no Tabs.
//
// Ejemplo (no controlado, con URL)
//   const sub = useTabState(items, { urlParam: "sub", defaultValue: "month" });
//   <Tabs idBase="stm" items={items} value={sub.value} onChange={sub.set} ariaLabel="Estado mensual" />
//   <TabPanel idBase="stm" value="month" current={sub.value}><Month /></TabPanel>
// ─────────────────────────────────────────────────────────────────────────────
// ── Mapa del módulo (FD · 6-dic-2026 · F11) ──
// F11: `TabPanel keep` mantiene montada la pestaña ya visitada (no pierde lo escrito).
// Usa: icons.jsx, ui/useUiLang.js
// Estilos: ui/ui.css
// Lo usan: ui/index.js
import { useCallback, useEffect, useRef, useState } from "react";
import Icon from "../icons.jsx";
import { cx } from "./useUiLang.js";
import "./ui.css";

const readParam = (name) => { try { return new URLSearchParams(window.location.search).get(name); } catch { return null; } };
const writeParam = (name, value) => {
  try {
    const u = new URL(window.location.href);
    if (value == null || value === "") u.searchParams.delete(name); else u.searchParams.set(name, value);
    window.history.replaceState(window.history.state, "", u);
  } catch { /* sin window (pruebas) o URL no editable */ }
};

/**
 * Estado de la pestaña activa, opcionalmente guardado en la URL.
 * @param {Array<{key: string, disabled?: boolean}>} items
 * @param {object} [o]
 * @param {string} [o.defaultValue] pestaña inicial (si no, la primera habilitada).
 * @param {string|null} [o.urlParam="sub"] nombre del parámetro de la URL; null = no tocar la URL.
 * @returns {{ value: string, set: (key: string) => void }}
 */
export function useTabState(items, { defaultValue, urlParam = "sub" } = {}) {
  const keys = (items || []).filter((i) => !i.disabled).map((i) => i.key);
  const pick = (v) => (keys.includes(v) ? v : null);
  const [value, setValue] = useState(() => (urlParam && pick(readParam(urlParam))) || pick(defaultValue) || keys[0] || "");
  const set = useCallback((key) => { setValue(key); if (urlParam) writeParam(urlParam, key); }, [urlParam]);
  return { value, set };
}

/**
 * @param {object} props
 * @param {Array<{key: string, label: React.ReactNode, count?: number|string, icon?: string, disabled?: boolean}>} props.items
 * @param {string} props.value Clave de la pestaña activa.
 * @param {(key: string) => void} props.onChange
 * @param {string} [props.idBase] Prefijo de los ids (enlaza cada pestaña con su <TabPanel>).
 * @param {string} [props.ariaLabel] Nombre accesible de la lista de pestañas.
 * @param {"underline"|"pill"} [props.variant="underline"]
 * @param {React.ReactNode} [props.right] Contenido alineado a la derecha (fuera de la lista accesible).
 * @param {string} [props.className]
 * @returns {JSX.Element}
 */
export default function Tabs({ items, value, onChange, idBase = "ux", ariaLabel, variant = "underline", right, className }) {
  const listRef = useRef(null);
  const enabled = (items || []).filter((i) => !i.disabled);
  const onKey = (e) => {
    const i = enabled.findIndex((x) => x.key === value);
    let next = null;
    if (e.key === "ArrowRight" || e.key === "ArrowDown") next = enabled[(i + 1) % enabled.length];
    else if (e.key === "ArrowLeft" || e.key === "ArrowUp") next = enabled[(i - 1 + enabled.length) % enabled.length];
    else if (e.key === "Home") next = enabled[0];
    else if (e.key === "End") next = enabled[enabled.length - 1];
    if (!next) return;
    e.preventDefault();
    onChange(next.key);
    // El foco acompaña a la selección (activación automática).
    requestAnimationFrame(() => listRef.current?.querySelector(`[data-key="${CSS.escape(next.key)}"]`)?.focus());
  };
  // La pestaña activa se trae a la vista si la fila hace scroll (móvil).
  useEffect(() => { listRef.current?.querySelector('[aria-selected="true"]')?.scrollIntoView?.({ block: "nearest", inline: "nearest" }); }, [value]);
  const list = (
    <div ref={listRef} className={cx("ux-tabs", variant === "pill" && "pill", className)} role="tablist" aria-label={ariaLabel} onKeyDown={onKey}>
      {(items || []).map((it) => {
        const on = it.key === value;
        return (
          <button key={it.key} type="button" role="tab" id={`${idBase}-tab-${it.key}`} data-key={it.key} className="ux-tab" aria-selected={on} aria-controls={`${idBase}-panel-${it.key}`} tabIndex={on ? 0 : -1} disabled={it.disabled} onClick={() => onChange(it.key)}>
            {it.icon ? <Icon name={it.icon} size={15} /> : null}
            {it.label}
            {it.count != null ? <span className="ux-tab-count">{it.count}</span> : null}
          </button>
        );
      })}
    </div>
  );
  if (!right) return list;
  return <div className="ux-tabs-row">{list}<div className="ux-tabs-right">{right}</div></div>;
}

/**
 * El contenido de una pestaña. Solo pinta sus hijos cuando es la activa; con `keep`, una vez abierta se queda montada (oculta) para no
 * perder lo que se escribió ni volver a pedir sus datos al volver a ella (F11: formularios con varias pestañas).
 * Los datos de una pestaña con `keep` que NUNCA se abrió no se piden: la lectura se aplaza hasta la primera vez.
 * @param {object} props
 * @param {string} props.idBase El mismo de <Tabs>.
 * @param {string} props.value Clave de ESTA pestaña.
 * @param {string} props.current Clave de la pestaña activa.
 * @param {boolean} [props.keep=false] Mantener montada tras la primera visita.
 * @param {React.ReactNode} props.children
 * @returns {JSX.Element|null}
 */
export function TabPanel({ idBase = "ux", value, current, keep = false, children }) {
  const visited = useRef(false);
  const active = value === current;
  if (active) visited.current = true;
  if (!active && !(keep && visited.current)) return null;
  return <div className="ux-tabpanel" role="tabpanel" id={`${idBase}-panel-${value}`} aria-labelledby={`${idBase}-tab-${value}`} tabIndex={0} hidden={!active || undefined}>{children}</div>;
}
