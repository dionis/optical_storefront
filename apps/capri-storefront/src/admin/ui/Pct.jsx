// ─────────────────────────────────────────────────────────────────────────────
// ui/Pct.jsx — un porcentaje, escrito siempre igual: «68.7%».
//
// Para qué sirve: el mismo margen salía «69%», «68.7%» y «68.7 %» según la
// pantalla (CODIGO.md §1, 5 versiones de pct()). Aquí hay una: un decimal, sin
// espacio, cifras tabulares, «—» si no hay dato (0 % real = «0.0%»).
// Cuándo usarlo: márgenes, participación, cumplimiento, comisiones en %.
// Para una VARIACIÓN entre períodos usa <Delta>.
// Ejemplo
//   <Pct v={68.66} />                 68.7%
//   <Pct v={0.687} ratio />           68.7%
//   <Pct v={margin} tone="auto" />    verde si ≥ 0, rojo si < 0
//   <Pct v={null} />                  —
// ─────────────────────────────────────────────────────────────────────────────
// ── Mapa del módulo (FD · 6-dic-2026) ──
// Usa: ui/format.js, ui/useUiLang.js
// Estilos: ui/ui.css
// Lo usan: ui/index.js
import { fmtPct, fmtRatio, isNum } from "./format.js";
import { cx, useUiLang } from "./useUiLang.js";
import "./ui.css";

/**
 * @param {object} props
 * @param {number|string|null|undefined} props.v Porcentaje EN PUNTOS (68.7 = 68.7 %); con `ratio`, una razón (0.687).
 * @param {boolean} [props.ratio=false] `v` es una razón (0–1), no puntos.
 * @param {number} [props.digits=1] Decimales.
 * @param {boolean} [props.sign=false] «+» explícito en los positivos.
 * @param {"auto"|"pos"|"neg"|"warn"|"muted"|"none"} [props.tone="none"]
 * @param {boolean} [props.dim=false]
 * @param {string} [props.className]
 * @returns {JSX.Element}
 */
export default function Pct({ v, ratio = false, digits = 1, sign = false, tone = "none", dim = false, className }) {
  const { lang, t } = useUiLang();
  const has = isNum(v);
  const text = ratio ? fmtRatio(v, { digits, lang, sign }) : fmtPct(v, { digits, lang, sign });
  const n = has ? Number(v) : 0;
  const toneCls = tone === "auto" ? (n > 0 ? "pos" : n < 0 ? "neg" : "muted") : tone === "none" ? "" : tone;
  return <span className={cx("ux-pct", has ? toneCls : "na", dim && "dim", className)} title={has ? undefined : t("adm.ux.noData")}>{text}</span>;
}
