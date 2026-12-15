// Las piezas que pintan lo que arma `accountingModel.js` dentro de la ventana de contabilidad (F21 · P2): la tabla de filas (rubro a rubro), la
// tabla mes a mes, las ventas una a una (con paginación), la relación con los acordeones y el documento impreso («Estado completo»).
// Aquí no se suma nada que no sea una comprobación visible: las cifras llegan del servidor y el modelo ordena y avisa si algo no cuadra.
// ── Mapa del módulo (F21) ──
// Usa: accountingModel.js, ui/DetailModal.jsx, adminOrders.js
// Estilos: pnl-account.css
// Lo usan: PnlBreakdown.jsx
import { accordionTable, monthTable, ordersView } from "./accountingModel.js";
import { DetailPager } from "./ui/DetailModal.jsx";

/** El valor de una fila: «—» sin dato; con signo («− », «= ») delante. */
const cell = (r, m) => (r.value === null || r.value === undefined ? "—" : `${r.sign || ""}${m(r.value)}`);

/**
 * La tabla de filas de una pestaña. `totalId` = la fila que cierra la cuenta (lleva data-testid="dm-total"; con `ids` en false no, para el
 * documento impreso). `onTab(tab)` hace de enlace en las filas que dicen qué pestaña las explica.
 */
