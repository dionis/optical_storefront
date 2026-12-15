// ─────────────────────────────────────────────────────────────────────────────
// ui/ExplainFigure.jsx — la «cifra explicable» (F23): cualquier número de un documento contable es un botón que se justifica.
//
// Para qué sirve: el dueño pide que CADA número —sobre todo los saldos negativos— se pueda tocar y explique: qué significa en una frase, de dónde sale
// con las cifras reales («Entradas $X − impuesto $Y − salidas $Z = saldo −$W») y, si es negativo, POR QUÉ (las salidas que más pesan, de mayor a menor,
// con su % de las entradas netas, y cuánto falta vender para llegar a cero) con «Ver desglose completo» hacia la ventana de contabilidad.
// Es un botón real (`aria-haspopup="dialog"`) que abre la ventana corta estándar (<Modal>): foco atrapado, Esc, el foco vuelve a la cifra, en teléfono
// sube como hoja desde abajo (no se sale de la pantalla a 390 px), claro y oscuro por tokens. Aquí no se calcula nada: `explain()` llega ya armado.
//
//   <ExplainFigure explain={() => ({ title, figure, tone, sentence, formula, operands: [{label, value}], why: { title, base, reasons: [{label, value, pct}], gap }, full: { label, onOpen } })}>
//     −$3,982.32
//   </ExplainFigure>
// ── Mapa del módulo (F23) ──
// Usa: ui/Modal.jsx, ui/useUiLang.js, icons.jsx
// Estilos: ui/detail-modal.css
// Lo usan: FiscalVector.jsx, pricing/RulesView.jsx, StoreCosts.jsx
// ─────────────────────────────────────────────────────────────────────────────
import { useState } from "react";
import Icon from "../icons.jsx";
import Modal from "./Modal.jsx";
import { cx, useUiLang } from "./useUiLang.js";

/** El cuerpo de la explicación (también se usa suelto en las pruebas). */
export function ExplainBody({ x }) {
  const { t } = useUiLang();
  return (
    <div className="ux-xf" data-testid="xf-dialog">
      {x.figure ? <p className={cx("ux-xf-fig", x.tone && `tone-${x.tone}`)} data-testid="xf-figure">{x.figure}</p> : null}
      {x.sentence ? <p className="ux-xf-sentence" data-testid="xf-sentence">{x.sentence}</p> : null}
      {x.formula ? <p className="ux-xf-formula" data-testid="xf-formula"><b>{t("adm.f23.xf.how")}</b> {x.formula}</p> : null}
      {x.operands?.length ? (
        <table className="ux-xf-ops" data-testid="xf-operands"><tbody>{x.operands.map((o, i) => <tr key={`${o.label}-${i}`}><th scope="row">{o.label}</th><td className="num">{o.value}</td></tr>)}</tbody></table>
      ) : null}
      {x.why ? (
        <section className="ux-xf-why" data-testid="xf-why">
          <h4>{x.why.title}</h4>
          {x.why.reasons.length ? (
            <ol className="ux-xf-reasons" data-testid="xf-reasons">
              {x.why.reasons.map((r, i) => <li key={`${r.label}-${i}`}><span>{r.label}</span><span className="num">{r.value}{r.pct ? <small> · {r.pct}</small> : null}</span></li>)}
            </ol>
          ) : null}
          {x.why.base ? <p className="ux-xf-note">{x.why.base}</p> : null}
          {x.why.gap ? <p className="ux-xf-gap" data-testid="xf-gap">{x.why.gap}</p> : null}
        </section>
      ) : null}
      {x.note ? <p className="ux-xf-note">{x.note}</p> : null}
    </div>
  );
}

/**
 * @param {object} props
 * @param {() => object} props.explain Arma la explicación AL ABRIR (no en cada pintado): { title, figure?, tone?, sentence?, formula?, operands?, why?, full?: { label, onOpen }, note? }.
 * @param {React.ReactNode} props.children La cifra tal como se ve.
 * @param {string} [props.label] Nombre accesible (qué cifra es y su valor).
 * @param {string} [props.className]
 * @param {string} [props.testid]
 */
export default function ExplainFigure({ explain, children, label, className, testid = "xf-btn", ...rest }) {
  const { t } = useUiLang();
  const [x, setX] = useState(null);
  const close = () => setX(null);
  return (
    <>
      <button type="button" className={cx("ux-xfig", className)} aria-haspopup="dialog" aria-label={label ? `${label} — ${t("adm.f23.xf.open")}` : undefined} data-testid={testid} onClick={() => setX(explain())} {...rest}>{children}</button>
      {x ? (
        <Modal open onClose={close} size="md" title={x.title} icon={<Icon name="info" size={16} />}
          footer={<>{x.full ? <button type="button" className="ux-btn" data-testid="xf-full" onClick={() => { close(); x.full.onOpen(); }}>{x.full.label || t("adm.f23.xf.full")}<Icon name="arrowRight" size={14} /></button> : null}<button type="button" className="ux-btn primary" onClick={close} data-autofocus>{t("adm.ux.close")}</button></>}>
          <ExplainBody x={x} />
        </Modal>
      ) : null}
    </>
  );
}
