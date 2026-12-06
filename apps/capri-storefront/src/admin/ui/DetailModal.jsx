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
// declarativo (exec/details.jsx: añadir una tarjeta = añadir una entrada). Patrón en SISTEMA-DE-DISENO.md.
// Ejemplo
//   <DetailModal open={open} onClose={close} icon="sales" title="Ventas" figure={<Money v={1234.5} />}
//     delta={<Delta v={12} />} context="Op1 · Fry · Semana · 30 nov – 6 dic (hora de Texas)"
//     how="Suma de lo vendido en el período." full={{ label: "Abrir en pantalla completa", onOpen: () => go("salesboard") }}
//     exportReport={(kind) => spec}>
//     <DetailBlock title="Por día">…</DetailBlock>
//   </DetailModal>
// ─────────────────────────────────────────────────────────────────────────────
// ── Mapa del módulo (F12 · 6-dic-2026) ──
// Usa: icons.jsx, ui/ExportMenu.jsx, ui/Modal.jsx, ui/Skeleton.jsx, ui/useUiLang.js
// Estilos: ui/detail-modal.css
// Lo usan: ExecutiveHub.jsx, ui/index.js
import { Suspense } from "react";
import Icon from "../icons.jsx";
import ExportMenu from "./ExportMenu.jsx";
import Modal from "./Modal.jsx";
import Skeleton from "./Skeleton.jsx";
import { cx, useUiLang } from "./useUiLang.js";
import "./detail-modal.css";

const cents = (v) => Math.round((Number(v) || 0) * 100);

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

/** Un bloque estándar del cuerpo: título pequeño (y algo a la derecha) y su contenido. */
export function DetailBlock({ title, aside, children, className }) {
  return (
    <section className={cx("ux-dblock", className)}>
      {title || aside ? (
        <header className="ux-dblock-head">
          {title ? <h3 className="ux-dblock-title">{title}</h3> : <span />}
          {aside ? <div className="ux-dblock-aside">{aside}</div> : null}
        </header>
      ) : null}
      {children}
    </section>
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
 * ninguna tabla aproximada. `onFull` lleva a la pantalla completa.
 */
export function DetailNoExact({ onFull, hint }) {
  const { t } = useUiLang();
  return (
    <div className="ux-dnoexact" role="note">
      <Icon name="info" size={16} />
      <p>{hint || t("adm.dm.noExact")}</p>
      {typeof onFull === "function" ? <button type="button" className="ux-btn" onClick={onFull}>{t("adm.dm.full")}</button> : null}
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
 * @param {React.ReactNode} props.children Los bloques del cuerpo (pueden ser perezosos: llevan su esqueleto).
 * @returns {JSX.Element|null}
 */
export default function DetailModal({ open, onClose, icon, title, figure, delta, hint, tone = "none", context, how, exportReport, full, dim = false, children }) {
  const { t } = useUiLang();
  const head = (
    <div className="ux-dhead">
      {figure != null || delta ? (
        <div className="ux-dfig">
          <span className={cx("ux-dfig-v", tone !== "none" && `tone-${tone}`, dim && "ux-dim")} data-testid="dm-figure">{figure ?? "—"}</span>
          {delta ? <span className="ux-dfig-d">{delta}{hint ? <span className="ux-dfig-h">{hint}</span> : null}</span> : hint ? <span className="ux-dfig-d"><span className="ux-dfig-h">{hint}</span></span> : null}
        </div>
      ) : null}
      {context ? <p className="ux-dctx" data-testid="dm-context">{context}</p> : null}
    </div>
  );
  const fullBtn = full ? (
    <button type="button" className="ux-btn" onClick={full.onOpen}>{full.label || t("adm.dm.full")}<Icon name="arrowRight" size={14} /></button>
  ) : null;
  return (
    <Modal
      open={open}
      onClose={onClose}
      size="xl"
      icon={icon ? <Icon name={icon} size={18} /> : null}
      title={title}
      headBody={head}
      headActions={<ExportMenu report={exportReport} disabled={typeof exportReport !== "function"} />}
      scrimClass="ux-detail-scrim"
      className="ux-detail"
      footer={<>{fullBtn}<button type="button" className="ux-btn primary" onClick={onClose} data-autofocus>{t("adm.ux.close")}</button></>}
    >
      <div className="ux-dbody" data-testid="detail-modal">
        <DetailHow>{how}</DetailHow>
        <Suspense fallback={<Skeleton kind="row" rows={5} />}>{children}</Suspense>
      </div>
    </Modal>
  );
}
