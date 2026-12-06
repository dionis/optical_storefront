// ─────────────────────────────────────────────────────────────────────────────
// pricing/FrameCostSwitch.jsx — el interruptor «Costo de la montura» de UNA tienda, en sus dos sitios:
//   · variant="head": compacto, bajo el nombre de la tienda en la cabecera de Monturas (PriceMatrix.jsx);
//   · variant="cell": una celda de la tarjeta «Qué cuenta como costo en cada tienda» (FrameCostCard, abajo).
// También el aviso de incoherencia (solo lectura): «En esta tienda no se vende ninguna montura, pero su costo se está
// contando», con el botón «No contar». NO apaga nada por su cuenta: lo decide la persona (el servidor deja en la
// bitácora quién y cuándo, como con cualquier interruptor de costos).
//
// Es el mismo `Toggle` del resto del panel y la misma escritura de siempre (ver frameCost.js). Quien no puede editar
// reglas lo ve como texto («se cuenta» / «no se cuenta»), sin interruptor.
// ── Mapa del módulo (F11 · 6-dic-2026) ──
// Usa: HelpTip.jsx, icons.jsx, pricing/frameCost.js, ui/Badge.jsx, ui/Toggle.jsx, i18n/LanguageContext.jsx
// Estilos: pricing/frame-cost.css
// Lo usan: pricing/PriceMatrix.jsx, pricing/RulesView.jsx
import { useLang } from "../../i18n/LanguageContext.jsx";
import HelpTip from "../HelpTip.jsx";
import Icon from "../icons.jsx";
import Badge from "../ui/Badge.jsx";
import Toggle from "../ui/Toggle.jsx";
import { useFrameCost } from "./frameCost.js";
import "./frame-cost.css";

/** El texto «se cuenta» / «no se cuenta» de una tienda (con «…» mientras se lee). */
function stateText(t, counted) {
  if (counted === null) return "…";
  return t(counted ? "adm.f11.fc.counted" : "adm.f11.fc.notCounted");
}

/**
 * @param {object} props
 * @param {"head"|"cell"} props.variant
 * @param {{id: string, code?: string, name?: string, color?: string}} props.store
 * @param {boolean|null} props.counted Estado (null = todavía leyendo).
 * @param {boolean} props.saving Hay una escritura en camino.
 * @param {boolean} props.canEdit false = solo texto.
 * @param {(next: boolean) => void} props.onChange
 * @param {boolean} [props.warn] La tienda no vende ninguna montura y su costo se cuenta.
 * @returns {JSX.Element}
 */
export function FrameCostSwitch({ variant, store, counted, saving, canEdit, onChange, warn = false }) {
  const { t } = useLang();
  const label = t("adm.f11.fc.aria", { store: store.code || store.name || "" });
  const text = stateText(t, counted);
  const showWarn = warn && counted === true;
  return (
    <span className={`fc-sw ${variant} ${counted === false ? "is-off" : ""} ${showWarn ? "is-warn" : ""}`} data-store={store.id} data-testid={`frame-cost-${store.id}`}>
      {variant === "head" && <span className="fc-sw-lbl">{t("adm.f11.fc.label")}</span>}
      <span className="fc-sw-row">
        {canEdit && <Toggle on={counted === true} saving={saving} disabled={counted === null} label={label} onChange={onChange} testId={`frame-cost-toggle-${store.id}`} />}
        {variant === "head" && <span className="fc-sw-t" title={counted === null ? t("adm.f11.fc.reading") : undefined}>{counted === null ? "…" : t(counted ? "adm.f11.fc.yes" : "adm.f11.fc.no")}</span>}
        {variant !== "head" && !canEdit && <span className="fc-sw-t" title={counted === null ? t("adm.f11.fc.reading") : undefined}>{text}</span>}
        {variant === "head" && <HelpTip title={t("adm.f11.fc.helpTitle")} body={t("adm.f11.fc.help")} size={13} />}
      </span>
      {showWarn && variant === "head" && (
        <span className="fc-sw-warn">
          <Badge tone="warn" icon="alert" title={t("adm.f11.fc.warn")}>{t("adm.f11.fc.warnShort")}</Badge>
          {canEdit && <button type="button" className="btn-xs fc-stop" onClick={() => onChange(false)} title={t("adm.f11.fc.warn")}>{t("adm.f11.fc.dontCount")}</button>}
        </span>
      )}
    </span>
  );
}

