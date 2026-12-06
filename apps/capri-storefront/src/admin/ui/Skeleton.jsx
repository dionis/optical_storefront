// ─────────────────────────────────────────────────────────────────────────────
// ui/Skeleton.jsx — la forma de lo que viene, mientras llega.
//
// Para qué sirve: regla del programa «sin ceros mientras carga». En vez de pintar
// «$0.00» (que parece un dato) o un círculo girando, se dibuja la silueta del
// contenido con un brillo suave (parado si el sistema pide `prefers-reduced-motion`).
// Tipos: `kpi` (fila de tarjetas), `row` (filas de tabla), `chart` (gráfica),
// `text` (párrafo). Lleva `role="status"` y un texto «Cargando…» para lectores.
// Cuándo usarlo: cuando `useAdminQuery().loading` es true (no hay NADA que enseñar).
// Si ya hay dato del período anterior, NO uses Skeleton: enseña ese dato con `dim`.
// Ejemplo
//   if (q.loading) return <Skeleton kind="kpi" count={5} />;
//   {q.loading ? <Skeleton kind="row" rows={6} /> : <DataTable … />}
// ─────────────────────────────────────────────────────────────────────────────
// ── Mapa del módulo (FD · 6-dic-2026) ──
// Usa: ui/useUiLang.js
// Estilos: ui/ui.css
// Lo usan: ui/index.js
import { cx, useUiLang } from "./useUiLang.js";
import "./ui.css";

/**
 * @param {object} props
 * @param {"kpi"|"row"|"chart"|"text"} [props.kind="text"]
 * @param {number} [props.count=4] Para `kpi`: cuántas tarjetas.
 * @param {number} [props.rows=5] Para `row`: cuántas filas.
 * @param {number} [props.lines=3] Para `text`: cuántas líneas.
 * @param {string} [props.className]
 * @returns {JSX.Element}
 */
export default function Skeleton({ kind = "text", count = 4, rows = 5, lines = 3, className }) {
  const { t } = useUiLang();
  let body;
  if (kind === "kpi") {
    body = (
      <div className="ux-skel-kpis">
        {Array.from({ length: count }, (_, i) => (
          <div className="ux-kpi" key={i}><span className="ux-kpi-skel"><span className="ux-skel s" style={{ width: "50%" }} /><span className="ux-skel" /><span className="ux-skel s" /></span></div>
        ))}
      </div>
    );
  } else if (kind === "row") {
    body = (
      <div className="ux-skel-rows">
        {Array.from({ length: rows }, (_, i) => (
          <div className="ux-skel-row" key={i}><span className="ux-skel" /><span className="ux-skel" /><span className="ux-skel" /><span className="ux-skel" /></div>
        ))}
      </div>
    );
  } else if (kind === "chart") {
    body = <span className="ux-skel ux-skel-chart" />;
  } else {
    body = <div className="ux-skel-lines">{Array.from({ length: lines }, (_, i) => <span className="ux-skel" key={i} />)}</div>;
  }
  return (
    <div className={cx("ux-skeleton", className)} role="status" aria-busy="true" aria-live="polite">
      <span className="ux-sr">{t("adm.ux.loading")}</span>
      <div aria-hidden="true">{body}</div>
    </div>
  );
}
