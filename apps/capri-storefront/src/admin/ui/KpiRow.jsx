// ─────────────────────────────────────────────────────────────────────────────
// ui/KpiRow.jsx — la fila de tarjetas KPI: máximo 5 a la vista, el resto tras «Ver más».
//
// Para qué sirve: criterio premium nº 2 («la cifra que importa se ve en 2
// segundos; máx. 5 KPIs por fila»). Reparte las tarjetas en una cuadrícula que
// pasa de 5 columnas (escritorio) a 2 (móvil) sin scroll horizontal. Las
// tarjetas sobrantes quedan plegadas detrás de un botón «Ver N más»
// (`aria-expanded`), no se pierden.
// Cuándo usarlo: en lugar de armar a mano un `<div className="ex-kpis">`.
// Ejemplo
//   <KpiRow items={[
//     { label: "Ventas",    value: <Money v={s.sales} />,  delta: <Delta v={s.vs} /> },
//     { label: "Ganancia",  value: <Money v={s.profit} />, tone: "pos" },
//     { label: "Margen",    value: <Pct v={s.margin} /> },
//     { label: "Por cobrar", value: <Money v={s.balance} />, tone: "warn", onClick: () => go("pendingbalances") },
//     { label: "Ticket",    value: <Money v={s.ticket} /> },
//     { label: "Unidades",  value: s.units },               // la 6.ª queda tras «Ver más»
//   ]} loading={q.loading} dim={q.dim} />
// ─────────────────────────────────────────────────────────────────────────────
// ── Mapa del módulo (FD · 6-dic-2026) ──
// Usa: ui/KpiCard.jsx, ui/useUiLang.js
// Estilos: ui/ui.css
// Lo usan: ui/index.js
import { useId, useState } from "react";
import KpiCard from "./KpiCard.jsx";
import { cx, useUiLang } from "./useUiLang.js";
import "./ui.css";

/**
 * @param {object} props
 * @param {Array<object>} props.items Props de <KpiCard> de cada tarjeta, más `key` opcional (por defecto el índice).
 * @param {number} [props.max=5] Cuántas se ven sin pulsar «Ver más».
 * @param {boolean} [props.more=true] false = mostrar todas, sin botón.
 * @param {boolean} [props.dense=false] (F12) Rejilla compacta con TODAS visibles, sin «Ver más»: 6 por fila a ≥ 1280 px (4 si son 8 o menos), 4 de 1024 a 1279, 3 hasta 1023, 2 en teléfono. Pasa `dense` a cada tarjeta.
 * @param {boolean} [props.loading=false] Todas las tarjetas en carga (nunca ceros).
 * @param {boolean} [props.dim=false] Todas atenuadas (dato anterior).
 * @param {string} [props.label] Nombre accesible del grupo.
 * @param {string} [props.className]
 * @returns {JSX.Element}
 */
export default function KpiRow({ items, max = 5, more = true, dense = false, loading = false, dim = false, label, className }) {
  const { t } = useUiLang();
  const uid = useId();
  const [open, setOpen] = useState(false);
  const list = Array.isArray(items) ? items.filter(Boolean) : [];
  const fold = !dense && more && list.length > max;
  const shown = fold && !open ? list.slice(0, max) : list;
  return (
    <div className={className}>
      <div className={cx("ux-kpis", dense && "dense", loading && "is-loading")} role="group" aria-label={label} id={`${uid}-g`} style={dense ? { "--ux-kw": list.length > 8 ? 6 : 4 } : undefined}>
        {shown.map((it, i) => <KpiCard key={it.key ?? i} loading={loading} dim={dim} dense={dense} {...it} />)}
      </div>
      {fold && (
        <div className="ux-kpis-more">
          <button type="button" className="ux-btn" aria-expanded={open} aria-controls={`${uid}-g`} onClick={() => setOpen((o) => !o)}>
            {open ? t("adm.ux.seeLess") : t("adm.ux.seeMore", { n: list.length - max })}
          </button>
        </div>
      )}
    </div>
  );
}
