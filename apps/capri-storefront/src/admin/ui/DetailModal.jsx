// ─────────────────────────────────────────────────────────────────────────────
// ui/DetailModal.jsx — la «ventana de detalle» estándar: toda tarjeta se abre (F12).
//
// Para qué sirve: una tarjeta de cifra (KpiCard, tarjeta de sección, casilla de «Ahora mismo»…) abre
// UNA ventana con el desglose exacto de ESA cifra, con la misma tienda y el mismo período que la pantalla.
// Es el único sitio donde se desplaza: la cabecera y el pie quedan fijos.
//   · Cabecera fija: icono + título de la tarjeta + la cifra grande tal como se ve en la tarjeta + variación
//     + línea de contexto («Op1 · Fry Family Clinic · Semana · 30 nov – 6 dic (hora de Texas)») + exportar + «×».
//   · Cuerpo con desplazamiento propio: «Cómo se calcula» (`how`, una línea) y luego los bloques que ponga quien
//     la use, en este orden: desglose que suma la cifra · evolución · documentos que la componen.
//   · Pie fijo: «Abrir en pantalla completa» (la pantalla del panel que trata ese tema) y «Cerrar».
// Construida sobre <Modal>/<Overlay>: foco atrapado, Esc, el foco vuelve a la tarjeta, `aria-labelledby`, fondo
// quieto. Ancho `min(1100px, 94vw)`, alto `min(86vh, 900px)`; en teléfono, pantalla completa. Se apila bajo las
// fichas (drawers) para poder abrir una venta encima.
//
// REGLA DE EXACTITUD (contable): el desglose de una ventana suma la cifra de la tarjeta al centavo. Si los datos
// no lo permiten NO se pinta un desglose aproximado: `exactly(partes, cifra)` dice si cuadra y <DetailNoExact>
// explica que la cifra es correcta pero no se puede desglosar aquí, con el botón a la pantalla completa.
//
// Cuándo usarla: cualquier pantalla con tarjetas de resumen. En el Ejecutivo se alimenta de un registro
// declarativo (detail/registry.jsx: añadir una tarjeta = añadir una entrada). Patrón en SISTEMA-DE-DISENO.md.
// Ejemplo
//   <DetailModal open={open} onClose={close} icon="sales" title="Ventas" figure={<Money v={1234.5} />}
//     delta={<Delta v={12} />} context="Op1 · Fry · Semana · 30 nov – 6 dic (hora de Texas)"
//     how="Suma de lo vendido en el período." full={{ label: "Abrir en pantalla completa", onOpen: () => go("salesboard") }}
//     exportReport={(kind) => spec}>
//     <DetailBlock title="Por día">…</DetailBlock>
//   </DetailModal>
// ─────────────────────────────────────────────────────────────────────────────
// ── Mapa del módulo (F13 · 6-dic-2026) ──
// Usa: Accordion.jsx (F23: DetailBlock = acordeón con resumen), print/domPrint.js (F23: PDF / Imprimir), icons.jsx, ui/EmptyState.jsx, ui/ExportMenu.jsx, ui/Modal.jsx, ui/Skeleton.jsx, ui/useUiLang.js
// Estilos: ui/detail-modal.css
// Lo usan: ExecutiveHub.jsx, ui/index.js
import { Suspense, createContext, useContext, useEffect, useMemo, useRef, useState } from "react";
import Accordion from "../Accordion.jsx";
import Icon from "../icons.jsx";
import { printWindowContent } from "../print/domPrint.js";
import EmptyState from "./EmptyState.jsx";
import ExportMenu from "./ExportMenu.jsx";
import Modal from "./Modal.jsx";
import Skeleton from "./Skeleton.jsx";
import { cx, useUiLang } from "./useUiLang.js";
import { readBlock, summarizeBlock } from "./blockSummary.js";
import { fmtDay } from "./format.js";
import { getStoreTimeZone } from "./dates.js";
import "./detail-modal.css";

const cents = (v) => Math.round((Number(v) || 0) * 100);

/**
 * La línea de contexto estándar de una ventana: «tienda · período · fechas (hora de Texas)». Para las pantallas que arman su propia
 * ventana (`lite`) y para PnlBreakdown. `from`/`to` son YYYY-MM-DD; `label` es el nombre del período («Mes», «Semana»…).
 * @param {(k: string) => string} t
 * @param {string} lang
 * @param {{ store?: string, label?: string, from: string, to: string }} p
 * @returns {string}
 */
