// ─────────────────────────────────────────────────────────────────────────────────────────────
// detail/StatKpi.jsx — tarjeta «cost-kpi» que abre la ventana de detalle común + el armado de su ventana por persona (F13b).
//
// ── Mapa del módulo ──
// Qué es: Vendedores y Referidos pintan sus cifras con la tarjeta `.cost-kpi` (no con KpiCard). `StatKpi` es esa misma tarjeta, pero
//   con el indicio «ver detalle» y `aria-haspopup`, y `peopleCard` arma su ventana: una fila por persona (nombre, código, valor) cuya
//   suma ES la cifra de la tarjeta (regla de exactitud: Total = cifra, o «sin desglose»).
//   F15: `listCard(dt, o)` es la forma GENÉRICA de «tarjeta con una lista de filas que suma la cifra» (o cuyo conteo es el nº de filas) y
//   `formulaCard(dt, o)` la de «una cuenta» (utilidad = ingresos − costo − gastos; % = a ÷ b); `plainCard(dt, o)` abre la ventana sin desglose
//   y con su porqué. `peopleCard` es `listCard` con las columnas de una persona. Una sola forma por familia de tarjeta.
// Lo usan: Sellers.jsx, Referrals.jsx, PosApprovals.jsx, PosSales.jsx, CashDeposits.jsx, DiscountsVoids.jsx, Journal.jsx, ExecutiveCosts.jsx,
//   ReferralDetailPanel.jsx, StoreStatus.jsx, SalesBoard.jsx, FinanceReport.jsx, Costs.jsx · Usa: detail/DetailHost.jsx (useDetail), detail/registry.jsx (BODY.rows, BODY.formula), ui (Money)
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
 * `listCard(dt, o)` → props `{ onOpen }` de la tarjeta (F15). La ventana es «lite»: no lee nada del servidor. `o`: id, icon, title (rótulo de la cifra),
 * figure (la cifra tal como se ve en la tarjeta), tone, context («tienda · período · fechas (hora de Texas)», ver `detailContext`), how («Cómo se
 * calcula»), full ({tab, params} | {label, run}; solo si lleva a OTRA pantalla útil), over (true dentro de una ficha), cols ([{key, label, align?,
 * cell(row)}]; la última lleva la cifra), rows, figures (la cifra de cada fila: su suma ES `raw`), raw (la cifra de la tarjeta, número), count
 * (clave de plural: la cifra es un CONTEO y el Total una celda «Total · 14 ventas»), listTitle, emptyTitle, rowKey, why (porqué no hay desglose si no
 * cuadra) y partial (la lista no está entera en memoria: sin desglose). Total = cifra al centavo o aviso estándar (regla de exactitud).
 */
export function listCard(dt, o) { return dt.card(listSpec(o)); }

/**
 * `listSpec(o)` → la especificación de `dt.card` de `listCard` (F15), para quien arma la tarjeta con su propio ayudante (Estado de tienda: `count`).
 * Mismos campos que `listCard` más `delta`, `hint`, `foot` (un dato más en la fila Total de un conteo) y `note` (aviso sobre la tabla).
 */
export function listSpec({ id, icon, title, figure, delta, hint, tone, context, how, full, over, cols, rows, figures, raw, count, listTitle, emptyTitle, rowKey, why, partial, foot, note }) {
  const spec = {
    id, lite: true, icon, title, figure, delta, hint, tone, context, how, full, over, why, Body: BODY.rows,
    bodyProps: { cols, rows, figures, raw, count, title: listTitle, emptyTitle, rowKey, why, partial, foot, note },
  };
  // Sin claves indefinidas: quien la mezcla con `{ ...spec }` (Estado de tienda) no pierde su `id`, `title` ni `figure`.
  return Object.fromEntries(Object.entries(spec).filter(([, v]) => v !== undefined));
}

/**
 * `formulaCard(dt, o)` (F15): una cifra que es una CUENTA, no una suma de filas. `o`: los mismos de la ventana (id, icon, title, figure, tone, context,
 * how, full, over, why) más `lines` ([{id, label, op, value}]), `result` ({label, value}), `ok` (la pantalla comprobó que la cuenta da la cifra) y
 * `formulaTitle`. Se pinta con `dm-formula`; si `ok` es falso, aviso estándar con `why`.
 */
export function formulaCard(dt, { id, icon, title, figure, delta, hint, tone, context, how, full, over, why, lines, result, ok, formulaTitle }) {
  return dt.card({ id, lite: true, icon, title, figure, delta, hint, tone, context, how, full, over, why, Body: BODY.formula, bodyProps: { title: formulaTitle, lines, result, ok, why } });
}

/** `plainCard(dt, o)` (F15): la ventana de una cifra SIN desglose: cifra, contexto, «Cómo se calcula», `why` (el porqué) y pantalla completa. */
export function plainCard(dt, { id, icon, title, figure, delta, hint, tone, context, how, full, over, why }) {
  return dt.card({ id, lite: true, icon, title, figure, delta, hint, tone, context, how, full, over, why });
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
  return listCard(dt, { id, icon, title, figure, tone, context, how, full, cols, rows, figures: rows.map(pick), raw, count: money ? undefined : count, listTitle, emptyTitle, rowKey: (r) => r.id });
}
