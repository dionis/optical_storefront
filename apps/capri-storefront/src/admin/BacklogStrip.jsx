// Dónde se usa: arriba del Ejecutivo (ExecutiveHub.jsx), antes de la tira de
// KPI del período. Es la respuesta al problema del dueño: «el Ejecutivo da
// ceros el día 1 del mes aunque haya veinte pedidos atascados en el laboratorio
// desde octubre». La tira de KPI mide FLUJO (lo vendido en el período elegido) y
// eso está bien; esta franja mide SALDO VIVO —lo que hay pendiente AHORA, venga
// de cuando venga— y por eso NO sigue el período de la barra. Sí sigue el filtro
// de tienda (useStoreFilter), que es la misma pregunta hecha sobre otra tienda.
//
// Una sola lectura: GET /admin/pos/start-map?store= (backend lib/start-map.ts),
// la misma que ya usa WelcomeBriefing.jsx, ya acotada por rol en el SERVIDOR
// (un vendedor recibe sus cifras y los saldos de su tienda). Aquí no se decide
// ningún permiso: se pinta lo que llega. Campos consumidos: `pending`
// (in_lab.count/cents, to_deliver.count/balance_cents, on_street.count/cents,
// overdue_balances.count/cents, approvals, open_tills), `periods.yesterday` y
// `periods.today` (sales_cents, count) y `pending_truncated`.
//
// Cada cifra es un botón con el mismo contrato `go(tab, params)` de
// WelcomeBriefing, y con sus mismos destinos: laboratorio y por entregar →
// pedidos de la tienda; dinero en la calle y atrasados → cobros pendientes; por
// aprobar → aprobaciones; cajas abiertas → caja; ayer y hoy → el Ejecutivo con
// ese período (lo único que mueve la barra, y a propósito).
//
// Nada de ceros inútiles: un cero se pinta apagado y sin reclamar atención, y si
// TODO está en cero la franja se reduce a una línea tranquila que lo dice (es
// información buena, no un error) con las ventas de ayer y hoy al lado, que son
// las dos cifras que el dueño nombró. Esqueletos mientras carga; si la llamada
// falla, las cifras quedan en «—» y los botones siguen llevando a su pantalla.
//
// F12 (6-dic-2026): la franja es PRESENTACIÓN pura de la lectura que hace el Ejecutivo (`q` = useAdminQuery de start-map) y
// cada casilla abre su ventana de detalle (`onOpen(clave)`) en lugar de saltar de pantalla: la pantalla destino pasa a ser el
// botón «Abrir en pantalla completa» de esa ventana (detail/registry.jsx). Una fila de ≤ 64 px a partir de 1200 px de ancho de la
// franja; por debajo, cuatro columnas en dos filas (la etiqueta «Dinero en la calle» no cabe en una celda de 120 px).
// `nowCells` arma las ocho casillas UNA vez: las usan la franja y la cabecera de cada ventana (misma cifra, mismo texto).
//
//   <BacklogStrip q={startMapQuery} onOpen={(key) => open(key)} />
// ── Mapa del módulo (FD · 6-dic-2026 · F12) ──
// Usa: adminOrders.js, icons.jsx, i18n/LanguageContext.jsx
// Estilos: backlog-strip.css
// Lo usan: ExecutiveHub.jsx, detail/registry.jsx
import { useMemo } from "react";
import { useLang } from "../i18n/LanguageContext.jsx";
import Icon from "./icons.jsx";
import { money } from "./adminOrders.js";
import "./backlog-strip.css";

const cents = (c) => (Number(c) || 0) / 100;

/** Esqueleto de una celda mientras no hay respuesta. */
const Skel = ({ w = "60%" }) => <span className="adm-skel bl-skel" style={{ width: w }} aria-hidden="true" />;