export function detailContext(t, lang, { store, label, from, to }) {
  const span = from === to ? fmtDay(from, { lang }) : `${fmtDay(from, { lang })} – ${fmtDay(to, { lang })}`;
  // Un rango a medida llega rotulado con sus fechas crudas («2026-11-01 → 2026-12-05»): ya las dice `span`, no se repiten.
  const name = /^\d{4}-\d{2}-\d{2}\b/.test(String(label || "")) ? "" : label;
  return [store, name, span].filter(Boolean).join(" · ") + ` (${t("adm.late.texas")})`;
}

/**
 * ¿Suman las partes la cifra, al centavo? Pura. `figure` y las partes en dólares (o en la unidad que se compare,
 * p. ej. un conteo: se redondea a 2 decimales igual).
 * @param {Array<number|string|null|undefined>} parts
 * @param {number|string|null|undefined} figure
 * @returns {{ ok: boolean, sum: number, diff: number }} `sum` y `diff` (= suma − cifra) en la misma unidad.
 */
export function exactly(parts, figure) {
  const sum = (parts || []).reduce((a, p) => a + cents(p), 0);
  const diff = sum - cents(figure);
  return { ok: figure != null && diff === 0, sum: sum / 100, diff: diff / 100 };
}

/** (F23) «Desplegar todo»: mientras vale true, los acordeones de la ventana se abren (lo usa el PDF de una ventana sin documento propio). */
export const DetailExpandCtx = createContext(false);

/**
 * Un bloque estándar del cuerpo: un ACORDEÓN del sistema (Accordion.jsx) con título y RESUMEN en la cabecera (visible aunque esté cerrado).
 * `summary`: [{ label, value, tone?: "good"|"bad"|"warn"|"muted", strong? }] (p. ej. «12 ventas», «Total $1,234.00»). Abierto por omisión: el desglose
 * que suma la cifra (con su fila Total) queda a la vista; `defaultOpen={false}` lo pliega. Sin título es una sección simple.
 */
export function DetailBlock({ title, aside, summary, defaultOpen = true, children, className }) {
  const force = useContext(DetailExpandCtx);
  const { t } = useUiLang();
  // F23b: sin `summary` propio, el encabezado resume lo que el bloque YA muestra (filas, Total y la fila de mayor importe). Se lee de su tabla cuando está abierto y se
  // recuerda al plegarlo, para que el resumen siga visible con el acordeón cerrado.
  const [probe, setProbe] = useState(null);
  const [read, setRead] = useState(null);
  useEffect(() => {
    if (summary || !probe) return undefined;
    let raf = 0;
    const run = () => { const r = readBlock(probe); setRead((p) => (JSON.stringify(p) === JSON.stringify(r) ? p : r)); };
    run();
    const mo = new MutationObserver(() => { cancelAnimationFrame(raf); raf = requestAnimationFrame(run); });
    mo.observe(probe, { childList: true, subtree: true, characterData: true });
    return () => { mo.disconnect(); cancelAnimationFrame(raf); };
  }, [probe, summary]);
  const auto = useMemo(() => (summary ? null : summarizeBlock(read, t)), [summary, read, t]);
  if (!title) {
    return (
      <section className={cx("ux-dblock", className)}>
        {aside ? <header className="ux-dblock-head"><span /><div className="ux-dblock-aside">{aside}</div></header> : null}
        {children}
      </section>
    );
  }
  return (
    <Accordion title={title} summary={summary || auto || []} right={aside || undefined} defaultOpen={defaultOpen} open={force ? true : undefined} className={cx("ux-dblock ux-dblock-acc", className)} bodyClassName="ux-dblock-body">
      <div ref={setProbe} className="ux-dblock-probe">{children}</div>
    </Accordion>
  );
}

/** «Cómo se calcula» en una línea (la fórmula en palabras). */
export function DetailHow({ children }) {
  const { t } = useUiLang();
  if (!children) return null;
  return <p className="ux-dhow"><Icon name="info" size={14} /><span><b>{t("adm.dm.how")}</b> {children}</span></p>;
}

/**
 * Aviso estándar cuando una cifra NO se puede desglosar al centavo con los datos de la pantalla: no se muestra
 * ninguna tabla aproximada. La pantalla completa se abre desde el pie de la ventana (un solo botón; F13b). Los llamadores que aún pasan `onFull` no pierden nada: se ignora.
 */
export function DetailNoExact({ hint }) {
  const { t } = useUiLang();
  return (
    <div className="ux-dnoexact" role="note">
      <Icon name="info" size={16} />
      <p>{hint || t("adm.dm.noExact")}</p>
    </div>
  );
}

