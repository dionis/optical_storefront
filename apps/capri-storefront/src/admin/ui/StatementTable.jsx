// ─────────────────────────────────────────────────────────────────────────────
// ui/StatementTable.jsx — la tabla de un estado de resultados: UNA sola para todo el panel (F4).
//
// Para qué sirve: Estado mensual, Resultado por tienda, Rentabilidad y el Desglose
// del costo pintaban la misma cuenta con cuatro tablas distintas (rótulos, orden y
// rayas propias). Esta es la única: reglas visuales fijas del programa —
//   · subtotal  = UNA raya fina encima (`kind: "sub"`),
//   · total     = raya fina encima y raya DOBLE debajo (`kind: "total"` / `"key"`),
//   · negativo  = entre paréntesis (lo decide quien arma la celda con `fmtAcc`),
//   · cifras    = tabulares y alineadas a la derecha.
// No sabe de contabilidad: recibe filas ya armadas. `<Waterfall>` las arma desde el
// `waterfall` del servidor; Estado mensual las arma desde su documento (secciones,
// grupos plegables, partidas).
//
// Cuándo usarlo: cualquier estado con «concepto + una o varias columnas de cifras».
//
// Ejemplo
//   <StatementTable caption="Resultado de noviembre"
//     columns={[{ key: "a", label: "Fry" }, { key: "t", label: "Total" }]}
//     rows={[{ key: "net", kind: "sub", label: "Ingreso neto", cells: { a: "$900.00", t: "$900.00" } }]} />
//
// Filas: { key, kind: "section"|"line"|"item"|"group"|"sub"|"total"|"key", label, note?, cells: {[colKey]: ReactNode},
//          toggle?: { open, onToggle, label }, bar?: 0-100 }
// Columnas: { key, label, title?, sec?: true (se oculta en móvil), strong?: true }
// ─────────────────────────────────────────────────────────────────────────────
// ── Mapa del módulo (FD · 6-dic-2026) ──
// Usa: icons.jsx, ui/useUiLang.js
// Estilos: ui/statement.css
// Lo usan: ui/Waterfall.jsx, ui/index.js
import Icon from "../icons.jsx";
import { cx } from "./useUiLang.js";
import "./statement.css";

/**
 * @param {object} props
 * @param {Array<{key: string, label: React.ReactNode, title?: string, sec?: boolean, strong?: boolean}>} props.columns
 * @param {Array<object>} props.rows
 * @param {string} [props.caption] Nombre accesible de la tabla (se lee, no se ve).
 * @param {React.ReactNode} [props.head] Rótulo de la primera columna (por defecto vacío, visible solo para lectores).
 * @param {boolean} [props.wide] Muestra también las columnas `sec` en móvil.
 * @param {string} [props.testid]
 * @param {string} [props.className]
 * @returns {JSX.Element}
 */
export default function StatementTable({ columns, rows, caption, head, wide = false, testid, className }) {
  const span = columns.length + 1;
  return (
    <div className={cx("ux-st-scroll", className)}>
      <table className={cx("ux-st", wide && "wide")} data-testid={testid}>
        {caption ? <caption className="ux-st-cap">{caption}</caption> : null}
        <thead>
          <tr>
            <th scope="col" className="ux-st-l">{head ?? <span className="ux-st-sr">{caption}</span>}</th>
            {columns.map((c) => <th key={c.key} scope="col" className={cx("n", c.sec && "sec", c.strong && "strong")} title={c.title}>{c.label}</th>)}
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => {
            if (r.kind === "section") return <tr key={r.key} className="k-section"><th colSpan={span} scope="colgroup">{r.label}</th></tr>;
            const first = r.toggle ? (
              <button type="button" className="ux-st-toggle" onClick={r.toggle.onToggle} aria-expanded={r.toggle.open} aria-label={r.toggle.label}>
                <Icon name={r.toggle.open ? "chevronDown" : "chevronRight"} size={13} /> {r.label}
              </button>
            ) : r.label;
            return (
              <tr key={r.key} className={`k-${r.kind || "line"}`} data-row={r.key}>
                <th scope="row" className="ux-st-l">
                  {first}
                  {r.bar != null && <span className="ux-st-bar" aria-hidden="true"><i style={{ width: `${Math.min(100, Math.max(0, r.bar))}%` }} /></span>}
                  {r.note ? <small>{r.note}</small> : null}
                </th>
                {columns.map((c) => <td key={c.key} className={cx("n", c.sec && "sec", c.strong && "strong")} data-label={typeof c.label === "string" ? c.label : undefined}>{r.cells?.[c.key] ?? ""}</td>)}
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