/** Las ocho casillas de «Ahora mismo» y lo pendiente normalizado (a prueba de huecos: esta franja va ENCIMA de todo el Ejecutivo). */
export const NOW_KEYS = ["inLab", "toDeliver", "overdue", "onStreet", "toApprove", "openTills", "yesterday", "today"];
export function nowCells(data, { t, lang }) {
  const p = data?.pending;
  const b = (x) => ({ count: Number(x?.count) || 0, cents: Number(x?.cents) || 0, balance_cents: Number(x?.balance_cents) || 0 });
  const pend = p ? { in_lab: b(p.in_lab), to_deliver: b(p.to_deliver), on_street: b(p.on_street), overdue_balances: b(p.overdue_balances), approvals: Number(p.approvals) || 0, open_tills: Number(p.open_tills) || 0 } : null;
  const m = (c) => money(cents(c), "usd", lang);
  const sale = (k) => {
    const f = data?.periods?.[k];
    return { value: f ? m(f.sales_cents) : "—", sub: f ? t("adm.bl.sales", { n: f.count }) : "", zero: Boolean(f) && !f.count };
  };
  const yd = sale("yesterday");
  const td = sale("today");
  const none = t("adm.bl.none");
  const cell = (key, icon, label, value, sub, tone, zero, ref = false) => ({ key, icon, label, value, sub, tone, zero, how: `adm.bl.h.${key}`, ref, failed: ref ? !data : !pend });
  const cells = [
    cell("inLab", "lab", t("adm.bl.inLab"), pend ? String(pend.in_lab.count) : "—", pend ? (pend.in_lab.count ? t("adm.bl.worth", { v: m(pend.in_lab.cents) }) : none) : "", pend?.in_lab.count ? "info" : "", Boolean(pend) && !pend.in_lab.count),
    cell("toDeliver", "truck", t("adm.bl.toDeliver"), pend ? String(pend.to_deliver.count) : "—", pend ? (pend.to_deliver.count ? t("adm.bl.toCollect", { v: m(pend.to_deliver.balance_cents) }) : none) : "", pend?.to_deliver.count ? "info" : "", Boolean(pend) && !pend.to_deliver.count),
    cell("overdue", "alert", t("adm.bl.overdue"), pend ? m(pend.overdue_balances.cents) : "—", pend ? (pend.overdue_balances.count ? t("adm.bl.balances", { n: pend.overdue_balances.count }) : none) : "", pend?.overdue_balances.count ? "bad" : "", Boolean(pend) && !pend.overdue_balances.count),
    cell("onStreet", "dollar", t("adm.bl.onStreet"), pend ? m(pend.on_street.cents) : "—", pend ? (pend.on_street.count ? t("adm.bl.balances", { n: pend.on_street.count }) : none) : "", pend?.on_street.count ? "warn" : "", Boolean(pend) && !pend.on_street.count),
    cell("toApprove", "hand", t("adm.bl.toApprove"), pend ? String(pend.approvals) : "—", pend ? (pend.approvals ? t("adm.bl.requests", { n: pend.approvals }) : none) : "", pend?.approvals ? "warn" : "", Boolean(pend) && !pend.approvals),
    cell("openTills", "wallet", t("adm.bl.openTills"), pend ? String(pend.open_tills) : "—", pend ? (pend.open_tills ? t("adm.bl.tills", { n: pend.open_tills }) : t("adm.bl.cashClosed")) : "", pend?.open_tills ? "warn" : "", Boolean(pend) && !pend.open_tills),
    cell("yesterday", "history", t("adm.bl.yesterday"), yd.value, yd.sub, "ref", yd.zero, true),
    cell("today", "sales", t("adm.bl.today"), td.value, td.sub, "ref", td.zero, true),
  ];
  // Todo en cero = no hay NADA pendiente: información buena, la franja se reduce a una línea tranquila.
  const allClear = Boolean(pend) && !pend.in_lab.count && !pend.to_deliver.count && !pend.on_street.count && !pend.overdue_balances.count && !pend.approvals && !pend.open_tills;
  return { cells, pend, allClear };
}

/**
 * Casilla de la franja: icono, etiqueta, cifra y una línea de contexto, todo en un botón que abre su ventana de detalle
 * (mismo indicio «ver detalle» que las demás tarjetas). `zero` la apaga: un cero no debe reclamar atención.
 */
function Cell({ c, loading, onOpen, hint }) {
  const { t } = useLang();
  return (
    <div className={`bl-cell ${c.tone} ${c.zero ? "zero" : ""}`.replace(/\s+/g, " ").trim()}>
      <button type="button" className="bl-go ux-openable" onClick={() => onOpen(c.key)} title={hint} aria-haspopup="dialog" data-now={c.key}
        aria-label={t("adm.bl.cellAria", { label: c.label, value: c.failed ? "—" : c.value })}>
        <Icon name={c.icon} size={15} className="bl-ico" />
        <span className="bl-txt">
          <small>{c.label}</small>
          {loading ? <Skel /> : (
            <span className="bl-fig">
              <b>{c.failed ? "—" : c.value}</b>
              {!c.failed && c.sub && <i>{c.sub}</i>}
            </span>
          )}
        </span>
        <span className="ux-open-hint" aria-hidden="true"><Icon name="arrowUpRight" size={12} /></span>
      </button>
    </div>
  );
}

/**
 * Componente React `BacklogStrip`. Props: `q` (resultado de useAdminQuery sobre /admin/pos/start-map), `onOpen(clave)`.
 * El contexto, los datos y las reglas están en la cabecera de este archivo.
 */
export default function BacklogStrip({ q, onOpen }) {
  const { t, lang } = useLang();
  const data = q?.data || null;
  const failed = q?.status === "error";
  const loading = !data && !failed;
  const { cells, allClear } = useMemo(() => nowCells(data, { t, lang }), [data, t, lang]);
  const tag = (
    <span className="bl-tag" title={t("adm.bl.tagHint")}>
      <Icon name="zap" size={12} /> {t("adm.bl.tag")}
    </span>
  );

  if (allClear) {
    const yd = cells.find((c) => c.key === "yesterday");
    const td = cells.find((c) => c.key === "today");
    return (
      <div className="bl-strip clear adm-noprint" role="group" aria-label={t("adm.bl.aria")}>
        {tag}
        <span className="bl-clear"><Icon name="checkCircle" size={14} /> {t("adm.bl.clear")}</span>
        <span className="bl-minis">
          {[yd, td].map((c) => (
            <button key={c.key} type="button" className={`bl-mini ux-openable ${c.zero ? "zero" : ""}`} onClick={() => onOpen(c.key)} title={t(c.how)} aria-haspopup="dialog" data-now={c.key}>
              <small>{c.label}</small> <b>{c.value}</b>
            </button>
          ))}
        </span>
      </div>
    );
  }

  return (
    <div className={`bl-strip adm-noprint ${loading ? "busy" : ""}`} role="group" aria-label={t("adm.bl.aria")} aria-busy={loading || undefined}>
      {tag}
      <div className="bl-cells">
        {cells.map((c) => <Cell key={c.key} c={c} loading={loading} onOpen={onOpen} hint={t(c.how)} />)}
      </div>
      {failed && <span className="bl-note err">{t("adm.bl.error")}</span>}
      {data?.pending_truncated && <span className="bl-note">{t("adm.bl.partial")}</span>}
    </div>
  );
}
