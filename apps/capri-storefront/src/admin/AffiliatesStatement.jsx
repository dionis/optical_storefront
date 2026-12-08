// Dónde se usa: Estado mensual de la tienda (StoreMonthStatement.jsx, pestaña «Estado»), SOLO cuando la tienda elegida es la tienda en línea. F19 (7-dic-2026).
// El bloque «Afiliados»: comisión devengada en el período (la misma que ya cuenta la cascada como comisión de promotores), pagado en el período, pendiente al
// cierre, fallidos y la lista por afiliada. Cada cifra abre la ventana de detalle estándar con una fila por afiliada; la suma ES la cifra, al centavo, o la
// ventana dice «sin desglose» y por qué. El bloque NO cambia la cascada ni suma nada a la utilidad: es una lectura de lo que dio el servidor.
// Lee: `affiliates` dentro de GET /admin/store-costs/statement (SPEC S7) — { accrued, paid, pending, failed, rows:[{ seller_id, name, code, accrued, paid, pending, failed }] }
//      en centavos (`*_cents`) o dólares; si el servidor aún no lo manda se dice, no se inventa.
// Escribe: nada
// Usa: adminPayouts.js (centsOf), detail/StatKpi.jsx, ui/index.js
// Lo usan: StoreMonthStatement.jsx
// Estilos: f19-payouts.css
import { Money, exactly } from "./ui/index.js";
import { centsOf } from "./adminPayouts.js";
import { listSpec } from "./detail/StatKpi.jsx";
import "./f19-payouts.css";

const KINDS = ["accrued", "paid", "pending", "failed"];

/** Lee el bloque: `null` si no viene. Cada afiliada con sus cuatro cifras (null donde el servidor no la mandó: nunca un cero inventado). */
export function readAffiliates(a) {
  if (!a || typeof a !== "object") return null;
  const rows = (Array.isArray(a.rows) ? a.rows : Array.isArray(a.by_affiliate) ? a.by_affiliate : []).map((r, i) => ({
    id: String(r.seller_id ?? r.id ?? `a${i}`), name: String(r.name ?? r.seller_name ?? "—"), code: String(r.code ?? ""),
    accrued: centsOf(r, "accrued"), paid: centsOf(r, "paid"), pending: centsOf(r, "pending"), failed: centsOf(r, "failed"),
  }));
  const total = Object.fromEntries(KINDS.map((k) => [k, centsOf(a, k)]));
  return { total, rows };
}

/** ¿Suman las filas la cifra, al centavo? (en centavos enteros) */
export const rowsAdd = (rows, kind, total) => total != null && rows.every((r) => r[kind] != null) && exactly(rows.map((r) => r[kind] / 100), total / 100).ok;

export default function AffiliatesStatement({ raw, dt, t, ctx }) {
  const a = readAffiliates(raw);
  if (!a) return <section className="sms-block f19-stmt" data-testid="sms-affiliates"><p className="sms-empty" data-testid="sms-affiliates-missing">{t("adm.f19.stmt.missing")}</p></section>;
  const cents = (c) => (c == null ? null : c / 100);
  const card = (kind) => {
    const total = a.total[kind];
    const ok = rowsAdd(a.rows, kind, total);
    const label = t(`adm.f19.stmt.${kind}`);
    return dt.card(listSpec({
      id: `aff-${kind}`, icon: kind === "failed" ? "alert" : "wallet", title: label, figure: <Money v={cents(total)} />, raw: cents(total), tone: kind === "failed" && total ? "neg" : undefined,
      context: ctx, how: t(`adm.f19.stmt.how.${kind}`),
      cols: [
        { key: "n", label: t("adm.f19.col.affiliate"), cell: (r) => <b>{r.name}</b> },
        { key: "c", label: t("adm.sel.code"), cell: (r) => r.code || "—" },
        { key: "v", label, align: "r", cell: (r) => <Money v={cents(r[kind])} /> },
      ],
      rows: a.rows, figures: a.rows.map((r) => cents(r[kind])), partial: !ok, why: t("adm.f19.stmt.noMatch"), rowKey: (r) => r.id,
      listTitle: t("adm.f19.stmt.perAff"), emptyTitle: t("adm.f19.stmt.none"),
    }));
  };
  const mism = KINDS.filter((k) => a.total[k] != null && !rowsAdd(a.rows, k, a.total[k]));
  return (
    <section className="sms-block f19-stmt" aria-labelledby="sms-aff" data-testid="sms-affiliates">
      <div className="sms-block-head"><div><h3 id="sms-aff">{t("adm.f19.stmt.title")}</h3><p>{t("adm.f19.stmt.sub")}</p></div></div>
      <div className="f19-stmt-kpis">
        {KINDS.map((k) => (
          <button key={k} type="button" className={`f19-kpi ${k === "failed" && a.total.failed ? "bad" : ""}`} onClick={card(k).onOpen} data-testid={`aff-kpi-${k}`} aria-haspopup="dialog">
            <small>{t(`adm.f19.stmt.${k}`)}</small>
            <b className="num"><Money v={cents(a.total[k])} /></b>
          </button>
        ))}
      </div>
      {mism.length > 0 && <p className="f19-err" role="alert" data-testid="aff-mismatch">{t("adm.f19.stmt.noMatch")}</p>}
      {a.rows.length === 0 ? <p className="sms-empty">{t("adm.f19.stmt.none")}</p> : (
        <table className="adm-table responsive f19-table" data-testid="aff-rows">
          <thead><tr><th>{t("adm.f19.col.affiliate")}</th>{KINDS.map((k) => <th key={k} className="r">{t(`adm.f19.stmt.${k}`)}</th>)}</tr></thead>
          <tbody>
            {a.rows.map((r) => (
              <tr key={r.id} data-testid="aff-row">
                <td data-label={t("adm.f19.col.affiliate")}><b>{r.name}</b>{r.code ? <span className="muted"> · {r.code}</span> : null}</td>
                {KINDS.map((k) => <td key={k} className="r" data-label={t(`adm.f19.stmt.${k}`)}><Money v={cents(r[k])} /></td>)}
              </tr>
            ))}
          </tbody>
          <tfoot><tr><td data-label={t("adm.f19.stmt.total")}><b>{t("adm.f19.stmt.total")}</b></td>{KINDS.map((k) => <td key={k} className="r" data-label={t(`adm.f19.stmt.${k}`)}><Money v={cents(a.total[k])} /></td>)}</tr></tfoot>
        </table>
      )}
    </section>
  );
}