/**
 * El aviso completo de incoherencia, una fila por tienda afectada (arriba de la tabla de Monturas y dentro de la tarjeta).
 * @param {object} props
 * @param {Array<{id: string, code?: string, name?: string}>} props.stores Tiendas a señalar.
 * @param {boolean} props.canEdit
 * @param {(store: object) => void} props.onStop «No contar» en esa tienda.
 */
export function FrameCostWarnings({ stores, canEdit, onStop }) {
  const { t } = useLang();
  if (!stores.length) return null;
  return (
    <ul className="fc-warns adm-noprint" aria-label={t("adm.f11.fc.warnShort")}>
      {stores.map((s) => (
        <li key={s.id} data-testid={`frame-cost-warn-${s.id}`}>
          <b className="fc-warn-store">{s.code || s.name}</b>
          <Badge tone="warn" icon="alert">{t("adm.f11.fc.warn")}</Badge>
          {canEdit && <button type="button" className="btn-xs" onClick={() => onStop(s)}><Icon name="power" size={12} /> {t("adm.f11.fc.dontCount")}</button>}
        </li>
      ))}
    </ul>
  );
}

/**
 * La tarjeta «Qué cuenta como costo en cada tienda» (Reglas y comisiones, arriba del todo): una fila «Costo de la
 * montura» con UN interruptor por tienda, también con «Todas las tiendas» elegido (nunca «—»).
 * @param {object} props
 * @param {Array<{id: string, code?: string, name?: string, color?: string}>|null} props.stores Tiendas (null = aún sin leer).
 * @param {Set<string>} [props.noFrames] Tiendas donde no se vende ninguna montura (aviso de incoherencia).
 * @param {boolean} [props.canEdit=true]
 * @param {() => void} [props.onIdle] Tras guardar: la pantalla revalida en segundo plano lo que dependa (cifras del mes).
 */
export function FrameCostCard({ stores, noFrames = new Set(), canEdit = true, onIdle }) {
  const { t } = useLang();
  const fc = useFrameCost(stores || [], { enabled: Boolean(stores && stores.length), onIdle });
  return (
    <section className="fc-card" aria-labelledby="fc-card-h" data-testid="frame-cost-card">
      <header className="fc-card-h">
        <h3 id="fc-card-h">{t("adm.f11.card.title")}</h3>
        <small className="muted">{t("adm.f11.card.sub")}</small>
      </header>
      {!stores ? (
        <p className="fc-loading" role="status">{t("adm.f11.card.loading")}</p>
      ) : (
        <>
          <div className="fc-row" data-testid="frame-cost-row-card">
            <span className="fc-label">
              <b>{t("adm.f11.card.frame")}</b>
              <HelpTip title={t("adm.f11.fc.helpTitle")} body={t("adm.f11.fc.help")} size={14} />
            </span>
            <span className="fc-cells">
              {stores.map((s) => (
                <span key={s.id} className="fc-cell">
                  <span className="fc-store"><i className="fc-dot" style={{ background: s.color || "var(--adm-muted)" }} aria-hidden="true" />{s.code || s.name}</span>
                  <FrameCostSwitch variant="cell" store={s} counted={fc.counted(s.id)} saving={fc.saving(s.id)} canEdit={canEdit} onChange={(v) => fc.set(s, v)} warn={noFrames.has(s.id)} />
                </span>
              ))}
            </span>
          </div>
          <FrameCostWarnings stores={stores.filter((s) => noFrames.has(s.id) && fc.counted(s.id) === true)} canEdit={canEdit} onStop={(s) => fc.set(s, false)} />
          {!canEdit && <small className="muted">{t("adm.f11.card.readOnly")}</small>}
          {fc.status === "error" && <small className="fc-err" role="alert">{t("adm.f11.fc.readFailed")} <button type="button" className="btn-xs" onClick={fc.reload}>{t("adm.f11.retry")}</button></small>}
        </>
      )}
    </section>
  );
}