/**
 * La tabla estándar de un desglose: encabezado, filas y la fila Total (solo se omite `total` cuando la lista es parcial y no se puede prometer una suma) (también con la lista vacía: el estado vacío
 * estándar dentro de la tabla y «Total $0.00» debajo, nunca una tabla sin total). La última columna lleva la cifra del Total.
 * @param {object} props
 * @param {Array<{key: string, label: string, align?: "r", cell: (row: any, i: number) => React.ReactNode}>} props.cols Al menos dos.
 * @param {Array<any>} props.rows
 * @param {{ label?: string, value: React.ReactNode, inline?: boolean }} props.total `value` va bajo la última columna (un <Money>);
 *   con `inline` (listas de pedidos, solicitudes, cajas: la cifra es un CONTEO) el Total es una sola celda «Total · 14 pedidos».
 * @param {(row: any, i: number) => string} [props.rowKey]
 * @param {string} [props.emptyTitle] Qué decir cuando no hay filas.
 * @param {string} [props.emptyIcon="receipt"]
 * @param {string} [props.testid="dm-list"]
 */
export function DetailTable({ cols, rows, total, rowKey, emptyTitle, emptyIcon = "receipt", testid = "dm-list" }) {
  const { t } = useUiLang();
  const last = cols[cols.length - 1];
  return (
    <div className="adm-table-wrap">
      <table className="adm-table dense responsive ux-dlist" data-testid={testid}>
        <thead><tr>{cols.map((c) => <th key={c.key} className={c.align === "r" ? "r" : undefined}>{c.label}</th>)}</tr></thead>
        <tbody>
          {rows.length ? rows.map((r, i) => (
            <tr key={rowKey ? rowKey(r, i) : i}>{cols.map((c) => <td key={c.key} data-label={c.label} className={c.align === "r" ? "r num" : undefined}>{c.cell(r, i)}</td>)}</tr>
          )) : <tr className="ux-dlist-empty"><td colSpan={cols.length}><EmptyState compact icon={emptyIcon} title={emptyTitle || t("adm.dm.emptyList")} /></td></tr>}
        </tbody>
        {total && <tfoot>
          {total.inline ? (
            <tr data-testid="dm-total"><td colSpan={cols.length}>{total.label || t("adm.ex.so.total")} <b className="num" data-testid="dm-total-v">{total.value}</b></td></tr>
          ) : (
            <tr data-testid="dm-total">
              <td colSpan={cols.length - 1}>{total.label || t("adm.ex.so.total")}</td>
              <td className="r num" data-label={last.label} data-testid="dm-total-v">{total.value}</td>
            </tr>
          )}
        </tfoot>}
      </table>
    </div>
  );
}

/** Tamaño de página de las listas largas de una ventana (50 filas). */
export const DETAIL_PAGE = 50;

/**
 * (F15) El paginador estándar de una ventana: «Anterior · 1–50 de 120 · Siguiente». Una sola forma para las listas leídas por páginas
 * del servidor (NowBodies) y las que la pantalla ya tiene en memoria (RowsBody, ventas con descuento). No se pinta si todo cabe en una página.
 * @param {{ offset: number, shown: number, total: number, onChange: (offset: number) => void }} props `shown` = filas de esta página.
 */
export function DetailPager({ offset, shown, total, onChange }) {
  const { t } = useUiLang();
  if (total <= DETAIL_PAGE) return null;
  const last = offset + shown;
  return (
    <div className="ux-dpager adm-noprint" data-testid="dm-pager" data-total={total}>
      <button type="button" className="ux-btn" disabled={offset === 0} onClick={() => onChange(Math.max(0, offset - DETAIL_PAGE))}>{t("adm.d.pg.prev")}</button>
      <span aria-live="polite">{t("adm.d.pg.range", { from: offset + 1, to: last, n: total })}</span>
      <button type="button" className="ux-btn" disabled={last >= total} onClick={() => onChange(offset + DETAIL_PAGE)}>{t("adm.d.pg.next")}</button>
    </div>
  );
}

