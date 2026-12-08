// ─────────────────────────────────────────────────────────────────────────────
// pos/RxUseNote.jsx — F17 «Para qué se hacen los lentes»: las piezas que se pintan en pantalla.
//
// Dónde se usa: pos/StepRx.jsx (el selector), pos/StepLenses.jsx y pos/LensPicker.jsx (el rótulo de lo que se cotiza),
// PosSaleSummary.jsx, pos/StepDone.jsx, SaleDetailPanel.jsx y OrdersTab.jsx (rótulo y graduación a fabricar).
// Tres piezas:
//   · RxUsePicker     el control segmentado «Los lentes se hacen para…» con la graduación a fabricar en vivo;
//   · RxUseLine       «Lentes: solo para cerca · receta completa guardada» (una línea; nada si es «completa» y monofocal);
//   · WorkingRxTable  la tabla «Graduación a fabricar» (OD/OI) para el detalle de la venta y la orden de laboratorio.
// El cálculo es de pos/rxUse.js (puro). El segmentado es el del sistema (clase `pos-rx-type`, la misma del tipo de
// receta y del acabado). La receta completa NUNCA se toca: esto solo enseña qué se fabrica.
// ─────────────────────────────────────────────────────────────────────────────
// ── Mapa del módulo (FD · 7-dic-2026 · F17) ──
// Usa: pos/rxUse.js, i18n/LanguageContext.jsx
// Estilos: f17-rx-use.css
// Lo usan: pos/StepRx.jsx, pos/StepLenses.jsx, pos/LensPicker.jsx, PosSaleSummary.jsx, pos/StepDone.jsx, SaleDetailPanel.jsx, OrdersTab.jsx
import { useId } from "react";
import { useLang } from "../../i18n/LanguageContext.jsx";
import { RX_USES, RX_USE_KEY, fmtEyeLine, fmtPlain, fmtPower, workingRx } from "./rxUse.js";
import "../f17-rx-use.css";

/** «OD +0.50 -0.50×90 · OI +0.50» de una graduación a fabricar. */
export function workingLine(w, t) {
  return ["od", "os"].map((e) => `${t(`adm.pos.rx.${e}`)} ${fmtEyeLine(w[e])}`).join(" · ");
}

/**
 * El control «Los lentes se hacen para…»: tres opciones, una sola elegida. Teclado: flechas mueven y eligen (como un
 * grupo de radio); tocable ≥ 44 px. Debajo, en vivo, la graduación a fabricar cuando no es «completa», y siempre
 * «La receta completa queda guardada».
 * Props: value (uso vigente), onChange(uso), rx (el formulario de la receta, para la línea en vivo), disabled.
 */
export function RxUsePicker({ value, onChange, rx, disabled = false }) {
  const { t } = useLang();
  const id = useId();
  const w = value !== "full" ? workingRx(rx, value) : null;
  const move = (e) => {
    const keys = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 };
    if (!(e.key in keys) || disabled) return;
    e.preventDefault();
    const next = RX_USES[(RX_USES.indexOf(value) + keys[e.key] + RX_USES.length) % RX_USES.length];
    onChange(next);
    requestAnimationFrame(() => document.getElementById(`${id}-${next}`)?.focus());
  };
  return (
    <section className="pos-rxuse" data-testid="rx-use" aria-labelledby={`${id}-ttl`}>
      <h4 id={`${id}-ttl`}>{t("adm.f17.title")}</h4>
      <div className="pos-rx-type" role="radiogroup" aria-label={t("adm.f17.group")} onKeyDown={move}>
        {RX_USES.map((u) => (
          <button key={u} id={`${id}-${u}`} type="button" role="radio" aria-checked={value === u} data-use={u} tabIndex={value === u ? 0 : -1}
            className={value === u ? "on" : ""} disabled={disabled} onClick={() => value !== u && onChange(u)}>{t(RX_USE_KEY[u])}</button>
        ))}
      </div>
      {w && (
        <p className="pos-rxuse-make" data-testid="rx-use-make" aria-live="polite">
          <b>{t("adm.f17.make")}:</b> {w.error ? <span className="pos-rxuse-err">{t("adm.f17.nearNeedsAdd")}</span> : workingLine(w, t)}
          {w.pd_note && <small className="muted"> · {t("adm.f17.pdNote")}</small>}
        </p>
      )}
      <small className="muted pos-rxuse-kept">{t("adm.f17.kept")}</small>
    </section>
  );
}

/**
 * La línea de resumen. `use` es el uso vigente; `multi` dice si la receta es multifocal. Con «solo lejos / cerca»:
 * «Lentes: solo para cerca · receta completa guardada». Con «completa» y multifocal: «Lentes: receta completa
 * (multifocal)». Con monofocal (o sin receta) no se añade nada.
 */
export function RxUseLine({ use, multi }) {
  const { t } = useLang();
  if (!multi && use === "full") return null;
  return <p className={`pos-rxuse-line ${use !== "full" ? "strong" : ""}`} data-testid="rx-use-line" data-use={use}>{t(`adm.f17.sum.${use}`)}</p>;
}

/** La insignia corta de las listas («Solo cerca»); nada para «completa». */
export function RxUseChip({ use }) {
  const { t } = useLang();
  if (use !== "distance" && use !== "near") return null;
  return <span className="adm-chip warn pos-rxuse-chip" data-use={use} title={t("adm.f17.chip.title", { use: t(RX_USE_KEY[use]).toLowerCase() })}>{t(`adm.f17.chip.${use}`)}</span>;
}

/**
 * La tabla «Graduación a fabricar» (OD/OI: esfera, cilindro, eje, DP). `work` es `working_rx` del servidor o, si no
 * llegó, se calcula de `rx` y `use`. Con «completa» no se enseña (la receta tal cual ya está en su propia tabla).
 */
export function WorkingRxTable({ rx, use, work = null }) {
  const { t } = useLang();
  if (!rx || use === "full") return null;
  const w = work || workingRx(rx, use);
  return (
    <div className="pos-rxuse-make-box" data-testid="rx-use-table">
      <b>{t("adm.f17.make")}</b>
      <table className="pos-rxuse-table">
        <thead><tr><th /><th>{t("adm.pos.rx.h.sph")}</th><th>{t("adm.pos.rx.h.cyl")}</th><th>{t("adm.pos.rx.h.axis")}</th><th>{t("adm.pos.rx.h.pd")}</th></tr></thead>
        <tbody>
          {["od", "os"].map((e) => (
            <tr key={e}><th scope="row">{t(`adm.pos.rx.${e}`)}</th><td>{fmtPower(w[e].sph)}</td><td>{w[e].cyl ? fmtPower(w[e].cyl) : "—"}</td><td>{w[e].axis ?? "—"}</td><td>{fmtPlain(w[`pd_${e}`], 1)}</td></tr>
          ))}
        </tbody>
      </table>
      {w.pd_note && <small className="muted">{t("adm.f17.pdNote")}</small>}
    </div>
  );
}
