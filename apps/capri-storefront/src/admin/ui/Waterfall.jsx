// ─────────────────────────────────────────────────────────────────────────────
// ui/Waterfall.jsx — la cascada de la cuenta del dinero, desde el `waterfall` del servidor (F4).
//
// Para qué sirve: pinta la cascada canónica (ui/waterfallModel.js) con <StatementTable>:
// una columna por tienda / ventana / pedido, los mismos nombres y el mismo orden en
// Resultado por tienda, Rentabilidad y el Desglose del costo. Las cifras son las del
// servidor, sin recalcular; una columna sin dato pinta «—», nunca ceros.
//
// Cuándo usarlo: dondequiera que haya `waterfall` en la respuesta (T18): `/admin/store-costs/pnl`
// (por tienda y total) y `/admin/costing/summary` y `/orders/:id`.
//
// Ejemplo
//   <Waterfall columns={[{ key: "a", label: "Fry", w: store.waterfall }]} />
//   <Waterfall columns={[{ key: "o", label: "Pedido", w: sheet.waterfall }]} renderCell={(row, col, text) => (row.key === "cogs" ? <CostBreakdown …>{text}</CostBreakdown> : text)} />
// ─────────────────────────────────────────────────────────────────────────────
// ── Mapa del módulo (FD · 6-dic-2026) ──
// Usa: ui/StatementTable.jsx, ui/format.js, ui/useUiLang.js, ui/waterfallModel.js
// Lo usan: ui/index.js
import { useMemo } from "react";
import { useUiLang } from "./useUiLang.js";
import { fmtPct } from "./format.js";
import { cascadeRows, fmtAcc } from "./waterfallModel.js";
import StatementTable from "./StatementTable.jsx";

/**
 * @param {object} props
 * @param {Array<{key: string, label: React.ReactNode, title?: string, w: object|null, strong?: boolean}>} props.columns
 * @param {string} [props.caption]
 * @param {boolean} [props.fixed] Forzar (true) u ocultar (false) los gastos fijos y el resultado.
 * @param {(row: object, col: object, text: string) => React.ReactNode} [props.renderCell] Envuelve una celda (p. ej. el costo abre su desglose).
 * @param {boolean} [props.showPct=true] Muestra el % que manda el servidor bajo la ganancia bruta y el margen.
 * @param {(rows: object[]) => object[]} [props.decorate] Añade filas a la tabla ya armada (p. ej. el desglose del gasto fijo o el punto de equilibrio). Debe ser estable (useCallback).
 * @param {string} [props.testid]
 * @param {string} [props.className]
 */
export default function Waterfall({ columns, caption, fixed, renderCell, decorate, showPct = true, testid = "waterfall", className }) {
  const { t, lang } = useUiLang();
  const rows = useMemo(() => {
    const built = cascadeRows(columns, { fixed }).map((r) => ({
      key: r.key,
      kind: r.kind,
      label: r.label || t(r.name),
      cells: Object.fromEntries(columns.map((c) => {
        const cell = r.cells[c.key];
        const text = fmtAcc(cell?.v, { lang });
        const inner = renderCell && cell?.v != null ? renderCell(r, c, text) : text;
        return [c.key, showPct && cell?.pct != null ? <>{inner}<small className="ux-st-pct"> · {fmtPct(cell.pct, { lang })}</small></> : inner];
      })),
    }));
    return decorate ? decorate(built) : built;
  }, [columns, fixed, renderCell, decorate, showPct, lang, t]);
  return <StatementTable columns={columns} rows={rows} caption={caption ?? t("adm.wf.caption")} testid={testid} className={className} />;
}
