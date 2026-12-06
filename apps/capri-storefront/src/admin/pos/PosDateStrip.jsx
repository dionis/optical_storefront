// ─────────────────────────────────────────────────────────────────────────────
// pos/PosDateStrip.jsx — la franja «Ticket con fecha: sábado 14 de noviembre de 2026 (hora de Texas) · Cambiar · Quitar».
//
// Dónde se usa: PosSale.jsx → PosStepper.jsx (dentro de la cabecera pegajosa de los pasos), así que queda fija y visible en
// TODOS los pasos de Nueva venta mientras la venta lleve una fecha anterior a hoy (venga del botón «Agregar ticket
// atrasado» de los informes del mes o de la tarjeta «Fecha de la venta» del paso Pago).
//
// F10 (6-dic-2026) · LOS MESES NO SE CONGELAN (dueño, 6-dic-2026): agregar un ticket que faltó al mes que corresponde es un
// gesto normal, no una excepción escondida al final de la venta; esta franja evita que la persona olvide que el ticket NO es
// de hoy. Es de una sola línea (en el teléfono se parte en dos si hace falta, nunca desborda).
//
//  · «Cambiar» abre la MISMA tarjeta `SaleDateCard` (no hay una copia) dentro de un `Drawer` del sistema de diseño.
//  · «Quitar» vuelve a «hoy» (`EMPTY_SOLD_ON`).
//  · Hay UN solo estado (`soldOn`, en PosSale.jsx): la tarjeta del paso Pago y la del cajón dicen siempre lo mismo.
//  · Si la fecha no se puede usar (más atrás de lo que el rol permite, futura…) la franja se pone en rojo y dice por qué con
//    el texto de siempre (`adm.sdt.err.*`); el servidor vuelve a comprobarlo todo al registrar.
// ─────────────────────────────────────────────────────────────────────────────
// ── Mapa del módulo (F10 · 6-dic-2026) ──
// Usa: SaleDateCard.jsx, lateTicket.js, icons.jsx, ui/index.js (Drawer), i18n/LanguageContext.jsx
// Estilos: sale-date.css
// Lo usan: PosSale.jsx
import { useState } from "react";
import { useLang } from "../../i18n/LanguageContext.jsx";
import Icon from "../icons.jsx";
import SaleDateCard, { EMPTY_SOLD_ON, soldOnProblem, todayIn } from "../SaleDateCard.jsx";
import { isBackdated, longDay } from "../lateTicket.js";
import { Drawer } from "../ui/index.js";
import "../sale-date.css";

/**
 * Componente React `PosDateStrip`. Props: soldOn, setSoldOn, timeZone, maxDays, balance, busy. No pinta nada si la venta es
 * de hoy.
 */
export default function PosDateStrip({ soldOn, setSoldOn, timeZone, maxDays = 366, balance = 0, busy = false }) {
  const { t, lang } = useLang();
  const [open, setOpen] = useState(false);
  const today = todayIn(timeZone);
  if (!isBackdated(soldOn, today)) return null;
  const problem = soldOnProblem(soldOn, today, maxDays);
  const zone = timeZone && timeZone !== "America/Chicago" ? timeZone : t("adm.late.texas");
  const min = new Date(Date.parse(`${today}T12:00:00Z`) - maxDays * 86400000).toISOString().slice(0, 10);
  return (
    <>
      <div className={`sdt-strip ${problem ? "bad" : ""}`} role="status" data-testid="sdt-strip">
        <span className="sdt-strip-text">
          <Icon name="calendar" size={14} />
          <span>{t("adm.late.strip")} <b>{longDay(soldOn.date, lang)}</b> ({zone})</span>
        </span>
        <span className="sdt-strip-actions">
          <button type="button" className="btn-xs" disabled={busy} onClick={() => setOpen(true)} data-testid="sdt-strip-change"><Icon name="edit" size={12} /> {t("adm.late.change")}</button>
          <button type="button" className="btn-xs" disabled={busy} onClick={() => setSoldOn(EMPTY_SOLD_ON)} data-testid="sdt-strip-remove"><Icon name="undo" size={12} /> {t("adm.late.remove")}</button>
        </span>
        {problem && <p className="sdt-strip-err" role="alert">{t(problem, { max: maxDays, min: longDay(min, lang) })}</p>}
      </div>
      <Drawer open={open} onClose={() => setOpen(false)} title={t("adm.sdt.title")} subtitle={t("adm.late.drawerSub")} width={520}
        footer={<button type="button" className="ux-btn primary" onClick={() => setOpen(false)}>{t("adm.late.done")}</button>}>
        <SaleDateCard value={soldOn} onChange={setSoldOn} timeZone={timeZone} maxDays={maxDays} disabled={busy} balance={balance} />
      </Drawer>
    </>
  );
}