export function RowsTable({ rows, m, totalId = null, testid = "dm-total", focusLine = null, onTab = null, tabLabel = (k) => k, caption = null, rowTid = "acc-row", onAction = null, actionLabel = "" }) {
  return (
    <table className="acc-tbl" data-testid="acc-rows">
      {caption ? <caption className="sr-only">{caption}</caption> : null}
      <tbody>
        {rows.map((r) => (
          <tr key={r.id} className={`k-${r.kind} l${r.lvl ?? 0}${focusLine && r.line === focusLine ? " focus" : ""}`} data-row={r.id} data-kind={r.kind} data-testid={r.id === totalId ? testid : rowTid} data-line={r.line || undefined}>
            <th scope="row" colSpan={r.kind === "section" ? 2 : 1}>
              <span>{r.label}</span>
              {r.src ? <small>{r.src}</small> : null}
              {r.kind === "warn" && onAction ? <button type="button" className="acc-go acc-screen" data-testid="acc-salaries-link" onClick={() => onAction(r.action)}>{actionLabel}</button> : null}
              {onTab && r.tab && r.kind !== "section" ? <button type="button" className="acc-go acc-screen" onClick={() => onTab(r.tab)}>{tabLabel(r.tab)}</button> : null}
            </th>
            {r.kind !== "section" && <td className={`num${r.value !== null && r.value < 0 ? " neg" : ""}`}>{r.kind === "warn" ? "" : cell(r, m)}</td>}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/** Mes a mes de un intervalo: una fila por mes y el total del período; avisa (chip) si los meses no suman el total. */
export function MonthTableView({ b, m, t, withId = true }) {
  const mt = monthTable(b);
  if (!mt) return null;
  return (
    <div className="acc-block" data-testid={withId ? "acc-months" : undefined}>
      <h4>{t("adm.f21.months")}</h4>
      <div className="acc-scroll">
        <table className="acc-tbl cols">
          <thead><tr><th scope="col">{t("adm.f21.month")}</th>{mt.cols.map((c) => <th key={c.k} scope="col">{t(c.label)}</th>)}<th scope="col">{t("adm.wf.breakEven")}</th></tr></thead>
          <tbody>
            {mt.rows.map((r) => <tr key={r.month} data-month={r.month}><th scope="row">{r.month}</th>{mt.cols.map((c) => <td key={c.k} className="num">{r.cells[c.k] === null ? "—" : m(r.cells[c.k])}</td>)}<td className="num">{r.breakEven === null ? "—" : m(r.breakEven)}</td></tr>)}
          </tbody>
          <tfoot>
            <tr data-testid={withId ? "acc-months-total" : undefined}><th scope="row">{t("adm.f21.periodTotal")}</th>{mt.cols.map((c) => <td key={c.k} className="num">{mt.total[c.k] === null ? "—" : m(mt.total[c.k])}</td>)}<td className="num">{mt.breakEven === null ? "—" : m(mt.breakEven)}</td></tr>
          </tfoot>
        </table>
      </div>
      {!mt.ok && <p className="acc-note"><span className="acc-chip">{t("adm.f21.adjust")}</span> {t("adm.f21.months.gap")}</p>}
    </div>
  );
}

/** Ventas una a una (50 por página) con subtotales y el «resto» si la lista viene cortada. Sin lista → nada. */
export function OrdersList({ b, m, t, offset, onOffset, paged = true, label = (k) => k }) {
  const ov = ordersView(b, offset);
  if (!ov) return null;
  const rows = paged ? ov.page : ov.all;
  const cols = ov.cols;
  return (
    <div className="acc-block" data-testid={paged ? "acc-orders" : undefined}>
      <h4>{t("adm.f21.orders", { n: ov.count })}</h4>
      <div className="acc-scroll">
        <table className="acc-tbl cols">
          <thead><tr><th scope="col">{t("adm.f21.orders.sale")}</th><th scope="col">{t("adm.f21.orders.date")}</th><th scope="col">{t("adm.f21.orders.seller")}</th>{cols.map((k) => <th key={k} scope="col">{t(`adm.f21.orders.${k}`)}</th>)}</tr></thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id} data-order={r.id} className={r.kind === "refund" ? "refund" : undefined}>
                <th scope="row">{r.number ?? "—"}{r.kind === "refund" ? <small>{t("adm.f21.orders.refund")}</small> : null}</th>
                <td>{String(r.date || "").slice(0, 16)}{r.channel === "web" ? ` · ${t("adm.brk.sales.web")}` : ""}</td>
                <td>{r.seller_code || "—"}</td>
                {cols.map((k) => <td key={k} className={`num${Number(r[k]) < 0 ? " neg" : ""}`}>{m(r[k])}</td>)}
              </tr>
            ))}
          </tbody>
          <tfoot>
            {ov.restN > 0 || ov.truncated || !ov.ok ? (
              <tr data-testid={paged ? "acc-orders-rest" : undefined}><th scope="row" colSpan={3}>{t("adm.f21.orders.rest", { n: ov.restN })} <span className="acc-chip">{t("adm.f21.adjust")}</span></th>{cols.map((k) => <td key={k} className="num">{ov.rest ? m(ov.rest[k] / 100) : "—"}</td>)}</tr>
            ) : null}
            <tr data-testid={paged ? "acc-orders-total" : undefined}><th scope="row" colSpan={3}>{t("adm.f21.orders.total")}</th>{cols.map((k) => <td key={k} className="num">{ov.totals ? m(ov.totals[k] / 100) : m(ov.shown[k] / 100)}</td>)}</tr>
          </tfoot>
        </table>
      </div>
      {paged && <DetailPager offset={offset} shown={rows.length} total={ov.all.length} onChange={onOffset} />}
      {ov.voided ? <p className="acc-note">{t("adm.f21.orders.voided", { n: ov.voided })}</p> : null}
      {label ? null : null}
    </div>
  );
}

/** «Cómo se relaciona con los acordeones»: lo configurado y lo cargado de cada acordeón, qué línea lo recibe y lo que no está en ninguno. */
export function AccordionRelation({ b, m, t, onLine }) {
  const at = accordionTable(b);
  if (!at) return null;
  return (
    <div className="acc-block" data-testid="acc-relation">
      <h4>{t("adm.f21.rel.title")}</h4>
      <p className="acc-note">{t("adm.f21.rel.lead")}</p>
      <div className="acc-scroll">
        <table className="acc-tbl cols">
          <thead><tr><th scope="col">{t("adm.f21.rel.acc")}</th><th scope="col">{t("adm.f21.configured")}</th><th scope="col">{t("adm.f21.charged")}</th><th scope="col">{t("adm.f21.rel.line")}</th></tr></thead>
          <tbody>
            {at.rows.map((r) => (
              <tr key={r.id} data-acc={r.id}>
                <th scope="row">{t(`adm.f21.acc.${r.id}.name`)}</th>
                <td className="num">{r.configured === null ? "—" : `${m(r.configured)}${r.unit === "sale" ? ` ${t("adm.f21.perSale")}` : ""}`}</td>
                <td className="num">{r.charged === null ? "—" : m(r.charged)}</td>
                <td>{r.line ? <button type="button" className="acc-go" onClick={() => onLine?.(r.line)}>{t(`adm.f21.cascade.${r.line}`)}</button> : "—"}</td>
              </tr>
            ))}
            {at.out.map((r) => (
              <tr key={r.id} data-acc={`out:${r.id}`}>
                <th scope="row">{t(`adm.f21.out.${r.id}`)}<small>{t("adm.f21.out.none")}</small></th>
                <td className="num">—</td>
                <td className="num">{r.amount === null ? "—" : m(r.amount)}</td>
                <td>{r.line ? <button type="button" className="acc-go" onClick={() => onLine?.(r.line)}>{t(`adm.f21.cascade.${r.line}`)}</button> : "—"}</td>
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr><th scope="row" colSpan={2}>{t("adm.f21.rel.sum")}</th><td className="num">{m(at.sum)}</td><td className="num">{at.costs === null ? "—" : `= ${m(at.costs)}`}</td></tr>
          </tfoot>
        </table>
      </div>
      {at.gap !== 0 && <p className="acc-note"><span className="acc-chip">{t("adm.f21.adjust")}</span> {t("adm.f21.rel.gap", { v: m(at.gap / 100) })}</p>}
    </div>
  );
}

/** El documento que se imprime: «Estado completo» con todas las secciones abiertas, sin pestañas ni botones. Oculto en pantalla (CSS). */
export function PrintDoc({ header, rows, b, m, t, footer }) {
  return (
    <div className="acc-print" data-testid="acc-print" aria-hidden="true">
      <table className="pr-frame"><tbody><tr><td>
      <h1>{header.title}</h1>
      <p className="pr-meta">{header.items.map(([k, v]) => <span key={k}><b>{k}:</b> {v}</span>)}</p>
      <table data-testid="pr-rows"><tbody>
        {rows.map((r) => (
          <tr key={r.id} className={`k-${r.kind} l${r.lvl ?? 0}`} data-testid={r.id === "result" ? "pr-total" : undefined}>
            <th scope="row" colSpan={r.kind === "section" ? 2 : 1}><span>{r.label}</span>{r.src ? <small>{r.src}</small> : null}</th>
            {r.kind !== "section" && <td className="num">{r.kind === "warn" ? "" : cell(r, m)}</td>}
          </tr>
        ))}
      </tbody></table>
      <div className="cols"><MonthTableView b={b} m={m} t={t} withId={false} /></div>
      <div className="cols"><OrdersList b={b} m={m} t={t} offset={0} paged={false} /></div>
      </td></tr></tbody><tfoot><tr><td className="pr-foot">{footer}</td></tr></tfoot></table>
    </div>
  );
}
