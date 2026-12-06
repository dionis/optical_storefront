// ─────────────────────────────────────────────────────────────────────────────
// pos/PosHead.jsx — título de Nueva venta, tienda, punto de venta y aviso de horario.
//
// Dónde se usa: arriba de PosSale.jsx. Un vendedor tiene tienda y punto de venta fijos: se muestran, no se
// eligen. Con la venta empezada la tienda queda bloqueada (precios y existencias son los de esa tienda).
// Fuera del horario de la tienda (Tiendas → Horario) solo se avisa: nunca se bloquea la venta.
// Movido TAL CUAL desde PosSale.jsx (F6, 6-dic-2026): el JSX es el mismo y el estado sigue en PosSale.jsx.
// ─────────────────────────────────────────────────────────────────────────────
// ── Mapa del módulo (FD · 6-dic-2026) ──
// Usa: icons.jsx, i18n/LanguageContext.jsx
// Lo usan: PosSale.jsx
import { useLang } from "../../i18n/LanguageContext.jsx";
import Icon from "../icons.jsx";

/**
 * Componente React `PosHead`. Props: ctx, storeId, setStoreId, step, stepName, store, terminalId,
 * setTerminalId, terminal, afterHours. El contexto, los datos y las reglas están en la cabecera de este
 * archivo.
 */
export default function PosHead({ ctx, storeId, setStoreId, step, stepName, store, terminalId, setTerminalId, terminal, afterHours }) {
  const { t, lang } = useLang();
  return (
    <>
      <div className="adm-head-row pos-head">
        <h2>{t("adm.tab.pos")}</h2>
        <div className="pos-where">
          {/* Un vendedor tiene tienda y punto de venta fijos: se muestran, no se eligen. */}
          {ctx.stores.length > 1 ? (
            <select value={storeId} onChange={(e) => setStoreId(e.target.value)} disabled={step > 0 && stepName !== "done"} aria-label={t("adm.pos.store")} title={t("adm.pos.store")}>
              {ctx.stores.map((s) => <option key={s.id} value={s.id}>{s.code} · {s.name}</option>)}
            </select>
          ) : store && <span className="adm-team-tag" title={t("adm.pos.store")}><Icon name="store" size={12} /> {store.code} · {store.name}</span>}
          {(store?.terminals.length || 0) > 1 ? (
            <select value={terminalId} onChange={(e) => setTerminalId(e.target.value)} aria-label={t("adm.pos.terminal")} title={t("adm.pos.terminal")}>
              {store?.terminals.map((x) => <option key={x.id} value={x.id}>{x.code}{x.name ? ` · ${x.name}` : ""}</option>)}
            </select>
          ) : terminal && <span className="adm-team-tag" title={t("adm.pos.terminal")}><Icon name="receipt" size={12} /> {terminal.code}{terminal.name ? ` · ${terminal.name}` : ""}</span>}
          {ctx.seller_code && <span className="adm-team-tag code" title={t("adm.profile.f.seller_code")}>{ctx.seller_code}</span>}
        </div>
      </div>

      {/* Fuera del horario de la tienda (Tiendas → Horario): se avisa, nunca se bloquea la venta. */}
      {afterHours && stepName !== "done" && (
        <div className="pos-hours-warn" role="status"><Icon name="clock" size={14} />{afterHours.next_open ? t(afterHours.next_open.today ? "adm.hours.pos.closedToday" : "adm.hours.pos.closed", { time: afterHours.next_open.time, date: new Date(`${afterHours.next_open.date}T12:00:00`).toLocaleDateString(lang === "en" ? "en-US" : "es-ES", { weekday: "long", day: "numeric", month: "short" }) }) : t("adm.hours.pos.closedNoNext")}</div>
      )}
    </>
  );
}
