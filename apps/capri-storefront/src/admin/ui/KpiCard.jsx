// ─────────────────────────────────────────────────────────────────────────────
// ui/KpiCard.jsx — una cifra que importa, legible en dos segundos.
//
// Para qué sirve: sustituye a `ex-kpi` (Ejecutivo), `cost-kpi` (Rentabilidad),
// `sel-stat` (Vendedores) y las tarjetas HOY/SEMANA/MES de Estado de tienda.
// Etiqueta pequeña arriba, cifra grande (Manrope, tabular), variación y pista
// abajo. Estados cuidados:
//   · `loading` → barra de carga EN LUGAR de la cifra (regla: nunca «$0.00»
//     mientras carga; un 0 solo se pinta si el servidor lo dijo).
//   · `dim` → cifra atenuada mientras llega la nueva (dato anterior).
//   · `onClick` → toda la tarjeta es un botón (foco visible, Enter/Espacio).
// La cifra se achica sola en tarjetas estrechas (container query), así «$12,345.67»
// cabe en 2 columnas a 390 px.
// Cuándo usarlo: dentro de <KpiRow> (máx. 5 por fila). Suelta solo para destacar una cifra.
// Ejemplo
//   <KpiCard label="Ventas" value={<Money v={sales} />} delta={<Delta v={12.3} />}
//            hint="vs período anterior" tone="pos" onClick={() => go("salesboard")} />
//   <KpiCard label="Ganancia" loading />
// ─────────────────────────────────────────────────────────────────────────────
// ── Mapa del módulo (FD · 6-dic-2026) ──
// Usa: HelpTip.jsx, icons.jsx, ui/useUiLang.js
// Estilos: ui/ui.css, ui/detail-modal.css
// Lo usan: ui/KpiRow.jsx, ui/index.js
import Icon from "../icons.jsx";
import HelpTip from "../HelpTip.jsx";
import { cx, useUiLang } from "./useUiLang.js";
import "./ui.css";
import "./detail-modal.css";

/**
 * @param {object} props
 * @param {React.ReactNode} props.label Qué se mide (ya traducido).
 * @param {React.ReactNode} [props.value] La cifra: texto o un <Money>/<Pct>. Se ignora con `loading`.
 * @param {React.ReactNode} [props.delta] Variación: normalmente <Delta v=… />.
 * @param {"pos"|"neg"|"warn"|"accent"|"none"} [props.tone="none"] Color de la cifra (usa el mapa de tonos de tokens.css).
 * @param {React.ReactNode} [props.hint] Pista pequeña bajo la cifra («vs período anterior»).
 * @param {{topic?: string, title?: string, body?: string}} [props.help] Ayuda «?» de la cifra (cómo se calcula).
 * @param {string} [props.icon] Icono junto a la etiqueta.
 * @param {boolean} [props.loading=false] Sin dato todavía: pinta carga, no ceros.
 * @param {boolean} [props.dim=false] Atenuar (dato del período anterior).
 * @param {() => void} [props.onClick] Hace la tarjeta clicable (abre la pantalla que explica la cifra).
 * @param {() => void} [props.onOpen] (F12) La tarjeta se abre en una ventana de detalle (<DetailModal>): botón con el indicio
 *   «ver detalle» (flecha en la esquina), igual en todas las tarjetas, y `aria-haspopup="dialog"`. Gana sobre `onClick`.
 * @param {boolean} [props.dense=false] (F12) Compacta (≤ 84 px): etiqueta, cifra y variación en una línea; sin ayuda «?» (la explicación está en la ventana).
 * @param {"sm"|"md"|"lg"} [props.size="md"]
 * @param {string} [props.className]
 * @returns {JSX.Element}
 */
export default function KpiCard({ label, value, delta, tone = "none", hint, help, icon, loading = false, dim = false, onClick, onOpen, dense = false, size = "md", className }) {
  const { t } = useUiLang();
  const open = typeof onOpen === "function";
  const act = open ? onOpen : onClick;
  const cls = cx("ux-kpi", size !== "md" && size, dense && "dense", open && "ux-openable", tone !== "none" && `tone-${tone}`, loading && "loading", dim && "ux-dim", className);
  const body = (
    <>
      <span className="ux-kpi-label">
        {icon ? <Icon name={icon} size={13} /> : null}
        <span title={dense && typeof label === "string" ? label : undefined}>{label}</span>
        {help && !dense ? <span className="ux-kpi-help" onClick={(e) => e.stopPropagation()}><HelpTip variant="info" {...help} /></span> : null}
      </span>
      {loading ? (
        <span className="ux-kpi-skel" role="status" aria-label={t("adm.ux.loading")}>
          <span className="ux-skel" /><span className="ux-skel s" />
        </span>
      ) : (
        <>
          <span className="ux-kpi-value">{value ?? "—"}</span>
          {(delta || hint) ? <span className="ux-kpi-foot">{delta}{hint ? <span className="ux-kpi-hint">{hint}</span> : null}</span> : null}
        </>
      )}
    </>
  );
  return typeof act === "function"
    ? (
      <button type="button" className={cls} onClick={act} aria-busy={loading || undefined} aria-haspopup={open ? "dialog" : undefined} data-open-key={open ? "1" : undefined}>
        {body}
        {open ? <span className="ux-open-hint" aria-hidden="true"><Icon name="arrowUpRight" size={12} /></span> : null}
      </button>
    )
    : <div className={cls} aria-busy={loading || undefined}>{body}</div>;
}
