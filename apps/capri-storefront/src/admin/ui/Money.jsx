// ─────────────────────────────────────────────────────────────────────────────
// ui/Money.jsx — un importe en dólares, escrito siempre igual.
//
// Para qué sirve: sustituye a los 9 formateadores de dinero locales del panel
// (money() de AdminDashboard, fmt de charts, usd de FramesSection…). Usa
// `fmtMoney` (format.js → money() de adminOrders.js): «$1,234.50» en es y en en.
// Cifras tabulares (alinean en columna), tono semántico opcional y «—» cuando NO
// hay dato (un cero real se escribe «$0.00»; un valor ausente, nunca).
//
// Cuándo usarlo: en cualquier celda, KPI o frase con un importe. Para un texto
// plano (CSV, título del navegador) usa `fmtMoney` de format.js.
//
// Ejemplo
//   <Money v={1234.5} />                         $1,234.50
//   <Money v={-40} tone="auto" />                -$40.00 en rojo
//   <Money v={cents} cents sign />               +$123.45
//   <Money v={null} />                           —
//   <Money v={sales} dim={refreshing} />         atenuado mientras llega el dato nuevo
// ─────────────────────────────────────────────────────────────────────────────
// ── Mapa del módulo (FD · 6-dic-2026) ──
// Usa: ui/format.js, ui/useUiLang.js
// Estilos: ui/ui.css
// Lo usan: ui/index.js
import { fmtMoney, fmtMoneyCents, isNum } from "./format.js";
import { cx, useUiLang } from "./useUiLang.js";
import "./ui.css";

/**
 * @param {object} props
 * @param {number|string|null|undefined} props.v Importe. Ausente (null/undefined/""/NaN) → «—».
 * @param {string} [props.cur="usd"] Código de moneda.
 * @param {boolean} [props.cents=false] `v` viene en centavos (como `total_cents` de la API).
 * @param {boolean} [props.sign=false] «+» explícito en los positivos.
 * @param {"auto"|"pos"|"neg"|"warn"|"muted"|"none"} [props.tone="none"] Color: `auto` = verde si es positivo, rojo si es negativo.
 * @param {boolean} [props.dim=false] Atenuar (dato de la consulta anterior).
 * @param {string} [props.className]
 * @returns {JSX.Element}
 */
export default function Money({ v, cur = "usd", cents = false, sign = false, tone = "none", dim = false, className }) {
  const { lang, t } = useUiLang();
  const has = isNum(v);
  const text = cents ? fmtMoneyCents(v, { cur, lang, sign }) : fmtMoney(v, { cur, lang, sign });
  const n = has ? Number(v) : 0;
  const toneCls = tone === "auto" ? (n > 0 ? "pos" : n < 0 ? "neg" : "muted") : tone === "none" ? "" : tone;
  return (
    <span className={cx("ux-money", has ? toneCls : "na", dim && "dim", className)} title={has ? undefined : t("adm.ux.noData")} data-na={has ? undefined : "1"}>
      {text}
    </span>
  );
}