/**
 * @param {object} props
 * @param {boolean} props.open
 * @param {() => void} props.onClose
 * @param {string} [props.icon] Nombre de <Icon> del título.
 * @param {React.ReactNode} props.title Título de la tarjeta (ya traducido; da nombre accesible al diálogo).
 * @param {React.ReactNode} [props.figure] La cifra grande, igual que en la tarjeta (un <Money>, <Pct> o texto).
 * @param {React.ReactNode} [props.delta] Variación contra el período anterior (un <Delta>).
 * @param {React.ReactNode} [props.hint] Pista junto a la variación («vs. mes pasado»).
 * @param {"pos"|"neg"|"warn"|"none"} [props.tone] Color de la cifra.
 * @param {React.ReactNode} [props.context] Línea de contexto: tienda · período · fechas (hora de Texas).
 * @param {React.ReactNode} [props.how] «Cómo se calcula», una línea.
 * @param {(kind: "pdf"|"xlsx"|"csv") => object|null} [props.exportReport] Especificación de ReportDoc de lo que se ve; sin ella el botón queda apagado.
 * @param {{ label?: string, onOpen: () => void }} [props.full] «Abrir en pantalla completa».
 * @param {boolean} [props.dim] Atenuar la cifra (dato anterior mientras llega el nuevo).
 * @param {boolean} [props.over] (F15) Se abre ENCIMA de una ficha (drawer): la del promotor. Por omisión la ventana queda debajo de las fichas.
 * @param {(() => Promise<void>|void)|false} [props.onPrint] (F23) El documento imprimible de la ventana (con membrete). Sin él, el botón «PDF / Imprimir» imprime el contenido
 *   desplegado de la ventana con el membrete estándar; `false` la deja sin botón.
 * @param {React.ReactNode} props.children Los bloques del cuerpo (pueden ser perezosos: llevan su esqueleto).
 * @returns {JSX.Element|null}
 */
export default function DetailModal({ open, onClose, icon, title, figure, delta, hint, tone = "none", context, how, exportReport, full, dim = false, over = false, onPrint, children }) {
  const { t, lang } = useUiLang();
  const [force, setForce] = useState(false);
  const [busy, setBusy] = useState(false);
  const bodyRef = useRef(null);
  const figRef = useRef(null);
  const ctxRef = useRef(null);
  const head = (
    <div className="ux-dhead">
      {figure != null || delta ? (
        <div className="ux-dfig">
          <span ref={figRef} className={cx("ux-dfig-v", tone !== "none" && `tone-${tone}`, dim && "ux-dim")} data-testid="dm-figure">{figure ?? "—"}</span>
          {delta ? <span className="ux-dfig-d">{delta}{hint ? <span className="ux-dfig-h">{hint}</span> : null}</span> : hint ? <span className="ux-dfig-d"><span className="ux-dfig-h">{hint}</span></span> : null}
        </div>
      ) : null}
      {context ? <p ref={ctxRef} className="ux-dctx" data-testid="dm-context">{context}</p> : null}
    </div>
  );
  const fullBtn = full ? (
    <button type="button" className="ux-btn" onClick={full.onOpen}>{full.label || t("adm.dm.full")}<Icon name="arrowRight" size={14} /></button>
  ) : null;
  // F23: el botón estándar «PDF / Imprimir». Cada ventana puede traer su documento (`onPrint`); sin él se imprime su contenido DESPLEGADO con el membrete.
  const print = async () => {
    if (busy) return;
    setBusy(true);
    try {
      if (typeof onPrint === "function") { await onPrint(); return; }
      setForce(true);
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
      await new Promise((r) => setTimeout(r, 160));
      await printWindowContent({
        root: bodyRef.current, title: typeof title === "string" ? title : (bodyRef.current?.closest(".ux-panel")?.querySelector(".ux-panel-title")?.textContent || ""),
        figure: figRef.current?.textContent?.trim() || "", tone, context: ctxRef.current?.textContent?.trim() || "", t, lang, tz: getStoreTimeZone(),
      });
    } catch { /* sin impresora: nada que hacer */ } finally { setForce(false); setBusy(false); }
  };
  const printBtn = onPrint === false ? null : (
    <button type="button" className="ux-btn primary ux-print-btn" onClick={print} disabled={busy} data-testid="dm-print" aria-label={t("adm.f23.print")} title={t("adm.f23.printHint")}>
      <Icon name="printer" size={14} /><span>{t("adm.f23.print")}</span>
    </button>
  );
  return (
    <Modal
      open={open}
      onClose={onClose}
      size="xl"
      icon={icon ? <Icon name={icon} size={18} /> : null}
      title={title}
      headBody={head}
      headActions={<>{printBtn}<ExportMenu report={exportReport} disabled={typeof exportReport !== "function"} /></>}
      scrimClass={over ? "ux-detail-scrim over" : "ux-detail-scrim"}
      className="ux-detail"
      footer={<>{fullBtn}<button type="button" className="ux-btn primary" onClick={onClose} data-autofocus>{t("adm.ux.close")}</button></>}
    >
      <DetailExpandCtx.Provider value={force}>
        <div className="ux-dbody" data-testid="detail-modal" ref={bodyRef}>
          <DetailHow>{how}</DetailHow>
          <Suspense fallback={<Skeleton kind="row" rows={5} />}>{children}</Suspense>
        </div>
      </DetailExpandCtx.Provider>
    </Modal>
  );
}
