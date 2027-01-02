// «Desglose del costo» (T18). UN solo componente para todas las pantallas del panel:
// botón accesible + modal. Dos modos:
//   · orden  (orderId): GET /admin/costing/orders/:id → líneas exactas (concepto, de
//     dónde sale, cant.×unitario, importe), subtotal «Costo de lo vendido» y la cascada.
//   · agregado (from/to/store): GET /admin/costing/summary → composición por tipo
//     (montura, lente, fotocromático, AR, laboratorio, otros) y cada pedido.
// F12: `CostBreakdownBody` es el cuerpo sin ventana (lo reutiliza la ventana de detalle del Ejecutivo, con `strict` = sin desglose si no suma).
// Aquí no se calcula nada contable: se presentan las partes que manda el servidor
// (`waterfall`, `cogs_by_type`) y se avisa si no suman lo que la pantalla muestra.
// F4: la cascada es la ÚNICA del panel (ui/Waterfall.jsx, nombres `adm.wf.*`): la misma que ven Estado mensual,
// Resultado por tienda y Rentabilidad. `Cascade` queda como envoltorio para quien ya lo importaba.
// ── Mapa del módulo (FD · 6-dic-2026) ──
// Lee: GET /admin/costing/orders/:id, /admin/costing/summary (rutas detectadas en el código; las de lectura pasan por
//      useAdminQuery/adminCache)
// Usa: adminCosting.js, adminOrders.js, ui/index.js, i18n/LanguageContext.jsx
// Estilos: cost-breakdown.css
// Lo usan: Costs.jsx, ExecutiveCosts.jsx, ExecutiveHub.jsx, detail/bodies/ExecBodies.jsx, OrdersTab.jsx, SaleDetailPanel.jsx, SalesBoard.jsx,
//          StoreAccounts.jsx, StoreCosts.jsx y 2 más
import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { useLang } from "../i18n/LanguageContext.jsx";
import { fetchOrderCost, fetchCostSummary } from "./adminCosting.js";
import { money } from "./adminOrders.js";
import { Waterfall } from "./ui/index.js";
import "./cost-breakdown.css";
import { STORE_MARK_CSS, marksFor, storeMarkHtml } from "./print/storeMark.js";

const TYPES = ["frame", "lens", "photo", "ar", "lab", "per_sale", "other"];
const r2 = (v) => Math.round((Number(v) || 0) * 100) / 100;

/**
 * La cuenta completa del pedido o de la ventana: la cascada ÚNICA del panel (ui/Waterfall.jsx), los mismos
 * nombres y el mismo orden que Estado mensual, Resultado por tienda y Rentabilidad. `m` y `t` se aceptan por
 * compatibilidad con quien ya llamaba a `Cascade`; el formato y los nombres salen de ui/.
 */
export function Cascade({ w, t }) {
  if (!w) return null;
  return <Waterfall columns={[{ key: "w", label: t("adm.cb.amount"), w }]} caption={t("adm.cb.cascade")} testid="cb-cascade" className="cb-cascade" />;
}

function OrderBody({ d, m, t, onDefine, expected }) {
  const lines = (d.lines || []).filter((l) => l.group === "material" || l.group === "manual");
  const sum = r2(lines.reduce((a, l) => a + (Number(l.subtotal) || 0), 0));
  const cogs = d.waterfall ? r2(d.waterfall.cogs) : sum;
  const off = expected != null && Math.abs(r2(expected) - cogs) > 0.005;
  const skipped = d.skipped_for_store || [];
  return (
    <>
      {d.store && <p className="cb-store" data-testid="cb-store">{t("adm.cb.store")}: <strong>{d.store.code} · {d.store.name}</strong></p>}
      <table className="cb-table" data-testid="cb-lines">
        <thead><tr><th>{t("adm.cb.concept")}</th><th>{t("adm.cb.source")}</th><th className="r">{t("adm.cb.qtyUnit")}</th><th className="r">{t("adm.cb.amount")}</th></tr></thead>
        <tbody>
          {lines.map((l) => {
            const undef = l.basis_code === "undefined" || l.missing;
            return (
              <tr key={l.key} className={undef ? "undef" : ""} data-testid="cb-line">
                <td data-label={t("adm.cb.concept")}>{l.label}</td>
                <td data-label={t("adm.cb.source")}>{undef ? <span className="cb-amber">{t("adm.cb.undefined")}</span> : (t(`adm.cb.basis.${l.basis_code}`) !== `adm.cb.basis.${l.basis_code}` ? t(`adm.cb.basis.${l.basis_code}`) : l.basis)}{l.basis_ref ? <small> {l.basis_ref}</small> : null}
                  {undef && onDefine && <button type="button" className="adm-btn-link" onClick={onDefine}>{t("adm.cb.define")}</button>}</td>
                <td className="r num" data-label={t("adm.cb.qtyUnit")}>{l.qty ?? 1} × {m(l.unit ?? l.amount)}</td>
                <td className="r num" data-label={t("adm.cb.amount")}>{m(l.subtotal)}</td>
              </tr>
            );
          })}
        </tbody>
        <tfoot><tr className="strong"><td colSpan={3}>{t("adm.cb.cogsTotal")}</td><td className="r num" data-testid="cb-cogs">{m(cogs)}</td></tr></tfoot>
      </table>
      {off && <p className="cb-warn" role="alert">{t("adm.cb.mismatch", { shown: m(expected), real: m(cogs) })}</p>}
      <Cascade w={d.waterfall} m={m} t={t} />
      {skipped.length > 0 && (
        <details className="cb-skipped" data-testid="cb-skipped">
          <summary>{t("adm.cb.skipped", { n: skipped.length })}{d.store ? ` · ${d.store.code}` : ""}</summary>
          <ul>
            {skipped.map((x) => {
              const k = `adm.cb.reason.${x.reason}`;
              return <li key={x.key}>{x.label}{x.amount ? ` (${m(x.amount)})` : ""} — {t(k) !== k ? t(k) : x.reason_text}</li>;
            })}
          </ul>
        </details>
      )}
    </>
  );
}

