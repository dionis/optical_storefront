// ─────────────────────────────────────────────────────────────────────────────────────────────
// detail/StatKpi.jsx — tarjeta «cost-kpi» que abre la ventana de detalle común + el armado de su ventana por persona (F13b).
//
// ── Mapa del módulo ──
// Qué es: Vendedores y Referidos pintan sus cifras con la tarjeta `.cost-kpi` (no con KpiCard). `StatKpi` es esa misma tarjeta, pero
//   con el indicio «ver detalle» y `aria-haspopup`, y `peopleCard` arma su ventana: una fila por persona (nombre, código, valor) cuya
//   suma ES la cifra de la tarjeta (regla de exactitud: Total = cifra, o «sin desglose»).
// Lo usan: Sellers.jsx, Referrals.jsx · Usa: detail/DetailHost.jsx (useDetail), detail/registry.jsx (BODY.rows), ui (Money)
// Datos de personas: solo los que la pantalla ya tiene en memoria; nada se guarda ni se envía.
// ─────────────────────────────────────────────────────────────────────────────────────────────
import { BODY } from "./registry.jsx";
import { Money } from "../ui/index.js";
import Icon from "../icons.jsx";

/**
 * Componente React `StatKpi`. Props: icon, label, tone ("", "bad", "good", "warn"), onOpen, children (la cifra y su línea de apoyo).
 * Si no hay `onOpen` se pinta como una tarjeta fija (sin botón).
 */
export function StatKpi({ icon, label, tone = "", onOpen, children }) {
  const inner = <><small><Icon name={icon} size={13} />{label}</small>{children}</>;
  const cls = `cost-kpi ${tone}`.trim();
  return onOpen
    ? <button type="button" className={`${cls} ux-openable`} data-open-key="1" aria-haspopup="dialog" onClick={onOpen}>{inner}<span className="ux-open-hint" aria-hidden="true"><Icon name="arrowUpRight" size={12} /></span></button>
    : <div className={cls}>{inner}</div>;
}

/**
 * `peopleCard(dt, o)` → props `{ onOpen }` de la tarjeta. `o`: id, icon, title (rótulo), figure (texto de la cifra), context, how, raw
 * (la cifra, número), rows (personas), pick (fila → valor numérico), money (true: dinero; false: conteo), count (clave plural del
 * conteo), tone, full ({tab, params} | {label, run}), t. La ventana es «lite»: no lee nada del servidor.
 */
export function peopleCard(dt, { id, icon, title, figure, context, how, raw, rows, pick, money = false, count, tone, full, t, listTitle, emptyTitle }) {
  const cols = [
    { key: "n", label: t("adm.sel.name"), cell: (r) => <b>{r.name}</b> },
    { key: "c", label: t("adm.sel.code"), cell: (r) => r.code || "—" },
    { key: "v", label: title, align: "r", cell: (r) => (money ? <Money v={pick(r)} /> : <span className="ux-num">{pick(r)}</span>) },
  ];
  return dt.card({
    id, lite: true, icon, title, figure, tone, context, how, full, Body: BODY.rows,
    bodyProps: { cols, rows, figures: rows.map(pick), raw, count: money ? undefined : count, title: listTitle, emptyTitle, rowKey: (r) => r.id },
  });
}
