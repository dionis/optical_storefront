// ─────────────────────────────────────────────────────────────────────────────
// ui/ExportMenu.jsx — un botón «Exportar ▾» con los formatos que la pantalla sabe dar.
//
// Para qué sirve: hoy cada pantalla pone sus botones «PDF / Excel / CSV / Imprimir»
// a su manera (ui.jsx ExportMenu, la barra global, FiscalReport, CashReport…).
// Este menú es el punto de entrada ÚNICO del diseño nuevo: un botón que abre la
// lista de formatos (teclado: Enter/↓ abre, ↑↓ recorre, Esc cierra y devuelve el
// foco; en móvil sube como hoja). Los formatos que la pantalla no ofrece no
// aparecen. Si no hay nada que exportar (`disabled`), el botón queda apagado y
// dice por qué.
// Cómo exporta: con `report(kind)` → especificación de ReportDoc.jsx (la misma
// que ya entienden PDF/Excel/CSV con las MISMAS columnas que se ven), o con
// `onExport(kind)` si la pantalla lo hace por su cuenta. ReportDoc (672 líneas) se
// carga SOLO al pulsar un formato: no pesa en el arranque.
// Cuándo usarlo: en las `actions` de <PageHeader> o de <Section>.
// Ejemplo
//   <ExportMenu report={(kind) => buildReport(kind)} formats={["pdf", "xlsx", "csv"]} />
//   <ExportMenu onExport={(kind) => myCsv()} formats={["csv"]} disabled={!rows.length} />
// ─────────────────────────────────────────────────────────────────────────────
// ── Mapa del módulo (FD · 6-dic-2026) ──
// Usa: ReportDoc.jsx, icons.jsx, ui/useUiLang.js
// Estilos: ui/ui.css
// Lo usan: ui/index.js
import { useEffect, useId, useRef, useState } from "react";
import Icon from "../icons.jsx";
import { cx, useUiLang } from "./useUiLang.js";
import "./ui.css";

const FORMATS = {
  pdf: { icon: "printer", label: "adm.ui.pdf" },
  xlsx: { icon: "sheet", label: "adm.ui.xlsx" },
  csv: { icon: "excel", label: "adm.ui.csv" },
};

/**
 * @param {object} props
 * @param {(kind: "pdf"|"xlsx"|"csv") => object|null} [props.report] Devuelve la especificación de ReportDoc para ese formato (null = no hay nada).
 * @param {(kind: "pdf"|"xlsx"|"csv") => void} [props.onExport] Alternativa: la pantalla exporta por su cuenta.
 * @param {Array<"pdf"|"xlsx"|"csv">} [props.formats] Formatos que se ofrecen (por defecto los tres).
 * @param {boolean} [props.disabled=false] Sin datos que exportar.
 * @param {React.ReactNode} [props.label] Texto del botón (por defecto «Exportar»).
 * @param {string} [props.className]
 * @returns {JSX.Element}
 */
export default function ExportMenu({ report, onExport, formats = ["pdf", "xlsx", "csv"], disabled = false, label, className }) {
  const { t } = useUiLang();
  const [open, setOpen] = useState(false);
  const rootRef = useRef(null);
  const btnRef = useRef(null);
  const popRef = useRef(null);
  const uid = useId();
  const list = formats.filter((f) => FORMATS[f]);

  useEffect(() => {
    if (!open) return undefined;
    const onDown = (e) => { if (!rootRef.current?.contains(e.target)) setOpen(false); };
    const onKey = (e) => { if (e.key === "Escape") { e.stopPropagation(); setOpen(false); btnRef.current?.focus(); } };
    document.addEventListener("pointerdown", onDown);
    document.addEventListener("keydown", onKey);
    popRef.current?.querySelector("button")?.focus();
    return () => { document.removeEventListener("pointerdown", onDown); document.removeEventListener("keydown", onKey); };
  }, [open]);

  const run = async (kind) => {
    setOpen(false);
    btnRef.current?.focus();
    if (typeof onExport === "function") { onExport(kind); return; }
    if (typeof report !== "function") return;
    const spec = report(kind);
    if (!spec) return;
    // ReportDoc es grande: se baja al pulsar, no al arrancar el panel.
    const { exportReport } = await import("../ReportDoc.jsx");
    exportReport(kind, spec);
  };
  const onMenuKey = (e) => {
    if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
    e.preventDefault();
    const items = [...(popRef.current?.querySelectorAll("button") || [])];
    const i = items.indexOf(document.activeElement);
    items[(i + (e.key === "ArrowDown" ? 1 : -1) + items.length) % items.length]?.focus();
  };

  return (
    <span className={cx("ux-menu adm-noprint", className)} ref={rootRef}>
      <button
        ref={btnRef}
        type="button"
        className="ux-btn"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? `${uid}-m` : undefined}
        disabled={disabled}
        title={disabled ? t("adm.ux.exportNone") : undefined}
        onClick={() => setOpen((o) => !o)}
        onKeyDown={(e) => { if (e.key === "ArrowDown" && !open) { e.preventDefault(); setOpen(true); } }}
      >
        <Icon name="download" size={14} />{label ?? t("adm.ux.export")}<Icon name="chevronDown" size={14} />
      </button>
      {open && (
        <div className="ux-menu-pop" id={`${uid}-m`} role="menu" ref={popRef} onKeyDown={onMenuKey}>
          {list.map((f) => (
            <button key={f} type="button" role="menuitem" className="ux-menu-item" onClick={() => run(f)}>
              <Icon name={FORMATS[f].icon} size={15} />{t(FORMATS[f].label)}
            </button>
          ))}
        </div>
      )}
    </span>
  );
}