function AggBody({ d, m, t, onOrder, expected, strict = false }) {
  // The server sends [{type, amount}]; a keyed object is accepted too.
  const raw = d.cogs_by_type || {};
  const byType = Array.isArray(raw) ? Object.fromEntries(raw.map((r) => [r.type, r.amount])) : raw;
  const total = r2(d.waterfall?.cogs ?? TYPES.reduce((a, k) => a + (Number(byType[k]) || 0), 0));
  const sumTypes = r2(TYPES.reduce((a, k) => a + (Number(byType[k]) || 0), 0));
  const off = expected != null && Math.abs(r2(expected) - total) > 0.005;
  const orders = (d.orders || []).filter((o) => Number(o.cogs) > 0 || o.cogs === 0);
  // F12 (regla de exactitud): con `strict`, si el costo de la ventana no es el de la tarjeta (o las partes no lo suman) NO se pinta
  // un desglose aproximado: el aviso dice las dos cifras y la pantalla completa sigue disponible.
  if (strict && (off || Math.abs(sumTypes - total) > 0.005)) return <p className="cb-warn" role="alert" data-testid="cb-inexact">{off ? t("adm.cb.mismatch", { shown: m(expected), real: m(total) }) : t("adm.cb.typesGap", { v: m(total - sumTypes) })}</p>;
  return (
    <>
      <table className="cb-table" data-testid="cb-types">
        <thead><tr><th>{t("adm.cb.type")}</th><th className="r">{t("adm.cb.amount")}</th></tr></thead>
        <tbody>{TYPES.map((k) => <tr key={k}><td>{t(`adm.cb.type.${k}`)}</td><td className="r num">{m(byType[k] || 0)}</td></tr>)}</tbody>
        <tfoot><tr className="strong"><td>{t("adm.cb.cogsTotal")}</td><td className="r num" data-testid="cb-cogs">{m(total)}</td></tr></tfoot>
      </table>
      {Math.abs(sumTypes - total) > 0.005 && <p className="cb-warn" role="alert">{t("adm.cb.typesGap", { v: m(total - sumTypes) })}</p>}
      {off && <p className="cb-warn" role="alert">{t("adm.cb.mismatch", { shown: m(expected), real: m(total) })}</p>}
      <Cascade w={d.waterfall} m={m} t={t} />
      <table className="cb-table" data-testid="cb-orders">
        <caption>{t("adm.cb.byOrder")}</caption>
        <thead><tr><th>{t("adm.cb.order")}</th><th className="r">{t("adm.cb.cost")}</th></tr></thead>
        <tbody>{orders.map((o) => (
          <tr key={o.id}><td><button type="button" className="adm-btn-link" onClick={() => onOrder(o.id)}>#{o.display_id ?? o.id}</button></td><td className="r num">{m(o.cogs)}</td></tr>
        ))}</tbody>
      </table>
    </>
  );
}

/**
 * El CUERPO del desglose (sin ventana): lo usan `CostBreakdownModal` y la ventana de detalle del Ejecutivo (ui/DetailModal).
 * Props: orderId (un pedido) o from/to/store/seller (la ventana entera), expected (la cifra de la tarjeta: si no coincide con
 * la del servidor, aviso; con `strict`, sin desglose), onDefine, onTitle(display_id|null) (para que la ventana rotule el pedido).
 * Con la ventana entera, pulsar un pedido lo abre y «Volver» regresa.
 */
