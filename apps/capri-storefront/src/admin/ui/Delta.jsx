// ─────────────────────────────────────────────────────────────────────────────
// ui/Delta.jsx — la variación contra el período anterior: flecha + cifra con signo.
//
// Para qué sirve: una sola forma de decir «esto subió/bajó» con color
// semántico (bien = verde, mal = rojo, sin cambio = gris) y texto para lector de
// pantalla («Sube +12.3%»), no solo color. `inverse` para lo que es mejor
// cuando BAJA (costos, atrasos, descuentos).
// Cuándo usarlo: debajo de una cifra de KPI, en una fila de tabla resumen.
// Ejemplo
//   <Delta v={12.3} />                         ▲ +12.3%        (verde)
//   <Delta v={-40} kind="money" />             ▼ -$40.00       (rojo)
//   <Delta v={5.2} kind="money" inverse />     ▲ +$5.20        (rojo: el costo subió)
//   <Delta v={1.2} kind="pt" />                ▲ +1.2 pt
//   <Delta v={null} />                         — (nada)
// ─────────────────────────────────────────────────────────────────────────────
// ── Mapa del módulo (FD · 6-dic-2026) ──
// Usa: icons.jsx, ui/format.js, ui/useUiLang.js
// Estilos: ui/ui.css
// Lo usan: ui/index.js
import Icon from "../icons.jsx";
import { deltaTone, fmtDelta, isNum } from "./format.js";
import { cx, useUiLang } from "./useUiLang.js";
import "./ui.css";

/**
 * @param {object} props
 * @param {number|string|null|undefined} props.v Cambio (en puntos de % si `kind` es "pct"; en dólares si "money"). Ausente → no pinta nada.
 * @param {"pct"|"money"|"pt"|"int"} [props.kind="pct"]
 * @param {boolean} [props.inverse=false] Bajar es bueno (costos, atrasos).
 * @param {string} [props.cur="usd"]
 * @param {boolean} [props.dim=false]
 * @param {string} [props.className]
 * @returns {JSX.Element|null}
 */
export default function Delta({ v, kind = "pct", inverse = false, cur = "usd", dim = false, className }) {
  const { lang, t } = useUiLang();
  if (!isNum(v)) return null;
  const n = Number(v);
  const text = fmtDelta(n, { kind, lang, cur });
  const tone = deltaTone(n, { inverse });
  const sr = n === 0 ? t("adm.ux.flat") : t(n > 0 ? "adm.ux.up" : "adm.ux.down", { v: text });
  return (
    <span className={cx("ux-delta", tone, dim && "ux-dim", className)}>
      {n !== 0 && <Icon name={n > 0 ? "trendUp" : "trendDown"} size={12} strokeWidth={2.4} />}
      <span aria-hidden="true">{text}</span>
      <span className="ux-sr">{sr}</span>
    </span>
  );
}