export function CostBreakdownBody({ orderId, from, to, store, seller, expected, strict = false, onDefine, onTitle }) {
  const { t, lang } = useLang();
  const m = (v) => money(Number(v) || 0, "usd", lang);
  const [sel, setSel] = useState(orderId || null);
  const [st, setSt] = useState({ s: "loading" });
  useEffect(() => {
    let on = true;
    setSt({ s: "loading" });
    const p = sel ? fetchOrderCost(sel) : fetchCostSummary({ from, to, store, seller });
    p.then((d) => on && setSt({ s: "ok", d })).catch(() => on && setSt({ s: "error" }));
    return () => { on = false; };
  }, [sel, from, to, store, seller]);
  useEffect(() => { if (onTitle) onTitle(sel && st.d?.display_id ? st.d.display_id : null); }, [sel, st, onTitle]);
  const exp = sel === orderId ? expected : null;
  return (
    <>
      {sel && !orderId && <button type="button" className="adm-btn ghost cb-back" onClick={() => setSel(null)}>{t("adm.cb.back")}</button>}
      {st.s === "loading" && <p>{t("adm.brk.loading")}</p>}
      {st.s === "error" && <p className="cb-warn">{t("adm.brk.loadFailed")}</p>}
      {st.s === "ok" && (sel ? <OrderBody d={st.d} m={m} t={t} onDefine={onDefine} expected={exp} /> : <AggBody d={st.d} m={m} t={t} onOrder={setSel} expected={expected} strict={strict} />)}
    </>
  );
}

/** Cuerpo de la ventana «Costo de lo vendido» de Rentabilidad y de Costos del Ejecutivo (F15): `CostBreakdownBody` estricto (sin desglose si no suma). */
export function CogsBody({ ex, ...p }) { return <CostBreakdownBody {...p} strict />; }

/**
 * Componente React `CostBreakdownModal`. Props: orderId, from, to, store, seller, expected, title, onClose,
 * onDefine. El contexto, los datos y las reglas están en la cabecera de este archivo.
 */
export function CostBreakdownModal({ orderId, from, to, store, seller, expected, title, onClose, onDefine }) {
  const { t } = useLang();
  const [shown, setShown] = useState(null);
  useEffect(() => {
    const k = (e) => { if (e.key === "Escape") onClose(); };
    document.addEventListener("keydown", k);
    return () => document.removeEventListener("keydown", k);
  }, [onClose]);
  return createPortal(
    <div className="cb-wrap">
      <div className="cb-backdrop" onClick={onClose} />
      <div className="cb-panel" role="dialog" aria-modal="true" aria-label={title || t("adm.cb.title")} data-testid="cost-breakdown">
        {/* F26: al imprimir, arriba va el color de la tienda del desglose (o de todas); en pantalla no se ve. */}
        <style>{STORE_MARK_CSS}</style>
        <div className="cb-printmark" dangerouslySetInnerHTML={{ __html: storeMarkHtml(marksFor(store || undefined)) }} />
        <header className="cb-head">
          <div><h3>{title || t("adm.cb.title")}{shown ? ` · #${shown}` : ""}</h3><small>{t("adm.cb.sub")}</small></div>
          <div className="cb-actions">
            <button type="button" className="adm-btn ghost" onClick={() => window.print()}>{t("adm.cb.print")}</button>
            <button type="button" className="adm-btn ghost" onClick={onClose} aria-label={t("adm.brk.close")}>×</button>
          </div>
        </header>
        <div className="cb-body">
          <CostBreakdownBody orderId={orderId} from={from} to={to} store={store} seller={seller} expected={expected} onDefine={onDefine} onTitle={setShown} />
        </div>
      </div>
    </div>,
    document.body,
  );
}

/** Botón accesible con el importe del costo; abre el desglose. `children` = cómo se pinta el importe. */
export default function CostBreakdown({ orderId, from, to, store, seller, expected, title, onDefine, children, className = "" }) {
  const { t } = useLang();
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" className={`cb-trigger ${className}`} onClick={(e) => { e.stopPropagation(); setOpen(true); }} aria-haspopup="dialog" title={t("adm.cb.open")} aria-label={`${t("adm.cb.open")}: ${typeof children === "string" ? children : ""}`}>
        {children}
      </button>
      {open && <CostBreakdownModal orderId={orderId} from={from} to={to} store={store} seller={seller} expected={expected} title={title} onDefine={onDefine} onClose={() => setOpen(false)} />}
    </>
  );
}
